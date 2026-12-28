/**
 * The remote protocol's routes for the search indexes (story 596): what each holds and what
 * answers it, and queueing one to be built again, as `crombolo index list` and `index rebuild`
 * do of this folder's site. They need the Settings section.
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { type Db, SEARCH_INDEXES, SearchIndex } from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import type { RemoteContext } from './remote-context.ts'
import { read, routeTable, write } from './route-table.ts'
import { searchIndexStateFor } from './search-index-reach.ts'

export const SEARCH_INDEX_ROUTES = 'search-indexes'

export function createSearchIndexRoutes(options: {
  db: Db
  problem(status: number, body: { code: string; title: string }): Response
  /** Something was queued to be indexed. */
  queued?: () => void
}) {
  const { db, problem } = options
  const refusedTo = (principal: Principal) =>
    hasSection(principal, 'settings')
      ? undefined
      : problem(403, { code: 'forbidden', title: 'You may not see or rebuild search indexes here' })

  return {
    capabilities: [SEARCH_INDEX_ROUTES],
    routes: routeTable<RemoteContext>([
      read(
        SEARCH_INDEX_ROUTES,
        async ({ principal }) =>
          refusedTo(principal) ??
          Response.json(await searchIndexStateFor(db, principal), {
            headers: { 'cache-control': 'no-store' },
          }),
      ),
      // Nothing it writes is content, so a locked site allows it.
      write(
        'POST',
        `${SEARCH_INDEX_ROUTES}/rebuild`,
        'allowed',
        async ({ request, url, principal }) => {
          const refusal = refusedTo(principal)
          if (refusal) return refusal
          const name = url.searchParams.get('index')
          const chosen = SEARCH_INDEXES.filter((index) => !name || index.name === name)
          if (chosen.length === 0)
            return problem(404, { code: 'not-found', title: `There is no index “${name}”` })
          const search = new SearchIndex(db)
          for (const index of chosen) await search.rebuild(index)
          options.queued?.()
          await recordAudit(db, {
            category: 'system',
            action: 'RebuildIndex',
            source: 'request',
            userKey: principal.id,
            userName: principal.name,
            entityType: 'Index',
            entityName: name,
            detail: null,
            forwardedFor: request.headers.get('x-forwarded-for'),
          })
          return Response.json({ indexes: chosen.map((index) => index.name) })
        },
      ),
    ]),
  }
}
