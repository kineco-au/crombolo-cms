/**
 * Story 768: routes as sites listed them before 0.110.0, in the config. A site still so is refused at
 * start, and `crombolo upgrade check --fix` moves them. docs/packaging-and-upgrades.md.
 */
import { isSiteRoute, type SiteRoute } from '@crombolo/common'
import { MOVE_ROUTES } from '@crombolo/core'

export { isSiteRoute, type SiteRoute }

/** What a config lists as `routes`; undefined where it says nothing of them. */
export const routesBefore = (config: object): readonly unknown[] | undefined => {
  const { routes } = config as { routes?: unknown }
  return routes === undefined ? undefined : Array.isArray(routes) ? routes : [routes]
}

/** The addresses of a config's routes, for the refusal and the page that shows it. */
export const routesBeforeParts = (routes: readonly unknown[]): string[] =>
  routes.map((route) => (isSiteRoute(route) ? route.path : 'one that is no route'))

/** A site starting with routes in its config. */
export class RoutesBeforeError extends Error {
  constructor(readonly found: readonly unknown[]) {
    super(
      `A site's routes are kept in components/routes/ now, and crombolo.config.ts still lists ${routesBeforeParts(found).join(', ')}. Run \`${MOVE_ROUTES}\` to move them; what it leaves, it says how to write.`,
    )
    this.name = 'RoutesBeforeError'
  }
}

/** Refuses a site whose config still lists routes; an empty list is none. */
export function refuseRoutesBefore(config: object): void {
  const found = routesBefore(config)
  if (found && found.length > 0) throw new RoutesBeforeError(found)
}
