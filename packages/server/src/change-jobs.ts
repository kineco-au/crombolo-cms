/**
 * Making, publishing and undoing a change, waited for as jobs (story 1257). A request that asks
 * for it with `Prefer: respond-async` is answered with a job once all that can be refused at once
 * has been, and the job ends with what the request would have been answered.
 * docs/remote-protocol.md, "Jobs for changes".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import type { Principal } from '@crombolo/api-management/domain'
import {
  asChangeWork,
  besideLook,
  type ChangeJob,
  type ChangeJobKind,
  ChangeJobRepository,
  type ChangeJobState,
  ChangeRepository,
  type Db,
  type JobAnswer,
  lookNow,
  onlyLooking,
  UnfinishedWorkRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import {
  BEAT_SECONDS,
  changeJobKind,
  endsAs,
  jobStands,
  silentSince,
  wantsJob,
} from './job-decisions.ts'
import { logger } from './logging.ts'
import { MAIN_FILES } from './main-files.ts'

const log = logger('jobs')

/** The client's own name for a job, so that a request sent again starts nothing. */
export const JOB_KEY_HEADER = 'crombolo-job'
const KEY = /^[A-Za-z0-9_-]{8,64}$/
export const CHANGE_JOBS = 'change-jobs'
const POLL_SECONDS = 2
/** How long a look waits for a job whose server stopped to be ended. */
const LOOK_WAITS_MS = 1000

const STAGES: Record<ChangeJobKind, NonNullable<ChangeJobShown['stage']>> = {
  stage: 'staging',
  publish: 'publishing',
  undo: 'undoing',
}

/** Shown by the back office and the command as it is. */
const STOPPED = {
  code: 'interrupted',
  title: 'The server stopped before this finished. Nothing was changed. Try again.',
}

/** Its job was called failed while its server was only slow, so its work is rolled back. */
class JobGivenUp extends Error {
  constructor() {
    super('Another server took this one to have stopped, so nothing was changed. Try again.')
  }
}
/** The same request has a job already. */
class JobThere extends Error {}

/** A job as it is shown to whoever started it. */
export interface ChangeJobShown {
  id: string
  kind: ChangeJobKind
  state: ChangeJobState
  /** What it does now; `finishing` where its change is in Main and what follows isn't done. */
  stage: 'staging' | 'publishing' | 'undoing' | 'finishing' | null
  progress: null
  requestedBy: string
  createdAt: string
  /** The name its client gave it. */
  key?: string
  change?: string
  workspace?: string
  answer?: JobAnswer
  problem?: { code: string; title: string }
  /** Seconds until it is worth asking again. */
  pollAfter?: number
}

export interface ChangeJobs {
  /**
   * Answers a request, as a job where it asks for one: `path` is what it asks under the
   * environment or the API, and `base` that place's own address.
   */
  asked(
    request: Request,
    at: { path: string; base: string; person(): Promise<Principal | undefined> },
    answer: (request: Request) => Promise<Response>,
  ): Promise<Response>
  /** `changes/jobs` and `changes/jobs/{id}`: only what this person started. */
  list(principal: Principal): Promise<Response>
  show(principal: Principal, id: string): Promise<Response>
  /** How many run in this process. */
  running(): number
  stop(): void
}

