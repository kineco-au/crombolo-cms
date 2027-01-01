/**
 * The making, publishing or undoing of a change, waited for as a job (story 1257): a row of
 * `remote_job` for each, read by whichever server is asked. docs/remote-protocol.md.
 */
import type { WorkMade } from '../change-work.ts'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'

export const CHANGE_JOB_KINDS = ['stage', 'publish', 'undo'] as const
export type ChangeJobKind = (typeof CHANGE_JOB_KINDS)[number]
export type ChangeJobState = 'running' | 'done' | 'refused' | 'failed'

/** What the request would have been answered. */
export interface JobAnswer {
  status: number
  body: unknown
}

export interface ChangeJob {
  id: string
  kind: ChangeJobKind
  requestedBy: string
  requestedByName: string
  state: ChangeJobState
  /** The name its client gave it, and a hash of what it asked for with it. */
  key: string | null
  request: string | null
  beatSeconds: number | null
  heartbeatAt: Date
  /** When its work was committed, and what that made. */
  markedAt: Date | undefined
  made: WorkMade
  answer: JobAnswer | null
  createdAt: Date
}

type Row = Record<string, unknown>
const text = (value: unknown) => (value === null || value === undefined ? null : String(value))
const parsed = <T>(value: unknown): T | null =>
  typeof value === 'string' && value !== '' ? (JSON.parse(value) as T) : null

const jobFrom = (row: Row): ChangeJob => ({
  id: String(row.id),
  kind: row.kind as ChangeJobKind,
  requestedBy: String(row.requested_by),
  requestedByName: String(row.requested_by_name),
  state: row.state as ChangeJobState,
  key: text(row.request_key),
  request: text(row.request),
  beatSeconds: row.beat_seconds === null ? null : Number(row.beat_seconds),
  heartbeatAt: DbDate.fromDb(row.heartbeat_at) ?? new Date(0),
  markedAt: DbDate.fromDb(row.marked_at),
  made: parsed<WorkMade>(row.made) ?? {},
  answer: parsed<JobAnswer>(row.answer),
  createdAt: DbDate.fromDb(row.create_date) ?? new Date(0),
})

const DAY = 24 * 60 * 60 * 1000

export class ChangeJobRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  get #jobs() {
    return this.#db.q
      .selectFrom('remote_job')
      .selectAll()
      .where('kind', 'in', [...CHANGE_JOB_KINDS])
  }

  /** Notes a job that begins; false where its person has one of that key already. */
  async create(
    job: Pick<
      ChangeJob,
      'id' | 'kind' | 'requestedBy' | 'requestedByName' | 'key' | 'request' | 'beatSeconds'
    > & { environment: string },
  ): Promise<boolean> {
    const now = Date.now()
    // In a transaction of its own, so that on SQLite it isn't undone with somebody else's.
    return this.#db.transaction(async (tx) => {
      const made = await tx.q
        .insertInto('remote_job')
        .values({
          id: job.id,
          kind: job.kind,
          environment: job.environment,
          requested_by: job.requestedBy,
          requested_by_name: job.requestedByName,
          options: '{}',
          state: 'running',
          request_key: job.key,
          request: job.request,
          beat_seconds: job.beatSeconds,
          heartbeat_at: DbDate.toDb(new Date(now)),
          expires_at: DbDate.toDb(new Date(now + DAY)),
          create_date: DbDate.toDb(new Date(now)),
        })
        .onConflict((oc) => oc.columns(['requested_by', 'request_key']).doNothing())
        .returning('id')
        .execute()
      return made.length > 0
    })
  }

  async byId(id: string): Promise<ChangeJob | undefined> {
    const row = await this.#jobs.where('id', '=', id).executeTakeFirst()
    return row && jobFrom(row)
  }

  async byKey(person: string, key: string): Promise<ChangeJob | undefined> {
    const row = await this.#jobs
      .where('requested_by', '=', person)
      .where('request_key', '=', key)
      .executeTakeFirst()
    return row && jobFrom(row)
  }

  /** Somebody's own, the newest first. */
  async of(person: string): Promise<ChangeJob[]> {
    const rows = await this.#jobs
      .where('requested_by', '=', person)
      .orderBy('create_date', 'desc')
      .orderBy('id')
      .execute()
    return rows.map(jobFrom)
  }

  /** Says that the server running it was alive as this was asked; nothing where it is known since. */
  async beat(id: string, asked = new Date()): Promise<void> {
    await this.#db.q
      .updateTable('remote_job')
      .set({ heartbeat_at: DbDate.toDb(asked) })
      .where('id', '=', id)
      .where('state', '=', 'running')
      .where('heartbeat_at', '<', DbDate.toDb(asked))
      .execute()
  }

  /**
   * On the transaction of its work, the last thing: false where it was called failed meanwhile. A
   * beat as well, as those of its server may have waited for that transaction.
   */
  async mark(id: string, made: WorkMade): Promise<boolean> {
    const now = DbDate.toDb(new Date())
    const rows = await this.#db.q
      .updateTable('remote_job')
      .set({ marked_at: now, heartbeat_at: now, made: JSON.stringify(made) })
      .where('id', '=', id)
      .where('state', '=', 'running')
      .returning('id')
      .execute()
    return rows.length > 0
  }

  /** Ends one that runs, which is kept a day from then on. */
  async end(id: string, state: ChangeJobState, answer: JobAnswer | null): Promise<void> {
    await this.#db.transaction(async (tx) => {
      const now = DbDate.toDb(new Date())
      await tx.q
        .updateTable('remote_job')
        .set({
          state,
          answer: answer && JSON.stringify(answer),
          heartbeat_at: now,
          expires_at: now,
        })
        .where('id', '=', id)
        .where('state', '=', 'running')
        .execute()
    })
  }

  /**
   * Ends one whose server was last heard from before `since`: done where its work was committed,
   * else failed. Whichever comes first of this and `mark` holds.
   */
  async stopped(id: string, since: Date): Promise<void> {
    await this.#db.transaction(async (tx) => {
      const now = DbDate.toDb(new Date())
      for (const state of ['done', 'failed'] as const)
        await tx.q
          .updateTable('remote_job')
          .set({ state, expires_at: now })
          .where('id', '=', id)
          .where('state', '=', 'running')
          .where('heartbeat_at', '<', DbDate.toDb(since))
          .where('marked_at', state === 'done' ? 'is not' : 'is', null)
          .execute()
    })
  }

  /** Forgets those that ended a day ago. */
  async sweep(): Promise<void> {
    await this.#db.q
      .deleteFrom('remote_job')
      .where('kind', 'in', [...CHANGE_JOB_KINDS])
      .where('expires_at', '<', DbDate.toDb(new Date(Date.now() - DAY)))
      .execute()
  }
}
