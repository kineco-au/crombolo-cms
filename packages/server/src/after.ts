/**
 * What `after()` asks for (story 772), on the server that answers: kept until the request's answer
 * has been sent, then run in the context that asked, one after another for each request. What is
 * lost, by a throw, an overrun, a drop or the server's stop, is logged with the request's reference
 * and counted. docs/rendering.md, "After the answer is sent".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { isOutcome, refuseAfterAnswer } from '@crombolo/common'
import {
  type AfterPort,
  type AfterRun,
  afterScope,
  linesHere,
  onceAnswered,
  unlistedInterception,
} from '@crombolo/render'
import { HeldSends, heldSends, type LetGo } from './held-sends.ts'
import { logger } from './logging.ts'

const log = logger('after')

/** How long a stopping server gives what waits. */
export const AFTER_STOP_MS = 5_000
/** What finished as its time ran out is given to queue what it sends. */
const FINISH_MS = 1_000
/** How long dropped work is gathered for one line of the log. */
const DROPS_LOGGED_EVERY_MS = 1_000
/** The most references one line of the log names. */
const MOST_REFERENCES = 100

/** Gives the code of an asker what it lacks of the request, such as `site()` in a middleware. */
export type AfterAsker = <T>(run: () => T) => T

interface Asked {
  of: RequestAfters
  run: AfterRun
  /** The context of the code that asked. */
  here: <T>(run: () => T) => T
  /** What that code sends, for the entry its post kept. */
  sends: HeldSends | undefined
  asker: AfterAsker | undefined
  dropped: (() => void) | undefined
  /** What that code writes, where it is looked into (story 803). */
  lines: ReturnType<typeof linesHere>
}

export interface AftersOptions {
  /** How long each may run; 0 for no limit. */
  timeoutMs: number
  /** How many may wait at once, past which the oldest are dropped; 0 for no limit. */
  limit: number
  letGo: LetGo
  /** Told how many have been lost, each time one is. */
  lost?: (count: number) => void
}

export interface AnsweredRequest {
  method: string
  /** Its path, with no query. */
  path: string
}

const requests = new AsyncLocalStorage<RequestAfters>()

const newReference = () => crypto.randomUUID().replaceAll('-', '').slice(0, 10).toUpperCase()

/** The reference of the request being answered, which its log lines share; a new one outside any. */
export const requestReference = (): string => requests.getStore()?.reference ?? newReference()

/** Runs a middleware, a route handler or an action, which may call `after()`. */
export function askingAfter<T>(run: () => T, asker?: AfterAsker): T {
  const request = requests.getStore()
  return request ? afterScope(request.portFor(asker), run) : run()
}

/** An answer the site's code holds: nothing given to `after()` can set a header of it. */
export function heldAnswer(response: Response): void {
  requests.getStore()?.holds(response)
}

/** A route's own answer, whose body may still run its code as it is sent. */
export function streamedAnswer(): void {
  const request = requests.getStore()
  if (request) request.streams = true
}

/** Has the headers of an answer refuse to be changed inside `after()`. */
export function refuseHeadersAfter({ headers }: Response): void {
  for (const name of ['set', 'append', 'delete'] as const) {
    const change = Headers.prototype[name] as (...args: string[]) => void
    Object.defineProperty(headers, name, {
      configurable: true,
      value(...args: string[]) {
        refuseAfterAnswer(`headers.${name}()`)
        change.apply(headers, args)
      },
    })
  }
}

const words = (error: unknown): string => {
  if (isOutcome(error))
    return `it threw an answer of ${error.status}, and the visitor has had theirs`
  return error instanceof Error ? (error.stack ?? error.message) : String(error)
}

/** One request's: what it asked for, run in order once its answer has gone. */
class RequestAfters {
  readonly waiting: Asked[] = []
  /** Its answer's body may run the site's code as it is sent, which may ask for more. */
  streams = false
  returned = false
  #sent = false
  #reference: string | undefined
  #answers: Response[] = []
  #running: Promise<void> | undefined
  /** Cuts off the one running. */
  cut: ((why: string) => void) | undefined

  constructor(
    readonly afters: Afters,
    readonly request: AnsweredRequest,
    /** Whether what is intercepted is listed as the request's, as for an action being tried. */
    readonly listed: boolean,
  ) {}

  get reference(): string {
    this.#reference ??= newReference()
    return this.#reference
  }

