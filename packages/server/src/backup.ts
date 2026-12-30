/**
 * A backup that brings the whole site back (story 637): one file in the backups folder
 * holding the database (a SQLite copy made with `VACUUM INTO`, or a `pg_dump`), the site's
 * files and its media when they are on this disk. `crombolo backup` writes one, and so does
 * every write that takes a backup first; the newest ten are kept. docs/operations.md,
 * "Backing up and restoring".
 */
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { reached } from '@crombolo/core'
import {
  assertNotLocked,
  connect,
  copySqliteFile,
  liveNodes,
  openElsewhere,
  ownerFile,
  putBackSqlite,
} from '@crombolo/data'
import type { BunFile } from 'bun'
import { writeFileAtomic } from './atomic-write.ts'
import { type CromboloConfig, VERSION } from './config.ts'
import { type PgTools, PgToolsMissingError, pgTools, postgresUrl } from './pg-tools.ts'
import { setting } from './settings.ts'
import { extractTarball, TarballWriter } from './tar.ts'
import { stillAtWork, type WorkMark, workMark } from './work-mark.ts'

/** How many backups the folder keeps when nothing says otherwise. */
export const BACKUPS_KEPT = 10

const MANIFEST = 'backup.json'
const FORMAT = 1

export interface BackupOptions {
  /** The operator has taken a Postgres backup themselves. */
  backupTaken?: boolean
  /** What the backup is for, as `CROMBOLO_PG_DUMP` is told it. */
  reason: string
  /** What it came before, as `backup list` shows it; from `reason` when unset. */
  note?: string
  /** How many backups to keep; ten when unset. */
  keep?: number
}

export interface BackupResult {
  /** `backup`: a file in the backups folder; `pg-dump`: the operator's `CROMBOLO_PG_DUMP` ran. */
  kind: 'backup' | 'pg-dump' | 'operator' | 'none'
  path?: string
}

export interface BackupManifest {
  format: number
  createdAt: string
  note: string
  cromboloVersion: string
  dialect: 'sqlite' | 'postgres'
  database: {
    /** SQLite: the files under `database/`, crombolo's first. */
    files: string[]
    /** Every table, as `schema.name`: what a restore drops that came after. */
    tables: string[]
    /** Postgres: the server's major version. */
    major?: number
  }
  /** The site's files, relative to its folder: the whole folders and the files at its top. */
  files: { dirs: string[]; top: string[] }
  /** `copied`, or `elsewhere` when media is kept in S3 or Azure and not copied. */
  media: 'copied' | 'elsewhere'
  /** The first characters of the secret key's SHA-256, never the key: whether it has changed since. */
  secretKey: string | null
}

export interface BackupEntry {
  name: string
  path: string
  createdAt: string
  note: string
  bytes: number
  dialect: 'sqlite' | 'postgres'
  cromboloVersion: string
}

export class BackupRequiredError extends Error {
  /** Why none could be taken here: what to install. */
  constructor(readonly detail?: string) {
    super(
      `Postgres needs a backup before this writes${detail ? `, and none could be taken: ${detail}` : '.'} Or set CROMBOLO_PG_DUMP to a command that takes one, or pass --backup-taken.`,
    )
  }
}

/** A backup that cannot be read or put back here, and why. */
export class BackupRefusedError extends Error {}

/** The site's and bundles' own SQLite files beside crombolo's, whatever is wired now. */
export function ownerFilesBeside(sqliteFile: string): string[] {
  if (sqliteFile === ':memory:') return []
  const site = ownerFile(sqliteFile, 'site')
  const bundle = basename(ownerFile(sqliteFile, 'x')).replace(/x\.sqlite$/, '')
  const dir = dirname(sqliteFile)
  if (!existsSync(dir)) return []
  return readdirSync(dir)
    .filter(
      (name) => name === basename(site) || (name.startsWith(bundle) && name.endsWith('.sqlite')),
    )
    .map((name) => join(dir, name))
    .sort()
}

const NOTES: Record<string, string> = {
  upgrade: `before upgrade to ${VERSION}`,
  fix: 'before upgrade check --fix',
  'content-import': 'before site import',
  'content-revert': 'before site revert',
  purge: 'before a purge',
  'content-repair': 'before content check --repair',
}

