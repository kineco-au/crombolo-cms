/**
 * An analytics tool's answers, kept (story 602): one row for each question asked, so a page's
 * figures are asked of the tool once in a while however many servers and people want them.
 */
import type { Db } from './database.ts'
import { DbDate } from './dialect.ts'

export interface KeptFigures {
  answer: string
  askedAt: Date
}

/** The answer kept for a question, by its hash, and when it was asked. */
export async function keptFigures(db: Db, question: string): Promise<KeptFigures | undefined> {
  const row = await db.q
    .selectFrom('analytics_figure')
    .select(['answer', 'asked_at'])
    .where('question', '=', question)
    .executeTakeFirst()
  return row
    ? { answer: row.answer, askedAt: DbDate.fromDb(row.asked_at) ?? new Date(0) }
    : undefined
}

export async function keepFigures(
  db: Db,
  question: string,
  answer: string,
  askedAt = new Date(),
): Promise<void> {
  const at = DbDate.toDb(askedAt)
  await db.q
    .insertInto('analytics_figure')
    .values({ question, answer, asked_at: at })
    .onConflict((oc) => oc.column('question').doUpdateSet({ answer, asked_at: at }))
    .execute()
}

/** Removes answers asked before `before`, or every one, and answers how many went. */
export async function removeKeptFigures(db: Db, before?: Date): Promise<number> {
  const removed = await db.q
    .deleteFrom('analytics_figure')
    .$if(before !== undefined, (q) => q.where('asked_at', '<', DbDate.toDb(before ?? new Date())))
    .executeTakeFirst()
  return Number(removed.numDeletedRows ?? 0)
}
