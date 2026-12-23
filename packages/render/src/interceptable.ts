/**
 * `interceptable` (story 725): one operation of the developer's own, performed on the live
 * site and intercepted everywhere else. Where it is comes from the request being answered, or
 * the job, so a helper wrapped once is safe wherever it is called from. Given an action
 * (story 726), what it writes through `site()` off the live site goes to the scratch store.
 * Where to intercept is a rule a developer may replace (story 727), per operation, per action
 * or for the site. docs/actions.md, "Performed only on the live site".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import {
  type InterceptedOperation,
  type InterceptPlace,
  isLivePlace,
  LIVE_PLACE,
  showsText,
} from '@crombolo/common'
import { type VisitScratch, type VisitScratchPort, visitScratch } from './visit-scratch.ts'

/** What a rule for where to intercept is told (story 727); in Main, no workspace, key or workflows. */
export interface InterceptRulePlace {
  readonly preview: boolean
  /** The workspace's name. */
  readonly workspace?: string
  /** The workspace's key, which outlasts a rename. */
  readonly workspaceKey?: string
  /** The aliases of the workflows covering the workspace. */
  readonly workflows?: readonly string[]
}

/** Whether to intercept here: `true` intercepts. Asked on the live site too. */
export type InterceptRule = (place: InterceptRulePlace) => boolean

/** The default rule: everywhere but the live site. */
export const defaultInterceptIn: InterceptRule = ({ preview, workspace }) =>
  preview || workspace !== undefined

/** What a place's workspace is, beyond its name, read only when a rule asks. */
export interface InterceptPlaceFacts {
  workspaceKey?: string
  workflows?: readonly string[]
}