/** The files at the top of a site that a backup carries. */
const TOP_FILES = [
  'crombolo.config.ts',
  'package.json',
  'bun.lock',
  'server.ts',
  'tsconfig.json',
  'domains.ts',
  'crombolo.extensions.json',
  'AGENTS.md',
]
/** The folders a site is made of beyond those its config names. */
const SITE_DIRS = ['content', 'actions', 'extensions', 'bundles']
const NEVER = new Set(['node_modules', '.git', '.crombolo'])

const inside = (root: string, path: string) => {
  const rel = relative(root, path)
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel)
}

/** The folders of the site a backup carries, relative to its folder. */
function siteDirs(config: CromboloConfig): string[] {
  const dirs = [
    config.schemaDir,
    config.componentsDir,
    config.stylesheetsDir,
    config.scriptsDir,
    config.publicDir,
    ...SITE_DIRS.map((dir) => join(config.siteDir, dir)),
  ]
    .map((dir) => resolve(dir))
    .filter((dir) => inside(config.siteDir, dir))
  // A folder inside another is carried by that one.
  return [...new Set(dirs)]
    .filter((dir, _, all) => !all.some((other) => other !== dir && inside(other, dir)))
    .map((dir) => relative(config.siteDir, dir).split(sep).join('/'))
    .sort()
}

/** Every file under `dir`, relative to it, leaving out installs, history and `skip`. */
function filesUnder(dir: string, skip: readonly string[] = []): string[] {
  const out: string[] = []
  const walk = (at: string) => {
    if (!existsSync(at)) return
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      if (NEVER.has(entry.name)) continue
      const path = join(at, entry.name)
      if (skip.some((other) => path === other || inside(other, path))) continue
      if (entry.isDirectory()) walk(path)
      else if (entry.isFile()) out.push(relative(dir, path).split(sep).join('/'))
    }
  }
  walk(dir)
  return out.sort()
}

/** Media is on this disk unless the site or its environment keeps it in S3 or Azure. */
export function mediaIsLocal(config: CromboloConfig): boolean {
  const kind = (setting('CROMBOLO_MEDIA_STORE') ?? 'filesystem').toLowerCase()
  return config.mediaStore === undefined && kind !== 's3' && kind !== 'azure'
}

const fingerprint = (key: string | undefined) =>
  key ? createHash('sha256').update(key).digest('hex').slice(0, 16) : null

const slug = (note: string) =>
  note
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
    .replace(/-+$/, '') || 'backup'

function nameFor(dir: string, note: string, at: Date): string {
  const stamp = at
    .toISOString()
    .replace(/\.\d+Z$/, '')
    .replace('T', '-')
    .replaceAll(':', '')
  const base = `${stamp}-${slug(note)}`
  let name = `${base}.tgz`
  for (let n = 2; existsSync(join(dir, name)); n++) name = `${base}-${n}.tgz`
  return name
}

async function run(
  argv: string[],
  options: { env: Record<string, string>; stdin: 'ignore' | BunFile; stdout: 'ignore' | BunFile },
): Promise<void> {
  const proc = Bun.spawn(argv, {
    env: { ...(process.env as Record<string, string>), ...options.env },
    stdin: options.stdin,
    stdout: options.stdout,
    stderr: 'pipe',
  })
  const [error, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited])
  if (code !== 0) {
    const tail = error.trim().split('\n').slice(-5).join(' / ')
    throw new Error(
      `${argv[0] === 'docker' ? 'docker run' : argv[0]} exited with ${code}${tail ? `: ${tail}` : ''}`,
    )
  }
}

/** Every table in the site's Postgres database, as `schema.name`. */
async function postgresTables(): Promise<string[]> {
  const db = await connect({ dialect: 'postgres', url: postgresUrl(), poolSize: 1 })
  try {
    const rows = await db.query<{ schema: string; name: string }>(db.dialect.allTables)
    return rows.map((row) => `${row.schema}.${row.name}`).sort()
  } finally {
    await db.close()
  }
}

async function addFile(tar: TarballWriter, path: string, from: string): Promise<void> {
  const file = Bun.file(from)
  await tar.addStream(path, file.size, file.stream())
}

