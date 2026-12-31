/**
 * What an environment actually resolved to, without booting it.
 *
 * Everything here is already knowable — which database, which schema state,
 * what is pending, what is outstanding — but until now only by starting a
 * server and reading its banner, which is no use when the question is *why* it
 * will not start.
 *
 * Nothing in here writes. `bootstrapDatabase` migrates and seeds, so it is
 * deliberately not used: asking a production node how it is must never be the
 * thing that changes it.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createExtensionRegistry } from '@crombolo/backoffice-host/registry'
import { ObjectTypes } from '@crombolo/core'
import {
  type AfterStanding,
  afterStandings,
  connect,
  currentSchemaState,
  type Db,
  INITIAL_STATE,
  liveNodes,
  type MemoryStanding,
  memoryStandings,
  RESTART_TO_TAKE,
  readLedger,
  readReport,
  readState,
  sql,
  TransferRunRepository,
} from '@crombolo/data'
import { loadActions } from '@crombolo/render'
import { loadSchemaDirectory } from '@crombolo/schema'
import { overlapWarning, readBackOfficeOverlap } from './back-office-nodes.ts'
import {
  type CromboloConfig,
  describeDatabase,
  retiredSettingAdvice,
  retiredSettings,
  VERSION,
} from './config.ts'
import { BundleConfigurationError, pendingTablesSteps, tablesChainsFor } from './custom-tables.ts'
import { frameworkStanding } from './database.ts'
import { type EmailAvailability, emailAvailability, resolveEmailPort } from './email.ts'
import { siteEmail } from './email-settings.ts'
import { bundlesWithMergeChoices, mergeChoicesIgnored } from './extension-shape.ts'
import { liveInterceptions } from './live-interceptions.ts'
import { NOT_INSTALLED_YET, packagesWait } from './packages-wait.ts'
import { restartPending, restartPendingSays } from './restart-pending.ts'
import { type Unopened, unopenedHere, unopenedSays } from './sealed-here.ts'
import { needsRestart } from './servers-to-restart.ts'
import { type SettingsAttention, settingsAttention } from './settings-attention.ts'
import { MEMORY_WORDS } from './site-memory.ts'
import { upgradeStanding } from './upgrade-holding.ts'
import { assertViewRuntime } from './view-runtime.ts'
import { webhookFileLeftSays, webhookFilesLeft } from './webhook-files-moved.ts'

export interface SiteStatus {
  site: {
    name: string
    dir: string
    components: string
    schema: string
    /** Where views are snapshotted so an edit needs no restart. */
    componentsCache: string
    /** Always on since story 1114; kept for what reads it. */
    workspaces: { on: boolean }
  }
  database: {
    dialect: string
    description: string
    reachable: boolean
    /** Why it could not be read, when it could not. */
    problem?: string
    installed: boolean
  }
  schema: {
    /** The version in `schema/schema.ts`, and the revision this node deploys at. */
    files?: string
    revision: string
    /** What the database is at, when it is installed. */
    database?: { version: string; revision: string }
    /** The database is ahead of the files: this node reads and refuses writes. */
    compatibilityMode: boolean
    /** The files are ahead: a sync or an upgrade is pending. */
    pending: boolean
  }
  /**
   * The framework's steps still to run; or, on a database a newer release moved on by expands
   * alone, those steps, which this release runs on as they are (story 468).
   */
  framework: { pending: string[]; ahead: string[] }
  /**
   * Each wired bundle that owns tables, by id: its chain's state and the steps
   * still to run. Only a node that mounts bundles applies them, so this is what
   * such a node would refuse to boot over in production.
   */
  bundles: Record<string, { name: string; state: string | null; pending: string[] }>
  content: { documents: number; media: number; elements: number; lastImport?: string }
  /**
   * Open findings by kind. `auto` ones are reported, not counted against the
   * site: "this page is new here" is a note, not a thing to fix.
   */
  findings: { blocking: number; person: number; auto: number; resolved: number }
  versions: { crombolo: string; backoffice?: string; bun: string }
  /** Story 636: each server seen running lately, and its release; null from before releases were recorded. */
  servers: Array<{
    nodeId: string
    role: string | null
    release: string | null
    older: boolean
    /** Of this release, and taking no writes until it is restarted (story 1109). */
    restart: boolean
  }>
  /**
   * Story 699: the memory limit known here and whether a supervisor restarts the site, as this
   * environment says, and how each running server stands against its own limit.
   */
  memory: { limitMb: number | null; supervised: boolean; servers: MemoryStanding[] }
  /** Story 772: what `after()` was given that each running server has lost since it started. */
  after: { lost: number; servers: AfterStanding[] }
  /**
   * Story 623: two or more servers serving the back office together past a deploy's length,
   * and since when; null otherwise. A warning: it changes nothing the command exits with.
   */
  backOffice: { nodes: string[]; since: string; warning: string } | null
  /**
   * Whether e-mail can leave this site, and what is unavailable when it cannot.
   * Not a problem — no e-mail is a valid configuration — so it is reported
   * rather than counted against the site.
   */
  email: EmailAvailability
  /** Story 602: the Settings cards whose feature needs a secret that is not set. */
  attention: SettingsAttention[]
  /** Anything that would stop this site working, in the order worth fixing. */
  problems: string[]
  /**
   * What is worth fixing but stops nothing, such as a setting no longer read. Changes nothing
   * the command exits with.
   */
  warnings: string[]
  /** What can't be opened with the site's secret key (story 1267): each a warning too. */
  unopened: Unopened[]
  /**
   * Story 727: what would be intercepted on the live site: the config's rule for where to
   * intercept, and each action whose rule (its own, else the config's) would. A warning.
   */
  interceptOnLive: { config: boolean; actions: string[] }
}

