/**
 * The jobs a site's host carries out for the Marketplace (story 824): asking the host, one
 * server at a time, and taking each job from asked to ended. What Crombolo does around the
 * files is `host-installs.ts`. docs/bundles.md, "The Marketplace through the host".
 */
import {
  type Db,
  type ExtensionJobChange,
  type ExtensionJobKind,
  ExtensionJobRepository,
  type ExtensionJobRow,
  type ExtensionJobStart,
  type ExtensionJobState,
  insideTransaction,
} from '@crombolo/data'
import {
  type ExtensionHost,
  type HostAnswer,
  type HostStatus,
  NO_ANSWER_MINUTES,
} from './extension-handler.ts'
import { logger } from './logging.ts'

const log = logger('extension-jobs')

/** The remote's capability: it lists the jobs a host carries out, and gives up on one. */
export const EXTENSION_JOBS = 'extension-jobs'

/** The remote's capability: it says which version of an extension it would install (story 871). */
export const EXTENSION_OFFER = 'extension-offer'

/** The event a signed-in back office hears when a job moves. */
export const EXTENSION_JOBS_EVENT = {
  eventSource: 'Crombolo:ExtensionJobs',
  eventType: 'Changed',
  key: '00000000-0000-0000-0000-000000000000',
} as const

/** How long after its last answer a host counts as silent, and its job can be given up on. */
export const SILENT_MS = 60_000

const MESSAGE_LENGTH = 200
const REASON_LENGTH = 300
const REASONS = 5

/** The states a person may end a job in: before the grant, and while a restart is waited for. */
const MAY_GIVE_UP: readonly ExtensionJobState[] = ['asking', 'working', 'ready', 'restarting']

/** A job as the screens, the remote protocol and the command line show it. */
export interface ExtensionJobView {
  job: string
  kind: ExtensionJobKind
  /** The extension's id, `shop`. */
  id: string
  packageName: string
  name: string
  version: string
  /** With an upgrade, the version it takes the place of. */
  from: string | null
  state: 'working' | 'done' | 'refused' | 'failed' | 'not-started' | 'given-up'
  /** It is granted, and the site restarts, or was to, to run it. */
  restarting: boolean
  /** The host's last line while under way; what is worth saying once done. */
  message: string | null
  reasons: string[]
  askedBy: string
  askedAt: string
  /** While under way: since when the host has not answered; null while it does. */
  silentSince: string | null
  endedAt: string | null
  endedBy: string | null
}

const UNDER_WAY: readonly ExtensionJobState[] = [
  'asking',
  'working',
  'ready',
  'finishing',
  'restarting',
]

/** What of its own part Crombolo has behind it, kept with the job so that any server goes on from there. */
export interface Carried {
  off?: boolean
  wasOn?: boolean
  granted?: boolean
  content?: boolean
  root?: string
  /** A restart is owed for it, or the host was asked for one. */
  restart?: 'due' | 'asked'
  audited?: boolean
  notes?: string[]
}

export const carriedOf = (job: Pick<ExtensionJobRow, 'carried'>): Carried =>
  (job.carried ?? {}) as Carried

/** Pure. */
export function jobView(
  row: ExtensionJobRow,
  now = Date.now(),
  silentMs = SILENT_MS,
): ExtensionJobView {
  const underWay = UNDER_WAY.includes(row.state)
  const silent = underWay && row.state !== 'finishing' && now - row.answeredAt.getTime() >= silentMs
  return {
    job: row.key,
    kind: row.kind,
    id: row.extensionId,
    packageName: row.packageName,
    name: row.title,
    version: row.version,
    from: row.fromVersion,
    state: underWay ? 'working' : (row.state as ExtensionJobView['state']),
    restarting: carriedOf(row).restart !== undefined && row.state !== 'done',
    message: row.message,
    reasons: row.reasons,
    askedBy: row.askedByName,
    askedAt: row.askedAt.toISOString(),
    silentSince: silent ? row.answeredAt.toISOString() : null,
    endedAt: row.endedAt?.toISOString() ?? null,
    endedBy: row.endedBy,
  }
}

