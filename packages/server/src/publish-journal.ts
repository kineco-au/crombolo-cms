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
import {
  appendCacheInstruction,
  type Db,
  ensureKeyValue,
  Locks,
  readKeyValue,
} from '@crombolo/data'
import { logger } from './logging.ts'
import type { SchemaStore } from './schema-store.ts'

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
  files: JournalFile[]
}

export interface JournalSite {
  siteDir: string
  schemaDir: string
  schemaCacheDir?: string
  schemaStore?: SchemaStore | undefined
}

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

/**
 * The files a publish is about to write, noted with `add` before each is touched and forgotten
 * once it is `over`. Several workspaces published together share one: a file more than one of
 * them writes goes back to what it said before the first.
 */
export function openJournal(
  siteDir: string,
  made: { workspaces: readonly number[]; change?: string },
  database?: string,
): {
  add(entries: ReadonlyArray<readonly [target: string, text: string | null]>): void
  over(): void
} {
  const folder = folderOf(siteDir)
  const file = join(folder, `${crypto.randomUUID()}.json`)
  const files = new Map<string, JournalFile>()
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
      const journal: Journal = {
        ...(database ? { database } : {}),
        workspaces: [...made.workspaces],
        ...(made.change ? { change: made.change } : {}),
        files: [...files.values()],
      }
      const handle = openSync(`${file}.part`, 'w')
      try {
        writeSync(handle, JSON.stringify(journal))
        fsyncSync(handle)
      } finally {
        closeSync(handle)
      }
      renameSync(`${file}.part`, file)
    },
    over: () => rmSync(file, { force: true }),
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

/** The schema store given each definition of a publish that was made, where it still has the one before. */
async function intoStore(site: JournalSite, files: readonly JournalFile[]): Promise<void> {
  const store = site.schemaStore
  if (!store) return
  for (const dir of new Set([site.schemaCacheDir ?? site.schemaDir, site.schemaDir]))
    for (const { target, before, after } of files) {
      const key = relative(dir, target)
      if (key.startsWith('..') || !key.endsWith('.ts')) continue
      const at = key.split(sep).join('/')
      if (((await store.read(at)) ?? null) !== before) continue
      if (after === null) await store.remove(at)
      else await store.write(at, after)
    }
}

async function wasMade(db: Db, { workspaces, change }: Journal): Promise<boolean> {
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

/**
 * Finishes, or puts back, the files of each publish a server was stopped in. Under the schema
 * lock, which a publish still running holds: one is never taken from under it. That lock is one
 * database's, so what is noted for another database on the same folder is left to it.
 */
export async function recoverPublishes(db: Db, site: JournalSite, by: string): Promise<number> {
  if (journalsIn(site.siteDir).length === 0) return 0
  return db.locks.withLock(Locks.Schema, async () => {
    let recovered = 0
    const database = await databaseId(db)
    for (const file of journalsIn(site.siteDir)) {
      const journal = JSON.parse(readFileSync(file, 'utf8')) as Journal
      if (journal.database && journal.database !== database) continue
      const made = await wasMade(db, journal)
      for (const { target, before, after, between = [] } of journal.files) {
        const now = textAt(target)
        const ours =
          (made ? leftAt(now, before, after) : leftAt(now, after, after)) ||
          between.some((text) => leftAt(now, text, text))
        if (ours) put(target, made ? after : before)
      }
      if (made) {
        await intoStore(site, journal.files)
        await appendCacheInstruction(db, {
          kind: 'components',
          payload: { from: 'workspace-merge' },
          by: `${by}:recovered`,
        })
      }
      rmSync(file, { force: true })
      recovered++
      logger('publish').warning(
        made
          ? 'A server stopped just after publishing a workspace: its {files} file(s) are in place.'
          : 'A server stopped while publishing a workspace: its {files} file(s) are as they were before.',
        { files: journal.files.length },
      )
    }
    return recovered
  })
}
