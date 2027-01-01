/**
 * Settings → Developers → Schema (story 342): the site's schema folder
 * downloaded, and schema files uploaded from elsewhere, held until an
 * administrator approves them on the Upgrades and imports dashboard.
 *
 * An upload changes nothing. It is checked against the site, laid over a copy
 * of `schema/`, and kept in `key_value` with its findings in the change report,
 * so any node can show and apply it. Applying runs the sync a deploy runs, and the
 * files are in `schema/` once the database has them (story 1097).
 * Only definitions in the folder's own layout are taken: `migrations/` is code,
 * and an upload never brings code.
 *
 * The command line reads the files and changes them by the definition (story
 * 374): an edit names each file it writes or removes, with a hash of what it
 * expects there, and is applied at once, as a type saved in the back office is.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { isPathPart, type SchemaWorkflow } from '@crombolo/core'
import {
  type AnswersLost,
  ApprovalRepository,
  answersLostWords,
  compareStates,
  currentSchemaState,
  type Db,
  type Finding,
  type NodeSchemaState,
  notAccepted,
  now,
  readReport,
  UserGroupRepository,
  WorkspaceFileRepository,
  writeReport,
} from '@crombolo/data'
import {
  bringWorkflowsLevel,
  isSetupFile,
  loadSchemaDirectory,
  nextSchemaVersion,
  parseSettingsFile,
  type SchemaUpgradedFrom,
  type SchemaUrls,
  type SyncReport,
  stopsChange,
  TYPE_IN_USE,
  validateSchemaSet,
  WORKFLOWS_DIR,
} from '@crombolo/schema'
import { recordAudit } from './adapters/audit.ts'
import type { CromboloConfig } from './config.ts'
import {
  COMPONENTS_PREFIX,
  componentDefinitionFiles,
  isComponentSetupKey,
  openDefinitionTree,
  shownProblems,
  withDefinitionTree,
} from './definition-tree.ts'
import { definitionsNotReady } from './definitions-waiting.ts'
import { settingsAt } from './mains-version.ts'
import { filesInTheWay } from './scheduled-in-main.ts'
import { checkSchemaDirectory } from './schema.ts'
import { filesHeldBack } from './schema-follow.ts'
import { type DefinitionDirs, inCopy, NotTaken, savedSynced, wasTaken } from './synced-save.ts'
import { type WorkflowsNow, workflowsNow } from './workflows-now.ts'
import { readZip, writeZip, ZipError } from './zip.ts'

const KEY = 'crombolo:schema-import'
const SCOPE = 'schema'

/** Bounds on an upload, well past any real site's schema. */
export const UPLOAD_LIMITS = {
  maxUploadBytes: 10 * 1024 * 1024,
  maxEntries: 2000,
  maxEntryBytes: 1024 * 1024,
  maxTotalBytes: 20 * 1024 * 1024,
}

/**
 * Folders of set-up files (stories 502, 503), each file directly inside. Types, forms
 * and workflows are code, kept in `components/` (stories 520, 527), so they are not here,
 * but for member types: the site's settings, at any depth (story 540). Webhooks are each
 * environment's own (story 708), so the zip carries none.
 */
const SET_UP = new Set(['user-groups'])
const MEMBER_TYPES = 'member-types'
const TOP = ['schema.ts', 'languages.ts']

/** Where a file belongs in `schema/`, or undefined when the layout has no place for it. */
export function schemaPathOf(path: string): string | undefined {
  const parts = path.replaceAll('\\', '/').split('/').filter(Boolean)
  if (parts[0] === 'schema') parts.shift()
  if (parts.length === 0 || !parts.every((part) => isPathPart(part) && !part.startsWith('.')))
    return undefined
  const name = parts.at(-1) as string
  if (parts.length === 1) return TOP.includes(name) ? name : undefined
  const [folder = ''] = parts
  if (folder === MEMBER_TYPES) return name.endsWith('.type.ts') ? parts.join('/') : undefined
  return SET_UP.has(folder) && parts.length === 2 && isSetupFile(name) ? parts.join('/') : undefined
}

/** Every definition under `dir` in the schema folder's layout, by its `/`-separated path in it. */
export function schemaFilesIn(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (at: string) => {
    if (!existsSync(at)) return
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.name.startsWith('.') || entry.name === 'node_modules') continue
      const path = join(at, entry.name)
      if (entry.isDirectory()) walk(path)
      else {
        const rel = relative(dir, path).split(sep).join('/')
        if (schemaPathOf(rel) === rel) out.set(rel, readFileSync(path, 'utf8'))
      }
    }
  }
  walk(dir)
  return out
}

export interface SchemaActor {
  id: string | null
  name: string
  ipAddress?: string | null
}

