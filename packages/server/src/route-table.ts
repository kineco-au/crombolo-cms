/**
 * Story 543: routes declared as tables. Each route names its method, its path and, when it
 * may write, its lock class: `content`, refused on a site whose content is locked, or
 * `allowed`. A table is matched in order, first answer wins, so a route that answers
 * `undefined` lets the ones after it try, as the if-chains it replaces did.
 *
 * A path is literal segments, `:name` for one segment and a trailing `*name` for the rest
 * (possibly empty). `mount` hands a prefix to another table, whose routes carry their own
 * classes. docs/development.md, "Route tables".
 */

/** What a write is on a site whose content is locked (story 388). */
export type Lock = 'content' | 'allowed'

export type Method = 'GET' | 'HEAD' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
export type WriteMethod = Exclude<Method, 'GET' | 'HEAD'>

export type Params = Record<string, string>

type Answer = Response | undefined | Promise<Response | undefined>

export interface Route<C> {
  /** `*` for any method; such a route may write, so it carries a class. */
  method: Method | '*'
  path: string
  lock?: Lock
  handle(context: C, params: Params): Answer
}

interface Mount<C> {
  prefix: string
  table: RouteTable<C>
}

type Entry<C> = Route<C> | Mount<C>

const isMount = <C>(entry: Entry<C>): entry is Mount<C> => 'table' in entry

/** A route that only reads: GET, and HEAD with it. */
export const read = <C>(path: string, handle: Route<C>['handle']): Route<C> => ({
  method: 'GET',
  path,
  handle,
})

/** A route that writes, with what it is on a locked site. */
export const write = <C>(
  method: WriteMethod,
  path: string,
  lock: Lock,
  handle: Route<C>['handle'],
): Route<C> => ({ method, path, lock, handle })

/** A route answering every method, which decides itself; it may write, so it has a class. */
export const any = <C>(path: string, lock: Lock, handle: Route<C>['handle']): Route<C> => ({
  method: '*',
  path,
  lock,
  handle,
})

/** Hands everything under `prefix` (`''` for all) to another table. */
export const mount = <C>(prefix: string, table: RouteTable<C>): Mount<C> => ({ prefix, table })

const split = (path: string) => path.split('/').filter((part) => part !== '')

/** The params `pattern` takes from `path`, or undefined when it doesn't match. Pure. */
export function matchPath(pattern: string, path: string): Params | undefined {
  const want = split(pattern)
  const have = split(path)
  const params: Params = {}
  for (const [i, part] of want.entries()) {
    if (part.startsWith('*')) {
      params[part.slice(1) || 'rest'] = have.slice(i).join('/')
      return params
    }
    const at = have[i]
    if (at === undefined) return undefined
    if (part.startsWith(':')) {
      try {
        params[part.slice(1)] = decodeURIComponent(at)
      } catch {
        return undefined
      }
    } else if (part !== at) return undefined
  }
  return have.length === want.length ? params : undefined
}

const methodMatches = (route: Method | '*', method: string) =>
  route === '*' || route === method || (route === 'GET' && method === 'HEAD')

/** Whether a request with this method may change something. */
export const writes = (method: string) => method !== 'GET' && method !== 'HEAD'

/**
 * Checked before a matched route runs: an answer refuses it. Given the route's class, which
 * is `undefined` for a read.
 */
export type Gate = (
  lock: Lock | undefined,
  request: Request,
) => Response | undefined | Promise<Response | undefined>

export interface RouteTable<C> {
  readonly entries: readonly Entry<C>[]
  /**
   * Answers `path` (below the table's own prefix), or undefined when no route does. `gate`
   * is asked before each matched route that the request may write through.
   */
  handle(request: Request, path: string, context: C, gate?: Gate): Promise<Response | undefined>
}

export function routeTable<C>(entries: readonly Entry<C>[]): RouteTable<C> {
  return {
    entries,
    async handle(request, path, context, gate) {
      for (const entry of entries) {
        if (isMount(entry)) {
          const rest = underPrefix(entry.prefix, path)
          if (rest === undefined) continue
          const answer = await entry.table.handle(request, rest, context, gate)
          if (answer) return answer
          continue
        }
        if (!methodMatches(entry.method, request.method)) continue
        const params = matchPath(entry.path, path)
        if (!params) continue
        if (gate && writes(request.method)) {
          const refused = await gate(entry.lock, request)
          if (refused) return refused
        }
        const answer = await entry.handle(context, params)
        if (answer) return answer
      }
      return undefined
    },
  }
}

/** `path` below `prefix`, or undefined when it isn't under it. Pure. */
function underPrefix(prefix: string, path: string): string | undefined {
  const want = split(prefix)
  const have = split(path)
  if (want.some((part, i) => have[i] !== part)) return undefined
  return have.slice(want.length).join('/')
}

/** Every route a table holds, mounts followed, with its full path, for the tests and docs. */
export function listRoutes<C>(
  table: RouteTable<C>,
  prefix = '',
): Array<{ method: Method | '*'; path: string; lock?: Lock }> {
  return table.entries.flatMap((entry) =>
    isMount(entry)
      ? listRoutes(entry.table, join(prefix, entry.prefix))
      : [{ method: entry.method, path: join(prefix, entry.path), lock: entry.lock }],
  )
}

const join = (a: string, b: string) => [...split(a), ...split(b)].join('/')

/** The gate for a site that may be locked: a `content` write is refused while it is. */
export const lockGate =
  (locked: () => boolean, refusal: () => Response): Gate =>
  (lock) =>
    lock === 'content' && locked() ? refusal() : undefined
