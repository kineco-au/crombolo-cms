/**
 * The reports of developer renders (story 799): each its own person's, for five minutes and among
 * their newest twenty. One past its time is gone, whether or not the sweep has reached it yet.
 */
import type { Db } from './database.ts'
import { DbDate } from './dialect.ts'

/** How long a report is kept. */
export const DEVELOPER_REPORT_LASTS_MS = 5 * 60_000
/** How many a person has at once. */
export const DEVELOPER_REPORTS_KEPT = 20

const cutoff = (now: number) => DbDate.toDb(new Date(now - DEVELOPER_REPORT_LASTS_MS))

/** Keeps a report for a person, by their user key, and lets go of all but their newest. */
export async function keepDeveloperReport(
  db: Db,
  person: string,
  report: { id: string },
  now = Date.now(),
): Promise<void> {
  const who = person.toLowerCase()
  await db.q
    .insertInto('developer_report')
    .values({
      report_key: report.id.toLowerCase(),
      person: who,
      data: JSON.stringify(report),
      made_at: DbDate.toDb(new Date(now)),
    })
    .execute()
  const oldest = await db.q
    .selectFrom('developer_report')
    .select('id')
    .where('person', '=', who)
    .orderBy('id', 'desc')
    .offset(DEVELOPER_REPORTS_KEPT)
    .limit(1)
    .executeTakeFirst()
  if (oldest)
    await db.q
      .deleteFrom('developer_report')
      .where('person', '=', who)
      .where('id', '<=', oldest.id)
      .execute()
}

/** Puts a report in the place of the one kept under its id, for as long as that one had left. */
export async function replaceDeveloperReport(
  db: Db,
  person: string,
  report: { id: string },
): Promise<void> {
  await db.q
    .updateTable('developer_report')
    .set({ data: JSON.stringify(report) })
    .where('report_key', '=', report.id.toLowerCase())
    .where('person', '=', person.toLowerCase())
    .execute()
}

/** A person's own report; undefined for another's, and for one past its time. */
export async function developerReport<T = unknown>(
  db: Db,
  person: string,
  id: string,
  now = Date.now(),
): Promise<T | undefined> {
  const row = await db.q
    .selectFrom('developer_report')
    .select('data')
    .where('report_key', '=', id.toLowerCase())
    .where('person', '=', person.toLowerCase())
    .where('made_at', '>=', cutoff(now))
    .executeTakeFirst()
  return row ? (JSON.parse(row.data) as T) : undefined
}

/** Deletes every report past its time, and answers how many went. */
export async function sweepDeveloperReports(db: Db, now = Date.now()): Promise<number> {
  const gone = await db.q
    .deleteFrom('developer_report')
    .where('made_at', '<', cutoff(now))
    .executeTakeFirst()
  return Number(gone.numDeletedRows ?? 0)
}
