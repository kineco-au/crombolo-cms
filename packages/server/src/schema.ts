/**
 * Schema-as-code at runtime: the boot sync, the development watcher that
 * re-syncs on file changes, and the cache-instruction poll that keeps this
 * node's caches coherent with the others. docs/schema-as-code.md.
 */

import { existsSync, mkdirSync, mkdtempSync, rmSync, watch } from 'node:fs'
import { dirname } from 'node:path'
import { discoverBundles } from '@crombolo/backoffice-host/registry'
import { reached } from '@crombolo/core'
import {
  acknowledgeHolding,
  CACHE_INSTRUCTION_CHANNEL,
  type CacheInstruction,
  type CacheInstructionKind,
  cacheInstructionsAfter,
  compareStates,
  contractsLedgeredAfter,
  currentSchemaState,
  type Db,
  dropHolding,
  ensureSystemContentTypes,
  ensureSystemMemberTypes,
  type Finding,
  followRaised,
  forgetHoldingAcks,
  type HoldingAck,
  type HoldingAnnouncement,
  holdingStands,
  instructionEffects,
  instructionsBetween,
  Locks,
  latestCacheInstructionId,
  latestCheckpoint,
  latestLedgerId,
  movesOn,
  type NodeSchemaState,
  oldestCacheInstructionId,
  pauseEnded,
  readHoldingAnnouncement,
  readWritesPaused,
  stepsAsideFor,
  touchServer,
  updateSchemaStateHash,
  type WritesPaused,
  whyBehind,
  writeReport,
} from '@crombolo/data'
import {
  type ChangeClass,
  type CheckReport,
  DEFINITION_EXTENSION,
  emptySyncReport,
  hashSchemaSet,
  type LoadedSchema,
  loadSchemaDirectory,
  loadValueMigrations,
  runCheck,
  type SchemaProblem,
  type SyncOptions,
  type SyncReport,
  syncSchema,
  writeKeysBack,
} from '@crombolo/schema'
import { listComponents } from './components.ts'
import { type CromboloConfig, groupsManaged, VERSION } from './config.ts'
import { folderNameFindings, PASSED_OVER } from './definition-tree.ts'
import { definitionsFinished, definitionsOvertaken, waitingSaid } from './definitions-waiting.ts'
import { definitionsOut } from './import-notes.ts'
import { placeOf } from './journal.ts'
import { logger } from './logging.ts'
import { filesHeldBack, holdFilesBack, startedHere } from './schema-follow.ts'
import { materialiseSchema, useSchemaStore } from './schema-store.ts'

export interface SchemaBoot {
  /** The state this node runs at: the files' version, the deploy's revision. */
  nodeState: NodeSchemaState
  nodeId: string
  /** Undefined when there is no schema directory. */
  report: SyncReport | undefined
  /** True when the database is ahead of the files: reads only, 409 on writes. */
  compatibilityMode: boolean
  /** It started on files from before what other servers of its release published (story 1066). */
  followed?: boolean
  /** The pre-upgrade check run at boot (development), written to `change_report`. */
  check?: CheckReport
}

/** Production boot found the site diff needs data work: that is `upgrade check`'s job, not boot's. */
export class UpgradeRequiredError extends Error {
  constructor(readonly check: CheckReport) {
    super(
      `schema/ changes need data work before they can apply (${check.outstanding.length} finding(s), ${check.classification}): ` +
        'run `crombolo upgrade check`, then `crombolo upgrade check --fix`, then `crombolo upgrade`.',
    )
  }
}

/** The check over the site's diff, with its value migrations loaded. */
export async function checkSchemaDirectory(
  db: Db,
  config: CromboloConfig,
  node: { nodeId: string; revision: string },
  options: {
    set?: Record<string, unknown>
    /** Where the value migrations are loaded from: the schema's own, unless a check says otherwise. */
    migrationsDir?: string
    /** The definitions to check, where they are not the site's own folders (story 505). */
    loaded?: LoadedSchema
  } = {},
): Promise<CheckReport> {
  const loaded =
    options.loaded ??
    loadSchemaDirectory(config.schemaDir, {
      componentsDir: config.componentsDir,
    })
  return runCheck(
    db,
    loaded,
    { nodeId: node.nodeId, version: loaded.set.version, revision: node.revision },
    {
      ...syncOptionsFor(config),
      set: options.set,
      migrations: await loadValueMigrations(options.migrationsDir ?? config.schemaDir),
      backOfficePath: config.backOfficePath,
    },
  )
}

/**
 * Why a change of the definitions was refused, for whoever develops the site: what it would lose,
 * item by item, and the commands that show them all or go ahead (story 975).
 */
