/** Media files whose items are gone, noted with the deletion until each is dealt with (story 961). */
import type { Db } from '../database.ts'
import { deleteKeyValue, writeKeyValue } from '../migrations.ts'

const NOTE = 'Crombolo.MediaFilesToDelete:'
/** Those nothing may bring back, which go at once. */
const NOW = 'Crombolo.MediaFilesToDeleteNow:'

export interface FilesToDelete {
  note: string
  paths: string[]
  /** An undo may bring their items back, so they are kept for a time (story 943). */
  keep: boolean
}

/** Notes these files in the transaction that deletes their items. */
export async function noteFilesToDelete(
  tx: Db,
  paths: readonly string[],
  { keep }: { keep: boolean },
): Promise<FilesToDelete> {
  const note = (keep ? NOTE : NOW) + crypto.randomUUID()
  await writeKeyValue(tx, note, JSON.stringify(paths))
  return { note, paths: [...paths], keep }
}

/** What is noted and not yet dealt with, a server having stopped there or being at it now. */
export async function filesToDelete(db: Db): Promise<FilesToDelete[]> {
  const rows = await db.q
    .selectFrom('key_value')
    .select(['key', 'value'])
    .where((eb) => eb.or([eb('key', 'like', `${NOTE}%`), eb('key', 'like', `${NOW}%`)]))
    .execute()
  return rows.map((row) => ({
    note: String(row.key),
    paths: JSON.parse(String(row.value)),
    keep: String(row.key).startsWith(NOTE),
  }))
}

export const filesDeleted = (db: Db, { note }: FilesToDelete): Promise<void> =>
  deleteKeyValue(db, note)
