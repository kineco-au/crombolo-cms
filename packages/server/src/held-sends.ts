/**
 * What a piece of work asks to send (story 746): an action's post, a route's request, a job or an
 * event handler. It is held until the work stands, then queued as jobs of its own, so that
 * one refused, failed or out of time sends nothing. docs/forms.md, "What a submission does".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { isOutcome, Ok } from '@crombolo/core'
import { type Db, JobRepository } from '@crombolo/data/store'
import { refusesPost } from '@crombolo/render'
import { EntryWork } from './entry-work.ts'
import type { KeptFormEntry } from './site-entries.ts'

/** Whose jobs what is sent are, run apart from the site's so that a long one holds none back. */
export const SENDS_OWNER = 'crombolo:sends'

/** Tries of each before it is left failed. */
export const SEND_ATTEMPTS = 5

const MOST_QUEUED_BY = 255

/** One to queue: the job that sends it, with what it carries. */
export interface SendToQueue {
  name: string
  payload: unknown
  /** The work that asked, as the audit names it. */
  queuedBy: string
  /** The keys it has in it: of the entry it sends, and any other (story 764). */
  names?: readonly string[]
}

/**
 * One asked for, settled once its work stands: queued, or, where it is intercepted, only listed.
 * `kept` is the entry the post being answered has accepted.
 */
export type HeldSend = (kept: KeptFormEntry | undefined) => Promise<SendToQueue | undefined>

const holding = new AsyncLocalStorage<HeldSends>()

/** What the work running now holds; undefined in a page's render. */
export const heldSends = (): HeldSends | undefined => holding.getStore()

/** One piece of work's: `end` settles it, and takes no more. */
export class HeldSends {
  #asked: HeldSend[] | undefined = []
  /** What it queues that may hold an entry's answers. */
  readonly work: EntryWork

  /** The entry the work kept, once it stands. */
  #kept: KeptFormEntry | undefined

  constructor(from?: ConstructorParameters<typeof EntryWork>[0] | EntryWork) {
    this.work = from instanceof EntryWork ? from : new EntryWork(from)
  }

  get kept(): KeptFormEntry | undefined {
    return this.#kept
  }

  within<T>(run: () => T): T {
    return holding.run(this, run)
  }

  /** False once the work has been answered. */
  add(send: HeldSend): boolean {
    this.#asked?.push(send)
    return this.#asked !== undefined
  }

  /** What leaves: nothing where the work does not stand, or has ended already. */
  async end(stands: boolean, kept?: KeptFormEntry): Promise<SendToQueue[]> {
    const asked = this.#asked ?? []
    this.#asked = undefined
    const out: SendToQueue[] = []
    if (!stands) return out
    this.#kept = kept
    for (const send of asked) {
      const queued = await send(kept)
      if (queued) out.push(queued)
    }
    return out
  }
}

/**
 * Queues what leaves, in the transaction the work's own end is in where it has one. What is of an
 * entry deleted meanwhile is not queued.
 */
export async function queueSends(
  db: Db,
  sends: readonly SendToQueue[],
  work: EntryWork,
): Promise<void> {
  const jobs = new JobRepository(db)
  for (const { name, payload, queuedBy, names = [] } of sends) {
    const of = (await work.of(db, names)) ?? { work: crypto.randomUUID() }
    if (of === 'gone') continue
    await jobs.enqueue({
      owner: SENDS_OWNER,
      name,
      payload: JSON.stringify(payload),
      maxAttempts: SEND_ATTEMPTS,
      queuedBy: queuedBy.slice(0, MOST_QUEUED_BY),
      of,
    })
  }
}

/** Queues all of what leaves, or none of it, and has it sent soon. */
export type LetGo = (sends: readonly SendToQueue[], work: EntryWork) => Promise<void>

/** Whether what a route answered is an answer, and refuses nothing. */
const routeStands = (answer: unknown): boolean =>
  (answer instanceof Response || answer instanceof Ok || isOutcome(answer)) && !refusesPost(answer)

/** Runs a route's handler: what it asks to send goes once it has answered, within its time. */
export async function sendsOfRoute<T>(
  letGo: LetGo,
  request: Request,
  signal: AbortSignal,
  run: () => T | Promise<T>,
): Promise<T> {
  const held = new HeldSends()
  const overran = () => {
    if (!request.signal.aborted) void held.end(false)
  }
  signal.addEventListener('abort', overran, { once: true })
  try {
    const answer = await held.within(run)
    await letGo(await held.end(routeStands(answer)), held.work)
    return answer
  } catch (error) {
    // `redirect()` throws its outcome, and is an answer.
    await letGo(await held.end(isOutcome(error) && error.isRedirect), held.work)
    throw error
  } finally {
    signal.removeEventListener('abort', overran)
  }
}