export function schemaRefusal(report: SyncReport): string {
  const { removed = [] } = report
  if (!report.lost)
    return (
      report.reason ??
      (report.problems.map((p) => `${p.file}: ${p.message}`).join('; ') || 'unknown reason')
    )
  const lines = report.lost.flatMap(({ field, type, items, count }) => [
    ...items.map(({ name, why }) => `  "${name}" (${type}): its "${field}" ${why}`),
    ...(count > items.length
      ? [`  and ${count - items.length} more with a "${field}" that would be lost`]
      : []),
  ])
  return [
    ...removed.map(({ says }) => says),
    'what these items hold does not fit the new editor, and would be lost:',
    ...lines,
    removed.length > 0
      ? 'See them all with `crombolo upgrade check`. Put the files back and change these items first, or retire what was removed and go ahead without what they hold: `crombolo upgrade --force "<reason>" --force-retire-types`.'
      : 'See them all with `crombolo upgrade check`. Change them first, or go ahead without what they hold: `crombolo upgrade --force "<reason>"`.',
  ].join('\n')
}

export class SchemaBootError extends Error {
  constructor(readonly report: SyncReport) {
    super(
      report.problems.length > 0
        ? `schema/ has problems:\n${report.problems.map((p) => `  ${p.file}${p.line ? `, line ${p.line}` : ''}: ${p.path ? `${p.path}: ` : ''}${p.message}`).join('\n')}`
        : `schema sync refused: ${schemaRefusal(report)}`,
    )
  }
}

/**
 * The components a schema may name as templates: every one of them, at any
 * depth, keyed by the path that is its alias. With the site's directory, an
 * installed extension's too, as `<id>/<name>` (story 312): its own components
 * are known only once it has started, so any name under its id is accepted, and
 * one it does not offer is logged when a page renders it.
 */
export function componentAliasesIn(componentsDir: string, siteDir?: string): ReadonlySet<string> {
  const files = new Set(listComponents(componentsDir).map((component) => component.alias))
  if (!siteDir) return files
  const ids = new Set(
    discoverBundles(siteDir)
      .bundles.filter((pkg) => pkg.bundleType === 'extension' && pkg.carries.server)
      .map((pkg) => pkg.id),
  )
  return new ComponentAliases(files, ids)
}