interface Pending {
  fileName: string
  files: Record<string, string>
  added: string[]
  changed: string[]
  uploadedBy: string
  uploadedAt: string
}

/** A waiting import, as the Upgrades and imports dashboard shows it. */
export interface PendingSchemaImportView {
  fileName: string
  added: string[]
  changed: string[]
  uploadedBy: string
  uploadedAt: string
  /** A finding stops it until the files change. */
  blocked: boolean
}

export type SchemaOutcome<T = object> =
  | ({ ok: true } & T)
  | {
      ok: false
      status: number
      message: string
      problems?: string[]
      code?: string
      /** What members have filled in that it would take away, where that is why. */
      lost?: readonly AnswersLost[]
    }

const refused = (status: number, message: string, problems?: string[], code?: string) =>
  ({
    ok: false,
    status,
    message,
    ...(problems ? { problems } : {}),
    ...(code ? { code } : {}),
  }) as const

/** Refused as members have filled in what would go: how to say that it may is each of these' `id`. */
const losesAnswers = (lost: readonly AnswersLost[]) => ({
  ...refused(
    409,
    'Members have filled in what this would take away.',
    lost.map(answersLostWords),
    'loses-answers',
  ),
  lost,
})

const WORKFLOWS_PREFIX = `${COMPONENTS_PREFIX}${WORKFLOWS_DIR}/`

const isMemberTypePath = (path: string) =>
  path.startsWith(`${MEMBER_TYPES}/`) && schemaPathOf(path) === path

/** Whether a path is a workflow's file, as a site keeps it: `components/workflows/news.ts`. */
export const isWorkflowPath = (path: string): boolean =>
  path.startsWith(WORKFLOWS_PREFIX) &&
  path.split('/').every((part) => isPathPart(part) && !part.startsWith('.')) &&
  isComponentSetupKey(path)

const isEditPath = (path: string) => schemaPathOf(path) === path || isWorkflowPath(path)

/** The workflows of `after` that are new or otherwise than before, and those before that it lacks. Pure. */
export function workflowsChanged(
  before: readonly SchemaWorkflow[],
  after: readonly SchemaWorkflow[],
): { written: SchemaWorkflow[]; gone: SchemaWorkflow[] } {
  const keyOf = ({ key, alias }: SchemaWorkflow) => (key ?? alias).toLowerCase()
  const was = new Map(before.map((one) => [keyOf(one), JSON.stringify(one)]))
  const is = new Set(after.map(keyOf))
  return {
    written: after.filter((one) => was.get(keyOf(one)) !== JSON.stringify(one)),
    gone: before.filter((one) => !is.has(keyOf(one))),
  }
}

/** The rest of these files would undo what was changed since: the edit is of them all. */
export const FILES_BEHIND =
  "The files here are older than the site's definitions, so nothing was changed. Bring what was changed since into them first."

const SET_BY_CODE = [
  { what: 'Workflows', folder: 'components/workflows/', is: isWorkflowPath },
  { what: 'Member types', folder: 'schema/member-types/', is: isMemberTypePath },
  {
    what: 'User groups',
    folder: 'schema/user-groups/',
    is: (path: string) => /^(schema\/)?user-groups\//.test(path),
  },
]

/** What an edit of these files is told where the site's code alone sets them. Pure. */
export function setByCode(paths: readonly string[]): string {
  const kinds = SET_BY_CODE.filter(({ is }) => paths.some(is))
  if (kinds.length === 0 || !paths.every((path) => kinds.some(({ is }) => is(path))))
    return "This site's schema changes only with a deploy, so it can't be changed here."
  const named = kinds.map(({ what }, at) => (at === 0 ? what : what.toLowerCase())).join(' and ')
  const folders = kinds.map(({ folder }) => folder).join(' and ')
  return `${named} can't be changed here, as this site's code sets them. Change them in ${folders} then restart the server.`
}

/** How the audit log says where a change came from. */
const FROM: Record<SchemaEditBy, string> = {
  schema: 'from the command line',
  administrator: 'from the command line',
  host: "by the site's host",
}

/** What an edit's check found. */
export interface EditFound {
  problems: readonly string[]
  findings: ReadonlyArray<
    Pick<Finding, 'kind' | 'code' | 'message'> &
      Partial<Pick<Finding, 'subjectType' | 'subjectName'>>
  >
  answers: readonly AnswersLost[]
  /** The user groups its workflows name that the site lacks. */
  unknown: readonly string[]
}

