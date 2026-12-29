/** Media files whose items are gone, noted with the deletion until each is deleted (story 961). */
import type { Db } from '../database.ts'
import { deleteKeyValue, writeKeyValue } from '../migrations.ts'

const NOTE = 'Crombolo.MediaFilesToDelete:'

export interface FilesToDelete {
  note: string
  paths: string[]
}

/** Notes these files in the transaction that deletes their items. */
export async function noteFilesToDelete(tx: Db, paths: readonly string[]): Promise<FilesToDelete> {
  const note = NOTE + crypto.randomUUID()
  await writeKeyValue(tx, note, JSON.stringify(paths))
  return { note, paths: [...paths] }
}

/** What is noted and not yet deleted, a server having stopped there or being at it now. */
export async function filesToDelete(db: Db): Promise<FilesToDelete[]> {
  const rows = await db.q
    .selectFrom('key_value')
    .select(['key', 'value'])
    .where('key', 'like', `${NOTE}%`)
    .execute()
  return rows.map((row) => ({ note: String(row.key), paths: JSON.parse(String(row.value)) }))
}

export const filesDeleted = (db: Db, { note }: FilesToDelete): Promise<void> =>
  deleteKeyValue(db, note)