/** `1.1.0` against `1.0.0`: which way round the two versions are. */
function compareVersions(a: string, b: string): number {
  const parts = (value: string) => value.split('.').map((part) => Number(part) || 0)
  const [left, right] = [parts(a), parts(b)]
  for (let i = 0; i < Math.max(left.length, right.length); i++) {
    const difference = (left[i] ?? 0) - (right[i] ?? 0)
    if (difference !== 0) return difference
  }
  return 0
}

async function contentCounts(db: Db): Promise<SiteStatus['content']> {
  const rows = await db.q
    .selectFrom('node')
    .select(['node_object_type', sql<number>`COUNT(*)`.as('n')])
    .where('trashed', '=', db.dialect.boolValue(false) as boolean)
    .groupBy('node_object_type')
    .execute()
  const of = (objectType: string) =>
    Number(rows.find((row) => row.node_object_type === objectType)?.n ?? 0)
  return {
    documents: of(ObjectTypes.Document),
    media: of(ObjectTypes.Media),
    elements: of(ObjectTypes.Element),
  }
}

/** The Umbraco release the vendored client was built from, which is a fact about this deployment too. */
export function backofficeVersion(): string | undefined {
  for (const base of [join(import.meta.dir, '..', '..'), process.cwd()]) {
    const file = join(base, 'backoffice-dist', 'dist', 'VERSION')
    if (!existsSync(file)) continue
    try {
      return readFileSync(file, 'utf8').trim().split('@').pop() || undefined
    } catch {
      return undefined
    }
  }
  return undefined
}

