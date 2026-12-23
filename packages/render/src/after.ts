/**
 * `after()` (story 772): code a request runs once its answer has been sent. This is the side the
 * site's code calls; whoever answers the request gives a port, which keeps what is asked for and
 * runs it. docs/rendering.md, "After the answer is sent".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { AFTER_ANSWER_KEY } from '@crombolo/common'
import { drawingTemplate } from './context.ts'

/** What the code given to `after()` is handed. */
export interface AfterContext {
  /** Aborted when the code overruns its time, or the server stops. */
  readonly signal: AbortSignal
}

export type AfterRun = (context: AfterContext) => unknown

/** Takes what a request asks for, called in the context of the code that asked. */
export interface AfterPort {
  /** `dropped` is told of one that will never be started. */
  ask(run: AfterRun, dropped?: () => void): void
}

/** Kept on `globalThis`, so a site's copy of this module and the server's share one store. */
const KEY = Symbol.for('crombolo.after-port')
const shared = globalThis as Record<symbol, unknown>
if (!shared[KEY]) shared[KEY] = new AsyncLocalStorage<AfterPort>()
const ports = shared[KEY] as AsyncLocalStorage<AfterPort>
if (!shared[AFTER_ANSWER_KEY]) shared[AFTER_ANSWER_KEY] = new AsyncLocalStorage<true>()
const answered = shared[AFTER_ANSWER_KEY] as AsyncLocalStorage<true>

const WHERE = 'It may be called in a middleware, a route handler or an action'

/**
 * Runs `run` once the visitor has their answer, whatever the answer was: a few lines nobody
 * need wait for. It runs once, on this server, and is never tried again; what must happen is a job.
 */
export function after(run: AfterRun): void {
  if (typeof run !== 'function') throw new TypeError('after() is given a function to run.')
  if (drawingTemplate())
    throw new Error(
      `after() was called in a template. ${WHERE}: a page that a browser has kept is not drawn again.`,
    )
  const port = ports.getStore()
  if (!port) throw new Error(`after() was called where no request is being answered. ${WHERE}.`)
  port.ask(run)
}

/** Runs a middleware, a route handler or an action, whose `after()` goes to `port`. */
export function afterScope<T>(port: AfterPort, run: () => T): T {
  return ports.run(port, run)
}

/** What takes `after()` for the code running now; undefined where it may not be called. */
export const currentAfterPort = (): AfterPort | undefined => ports.getStore()

/** Runs code that is not the request's own, such as a job it woke or a page inside its middleware. */
export function outsideAfter<T>(run: () => T): T {
  return ports.exit(() => answered.exit(run))
}

/** Runs what `after()` was given: it can no longer change the answer. */
export function onceAnswered<T>(run: () => T): T {
  return answered.run(true, run)
}
