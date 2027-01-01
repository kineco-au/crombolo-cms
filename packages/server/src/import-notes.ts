/**
 * What the database remembers of an import beside its run: that it isn't whole, that it was cleared,
 * and that it was undone before it was whole. docs/content-transfer.md, "Cut short".
 */
import { allSchemaStates, type Db, TransferRunRepository, writeKeyValue } from '@crombolo/data'
import { type NotedImport, overtakenBy } from './import-overtaken.ts'

export const NOTE = 'Crombolo.ImportToFinish:'
export const CLEARED = 'Crombolo.ImportCleared:'
/** An import undone before all of its files were in: undoing that doesn't bring them (story 1322). */
export const LEFT_OUT = 'Crombolo.ImportLeftOut:'

export interface ImportToFinish extends NotedImport {
  /** Its folder's name until the run's own takes its place. */
  dir: string
  /**
   * Its types are in the database and not in the site's files yet, which are as the database was
   * before it (story 1284).
   */
  definitionsOut?: { version: string; hash: string | null }
  /** Cleared as it was undone, not by a later import. */
  undone?: true
}

/** Notes it in the transaction of its content, as later than each noted already. */
export async function noteImport(tx: Db, noted: Omit<ImportToFinish, 'at'>): Promise<void> {
  const last = Date.parse((await importsToFinish(tx)).at(-1)?.at ?? '') || 0
  const at = new Date(Math.max(Date.now(), last + 1)).toISOString()
  await writeKeyValue(tx, NOTE + noted.run, JSON.stringify({ ...noted, at }))
}

/** The imports whose files, code or site data are not all in place yet, oldest first. */
export const importsToFinish = (db: Db): Promise<ImportToFinish[]> => notesUnder(db, NOTE)

export async function notesUnder(db: Db, prefix: string): Promise<ImportToFinish[]> {
  const rows = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', 'like', `${prefix}%`)
    .execute()
  return rows
    .map(({ value }) => JSON.parse(String(value)) as ImportToFinish)
    .sort((a, b) => a.at.localeCompare(b.at))
}

/** Notes that an import's files are in, which lets the site's definitions be read from them again. */
export async function noteFilesIn(db: Db, run: string): Promise<void> {
  const noted = await notedFor(db, run)
  if (!noted?.definitionsOut) return
  const { definitionsOut: _, ...rest } = noted
  await writeKeyValue(db, NOTE + run, JSON.stringify(rest))
}

/** Whether an import has types in the database that the site's files haven't got yet. */
export async function definitionsOut(db: Db): Promise<boolean> {
  const noted = await importsToFinish(db)
  return noted.some((one) => one.definitionsOut && !overtakenBy(noted, one.run))
}

export const notedFor = async (db: Db, run: string) =>
  (await importsToFinish(db)).find((one) => one.run === run)

export const isToFinish = async (db: Db, run: string): Promise<boolean> =>
  (await notedFor(db, run)) !== undefined

export const importNeverWhole = (run: string): string =>
  `Not all files of the import ${run} went in before it was reverted. Import the package again to put them in.`

/**
 * The definitions from before an import that was undone with its files never in, where the database
 * still has that import's: something made meanwhile uses them.
 */
export async function beforeLeftOut(
  db: Db,
): Promise<{ version: string; hash: string | null } | undefined> {
  const states = (await allSchemaStates(db)).filter(({ status }) => status === 'current')
  const [before, now] = states.slice(-2)
  if (!before || !now) return undefined
  const rows = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', 'like', `${LEFT_OUT}%`)
    .execute()
  const runs = new TransferRunRepository(db)
  for (const { value } of rows)
    if ((await runs.byId(String(value)))?.schemaStateId === now.id)
      return { version: before.version, hash: before.hash }
  return undefined
}

/** What to say as an import is brought back by undoing its undo, where not all of it was in. */
export async function neverWhole(db: Db, run: string): Promise<string | undefined> {
  const row = await db.q
    .selectFrom('key_value')
    .select('key')
    .where('key', '=', LEFT_OUT + run)
    .executeTakeFirst()
  return row ? importNeverWhole(run) : undefined
}
