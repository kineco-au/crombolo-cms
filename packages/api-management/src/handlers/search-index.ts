/**
 * Settings → Search → Search indexes: the indexes and their health, filling one again,
 * searching one, and what it keeps for an item. An index with items still waiting says it is
 * rebuilding, and the screen asks again until it is done. docs/search.md.
 */
import {
  invalidSkipTake,
  notFound,
  problemDetails,
  problemResponse,
  SiteSearchUnavailable,
} from '@crombolo/core'
import type { SearchIndexInfo, SearchIndexPort } from '../ports.ts'
import type { ManagementApiRouter, RequestContext } from '../router.ts'
import { paging } from './content-type.ts'

const KEY = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const OBJECT_TYPES = { document: 'Document', media: 'Media', member: 'Member' } as const

const toIndexResponse = (index: SearchIndexInfo) => ({
  indexAlias: index.alias,
  providerName: index.provider,
  healthStatus: index.health,
  documentCount: index.documentCount,
})

/** Whoever asked: the router lets nobody else this far. */
const personOf = (ctx: RequestContext) => ctx.principal as NonNullable<RequestContext['principal']>

const indexNotFound = (alias: string) =>
  problemResponse(notFound('Index Not Found', `There is no search index called “${alias}”`))

export function registerSearchIndexHandlers(
  router: ManagementApiRouter,
  port: SearchIndexPort,
): void {
  router.handle('GetSearchIndexes', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const indexes = await port.indexes(personOf(ctx))
    return Response.json({
      total: indexes.length,
      items: indexes.slice(page.skip, page.skip + page.take).map(toIndexResponse),
    })
  })

  router.handle('GetSearchIndexesByIndexAlias', async (ctx) => {
    const alias = ctx.params.indexAlias as string
    const index = await port.index(personOf(ctx), alias)
    return index ? Response.json(toIndexResponse(index)) : indexNotFound(alias)
  })

  router.handle('PutSearchRebuild', async ({ url }) => {
    const alias = url.searchParams.get('indexAlias') ?? ''
    return (await port.rebuild(alias)) ? new Response(null, { status: 200 }) : indexNotFound(alias)
  })

  router.handle('PostSearchSearch', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const body = (await ctx.request.json()) as Record<string, unknown>
    const alias = String(body.indexAlias ?? '')
    const text = (value: unknown) => (typeof value === 'string' && value ? value : undefined)
    try {
      const found = await port.search(personOf(ctx), alias, {
        query: text(body.query) ?? '',
        culture: text(body.culture),
        ...page,
      })
      if (!found) return indexNotFound(alias)
      return Response.json({
        total: found.total,
        documents: found.documents.map(({ key, kind, name, icon }) => ({
          id: key,
          objectType: OBJECT_TYPES[kind],
          name,
          icon,
        })),
      })
    } catch (error) {
      if (!(error instanceof SiteSearchUnavailable)) throw error
      return problemResponse(
        problemDetails({ title: 'Search is not answering', detail: error.message, status: 503 }),
      )
    }
  })

  router.handle('GetSearchIndexesByIndexAliasDocumentByDocumentKey', async (ctx) => {
    const key = ctx.params.documentKey as string
    const documents = KEY.test(key)
      ? await port.stored(personOf(ctx), ctx.params.indexAlias as string, key)
      : undefined
    if (!documents) return problemResponse(notFound('The item could not be found in this index'))
    return Response.json({
      key,
      documents: documents.map(({ culture, fields }) => ({
        fields: [
          ...(culture ? [{ name: 'Sys_Culture', type: null, values: [culture] }] : []),
          ...fields.map((field) => ({ ...field, type: null })),
        ],
      })),
    })
  })
}