export async function siteStatus(config: CromboloConfig): Promise<SiteStatus> {
  const loaded = existsSync(config.schemaDir)
    ? loadSchemaDirectory(config.schemaDir, {
        componentsDir: config.componentsDir,
      })
    : undefined
  const status: SiteStatus = {
    site: {
      name: config.siteName,
      dir: config.siteDir,
      components: config.componentsDir,
      schema: config.schemaDir,
      componentsCache: config.componentsCacheDir,
      workspaces: { on: true },
    },
    database: {
      dialect: config.dialect,
      description: describeDatabase(config),
      reachable: false,
      installed: false,
    },
    schema: {
      files: loaded?.set.version,
      revision: config.schemaRevision,
      compatibilityMode: false,
      pending: false,
    },
    framework: { pending: [], ahead: [] },
    bundles: {},
    content: { documents: 0, media: 0, elements: 0 },
    findings: { blocking: 0, person: 0, auto: 0, resolved: 0 },
    versions: { crombolo: VERSION, backoffice: backofficeVersion(), bun: Bun.version },
    servers: [],
    memory: {
      limitMb: config.memory.limitMb ?? null,
      supervised: config.memory.supervised,
      servers: [],
    },
    after: { lost: 0, servers: [] },
    backOffice: null,
    email: emailAvailability(resolveEmailPort(config)),
    attention: [],
    problems: [],
    warnings: [],
    unopened: [],
    interceptOnLive: { config: false, actions: [] },
  }
  const attend = (siteSearch?: Parameters<typeof settingsAttention>[0]['siteSearch']) => {
    status.attention = settingsAttention({
      email: status.email,
      commerce: config.commerce,
      analytics: config.analytics.tools,
      secretKey: config.secretKey,
      ...(siteSearch ? { siteSearch } : {}),
    })
  }
  attend()
  // Story 708: a webhook file left after the upgrade moved it into the database.
  status.warnings.push(...webhookFilesLeft(config.schemaDir).map(webhookFileLeftSays))
  const waiting = config.siteDir ? restartPending(config.siteDir) : undefined
  if (waiting) status.warnings.push(restartPendingSays(waiting))
  const packages = config.siteDir ? packagesWait(config.siteDir) : undefined
  if (packages && !packages.installed) status.warnings.push(NOT_INSTALLED_YET)
  // A setting gone, which the site still sets (story 670), and an extension's mergeChoices (786).
  status.warnings.push(
    ...retiredSettings(config).map(
      (name) => `${name} is no longer read: ${retiredSettingAdvice(name)}.`,
    ),
    ...bundlesWithMergeChoices(
      config.bundles,
      createExtensionRegistry(config.siteDir, { cache: false }).bundles().bundles,
    ).map(mergeChoicesIgnored),
  )
  // Story 727: the rules for where to intercept, asked as the live site would ask them.
  const live = liveInterceptions(
    config.interceptIn,
    await loadActions(config.componentsDir).catch(() => undefined),
  )
  status.interceptOnLive = { config: live.config, actions: live.actions }
  status.warnings.push(...live.warnings)

  // Opening a SQLite file creates it, which is a change — and the question
  // "what is this environment?" must not be the thing that makes one.
  // Checked here as well as at boot, so a deploy learns before it serves: a
  // views cache the JSX runtime does not resolve from fails every render.
  try {
    assertViewRuntime(config.componentsCacheDir)
  } catch (error) {
    status.problems.push((error as Error).message.split('\n')[0] as string)
  }

  if (
    config.dialect === 'sqlite' &&
    config.sqliteFile !== ':memory:' &&
    !existsSync(config.sqliteFile)
  ) {
    status.database.reachable = true
    status.problems.push('there is no database yet; `crombolo start` will create one')
    return status
  }

  let db: Db | undefined
  try {
    db = await connect({ dialect: config.dialect, file: config.sqliteFile })
    status.database.reachable = true
    try {
      status.database.installed = (await readState(db)) !== INITIAL_STATE
    } catch {
      // Reachable, with no tables in it at all: not installed, rather than
      // unreachable. A half-finished install looks like this.
      status.database.installed = false
    }

    status.framework = await frameworkStanding(db)
    if (status.database.installed) {
      for (const node of await liveNodes(db, { seenWithinMs: 60_000 }).catch(() => [])) {
        const older = !node.cromboloVersion || compareVersions(node.cromboloVersion, VERSION) < 0
        const restart = !older && (await needsRestart(db, node).catch(() => false))
        status.servers.push({
          nodeId: node.nodeId,
          role: node.role,
          release: node.cromboloVersion,
          older,
          restart,
        })
        if (older)
          status.problems.push(
            `the server ${node.nodeId} runs ${node.cromboloVersion ?? 'an earlier release'}: replace it with one on ${VERSION}`,
          )
        if (restart) status.problems.push(`the server ${node.nodeId} ${RESTART_TO_TAKE}`)
      }
      const upgrade = await upgradeStanding(db).catch(() => undefined)
      if (upgrade) (upgrade.stopped ? status.problems : status.warnings).push(upgrade.says)
      status.memory.servers = await memoryStandings(db).catch(() => [])
      for (const { nodeId, state } of status.memory.servers)
        if (state !== 'ok') status.warnings.push(`${nodeId}: ${MEMORY_WORDS[state]}`)
      const servers = await afterStandings(db).catch(() => [])
      status.after = { lost: servers.reduce((sum, { lost }) => sum + lost, 0), servers }
      const overlap = await readBackOfficeOverlap(db).catch(() => undefined)
      if (overlap)
        status.backOffice = {
          nodes: overlap.nodes,
          since: overlap.since,
          warning: overlapWarning(overlap),
        }
    }
    if (!status.database.installed) {
      status.problems.push('the database is not installed yet; `crombolo start` will install it')
      return status
    }
    // Story 340: e-mail may be set up in Settings, which only the database knows.
    status.email = emailAvailability(await siteEmail(db, config).catch(() => undefined))
    status.unopened = await unopenedHere(db, config).catch(() => [])
    status.warnings.push(...status.unopened.map(unopenedSays))
    try {
      attend(config.search.site?.({ db }))
    } catch {
      attend()
    }
    if (status.framework.pending.length > 0 && !config.development)
      status.problems.push(
        `${status.framework.pending.length} framework migration(s) pending: run \`crombolo upgrade\``,
      )

    try {
      const chains = tablesChainsFor(config)
      for (const chain of chains)
        status.bundles[chain.id] = { name: chain.name, state: null, pending: [] }
      for (const bundle of await pendingTablesSteps(db, chains)) {
        status.bundles[bundle.id] = {
          name: bundle.name,
          state: bundle.state,
          pending: bundle.pending.map((step) => step.name),
        }
        if (bundle.pending.length > 0 && !config.development)
          status.problems.push(
            `${bundle.id === 'site' ? "the site's own tables have" : `the bundle "${bundle.id}" has`} ${bundle.pending.length} step(s) pending: run \`crombolo upgrade\``,
          )
      }
    } catch (error) {
      if (error instanceof BundleConfigurationError)
        for (const problem of error.problems) status.problems.push(problem)
      else status.problems.push((error as Error).message)
    }

    const state = await currentSchemaState(db)
    status.schema.database = { version: state.version, revision: state.revision }
    if (loaded) {
      const difference = compareVersions(loaded.set.version, state.version)
      status.schema.compatibilityMode = difference < 0
      status.schema.pending =
        difference > 0 || (difference === 0 && config.schemaRevision > state.revision)
      if (status.schema.compatibilityMode)
        status.problems.push(
          `the database is at ${state.version} and these files are ${loaded.set.version}: reads only, writes refused with 409`,
        )
      if (status.schema.pending)
        status.problems.push(
          'schema/ is ahead of the database: run `crombolo upgrade check` to see what it would do',
        )
      for (const problem of loaded.problems)
        status.problems.push(`${problem.file}: ${problem.message}`)
    }

    status.content = await contentCounts(db)
    const [run] = await new TransferRunRepository(db).recent(1)
    if (run) status.content.lastImport = run.startedAt.toISOString()

    const open = await readReport(db)
    const all = await readReport(db, { includeResolved: true })
    const of = (kind: string) => open.filter((finding) => finding.kind === kind).length
    status.findings = {
      blocking: of('blocking'),
      person: of('person'),
      auto: of('auto'),
      resolved: all.length - open.length,
    }
    const wanting = status.findings.blocking + status.findings.person
    if (wanting > 0)
      status.problems.push(
        `${wanting} finding(s) need somebody: \`crombolo upgrade check\` or the Upgrades and imports dashboard`,
      )
    // Read so that a database whose ledger cannot be read is noticed here
    // rather than at the next upgrade.
    await readLedger(db)
  } catch (error) {
    status.database.problem = (error as Error).message
    status.problems.push(
      status.database.reachable
        ? `the database could not be read: ${(error as Error).message}`
        : `the database cannot be reached: ${(error as Error).message}`,
    )
  } finally {
    // One exit, so a connection is never left open: on Postgres a leaked
    // session blocks the next `DROP SCHEMA`, and the symptom is a test run
    // that slows to a crawl rather than anything that looks like this.
    await db?.close()
  }
  return status
}
