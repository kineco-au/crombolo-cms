/**
 * Story 767: the addresses a site answers, for the command line, which runs no server: its own
 * route modules' as its files have them, and its extensions', each granted one started and asked.
 */
import { loadRoutes } from '@crombolo/render'
import type { CromboloConfig } from './config.ts'
import { askExtensions } from './extension-offers.ts'
import { publishedPagesIn } from './file-clashes.ts'
import type { DeclaredRoute } from './routes.ts'
import { bundleSiteRoutes, configRoutes, listedRoutes, pagesHidden } from './site-routes.ts'

export interface RoutesBeside {
  routes: DeclaredRoute[]
  /** Each extension's name, by its id. */
  names: Map<string, string>
  /** Extensions that could not be asked what they answer, and why. */
  unknown: Array<{ name: string; why: string }>
}

/** What answers on the site beside its own route modules. */
export async function routesBesideOffline(config: CromboloConfig): Promise<RoutesBeside> {
  const asked = await askExtensions(
    config,
    // An installed one answers on the site only below a root of its own (story 459).
    ({ pkg }) => pkg === undefined || pkg.field.root !== undefined,
    bundleSiteRoutes,
  )
  return {
    routes: [...configRoutes(config), ...asked.flatMap(({ told }) => told ?? [])],
    names: new Map(asked.map(({ id, name }) => [id, name])),
    unknown: asked.flatMap(({ name, unknown }) => (unknown ? [{ name, why: unknown }] : [])),
  }
}

/** Every address the site answers, as Components' Routes row lists them, and what is wrong. */
export async function routesOffline(config: CromboloConfig) {
  const beside = await routesBesideOffline(config)
  const own = await loadRoutes(config.componentsDir)
  const all = [
    ...own.routes.map(({ route, file, name }) => ({ route, owner: 'the site', file, name })),
    ...beside.routes,
  ]
  const pages = await publishedPagesIn(config)
  return {
    routes: listedRoutes(all, {
      nameOf: (id) => beside.names.get(id),
      ...(pages ? { hidden: pagesHidden(all, pages) } : {}),
    }),
    problems: own.problems,
    unknown: beside.unknown,
  }
}
