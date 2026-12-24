/**
 * Story 771: what a merge does to the site's middleware, in words: one added, taken away or
 * changed, the order they run in, and what is off live and stays so. docs/workspaces.md,
 * "Its middleware".
 */
import {
  type Matcher,
  MIDDLEWARE_STAGES,
  type MiddlewareChain,
  type MiddlewareStage,
} from '@crombolo/common'
import type { LoadedMiddleware } from '@crombolo/render'
import { matches } from './middleware.ts'
import { listsComponents } from './site-middleware.ts'

/** One middleware a merge adds, takes away or changes, or the order of a stage. */
export interface MiddlewareChange {
  /** Its name after the merge, or as it was where the merge takes it away; "Order" for a stage's. */
  name: string
  change: 'added' | 'removed' | 'changed' | 'order'
  stage: MiddlewareStage
  /** "Request, /shop/:path*, was every page", or the names of a stage in their new order. */
  says: string
  /** What a row warns of: "Runs on every page", "Not run", "Stays off". */
  badges: string[]
}

const STAGE_WORDS: Record<MiddlewareStage, string> = {
  request: 'Request',
  route: 'Route',
  page: 'Page',
}

const listOf = (matcher: Matcher | Matcher[] | undefined): Matcher[] =>
  matcher === undefined ? [] : Array.isArray(matcher) ? matcher : [matcher]

/** Addresses of every shape, which only a matcher for every page selects all of. */
const ANY_PAGES = ['/', '/a', '/a/b', '/a/b/c-d/e', '/a.html', '/1/2024', '/zz-top/x_y']

/** Whether a middleware runs for every page there is, whatever the request carries. */
export function runsEverywhere(matcher: Matcher | Matcher[] | undefined): boolean {
  if (matcher === undefined) return true
  const always = listOf(matcher).filter(
    (one) => typeof one === 'string' || !(one.has?.length || one.missing?.length),
  )
  return ANY_PAGES.every((path) => {
    const url = new URL(path, 'http://site')
    return always.length > 0 && matches(always, new Request(url), url)
  })
}

const pagesOf = (matcher: Matcher | Matcher[] | undefined): string =>
  runsEverywhere(matcher)
    ? 'every page'
    : listOf(matcher)
        .map((one) => (typeof one === 'string' ? one : one.source))
        .join(', ')

const sameMatcher = (a: LoadedMiddleware, b: LoadedMiddleware) =>
  JSON.stringify(listOf(a.middleware.matcher)) === JSON.stringify(listOf(b.middleware.matcher))

/** Each one after a merge with what it was before: by its name, else by its place under a new one. */
function pairs(before: readonly LoadedMiddleware[], after: readonly LoadedMiddleware[]) {
  const named = (list: readonly LoadedMiddleware[], name: string) =>
    list.find(({ middleware }) => middleware.name === name)
  const found = new Map<LoadedMiddleware, LoadedMiddleware>()
  for (const one of after) {
    const was =
      named(before, one.middleware.name) ??
      before.find(
        (old) =>
          old.file === one.file &&
          old.exported === one.exported &&
          !named(after, old.middleware.name),
      )
    if (was) found.set(one, was)
  }
  return found
}

/** What a merge changes of the site's middleware, taken away first and the order last. */
export function middlewareChanges(options: {
  before: readonly LoadedMiddleware[]
  after: readonly LoadedMiddleware[]
  /** Those of `after` that are off live, and stay so. */
  off: ReadonlySet<LoadedMiddleware>
  /** Those of them the workspace runs itself, which are said to stay off though nothing of them changes. */
  tried: ReadonlySet<LoadedMiddleware>
  /** The files the merge writes, by path. */
  written: ReadonlySet<string>
  chain: MiddlewareChain<never, never, never> | undefined
  /** `CROMBOLO_COMPONENT_MIDDLEWARE`. */
  on: boolean
}): MiddlewareChange[] {
  const { before, after, off, tried, written, chain, on } = options
  const was = pairs(before, after)
  const kept = new Set(was.values())
  const removed = before
    .filter((one) => !kept.has(one))
    .map(
      ({ middleware: { name, stage } }): MiddlewareChange => ({
        name,
        change: 'removed',
        stage,
        says: STAGE_WORDS[stage],
        badges: [],
      }),
    )
  const rows = after.flatMap((one): MiddlewareChange[] => {
    const old = was.get(one)
    const { name, stage, matcher } = one.middleware
    const everywhere = runsEverywhere(matcher)
    const moved = old !== undefined && old.middleware.stage !== stage
    const rematched = old !== undefined && !sameMatcher(old, one)
    const renamed = old !== undefined && old.middleware.name !== name
    const staysOff = off.has(one) && (written.has(one.file) || tried.has(one))
    if (old && !moved && !rematched && !renamed && !staysOff) return []
    const words = [STAGE_WORDS[stage]]
    if (!everywhere) words.push(pagesOf(matcher))
    const before = [
      ...(renamed ? [old.middleware.name] : []),
      ...(moved ? [STAGE_WORDS[old.middleware.stage]] : []),
      ...(rematched && pagesOf(old.middleware.matcher) !== pagesOf(matcher)
        ? [pagesOf(old.middleware.matcher)]
        : []),
    ]
    if (before.length > 0) words.push(`was ${before.join(', ')}`)
    else if (rematched) words.push('on other conditions')
    const runs = listsComponents(chain, stage) && on
    return [
      {
        name,
        change: old ? 'changed' : 'added',
        stage,
        says: words.join(', '),
        badges: [
          ...(everywhere && (!old || moved || rematched) ? ['Runs on every page'] : []),
          ...(runs ? [] : ['Not run']),
          ...(off.has(one) ? ['Stays off'] : []),
        ],
      },
    ]
  })
  const orders = MIDDLEWARE_STAGES.flatMap((stage): MiddlewareChange[] => {
    const now = after.filter(({ middleware }) => middleware.stage === stage)
    const then = now.flatMap((one) => {
      const old = was.get(one)
      return old?.middleware.stage === stage ? [before.indexOf(old)] : []
    })
    if (then.every((place, n) => n === 0 || (then[n - 1] as number) < place)) return []
    return [
      {
        name: 'Order',
        change: 'order',
        stage,
        says: `${STAGE_WORDS[stage]}: ${now.map(({ middleware }) => middleware.name).join(', ')}`,
        badges: [],
      },
    ]
  })
  return [...removed, ...rows, ...orders]
}
