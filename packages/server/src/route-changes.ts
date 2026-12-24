/**
 * Story 769: what a merge does to the addresses the site answers, in words, and which of the
 * site's files may still call one it takes away. docs/workspaces.md, "Its routes".
 */
import { compareRoutePaths, routePath } from './route-paths.ts'
import type { DeclaredRoute } from './routes.ts'
import { listedRoutes, routeAsks } from './site-routes.ts'

/** One address a merge adds, takes away or changes. */
export interface RouteChange {
  address: string
  change: 'added' | 'removed' | 'changed'
  /** As it is after the merge, or as it was where the merge takes it away. */
  methods: string[]
  callers: string
  /** How it was, where either changed. */
  was?: { methods: string[]; callers: string }
  /** Each protection the merge turns off, as the address's row says it. */
  off: string[]
  /** The same as sentences about the address, as saving it asks. */
  says: string[]
  /** The files that may still call an address nothing will answer. */
  files: string[]
  /** The item to accept, for an address nothing will answer. */
  accept?: string
}

/** The item a merge is stopped by until an address nothing will answer is accepted. */
export const lostItem = (address: string) => `route-removed:${address}`

/** Said of a route members alone could call. */
const ANYONE = 'may be called by anyone'

const NOWHERE: ReadonlyMap<string, { key: string; name: string }> = new Map()

/** A path whatever its parameters are called. */
const nameless = (path: string) => path.replace(/:[\p{L}_$][\p{L}\p{N}_$]*/gu, ':')

/** The files, by path, whose text holds an address, or for one with parameters, what it starts with. */
export function filesCalling(files: ReadonlyMap<string, string>, address: string): string[] {
  const { fixed } = routePath(address)
  if (fixed.replaceAll('/', '') === '') return []
  const escaped = fixed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const found = new RegExp(`(?<![\\w-])${escaped}${fixed === address ? '(?![\\w/-])' : ''}`)
  return [...files]
    .filter(([, text]) => found.test(text))
    .map(([path]) => path)
    .sort()
}

/** Whether another of these answers everything a path did. */
const answersFor = (path: string, others: readonly DeclaredRoute[]) =>
  others.some(({ route }) =>
    ['same', 'first'].includes(compareRoutePaths(routePath(path), routePath(route.path))),
  )

/**
 * The addresses taken away between two sets of the site's own routes that nothing answers any
 * more, `beside` being what its extensions answer.
 */
export const addressesLost = (
  before: readonly DeclaredRoute[],
  after: readonly DeclaredRoute[],
  beside: readonly DeclaredRoute[],
): string[] =>
  before
    .filter(({ route }) => !answersFor(route.path, [...after, ...beside]))
    .map(({ route }) => route.path)
    .sort()

/**
 * What a merge changes of the site's own routes, taken away first; one whose code alone
 * changes is a file like any other. `files` are the site's as the merge leaves them.
 */
export function routeChanges(
  before: readonly DeclaredRoute[],
  after: readonly DeclaredRoute[],
  beside: readonly DeclaredRoute[],
  files: ReadonlyMap<string, string>,
): RouteChange[] {
  const was = new Map(listedRoutes(before).map((one) => [nameless(one.address), one]))
  const now = new Map(listedRoutes(after).map((one) => [nameless(one.address), one]))
  const asks = routeAsks(before, after, NOWHERE)
  const lost = new Set(addressesLost(before, after, beside))
  const removed = [...was]
    .filter(([key]) => !now.has(key))
    .map(
      ([, { address, methods, callers }]): RouteChange => ({
        address,
        change: 'removed',
        methods,
        callers,
        off: [],
        says: [],
        files: lost.has(address) ? filesCalling(files, address) : [],
        ...(lost.has(address) ? { accept: lostItem(address) } : {}),
      }),
    )
  const kept = [...now].flatMap(([key, one]): RouteChange[] => {
    const old = was.get(key)
    const { address, methods, callers } = one
    const says = asks.filter((ask) => ask.address === address).map((ask) => ask.says)
    const off = one.off.filter((words) => !old?.off.includes(words))
    if (says.includes(ANYONE)) off.push('May be called by anyone')
    const differs =
      old !== undefined && (old.methods.join() !== methods.join() || old.callers !== callers)
    if (old && !differs && off.length === 0) return []
    return [
      {
        address,
        change: old ? 'changed' : 'added',
        methods,
        callers,
        ...(differs ? { was: { methods: old.methods, callers: old.callers } } : {}),
        off,
        says,
        files: [],
      },
    ]
  })
  return [...removed, ...kept]
}

/** "Nothing will answer /api/records. records-list.tsx may still call it." */
export function lostWords(address: string, files: readonly string[]): string {
  const names = files.map((file) => file.split('/').pop() as string)
  const named =
    names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
  return `Nothing will answer ${address}.${named ? ` ${named} may still call it.` : ''}`
}