  portFor(asker: AfterAsker | undefined): AfterPort {
    return {
      ask: (run, dropped) => {
        const lines = linesHere()
        this.afters.ask({
          of: this,
          run,
          here: AsyncLocalStorage.snapshot(),
          sends: heldSends(),
          asker,
          dropped,
          lines,
        })
        lines?.recorder.asked()
      },
    }
  }

  holds(response: Response): void {
    if (this.#sent) return
    this.#answers.push(response)
  }

  /** Whether anything was asked for, or may yet be. */
  get wanted(): boolean {
    return this.streams || this.waiting.length > 0
  }

  /** The answer has gone: what waits is run, and what is asked for from now on at once. */
  sent(): Promise<void> {
    if (!this.#sent) {
      this.#sent = true
      if (this.waiting.length > 0) for (const answer of this.#answers) refuseHeadersAfter(answer)
      this.#answers = []
    }
    return this.go()
  }

  get running(): boolean {
    return this.#running !== undefined
  }

  go(): Promise<void> {
    if (!this.#sent || this.waiting.length === 0) return this.#running ?? Promise.resolve()
    this.#running ??= this.#drain().finally(() => {
      this.#running = undefined
      this.afters.settled(this)
    })
    return this.#running
  }

  async #drain(): Promise<void> {
    // Never inside the call that asked.
    await Promise.resolve()
    for (let next = this.waiting.shift(); next; next = this.waiting.shift())
      await this.afters.run(next)
  }
}

/** A server's: every request's, under one limit. */
export class Afters {
  /** Not yet started, oldest first. */
  readonly #waiting = new Set<Asked>()
  /** The requests with anything waiting or running. */
  readonly #open = new Set<RequestAfters>()
  readonly #dropped: string[] = []
  #droppedCount = 0
  #dropTimer: ReturnType<typeof setTimeout> | undefined
  #lost = 0
  #stopping = false
  #stopped = false
  #drained: (() => void) | undefined

  constructor(readonly options: AftersOptions) {}

  /** How many have been lost since the server started. */
  get lost(): number {
    return this.#lost
  }

