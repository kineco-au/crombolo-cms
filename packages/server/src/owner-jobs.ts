/**
 * Background and scheduled work for the site and its bundles (story 187): one
 * queue in crombolo's own tables, one runner on every node that owns writes,
 * and schedules each occurrence of which exactly one node runs. A job sees what
 * its owner's public route sees, and nothing acts as the site.
 * docs/rendering.md, "Background jobs"; docs/bundles.md, "Jobs".
 */

import { type InterceptPlace, LIVE_PLACE } from '@crombolo/common'
import { reached } from '@crombolo/core'
import {
  type Db,
  type JobProgress,
  JobRepository,
  type JobRow,
  type JobState,
  type JobsHere,
  notingRefusedWrites,
  readWritesPaused,
} from '@crombolo/data'
import { currentInterceptPlace, outsideAfter, outsideLines } from '@crombolo/render'
import { type Cron, isTimezone, nextOccurrence, parseCron } from './cron.ts'
import { type EntryWork, keysIn } from './entry-work.ts'
import { HeldSends, queueSends, type SendToQueue } from './held-sends.ts'
import { interceptIn, intercepts, type SiteInterception } from './intercepted.ts'
import { logger } from './logging.ts'
import { outsideVisit } from './scratch.ts'
import { withSiteWrites } from './site-content.ts'
import { SITE_EVENT_JOB } from './site-events.ts'
import { inSpan, recordJob } from './telemetry.ts'

/**
 * Core's own queued work (story 246). A bundle's id is letters, digits and
 * hyphens, so this can never be one.
 */
export const CORE_JOB_OWNER = 'crombolo:core'

/** The largest payload a job may carry, as JSON. */
export const MAX_PAYLOAD_BYTES = 64 * 1024
/** How many times a job runs before it is failed for good, unless it says otherwise. */
export const DEFAULT_ATTEMPTS = 5
const MAX_NOTE = 1024
const MAX_ERROR = 4096

/** What a schedule says: run this job on this timetable. */
export interface JobSchedule {
  /** The job: `module.export` for the site, the job's name for a bundle. */
  job: string
  /** Five fields: minute, hour, day, month, weekday. */
  cron: string
  /** An IANA zone, such as `Europe/London`; UTC when not given. */
  timezone?: string
  /** After downtime, `run` (the default) runs a missed occurrence once; `skip` drops it. */
  missed?: 'run' | 'skip'
  /** The payload each occurrence carries. */
  payload?: unknown
}

/** What every job is given, whoever owns it. */
export interface JobInfo {
  readonly id: string
  /** From 1. */
  readonly attempt: number
  /** Who queued it, shown to administrators; it grants nothing. */
  readonly queuedBy: string | null
  /** Aborts when the node is stopping: finish soon, or throw and be run again. */
  readonly signal: AbortSignal
  /** Saves how far it has got, for its owner's routes to show. */
  progress(done: number, total?: number, note?: string): Promise<void>
  /** Queues another of its owner's jobs. */
  enqueue(name: string, payload?: unknown): Promise<string>
}

/** A job as its owner's routes read it. */
export interface JobStatus {
  id: string
  name: string
  state: JobState
  attempts: number
  progress: JobProgress | null
  error: string | null
  queuedBy: string | null
  createdAt: string
  finishedAt: string | null
}

/** An owner's jobs: queue one, and read how one is going. */
export interface OwnerJobs {
  enqueue(name: string, payload?: unknown): Promise<string>
  /** One of this owner's jobs; another owner's is not found. */
  status(id: string): Promise<JobStatus | undefined>
}

/** A payload too big to queue: nothing was queued. */
export class JobPayloadTooLargeError extends Error {
  constructor(
    readonly job: string,
    readonly bytes: number,
  ) {
    super(
      `The job ${job}'s payload is ${bytes} bytes of JSON, past the ${MAX_PAYLOAD_BYTES} a job may carry: keep the data in your own tables and pass its key.`,
    )
  }
}

export class UnknownJobError extends Error {
  constructor(owner: string, name: string) {
    super(
      `${owner === 'site' ? 'The site' : `The bundle "${owner}"`} has no job "${name}" to queue.`,
    )
  }
}

// biome-ignore lint/suspicious/noExplicitAny: a job's payload and context are its owner's to type
export type JobHandler = (payload: any, context: any) => unknown