/** The backups in the folder, newest first. */
export async function listBackups(dir: string): Promise<BackupEntry[]> {
  if (!existsSync(dir)) return []
  const out: BackupEntry[] = []
  for (const name of readdirSync(dir)) {
    if (!name.endsWith('.tgz')) continue
    const path = join(dir, name)
    const manifest = await readBackupManifest(path).catch(() => undefined)
    if (!manifest) continue
    out.push({
      name,
      path,
      createdAt: manifest.createdAt,
      note: manifest.note,
      bytes: statSync(path).size,
      dialect: manifest.dialect,
      cromboloVersion: manifest.cromboloVersion,
    })
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name))
}

/** Deletes all but the newest `keep` backups, never one of `spare`; answers the names deleted. */
async function prune(dir: string, keep: number, spare: readonly string[]): Promise<string[]> {
  const gone: string[] = []
  for (const entry of (await listBackups(dir)).slice(keep)) {
    if (spare.includes(entry.name)) continue
    rmSync(entry.path, { force: true })
    gone.push(entry.name)
  }
  return gone
}

export interface WrittenBackup {
  name: string
  path: string
  manifest: BackupManifest
  /** Older backups deleted to keep the newest. */
  pruned: string[]
  /** How many of the site's files, and of its media files, it holds. */
  files: number
  media: number
  /** `backups/` was added to the site's `.gitignore`, which did not have it. */
  ignored: boolean
}

