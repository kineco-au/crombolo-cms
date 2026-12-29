/**
 * The background job queue (story 187): every owner's jobs in one table,
 * claimed by one node at a time, and each schedule's last occurrence.
 * docs/rendering.md, "Background jobs".
 */
import { randomUUID } from 'node:crypto'
import type { ExpressionBuilder } from 'kysely'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import type { CoreTables } from '../tables.gen.ts'
import { entryWorkGone, type JobWork, recordEntryWork } from './entry-work.ts'

export type JobState = 'queued' | 'running' | 'succeeded' | 'failed'

export interface JobProgress {
  done: number
  total?: number
  note?: string
}

export interface JobRow {
  id: string
  /** `site`, or the bundle's id. */
  owner: string
  name: string
  payload: unknown
  state: JobState
  attempts: number
  maxAttempts: number
  nextAttemptAt: Date
  claimedBy: string | null
  claimedAt: Date | null
  progress: JobProgress | null
  lastError: string | null
  queuedBy: string | null
  createdAt: Date
  finishedAt: Date | null
  /** Story 725: where the post that queued it was made; the live site when neither is set. */
  preview: boolean
  workspace: string | null
  /** Story 764: the piece of work it is of, where that may hand it an entry's answers. */
  work: string | null
}

const date = (value: unknown): Date | null => DbDate.fromDb(value) ?? null

const parse = <T>(value: unknown): T | null => {
  if (value === null || value === undefined) return null
  try {
    return JSON.parse(String(value)) as T
  } catch {
    return null
  }
}

// biome-ignore lint/suspicious/noExplicitAny: a row as the driver hands it back
function rowOf(row: any): JobRow {
  return {
    id: String(row.id).toLowerCase(),
    owner: row.owner,
    name: row.name,
    payload: parse(row.payload),
    state: row.state as JobState,
    attempts: Number(row.attempts),
    maxAttempts: Number(row.max_attempts),
    nextAttemptAt: date(row.next_attempt_at) ?? new Date(0),
    claimedBy: row.claimed_by ?? null,
    claimedAt: date(row.claimed_at),
    progress: parse<JobProgress>(row.progress),
    lastError: row.last_error ?? null,
    queuedBy: row.queued_by ?? null,
    createdAt: date(row.created_at) ?? new Date(0),
    finishedAt: date(row.finished_at),
    preview: Boolean(row.preview),
    workspace: row.workspace ?? null,
    work: row.work ?? null,
  }
}

/** An owner's jobs a server has the code for. */
export interface JobsHere {
  owner: string
  /** By name; absent, whatever they are called. */
  names?: readonly string[]
  /** Those of `name` whose payload's `alias` is one of `aliases`. */
  events?: { name: string; aliases: readonly string[] }
}

/** A job that only this holds may be changed by it: `claimedBy` is new at each claim. */
export type HeldJob = Pick<JobRow, 'id' | 'claimedBy'>

/** What a job no server has the code for waits. */
const CODELESS_MS = 24 * 60 * 60_000

const isOf = (here: readonly JobsHere[]) => (eb: ExpressionBuilder<CoreTables, 'job'>) =>
  here.length === 0
    ? eb(eb.val(1), '=', 0)
    : eb.or(
        here.map(({ owner, names, events }) => {
          const which = [
            ...(names?.length ? [eb('name', 'in', [...names])] : []),
            ...(events?.aliases ?? []).map((alias) =>
              eb.and([
                eb('name', '=', events?.name ?? ''),
                eb('payload', 'like', `%"alias":${JSON.stringify(alias)}%`),
              ]),
            ),
          ]
          if (!names) return eb('owner', '=', owner)
          return which.length === 0
            ? eb(eb.val(1), '=', 0)
            : eb.and([eb('owner', '=', owner), eb.or(which)])
        }),
      )