export function createChangeJobs(options: {
  db: Db
  environment: string
  beatSeconds?: number
  /** Told of the copy of a request that is answered in its place. */
  onRewritten?(from: Request, to: Request): void
}): ChangeJobs {
  const { db, beatSeconds = BEAT_SECONDS } = options
  const jobs = new ChangeJobRepository(db)
  const here = new Map<string, Timer>()
  // Not of the request that begins one, whose transactions and locks a beat has no part in.
  const outside = AsyncLocalStorage.snapshot()

  const looking = <T>(look: () => Promise<T>): Promise<T> =>
    onlyLooking(db, look, (error) =>
      log.error('What a look at a job leaves was not written: {error}', { error }),
    )

  const problem = (status: number, code: string, title: string) =>
    Response.json(
      { status, code, title, message: title },
      { status, headers: { 'cache-control': 'no-store' } },
    )

  /** The job as it stands now: one whose server has stopped is ended first. */
  const current = async (job: ChangeJob): Promise<ChangeJob> => {
    const stands = jobStands(job, { runsHere: here.has(job.id) })
    if (stands !== 'happened' && stands !== 'stopped') return job
    // Called failed only once that is written, as its server may only be slow. A look can't write
    // it, and asks again later where it has to wait.
    const written = besideLook(
      `change-job:${job.id}`,
      () => jobs.stopped(job.id, silentSince(job.beatSeconds)),
      { now: true },
    )
    await (lookNow() ? Promise.race([written, Bun.sleep(LOOK_WAITS_MS)]) : written)
    return (await jobs.byId(job.id)) ?? job
  }

  /** Whether something noted by the time this one was committed is still to be done. */
  const finishing = async ({ markedAt }: ChangeJob) =>
    markedAt !== undefined &&
    (await new UnfinishedWorkRepository(db).all([MAIN_FILES.kind])).some(
      ({ notedAt }) => notedAt <= markedAt,
    )

  /** What an approval left whose server stopped before its publish: that is the next one's. */
  const approved = async (request: number): Promise<{ finishing: boolean; change?: string }> => {
    const found = await new WorkspaceRequestRepository(db).byId(request)
    const change = found?.changeKey && (await new ChangeRepository(db).idOf(found.changeKey))
    return { finishing: found?.state === 'waiting', ...(change ? { change } : {}) }
  }

  const view = async (job: ChangeJob, withAnswer: boolean): Promise<ChangeJobShown> => {
    const running = job.state === 'running'
    // What follows its commit is another server's to finish.
    const unanswered = job.state === 'done' && !job.answer
    const { request, ...made } = job.made ?? {}
    const publish = unanswered && request !== undefined ? await approved(request) : undefined
    const left = unanswered && (publish?.finishing || (await finishing(job)))
    const failed = job.state === 'failed' ? (job.answer ? FAILED : STOPPED) : undefined
    return {
      id: job.id,
      kind: job.kind,
      state: job.state,
      stage: running ? STAGES[job.kind] : left ? 'finishing' : null,
      progress: null,
      requestedBy: job.requestedByName,
      createdAt: job.createdAt.toISOString(),
      ...(job.key ? { key: job.key } : {}),
      ...(running ? {} : made),
      ...(publish?.change ? { change: publish.change } : {}),
      ...(withAnswer && job.answer ? { answer: job.answer } : {}),
      ...(failed ? { problem: failed } : {}),
      ...(running ? { pollAfter: POLL_SECONDS } : {}),
    }
  }

  const accepted = async (job: ChangeJob, base: string) =>
    Response.json(await view(job, true), {
      status: 202,
      headers: {
        location: `${base}/changes/jobs/${job.id}`,
        'preference-applied': 'respond-async',
        'cache-control': 'no-store',
      },
    })

  const beats = (id: string) =>
    outside(() => {
      let said = true
      const beat = async () => {
        if (!said) return
        said = false
        await jobs.beat(id).catch(() => {})
        said = true
      }
      const timer = setInterval(() => void beat(), Math.max(1, beatSeconds * 1000))
      here.set(id, timer)
    })

  const over = (id: string) => {
    clearInterval(here.get(id))
    here.delete(id)
  }

  /** Writes how one ended. Until that is there it still runs here, so nobody calls it failed. */
  const ended = async (id: string, status: number, body: unknown) => {
    try {
      const { state, answered } = endsAs(status, (await jobs.byId(id))?.markedAt !== undefined)
      const answer: JobAnswer | null = answered ? { status, body } : null
      await jobs.end(id, state, answer)
    } catch (error) {
      log.error('How the job {id} ended could not be noted: {error}', { id, error: String(error) })
    } finally {
      over(id)
    }
  }

  return {
    async asked(request, { path, base, person }, answer) {
      const url = new URL(request.url)
      const kind = wantsJob(request) && changeJobKind(request.method, path, url.searchParams)
      // Sent again, it may be its own job's work that holds the database.
      const principal = kind ? await looking(person) : undefined
      if (!kind || !principal) return answer(request)
      const key = request.headers.get(JOB_KEY_HEADER)
      if (key !== null && !KEY.test(key))
        return problem(400, 'bad-job-key', 'Crombolo-Job is 8 to 64 letters, digits, - or _')
      // A file is known by the hash it is sent with, and any other body is short.
      const said = request.method === 'PUT' ? undefined : await request.text()
      url.searchParams.sort()
      const asks = new Bun.CryptoHasher('sha256')
        .update(
          [request.method, url.pathname, url.search, said ?? request.headers.get('crombolo-sha256')]
            .map(String)
            .join('\n'),
        )
        .digest('hex')
      const there = async () => {
        const found = key === null ? undefined : await jobs.byKey(principal.id, key)
        if (!found) return undefined
        return found.request === asks
          ? accepted(await current(found), base)
          : problem(409, 'job-key-used', 'Crombolo-Job names a job for another request')
      }
      const already = await looking(there)
      if (already) return already
      await jobs.sweep()

      let id: string | undefined
      let isOver = false
      const { promise: begun, resolve: begin } = Promise.withResolvers<Response>()
      // The server's own request is let go of once it is answered, which the work outlives.
      const copy = new Request(request.url, {
        method: request.method,
        headers: new Headers(request.headers),
        body: said ?? request.body,
      })
      options.onRewritten?.(request, copy)
      const work = asChangeWork(
        {
          async begins() {
            if (id || isOver) return
            const job = {
              id: crypto.randomUUID(),
              kind,
              requestedBy: principal.id,
              requestedByName: principal.name,
              key,
              request: asks,
              beatSeconds,
            }
            if (!(await jobs.create({ ...job, environment: options.environment }))) {
              begin((await there()) ?? problem(409, 'conflict', 'Ask for it again'))
              throw new JobThere()
            }
            id = job.id
            beats(job.id)
            begin(await accepted((await jobs.byId(job.id)) as ChangeJob, base))
          },
          async happened(tx, made) {
            if (!id || isOver) return
            if (!(await new ChangeJobRepository(tx).mark(id, made))) throw new JobGivenUp()
          },
        },
        () => answer(copy),
      )
      const answered = work.then(
        async (response) => {
          isOver = true
          // Sent twice, this one may be refused for what the other's job did meanwhile.
          if (!id) return (await there()) ?? response
          const text = await response.text()
          let body: unknown = text === '' ? null : text
          try {
            body = JSON.parse(text)
          } catch {}
          await ended(id, response.status, body)
          return response
        },
        async (error: unknown) => {
          isOver = true
          if (!id) throw error
          log.error('A job failed: {error}', { id, kind, error })
          await ended(id, 500, null)
          return problem(500, 'failed', 'The job failed')
        },
      )
      return Promise.race([begun, answered])
    },

    async list(principal) {
      const items = []
      for (const job of await jobs.of(principal.id))
        items.push(await view(await current(job), false))
      return Response.json({ items }, { headers: { 'cache-control': 'no-store' } })
    },

    async show(principal, id) {
      const found = await jobs.byId(id)
      if (found?.requestedBy !== principal.id)
        return problem(404, 'not-found', 'There is no such job')
      return Response.json(await view(await current(found), true), {
        headers: { 'cache-control': 'no-store' },
      })
    },

    running: () => here.size,
    stop() {
      for (const id of [...here.keys()]) over(id)
    },
  }
}

const FAILED = { code: 'failed', title: 'The job failed' }
