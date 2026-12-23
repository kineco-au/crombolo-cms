/**
 * Story 767: the routes a site keeps under `components/routes/`, read with each snapshot of the
 * components, and every address the site answers as the back office, the command line and a
 * save's question say it. docs/rendering.md, "Route handlers".
 */
import { existsSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import {
  ROUTE_METHODS,
  ROUTES_DIR,
  type RouteMethod,
  type RouteOptions,
  type SiteRoute,
} from '@crombolo/common'
import { type GenerationRoutes, loadRoutes, modulesIn } from '@crombolo/render'
import type { ServerBundle } from './bundles.ts'
import type { CromboloConfig } from './config.ts'
import { type DeclaredRoute, routeMatcher, SITE_ROUTE_OWNER, siteRouteProblems } from './routes.ts'

/** Story 768 takes these away: the routes a config still lists. */
export const configRoutes = (config: Pick<CromboloConfig, 'routes'>): DeclaredRoute[] =>
  (config.routes ?? []).map((route) => ({ route: route as SiteRoute, owner: SITE_ROUTE_OWNER }))

/** The site routes a bundle declares, as they are checked and listed. */
export const bundleSiteRoutes = (bundle: Pick<ServerBundle, 'id' | 'routes'>): DeclaredRoute[] =>
  (bundle.routes ?? [])
    .filter((route) => route?.options && route.options.audience !== 'backoffice')
    .map((route) => ({ route: route as DeclaredRoute['route'], owner: `the bundle ${bundle.id}` }))

/** What answers beside the site's own route modules. */
export const routesBeside = (
  config: Pick<CromboloConfig, 'routes' | 'bundles'>,
): DeclaredRoute[] => [...configRoutes(config), ...config.bundles.flatMap(bundleSiteRoutes)]

/** Routes loaded from the components, as the route table has them. */
const declared = (loaded: GenerationRoutes): DeclaredRoute[] =>
  loaded.routes.map(({ route, file, name }) => ({ route, owner: SITE_ROUTE_OWNER, file, name }))

/** A tree's routes, and everything that stops them being served beside the others. */
export interface CheckedRoutes {
  routes: DeclaredRoute[]
  problems: string[]
  warnings: string[]
  loaded: GenerationRoutes
}

/** Loads the routes under `<dir>/routes/` and checks them against the others' paths. */
export async function checkRoutes(
  dir: string,
  beside: readonly DeclaredRoute[],
  backOfficePath: string,
): Promise<CheckedRoutes> {
  const loaded = await loadRoutes(dir)
  const routes = declared(loaded)
  return {
    routes,
    loaded,
    warnings: loaded.warnings,
    problems: [
      ...loaded.problems,
      // With no routes there is nothing of the site's to refuse a snapshot for.
      ...(routes.length > 0 ? siteRouteProblems([...beside, ...routes], backOfficePath) : []),
    ],
  }
}

/** Each generation's routes, loaded as its views are taken, as `actionGenerations` has its actions. */
export function routeGenerations(options: {
  warn: (message: string) => void
  error: (message: string) => void
  backOfficePath: string
  /** The others' routes now: extensions come and go as the site runs. */
  beside: () => readonly DeclaredRoute[]
}) {
  const byDir = new Map<string, CheckedRoutes>()
  const warned = new Set<string>()
  const read = (dir: string) => checkRoutes(dir, options.beside(), options.backOfficePath)
  return {
    /** The views snapshot's check: what stops this generation's routes serving. */
    async check({ dir }: { dir: string }): Promise<string[]> {
      const found = await read(dir)
      for (const warning of found.warnings)
        if (!warned.has(warning)) {
          warned.add(warning)
          options.warn(warning)
        }
      if (found.problems.length === 0 && !byDir.has(dir)) byDir.set(dir, found)
      return found.problems
    },
    /** A tree's routes and what is wrong with them, for a save not made yet. */
    read,
    /** The routes of the generation in this directory, the same list each time. */
    of: (dir: string | undefined): readonly DeclaredRoute[] | undefined =>
      dir === undefined ? undefined : byDir.get(dir)?.routes,
    /** Calls `dispose()` of each module of a generation no longer served. */
    async retire(dir: string): Promise<void> {
      await byDir.get(dir)?.loaded.dispose(options.error)
    },
  }
}

const serving = new WeakMap<object, () => readonly DeclaredRoute[]>()

/** Names what a running server answers with, for the checks that are given its config. */
export function servesRoutes(config: object, now: () => readonly DeclaredRoute[]): void {
  serving.set(config, now)
}

/** The site's own route modules' routes: the running server's, or as its files have them. */
export async function siteRoutesNow(
  config: Pick<CromboloConfig, 'componentsDir'>,
): Promise<readonly DeclaredRoute[]> {
  return serving.get(config)?.() ?? declared(await loadRoutes(config.componentsDir))
}

const UNSAFE: readonly RouteMethod[] = ['POST', 'PUT', 'PATCH', 'DELETE']

/** A protection a route turns off, as its row says it and as a sentence about its address. */
const PROTECTIONS: ReadonlyArray<{
  off(route: SiteRoute): boolean
  words: string
  says: string
}> = [
  {
    // It guards only what changes something.
    off: ({ options, handlers }) =>
      options.csrf === false && UNSAFE.some((method) => handlers[method] !== undefined),
    words: 'Takes posts from other sites',
    says: 'takes posts from other sites',
  },
  {
    off: ({ options }) => options.rateLimit === false,
    words: 'No rate limit',
    says: 'has no rate limit',
  },
  {
    off: ({ options }) => options.cors === true,
    words: 'Answers other origins',
    says: 'answers other origins',
  },
]

/** Who may call a route, in words. */
const callersOf = ({ members }: RouteOptions): string =>
  !members ? 'Anyone' : members === true ? 'Members' : members.groups.join(', ')

/** A published page a route answers in place of. */
export interface HiddenPage {
  key: string
  name: string
  url: string
}

/** One address the site answers. */
export interface ListedRoute {
  address: string
  methods: string[]
  /** "Anyone", "Members", or the groups by name. */
  callers: string
  /** What is turned off, in words. */
  off: string[]
  from:
    | { kind: 'site'; module: string; name: string }
    | { kind: 'config' }
    | { kind: 'extension'; name: string }
  hides: HiddenPage[]
}

/** A route module, with the addresses it answers. */
export interface RouteModule {
  /** Its path under `components/routes/`. */
  path: string
  folder: string
  name: string
  routes: ListedRoute[]
}

const PREFIX = `components/${ROUTES_DIR}/`

/** The published pages each route answers in place of. */
export function pagesHidden(
  entries: readonly DeclaredRoute[],
  pages: ReadonlyMap<string, { key: string; name: string }>,
): Map<SiteRoute, HiddenPage[]> {
  const match = routeMatcher(entries)
  const out = new Map<SiteRoute, HiddenPage[]>()
  // Most routes are fixed words, found by address; the pages are read through for the rest alone.
  const open = entries.filter(({ route }) => /[:*({\\]/.test(route.path))
  const starts = open.map(({ route }) => route.path.replace(/[:*({\\].*$/s, '').replace(/\/$/, ''))
  const urls = new Set(entries.map(({ route }) => route.path).filter((path) => pages.has(path)))
  if (open.length > 0)
    for (const url of pages.keys()) if (starts.some((start) => url.startsWith(start))) urls.add(url)
  for (const url of urls) {
    const found = match(url)
    const page = pages.get(url)
    if (!found || !page) continue
    const list = out.get(found.entry.route) ?? []
    list.push({ key: page.key, name: page.name, url })
    out.set(found.entry.route, list)
  }
  return out
}

/** Every address the site answers, in order of address. */
export function listedRoutes(
  entries: readonly DeclaredRoute[],
  options: {
    /** An extension's name, by its id. */
    nameOf?: (id: string) => string | undefined
    hidden?: ReadonlyMap<SiteRoute, HiddenPage[]>
  } = {},
): ListedRoute[] {
  return entries
    .map(({ route, owner, file, name }): ListedRoute => {
      const extension = /^the bundle (.+)$/.exec(owner)?.[1]
      return {
        address: route.path,
        methods: ROUTE_METHODS.filter((method) => route.handlers[method] !== undefined),
        callers: callersOf(route.options),
        off: PROTECTIONS.filter(({ off }) => off(route)).map(({ words }) => words),
        from:
          extension !== undefined
            ? { kind: 'extension', name: options.nameOf?.(extension) ?? extension }
            : file
              ? { kind: 'site', module: file.slice(PREFIX.length), name: name as string }
              : { kind: 'config' },
        hides: options.hidden?.get(route) ?? [],
      }
    })
    .sort((a, b) => (a.address < b.address ? -1 : a.address > b.address ? 1 : 0))
}

/** The modules at these paths under `components/routes/`, each with the routes it has of those listed. */
export const routeModulesOf = (
  paths: readonly string[],
  listed: readonly ListedRoute[],
): RouteModule[] =>
  [...paths].sort().map((path) => ({
    path,
    folder: path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '',
    name: path.split('/').pop() as string,
    routes: listed.filter(({ from }) => from.kind === 'site' && from.module === path),
  }))

/** Main's route modules, by their path under `components/routes/`, or those of another folder. */
export function routeModulePaths(componentsDir: string, top: string = ROUTES_DIR): string[] {
  const root = join(componentsDir, top)
  return existsSync(root)
    ? modulesIn(root).map((file) => relative(root, file).split(sep).join('/'))
    : []
}

/** What a save would turn off or hide: an address, and what is true of it once saved. */
export interface RouteAsk {
  address: string
  says: string
}

/** How many pages a question names before it counts the rest. */
const NAMED = 3

/** What a change to the site's routes asks before it is saved, beside how they are now. Pure. */
export function routeAsks(
  before: readonly DeclaredRoute[],
  after: readonly DeclaredRoute[],
  pages: ReadonlyMap<string, { key: string; name: string }>,
): RouteAsk[] {
  const was = pagesHidden(before, pages)
  const already = new Set([...was.values()].flat().map(({ url }) => url))
  const now = pagesHidden(after, pages)
  return after.flatMap(({ route, file, name }) => {
    if (!file) return []
    const address = route.path
    const same = before.find((one) => one.file && one.route.path === address)
    const named = before.find((one) => one.file === file && one.name === name)
    const asks = PROTECTIONS.filter(({ off }) => off(route) && !(same && off(same.route))).map(
      ({ says }) => ({ address, says }),
    )
    if (!route.options.members && (same ?? named)?.route.options.members)
      asks.push({ address, says: 'may be called by anyone' })
    const hides = (now.get(route) ?? []).filter(({ url }) => !already.has(url))
    if (hides.length > 0) {
      const names = hides.slice(0, NAMED).map((page) => page.name)
      const more = hides.length - names.length
      asks.push({
        address,
        says: `hides the ${hides.length === 1 ? 'page' : 'pages'} ${names.join(', ')}${more > 0 ? ` and ${more} more` : ''}`,
      })
    }
    return asks
  })
}

/** What a new route module starts as, from the back office and the command line alike. */
export const routeScaffold = (path = 'hello'): string => {
  const words = path.replace(/\.[jt]sx?$/, '').replace(/^api\//, '')
  return `import { ok, route } from '@crombolo/crombolo/routes'

export const get = route('/api/${words}', {
  GET: () => ok({ hello: 'world' }),
})
`
}