/** Keeps a backups folder inside the site out of git, in a site made before it was ignored. */
function ignoreInGit(config: CromboloConfig): boolean {
  const file = join(config.siteDir, '.gitignore')
  if (!inside(config.siteDir, config.backupsDir) || !existsSync(file)) return false
  const folder = relative(config.siteDir, config.backupsDir).split(sep).join('/')
  const text = readFileSync(file, 'utf8')
  const rules = text.split(/\r?\n/).map((line) => line.trim().replace(/^\//, '').replace(/\/$/, ''))
  if (rules.includes(folder)) return false
  appendFileSync(file, `${text === '' || text.endsWith('\n') ? '' : '\n'}${folder}/\n`)
  return true
}

/**
 * Writes a backup of the site into its backups folder, then keeps the newest `keep`.
 * `spare` are never deleted by that, whatever their age.
 */
export async function writeBackup(
  config: CromboloConfig,
  options: {
    note?: string
    /** The file's name after its time; from the note when unset. */
    label?: string
    keep?: number
    spare?: readonly string[]
    tools?: PgTools
  } = {},
): Promise<WrittenBackup> {
  const keep = options.keep ?? BACKUPS_KEPT
  if (!Number.isInteger(keep) || keep < 1)
    throw new BackupRefusedError('--keep wants a whole number, 1 or more.')
  if (
    config.dialect === 'sqlite' &&
    (config.sqliteFile === ':memory:' || !existsSync(config.sqliteFile))
  )
    throw new BackupRefusedError(`There is no database to back up at ${config.sqliteFile}.`)
  const tools = config.dialect === 'postgres' ? (options.tools ?? (await pgTools())) : undefined
  const dir = config.backupsDir
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const now = new Date()
  const note = options.note?.trim() || 'backup'
  const work = workFolder(dir, '.writing-')
  // Only its owner reads it: it holds password hashes and sealed settings.
  const writing = join(work, 'backup.tgz')
  writeFileSync(writing, '', { mode: 0o600 })
  const tar = TarballWriter.create(writing)
  try {
    const tables = config.dialect === 'postgres' ? await postgresTables() : []
    const database: BackupManifest['database'] = { files: [], tables }
    const parts: Array<{ path: string; from: string }> = []
    if (config.dialect === 'sqlite') {
      for (const file of [config.sqliteFile, ...ownerFilesBeside(config.sqliteFile)]) {
        const copy = join(work, basename(file))
        copySqliteFile(file, copy)
        database.files.push(basename(file))
        parts.push({ path: `database/${basename(file)}`, from: copy })
      }
    } else {
      const pg = tools as PgTools
      database.major = pg.major
      const dump = join(work, 'crombolo.pgdump')
      const { argv, env } = pg.command('pg_dump', ['--format=custom'])
      await run(argv, { env, stdout: Bun.file(dump), stdin: 'ignore' })
      database.files.push('crombolo.pgdump')
      parts.push({ path: 'database/crombolo.pgdump', from: dump })
    }
    const dirs = siteDirs(config)
    const top = TOP_FILES.filter((file) => existsSync(join(config.siteDir, file)))
    const skip = [config.backupsDir, config.mediaDir, config.logsDir, config.componentsCacheDir]
    const local = mediaIsLocal(config)
    const manifest: BackupManifest = {
      format: FORMAT,
      createdAt: now.toISOString(),
      note,
      cromboloVersion: VERSION,
      dialect: config.dialect,
      database,
      files: { dirs, top },
      media: local ? 'copied' : 'elsewhere',
      secretKey: fingerprint(config.secretKey),
    }
    await tar.add(MANIFEST, new TextEncoder().encode(`${JSON.stringify(manifest, null, 2)}\n`))
    for (const part of parts) await addFile(tar, part.path, part.from)
    let files = 0
    let media = 0
    for (const file of top) {
      await addFile(tar, `files/${file}`, join(config.siteDir, file))
      files++
    }
    for (const folder of dirs) {
      const root = join(config.siteDir, folder)
      for (const file of filesUnder(root, skip)) {
        await addFile(tar, `files/${folder}/${file}`, join(root, file))
        files++
      }
    }
    if (local)
      for (const file of filesUnder(config.mediaDir)) {
        await addFile(tar, `media/${file}`, join(config.mediaDir, file))
        media++
      }
    await tar.close()
    await reached('backup:written')
    // A backup is there whole or not at all.
    const name = nameFor(dir, options.label ?? note, now)
    const path = join(dir, name)
    renameSync(writing, path)
    const pruned = await prune(dir, keep, [name, ...(options.spare ?? [])])
    return { name, path, manifest, pruned, files, media, ignored: ignoreInGit(config) }
  } catch (error) {
    await tar.abort()
    throw error
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

/** The manifest at the head of a backup, read without unpacking the rest. */
export async function readBackupManifest(file: string): Promise<BackupManifest> {
  const stream = Bun.file(file).stream().pipeThrough(new DecompressionStream('gzip'))
  const reader = stream.getReader()
  let held = new Uint8Array(0)
  try {
    for (;;) {
      if (held.length >= 512) {
        const header = held.subarray(0, 512)
        const name = new TextDecoder().decode(header.subarray(0, 100)).replace(/\0.*$/s, '')
        if (name !== `package/${MANIFEST}`) break
        const size = Number.parseInt(
          new TextDecoder().decode(header.subarray(124, 136)).replace(/\0.*$/s, '').trim() || '0',
          8,
        )
        if (held.length >= 512 + size) {
          const manifest = JSON.parse(new TextDecoder().decode(held.subarray(512, 512 + size)))
          if (manifest.format !== FORMAT) break
          return manifest as BackupManifest
        }
      }
      const { value, done } = await reader.read()
      if (done) break
      const joined = new Uint8Array(held.length + value.length)
      joined.set(held)
      joined.set(value, held.length)
      held = joined
    }
  } finally {
    await reader.cancel().catch(() => {})
  }
  throw new BackupRefusedError(`${basename(file)} is not a crombolo backup.`)
}

/** A backup named by its file name in the backups folder, with or without `.tgz`, or by its path. */
export async function findBackup(config: CromboloConfig, named: string): Promise<BackupEntry> {
  const candidates = [
    join(config.backupsDir, named),
    join(config.backupsDir, `${named}.tgz`),
    resolve(config.siteDir, named),
  ]
  const path = candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile())
  if (!path) throw new BackupRefusedError(`There is no backup called ${named}.`)
  const manifest = await readBackupManifest(path)
  return {
    name: basename(path),
    path,
    createdAt: manifest.createdAt,
    note: manifest.note,
    bytes: statSync(path).size,
    dialect: manifest.dialect,
    cromboloVersion: manifest.cromboloVersion,
  }
}

/** Makes `target` hold exactly `files` from `from`, leaving installs and history alone. */
function mirror(
  from: string,
  target: string,
  files: readonly string[],
  skip: readonly string[] = [],
) {
  const wanted = new Set(files)
  for (const file of filesUnder(target, skip)) if (!wanted.has(file)) rmSync(join(target, file))
  for (const file of files) {
    const to = join(target, file)
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(join(from, file), to)
  }
}

export interface RestoreResult {
  /** The backup put back. */
  restored: string
  /** The backup taken of the site as it was, so the restore can itself be undone. */
  before: WrittenBackup
  /**
   * Where a restore before this one was stopped, the backup of what it left and of what was saved
   * since; `damaged` where its database could not be read.
   */
  partly?: WrittenBackup | 'damaged'
  files: number
  /** `copied`; `elsewhere` when the media is kept in S3 or Azure, which a backup leaves alone. */
  media: 'copied' | 'elsewhere'
  mediaFiles: number
  /** The secret key in `.env` is not the one the backup was taken with. */
  secretKeyChanged: boolean
}

/** Whether a backup can be put back on this site; why not when it cannot. */
export function restoreProblem(
  config: CromboloConfig,
  manifest: BackupManifest,
): string | undefined {
  if (manifest.dialect !== config.dialect)
    return `This backup is of a ${manifest.dialect === 'sqlite' ? 'SQLite' : 'Postgres'} database, and this site runs on ${config.dialect === 'sqlite' ? 'SQLite' : 'Postgres'}.`
  return undefined
}

/** A server seen this long ago may be one still running: whether it is, is watched for. */
const MAY_RUN_MS = 5 * 60_000

/**
 * Story 1001: the servers still running on this site's database, by their role: each says it is
 * there every few seconds, so one that says so again as it is watched is. A database that can't
 * be read has none to name.
 */
export async function serversRunning(
  config: CromboloConfig,
  options: { watchMs?: number } = {},
): Promise<Array<{ nodeId: string; role: string | null }>> {
  if (config.dialect === 'sqlite' && !existsSync(config.sqliteFile)) return []
  try {
    const db = await connect({ file: config.sqliteFile })
    try {
      const before = await liveNodes(db, { seenWithinMs: MAY_RUN_MS })
      const running = new Map<string, { nodeId: string; role: string | null }>()
      const until = Date.now() + (options.watchMs ?? 7_000)
      while (running.size < before.length && Date.now() < until) {
        await Bun.sleep(500)
        for (const node of await liveNodes(db, { seenWithinMs: MAY_RUN_MS })) {
          const was = before.find(({ nodeId }) => nodeId === node.nodeId)
          if (!was || node.lastSeen > was.lastSeen)
            running.set(node.nodeId, { nodeId: node.nodeId, role: node.role })
        }
      }
      return [...running.values()]
    } finally {
      await db.close()
    }
  } catch {
    return []
  }
}

/**
 * Puts a backup back: first a backup of the site as it is, then the database, the site's
 * files and its media as the backup holds them. Nothing may be serving the site meanwhile.
 */
export async function restoreBackup(
  config: CromboloConfig,
  backup: BackupEntry,
  options: { keep?: number; tools?: PgTools; inUse?: boolean } = {},
): Promise<RestoreResult> {
  const manifest = await readBackupManifest(backup.path)
  const problem = restoreProblem(config, manifest)
  if (problem) throw new BackupRefusedError(problem)
  const tools = config.dialect === 'postgres' ? (options.tools ?? (await pgTools())) : undefined
  mkdirSync(config.backupsDir, { recursive: true, mode: 0o700 })
  const work = workFolder(config.backupsDir, '.restoring-')
  const note = join(config.backupsDir, RESTORING)
  const cutShort = restoreCutShort(config)
  let wrote = cutShort !== undefined
  try {
    await extractTarball(backup.path, work)
    // Run again, what is there now is a mix; the site as it was is in the first's (story 952).
    const first = cutShort && (await writtenBefore(config, cutShort.before))
    const said = `before restore of ${backup.name.replace(/\.tgz$/, '')}`
    const now = await writeBackup(config, {
      note: cutShort ? `partly restored, ${said}` : said,
      label: cutShort ? 'partly restored' : 'before restore',
      keep: options.keep,
      spare: [backup.name, ...(first ? [first.name] : [])],
      tools,
    }).catch((error: unknown) => {
      if (first && isDamaged(error)) return 'damaged' as const
      throw error
    })
    const before = first ?? (now as WrittenBackup)
    const noted: RestoreUnderWay = { backup: backup.name, before: before.name, by: workMark() }
    writeFileAtomic(note, JSON.stringify(noted), 0o600)
    await reached('restore:step')

    if (config.dialect === 'sqlite') {
      const [main, ...owners] = manifest.database.files
      const beside = dirname(config.sqliteFile)
      const here = ownerFilesBeside(config.sqliteFile)
      const targets = [
        [main as string, config.sqliteFile],
        ...owners.map((name) => [name, join(beside, name)]),
      ] as const
      // Asked of each before any is written, and of a server too busy to have been seen running.
      for (const file of new Set([...here, ...targets.map(([, target]) => target)]))
        if (existsSync(file))
          try {
            assertNotLocked(file)
          } catch {
            throw new BackupRefusedError(LOCKED)
          }
      for (const file of here)
        if (!owners.includes(basename(file))) {
          wrote = true
          rmSync(file, { force: true })
        }
      for (const [name, target] of targets) {
        // A command at work in it is on no list of servers, and mustn't lose the file beneath it.
        if (existsSync(target) && (options.inUse || openElsewhere(target))) {
          putBackSqlite(join(work, 'database', name), target)
          wrote = true
          continue
        }
        wrote = true
        for (const suffix of ['-wal', '-shm', '-journal'])
          rmSync(`${target}${suffix}`, { force: true })
        copyFileSync(join(work, 'database', name), target)
      }
    } else {
      const kept = new Set(manifest.database.tables)
      const db = await connect({ dialect: 'postgres', url: postgresUrl(), poolSize: 1 })
      try {
        const rows = await db.query<{ schema: string; name: string }>(db.dialect.allTables)
        for (const row of rows)
          if (!kept.has(`${row.schema}.${row.name}`)) {
            wrote = true
            await db.q
              .withSchema(row.schema)
              .schema.dropTable(row.name)
              .ifExists()
              .cascade()
              .execute()
          }
      } finally {
        await db.close()
      }
      const { argv, env } = (tools as PgTools).command('pg_restore', [
        '--clean',
        '--if-exists',
        '--single-transaction',
      ])
      await run(argv, {
        env,
        stdin: Bun.file(join(work, 'database', 'crombolo.pgdump')),
        stdout: 'ignore',
      })
    }

    wrote = true
    await reached('restore:step')
    const filesDir = join(work, 'files')
    let files = 0
    for (const file of TOP_FILES) {
      const target = join(config.siteDir, file)
      if (manifest.files.top.includes(file)) {
        copyFileSync(join(filesDir, file), target)
        files++
      } else rmSync(target, { force: true })
    }
    const skip = [config.backupsDir, config.mediaDir, config.logsDir, config.componentsCacheDir]
    for (const folder of manifest.files.dirs) {
      const held = filesUnder(join(filesDir, folder))
      mirror(join(filesDir, folder), join(config.siteDir, folder), held, skip)
      files += held.length
    }
    await reached('restore:step')
    const media = manifest.media === 'copied' && mediaIsLocal(config) ? 'copied' : 'elsewhere'
    let mediaFiles = 0
    if (media === 'copied') {
      const from = join(work, 'media')
      const held = filesUnder(from)
      mirror(from, config.mediaDir, held)
      mediaFiles = held.length
    }
    await reached('restore:step')
    rmSync(note, { force: true })
    return {
      restored: backup.name,
      before,
      ...(first ? { partly: now } : {}),
      files,
      media,
      mediaFiles,
      secretKeyChanged:
        manifest.secretKey !== null && manifest.secretKey !== fingerprint(config.secretKey),
    }
  } catch (error) {
    // Failed and not stopped: it is as far from whole once it has written, and nobody is at it.
    if (!wrote) rmSync(note, { force: true })
    else if (existsSync(note)) {
      const { by: _, ...left } = JSON.parse(readFileSync(note, 'utf8')) as RestoreUnderWay
      writeFileAtomic(note, JSON.stringify(left), 0o600)
    }
    throw error
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

const LOCKED =
  'The database is locked: a server is still writing to it. Nothing was restored. Stop it, or wait until it is done, then restore again.'

/** Beside the backups while one is put back. */
const RESTORING = '.restoring.json'
const WORK_MARK = 'by.json'

interface RestoreUnderWay {
  backup: string
  /** The backup taken of the site as it was. */
  before: string
  by?: WorkMark
}

/** A copy stopped halfway leaves a SQLite file that nothing can be read from. */
const isDamaged = (error: unknown): boolean =>
  ['SQLITE_CORRUPT', 'SQLITE_NOTADB'].some((code) =>
    String((error as { code?: unknown } | null)?.code).startsWith(code),
  )

/** A restore that began and hasn't ended: the site may be part one and part the other. */
export function restoreCutShort(config: CromboloConfig): RestoreUnderWay | undefined {
  try {
    return JSON.parse(readFileSync(join(config.backupsDir, RESTORING), 'utf8'))
  } catch {
    return undefined
  }
}

/** What to do about one, for whoever starts the site or asks after its health. */
export function restoreCutShortSaid({ backup, before, by }: RestoreUnderWay): string {
  const again = `\`crombolo restore ${backup}\` again, or \`crombolo restore ${before}\` to have the site as it was.`
  return by && stillAtWork(by)
    ? `Restoring ${backup} began at ${new Date(by.at).toISOString()} and may still be running. The site can start once it is done. If it was stopped, run ${again}`
    : `Restoring ${backup} was cut short, so this site is only partly restored. Run ${again}`
}

async function writtenBefore(
  config: CromboloConfig,
  name: string,
): Promise<WrittenBackup | undefined> {
  const path = join(config.backupsDir, name)
  if (!existsSync(path)) return undefined
  const manifest = await readBackupManifest(path)
  return { name, path, manifest, pruned: [], files: 0, media: 0, ignored: false }
}

/** A folder to work in beside the backups, once those a stopped command left are gone. */
function workFolder(dir: string, prefix: '.writing-' | '.restoring-'): string {
  for (const name of readdirSync(dir)) {
    if (!/^\.(writing|restoring)-/.test(name)) continue
    const at = join(dir, name)
    try {
      const mark = JSON.parse(readFileSync(join(at, WORK_MARK), 'utf8')) as WorkMark
      if (!stillAtWork(mark)) rmSync(at, { recursive: true, force: true })
    } catch {
      // One of an earlier release, or being made now.
      if (Date.now() - statSync(at).mtimeMs > 24 * 60 * 60_000)
        rmSync(at, { recursive: true, force: true })
    }
  }
  const work = mkdtempSync(join(dir, prefix))
  writeFileSync(join(work, WORK_MARK), JSON.stringify(workMark()))
  return work
}

/**
 * The backup a write takes first: a backup into the backups folder, named by what it
 * came before. On Postgres, `CROMBOLO_PG_DUMP` runs instead when it is set; `--backup-taken`
 * stands for one; and without the tools to take one, the write is refused.
 */
export async function backupBefore(
  config: CromboloConfig,
  options: BackupOptions,
): Promise<BackupResult> {
  if (config.dialect === 'sqlite') {
    if (config.sqliteFile === ':memory:' || !existsSync(config.sqliteFile)) return { kind: 'none' }
  } else if (config.pgDump) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const proc = Bun.spawn(['sh', '-c', config.pgDump], {
      env: { ...process.env, CROMBOLO_BACKUP_STAMP: stamp, CROMBOLO_BACKUP_REASON: options.reason },
      stdout: 'inherit',
      stderr: 'inherit',
    })
    const code = await proc.exited
    if (code !== 0) throw new Error(`CROMBOLO_PG_DUMP exited with ${code}; not continuing.`)
    return { kind: 'pg-dump' }
  } else if (options.backupTaken) return { kind: 'operator' }
  try {
    const written = await writeBackup(config, {
      note: options.note ?? NOTES[options.reason] ?? `before ${options.reason}`,
      keep: options.keep,
    })
    return { kind: 'backup', path: written.path }
  } catch (error) {
    if (error instanceof PgToolsMissingError) throw new BackupRequiredError(error.message)
    throw error
  }
}
