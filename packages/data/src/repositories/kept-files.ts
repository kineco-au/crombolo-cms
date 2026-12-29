/** The files of media deleted for good, kept for a time so that an undo has them (story 943). */
import type { Db } from '../database.ts'
import { deleteKeyValue, writeKeyValue } from '../migrations.ts'
import { inChunks } from '../read-ahead.ts'

const KEPT = 'Crombolo.MediaFileKept:'

export interface FileKept {
  /** The address it was served at. */
  src: string
  /** The folder of the store it is in, which nobody can guess. */
  place: string
  /** When it goes, as an ISO time. */
  until: string
  /** An undo has put it where it is served from too. */
  back?: true
}

const keyOf = (src: string) => KEPT + new Bun.CryptoHasher('sha256').update(src).digest('hex')

export const keepFile = (db: Db, file: FileKept): Promise<void> =>
  writeKeyValue(db, keyOf(file.src), JSON.stringify(file))

export const keptNoMore = (db: Db, src: string): Promise<void> => deleteKeyValue(db, keyOf(src))

/** Those of these addresses that have a file kept. */
export async function filesKept(db: Db, srcs: Iterable<string>): Promise<Map<string, FileKept>> {
  const out = new Map<string, FileKept>()
  for (const keys of inChunks(new Set([...srcs].map(keyOf))))
    for (const row of await db.q
      .selectFrom('key_value')
      .select('value')
      .where('key', 'in', keys)
      .execute()) {
      const file = JSON.parse(String(row.value)) as FileKept
      out.set(file.src, file)
    }
  return out
}

export async function allFilesKept(db: Db): Promise<FileKept[]> {
  const rows = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', 'like', `${KEPT}%`)
    .execute()
  return rows.map((row) => JSON.parse(String(row.value)) as FileKept)
}