/** The site's component files, and any name under an installed extension's id. */
class ComponentAliases extends Set<string> {
  readonly #extensions: ReadonlySet<string>
  constructor(files: Iterable<string>, extensions: ReadonlySet<string>) {
    super(files)
    this.#extensions = extensions
  }
  override has(alias: string): boolean {
    const slash = alias.indexOf('/')
    return (
      super.has(alias) ||
      (slash > 0 && slash < alias.length - 1 && this.#extensions.has(alias.slice(0, slash)))
    )
  }
}

export function syncOptionsFor(config: CromboloConfig): SyncOptions {
  return {
    mode: config.development ? 'development' : 'production',
    release: VERSION,
    groupsManaged: groupsManaged(config),
  }
}

/**
 * Story 1046: a server that is about to take types in is moved on with the database, so that
 * nothing written meanwhile finds it behind.
 */
function movedOn(state: NodeSchemaState | undefined, version: string, revision: string) {
  if (!state || compareStates(state, { version, revision }) >= 0) return undefined
  return movesOn(state, { version, revision })
}

/**
 * One sync of the directory, with key write-back in development; `node.state` moves on with it.
 * What an earlier change still has to write there is written first, and nothing is read from files
 * that wait for one. `copied`: the files are a change's own, in a folder apart from the site's.
 * `known`: the caller has seen which definitions the files are, so they are read though held back.
 */
export async function syncSchemaDirectory(
  db: Db,
  config: CromboloConfig,
  node: { nodeId: string; version?: string; revision: string; state?: NodeSchemaState },
  {
    copied = false,
    known = false,
    ...options
  }: Partial<SyncOptions> & { copied?: boolean; known?: boolean } = {},
  tries = 5,
): Promise<SyncReport> {
  // The files are read under the lock the backoffice's schema writes hold, so a
  // sync never applies a snapshot that a later backoffice change has overtaken.
  return db.locks.withLock(Locks.Schema, async () => {
    const held = options.dryRun || known ? undefined : filesHeldBack(config)
    if (held) return emptySyncReport('refused', { reason: held })
    const own = !options.dryRun && !copied
    const waiting = own ? await definitionsFinished(db, config) : undefined
    if (waiting) return emptySyncReport('refused', { reason: waitingSaid(waiting) })
    if (own) await reached('sync:to-read')
    const moved = own ? definitionsOvertaken(config) : undefined
    const overtaken = moved && (async (tx: Db) => (await definitionsOut(tx)) || moved(tx))
    const loaded = loadSchemaDirectory(config.schemaDir, {
      componentsDir: config.componentsDir,
    })
    if (own) await reached('sync:read')
    for (const file of folderNameFindings(config).passedOver)
      logger('schema').warning('{file} {why}', { file, why: PASSED_OVER })
    const moves = options.dryRun
      ? undefined
      : movedOn(node.state, loaded.set.version, node.revision)
    let report: SyncReport | undefined
    try {
      report = await syncSchema(
        db,
        loaded,
        { nodeId: node.nodeId, version: loaded.set.version, revision: node.revision },
        {
          ...syncOptionsFor(config),
          ...options,
          ...(overtaken ? { overtaken } : {}),
        },
      )
    } finally {
      // Another process may have taken these very files in first: the server is at them all the same.
      if (report?.action === 'applied' || report?.action === 'skipped-same') moves?.made()
      else moves?.back()
    }
    // By another process on SQLite, where the lock is this one's alone, or by what a stopped server
    // had sent on Postgres, which can land after its lock is free.
    if (report.overtaken && tries > 1) {
      await Bun.sleep(50)
      return syncSchemaDirectory(db, config, node, options, tries - 1)
    }
    if (
      report.action === 'applied' &&
      config.schemaWritable &&
      report.assignedKeys.length > 0 &&
      report.state
    ) {
      writeKeysBack(loaded, report.assignedKeys)
      await updateSchemaStateHash(db, report.state.id, hashSchemaSet(loaded.set))
    }
    return report
  })
}

/** Story 1224: what the log says of a workflow that the files a site starts on are older than. */
const OLDER_THAN_SETTINGS = {
  made: "The workflow \"{name}\" was made in Settings and the site's files don't have it. It still applies. Bring {file} into the site's code: a deployment with a new version and without it removes the workflow.",
  changed:
    'The workflow "{name}" was changed in Settings and the site\'s files have it as it was. The one in Settings still applies. Bring {file} into the site\'s code: a deployment with a new version and the older file undoes the change.',
  deleted:
    "The workflow \"{name}\" was deleted in Settings and the site's files still have it. It doesn't apply. Take {file} out of the site's code: a deployment with a new version and the file brings the workflow back.",
} as const

/** The site's files taken in as it starts, or why it doesn't; `dryRun` changes nothing. */
async function takenAtStart(
  db: Db,
  config: CromboloConfig,
  node: { nodeId: string; revision: string },
  { dryRun = false } = {},
): Promise<SyncReport> {
  if (!config.development) {
    // A rolling deploy expands; anything needing data refuses and names the command.
    const check = await checkSchemaDirectory(db, config, node)
    // What the sync itself refuses is said by it, below: no data work settles that.
    const work = check.outstanding.some((finding) => finding.code !== 'sync-refused')
    if (check.sync.action === 'would-apply' && work) throw new UpgradeRequiredError(check)
  }
  const report = await syncSchemaDirectory(db, config, node, { redirects: true, dryRun })
  if (report.action === 'refused') throw new SchemaBootError(report)
  return report
}

/** What would stop the site's next start: the files that are broken, or why it takes none. */
export interface NextStart {
  /** Whether a start reads the files. */
  reads: boolean
  problems: SchemaProblem[]
  /** Why, where no one file is to blame. */
  reason?: string
}

/** Story 1285: whether the site would start on the definitions it has now, asked while it runs. */
export async function nextStart(db: Db, config: CromboloConfig): Promise<NextStart> {
  const owns = config.role === 'all' || config.role === 'api'
  if (!config.syncSchemaAtBoot || !owns) return { reads: false, problems: [] }
  const { schemaStore: store, schemaCacheDir } = config
  if (store) mkdirSync(dirname(schemaCacheDir), { recursive: true })
  // A start takes the store's files, copied here beside where it would, to find the same imports.
  const copy = store && mkdtempSync(`${schemaCacheDir}-next-`)
  try {
    if (store && copy) await materialiseSchema(store, copy)
    const from = copy ? { ...config, schemaDir: copy } : config
    if (!existsSync(from.schemaDir)) return { reads: false, problems: [] }
    await takenAtStart(
      db,
      from,
      { nodeId: config.nodeId, revision: config.schemaRevision },
      { dryRun: true },
    )
    return { reads: true, problems: [] }
  } catch (error) {
    if (error instanceof SchemaBootError && error.report.problems.length > 0)
      return { reads: true, problems: error.report.problems }
    if (error instanceof SchemaBootError || error instanceof UpgradeRequiredError)
      return { reads: true, problems: [], reason: error.message }
    throw error
  } finally {
    if (copy) rmSync(copy, { recursive: true, force: true })
  }
}

/** `listed: false` for a command, which is no server of the site's (story 1111). */
export async function bootSchema(
  db: Db,
  config: CromboloConfig,
  { listed = true }: { listed?: boolean } = {},
): Promise<SchemaBoot> {
  const nodeId = config.nodeId
  const own = listed ? {} : { ofCommand: true as const }
  const record = async (state: NodeSchemaState) => {
    if (listed)
      await touchServer(db, {
        nodeId,
        ...state,
        role: config.role,
        cromboloVersion: VERSION,
        place: placeOf(config.siteDir),
      })
  }
  startedHere(config)
  if (!existsSync(config.schemaDir)) {
    // With no files of its own the definitions are the database's, at the version it has them.
    const { version, revision } = await currentSchemaState(db)
    const none = { version: '0', revision: config.schemaRevision }
    const nodeState = {
      ...(compareStates(none, { version, revision }) < 0 ? { version, revision } : none),
      ...own,
    }
    await record(nodeState)
    await ensureSystemMemberTypes(db)
    await ensureSystemContentTypes(db, { commerce: Boolean(config.commerce) })
    return { nodeState, nodeId, report: undefined, compatibilityMode: false }
  }
  const loaded = loadSchemaDirectory(config.schemaDir, {
    componentsDir: config.componentsDir,
  })
  const nodeState = { version: loaded.set.version, revision: config.schemaRevision, ...own }
  await record(nodeState)
  const waiting = config.syncSchemaAtBoot
    ? await db.locks.withLock(Locks.Schema, () => definitionsFinished(db, config))
    : undefined
  if (waiting) {
    logger('schema').warning('Started on the definitions the database has: {why}', {
      why: waitingSaid(waiting),
    })
    // An import's are brought by importing again, which would be held back too.
    if (!waiting.importing)
      holdFilesBack(
        config,
        `The site’s files can’t be read or changed here: ${waitingSaid(waiting)}`,
      )
    await ensureSystemMemberTypes(db)
    await ensureSystemContentTypes(db, { commerce: Boolean(config.commerce) })
    const followed = await followRaised(db, nodeState, VERSION)
    const behind = compareStates(nodeState, await currentSchemaState(db)) < 0
    return { nodeState, nodeId, report: undefined, compatibilityMode: behind, followed }
  }
  if (!config.syncSchemaAtBoot) {
    const followed = await followRaised(db, nodeState, VERSION)
    return { nodeState, nodeId, report: undefined, compatibilityMode: false, followed }
  }

  const node = { nodeId, revision: config.schemaRevision }
  const report = await takenAtStart(db, config, node)
  for (const ahead of report.workflowsAhead ?? [])
    logger('schema').warning(OLDER_THAN_SETTINGS[ahead.how], { ...ahead })
  await ensureSystemMemberTypes(db)
  await ensureSystemContentTypes(db, { commerce: Boolean(config.commerce) })
  const older = report.action === 'skipped-older'
  const followed = older && (await followRaised(db, nodeState, VERSION))
  const boot: SchemaBoot = {
    nodeState,
    nodeId,
    report,
    compatibilityMode: older && compareStates(nodeState, await currentSchemaState(db)) < 0,
    followed,
  }
  if (config.development) {
    // pending-allowed: the findings go to the dashboard, and boot continues.
    boot.check = await checkSchemaDirectory(db, config, node)
    await writeReport(db, boot.check.findings, { source: 'upgrade' })
  }
  return boot
}

export interface SchemaWatcher {
  close(): void
}

/** Re-syncs on every change under `schema/`; development only. */
/** A file of `schema/` the definitions are read from: not generated types. */
const isSchemaSource = (file: string): boolean => file.endsWith('.ts') && !file.endsWith('.d.ts')

export function watchSchema(
  db: Db,
  config: CromboloConfig,
  node: { nodeId: string; revision: string; state?: NodeSchemaState },
  onReport: (report: SyncReport) => void,
): SchemaWatcher | undefined {
  if (!existsSync(config.schemaDir)) return undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let running = false
  let again = false
  let closed = false
  const run = async () => {
    if (closed) return
    if (running) {
      again = true
      return
    }
    running = true
    try {
      const report = await syncSchemaDirectory(db, config, node, { running: true, redirects: true })
      // Still being changed: whatever changes them has this called again.
      if (!report.overtaken) onReport(report)
    } catch (error) {
      if (!closed) logger('schema').error('Watching the schema files failed', { error })
    } finally {
      running = false
      if (again) {
        again = false
        void run()
      }
    }
  }
  const later = () => {
    clearTimeout(timer)
    timer = setTimeout(() => void run(), 150)
  }
  // A definition or set-up file in schema/, and a type beside its template (story 507).
  const watchers = [
    watch(config.schemaDir, { recursive: true }, (_event, file) => {
      if (!file || isSchemaSource(String(file))) later()
    }),
  ]
  if (existsSync(config.componentsDir))
    watchers.push(
      watch(config.componentsDir, { recursive: true }, (_event, file) => {
        if (!file || String(file).endsWith(DEFINITION_EXTENSION)) later()
      }),
    )
  for (const watcher of watchers) watcher.unref()
  return {
    close() {
      closed = true
      clearTimeout(timer)
      for (const watcher of watchers) watcher.close()
    },
  }
}

export interface CachePollerOptions {
  db: Db
  nodeId: string
  nodeState: NodeSchemaState
  /** Recorded in `server` on each poll, so the cluster can be read back by role. */
  role?: string
  /** The id of the folder it runs in, recorded with it. */
  place?(): string | undefined
  /** False for a command's, which is no server of the site's and isn't recorded (story 1111). */
  listed?: boolean
  /**
   * Story 1066: takes up what other servers of this release published. `settle` answers whether
   * this server moved on, and `followed` has it drop what it built before.
   */
  follow?: { settle(): Promise<boolean>; followed(): Promise<void> | void }
  /** Called for instructions other nodes appended. */
  onInstruction(kind: CacheInstructionKind, payload: Record<string, unknown>): void
  /**
   * Instructions this node never read were pruned (story 285). What has a
   * checkpoint catches up by it; what has none has to look again.
   */
  onMissed?(): void
  /**
   * The published cache's freshness (story 174). With it, content and schema
   * instructions only wake the poll: the node compares the latest committed
   * checkpoint with the one it serves, and is told it is behind. Being ordered
   * by commit, the checkpoint cannot skip a change that committed late.
   */
  content?: {
    served(): { checkpoint: number | undefined; builtAt: Date } | undefined
    /** Resolves once the rebuild it starts has finished, so a poll ends caught up. */
    behind(latest: number): Promise<void> | void
    /**
     * Told that every change from the one it serves up to `checkpoint` left the
     * pages alone — media only (story 197) — so its snapshot holds them too.
     */
    covered?(checkpoint: number): void
    /** The database was put back: what is built next is served whatever its checkpoint. */
    putBack?(): Promise<void>
  }
  /** The database was put back (story 1001): what the instructions tell of may all be otherwise. */
  onPutBack?(): void
  /**
   * The media cache (story 197). Every change, this node's own included, is
   * read in checkpoint order: a media change drops the items it names, and a
   * change that empties caches empties it. A gap in the checkpoints, or being
   * further behind than `MEDIA_REPLAY_LIMIT`, empties it too.
   */
  media?: {
    apply(change: { keys: string[]; moved: string[] }): void
    clear(): void
  }
  /**
   * Story 636: stepping aside for an upgrade this node's release cannot follow. `start` is
   * told while the database is still as this node knows it, to collect its holding page, and
   * answers what to say it holds; `stop` when an announced upgrade is withdrawn before it ran.
   * Nothing else of the poll runs while it holds, so the node reads nothing a breaking step
   * may have changed.
   */
  holding?: {
    start(
      announcement: HoldingAnnouncement | undefined,
    ): Promise<Omit<HoldingAck, 'at' | 'release'>>
    stop(): void
  }
  /** How long an upgrade may say nothing before it is taken to have stopped. */
  holdingStaleMs?: number
}

/** A rebuild asked for and not yet served is asked for again after this long. */
const REASK_AFTER_MS = 30_000

/**
 * An upgrade that hasn't said for this long that it is there has stopped (story 966). It says so
 * every ten seconds, and is measured by this server's own clock.
 */
const HOLDING_STALE_MS = 3 * 60_000

/** How often a server making its holding page says it is still there. */
const ALIVE_MS = 2_000

/** Further behind than this many changes, the media cache is emptied rather than replayed. */
export const MEDIA_REPLAY_LIMIT = 5_000

/** Story 1165: tells a media cache what changed since a checkpoint, without waiting for the poll. */
export async function mediaToldSince(
  db: Db,
  media: NonNullable<CachePollerOptions['media']>,
  from: number,
): Promise<void> {
  const latest = await latestCheckpoint(db)
  if (latest - from > MEDIA_REPLAY_LIMIT) return media.clear()
  for (const { kind, payload } of await instructionsBetween(db, from, latest)) {
    const effects = instructionEffects(kind, payload)
    if (effects.media === 'clear') media.clear()
    else if (effects.media !== 'keep') media.apply(effects.media)
  }
}

/**
 * Polls `cache_instruction` from where this node came in; own instructions are
 * skipped. Where the database can notify, a write wakes it at once and the
 * timer is only the fallback.
 */
/** How far behind its cursor the poller looks for a views instruction that committed late. */
const CURSOR_WINDOW = 100

export class CacheInstructionPoller {
  #options: CachePollerOptions
  #cursor = 0
  /** Where this node started: history before it was never this node's to apply. */
  #origin = 0
  /** Ids applied within the window behind the cursor. */
  #seen = new Set<number>()
  #timer: ReturnType<typeof setInterval> | undefined
  #unlisten: (() => Promise<void>) | undefined
  #running: Promise<number> | undefined
  #queued: Promise<number> | undefined
  #behind = false
  #restart = false
  #bootLedgerId = 0
  #readsUnsafe = false
  #holding = false
  /** The announcement last read, and since when it has said nothing new. */
  #heard: { said: string; since: number } | undefined
  /** What this node holds, and the announcement it has told so. */
  #held: Omit<HoldingAck, 'at' | 'release'> | undefined
  #toldFor: string | undefined
  #paused: WritesPaused | undefined
  /** The checkpoint this node last asked its cache to catch up to, and when. */
  #asked: { checkpoint: number; at: number } | undefined
  #catchingUp: Promise<void> | void = undefined
  #latest: number | undefined
  /** The checkpoint whose changes have all been read for the caches; undefined before the start. */
  #followed: number | undefined
  /** Checkpoints read whose changes left the pages alone. */
  #pagesFree = new Set<number>()

