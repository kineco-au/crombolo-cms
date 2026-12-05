/**
 * Settings → Developers → Schema (story 342): the site's schema folder
 * downloaded as TOML, and schema files uploaded from elsewhere, held until an
 * administrator approves them on the Changes dashboard.
 *
 * An upload changes nothing. It is checked against the site, laid over a copy
 * of `schema/`, and kept in `key_value` with its findings in the change report,
 * so any node can show and apply it. Applying writes the files into `schema/`
 * and runs the sync a deploy runs, putting the files back if the sync refuses.
 * Only TOML in the folder's own layout is taken: `migrations/` is code, and an
 * upload never brings code.
 *
 * The command line reads the files and changes them by the definition (story
 * 374): an edit names each file it writes or removes, with a hash of what it
 * expects there, and is applied at once, as a type saved in the back office is.
 */
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import {
  type Db,
  type Finding,
  Locks,
  type NodeSchemaState,
  now,
  readReport,
  WorkspaceFileRepository,
  writeReport,
} from '@crombolo/data'
import {
  DEFINITION_EXTENSION,
  isSetupFile,
  loadSchemaDirectory,
  nextSchemaVersion,
  parseSchemaSettings,
  parseSettingsFile,
  type SchemaUrls,
  type SyncReport,
  setupText,
  TYPE_KIND_FILES,
  validateSchemaSet,
  writeSchemaVersion,
} from '@crombolo/schema'
import { recordAudit } from './adapters/audit.ts'
import type { CromboloConfig } from './config.ts'
import {
  componentDefinitionFiles,
  openDefinitionTree,
  shownProblems,
  withDefinitionTree,
} from './definition-tree.ts'
import { formTypesFor } from './form-types.ts'
import { checkSchemaDirectory, importSchema } from './schema.ts'
import { publishSchema, type SchemaStore } from './schema-store.ts'
import { parseWebhookFile } from './webhook-files.ts'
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

/** Folders whose files sit directly inside them, by the table each file starts with. */
const FLAT: Record<string, string> = {
  [TYPE_KIND_FILES.document.dir]: TYPE_KIND_FILES.document.header,
  [TYPE_KIND_FILES.media.dir]: TYPE_KIND_FILES.media.header,
  [TYPE_KIND_FILES.member.dir]: TYPE_KIND_FILES.member.header,
  'data-types': 'data-type',
  'user-groups': 'user-group',
  webhooks: 'webhook',
}
/** Forms and workflows may sit in folders of their own (story 289). */
const DEEP: Record<string, string> = { forms: 'form', workflows: 'workflow' }
const TOP = ['schema.toml', 'languages.toml', 'schema.ts', 'languages.ts']
/** Folders whose types may be written in TypeScript (story 497). */
const TYPED = new Set([TYPE_KIND_FILES.media.dir, TYPE_KIND_FILES.member.dir, 'data-types'])
/** Folders whose set-up may be written in TypeScript (stories 502, 503). */
const SET_UP = new Set(['user-groups', 'webhooks', 'forms', 'workflows'])

const SEGMENT = /^[A-Za-z0-9][A-Za-z0-9._-]*$/

/** Where a file belongs in `schema/`, or undefined when the layout has no place for it. */
export function schemaPathOf(path: string): string | undefined {
  const parts = path.replaceAll('\\', '/').split('/').filter(Boolean)
  if (parts[0] === 'schema') parts.shift()
  if (parts.length === 0 || !parts.every((part) => SEGMENT.test(part))) return undefined
  const name = parts.at(-1) as string
  if (parts.length === 1) return TOP.includes(name) ? name : undefined
  const [folder = ''] = parts
  if (!name.endsWith('.toml')) {
    const typed = TYPED.has(folder) && name.endsWith(DEFINITION_EXTENSION)
    if (!typed && !(SET_UP.has(folder) && isSetupFile(name))) return undefined
  }
  if (folder in FLAT && parts.length === 2) return parts.join('/')
  if (folder in DEEP) return parts.join('/')
  return undefined
}

/**
 * Where a lone `.toml` goes: the folder its first table names, as the file
 * already there with the same alias, or under its own name when it is new.
 */