/** Every job kept, or none where this database has no table for them yet. */
export async function jobsIn(db: Db, silentMs?: number): Promise<ExtensionJobView[]> {
  const rows = await new ExtensionJobRepository(db).all().catch(() => [])
  return rows.map((row) => jobView(row, Date.now(), silentMs))
}

const DOING = { install: 'installed', upgrade: 'upgraded', remove: 'removed' } as const

/** Said when a second job is asked for, or a change that would cross one. Pure. */
export const underWayMessage = (job: Pick<ExtensionJobRow, 'title' | 'kind'>): string =>
  `${job.title} is already being ${DOING[job.kind]}.`

/** What was agreed, without what must not outlast the job. */
const kept = (agreed: unknown): unknown => {
  const { settings: _, ...rest } = (agreed ?? {}) as Record<string, unknown>
  return rest
}

/**
 * Ends a job whose host has gone silent; refused while it answers, as it may be part-way
 * through. A late answer then finds no job, and changes nothing.
 */
export async function giveUpJob(
  db: Db,
  name: string,
  by: string,
  silentMs?: number,
): Promise<{ status: number; ok: boolean; message: string; job?: ExtensionJobRow }> {
  const jobs = new ExtensionJobRepository(db)
  const job = await jobs.underWay(name)
  if (!job) return { status: 404, ok: false, message: `Nothing is under way for "${name}".` }
  const refused = {
    status: 409,
    ok: false,
    message: `The host is still working on ${job.title}.`,
    job,
  }
  if (!jobView(job, Date.now(), silentMs).silentSince) return refused
  const ended = await jobs.end(
    job.key,
    { from: MAY_GIVE_UP },
    { state: 'given-up', at: new Date(), by, agreed: kept(job.agreed) },
  )
  if (!ended) return refused
  return {
    status: 200,
    ok: true,
    message: `Gave up on ${{ install: 'installing', upgrade: 'upgrading', remove: 'removing' }[job.kind]} ${job.title}.`,
    job: (await jobs.byKey(job.key)) ?? job,
  }
}

/** The host's words as text: one line, no control characters, no longer than a card holds. Pure. */
export function hostText(value: unknown, length: number): string | null {
  if (typeof value !== 'string') return null
  const text = value
    .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
  if (!text) return null
  const letters = [...text]
  return letters.length > length ? `${letters.slice(0, length - 1).join('')}…` : text
}

const reasonsOf = (value: unknown): string[] => {
  const reasons = (Array.isArray(value) ? value : [])
    .slice(0, REASONS)
    .map((reason) => hostText(reason, REASON_LENGTH))
    .filter((reason): reason is string => reason !== null)
  return reasons.length > 0 ? reasons : ['The host gave no reason.']
}

const answerOf = (value: unknown): HostAnswer | undefined => {
  const answer = value as { ok?: unknown; reasons?: unknown } | null | undefined
  if (answer?.ok === true) return { ok: true }
  return answer?.ok === false ? { ok: false, reasons: reasonsOf(answer.reasons) } : undefined
}

const statusOf = (value: unknown): HostStatus | undefined => {
  const status = value as { state?: unknown; message?: unknown; reasons?: unknown } | null
  if (status?.state === 'done') return { state: 'done' }
  if (status?.state === 'failed') return { state: 'failed', reasons: reasonsOf(status.reasons) }
  if (status?.state !== 'working') return undefined
  const message = hostText(status.message, MESSAGE_LENGTH)
  return { state: 'working', ...(message ? { message } : {}) }
}

/** Holds a job for the server working on it. */
export interface JobHold {
  /** Changes the job, held to its claim and to its being under way; false when either is gone. */
  change(change: ExtensionJobChange): Promise<boolean>
}