  /** The newest instruction read, and what it said: gone or otherwise, the database was put back. */
  #newest: CacheInstruction | undefined

  /** The latest committed content checkpoint, as of the last poll. */
  get latestCheckpoint(): number | undefined {
    return this.#latest
  }

  /** True once an upgrade has moved the database past this node: reads only. */
  get behind(): boolean {
    return this.#behind
  }

  /** True while it is behind on what only a restart brings (story 1109). */
  get restart(): boolean {
    return this.#restart
  }

  /**
   * True once the node is behind and a contract — a framework contract or a
   * site purge — has run since it booted. Expand-only changes leave an old
   * node's reads correct, as-of its own state; a contract removes something it
   * may still read, so only then must it stop serving.
   */
  get readsUnsafe(): boolean {
    return this.#readsUnsafe
  }

  /**
   * Story 636: true while this node stands aside for an upgrade its release cannot follow,
   * from the announcement, or from a breaking step that has passed it, until it is replaced.
   */
  get holding(): boolean {
    return this.#holding
  }

  /** Set while an operator has paused editing cluster-wide, and its end has not passed (story 409). */
  get paused(): WritesPaused | undefined {
    return this.#paused && !pauseEnded(this.#paused) ? this.#paused : undefined
  }

  constructor(options: CachePollerOptions) {
    this.#options = options
  }

