/**
 * The routes the site and its bundles declare: what stops a set of them being mounted, and which
 * answers a path. `routes.ts` answers them. docs/rendering.md, "Route handlers".
 */
import type { SiteRoute } from '@crombolo/common'
import { isSitePath } from './middleware.ts'
import { compareRoutePaths, mostExactFirst, routePath } from './route-paths.ts'
import type { RouteMember } from './routes.ts'

/** Who the site's own routes are declared by; a bundle's say its id. */
export const SITE_ROUTE_OWNER = 'the site'

export interface DeclaredRoute {
  route: SiteRoute
  /** Who declared it, for errors and logs: the site, or a bundle by id. */
  owner: string
  /** The file it is kept in and the name it is exported by, for one under `components/routes/`. */
  file?: string
  name?: string
  extra?: (caller: { member?: RouteMember; via: 'cookie' | 'token' }) => Record<string, unknown>
}

/** Every reason a set of site routes cannot be mounted: reserved paths, and two routes that clash. */
export function siteRouteProblems(
  routes: readonly DeclaredRoute[],
  backOfficePath: string,
): string[] {
  const problems: string[] = []
  const seen = new Map<string, DeclaredRoute>()
  const read: Array<{ entry: DeclaredRoute; path: ReturnType<typeof routePath> }> = []
  for (const entry of routes) {
    const { route } = entry
    const said = entry.file ?? entry.owner
    if (!route.path.startsWith('/') || route.path.startsWith('//'))
      problems.push(`${said}: the route "${route.path}" must be a path starting with /.`)
    else if (!isSitePath(route.path.replace(/[:*(].*$/, ''), backOfficePath))
      problems.push(
        `${said}: the route "${route.path}" is under one of crombolo's own paths (/umbraco, /crombolo, /media or the back office).`,
      )
    try {
      new URLPattern({ pathname: route.path })
    } catch {
      problems.push(`${said}: "${route.path}" is not a path pattern.`)
      continue
    }
    const key = routeKey(route.path)
    const other = seen.get(key)
    if (other) {
      problems.push(
        entry.file && entry.file === other.file
          ? `${entry.file}: "${other.name}" and "${entry.name}" both claim the route "${route.path}".`
          : `${said} and ${other.file ?? other.owner} both claim the route "${route.path}".`,
      )
      continue
    }
    seen.set(key, entry)
    const path = routePath(route.path)
    // Two that a config or extensions list keep the order they are listed in.
    for (const one of read) {
      if (!entry.file && !one.entry.file) continue
      const stand = compareRoutePaths(one.path, path)
      if (stand === 'same')
        problems.push(
          `${said} and ${one.entry.file ?? one.entry.owner} both claim the route "${route.path}".`,
        )
      else if (stand === 'neither')
        problems.push(
          `${said}: "${route.path}" and "${one.path.path}" (${one.entry.file ?? one.entry.owner}) can match the same address, and neither is more exact. Change one of the paths.`,
        )
    }
    read.push({ entry, path })
  }
  return problems
}

/** What a path is, whatever its parameters are called. */
export const routeKey = (path: string) =>
  path.toLowerCase().replace(/:[\p{L}_$][\p{L}\p{N}_$]*/gu, ':')

/** Which of these routes answers a path, the most exact first, and its params. */
export function routeMatcher(entries: readonly DeclaredRoute[]) {
  const compiled = mostExactFirst(entries).map((entry) => ({
    ...entry,
    pattern: new URLPattern({ pathname: entry.route.path }),
  }))
  return (pathname: string) => {
    for (const entry of compiled) {
      const found = entry.pattern.exec({ pathname })
      if (found)
        return {
          entry,
          params: Object.fromEntries(
            Object.entries(found.pathname.groups).filter(
              (pair): pair is [string, string] =>
                typeof pair[1] === 'string' && !/^\d+$/.test(pair[0]),
            ),
          ),
        }
    }
    return undefined
  }
}