/** Where Crombolo's own part got to. */
export type AfterHost =
  /** What the host said is done is not to be seen here yet, and what to say if it never is. */
  | { waiting: string }
  | { end: 'done'; message: string | null }
  | { end: 'not-started'; reasons: string[] }
  | { restart: true }
  | { lost: true }

/** What Crombolo does around the files. Each may run again after a server died part-way. */
export interface JobParts {
  /** Before the host is asked: a removal turns the extension off. */
  before(job: ExtensionJobRow, hold: JobHold): Promise<void>
  /** Once the host is done: checks, grants and starts, or takes the rest out. */
  after(job: ExtensionJobRow, hold: JobHold): Promise<AfterHost>
  /** Brings this server up to date with a job another server finished; false until its files are here. */
  here(job: ExtensionJobRow): Promise<boolean>
}

export interface ExtensionJobsOptions {
  db: Db
  host: ExtensionHost
  parts: JobParts
  /** Tells the other servers to look. */
  tell: () => Promise<void>
  /** What this server's open back offices show has changed. */
  changed: () => void
  /** Whether this server asks the host; one that does not only keeps itself up to date. */
  asks?: boolean
  /** This server steps aside for now. */
  paused?: () => boolean
  callMs?: number
  /** Between two looks at a host that answers. */
  pollMs?: number
  idleMs?: number
  leaseMs?: number
  silentMs?: number
}

export interface ExtensionJobs {
  /** Starts a job and asks the host once; undefined while one of the extension is under way. */
  start(job: ExtensionJobStart): Promise<ExtensionJobRow | undefined>
  /** Looks at every job once, and waits for what that sets going. */
  tick(): Promise<void>
  /** Looks again soon: something changed here or on another server. */
  wake(): void
  /** Starts looking by itself, once the server can answer what a job needs. */
  begin(): void
  close(): Promise<void>
}

const RECENT_MS = 24 * 60 * 60_000