  async start(intervalMs: number): Promise<void> {
    this.#bootLedgerId = await latestLedgerId(this.#options.db)
    this.#paused = await readWritesPaused(this.#options.db)
    await this.#startFrom()
    // An answer from before it was started again is no answer.
    if (await readHoldingAnnouncement(this.#options.db))
      await forgetHoldingAcks(this.#options.db, [this.#options.nodeId])
    if (intervalMs > 0) {
      this.#timer = setInterval(() => void this.poll().catch(() => {}), intervalMs)
      this.#timer.unref()
      // Without it the timer still delivers everything, only later.
      this.#unlisten = await this.#options.db
        .listen?.(CACHE_INSTRUCTION_CHANNEL, () => void this.poll().catch(() => {}))
        .catch(() => undefined)
    }
  }

  /**
   * Returns how many foreign instructions were applied. One poll at a time: a
   * call while one runs waits for a single follow-up, so a burst of wake-ups
   * reads the table twice, not once each.
   */
  poll(): Promise<number> {
    if (this.#queued) return this.#queued
    if (!this.#running) return this.#start()
    this.#queued = this.#running
      .catch(() => 0)
      .then(() => {
        this.#queued = undefined
        return this.#start()
      })
    return this.#queued
  }

  #start(): Promise<number> {
    const run = this.#pollOnce().finally(() => {
      if (this.#running === run) this.#running = undefined
    })
    this.#running = run
    return run
  }

  /**
   * The checkpoint, then the instructions. A row can commit after one with a higher id (Postgres
   * hands ids out before commit), so a short window behind the cursor is read again and the ids
   * already seen are skipped.
   */
  async #read(): Promise<[number, CacheInstruction[]]> {
    const { db } = this.#options
    const latest = await latestCheckpoint(db)
    return [latest, await cacheInstructionsAfter(db, Math.max(0, this.#cursor - CURSOR_WINDOW - 1))]
  }

  /** History before now is never this node's to apply; empty caches hold what has committed. */
  async #startFrom(): Promise<void> {
    const { db } = this.#options
    this.#cursor = await latestCacheInstructionId(db)
    this.#origin = this.#cursor
    this.#newest = (await cacheInstructionsAfter(db, this.#cursor - 1))[0]
    this.#followed = await latestCheckpoint(db)
  }

  /**
   * Story 1001: whether the database was put back since the last poll, by whatever means: its
   * count went down, or the newest instruction read isn't there as it was read. An idle site's
   * pruned one reads as that too, which costs a rebuild. docs/operations.md, "Restoring".
   */
  #wasPutBack(latest: number, instructions: readonly CacheInstruction[]): boolean {
    if (this.#followed !== undefined && latest < this.#followed) return true
    const newest = this.#newest
    if (!newest) return false
    const now = instructions.find(({ id }) => id === newest.id)
    return !now || now.createdAt !== newest.createdAt || now.createdBy !== newest.createdBy
  }

  /** Begins again on a database put back: nothing kept from before it is served or waited for. */
  async #startOver(): Promise<void> {
    const { db, content, media, onMissed, onPutBack } = this.#options
    await this.#startFrom()
    this.#seen.clear()
    this.#pagesFree.clear()
    this.#asked = undefined
    const ledger = await latestLedgerId(db)
    if (ledger <= this.#bootLedgerId) {
      this.#bootLedgerId = ledger
      this.#readsUnsafe = false
    }
    media?.clear()
    await content?.putBack?.()
    onMissed?.()
    onPutBack?.()
  }

  async #pollOnce(): Promise<number> {
    const { db, nodeId, nodeState, onInstruction, follow } = this.#options
    const moved = !this.#holding && (await follow?.settle())
    if (await this.#holds()) {
      // Put back from before a later release passed this node, which may read it again (story 1001).
      if (!this.#readsUnsafe || (await latestLedgerId(db)) > this.#bootLedgerId) return 0
      await this.#startOver()
      if (await this.#holds()) return 0
    }
    // Read first: every instruction numbered up to it has committed, and is visible below.
    let [latest, instructions] = await this.#read()
    if (this.#wasPutBack(latest, instructions)) {
      await this.#startOver()
      ;[latest, instructions] = await this.#read()
    }
    // Pruning keeps the newest row, so the log only starts past this node when
    // it lost rows. A gap in ids makes this a false alarm, which costs a look.
    const oldest = await oldestCacheInstructionId(db)
    if (oldest !== undefined && oldest > this.#cursor + 1) this.#options.onMissed?.()
    let applied = 0
    for (const instruction of instructions) {
      if (this.#seen.has(instruction.id) || instruction.id <= this.#origin) continue
      this.#seen.add(instruction.id)
      if (instruction.id > this.#cursor) {
        this.#cursor = instruction.id
        this.#newest = instruction
      }
      if (instruction.createdBy === nodeId) continue
      applied += 1
      // The checkpoint below decides; an instruction about content only woke us.
      if (this.#options.content && instruction.checkpoint !== null) continue
      onInstruction(instruction.kind, instruction.payload)
    }
    for (const id of this.#seen) if (id <= this.#cursor - CURSOR_WINDOW) this.#seen.delete(id)
    await this.#follow(latest)
    if (moved) await follow?.followed()
    this.#catchUp(latest)
    await this.#catchingUp
    this.#catchingUp = undefined
    const served = this.#options.content?.served()
    await this.#touch(
      served?.checkpoint === undefined
        ? undefined
        : { checkpoint: served.checkpoint, at: served.builtAt },
    )
    const current = await currentSchemaState(db)
    const behind = compareStates(nodeState, current) < 0
    await this.#setBehind(behind)
    // Sticky: once a contract has passed this node, no later poll makes its
    // reads trustworthy again — only a replacement node does.
    if (behind && !this.#readsUnsafe)
      this.#readsUnsafe = (await contractsLedgeredAfter(db, this.#bootLedgerId)) > 0
    this.#paused = await readWritesPaused(db)
    return applied
  }

  /**
   * Story 636: whether this node stands aside, read before anything else the poll does. A
   * breaking step announced for a later release, or one that has passed it, and it collects
   * its holding page (only while the database is still as it knows it), says so, and reads
   * nothing more; an announcement withdrawn before any breaking step ran lets it go on.
   */
  async #holds(): Promise<boolean> {
    const { db, nodeId, nodeState } = this.#options
    const current = await currentSchemaState(db)
    const behind = compareStates(nodeState, current) < 0
    if (behind && !this.#readsUnsafe)
      this.#readsUnsafe = (await contractsLedgeredAfter(db, this.#bootLedgerId)) > 0
    const announced = await this.#stillAnnounced()
    const forMe = announced && stepsAsideFor(VERSION, announced) ? announced : undefined
    if (!forMe && !this.#readsUnsafe) {
      if (this.#holding) {
        this.#holding = false
        this.#options.holding?.stop()
        if (this.#toldFor !== undefined) await forgetHoldingAcks(db, [nodeId])
        this.#toldFor = undefined
      }
      return false
    }
    if (!this.#holding) {
      // Collected while it still serves: the page is fetched through this server. However long
      // it takes, an upgrade waiting for it sees that it is there.
      const alive = setInterval(() => void this.#touch().catch(() => {}), ALIVE_MS)
      try {
        this.#held = this.#options.holding
          ? await this.#options.holding.start(this.#readsUnsafe ? undefined : forMe)
          : { pages: 0, bytes: 0, fallback: 'nothing to collect it' }
      } finally {
        clearInterval(alive)
      }
      this.#holding = true
    }
    if (forMe && this.#held && this.#toldFor !== (forMe.id ?? '')) {
      this.#toldFor = forMe.id ?? ''
      await acknowledgeHolding(db, nodeId, {
        ...this.#held,
        at: new Date().toISOString(),
        release: VERSION,
        ...(forMe.id ? { to: forMe.id } : {}),
      })
    }
    await this.#setBehind(behind)
    await this.#touch()
    return true
  }

  async #setBehind(behind: boolean): Promise<void> {
    const { db, nodeState } = this.#options
    this.#restart = behind && (await whyBehind(db, nodeState, VERSION)) === 'restart'
    this.#behind = behind
  }

  async #touch(served?: { checkpoint: number; at: Date }): Promise<void> {
    const { db, nodeId, nodeState, role, place, listed = true } = this.#options
    if (listed)
      await touchServer(db, {
        nodeId,
        ...nodeState,
        role,
        cromboloVersion: VERSION,
        place: place?.(),
        served,
      })
  }

  /**
   * The announcement there is. One whose upgrade has said nothing for minutes, with no breaking
   * step in, is dropped here for every server (story 966): that upgrade was killed.
   */
  async #stillAnnounced(): Promise<HoldingAnnouncement | undefined> {
    const { db, holdingStaleMs = HOLDING_STALE_MS } = this.#options
    const announced = await readHoldingAnnouncement(db)
    if (!announced?.id || announced.broken || announced.done) {
      this.#heard = undefined
      return announced
    }
    const said = `${announced.id} ${announced.beat}`
    if (this.#heard?.said !== said) this.#heard = { said, since: performance.now() }
    if (performance.now() - this.#heard.since < holdingStaleMs) return announced
    if (await holdingStands(db, announced)) return announced
    if (await dropHolding(db, announced.id))
      logger('schema').warning(
        'The upgrade to {release} stopped before it changed anything: this server serves the site again',
        { release: announced.release },
      )
    return readHoldingAnnouncement(db)
  }

  /**
   * Reads every change since the last checkpoint followed, in order: for the
   * media cache, and to know which left the pages alone. Checkpoints count up
   * by one per change, so a number with no instruction was pruned before this
   * node read it, and the media cache cannot know what it missed.
   */
  async #follow(latest: number): Promise<void> {
    const from = this.#followed
    if (from === undefined || latest === from) return
    const media = this.#options.media
    this.#followed = latest
    // Behind a reset count, or too far behind to replay: start the media again.
    if (latest < from || latest - from > MEDIA_REPLAY_LIMIT) {
      media?.clear()
      this.#pagesFree.clear()
      return
    }
    const missed = await instructionsBetween(this.#options.db, from, latest)
    const numbered = new Set(missed.map((instruction) => instruction.checkpoint))
    let gap = false
    for (let checkpoint = from + 1; checkpoint <= latest && !gap; checkpoint++)
      gap = !numbered.has(checkpoint)
    if (gap) media?.clear()
    for (const instruction of missed) {
      const effects = instructionEffects(instruction.kind, instruction.payload)
      if (!effects.pages && instruction.checkpoint !== null)
        this.#pagesFree.add(instruction.checkpoint)
      if (gap || !media || effects.media === 'keep') continue
      if (effects.media === 'clear') media.clear()
      else media.apply(effects.media)
    }
  }

  /**
   * Tells the cache it is behind when the latest committed checkpoint is past
   * the one it serves, and any changes between left pages alone. A cache that
   * has not been built yet is left to build on its first read. A request not
   * served within a while is made again, so a failed rebuild is retried.
   */
  #catchUp(latest: number) {
    const content = this.#options.content
    if (!content) return undefined
    this.#latest = latest
    let served = content.served()
    if (served?.checkpoint === undefined) return served
    let covered = served.checkpoint
    while (this.#pagesFree.has(covered + 1)) covered += 1
    for (const checkpoint of this.#pagesFree)
      if (checkpoint <= covered) this.#pagesFree.delete(checkpoint)
    if (covered > served.checkpoint) {
      content.covered?.(covered)
      served = content.served() ?? served
    }
    if (covered >= latest) return served
    const asked = this.#asked
    if (!asked || asked.checkpoint < latest || Date.now() - asked.at > REASK_AFTER_MS) {
      this.#asked = { checkpoint: latest, at: Date.now() }
      this.#catchingUp = content.behind(latest)
    }
    return served
  }

  stop(): void {
    if (this.#timer) clearInterval(this.#timer)
    this.#timer = undefined
    void this.#unlisten?.().catch(() => {})
    this.#unlisten = undefined
  }
}

export interface SchemaImportResult {
  /** Files copied down from the store; undefined when the schema is a directory. */
  materialised: number | undefined
  /** How the files compare with the live database, from the same check that gates an upgrade. */
  classification: ChangeClass
  /** Findings a person should see before this is applied. */
  findings: Finding[]
  /** Undefined for a dry run, which asks what would happen without doing it. */
  report: SyncReport | undefined
}

/**
 * Applies the schema files to the database at runtime, rather than only at boot.
 *
 * This is what makes the files the source of truth rather than a projection of
 * the database: a definition edited in a commit, published by another node, or written
 * by the backoffice arrives here and is imported the same way, through one path.
 *
 * Deliberately never automatic. It runs when someone asks, or when an operation
 * needs it — publishing type changes, say — because
 * importing a half-finished schema underneath an editor mid-save is worse than
 * importing a minute later.
 *
 * `nodeState` is refreshed in place on success: the poller, `/health` and the
 * published-content source all hold that one object, and without it a node that
 * has just imported its own change would immediately judge itself behind and
 * drain.
 */
export async function importSchema(
  db: Db,
  config: CromboloConfig,
  boot: { nodeId: string; nodeState: NodeSchemaState },
  options: {
    dryRun?: boolean
    materialise?: boolean
    forceRetireTypes?: boolean
    answersAccepted?: readonly string[]
  } = {},
): Promise<SchemaImportResult> {
  // A caller that has just written into the directory says not to, or the store's
  // older copy would be laid over its write.
  const materialised = options.materialise === false ? undefined : await useSchemaStore(config)
  if (!existsSync(config.schemaDir)) {
    return { materialised, classification: 'none', findings: [], report: undefined }
  }

  const node = {
    nodeId: boot.nodeId,
    revision: config.schemaRevision,
    state: boot.nodeState,
  }
  const check = await checkSchemaDirectory(db, config, node)
  if (options.dryRun) {
    return {
      materialised,
      classification: check.classification,
      findings: check.outstanding,
      report: undefined,
    }
  }

  const report = await syncSchemaDirectory(db, config, node, {
    running: true,
    redirects: true,
    ...(options.forceRetireTypes ? { forceRetireTypes: true } : {}),
    ...(options.answersAccepted ? { answersAccepted: options.answersAccepted } : {}),
  })
  return {
    materialised,
    classification: check.classification,
    findings: check.outstanding,
    report,
  }
}
