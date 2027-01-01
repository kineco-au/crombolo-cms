/**
 * Publishing and undoing a change, waited for as a job (story 1257): the screen may be left, and
 * finds the job again as it is returned to. docs/remote-protocol.md, "Jobs for changes".
 */
import { callerOf, refusedWith } from './api.js'

export const JOB_WORDS = {
  publish: 'Still publishing. You can leave this page and it will carry on.',
  undo: 'Still reverting. You can leave this page and it will carry on.',
  lost: 'The connection was lost. Trying to reconnect…',
}

/** How long a button waits before anything is said of it. */
const QUIET_MS = 10_000
const EVERY_MS = 2_000
/** How long a site that knows of no such job is asked on: another server of it may be older. */
const UNKNOWN_MS = 60_000
/** What a proxy answers for a site that restarts, or hasn't answered yet. */
const PASSING = new Set([408, 502, 503, 504])

const goesOn = (job) => job.state === 'running' || job.stage === 'finishing'

/** Whether no answer of the site's own came. */
const isLost = (error) =>
  error?.status === undefined ||
  (PASSING.has(error.status) && !error.body?.code && !error.body?.message)

/** What a job that ended was answered, or thrown as its refusal. */
export const answerOf = (job) => {
  if (job.answer && job.answer.status < 400) return job.answer.body ?? {}
  if (job.answer) throw refusedWith(job.answer.status, job.answer.body ?? {})
  if (job.state !== 'done') throw refusedWith(500, job.problem ?? {})
  return {
    ...(job.change ? { changeId: job.change } : {}),
    ...(job.workspace ? { undoWorkspace: { key: job.workspace } } : {}),
  }
}

/**
 * @param {{
 *   look: (id: string) => Promise<any>,
 *   storage?: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>,
 *   sleep?: (ms: number) => Promise<unknown>,
 *   now?: () => number,
 *   newKey?: () => string,
 * }} given
 */
export function createChangeJobs({
  look,
  storage = globalThis.sessionStorage,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  now = Date.now,
  newKey = () => crypto.randomUUID(),
}) {
  const at = (place) => `crombolo.change-job:${place}`
  const remember = (place, held) => {
    try {
      if (held) storage.setItem(at(place), JSON.stringify(held))
      else storage.removeItem(at(place))
    } catch {}
  }
  const remembered = (place) => {
    try {
      return JSON.parse(storage.getItem(at(place)) ?? 'null') ?? undefined
    } catch {
      return undefined
    }
  }

  /** Follows one to its end; `tell` is given the line to show, '' for none. */
  async function follow(place, { kind, since, job }, tell) {
    const line = () => tell(now() - since >= QUIET_MS ? JOB_WORDS[kind] : '')
    let unknownSince
    let current = job
    while (goesOn(current)) {
      await sleep(Math.max(EVERY_MS, (current.pollAfter ?? 0) * 1000))
      try {
        current = await look(current.id)
        unknownSince = undefined
        line()
      } catch (error) {
        if (error?.status === 404) {
          unknownSince ??= now()
          if (now() - unknownSince <= UNKNOWN_MS) continue
        }
        if (!isLost(error)) {
          remember(place)
          throw error
        }
        tell(JOB_WORDS.lost)
      }
    }
    remember(place)
    tell('')
    return answerOf(current)
  }

  return {
    /**
     * Sends a request that is waited for so: `send` is given the headers that ask for it, and
     * `place` names what it is of, for `returned`.
     */
    async wait({ kind, place, send, tell }) {
      const key = newKey()
      const since = now()
      const headers = { prefer: 'respond-async', 'crombolo-job': key }
      for (;;) {
        let answer
        try {
          answer = await send(headers)
        } catch (error) {
          if (!isLost(error)) {
            tell('')
            throw error
          }
          // The key makes it one job however often it is sent.
          tell(JOB_WORDS.lost)
          await sleep(EVERY_MS)
          continue
        }
        if (answer?.key !== key) {
          tell('')
          return answer
        }
        remember(place, { kind, since, job: { id: answer.id, state: 'running' } })
        return follow(place, { kind, since, job: answer }, tell)
      }
    },
    holds: (place) => remembered(place) !== undefined,
    /** What was begun here before the screen was left, followed to its end; undefined for nothing. */
    returned(place, tell) {
      const held = remembered(place)
      if (!held) return undefined
      tell(JOB_WORDS[held.kind])
      return follow(place, held, tell)
    },
  }
}

const jobs = callerOf('changes')
export const changeJobs = createChangeJobs({
  look: (id) => jobs(`/jobs/${id}`),
  storage: globalThis.sessionStorage,
})