/** Where code is running, and who hears of each operation it intercepts. */
export interface InterceptionScope {
  place: InterceptPlace
  /** What was intercepted so far, in order; never what was intercepted on the live site. */
  readonly intercepted: InterceptedOperation[]
  /** Told of each, as it is intercepted, the live site's included. */
  record?(operation: InterceptedOperation): void
  /** The key and workflows of the place's workspace, for a rule (story 727). */
  facts?(): Promise<InterceptPlaceFacts>
  /** The site's own rule's answer here, where the site's config gives one. */
  siteRule?(): Promise<boolean>
  /** Told of a rule that threw or answered something other than true or false. */
  ruleFailed?(whose: string, what: string): void
  /** The visit's scratch store, for what `whenIntercepted` keeps in it (story 733). */
  scratch?: VisitScratchPort
  /** Everything wrapped is intercepted, and no rule is asked: an action being tried (story 728). */
  always?: true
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

/**
 * Runs code at the place it is, with a list of its own for what it intercepts: what runs once a
 * request is answered (story 772), which no page lists.
 */
export function unlistedInterception<T>(run: () => T, intercepted: InterceptedOperation[] = []): T {
  const scope = store.getStore()
  return scope ? store.run({ ...scope, intercepted }, run) : run()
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

/**
 * Adds what was intercepted elsewhere for this request, such as a workspace's process. On the
 * live site it is only told, never listed: the visitor is answered as if it had been performed.
 * A write a tried action does not wrap is not listed, since a preview would make it.
 */
export function recordIntercepted(operation: InterceptedOperation): void {
  if (scratch.getStore() !== 'unlisted') list(operation)
}

/** As `recordIntercepted`, for what is intercepted whether or not an action wraps it. */
export function listIntercepted(operation: InterceptedOperation): void {
  list(operation)
}

function list(operation: InterceptedOperation): void {
  const scope = store.getStore()
  if (!scope) return
  if (!isLivePlace(scope.place)) scope.intercepted.push(operation)
  scope.record?.(operation)
}

/** What a rule's answer was, in words, when it was not true or false. */
function answerWords(answer: unknown): string {
  if (answer === undefined) return 'nothing'
  if (
    typeof answer === 'object' &&
    answer !== null &&
    typeof (answer as Promise<unknown>).then === 'function'
  )
    return 'a promise'
  try {
    return JSON.stringify(answer) ?? String(answer)
  } catch {
    return String(answer)
  }
}

/**
 * Asks a rule, synchronously, what it answers at a place: one that throws or answers
 * something other than true or false intercepts, with what went wrong. Pure but for the rule.
 */
export function askInterceptRule(
  rule: unknown,
  place: InterceptRulePlace,
): { intercepts: boolean; failed?: string } {
  try {
    if (typeof rule !== 'function') return { intercepts: true, failed: 'is not a function' }
    const answer: unknown = rule(Object.freeze({ ...place }))
    if (typeof answer === 'boolean') return { intercepts: answer }
    if (answer instanceof Promise) answer.catch(() => {})
    return { intercepts: true, failed: `answered ${answerWords(answer)}, not true or false` }
  } catch (error) {
    return {
      intercepts: true,
      failed: `threw: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
}

/** The live site as a rule is told it: no preview, workspace, key or workflows. */
export const LIVE_RULE_PLACE: InterceptRulePlace = Object.freeze({ preview: false })

/** What a rule is told at a scope's place, its workspace's key and workflows read once asked. */
async function rulePlaceOf(scope: InterceptionScope): Promise<InterceptRulePlace> {
  const { preview, workspace } = scope.place
  if (workspace === undefined) return { preview }
  const facts = (await scope.facts?.()) ?? {}
  const workspaceKey = facts.workspaceKey ?? scope.place.workspaceKey
  return {
    preview,
    workspace,
    ...(workspaceKey !== undefined ? { workspaceKey } : {}),
    workflows: Object.freeze([...(facts.workflows ?? [])]),
  }
}

/**
 * Asks a rule at a scope's place; one that fails, or cannot be told of the workspace,
 * intercepts, and the scope is told.
 */
export async function interceptsAt(
  scope: InterceptionScope,
  rule: unknown,
  whose: string,
): Promise<boolean> {
  let place: InterceptRulePlace
  try {
    place = await rulePlaceOf(scope)
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error)
    scope.ruleFailed?.(whose, `could not be told of the workspace: ${why}`)
    return true
  }
  const asked = askInterceptRule(rule, place)
  if (asked.failed !== undefined) scope.ruleFailed?.(whose, asked.failed)
  return asked.intercepts
}

/** What a workspace's own process asks the node of the place it runs at (story 727). */
export type InterceptionAsk = 'facts' | 'site' | 'failed' | 'scratch'

/** Answers a process's question of the place it runs at, from the scope running now. */
export async function answerInterceptionAsk(
  asked: InterceptionAsk,
  args: readonly unknown[],
): Promise<unknown> {
  const scope = store.getStore()
  if (!scope) throw new Error('The request the workspace was asked for has ended.')
  if (asked === 'facts') return (await scope.facts?.()) ?? {}
  if (asked === 'site') return scope.siteRule ? scope.siteRule() : !isLivePlace(scope.place)
  if (asked === 'scratch') {
    const [call, given] = args as Parameters<VisitScratchPort>
    return portOf(scope)(call, given)
  }
  scope.ruleFailed?.(String(args[0]), String(args[1]))
  return null
}

/**
 * A scope for a workspace's own process, which holds no site config: the place's facts, the
 * site's rule and a rule's failure are asked of the node, by `ask`.
 */
export function askedInterceptionScope(
  place: InterceptPlace,
  intercepted: InterceptedOperation[],
  siteRule: boolean,
  ask: (asked: InterceptionAsk, args: unknown[]) => Promise<unknown>,
): InterceptionScope {
  let facts: Promise<InterceptPlaceFacts> | undefined
  return {
    place,
    intercepted,
    facts: () => {
      facts ??= ask('facts', []) as Promise<InterceptPlaceFacts>
      return facts
    },
    ...(siteRule
      ? {
          siteRule: () =>
            ask('site', []).then(
              (answer) => answer !== false,
              () => true,
            ),
        }
      : {}),
    scratch: (call, given) => ask('scratch', [call, given]),
    ruleFailed: (whose, what) => {
      ask('failed', [whose, what]).catch(() => {})
    },
  }
}

/** Kept on `globalThis` too: the rule of the wrapped action running now, for what it wraps. */
const RULE_KEY = Symbol.for('crombolo.action-intercept-rule')
if (!shared[RULE_KEY]) shared[RULE_KEY] = new AsyncLocalStorage<InterceptRule>()
const actionRule = shared[RULE_KEY] as AsyncLocalStorage<InterceptRule>

/**
 * Whether to intercept at a scope: the nearest rule wins, the operation's, then its action's,
 * then the site's, then the default, which never intercepts on the live site.
 */
async function intercepts(
  scope: InterceptionScope,
  own: { rule: unknown; whose: string } | undefined,
): Promise<boolean> {
  if (scope.always) return true
  if (own) return interceptsAt(scope, own.rule, own.whose)
  const ofAction = actionRule.getStore()
  if (ofAction) return interceptsAt(scope, ofAction, 'given to its action')
  if (scope.siteRule) return scope.siteRule()
  return !isLivePlace(scope.place)
}

/**
 * Whether an operation of Crombolo's own that no code wraps, such as keeping an entry (story
 * 743), is intercepted here: as one wrapped with no rule of its own would be.
 */
export async function interceptsHere(): Promise<boolean> {
  const scope = store.getStore()
  return scope !== undefined && intercepts(scope, undefined)
}

/**
 * The same outside an action's own code, for what is done in its place: the rule it was wrapped
 * with is asked, as it would be from inside it.
 */
export async function interceptsFor(action: unknown): Promise<boolean> {
  const scope = store.getStore()
  const rule = interceptRuleOf(action)
  return (
    scope !== undefined &&
    intercepts(scope, rule ? { rule, whose: 'given to its action' } : undefined)
  )
}

const NO_STORE: VisitScratchPort = async () => {
  throw new Error('There is no scratch store here.')
}
const portOf = (scope: InterceptionScope): VisitScratchPort => scope.scratch ?? NO_STORE

/** What `whenIntercepted` is told: where the operation was not performed, and the visit's scratch. */
export type InterceptablePlace = Readonly<InterceptPlace> & {
  /** Story 733: where it keeps what the operation would have made, for the rest of the visit. */
  readonly scratch: VisitScratch
}

interface InterceptableShared {
  /** What the page lists beside `does`: text, or an object shown as JSON. Never logged. */
  shows?: unknown
  /** Where this operation is intercepted, in place of its action's, the site's or the default. */
  interceptIn?: InterceptRule
}

/** The options of an action wrapped whole (story 727). */
export interface InterceptableActionOptions {
  /** Where its writes, and what it wraps, are intercepted, in place of the site's or the default. */
  interceptIn?: InterceptRule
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

/** `whenIntercepted` is required where `run` answers something, which alone gives the type. */
// biome-ignore lint/suspicious/noConfusingVoidType: an operation that answers nothing returns void
type OptionsFor<R> = [R] extends [void]
  ? [options?: InterceptableOptions<NoInfer<R>>]
  : [options: InterceptableAnswering<NoInfer<R>>]

/**
 * Kept on `globalThis` too: set while a wrapped action runs where it is intercepted, `ruled`
 * by its rule, which may be on the live site, or `true` for a call a workspace's process made.
 * `unlisted` is an action being tried, wrapped or not (story 728).
 */
const SCRATCH_KEY = Symbol.for('crombolo.scratch-scope')
type ScratchMark = true | 'ruled' | 'unlisted'
if (!shared[SCRATCH_KEY]) shared[SCRATCH_KEY] = new AsyncLocalStorage<ScratchMark>()
const scratch = shared[SCRATCH_KEY] as AsyncLocalStorage<ScratchMark>

/** Whether the code running now is a wrapped action where it is intercepted, whose writes are scratch. */
export function inScratch(): boolean {
  const marked = scratch.getStore()
  if (marked === 'ruled' || marked === 'unlisted') return store.getStore() !== undefined
  return marked === true && !isLivePlace(store.getStore()?.place ?? LIVE_PLACE)
}

/** Runs code as a wrapped action's: a call a workspace's process made from inside one. */
export function scratchScope<T>(run: () => T): T {
  return scratch.run(true, run)
}

/**
 * Runs an action being tried (story 728): whatever it writes through `site()` is scratch, and
 * what it does not wrap is not listed as intercepted.
 */
export function triedScope<T>(run: () => T): T {
  return scratch.run('unlisted', run)
}

/** Marks an action wrapped whole, for the tools that list them. */
const WRAPPED = Symbol.for('crombolo.interceptable-action')

/** Whether an action was wrapped whole in `interceptable`. */
export function isInterceptableAction(action: unknown): boolean {
  return typeof action === 'function' && (action as { [WRAPPED]?: true })[WRAPPED] === true
}

/** The rule an action was wrapped with, if it was given one (story 727). */
export function interceptRuleOf(action: unknown): InterceptRule | undefined {
  if (!isInterceptableAction(action)) return undefined
  return (action as { [RULE]?: InterceptRule })[RULE]
}

const RULE = Symbol.for('crombolo.interceptable-action-rule')

// biome-ignore lint/suspicious/noExplicitAny: an action of any form, any context
type AnyAction = (formData: FormData, context: any) => any

/**
 * An action whose writes through `site()` are kept in the scratch store anywhere but the live
 * site, for the tester's visit alone. On the live site it is the action, unchanged.
 * `options.interceptIn` replaces where, for it and for what it wraps.
 */
export function interceptable<A extends AnyAction>(
  action: A,
  options?: InterceptableActionOptions,
): A
/**
 * Performs `run` on the live site and answers what it does. Anywhere else, in a workspace or
 * a preview, `run` is not called: `does` is listed with what `options.shows`, and the answer
 * is `options.whenIntercepted({ preview, workspace, scratch })`. `options.interceptIn` replaces where.
 * Outside a request or a job, it performs.
 */
export function interceptable<T>(
  does: string,
  run: () => T,
  ...options: OptionsFor<Awaited<T>>
): Promise<Awaited<T>>
export function interceptable(
  does: string | AnyAction,
  run?: (() => unknown) | InterceptableActionOptions,
  options?: InterceptableOptions<unknown>,
): unknown {
  if (typeof does === 'function') return wrapAction(does, run as InterceptableActionOptions)
  return operation(does, run as () => unknown, options)
}

/** What a wrapped action was made from, so wrapping it again with a rule wraps the original. */
const ORIGINAL = Symbol.for('crombolo.interceptable-action-original')

/** The action `interceptable` was given, or the action itself where it is not wrapped. */
export const originalAction = (action: unknown): unknown =>
  (typeof action === 'function' && (action as { [ORIGINAL]?: unknown })[ORIGINAL]) || action

function wrapAction<A extends AnyAction>(given: A, options?: InterceptableActionOptions): A {
  const rule = options?.interceptIn
  const has = rule !== undefined
  if (isInterceptableAction(given) && !has) return given
  const action = originalAction(given) as A
  const wrapped = function (this: unknown, formData: FormData, context: unknown) {
    const scope = store.getStore()
    const call = () =>
      has
        ? actionRule.run(rule, () => action.call(this, formData, context))
        : action.call(this, formData, context)
    const go = (intercept: boolean) => (intercept ? scratch.run('ruled', call) : call())
    if (!scope) return call()
    if (!has && !scope.siteRule) return go(!isLivePlace(scope.place))
    return intercepts(scope, has ? { rule, whose: 'given to its action' } : undefined).then(go)
  }
  Object.defineProperty(wrapped, 'name', { value: action.name })
  Object.defineProperty(wrapped, WRAPPED, { value: true })
  Object.defineProperty(wrapped, ORIGINAL, { value: action })
  if (has) Object.defineProperty(wrapped, RULE, { value: rule })
  return wrapped as A
}

async function operation<T>(
  does: string,
  run: () => T,
  options: InterceptableOptions<Awaited<T>> | undefined,
): Promise<Awaited<T>> {
  if (typeof does !== 'string' || does.trim() === '')
    throw new TypeError('interceptable() is given what the operation does, as words.')
  if (typeof run !== 'function')
    throw new TypeError(`interceptable("${does}") is given the operation to run, as a function.`)
  const scope = store.getStore()
  if (!scope) return await run()
  const place = scope.place
  const own =
    options?.interceptIn !== undefined
      ? { rule: options.interceptIn, whose: `given to "${does}"` }
      : undefined
  if (!(await intercepts(scope, own))) return await run()
  const shows = showsText(options?.shows)
  list({ does, ...(shows !== undefined ? { shows } : {}) })
  const stand = options?.whenIntercepted
  return (
    stand
      ? await stand({
          preview: place.preview,
          workspace: place.workspace,
          scratch: visitScratch(portOf(scope)),
        })
      : undefined
  ) as Awaited<T>
}
