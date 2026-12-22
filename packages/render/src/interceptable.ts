/**
 * `interceptable` (story 725): one operation of the developer's own, performed on the live
 * site and intercepted everywhere else. Where it is comes from the request being answered, or
 * the job, so a helper wrapped once is safe wherever it is called from.
 * docs/rendering.md, "Performed only on the live site".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  type InterceptedOperation,
  type InterceptPlace,
  isLivePlace,
  LIVE_PLACE,
  showsText,
} from '@crombolo/common'

/** Where code is running, and who hears of each operation it intercepts. */
export interface InterceptionScope {
  place: InterceptPlace
  /** What was intercepted so far, in order. */
  readonly intercepted: InterceptedOperation[]
  /** Told of each, as it is intercepted. */
  record?(operation: InterceptedOperation): void
}

/** Kept on `globalThis`, so a site's copy of this module and the server's share one store. */
const KEY = Symbol.for('crombolo.interception-scope')
const shared = globalThis as Record<symbol, unknown>
if (!shared[KEY]) shared[KEY] = new AsyncLocalStorage<InterceptionScope>()
const store = shared[KEY] as AsyncLocalStorage<InterceptionScope>

/** Runs code at a place: a request, or a job, whose wrapped operations it decides. */
export function interceptionScope<T>(scope: InterceptionScope, run: () => T): T {
  return store.run(scope, run)
}

/** Runs code outside any request's or job's place, where what it wraps performs. */
export function outsideInterception<T>(run: () => T): T {
  return store.exit(run)
}

/** Where the code running now is; undefined outside any request or job. */
export function currentInterceptPlace(): InterceptPlace | undefined {
  return store.getStore()?.place
}

/** What the request or job running now has intercepted so far. */
export function interceptedSoFar(): readonly InterceptedOperation[] {
  return store.getStore()?.intercepted ?? []
}

/** Adds what was intercepted elsewhere for this request, such as a workspace's process. */
export function recordIntercepted(operation: InterceptedOperation): void {
  const scope = store.getStore()
  if (!scope) return
  scope.intercepted.push(operation)
  scope.record?.(operation)
}

/** What `whenIntercepted` is told: where the operation was not performed. */
export type InterceptablePlace = Readonly<InterceptPlace>

interface InterceptableShared {
  /** What the page lists beside `does`: text, or an object shown as JSON. Never logged. */
  shows?: unknown
}

/** The options of an operation that answers nothing. */
export interface InterceptableOptions<R = void> extends InterceptableShared {
  /** What it answers where it is intercepted. */
  whenIntercepted?: (place: InterceptablePlace) => R | Promise<R>
}

/** The options of an operation whose answer is read: `whenIntercepted` stands in for it. */
export interface InterceptableAnswering<R> extends InterceptableShared {
  whenIntercepted: (place: InterceptablePlace) => R | Promise<R>
}

/** `whenIntercepted` is required where `run` answers something. */
// biome-ignore lint/suspicious/noConfusingVoidType: an operation that answers nothing returns void
type OptionsFor<R> = [R] extends [void]
  ? [options?: InterceptableOptions<R>]
  : [options: InterceptableAnswering<R>]

/**
 * Performs `run` on the live site and answers what it does. Anywhere else, in a workspace or
 * a preview, `run` is not called: `does` is listed with what `options.shows`, and the answer
 * is `options.whenIntercepted({ preview, workspace })`. Outside a request or a job, it performs.
 */
export async function interceptable<T>(
  does: string,
  run: () => T,
  ...[options]: OptionsFor<Awaited<T>>
): Promise<Awaited<T>> {
  if (typeof does !== 'string' || does.trim() === '')
    throw new TypeError('interceptable() is given what the operation does, as words.')
  if (typeof run !== 'function')
    throw new TypeError(`interceptable("${does}") is given the operation to run, as a function.`)
  const scope = store.getStore()
  const place = scope?.place ?? LIVE_PLACE
  if (!scope || isLivePlace(place)) return await run()
  const shows = showsText(options?.shows)
  recordIntercepted({ does, ...(shows !== undefined ? { shows } : {}) })
  const stand = options?.whenIntercepted
  return (
    stand ? await stand({ preview: place.preview, workspace: place.workspace }) : undefined
  ) as Awaited<T>
}
