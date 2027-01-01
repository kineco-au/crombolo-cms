/**
 * Work that writes the database and files, noted until its last step is done (story 1097). What
 * finishes it is the server's (`packages/server/src/journal.ts`). docs/architecture.md, "Work that
 * writes the database and files".
 */
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'

export interface UnfinishedWork {
  id: number
  kind: string
  payload: unknown
  /** Whether the database has its part of the work: one that hasn't is taken back. */
  made: boolean
  stepsDone: string[]
  /** Who is at it, where that is work done outside a lock. */
  mark?: unknown
  /** The folder it needs, where only the server that has that can finish it. */
  place?: string
  /** Why it wasn't finished the last time. */
  problem?: string
  notedAt: Date
  touchedAt: Date
}

export type NewWork = Pick<UnfinishedWork, 'kind' | 'payload' | 'made'> &
  Partial<Pick<UnfinishedWork, 'stepsDone' | 'mark' | 'place'>>

export class UnfinishedWorkRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  async note(work: NewWork): Promise<number> {
    const now = DbDate.toDb(new Date())
    const row = await this.#db.q
      .insertInto('unfinished_work')
      .values({
        kind: work.kind,
        payload: JSON.stringify(work.payload),
        made: this.#db.dialect.boolValue(work.made),
        steps_done: JSON.stringify(work.stepsDone ?? []),
        work_mark: work.mark === undefined ? null : JSON.stringify(work.mark),
        place: work.place ?? null,
        noted_at: now,
        touched_at: now,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    return Number(row.id)
  }

  /** Each there is, or of some kinds, the first noted first. */
  async all(kinds?: readonly string[]): Promise<UnfinishedWork[]> {
    const rows = await this.#db.q
      .selectFrom('unfinished_work')
      .selectAll()
      .$if(kinds !== undefined, (q) => q.where('kind', 'in', [...(kinds ?? [])]))
      .orderBy('id')
      .execute()
    return rows.map(workFrom)
  }

  async byId(id: number): Promise<UnfinishedWork | undefined> {
    const row = await this.#db.q
      .selectFrom('unfinished_work')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst()
    return row && workFrom(row)
  }

  /** Changes what is said of one; `null` takes its mark, or its problem, away. */
  async amend(
    id: number,
    change: Partial<Pick<UnfinishedWork, 'payload' | 'made' | 'stepsDone'>> & {
      mark?: unknown
      problem?: string | null
    },
  ): Promise<void> {
    const json = (value: unknown) => (value === null ? null : JSON.stringify(value))
    await this.#db.q
      .updateTable('unfinished_work')
      .set({
        ...(change.payload === undefined ? {} : { payload: JSON.stringify(change.payload) }),
        ...(change.made === undefined ? {} : { made: this.#db.dialect.boolValue(change.made) }),
        ...(change.stepsDone ? { steps_done: JSON.stringify(change.stepsDone) } : {}),
        ...(change.mark === undefined ? {} : { work_mark: json(change.mark) }),
        ...(change.problem === undefined ? {} : { problem: change.problem }),
        touched_at: DbDate.toDb(new Date()),
      })
      .where('id', '=', id)
      .execute()
  }

  /** False where somebody else had forgotten it already. */
  async forget(id: number): Promise<boolean> {
    const gone = await this.#db.q
      .deleteFrom('unfinished_work')
      .where('id', '=', id)
      .returning('id')
      .execute()
    return gone.length > 0
  }
}

function workFrom(row: {
  id: unknown
  kind: string
  payload: string
  made: unknown
  steps_done: string
  work_mark: string | null
  place: string | null
  problem: string | null
  noted_at: unknown
  touched_at: unknown
}): UnfinishedWork {
  return {
    id: Number(row.id),
    kind: row.kind,
    payload: JSON.parse(row.payload),
    made: fromDbBool(row.made),
    stepsDone: JSON.parse(row.steps_done) as string[],
    ...(row.work_mark === null ? {} : { mark: JSON.parse(row.work_mark) }),
    ...(row.place === null ? {} : { place: row.place }),
    ...(row.problem === null ? {} : { problem: row.problem }),
    notedAt: DbDate.fromDb(row.noted_at) ?? new Date(0),
    touchedAt: DbDate.fromDb(row.touched_at) ?? new Date(0),
  }
}