/** One owner's jobs as the runner holds them. */
export interface JobOwner {
  /** `site`, or the bundle's id. */
  id: string
  handlers: ReadonlyMap<string, JobHandler>
  /** The events `SITE_EVENT_JOB` has a handler for; it runs for no other. */
  events?: readonly string[]
  schedules: readonly JobSchedule[]
  /** What a handler is given besides `job`: the owner's handles, with no caller. */
  context(): Record<string, unknown>
  /** Whether it may run now: a bundle that is off waits (story 222). */
  on(): boolean
  /** How long after a failed attempt to try again, in place of `retryDelayMs`. */
  retryMs?(attempts: number): number
  /** Empties what a job carried once it has succeeded. */
  forgets?: true
}

/** Thrown by a job that failing again cannot help: it is failed for good, and may be run again by hand. */
export class JobGivenUpError extends Error {}

/** Every reason a set of handlers and schedules cannot be used. */
export function jobProblems(
  label: string,
  handlers: Record<string, unknown> | undefined,
  schedules: readonly JobSchedule[] | undefined,
): string[] {
  const problems: string[] = []
  const names = new Set<string>()
  const seen = new Map<unknown, string>()
  for (const [name, handler] of Object.entries(handlers ?? {})) {
    if (typeof handler !== 'function')
      problems.push(`${label}: the job "${name}" is not a function`)
    else if (seen.has(handler))
      problems.push(`${label}: the job "${name}" is the same function as "${seen.get(handler)}"`)
    else seen.set(handler, name)
    names.add(name)
  }
  for (const [index, schedule] of (schedules ?? []).entries()) {
    const which = `${label}: schedule ${index + 1} (${schedule?.job ?? 'no job'})`
    if (!schedule || typeof schedule.job !== 'string' || !names.has(schedule.job)) {
      problems.push(`${which} names no job of its own`)
      continue
    }
    try {
      const cron = parseCron(String(schedule.cron))
      const zone = schedule.timezone ?? 'UTC'
      if (!isTimezone(zone)) problems.push(`${which}: "${zone}" is not a timezone`)
      else nextOccurrence(cron, zone, new Date())
    } catch (error) {
      problems.push(`${which}: ${error instanceof Error ? error.message : String(error)}`)
    }
    if (schedule.missed !== undefined && schedule.missed !== 'run' && schedule.missed !== 'skip')
      problems.push(`${which}: "missed" is "run" or "skip"`)
    if (schedule.payload !== undefined) {
      const size = payloadSize(schedule.payload)
      if (size > MAX_PAYLOAD_BYTES)
        problems.push(`${which}: its payload is ${size} bytes, past ${MAX_PAYLOAD_BYTES}`)
    }
  }
  return problems.map((problem) => `${problem}.`)
}

const payloadSize = (payload: unknown): number =>
  Buffer.byteLength(JSON.stringify(payload ?? null) ?? 'null')

/** When to try again after this many attempts: 30 s, doubling, at most an hour. */
export function retryDelayMs(attempts: number): number {
  return Math.min(30_000 * 2 ** Math.max(0, attempts - 1), 60 * 60_000)
}

/** The jobs of an owner this server has the code for. Pure. */
const jobsOf = ({ id, handlers, events }: JobOwner): JobsHere =>
  events
    ? {
        owner: id,
        names: [...handlers.keys()].filter((name) => name !== SITE_EVENT_JOB),
        events: { name: SITE_EVENT_JOB, aliases: events },
      }
    : { owner: id, names: [...handlers.keys()] }

const statusOf = (job: JobRow): JobStatus => ({
  id: job.id,
  name: job.name,
  state: job.state,
  attempts: job.attempts,
  progress: job.progress,
  error: job.lastError,
  queuedBy: job.queuedBy,
  createdAt: job.createdAt.toISOString(),
  finishedAt: job.finishedAt?.toISOString() ?? null,
})

/** Where a job was queued from (story 725). Pure. */
export const placeOfJob = (job: Pick<JobRow, 'preview' | 'workspace'>): InterceptPlace => ({
  preview: job.preview,
  workspace: job.workspace ?? undefined,
})

/** A job as the log names it: an event's handler by its event. Pure. */
const jobWords = (job: Pick<JobRow, 'name' | 'payload'>): string =>
  job.name === SITE_EVENT_JOB
    ? `the handler for ${(job.payload as { alias?: string } | null)?.alias ?? 'an event'}`
    : `the job ${job.name}`

/** A schedule's key in `job_schedule`: its owner, its job and its timetable. */
const scheduleKey = (owner: string, schedule: JobSchedule) =>
  `${owner}:${schedule.job}:${schedule.cron}:${schedule.timezone ?? 'UTC'}`.slice(0, 200)

