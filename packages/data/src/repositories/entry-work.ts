/**
 * Which pieces of work an entry's answers were handed to (story 764): a post, a request or a job
 * that keeps an entry, or runs for one, and everything it queues, have one id, `job.work`.
 * docs/forms.md, "Deleting an entry".
 */

import type { Db } from '../database.ts'
import { inChunks } from '../read-ahead.ts'

/** The work a job is of, and the entries that work is about, as far as whoever queues it knows. */
export interface JobWork {
  work: string
  entries?: readonly string[]
}

/** Those of `ids` that are entries here. */
export async function entriesAmong(db: Db, ids: readonly string[]): Promise<string[]> {
  const found: string[] = []
  for (const some of inChunks([...new Set(ids)])) {
    const rows = await db.q.selectFrom('form_entry').select('id').where('id', 'in', some).execute()
    found.push(...rows.map((row) => row.id))
  }
  return found
}

/** Records what a piece of work is about; false, recording nothing, once one of them is deleted. */
export async function recordEntryWork(db: Db, { work, entries = [] }: JobWork): Promise<boolean> {
  const wanted = [...new Set(entries)]
  if ((await entriesAmong(db, wanted)).length < wanted.length) return false
  for (const some of inChunks(wanted))
    await db.q
      .insertInto('entry_work')
      .values(some.map((entry_id) => ({ entry_id, work })))
      .onConflict((oc) => oc.columns(['entry_id', 'work']).doNothing())
      .execute()
  return true
}

/** Whether an entry a piece of work is about has been deleted since. */
export async function entryWorkGone(db: Db, work: string): Promise<boolean> {
  const row = await db.q
    .selectFrom('entry_work as w')
    .leftJoin('form_entry as e', 'e.id', 'w.entry_id')
    .select('w.entry_id')
    .where('w.work', '=', work)
    .where('e.id', 'is', null)
    .limit(1)
    .executeTakeFirst()
  return row !== undefined
}

/** Deletes every job of the work an entry was handed to, one that is running among them. */
export async function deleteEntryJobs(db: Db, entry: string): Promise<void> {
  await db.q
    .deleteFrom('job')
    .where('work', 'in', (eb) =>
      eb.selectFrom('entry_work').select('work').where('entry_id', '=', entry),
    )
    .execute()
  await forgetEntryWork(db, entry)
}

/** Has an entry's work be about it no more, and leaves its jobs. */
export async function forgetEntryWork(db: Db, entry: string): Promise<void> {
  await db.q.deleteFrom('entry_work').where('entry_id', '=', entry).execute()
}
