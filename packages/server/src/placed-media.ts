/**
 * Media files placed for a save a server stopped in, which nothing came to name (story 952). Each is
 * noted beside its upload before it is placed, and the note goes with the upload once it is saved.
 */
import {
  assertLocksStand,
  type Db,
  filesNotNeeded,
  Locks,
  MediaAccessRepository,
} from '@crombolo/data'
import type { MediaFileStore } from './media-files.ts'
import { stillAtWork } from './work-mark.ts'

/** How long a copy on another machine is taken to be under way: no lock says that it is. */
const COPYING_ELSEWHERE_MS = 12 * 60 * 60_000

/** Whether an entry of a form names a file: its files are no media item's. */
async function inAnyEntry(db: Db, src: string): Promise<boolean> {
  const row = await db.q
    .selectFrom('form_entry_value')
    .select('entry_id')
    .where('value', 'like', `%${src}%`)
    .limit(1)
    .executeTakeFirst()
  return row !== undefined
}

/** Removes them; returns how many went. A save under way holds its tree's lock, and is waited for. */
export async function removeUnsavedMedia(db: Db, files: MediaFileStore): Promise<number> {
  const left = (await files.placements()).filter(({ by }) => !stillAtWork(by, COPYING_ELSEWHERE_MS))
  if (left.length === 0) return 0
  return db.locks.withLock(Locks.MediaTree, () =>
    db.locks.withLock(Locks.ContentTree, () =>
      db.transaction(async (tx) => {
        let removed = 0
        for (const { note, src } of left) {
          await assertLocksStand()
          const [unneeded] = await filesNotNeeded(tx, [src])
          if (
            unneeded &&
            !(await new MediaAccessRepository(tx).inAnyValue(src)) &&
            !(await inAnyEntry(tx, src))
          ) {
            await files.remove(src)
            removed += 1
          }
          await files.store.delete(note)
        }
        return removed
      }),
    ),
  )
}