export interface JobRunner {
  /**
   * An owner's queue, recording `queuedBy` on what it queues, and where it is queued from
   * (story 725): `place`, else the request or job queuing it. `work` is the piece of work that
   * queues it, whose entries it goes with (story 764).
   */
  jobsFor(
    owner: string,
    queuedBy: string | null,
    place?: InterceptPlace,
    work?: EntryWork,
  ): OwnerJobs
  /** Queues each occurrence that has fallen due, on this node only if it wins the claim. */
  runSchedules(now?: Date): Promise<number>
  /** Claims and runs due jobs until none is left or `limit` have run; what tests drive. */
  runDue(limit?: number): Promise<number>
  /** Starts the timer: schedules, then due jobs, every `intervalMs`. */
  start(): void
  /** Runs a tick now rather than at the next, on a started runner: something was queued. */
  wake(): void
  /** The job this node is running, and when it last claimed one; what a worker's `/health` says. */
  state(): { running: string | null; lastClaimAt: string | null }
  /** Aborts the running job's signal, waits for it a while, and releases it if it has not finished. */
  stop(): Promise<void>
}

export function createJobRunner(options: {
  db: Db
  nodeId: string
  owners: () => readonly JobOwner[]
  /** What else this server has the code for: what another of its runners runs, or is turned off. */
  others?: () => readonly JobsHere[]
  /** Whether it fails the jobs no server has the code for; one of a server's runners is enough. */
  failsCodeless?: false
  intervalMs?: number
  /** How long a stopping node waits for its running job before releasing it. */
  graceMs?: number
  now?: () => Date
  /** Told after each job is queued, so whoever runs them can start on it. */
  onEnqueued?: () => void
  /** Told once a site job that finished has let go what it asked to send (story 746). */
  onSends?: () => void
  /** Jobs left in the queue for now, as the site is short of memory (story 699). */
  waiting?: () => readonly { owner: string; name: string }[]
  /** Whether the database has moved on past this server: its jobs are left to one that is current. */
  behind?: () => Promise<boolean>
  /** Story 727: the site's rule for where to intercept, and its workspaces' facts. */
  interception?: SiteInterception
}): JobRunner {
  const jobs = new JobRepository(options.db)
  const log = logger('jobs')
  const now = options.now ?? (() => new Date())
  const crons = new Map<string, Cron>()
  let timer: ReturnType<typeof setInterval> | undefined
  let stopping = new AbortController()
  let running: { job: JobRow; done: Promise<void> } | undefined
  let staleAt = 0
  /** The jobs that met a pause on editing here, left until it is over (story 1028). */
  const paused = new Set<string>()
  let lastClaimAt: Date | null = null

  const ownerOf = (id: string) => options.owners().find((owner) => owner.id === id)

  const enqueue = async (
    owner: string,
    name: string,
    payload: unknown,
    queuedBy: string | null,
    place: InterceptPlace | undefined = currentInterceptPlace(),
    work?: EntryWork,
    queue = jobs,
  ) => {
    if (!ownerOf(owner)?.handlers.has(name)) throw new UnknownJobError(owner, name)
    const json = JSON.stringify(payload ?? null) ?? 'null'
    const bytes = Buffer.byteLength(json)
    if (bytes > MAX_PAYLOAD_BYTES)
      throw new JobPayloadTooLargeError(owner === 'site' ? name : `${owner}/${name}`, bytes)
    const of = await work?.of(options.db, keysIn(json))
    // As if it had been queued, and deleted with its entry.
    if (of === 'gone') return crypto.randomUUID()
    const id = await queue.enqueue({
      owner,
      name,
      payload: json,
      maxAttempts: DEFAULT_ATTEMPTS,
      queuedBy,
      ...(intercepts(place) ? { place } : {}),
      ...(of ? { of } : {}),
    })
    if (!of) work?.queuedEarly(id)
    if (queue === jobs) options.onEnqueued?.()
    return id
  }

  const jobsFor = (
    owner: string,
    queuedBy: string | null,
    place?: InterceptPlace,
    work?: EntryWork,
  ): OwnerJobs =>
    Object.freeze({
      enqueue: (name: string, payload?: unknown) =>
        enqueue(owner, name, payload, queuedBy, place ?? currentInterceptPlace(), work),
      async status(id: string) {
        const job = await jobs.get(id).catch(() => undefined)
        return job && job.owner === owner ? statusOf(job) : undefined
      },
    })

  const run = async (job: JobRow): Promise<void> => {
    const owner = ownerOf(job.owner)
    const handler = owner?.handlers.get(job.name)
    if (!owner || !handler) {
      // Its owner went as it was claimed: it waits for a server that has it.
      await jobs.release(job)
      return
    }
    const taken = new AbortController()
    const signal = AbortSignal.any([stopping.signal, taken.signal])
    // Story 746: what the job asks to send leaves only as it succeeds.
    const held = new HeldSends({ job: job.id })
    const beat = async (progress?: JobProgress) => {
      if (!(await jobs.heartbeat(job, progress))) taken.abort()
    }
    const heartbeat = setInterval(() => void beat().catch(() => {}), 30_000)
    const info: JobInfo = Object.freeze({
      id: job.id,
      attempt: job.attempts,
      queuedBy: job.queuedBy,
      signal,
      progress: (done: number, total?: number, note?: string) =>
        beat({
          done,
          ...(total !== undefined ? { total } : {}),
          ...(note ? { note: String(note).slice(0, MAX_NOTE) } : {}),
        }),
      enqueue: (name: string, payload?: unknown) =>
        enqueue(owner.id, name, payload, `job ${job.id}`, undefined, held.work),
    })
    // Story 262: each run a span, on the role that ran it, and counted by outcome.
    const started = performance.now()
    const attributes = { 'crombolo.job.name': `${job.owner}/${job.name}` }
    let outcome = 'succeeded'
    let sends: SendToQueue[] = []
    let mayNotWrite = false
    try {
      await inSpan(
        `job ${job.owner}/${job.name}`,
        { ...attributes, 'crombolo.job.attempt': job.attempts },
        async () => {
          const call = () =>
            notingRefusedWrites(async (noted) => {
              try {
                return await handler(job.payload, { ...owner.context(), job: info })
              } finally {
                mayNotWrite = noted.met
              }
            })
          // The site's jobs may change content (story 298), named for the audit.
          const run = async () => {
            await reached('job:taken')
            if (owner.id !== 'site') return void (await call())
            await held.within(() =>
              withSiteWrites({ via: `job ${job.name}`, source: 'job' }, async () => call()),
            )
            sends = await held.end(true)
          }
          // Story 725: where the post that queued it was made; the live site for any other.
          // Story 733: never the visit of a request that woke it.
          await outsideAfter(() =>
            outsideVisit(() =>
              interceptIn(placeOfJob(job), jobWords(job), run, [], options.interception),
            ),
          )
        },
      )
      await reached('job:done')
      const last = await options.db.transaction(async (tx) => {
        const finished = await new JobRepository(tx).succeed(job, {
          forget: owner.forgets || held.work.keeps,
        })
        if (finished) await queueSends(tx, sends, held.work)
        return finished
      })
      if (last && sends.length > 0) options.onSends?.()
    } catch (error) {
      await held.end(false)
      if (signal.aborted || mayNotWrite) {
        outcome = 'released'
        if (mayNotWrite) paused.add(job.id)
        await jobs.release(job)
        return
      }
      outcome = 'failed'
      const message = (error instanceof Error ? error.message : String(error)).slice(0, MAX_ERROR)
      const retryAt =
        job.attempts < job.maxAttempts && !(error instanceof JobGivenUpError)
          ? new Date(now().getTime() + (owner.retryMs ?? retryDelayMs)(job.attempts))
          : undefined
      await jobs.fail(job, message, retryAt)
      log.warning('The job {job} failed on attempt {attempt}{retry}: {error}', {
        job: `${job.owner}/${job.name}`,
        attempt: job.attempts,
        retry: retryAt ? '' : ', for the last time',
        error: message,
      })
    } finally {
      clearInterval(heartbeat)
      recordJob((performance.now() - started) / 1000, {
        ...attributes,
        'crombolo.job.outcome': outcome,
      })
    }
  }

  let busy = false
  /** Schedules, then due jobs; a tick while one runs is dropped, as the next catches up. */
  const tick = async () => {
    if (busy) return
    busy = true
    try {
      await runner.runSchedules()
      await runner.runDue()
    } catch (error) {
      log.error('Background jobs could not run: {error}', {
        error: error instanceof Error ? error.message : String(error),
      })
    } finally {
      busy = false
    }
  }

  const runner: JobRunner = {
    jobsFor,

    async runSchedules(at = now()) {
      let queued = 0
      if (await options.behind?.()) return queued
      for (const owner of options.owners()) {
        if (!owner.on()) continue
        for (const schedule of owner.schedules) {
          const key = scheduleKey(owner.id, schedule)
          let cron = crons.get(key)
          if (!cron) {
            cron = parseCron(schedule.cron)
            crons.set(key, cron)
          }
          const since = await jobs.scheduleSince(key, at)
          const due = nextOccurrence(cron, schedule.timezone ?? 'UTC', since)
          if (due > at) continue
          const late = at.getTime() - due.getTime() > 90_000
          // Of the nodes that saw it due, the one whose claim lands queues it, in one transaction.
          const taken = await options.db.transaction(async (tx) => {
            const queue = new JobRepository(tx)
            if (!(await queue.advanceSchedule(key, since, at))) return false
            if (late && schedule.missed === 'skip') return false
            await enqueue(
              owner.id,
              schedule.job,
              schedule.payload,
              `schedule ${schedule.cron}`,
              LIVE_PLACE,
              undefined,
              queue,
            )
            return true
          })
          if (!taken) continue
          options.onEnqueued?.()
          queued++
        }
      }
      return queued
    },

    async runDue(limit = 25) {
      const behind = await options.behind?.()
      if (Date.now() - staleAt > 60_000) {
        staleAt = Date.now()
        // A running job beats every 30 s; two minutes of silence is a node that died.
        const released = await jobs.releaseStale(new Date(now().getTime() - 120_000))
        if (released > 0)
          log.info('{count} job(s) whose node stopped were queued again', { count: released })
        const weekAgo = new Date(now().getTime() - 7 * 24 * 60 * 60_000)
        await jobs.pruneSucceeded(weekAgo)
        await jobs.pruneWork(weekAgo)
        if (!behind && options.failsCodeless !== false) {
          const here = [...options.owners().map(jobsOf), ...(options.others?.() ?? [])]
          const failed = await jobs.failCodeless(here, now())
          if (failed > 0)
            log.warning('{count} job(s) failed: no server has had their code for a day', {
              count: failed,
            })
        }
      }
      let ran = 0
      if (behind) return ran
      if (paused.size > 0 && !(await readWritesPaused(options.db))) paused.clear()
      while (ran < limit && !stopping.signal.aborted) {
        const here = options
          .owners()
          .filter((owner) => owner.on())
          .map(jobsOf)
        if (here.length === 0) break
        const job = await jobs.claimNext(options.nodeId, now(), here, options.waiting?.(), [
          ...paused,
        ])
        if (!job) break
        const done = run(job)
        lastClaimAt = now()
        running = { job, done }
        await done
        running = undefined
        ran++
      }
      return ran
    },

    start() {
      if (timer) return
      stopping = new AbortController()
      timer = setInterval(tick, options.intervalMs ?? 5_000)
    },

    wake() {
      // Never the lines of the request that woke it.
      if (timer) outsideLines(() => void tick())
    },

    state() {
      return { running: running?.job.id ?? null, lastClaimAt: lastClaimAt?.toISOString() ?? null }
    },

    async stop() {
      if (timer) clearInterval(timer)
      timer = undefined
      stopping.abort()
      const current = running
      if (!current) return
      const grace = new Promise<'late'>((resolve) =>
        setTimeout(() => resolve('late'), options.graceMs ?? 10_000),
      )
      if ((await Promise.race([current.done.then(() => 'done' as const), grace])) === 'late')
        await jobs.release(current.job)
    },
  }
  return runner
}