/** Whether an edit goes ahead, by what its check found: what of members' answers may go, or why not. Pure. */
export function editDecided(
  asked: Pick<SchemaEdit, 'accept' | 'retire' | 'check'>,
  { problems, findings, answers, unknown }: EditFound,
): { accept: string[]; retire: boolean } | Extract<SchemaOutcome, { ok: false }> {
  if (problems.length > 0)
    return refused(400, 'The site would not accept it.', problems.slice(0, 50), 'problems')
  if (unknown.length > 0)
    return refused(
      409,
      `There is no user group ${unknown.map((alias) => `"${alias}"`).join(', ')} on this site.`,
      undefined,
      'unknown-group',
    )
  const types = answers.filter(({ field }) => field === null)
  const accept = [...(asked.accept ?? []), ...(asked.retire ? types.map(({ id }) => id) : [])]
  const asks = notAccepted(answers, accept)
  const retired = types.filter((one) => asked.check || !asks.includes(one)).map(({ type }) => type)
  const goes = (f: EditFound['findings'][number]) =>
    f.code === TYPE_IN_USE &&
    (asked.retire === true ||
      (f.subjectType === 'member-type' && retired.includes(f.subjectName ?? '')))
  const stopping = findings.filter((f) => stopsChange(f) && !goes(f))
  if (stopping.length > 0)
    return refused(
      409,
      stopping.every((f) => f.code === 'sync-refused')
        ? 'The site would not accept it.'
        : "It would change the site's content.",
      stopping.map((f) => f.message),
      stopping.some((f) => f.code === TYPE_IN_USE) ? 'removed-with-content' : 'blocked',
    )
  return asks.length > 0 && !asked.check
    ? losesAnswers(asks)
    : { accept, retire: asked.retire === true || retired.length > 0 }
}

/** Why an edit is refused before it is read against the site, or undefined. Pure. */
export function editProblem({ edits }: SchemaEdit, by: SchemaEditBy) {
  const paths = Object.keys(edits)
  const listed = (wrong: string[], why: string) =>
    wrong.slice(0, 20).map((path) => `${path}: ${why}`)
  if (by === 'schema') {
    const wrong = paths.filter((path) => schemaPathOf(path) !== path)
    if (wrong.length > 0)
      return refused(
        400,
        'Only schema files can be changed, in the folders a schema folder has.',
        listed(wrong, 'not a schema file'),
      )
  } else {
    const workflows = paths.filter(isWorkflowPath)
    if (by === 'host' && workflows.length > 0)
      return refused(
        400,
        "Workflows can't be set by this call. An administrator changes them.",
        listed(workflows, 'a workflow'),
      )
    const wrong = paths.filter((path) => !isMemberTypePath(path) && !isWorkflowPath(path))
    if (wrong.length > 0)
      return refused(
        400,
        by === 'host'
          ? 'Only member types can be set by this call.'
          : 'Only member types and workflows can be changed so.',
        listed(wrong, by === 'host' ? 'not a member type' : 'not a member type or a workflow'),
      )
  }
  const texts = Object.values(edits).filter((text): text is string => text !== null)
  if (
    paths.length > UPLOAD_LIMITS.maxEntries ||
    texts.some((text) => text.length > UPLOAD_LIMITS.maxEntryBytes) ||
    texts.reduce((sum, text) => sum + text.length, 0) > UPLOAD_LIMITS.maxTotalBytes
  )
    return refused(413, 'That is too large to be a schema.')
  return edits['schema.ts'] === null
    ? refused(400, "The site's settings are kept: they can be changed, not removed.")
    : undefined
}

/** The files an edit wrote and removed, for the audit log. Pure. */
const editSaid = (edits: SchemaWrites): string => {
  const named = (gone: boolean) =>
    Object.keys(edits)
      .filter((path) => (edits[path] === null) === gone)
      .sort()
      .join(', ')
  return [named(false) && `wrote ${named(false)}`, named(true) && `removed ${named(true)}`]
    .filter(Boolean)
    .join('; ')
}

/** The hash an edit's `base` names a file by; null for no file. */
export const schemaFileHash = (text: string | undefined): string | null =>
  text === undefined ? null : createHash('sha256').update(text).digest('hex')

/** Files written (text) or removed (null), by their path in `schema/`. */
export type SchemaWrites = Record<string, string | null>

/** A change to `schema/` by the definition, from the command line (story 374). */
export interface SchemaEdit {
  edits: SchemaWrites
  /** What each file is expected to hold now, by `schemaFileHash`; absent, it is not checked. */
  base?: Record<string, string | null>
  /** Retire a type the edit removes though items of it exist. */
  retire?: boolean
  /** Remove a definition though an open workspace changed it: an administrator's, as a delete's. */
  force?: boolean
  /** What members have filled in that may go, by the id each was shown with (story 1256). */
  accept?: readonly string[]
  /** Says what members would lose rather than refuse for it; with `dryRun`. */
  check?: boolean
  dryRun?: boolean
}

