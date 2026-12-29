/**
 * What publishing a workspace writes to disk, noted before the first file is touched (story
 * 788): files are not part of the transaction, so a server stopped between them and its commit
 * would leave types and code live with nothing else. Whoever starts next, or publishes next, puts
 * the files where the database says the publish got to. docs/workspaces.md, "Stopped halfway".
 */
import {
  closeSync,
  existsSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import type { FilesEnd } from '@crombolo/content'
import {
  appendCacheInstruction,
  type Db,
  ensureKeyValue,
  Locks,
  readKeyValue,
} from '@crombolo/data'
import { logger } from './logging.ts'
import type { SchemaStore } from './schema-store.ts'

const log = logger('publish')

interface JournalFile {
  target: string
  before: string | null
  after: string | null
  /** What the workspaces published before the last to write it left in it. */
  between?: Array<string | null>
}

interface Journal {
  /** The database it is published in, where that has an id: another's on the same folder is not ours. */
  database?: string
  /** The workspaces published together, by id: all of them are published, or none. */
  workspaces: number[]
  /** The change it makes, where it publishes no workspace: made once the database has it. */
  change?: string
  /** When it was first noted: one is finished after those before it. */
  at?: string
  /** It was made and its files are in place: only what follows them is left. */
  placed?: true
  files: JournalFile[]
}

export interface JournalSite {
  siteDir: string
  schemaDir: string
  schemaCacheDir?: string
  schemaStore?: SchemaStore | undefined
}

/** What is said of a publish, or an undo, that was made where something that follows it couldn't be done. */
export const PUBLISHED_NOT_FINISHED =
  'It is published. Some of what follows isn’t finished yet. The site tries again every minute.'
export const UNDONE_NOT_FINISHED =
  'It is undone. Some of what follows isn’t finished yet. The site tries again every minute.'

const DATABASE_ID = 'Crombolo.DatabaseId'

/** Gives the database its id, as a server starts: before a publish, whose own rows can be lost. */
export const ensureDatabaseId = (db: Db): Promise<string> =>
  ensureKeyValue(db, DATABASE_ID, () => crypto.randomUUID())

export const databaseId = (db: Db): Promise<string | undefined> => readKeyValue(db, DATABASE_ID)

const folderOf = (siteDir: string) => join(siteDir, '.crombolo', 'publishing')

const textAt = (target: string): string | null =>
  existsSync(target) ? readFileSync(target, 'utf8') : null

function put(target: string, text: string | null): void {
  if (text === null) {
    rmSync(target, { force: true })
    return
  }
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, text)
}

/**
 * Whether a file still says what the publish left: a file changed since is someone's own, and one
 * cut off as it was written holds only its start. Pure.
 */
const leftAt = (now: string | null, from: string | null, to: string | null): boolean =>
  now === from || (now !== null && to?.startsWith(now) === true)

/** Puts a note in the folder whole, or not at all. */
function keepNote(file: string, journal: Journal): void {
  try {
    const handle = openSync(`${file}.part`, 'w')
    try {
      writeSync(handle, JSON.stringify(journal))
      fsyncSync(handle)
    } finally {
      closeSync(handle)
    }
    renameSync(`${file}.part`, file)
  } catch (error) {
    rmSync(`${file}.part`, { force: true })
    throw error
  }
}

/**
 * The files a publish is about to write, noted with `add` before each is touched and forgotten once
 * it is `over`; kept where something of them is left to do. Several workspaces published together
 * share one: a file more than one of them writes goes back to what it said before the first.
 */
export function openJournal(
  siteDir: string,
  made: { workspaces: readonly number[]; change?: string },
  database?: string,
): {
  add(entries: ReadonlyArray<readonly [target: string, text: string | null]>): void
  over(how?: FilesEnd): void
} {
  const folder = folderOf(siteDir)
  const file = join(folder, `${crypto.randomUUID()}.json`)
  const at = new Date().toISOString()
  const files = new Map<string, JournalFile>()
  const note = (): Journal => ({
    ...(database ? { database } : {}),
    workspaces: [...made.workspaces],
    ...(made.change ? { change: made.change } : {}),
    at,
    files: [...files.values()],
  })
  return {
    add(entries) {
      mkdirSync(folder, { recursive: true })
      for (const [target, after] of entries) {
        const held = files.get(target)
        files.set(target, {
          target,
          before: held ? held.before : textAt(target),
          after,
          ...(held ? { between: [...(held.between ?? []), held.after] } : {}),
        })
      }
      keepNote(file, note())
    },
    over(how = 'over') {
      try {
        end(how)
      } catch (error) {
        log.error('The note of a publish could not be ended: {error}', { error: String(error) })
      }
    },
  }

  function end(how: FilesEnd) {
    if (how === 'to-follow' && files.size > 0) keepNote(file, { ...note(), placed: true })
    else if (how === 'to-put-back')
      log.error('Some files of what was not published are still to be put back: {files}', {
        files: [...files.keys()].join(', '),
      })
    else rmSync(file, { force: true })
  }
}