const isHeldBy = (job: HeldJob) => (eb: ExpressionBuilder<CoreTables, 'job'>) =>
  job.claimedBy === null
    ? eb('claimed_by', 'is', null)
    : eb.and([eb('claimed_by', '=', job.claimedBy), eb('state', '=', 'running')])

const LISTED = [
  'id',
  'owner',
  'name',
  'state',
  'attempts',
  'max_attempts',
  'next_attempt_at',
  'claimed_by',
  'claimed_at',
  'progress',
  'last_error',
  'queued_by',
  'created_at',
  'finished_at',
  'preview',
  'workspace',
] as const

export class JobRepository {
  constructor(private readonly db: Db) {}

  /** With `of` naming an entry that has been deleted, it is as if the job had been deleted with it. */
  async enqueue(job: {
    owner: string
    name: string
    payload: string
    maxAttempts: number
    queuedBy: string | null
    runAt?: Date
    /** Story 725: where the post that queued it was made. */
    place?: { preview: boolean; workspace?: string | null }
    of?: JobWork
  }): Promise<string> {
    const id = randomUUID()
    const { of } = job
    if (!of?.entries?.length) await this.#insert(id, job)
    else
      await this.db.transaction(async (tx) => {
        if (await recordEntryWork(tx, of)) await new JobRepository(tx).#insert(id, job)
      })
    return id
  }