/** The site's jobs by `module.export`, from the modules its config lists. */
export function siteJobHandlers(
  modules: Readonly<Record<string, Readonly<Record<string, unknown>>>> | undefined,
): Map<string, JobHandler> {
  const out = new Map<string, JobHandler>()
  for (const [module, exports] of Object.entries(modules ?? {}))
    for (const [name, handler] of Object.entries(exports ?? {}))
      if (typeof handler === 'function') out.set(`${module}.${name}`, handler as JobHandler)
  return out
}

/** Every reason the site's jobs and schedules cannot be used. */
export function siteJobProblems(config: {
  jobs?: Readonly<Record<string, Readonly<Record<string, unknown>>>>
  schedules?: readonly JobSchedule[]
}): string[] {
  const problems: string[] = []
  const handlers: Record<string, unknown> = {}
  for (const [module, exports] of Object.entries(config.jobs ?? {})) {
    if (!/^[A-Za-z_$][\w$]*$/.test(module))
      problems.push(`The site: the job module "${module}" is not a name: letters, digits, _ and $.`)
    if (!exports || typeof exports !== 'object') {
      problems.push(
        `The site: jobs.${module} is not a module: list it as \`import * as ${module} from …\`.`,
      )
      continue
    }
    for (const [name, handler] of Object.entries(exports)) handlers[`${module}.${name}`] = handler
  }
  return [...problems, ...jobProblems('The site', handlers, config.schedules)]
}
