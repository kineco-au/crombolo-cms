/**
 * Site search for a render (story 140): the published-only index, narrowed to
 * what the person asking may open, each hit read back from the published cache
 * so a page unpublished since it was indexed is never shown. docs/search.md.
 */
import { branchAccess, SiteSearchUnavailable } from '@crombolo/core'
import { type Db, PublicAccessRepository, siteSearch } from '@crombolo/data/store'
import {
  excerpt,
  type PublishedCache,
  type RequestMember,
  type SearchResult,
  type SiteSearchPort,
} from '@crombolo/render'
import type { OneRender, SearchCounter } from './site-searches.ts'
import { servingWorkspace } from './workspace-site-scope.ts'

/**
 * The search `search()` calls during one render, for `member` or for nobody signed in.
 * `counter` is given where a visitor is asking (story 603).
 */
export function siteSearchFor(
  db: Db,
  cache: PublishedCache,
  member: RequestMember | undefined,
  counter?: SearchCounter,
): SiteSearchPort {
  const render: OneRender = new Map()
  return async (query, options) => {
    const at = Date.now()
    // Story 460: on a workspace's site, its rules over Main's.
    const rules = await new PublicAccessRepository(db).allRules(servingWorkspace()?.id)
    const culture = options.culture ?? (await cache.defaultCulture())
    const access = await cache.reachable(
      branchAccess(rules, member ? { username: member.username, groups: member.roles } : undefined),
      culture,
    )
    const answer = siteSearch(db, query, {
      culture: culture ?? '',
      types: options.types,
      tags: options.tags,
      published: options.published,
      counts: options.counts,
      skip: options.skip,
      take: options.take,
      access,
    })
    const hits = await answer.catch((error: unknown) => {
      if (error instanceof SiteSearchUnavailable) return undefined
      throw error
    })
    if (!hits) return { total: 0, items: [], unavailable: true }
    if (counter && options.skip === 0 && !servingWorkspace())
      counter.saw(
        { query, culture, at, results: hits.total, filtered: isFiltered(options) },
        render,
      )
    const nav = await cache.navigation(culture)
    const items: SearchResult[] = []
    for (const hit of hits.items) {
      const content = nav.byKey(hit.key)
      if (!content) continue
      items.push({
        content,
        url: content.url,
        name: content.name,
        score: hit.score,
        excerpt: excerpt(hit.text, hit.matched?.join(' ') ?? query),
      })
    }
    return { total: hits.total, items, ...(hits.counts ? { counts: hits.counts } : {}) }
  }
}

/** Whether a search is narrowed by type, tag or date. Pure. */
export const isFiltered = (options: {
  types?: readonly string[]
  tags?: Readonly<Record<string, readonly string[]>>
  published?: object
}): boolean =>
  (options.types?.length ?? 0) > 0 ||
  Object.keys(options.tags ?? {}).length > 0 ||
  options.published !== undefined