  async #insert(id: string, job: Parameters<JobRepository['enqueue']>[0]): Promise<void> {
    const now = DbDate.toDb(new Date())
    await this.db.q
      .insertInto('job')
      .values({
        id,
        owner: job.owner,
        name: job.name,
        payload: job.payload,
        state: 'queued',
        attempts: 0,
        max_attempts: job.maxAttempts,
        next_attempt_at: DbDate.toDb(job.runAt ?? new Date()),
        claimed_by: null,
        claimed_at: null,
        progress: null,
        last_error: null,
        queued_by: job.queuedBy,
        created_at: now,
        finished_at: null,
        ...(job.place?.preview || job.place?.workspace
          ? {
              preview: this.db.dialect.boolValue(job.place.preview),
              workspace: job.place.workspace ?? null,
            }
          : {}),
        ...(job.of ? { work: job.of.work } : {}),
      })
      .execute()
  }

  /** The work a job is of, null for none; undefined once the job is gone. */
  async workOf(id: string): Promise<string | null | undefined> {
    const row = await this.db.q
      .selectFrom('job')
      .select('work')
      .where('id', '=', id)
      .executeTakeFirst()
    return row?.work
  }

  /** Has jobs queued before their work kept an entry be of that work after all. */
  async tie(ids: readonly string[], of: JobWork): Promise<void> {
    await this.db.transaction(async (tx) => {
      const jobs = new JobRepository(tx)
      await recordEntryWork(tx, of)
      for (const some of inChunks(ids)) {
        const done = await tx.q
          .updateTable('job')
          .set({ work: of.work })
          .where('id', 'in', some)
          .where('work', 'is', null)
          .returning(['id', 'state', 'progress'])
          .execute()
        for (const job of done) if (job.state === 'succeeded') await jobs.#forget(job)
      }
    })
  }

  /** A job that is done gives up what it was given, and what it said, which may quote it. */
  async #forget({ id, progress }: { id: string; progress: string | null }): Promise<void> {
    const { note: _, ...counted } = parse<JobProgress>(progress) ?? {}
    await this.db.q
      .updateTable('job')
      .set({
        payload: 'null',
        last_error: null,
        progress: 'done' in counted ? JSON.stringify(counted) : null,
      })
      .where('id', '=', id)
      .execute()
  }

  async get(id: string): Promise<JobRow | undefined> {
    const row = await this.db.q
      .selectFrom('job')
      .selectAll()
      .where('id', '=', id.toLowerCase())
      .executeTakeFirst()
    return row ? rowOf(row) : undefined
  }

  /** An owner's failed jobs of a name among those that carry one of `payloads`, newest first. */
  async failedCarrying(
    owner: string,
    name: string,
    payloads: readonly string[],
  ): Promise<JobRow[]> {
    if (payloads.length === 0) return []
    const rows = await this.db.q
      .selectFrom('job')
      .selectAll()
      .where('owner', '=', owner)
      .where('name', '=', name)
      .where('state', '=', 'failed')
      .where('payload', 'in', [...payloads])
      .orderBy('created_at', 'desc')
      .execute()
    return rows.map(rowOf)
  }

  /** The jobs whose id starts with `prefix`, at most `take` of them, newest first. */
  async byPrefix(prefix: string, take = 10): Promise<JobRow[]> {
    const wanted = prefix.toLowerCase().replace(/[^0-9a-f-]/g, '')
    if (!wanted) return []
    const rows = await this.db.q
      .selectFrom('job')
      .selectAll()
      .where((eb) => eb(eb.cast('id', 'text'), 'like', `${wanted}%`))
      .orderBy('created_at', 'desc')
      .limit(take)
      .execute()
    return rows.map(rowOf)
  }

  /**
   * The newest first, for the administrators' view; `owner` and `state` narrow it. What each
   * carries is left out, as an e-mail's may hold its files (story 746).
   */
  async list(
    options: { owner?: string; state?: JobState; skip?: number; take?: number } = {},
  ): Promise<{ total: number; items: JobRow[] }> {
    let query = this.db.q.selectFrom('job')
    if (options.owner) query = query.where('owner', '=', options.owner)
    if (options.state) query = query.where('state', '=', options.state)
    const counted = await query.select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirst()
    const rows = await query
      .select(LISTED)
      .orderBy('created_at', 'desc')
      .orderBy('id')
      .limit(options.take ?? 50)
      .offset(options.skip ?? 0)
      .execute()
    return { total: Number(counted?.n ?? 0), items: rows.map(rowOf) }
  }

  /**
   * Claims the job due soonest, or none. Two nodes asking at once take
   * different jobs: the claim is an update that only lands while it is queued.
   */
  async claimNext(
    nodeId: string,
    now = new Date(),
    here?: readonly JobsHere[],
    /** Jobs left in the queue for now (story 699). */
    except: readonly { owner: string; name: string }[] = [],
    /** Those by their ids left there too: what met a pause on editing (story 1028). */
    waiting: readonly string[] = [],
  ): Promise<JobRow | undefined> {
    for (let tries = 0; tries < 5; tries++) {
      let candidates = this.db.q.selectFrom('job').select('id').where('state', '=', 'queued')
      if (here) candidates = candidates.where(isOf(here))
      for (const { owner, name } of except)
        candidates = candidates.where((eb) =>
          eb.not(eb.and([eb('owner', '=', owner), eb('name', '=', name)])),
        )
      if (waiting.length > 0) candidates = candidates.where('id', 'not in', [...waiting])
      const due = await candidates
        .where('next_attempt_at', '<=', DbDate.toDb(now))
        .orderBy('next_attempt_at')
        .orderBy('created_at')
        .limit(1)
        .executeTakeFirst()
      if (!due) return undefined
      const claimed = await this.db.q
        .updateTable('job')
        .set((eb) => ({
          state: 'running',
          attempts: eb('attempts', '+', 1),
          claimed_by: `${nodeId.slice(0, 200)}#${randomUUID()}`,
          claimed_at: DbDate.toDb(now),
        }))
        .where('id', '=', due.id)
        .where('state', '=', 'queued')
        .returning('id')
        .execute()
      if (claimed.length === 0) continue
      const job = await this.get(due.id)
      if (job && !(job.work && (await entryWorkGone(this.db, job.work)))) return job
      // Its entry was deleted as it was queued or claimed: it goes too, and the next is looked for.
      if (job) await this.db.q.deleteFrom('job').where('id', '=', job.id).execute()
      tries--
    }
    return undefined
  }

  /**
   * A running job says it is still alive, so it is not taken for one a dead node left; false once
   * another node has it.
   */
  async heartbeat(job: HeldJob, progress?: JobProgress): Promise<boolean> {
    const rows = await this.db.q
      .updateTable('job')
      .set({
        claimed_at: DbDate.toDb(new Date()),
        ...(progress ? { progress: JSON.stringify(progress) } : {}),
      })
      .where('id', '=', job.id)
      .where(isHeldBy(job))
      .returning('id')
      .execute()
    return rows.length > 0
  }

  /**
   * Whether this is the run that finished it: false for one another node has taken since, and for
   * one deleted with its entry. `forget`, or its work, empties what it carried.
   */
  async succeed(job: HeldJob, options: { forget?: boolean } = {}): Promise<boolean> {
    const rows = await this.db.q
      .updateTable('job')
      .set({
        state: 'succeeded',
        claimed_by: null,
        claimed_at: null,
        finished_at: DbDate.toDb(new Date()),
      })
      .where('id', '=', job.id)
      .where(isHeldBy(job))
      .where('state', '<>', 'succeeded')
      .returning(['id', 'work', 'progress'])
      .execute()
    for (const row of rows) if (options.forget || row.work !== null) await this.#forget(row)
    return rows.length > 0
  }

  /** A failed attempt: queued again at `retryAt`, or failed for good without one. */
  async fail(job: HeldJob, error: string, retryAt: Date | undefined): Promise<void> {
    await this.db.q
      .updateTable('job')
      .set({
        state: retryAt ? 'queued' : 'failed',
        last_error: error,
        claimed_by: null,
        claimed_at: null,
        ...(retryAt
          ? { next_attempt_at: DbDate.toDb(retryAt) }
          : { finished_at: DbDate.toDb(new Date()) }),
      })
      .where('id', '=', job.id)
      .where(isHeldBy(job))
      .where('state', '<>', 'succeeded')
      .execute()
  }

  /** Back in the queue without counting the attempt: its node stopped before it could finish. */
  async release(job: HeldJob): Promise<void> {
    await this.db.q
      .updateTable('job')
      .set((eb) => ({
        state: 'queued',
        attempts: eb('attempts', '-', 1),
        claimed_by: null,
        claimed_at: null,
        next_attempt_at: DbDate.toDb(new Date()),
      }))
      .where('id', '=', job.id)
      .where(isHeldBy(job))
      .where('state', '=', 'running')
      .execute()
  }

  /**
   * Jobs whose node stopped answering go back in the queue, returning how many; one on its last
   * try has failed.
   */
  async releaseStale(before: Date): Promise<number> {
    await this.db.q
      .updateTable('job')
      .set({
        state: 'failed',
        last_error: 'The server running this job stopped before it was done.',
        claimed_by: null,
        claimed_at: null,
        finished_at: DbDate.toDb(new Date()),
      })
      .where('state', '=', 'running')
      .where('claimed_at', '<', DbDate.toDb(before))
      .whereRef('attempts', '>=', 'max_attempts')
      .execute()
    const rows = await this.db.q
      .updateTable('job')
      .set({ state: 'queued', claimed_by: null, claimed_at: null })
      .where('state', '=', 'running')
      .where('claimed_at', '<', DbDate.toDb(before))
      .returning('id')
      .execute()
    return rows.length
  }

  /**
   * Fails each due job that no server has had the code for in a day; returns how many. One that
   * waits for its code keeps when that was first seen in `claimed_at`, until a server that has it
   * says so here. `here`: all this server has, whether or not it may run them now.
   */
  async failCodeless(here: readonly JobsHere[], now: Date): Promise<number> {
    const waiting = this.db.q
      .updateTable('job')
      .where('state', '=', 'queued')
      .where('next_attempt_at', '<=', DbDate.toDb(now))
    await waiting
      .set({ claimed_at: null })
      .where('claimed_at', 'is not', null)
      .where(isOf(here))
      .execute()
    const without = waiting.where((eb) => eb.not(isOf(here)(eb)))
    await without
      .set({ claimed_at: DbDate.toDb(now) })
      .where('claimed_at', 'is', null)
      .execute()
    const failed = await without
      .set({
        state: 'failed',
        last_error: 'No server has had the code for this job for a day.',
        claimed_at: null,
        finished_at: DbDate.toDb(now),
      })
      .where('claimed_at', '<', DbDate.toDb(new Date(now.getTime() - CODELESS_MS)))
      .returning('id')
      .execute()
    return failed.length
  }

  /** Takes a job that waits out of the queue; false for one that no longer does. */
  async drop(id: string): Promise<boolean> {
    const rows = await this.db.q
      .deleteFrom('job')
      .where('id', '=', id)
      .where('state', '=', 'queued')
      .returning('id')
      .execute()
    return rows.length > 0
  }

  /** An administrator runs a failed job again, from its first attempt. */
  async retry(id: string): Promise<boolean> {
    const rows = await this.db.q
      .updateTable('job')
      .set({
        state: 'queued',
        attempts: 0,
        last_error: null,
        finished_at: null,
        next_attempt_at: DbDate.toDb(new Date()),
      })
      .where('id', '=', id.toLowerCase())
      .where('state', '=', 'failed')
      .returning('id')
      .execute()
    return rows.length > 0
  }

  /** Drops done jobs older than `before`; one that failed stays until tried again, or `pruneWork`. */
  async pruneSucceeded(before: Date): Promise<void> {
    await this.db.q
      .deleteFrom('job')
      .where('state', '=', 'succeeded')
      .where('finished_at', '<', DbDate.toDb(before))
      .execute()
  }

  /**
   * Story 764: drops the jobs whose entry is gone, however it went; those that failed before
   * `before` and have no entry to go with; and what is recorded of work that has no job left.
   */
  async pruneWork(before: Date): Promise<void> {
    const { q } = this.db
    await q
      .deleteFrom('job')
      .where('work', 'in', (eb) =>
        eb
          .selectFrom('entry_work as w')
          .leftJoin('form_entry as e', 'e.id', 'w.entry_id')
          .select('w.work')
          .where('e.id', 'is', null),
      )
      .execute()
    await q
      .deleteFrom('job')
      .where('state', '=', 'failed')
      .where('finished_at', '<', DbDate.toDb(before))
      .where('work', 'is not', null)
      .where('work', 'not in', (eb) => eb.selectFrom('entry_work').select('work'))
      .execute()
    await q
      .deleteFrom('entry_work')
      .where('work', 'not in', (eb) =>
        eb
          .selectFrom('job')
          .select('work')
          .where('work', 'is not', null)
          .$castTo<{ work: string }>(),
      )
      .execute()
  }

  /** When a schedule last ran, made now when it is new, so a new schedule has nothing to catch up. */
  async scheduleSince(key: string, now: Date): Promise<Date> {
    await this.db.q
      .insertInto('job_schedule')
      .values({ schedule_key: key, last_occurrence: DbDate.toDb(now) })
      .onConflict((oc) => oc.column('schedule_key').doNothing())
      .execute()
    const row = await this.db.q
      .selectFrom('job_schedule')
      .select('last_occurrence')
      .where('schedule_key', '=', key)
      .executeTakeFirst()
    return date(row?.last_occurrence) ?? now
  }

  /**
   * Moves a schedule on from `from` to `to`, only if it is still at `from`: of
   * the nodes that saw the same occurrence due, exactly one gets true.
   */
  async advanceSchedule(key: string, from: Date, to: Date): Promise<boolean> {
    const rows = await this.db.q
      .updateTable('job_schedule')
      .set({ last_occurrence: DbDate.toDb(to) })
      .where('schedule_key', '=', key)
      .where('last_occurrence', '=', DbDate.toDb(from))
      .returning('schedule_key')
      .execute()
    return rows.length > 0
  }
}