  /**
   * Answers a request: what its code gives `after()` runs once the answer this returns has been
   * sent, has failed or has been cancelled.
   */
  async answering(request: Request, work: () => Promise<Response>): Promise<Response> {
    const { method, url } = request
    const one = new RequestAfters(this, { method, path: new URL(url).pathname }, false)
    let response: Response
    try {
      response = await requests.run(one, work)
    } catch (error) {
      one.returned = true
      this.#gone(one)
      throw error
    }
    one.returned = true
    if (!one.wanted || !response?.body || method === 'HEAD' || this.#stopping) {
      this.#gone(one)
      return response
    }
    const gone = () => {
      request.signal.removeEventListener('abort', gone)
      this.#gone(one)
    }
    // A visitor who left before the body was begun never reads or cancels it.
    if (request.signal.aborted) gone()
    else request.signal.addEventListener('abort', gone, { once: true })
    const body = response.body.pipeThrough(
      new TransformStream({ flush: gone, cancel: gone } as Transformer<Uint8Array, Uint8Array>),
    )
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    })
  }

  /** Runs `work` as a request that answers as it ends, and then what it asked for (story 728). */
  async tried<T>(request: AnsweredRequest, work: () => Promise<T>): Promise<T> {
    const one = new RequestAfters(this, request, true)
    try {
      return await requests.run(one, work)
    } finally {
      one.returned = true
      await one.sent()
    }
  }

  /** After the turn the answer is handed over in, so that it is on its way first. */
  #gone(one: RequestAfters): void {
    if (one.waiting.length === 0) void one.sent()
    else setImmediate(() => void one.sent())
  }

  ask(asked: Asked): void {
    if (this.#stopped) {
      this.#drop([asked], 'stopped')
      return
    }
    asked.of.waiting.push(asked)
    this.#waiting.add(asked)
    this.#open.add(asked.of)
    const { limit } = this.options
    if (limit > 0 && this.#waiting.size > limit) {
      const [oldest] = this.#waiting
      if (oldest) this.#drop([oldest], 'limit')
    }
    void asked.of.go()
  }

  /** Runs one to its end, or to its time's. Never rejects. */
  async run(asked: Asked): Promise<void> {
    this.#waiting.delete(asked)
    const { lines } = asked
    if (!lines) return this.#run(asked)
    const { recorder, ...here } = lines
    await recorder.after(() => this.#run(asked), here)
  }

  async #run(asked: Asked): Promise<void> {
    const { of, sends } = asked
    const { timeoutMs, letGo } = this.options
    const stop = new AbortController()
    const held = new HeldSends(sends?.work)
    let timer: ReturnType<typeof setTimeout> | undefined
    let cutOff: string | undefined
    const cut = new Promise<void>((resolve) => {
      of.cut = (why) => {
        cutOff = why
        of.cut = undefined
        void held.end(false)
        stop.abort(new Error(why))
        resolve()
      }
      if (timeoutMs > 0)
        timer = setTimeout(
          () => of.cut?.(`It took longer than ${timeoutMs}ms, and was cut off.`),
          timeoutMs,
        )
    })
    const listing = <T>(run: () => T) => (of.listed ? run() : unlistedInterception(run))
    const asker: AfterAsker = asked.asker ?? ((run) => run())
    const finish = async () => {
      await asked.run({ signal: stop.signal })
      if (cutOff !== undefined) return
      // Its time no longer counts, and what it sends is queued.
      clearTimeout(timer)
      of.cut = undefined
      await letGo(await held.end(true, sends?.kept), held.work)
    }
    const scoped = async () =>
      asked.here(() => onceAnswered(() => listing(() => asker(() => held.within(finish)))))
    const work = scoped()
    try {
      await Promise.race([work, cut])
      if (cutOff !== undefined) this.#failed(of, cutOff)
    } catch (error) {
      this.#failed(of, words(error))
    } finally {
      clearTimeout(timer)
      of.cut = undefined
      void held.end(false)
      work.catch(() => {})
    }
  }

  /** A request has nothing waiting and nothing running. */
  settled(one: RequestAfters): void {
    if (one.waiting.length > 0) {
      void one.go()
      return
    }
    this.#open.delete(one)
    if (this.#open.size === 0) this.#drained?.()
  }

  /**
   * Gives what waits up to `withinMs`, then cuts off what runs and drops the rest. The connections
   * are closed by now, so an answer already handed over is no longer waited for.
   */
  async stop(withinMs = AFTER_STOP_MS): Promise<void> {
    if (this.#stopping) return
    this.#stopping = true
    const drained = () =>
      new Promise<void>((resolve) => {
        this.#drained = resolve
        if (this.#open.size === 0) resolve()
      })
    for (const one of this.#open) if (one.returned) void one.sent()
    await within(withinMs, drained())
    this.#stopped = true
    this.#drop([...this.#waiting], 'stopped')
    for (const one of this.#open) one.cut?.('It was cut off as the server stopped.')
    await within(FINISH_MS, drained())
    this.#drained = undefined
    this.#sayDropped()
  }

  #drop(all: readonly Asked[], why: 'limit' | 'stopped'): void {
    if (all.length === 0) return
    const references = new Set<string>()
    for (const asked of all) {
      this.#waiting.delete(asked)
      const { of, dropped } = asked
      const at = of.waiting.indexOf(asked)
      if (at >= 0) of.waiting.splice(at, 1)
      if (of.waiting.length === 0 && !of.running) this.settled(of)
      references.add(of.reference)
      dropped?.()
      asked.lines?.recorder.dropped()
    }
    if (why === 'limit') {
      this.#droppedCount += all.length
      this.#dropped.push(...references)
      this.#dropTimer ??= setTimeout(() => this.#sayDropped(), DROPS_LOGGED_EVERY_MS)
      this.#dropTimer.unref?.()
    } else
      log.error(
        'The server stopped before {count} asked for with after() had been run, references {references}',
        { count: all.length, references: listed([...references]) },
      )
    this.#count(all.length)
  }

  #sayDropped(): void {
    clearTimeout(this.#dropTimer)
    this.#dropTimer = undefined
    if (this.#droppedCount === 0) return
    log.warning(
      'Dropped the oldest {count} asked for with after(), as more than {limit} were waiting, references {references}',
      {
        count: this.#droppedCount,
        limit: this.options.limit,
        references: listed([...new Set(this.#dropped.splice(0))]),
      },
    )
    this.#droppedCount = 0
  }

  #failed(of: RequestAfters, error: string): void {
    log.error(
      'What {method} {path} asked for with after() failed, reference {reference}: {error}',
      {
        ...of.request,
        reference: of.reference,
        error,
      },
    )
    this.#count(1)
  }

  #count(more: number): void {
    this.#lost += more
    this.options.lost?.(this.#lost)
  }
}

const listed = (references: readonly string[]): string =>
  references.length > MOST_REFERENCES
    ? `${references.slice(0, MOST_REFERENCES).join(', ')} and ${references.length - MOST_REFERENCES} more`
    : references.join(', ')

async function within(ms: number, work: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    work,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, ms)
    }),
  ])
  clearTimeout(timer)
}