const journalsIn = (siteDir: string): string[] => {
  const folder = folderOf(siteDir)
  return existsSync(folder)
    ? readdirSync(folder)
        .filter((name) => name.endsWith('.json'))
        .map((name) => join(folder, name))
    : []
}

/**
 * The schema store given each definition of a publish that was made, as it is on disk now, where
 * the store still has one from before it.
 */
async function intoStore(site: JournalSite, files: readonly JournalFile[]): Promise<void> {
  const store = site.schemaStore
  if (!store) return
  for (const dir of new Set([site.schemaCacheDir ?? site.schemaDir, site.schemaDir]))
    for (const { target, before, between = [] } of files) {
      const key = relative(dir, target)
      if (key.startsWith('..') || !key.endsWith('.ts')) continue
      const at = key.split(sep).join('/')
      const now = textAt(target)
      const stored = (await store.read(at)) ?? null
      if (stored === now || ![before, ...between].includes(stored)) continue
      if (now === null) await store.remove(at)
      else await store.write(at, now)
    }
}

/** Whether the database has the publish, or the change, whose files are noted. */
export async function wasMade(
  db: Db,
  { workspaces, change }: Pick<Journal, 'workspaces' | 'change'>,
): Promise<boolean> {
  const row = change
    ? await db.q
        .selectFrom('content_transfer_run')
        .select('id')
        .where('id', '=', change)
        .executeTakeFirst()
    : workspaces.length > 0
      ? await db.q
          .selectFrom('workspace')
          .select('id')
          .where('id', 'in', workspaces)
          .where('state', '=', 'merged')
          .executeTakeFirst()
      : undefined
  return row !== undefined
}

/** One noted publish finished, or its files put back; false where what follows it still can't be done. */
async function recoverOne(
  db: Db,
  site: JournalSite,
  by: string,
  file: string,
  journal: Journal,
): Promise<boolean> {
  const made = journal.placed === true || (await wasMade(db, journal))
  if (!journal.placed)
    for (const { target, before, after, between = [] } of journal.files) {
      const now = textAt(target)
      const ours =
        (made
          ? leftAt(now, before, after)
          : leftAt(now, after, after) || leftAt(now, before, before)) ||
        between.some((text) => leftAt(now, text, text))
      const text = made ? after : before
      if (ours && now !== text) put(target, text)
    }
  if (made) {
    try {
      await intoStore(site, journal.files)
    } catch (error) {
      if (!journal.placed) {
        keepNote(file, { ...journal, placed: true })
        log.error('A published workspace’s definitions did not reach the schema store: {error}', {
          error: String(error),
        })
      }
      return false
    }
    await appendCacheInstruction(db, {
      kind: 'components',
      payload: { from: 'workspace-merge' },
      by: `${by}:recovered`,
    })
  }
  rmSync(file, { force: true })
  log.warning(
    made
      ? 'What was left of publishing a workspace is done: its {files} file(s) are in place.'
      : 'A server stopped while publishing a workspace: its {files} file(s) are as they were before.',
    { files: journal.files.length },
  )
  return true
}

/**
 * Finishes, or puts back, the files of each publish a server was stopped in or couldn't finish.
 * Under the schema lock, which a publish still running holds: one is never taken from under it.
 * That lock is one database's, so what is noted for another database on the same folder is left to
 * it. Fails where files are still not as the database has them, once the others have been tried.
 */
export async function recoverPublishes(db: Db, site: JournalSite, by: string): Promise<number> {
  if (journalsIn(site.siteDir).length === 0) return 0
  return db.locks.withLock(Locks.Schema, async () => {
    const database = await databaseId(db)
    const noted = journalsIn(site.siteDir)
      .map((file) => ({ file, journal: JSON.parse(readFileSync(file, 'utf8')) as Journal }))
      .filter(({ journal }) => !journal.database || journal.database === database)
      .sort((a, b) => (a.journal.at ?? '').localeCompare(b.journal.at ?? ''))
    let recovered = 0
    const failed: unknown[] = []
    for (const { file, journal } of noted)
      try {
        if (await recoverOne(db, site, by, file, journal)) recovered++
      } catch (error) {
        log.error('The files of a publish could not be put right yet: {error}', {
          error: String(error),
        })
        failed.push(error)
      }
    if (failed.length > 0) throw failed[0]
    return recovered
  })
}