export function createExtensionJobs(options: ExtensionJobsOptions): ExtensionJobs {
  const { db, host, parts } = options
  const jobs = new ExtensionJobRepository(db)
  const callMs = options.callMs ?? 10_000
  const pollMs = options.pollMs ?? 5_000
  const idleMs = options.idleMs ?? 30_000
  const leaseMs = options.leaseMs ?? 60_000
  const minutes = host.noAnswerMinutes ?? NO_ANSWER_MINUTES
  const limitMs = minutes * 60_000

  /** Bounded, and anything but a proper answer is no answer. */
  const ask = async <T>(
    job: ExtensionJobRow,
    what: string,
    call: () => unknown,
    read: (value: unknown) => T | undefined,
  ): Promise<T | undefined> => {
    if (insideTransaction()) throw new Error('A host is never asked inside a transaction.')
    const late = Symbol('late')
    let timer: ReturnType<typeof setTimeout> | undefined
    const none = (why: string) => {
      log.warning('The host gave no answer to {what} for {id}: {why}', {
        what,
        id: job.extensionId,
        why,
      })
      return undefined
    }
    try {
      const value = await Promise.race([
        (async () => call())(),
        new Promise((resolve) => {
          timer = setTimeout(() => resolve(late), callMs)
        }),
      ])
      if (value === late) return none(`it took more than ${callMs / 1000} seconds`)
      return read(value) ?? none('its answer was not one Crombolo reads')
    } catch (error) {
      // Its message may hold what the host signs in with, so only what kind of error it was.
      const { name, code } = (error ?? {}) as { name?: unknown; code?: unknown }
      return none([name, code].filter((part) => typeof part === 'string').join(' ') || 'it threw')
    } finally {
      clearTimeout(timer)
    }
  }

  let shown: string | undefined
  /** Tells this server's back offices when what they show is no longer so, silence included. */
  const look = async (): Promise<ExtensionJobRow[]> => {
    const rows = await jobs.all()
    const now = JSON.stringify(rows.map((row) => jobView(row, Date.now(), options.silentMs)))
    if (shown !== undefined && shown !== now) options.changed()
    shown = now
    return rows
  }
  const moved = async () => {
    await options.tell().catch((error: unknown) =>
      log.warning('The other servers could not be told of a job: {error}', {
        error: String(error),
      }),
    )
    await look()
  }

  /** One step on; true when the next can follow at once. */
  const advance = async (key: string, claim: string): Promise<boolean | undefined> => {
    let job = await jobs.byKey(key)
    if (!job) return
    const current = () => job as ExtensionJobRow
    const hold: JobHold = {
      async change(change) {
        const held = await jobs.change(key, claim, change)
        if (held) job = { ...current(), ...change }
        return held
      },
    }
    const visible = () => `${current().state}\n${current().message}`
    const change = async (next: ExtensionJobChange): Promise<boolean> => {
      const before = visible()
      const held = await hold.change(next)
      if (held && visible() !== before) await moved()
      return held
    }
    const end = async (
      state: ExtensionJobState,
      reasons: readonly string[],
      message: string | null = null,
    ): Promise<undefined> => {
      const { agreed } = current()
      if (
        await jobs.end(
          key,
          { claim },
          { state, at: new Date(), reasons, message, agreed: kept(agreed) },
        )
      )
        await moved()
    }
    const unanswered = async (missing?: string): Promise<undefined> => {
      if (Date.now() - current().answeredAt.getTime() >= limitMs)
        return end('failed', [
          missing ?? `No answer for ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`,
        ])
      await change({ nextAt: new Date(Date.now() + pollMs) })
    }
    const request = {
      job: key,
      id: job.extensionId,
      package: job.packageName,
      requestedBy: { id: job.askedByKey, name: job.askedByName, email: job.askedByEmail },
    }
    const { version, kind } = job
    const agreed = (job.agreed ?? {}) as { integrity?: string; dropData?: boolean }

    if (current().state === 'asking') {
      await parts.before(current(), hold)
      const files = { ...request, version, integrity: agreed.integrity ?? '' }
      const answer = await ask(
        current(),
        kind,
        () =>
          kind === 'remove'
            ? host.remove({ ...request, version, dropData: agreed.dropData === true })
            : kind === 'upgrade'
              ? host.upgrade({ ...files, from: current().fromVersion ?? '' })
              : host.install(files),
        answerOf,
      )
      if (!answer) return unanswered()
      if (!answer.ok) return end('refused', answer.reasons)
      return change({ state: 'working', answeredAt: new Date(), nextAt: new Date() })
    }

    /** True once the host is done with the step; undefined when there is nothing more to do now. */
    const standing = async (step: 'files' | 'restart'): Promise<true | undefined> => {
      const status = await ask(
        current(),
        `status of the ${step}`,
        () => host.status({ ...request, kind, version, step }),
        statusOf,
      )
      if (!status) {
        await unanswered()
        return undefined
      }
      if (status.state === 'failed') {
        await end('failed', status.reasons)
        return undefined
      }
      if (status.state === 'done') return true
      await change({
        message: status.message ?? null,
        answeredAt: new Date(),
        nextAt: new Date(Date.now() + pollMs),
      })
      return undefined
    }

    if (current().state === 'working') {
      if (!(await standing('files'))) return
      if (!(await change({ state: 'ready', message: null, answeredAt: new Date() }))) return
    }
    if (current().state === 'ready' || current().state === 'finishing') {
      const before = visible()
      const after = await parts.after(current(), hold)
      if (visible() !== before) await moved()
      if ('lost' in after) return
      if ('waiting' in after) return unanswered(after.waiting)
      if ('end' in after)
        return after.end === 'done'
          ? end('done', [], after.message)
          : end('not-started', after.reasons)
      const carried: Carried = { ...carriedOf(current()), restart: 'due' }
      if (!(await change({ state: 'restarting', message: null, carried, answeredAt: new Date() })))
        return
    }
    if (current().state === 'restarting') {
      const carried = carriedOf(current())
      if (carried.restart !== 'asked') {
        const answer = await ask(
          current(),
          'restart',
          () => host.restart({ ...request, version }),
          answerOf,
        )
        if (!answer) return unanswered()
        if (!answer.ok) return end('failed', answer.reasons)
        return change({
          carried: { ...carried, restart: 'asked' },
          answeredAt: new Date(),
          nextAt: new Date(),
        })
      }
      if (await standing('restart')) await end('done', [], carried.notes?.join(' ') || null)
    }
  }

  const running = new Map<string, Promise<void>>()
  /** Takes a job, if it is due and no server holds it, one step on. */
  const run = (key: string): Promise<void> => {
    const going = running.get(key)
    if (going) return going
    const work = (async () => {
      const claim = crypto.randomUUID()
      const until = () => new Date(Date.now() + leaseMs)
      if (!(await jobs.claim(key, claim, new Date(), until()))) return
      const renewing = setInterval(
        () => void jobs.renew(key, claim, until()).catch(() => false),
        Math.max(10, leaseMs / 3),
      )
      let next: boolean | undefined
      try {
        next = await advance(key, claim)
      } catch (error) {
        log.error('The job for {key} could not go on: {error}', { key, error: String(error) })
        await overdue(key, claim)
      } finally {
        clearInterval(renewing)
        await jobs.release(key, claim).catch(() => {})
      }
      if (next) wake()
    })()
      .catch((error: unknown) =>
        log.error('The job for {key} could not be looked at: {error}', {
          key,
          error: String(error),
        }),
      )
      .finally(() => running.delete(key))
    running.set(key, work)
    return work
  }
  /** One that keeps failing here waits, and past the limit ends rather than staying for ever. */
  const overdue = async (key: string, claim: string) => {
    const job = await jobs.byKey(key)
    if (!job || job.endedAt) return
    if (Date.now() - job.answeredAt.getTime() < limitMs) {
      await jobs.change(key, claim, { nextAt: new Date(Date.now() + pollMs) })
      return
    }
    await jobs.end(
      key,
      { claim },
      {
        state: 'failed',
        at: new Date(),
        reasons: ["Something went wrong. The site's log says what."],
        agreed: kept(job.agreed),
      },
    )
    await moved()
  }

  const seen = new Set<string>()
  const tick = async (): Promise<ExtensionJobRow[]> => {
    if (closed || options.paused?.()) return []
    const rows = await look()
    for (const row of rows) {
      if (row.state !== 'done' || seen.has(row.key)) continue
      if (Date.now() - (row.endedAt?.getTime() ?? 0) > RECENT_MS) seen.add(row.key)
      else if (await parts.here(row)) seen.add(row.key)
    }
    if (options.asks === false) return rows
    const due = rows.filter((row) => !row.endedAt && row.nextAt.getTime() <= Date.now())
    for (const row of due) void run(row.key)
    return rows
  }

  let closed = false
  let woken = Promise.withResolvers<void>()
  const wake = () => woken.resolve()
  let loop: Promise<void> | undefined
  const looping = async () => {
    while (!closed) {
      const rows = await tick().catch((error: unknown) => {
        log.error('The jobs could not be looked at: {error}', { error: String(error) })
        return []
      })
      if (closed) break
      const signal = woken.promise
      let timer: ReturnType<typeof setTimeout> | undefined
      const wait = rows.some((row) => !row.endedAt) ? pollMs : idleMs
      await Promise.race([
        signal,
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, wait)
        }),
      ])
      clearTimeout(timer)
      woken = Promise.withResolvers<void>()
    }
  }

  return {
    async start(job) {
      if (!(await jobs.start(job))) return undefined
      await moved()
      await run(job.key)
      wake()
      return jobs.byKey(job.key)
    },
    async tick() {
      await tick()
      await Promise.all(running.values())
    },
    wake,
    begin() {
      loop ??= looping()
    },
    async close() {
      closed = true
      wake()
      await loop
      // One going finishes its step, or its claim runs out and another server takes it.
      await Promise.race([Promise.all(running.values()), Bun.sleep(callMs)])
    },
  }
}