/** Who sets a definition, and so which they may (story 1256). */
export type SchemaEditBy =
  /** Whoever changes the site's schema: every file of `schema/`. */
  | 'schema'
  /** An administrator, on a hosted site: its member types and workflows. */
  | 'administrator'
  /** The code that runs the site: its member types, whatever `schemaWritable` says. */
  | 'host'

export interface SchemaEditResult {
  changed: boolean
  /** What the sync did; absent for a dry run or no change. */
  action?: string
  /** The schema's version after it, or as it would be. */
  version: string
  /** What the check said the change does to the site's content. */
  findings: string[]
  /** What members have filled in that goes. */
  lost: readonly AnswersLost[]
  /** The workflows it removes, with how many requests wait on each: they are withdrawn. */
  withdraws: Array<{ workflow: string; name: string; requests: number }>
}

export function createSchemaTransfer(
  db: Db,
  config: CromboloConfig,
  options: {
    boot: { nodeId: string; nodeState: NodeSchemaState }
    /** What the server does after any schema sync: caches, redirects. */
    afterApply?: (report: SyncReport | undefined) => Promise<void>
  },
) {
  const audit = (
    actor: SchemaActor,
    action: string,
    detail: string,
    source: 'request' | 'job' = 'request',
  ) =>
    recordAudit(db, {
      category: 'schema',
      action,
      entityType: 'Schema',
      entityName: 'Schema',
      detail,
      source,
      userKey: actor.id,
      userName: actor.name,
      ipAddress: actor.ipAddress ?? null,
      forwardedFor: null,
    })

  async function read(): Promise<Pending | undefined> {
    const row = await db.q
      .selectFrom('key_value')
      .select('value')
      .where('key', '=', KEY)
      .executeTakeFirst()
    try {
      return row?.value ? (JSON.parse(row.value) as Pending) : undefined
    } catch {
      return undefined
    }
  }

  async function write(pending: Pending | undefined): Promise<void> {
    await db.q.deleteFrom('key_value').where('key', '=', KEY).execute()
    if (pending)
      await db.q
        .insertInto('key_value')
        .values({ key: KEY, value: JSON.stringify(pending), update_date: now(db) })
        .execute()
  }

  /** Where a path of an edit is on disk, and by which key the site knows it. */
  const fileAt = (path: string) =>
    path.startsWith(COMPONENTS_PREFIX)
      ? join(config.componentsDir, path.slice(COMPONENTS_PREFIX.length))
      : join(config.schemaDir, path)
  const keyOf = (path: string) => (path.startsWith(COMPONENTS_PREFIX) ? path : `schema/${path}`)
  const textAt = (path: string) => {
    const file = fileAt(path)
    return existsSync(file) ? readFileSync(file, 'utf8') : undefined
  }

  const layout = {
    siteDir: config.siteDir,
    schemaDir: config.schemaDir,
    componentsDir: config.componentsDir,
  }

  /** The site's settings as they stand: its version, and `schema.ts`, which says it (story 502). */
  function currentSettings() {
    const ts = join(config.schemaDir, 'schema.ts')
    if (!existsSync(ts))
      return {
        path: 'schema.ts',
        text: undefined as string | undefined,
        version: '1.0.0',
        urls: undefined as SchemaUrls | undefined,
        environments: undefined as string[] | undefined,
        upgradedFrom: undefined as SchemaUpgradedFrom | undefined,
      }
    const { set } = loadSchemaDirectory(config.schemaDir, {
      componentsDir: config.componentsDir,
    })
    return {
      path: 'schema.ts',
      text: readFileSync(ts, 'utf8') as string | undefined,
      version: set.version,
      urls: set.urls,
      environments: set.environments,
      upgradedFrom: set.upgradedFrom,
    }
  }

  /** The settings written into the site's settings file. */
  function settingsText(
    current: ReturnType<typeof currentSettings>,
    version: string,
    urls: SchemaUrls | undefined,
    environments: string[] | undefined,
  ): string {
    return settingsAt(config.schemaDir, current.text, {
      version,
      urls,
      environments,
      // A new version leaves it behind: only the version it was written at needs it.
      upgradedFrom: version === current.version ? current.upgradedFrom : undefined,
    })
  }

  /** What a settings file sent from elsewhere says; undefined where it does not read. */
  const settingsOf = (path: string, text: string) => parseSettingsFile(path, text).value

  /**
   * A settings file sent from elsewhere brings its URL settings, never
   * its version: another site's number says nothing about this one. Written to the
   * site's own settings file; undefined when it changes nothing.
   */
  function settingsFrom(
    path: string,
    text: string,
  ): { path: string; text: string } | undefined | 'unread' {
    const current = currentSettings()
    const parsed = settingsOf(path, text)
    if (!parsed) return 'unread'
    const written = settingsText(current, current.version, parsed.urls, parsed.environments)
    return written === settingsText(current, current.version, current.urls, current.environments)
      ? undefined
      : { path: current.path, text: written }
  }

  /** The site's definitions by key, `schema/` laid over with `files`, by their path in it. */
  function definitionsWith(files: SchemaWrites): Map<string, string> {
    const out = new Map<string, string>()
    for (const [path, text] of schemaFilesIn(config.schemaDir)) out.set(`schema/${path}`, text)
    for (const [key, text] of componentDefinitionFiles(config.componentsDir)) out.set(key, text)
    for (const [path, text] of Object.entries(files)) {
      if (text === null) out.delete(keyOf(path))
      else out.set(keyOf(path), text)
    }
    return out
  }

  /** The settings files sent, made the site's own: their URLs taken, never their version. */
  function ownSettings(files: SchemaWrites): SchemaWrites | 'unread' {
    const out: SchemaWrites = {}
    for (const [path, text] of Object.entries(files)) {
      if (path !== 'schema.ts') {
        out[path] = text
        continue
      }
      if (text === null) continue
      const settings = settingsFrom(path, text)
      if (settings === 'unread') return 'unread'
      if (settings) out[settings.path] = settings.text
    }
    return out
  }

  /**
   * The upload's files laid over a copy of `schema/`, checked as a deploy would
   * check them. A change needs a new version, so the version is raised as far as
   * the change needs, as the back office raises it for a type it saves, and
   * `settings` is the file to write with it.
   */
  async function check(files: SchemaWrites): Promise<{
    problems: string[]
    findings: Finding[]
    answers: readonly AnswersLost[]
    workflows: readonly SchemaWorkflow[]
    settings?: { path: string; text: string }
    /** The version of the files it was checked against. */
    at: string
  }> {
    const definitions = definitionsWith(files)
    const current = currentSettings()
    const problems = withDefinitionTree(definitions, layout, (tree) =>
      shownProblems(
        tree,
        [...tree.loaded.problems, ...validateSchemaSet(tree.loaded.set)].map(
          (p) => `${p.file}${p.path ? ` (${p.path})` : ''}: ${p.message}`,
        ),
      ),
    )
    if (problems.length > 0)
      return { problems, findings: [], answers: [], workflows: [], at: current.version }
    const set = withDefinitionTree(definitions, layout, (tree) => tree.loaded.set)
    const settingsAt = (version: string) => ({
      path: current.path,
      text: settingsText(current, version, set.urls, set.environments),
    })
    // The sync refuses a change that keeps its version, and then says nothing of
    // how big it is, so the first pass is under a provisional raise.
    const run = (version: string) => {
      const settings = settingsAt(version)
      const tree = openDefinitionTree(
        new Map([...definitions, [`schema/${settings.path}`, settings.text]]),
        layout,
      )
      return checkSchemaDirectory(
        db,
        config,
        { nodeId: options.boot.nodeId, revision: config.schemaRevision },
        { migrationsDir: config.schemaDir, loaded: tree.loaded },
      ).finally(() => tree.close())
    }
    const provisional = nextSchemaVersion(current.version, 'additive')
    const first = await run(provisional)
    const next = nextSchemaVersion(current.version, first.classification)
    const { findings, answers } = next === provisional ? first : await run(next)
    const settings = settingsAt(next)
    return {
      problems: [],
      findings: [...findings],
      answers,
      workflows: set.workflows ?? [],
      at: current.version,
      ...(settings.text === current.text ? {} : { settings }),
    }
  }

  const blocking = (findings: readonly Finding[]) => findings.some(stopsChange)

  /** The paths among `base` whose file no longer holds what it names. */
  const movedOn = (base: Record<string, string | null>) =>
    Object.entries(base)
      .filter(
        ([path, hash]) => schemaFileHash(isEditPath(path) ? textAt(path) : undefined) !== hash,
      )
      .map(([path]) => path)
      .sort()

  /**
   * Syncs the files, which are the site's own where the sync takes them; `base`, when given, and
   * the version they were `checkedAt` are asked again under the lock.
   */
  async function commit(
    writes: SchemaWrites,
    how: {
      checkedAt: string
      retire?: boolean
      base?: Record<string, string | null>
      what?: string
      answersAccepted?: readonly string[]
    },
  ): Promise<SchemaOutcome<{ action?: string }>> {
    const edit = async (copy: DefinitionDirs) => {
      const moved = how.base ? movedOn(how.base) : []
      // The version it would be raised to was worked out from the one there then.
      if (moved.length > 0 || currentSettings().version !== how.checkedAt)
        throw new NotTaken(changedHere(moved))
      const files = Object.entries(writes).map(([path, after]) => {
        const target = inCopy(layout, copy, fileAt(path))
        const before = existsSync(target) ? readFileSync(target, 'utf8') : null
        return { path: keyOf(path), target, before, after }
      })
      await filesInTheWay(
        db,
        files.map(({ path, before, after }) => ({ path, before, after })),
      )
      for (const { target, after } of files)
        if (after === null) rmSync(target, { force: true })
        else {
          mkdirSync(dirname(target), { recursive: true })
          writeFileSync(target, after)
        }
    }
    const notTaken = (why: string | undefined) =>
      refused(
        409,
        `The ${how.what ?? 'change'} was refused, and the schema is as it was: ${why ?? 'see the server log'}.`,
      )
    try {
      const saved = await savedSynced(
        db,
        config,
        { nodeId: options.boot.nodeId, state: options.boot.nodeState },
        {
          edit,
          redirects: true,
          forceRetireTypes: how.retire === true,
          answersAccepted: how.answersAccepted,
          // What members lose stays as it was counted.
          holdsMembers: Object.keys(writes).some(isMemberTypePath),
        },
      )
      if ('failure' in saved) return refused(saved.failure.status ?? 409, saved.failure.reason)
      const { report } = saved
      if (report.action === 'skipped-older')
        return refused(409, FILES_BEHIND, undefined, 'files-behind')
      if (!wasTaken(report))
        return report.answers ? losesAnswers(report.answers) : notTaken(report.reason)
      await options.afterApply?.(report)
      return { ok: true, action: report.action }
    } catch (error) {
      if (error instanceof NotTaken) return error.refusal as SchemaOutcome<never>
      throw error
    }
  }

  /** Workflows as Settings has them, where the files here are from before (story 1228). */
  const workflowsLevel = () => bringWorkflowsLevel(db, config.schemaDir, config.componentsDir)

  /** Those an edit removes that an open workspace changed. */
  async function heldInWorkspaces(edits: SchemaWrites): Promise<string[]> {
    const files = new WorkspaceFileRepository(db)
    const held: string[] = []
    for (const [path, text] of Object.entries(edits))
      if (text === null && (await files.changedInOpenWorkspace(keyOf(path)))) held.push(path)
    return held
  }

  /** What an edit does to the workflows: the groups they name that the site lacks, and who waits on those that go. */
  async function workflowsAsked(after: readonly SchemaWorkflow[]): Promise<{
    unknown: string[]
    withdraws: SchemaEditResult['withdraws']
  }> {
    const { set } = loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir })
    const { written, gone } = workflowsChanged(set.workflows ?? [], after)
    const known = new Set((await new UserGroupRepository(db).all()).map(({ alias }) => alias))
    const requests = new ApprovalRepository(db)
    const withdraws: SchemaEditResult['withdraws'] = []
    for (const { alias, name, key } of gone)
      withdraws.push({
        workflow: alias,
        name,
        requests: (await requests.waitingPartsUnder(key ?? alias)).length,
      })
    const named = written.flatMap(({ stages }) => stages.flatMap(({ approvers }) => approvers))
    return { unknown: [...new Set(named)].filter((alias) => !known.has(alias)), withdraws }
  }

  /** Refused while the site's files lack what an earlier change is still to write there. */
  const notReady = async () => {
    const why = await definitionsNotReady(db, config)
    return why === undefined ? undefined : refused(409, why, undefined, 'files-waiting')
  }

  /** Refused where the files here are older than Main's definitions, or are held back from them. */
  const filesBehind = async () => {
    const held = filesHeldBack(config)
    if (held) return refused(409, held, undefined, 'server-behind')
    const here = { version: currentSettings().version, revision: config.schemaRevision }
    return compareStates(here, await currentSchemaState(db)) < 0
      ? refused(409, FILES_BEHIND, undefined, 'files-behind')
      : undefined
  }

  const changedHere = (paths: string[]) =>
    refused(
      409,
      'The schema here has changed since those files were read.',
      paths.length > 0 ? paths.map((path) => `${path}: changed here`) : undefined,
      'changed-here',
    )

  return {
    /** Every definition in `schema/`, as a zip that unpacks to a `schema` folder. */
    exportZip(): Uint8Array<ArrayBuffer> {
      const encoder = new TextEncoder()
      return writeZip(
        [...schemaFilesIn(config.schemaDir)]
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([path, text]) => ({ path: `schema/${path}`, bytes: encoder.encode(text) })),
      )
    },

    async pending(): Promise<PendingSchemaImportView | undefined> {
      const pending = await read()
      if (!pending) return undefined
      const open = await readReport(db, { source: 'import', scope: SCOPE })
      return {
        fileName: pending.fileName,
        added: pending.added,
        changed: pending.changed,
        uploadedBy: pending.uploadedBy,
        uploadedAt: pending.uploadedAt,
        blocked: open.some((f) => f.status === 'open' && f.kind === 'blocking'),
      }
    },

    /** Checks an upload and keeps it for approval; nothing in `schema/` changes. */
    async upload(
      actor: SchemaActor,
      fileName: string,
      bytes: Uint8Array,
    ): Promise<SchemaOutcome<{ added: string[]; changed: string[] }>> {
      if (!config.schemaWritable)
        return refused(
          409,
          "This site's schema changes only with a deploy, so it can't be imported here.",
        )
      if (bytes.length > UPLOAD_LIMITS.maxUploadBytes)
        return refused(413, 'That file is too large to be a schema.')
      const files: Record<string, string> = {}
      const outside: string[] = []
      const decoder = new TextDecoder('utf-8', { fatal: true })
      try {
        if (!/\.zip$/i.test(fileName)) {
          const path = schemaPathOf(fileName)
          if (!path) outside.push(fileName)
          else files[path] = decoder.decode(bytes)
        } else {
          for (const entry of readZip(bytes, UPLOAD_LIMITS)) {
            const path = schemaPathOf(entry.path)
            if (!path) outside.push(entry.path)
            else files[path] = decoder.decode(entry.bytes)
          }
        }
      } catch (error) {
        if (error instanceof ZipError) return refused(400, error.message)
        return refused(400, 'A file in it is not readable text.')
      }
      if (outside.length > 0)
        return refused(
          400,
          'Only schema files can be imported, in the folders a schema folder has.',
          outside.slice(0, 20).map((path) => `${path}: not a schema file`),
        )

      const own = ownSettings(files)
      if (own === 'unread') return refused(400, "The site's settings in it do not read.")
      for (const key of Object.keys(files)) delete files[key]
      Object.assign(files, own)
      const current = schemaFilesIn(config.schemaDir)
      const added = Object.keys(files).filter((path) => !current.has(path))
      const changed = Object.keys(files).filter(
        (path) => current.has(path) && current.get(path) !== files[path],
      )
      if (added.length + changed.length === 0)
        return refused(
          400,
          'Every file in it is already the same here, so there is nothing to import.',
        )
      const kept = Object.fromEntries([...added, ...changed].map((path) => [path, files[path]]))
      const { problems, findings } = await check(kept as Record<string, string>)
      if (problems.length > 0)
        return refused(400, "These files can't be used as they are.", problems.slice(0, 50))

      await write({
        fileName,
        files: kept as Record<string, string>,
        added: added.sort(),
        changed: changed.sort(),
        uploadedBy: actor.name,
        uploadedAt: new Date().toISOString(),
      })
      await writeReport(db, findings, { source: 'import', scope: SCOPE })
      await audit(
        actor,
        'Upload',
        `${fileName}: ${describe(added, changed)}, waiting for approval${blocking(findings) ? ' (blocked)' : ''}`,
      )
      return { ok: true, added: added.sort(), changed: changed.sort() }
    },

    /** Writes the waiting files into `schema/` and syncs them, once nothing blocks it. */
    async apply(actor: SchemaActor): Promise<SchemaOutcome<{ action?: string }>> {
      const pending = await read()
      if (!pending) return refused(404, 'There is no schema import waiting.')
      if (!config.schemaWritable)
        return refused(
          409,
          "This site's schema changes only with a deploy, so it can't be imported here.",
        )
      const early = (await notReady()) ?? (await filesBehind())
      if (early) return early
      // Checked again: the site may have changed since the upload.
      const { problems, findings, settings, at } = await check(pending.files)
      if (problems.length > 0)
        return refused(409, 'The site has changed, and these files no longer fit it.', problems)
      await writeReport(db, findings, { source: 'import', scope: SCOPE })
      if (blocking(findings))
        return refused(
          409,
          'Something on the Upgrades and imports dashboard stops this import. Discard it, or fix the files and upload them again.',
        )

      const writes = {
        ...pending.files,
        ...(settings ? { [settings.path]: settings.text } : {}),
      }
      const committed = await commit(writes, { what: 'import', checkedAt: at })
      if (!committed.ok) return committed
      await write(undefined)
      await writeReport(db, [], { source: 'import', scope: SCOPE })
      await audit(
        actor,
        'Apply',
        `${pending.fileName}: ${describe(pending.added, pending.changed)} (${[...pending.added, ...pending.changed].join(', ')})`,
      )
      return { ok: true, action: committed.action }
    },

    /** Every definition in `schema/` by its path, with the version (story 374). */
    files(): { version: string; files: Record<string, string> } {
      const files = schemaFilesIn(config.schemaDir)
      return {
        version: currentSettings().version,
        files: Object.fromEntries([...files].sort(([a], [b]) => a.localeCompare(b))),
      }
    },

    /** Every definition by its key in the site, for a command that edits one of them (story 1256). */
    async definitions(): Promise<{ version: string; files: Record<string, string> }> {
      if (config.schemaWritable) await workflowsLevel()
      return {
        version: currentSettings().version,
        files: Object.fromEntries([...definitionsWith({})].sort(([a], [b]) => a.localeCompare(b))),
      }
    },

    /** The requests waiting on each workflow, and the stages nobody could approve (story 1256). */
    async workflowsNow(): Promise<WorkflowsNow> {
      const { set } = loadSchemaDirectory(config.schemaDir, { componentsDir: config.componentsDir })
      return workflowsNow(db, set.workflows ?? [])
    },

    /**
     * Writes and removes the files an edit names, checked as an upload is, and
     * syncs them at once (story 374). Refused, changing nothing, when a file no
     * longer holds what `base` says, when the check finds problems, or when
     * something would block it.
     */
    async edit(
      actor: SchemaActor,
      asked: SchemaEdit,
      by: SchemaEditBy = 'schema',
    ): Promise<SchemaOutcome<SchemaEditResult>> {
      if (!config.schemaWritable && by !== 'host')
        return refused(409, setByCode(Object.keys(asked.edits)), undefined, 'not-writable')
      const asksWrongly = editProblem(asked, by)
      if (asksWrongly) return asksWrongly
      const early = await notReady()
      if (early) return early
      if (by !== 'schema') await workflowsLevel()
      if (asked.base) {
        const moved = movedOn(asked.base)
        if (moved.length > 0) return changedHere(moved)
      }

      const edits: SchemaWrites = {}
      const owned = ownSettings(asked.edits)
      if (owned === 'unread') return refused(400, "The site's settings sent do not read.")
      for (const [path, text] of Object.entries(owned))
        if ((text ?? undefined) !== textAt(path)) edits[path] = text
      const version = currentSettings().version
      if (Object.keys(edits).length === 0)
        return { ok: true, changed: false, version, findings: [], lost: [], withdraws: [] }

      // A definition an open workspace changed is not removed, as a delete of it is not (story 376).
      if (!asked.force) {
        const held = await heldInWorkspaces(edits)
        if (held.length > 0)
          return refused(
            409,
            'It is being changed in a workspace, so it cannot be removed while that work is open. An administrator can remove it anyway, and the workspace must then settle it when it is published.',
            held,
            'in-workspace',
          )
      }
      const behind = await filesBehind()
      if (behind) return behind
      const { problems, findings, settings, answers, workflows, at } = await check(edits)
      const { unknown, withdraws } =
        problems.length === 0 && Object.keys(edits).some(isWorkflowPath)
          ? await workflowsAsked(workflows)
          : { unknown: [], withdraws: [] }
      const decided = editDecided(asked, { problems, findings, answers, unknown })
      if ('ok' in decided) return decided
      const { accept, retire } = decided
      const notes = findings
        .filter((f) => f.kind === 'auto' || f.kind === 'person')
        .map((f) => f.message)
      const next = settings
        ? (settingsOf(settings.path, settings.text)?.version ?? version)
        : version
      const said = {
        version: next,
        findings: notes,
        lost: answers,
        withdraws,
      }
      if (asked.dryRun) return { ok: true, changed: false, ...said }

      const committed = await commit(
        { ...edits, ...(settings ? { [settings.path]: settings.text } : {}) },
        { checkedAt: at, retire, base: asked.base, answersAccepted: accept },
      )
      if (!committed.ok) return committed
      await audit(
        actor,
        'Save',
        `${FROM[by]}: ${editSaid(edits)}`,
        by === 'host' ? 'job' : 'request',
      )
      return { ok: true, changed: true, action: committed.action, ...said }
    },

    async discard(actor: SchemaActor): Promise<SchemaOutcome> {
      const pending = await read()
      if (!pending) return refused(404, 'There is no schema import waiting.')
      await write(undefined)
      await writeReport(db, [], { source: 'import', scope: SCOPE })
      await audit(
        actor,
        'Discard',
        `${pending.fileName}: ${describe(pending.added, pending.changed)}`,
      )
      return { ok: true }
    },
  }
}

const describe = (added: readonly string[], changed: readonly string[]) =>
  [
    added.length > 0 ? `${added.length} new file${added.length === 1 ? '' : 's'}` : '',
    changed.length > 0 ? `${changed.length} changed file${changed.length === 1 ? '' : 's'}` : '',
  ]
    .filter(Boolean)
    .join(' and ')