function placeLoose(
  fileName: string,
  text: string,
  current: ReadonlyMap<string, string>,
): string | undefined {
  const name = fileName.replaceAll('\\', '/').split('/').at(-1) ?? ''
  if (TOP.includes(name)) return name
  const table = /^\s*\[([a-z-]+)\]/m.exec(text)?.[1]
  const folder = Object.entries({ ...FLAT, ...DEEP }).find(([, header]) => header === table)?.[0]
  if (!folder) return undefined
  const alias = aliasOf(text)
  const same = alias
    ? [...current].find(
        ([path, existing]) => path.startsWith(`${folder}/`) && aliasOf(existing) === alias,
      )
    : undefined
  if (same) return same[0]
  return SEGMENT.test(name) && name.endsWith('.toml') ? `${folder}/${name}` : undefined
}

const aliasOf = (text: string) => /^\s*alias\s*=\s*"([^"]+)"/m.exec(text)?.[1]

/** Every TOML file under `dir` in the schema folder's layout, by its `/`-separated path in it. */
export function schemaFilesIn(dir: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (at: string) => {
    if (!existsSync(at)) return
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue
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

/** A waiting import, as the Changes dashboard shows it. */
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
  | { ok: false; status: number; message: string; problems?: string[]; code?: string }

const refused = (status: number, message: string, problems?: string[], code?: string) =>
  ({
    ok: false,
    status,
    message,
    ...(problems ? { problems } : {}),
    ...(code ? { code } : {}),
  }) as const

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
  dryRun?: boolean
}

export interface SchemaEditResult {
  changed: boolean
  /** What the sync did; absent for a dry run or no change. */
  action?: string
  /** The schema's version after it, or as it would be. */
  version: string
  /** What the check said the change does to the site's content. */
  findings: string[]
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
  const audit = (actor: SchemaActor, action: string, detail: string) =>
    recordAudit(db, {
      category: 'schema',
      action,
      entityType: 'Schema',
      entityName: 'Schema',
      detail,
      source: 'request',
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

  const layout = {
    siteDir: config.siteDir,
    schemaDir: config.schemaDir,
    componentsDir: config.componentsDir,
  }

  /**
   * The site's settings as they stand: its version, and the file that says it, `schema.ts`
   * where the site keeps them in TypeScript (story 502), else `schema.toml`.
   */
  function currentSettings() {
    const ts = join(config.schemaDir, 'schema.ts')
    if (existsSync(ts)) {
      const { set } = loadSchemaDirectory(config.schemaDir, {
        formTypes: formTypesFor(config),
        componentsDir: config.componentsDir,
      })
      return {
        path: 'schema.ts',
        text: readFileSync(ts, 'utf8') as string | undefined,
        version: set.version,
        urls: set.urls,
        environments: set.environments,
      }
    }
    const file = join(config.schemaDir, 'schema.toml')
    const text = existsSync(file) ? readFileSync(file, 'utf8') : undefined
    const parsed = text ? parseSchemaSettings('schema.toml', text).value : undefined
    return {
      path: 'schema.toml',
      text,
      version: parsed?.version ?? '1.0.0',
      urls: parsed?.urls,
      environments: parsed?.environments,
    }
  }

  /** The settings written in the form and file the site keeps them in. */
  function settingsText(
    current: ReturnType<typeof currentSettings>,
    version: string,
    urls: SchemaUrls | undefined,
    environments: string[] | undefined,
  ): string {
    if (current.path === 'schema.toml') return writeSchemaVersion(version, urls, environments)
    return setupText(
      join(config.schemaDir, 'schema.ts'),
      current.text,
      {
        kind: 'site',
        settings: {
          version,
          ...(urls ? { urls } : {}),
          ...(environments ? { environments } : {}),
        },
      },
      { schemaDir: config.schemaDir },
    )
  }

  /** What a settings file sent from elsewhere says, in either form; undefined where it does not read. */
  const settingsOf = (path: string, text: string) => parseSettingsFile(path, text).value

  /**
   * A settings file sent from elsewhere, in either form, brings its URL settings, never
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
      if (text === null) out.delete(`schema/${path}`)
      else out.set(`schema/${path}`, text)
    }
    return out
  }

  /** The settings files sent, made the site's own: their URLs taken, never their version. */
  function ownSettings(files: SchemaWrites): SchemaWrites | 'unread' {
    const out: SchemaWrites = {}
    for (const [path, text] of Object.entries(files)) {
      if (path !== 'schema.toml' && path !== 'schema.ts') {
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
   * `settings` is the file to write with it, in the form the site keeps it.
   */
  async function check(files: SchemaWrites): Promise<{
    problems: string[]
    findings: Finding[]
    settings?: { path: string; text: string }
  }> {
    const formTypes = formTypesFor(config)
    const definitions = definitionsWith(files)
    const current = currentSettings()
    const problems = withDefinitionTree(definitions, layout, { formTypes }, (tree) =>
      shownProblems(
        tree,
        [...tree.loaded.problems, ...validateSchemaSet(tree.loaded.set, { types: formTypes })].map(
          (p) => `${p.file}${p.path ? ` (${p.path})` : ''}: ${p.message}`,
        ),
      ),
    )
    for (const [path, text] of Object.entries(files))
      if (path.startsWith('webhooks/') && path.endsWith('.toml') && text !== null)
        problems.push(...parseWebhookFile(path, text).problems.map((p) => `${path}: ${p}`))
    if (problems.length > 0) return { problems, findings: [] }
    const set = withDefinitionTree(definitions, layout, { formTypes }, (tree) => tree.loaded.set)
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
        { formTypes },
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
    const findings = next === provisional ? first.findings : (await run(next)).findings
    const settings = settingsAt(next)
    return {
      problems: [],
      findings,
      ...(settings.text === current.text ? {} : { settings }),
    }
  }

  const blocking = (findings: readonly Finding[]) => findings.some((f) => f.kind === 'blocking')

  /** The paths among `base` whose file no longer holds what it names. */
  const movedOn = (base: Record<string, string | null>) => {
    const current = schemaFilesIn(config.schemaDir)
    return Object.entries(base)
      .filter(([path, hash]) => schemaFileHash(current.get(path)) !== hash)
      .map(([path]) => path)
      .sort()
  }

  /**
   * Writes the files into `schema/` and syncs them, putting them back when the
   * sync refuses; `base`, when given, is checked again under the lock.
   */
  async function commit(
    writes: SchemaWrites,
    how: { retire?: boolean; base?: Record<string, string | null>; what?: string } = {},
  ): Promise<SchemaOutcome<{ action?: string }>> {
    const before = new Map<string, string | undefined>()
    const moved = await db.locks.withLock(Locks.Schema, async () => {
      const moved = how.base ? movedOn(how.base) : []
      if (moved.length > 0) return moved
      for (const [path, text] of Object.entries(writes)) {
        const target = join(config.schemaDir, path)
        before.set(path, existsSync(target) ? readFileSync(target, 'utf8') : undefined)
        if (text === null) rmSync(target, { force: true })
        else {
          mkdirSync(dirname(target), { recursive: true })
          writeFileSync(target, text)
        }
      }
      return []
    })
    if (moved.length > 0) return changedHere(moved)
    const result = await importSchema(db, config, options.boot, {
      materialise: false,
      forceRetireTypes: how.retire === true,
    })
    if (result.report?.action === 'refused') {
      await db.locks.withLock(Locks.Schema, async () => {
        for (const [path, text] of before) {
          const target = join(config.schemaDir, path)
          if (text === undefined) rmSync(target, { force: true })
          else writeFileSync(target, text)
        }
      })
      return refused(
        409,
        `The ${how.what ?? 'change'} was refused, and the schema is as it was: ${result.report.reason ?? 'see the server log'}.`,
      )
    }
    if (config.schemaStore) await publishSchema(config.schemaStore as SchemaStore, config.schemaDir)
    await options.afterApply?.(result.report)
    return { ok: true, action: result.report?.action }
  }

  const changedHere = (paths: string[]) =>
    refused(
      409,
      'The schema here has changed since those files were read.',
      paths.map((path) => `${path}: changed here`),
      'changed-here',
    )

  return {
    /** Every TOML file in `schema/`, as a zip that unpacks to a `schema` folder. */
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
        if (/\.toml$/i.test(fileName)) {
          const text = decoder.decode(bytes)
          const path = placeLoose(fileName, text, schemaFilesIn(config.schemaDir))
          if (!path) outside.push(fileName)
          else files[path] = text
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
          'Only schema files can be imported: TOML, in the folders a schema folder has.',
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
      // Checked again: the site may have changed since the upload.
      const { problems, findings, settings } = await check(pending.files)
      if (problems.length > 0)
        return refused(409, 'The site has changed, and these files no longer fit it.', problems)
      await writeReport(db, findings, { source: 'import', scope: SCOPE })
      if (blocking(findings))
        return refused(
          409,
          'Something on the Changes dashboard stops this import. Discard it, or fix the files and upload them again.',
        )

      const writes = {
        ...pending.files,
        ...(settings ? { [settings.path]: settings.text } : {}),
      }
      const committed = await commit(writes, { what: 'import' })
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

    /** Every TOML file in `schema/` by its path, with the version (story 374). */
    files(): { version: string; files: Record<string, string> } {
      const files = schemaFilesIn(config.schemaDir)
      return {
        version: currentSettings().version,
        files: Object.fromEntries([...files].sort(([a], [b]) => a.localeCompare(b))),
      }
    },

    /**
     * Writes and removes the files an edit names, checked as an upload is, and
     * syncs them at once (story 374). Refused, changing nothing, when a file no
     * longer holds what `base` says, when the check finds problems, or when
     * something would block it.
     */
    async edit(actor: SchemaActor, asked: SchemaEdit): Promise<SchemaOutcome<SchemaEditResult>> {
      if (!config.schemaWritable)
        return refused(
          409,
          "This site's schema changes only with a deploy, so it can't be changed here.",
          undefined,
          'not-writable',
        )
      const paths = Object.keys(asked.edits)
      const wrong = paths.filter((path) => schemaPathOf(path) !== path)
      if (wrong.length > 0)
        return refused(
          400,
          'Only schema files can be changed: TOML, in the folders a schema folder has.',
          wrong.slice(0, 20).map((path) => `${path}: not a schema file`),
        )
      const texts = Object.values(asked.edits).filter((text): text is string => text !== null)
      if (
        paths.length > UPLOAD_LIMITS.maxEntries ||
        texts.some((text) => text.length > UPLOAD_LIMITS.maxEntryBytes) ||
        texts.reduce((sum, text) => sum + text.length, 0) > UPLOAD_LIMITS.maxTotalBytes
      )
        return refused(413, 'That is too large to be a schema.')
      if (asked.edits['schema.toml'] === null || asked.edits['schema.ts'] === null)
        return refused(400, "The site's settings are kept: they can be changed, not removed.")
      if (asked.base) {
        const moved = movedOn(asked.base)
        if (moved.length > 0) return changedHere(moved)
      }

      const current = schemaFilesIn(config.schemaDir)
      const edits: SchemaWrites = {}
      const owned = ownSettings(asked.edits)
      if (owned === 'unread') return refused(400, "The site's settings sent do not read.")
      for (const [path, text] of Object.entries(owned))
        if (text === null ? current.has(path) : current.get(path) !== text) edits[path] = text
      const version = currentSettings().version
      if (Object.keys(edits).length === 0)
        return { ok: true, changed: false, version, findings: [] }

      // A definition an open workspace changed is not removed, as a delete of it is not (story 376).
      if (!asked.force) {
        const files = new WorkspaceFileRepository(db)
        const held: string[] = []
        for (const [path, text] of Object.entries(edits))
          if (text === null && (await files.changedInOpenWorkspace(`schema/${path}`)))
            held.push(path)
        if (held.length > 0)
          return refused(
            409,
            'It is being changed in a workspace, so it cannot be removed while that work is open. An administrator can remove it anyway, and the workspace must then settle it when it is merged.',
            held,
            'in-workspace',
          )
      }
      const { problems, findings, settings } = await check(edits)
      if (problems.length > 0)
        return refused(400, 'The site would not accept it.', problems.slice(0, 50), 'problems')
      const stopping = findings.filter(
        (f) => f.kind === 'blocking' && !(asked.retire && f.code === 'type-removed-with-content'),
      )
      if (stopping.length > 0)
        return refused(
          409,
          "It would change the site's content.",
          stopping.map((f) => f.message),
          stopping.some((f) => f.code === 'type-removed-with-content')
            ? 'removed-with-content'
            : 'blocked',
        )
      const notes = findings
        .filter((f) => f.kind === 'auto' || f.kind === 'person')
        .map((f) => f.message)
      const next = settings
        ? (settingsOf(settings.path, settings.text)?.version ?? version)
        : version
      if (asked.dryRun) return { ok: true, changed: false, version: next, findings: notes }

      const committed = await commit(
        { ...edits, ...(settings ? { [settings.path]: settings.text } : {}) },
        { retire: asked.retire, base: asked.base },
      )
      if (!committed.ok) return committed
      const written = Object.keys(edits).filter((path) => edits[path] !== null)
      const removed = Object.keys(edits).filter((path) => edits[path] === null)
      await audit(
        actor,
        'Save',
        `from the command line: ${[
          written.length > 0 ? `wrote ${written.sort().join(', ')}` : '',
          removed.length > 0 ? `removed ${removed.sort().join(', ')}` : '',
        ]
          .filter(Boolean)
          .join('; ')}`,
      )
      return {
        ok: true,
        changed: true,
        action: committed.action,
        version: next,
        findings: notes,
      }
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
