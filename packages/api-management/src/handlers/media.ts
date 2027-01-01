/**
 * The Media section: the tree, the editor, the collection view, the recycle bin
 * and the file URLs its thumbnails and pickers need.
 */

import type { MadeChange, MediaOperations, Refusal } from '@crombolo/content'
import type { DocumentAggregate, DocumentTreeItem } from '@crombolo/core'
import {
  DEFAULT_UPLOAD_SETTINGS,
  invalidSkipTake,
  mediaViewOf,
  notFound,
  problemDetails,
  problemResponse,
  ROOT_ACCESS,
} from '@crombolo/core'
import { HIDDEN_ITEM, namedOf } from '../named-items.ts'
import type { MediaPort, PortFailure } from '../ports-content.ts'
import type { ManagementApiRouter, RequestContext } from '../router.ts'
import { created, paging } from './content-type.ts'
import {
  coveredResponse,
  emptiedSays,
  readBody,
  requestActor,
  toSaveDocument,
  validationProblem,
} from './document.ts'
import { visibleChildren, visibleRoot, visibleSearch, visibleSiblings } from './start-node-trees.ts'

const EXTENSION_ALIAS = 'umbracoExtension'
const API = '/umbraco/management/api/v1'

const mediaTypeRef = (key: string, icon: string | null, collection?: string | null) => ({
  id: key,
  icon: icon ?? 'icon-picture',
  collection: collection ? { id: collection } : null,
})

export function toMediaResponse(media: DocumentAggregate) {
  return {
    id: media.key,
    isTrashed: media.isTrashed,
    mediaType: mediaTypeRef(
      media.contentTypeKey,
      media.contentTypeIcon,
      media.contentTypeCollectionKey,
    ),
    values: media.values
      .filter((v) => !v.environment)
      .map((v) => ({
        alias: v.alias,
        culture: v.culture,
        segment: v.segment,
        value: v.value,
        editorAlias: v.editorAlias ?? '',
      })),
    variants: media.variants.map((v) => ({
      culture: v.culture,
      name: v.name,
      createDate: v.createDate.toISOString(),
      updateDate: v.updateDate.toISOString(),
    })),
    flags: [],
  }
}

const variantsOf = (item: DocumentTreeItem) =>
  item.variants.map((v) => ({ name: v.name, culture: v.culture }))

function toMediaTreeItem(item: DocumentTreeItem, noAccess = false) {
  return {
    id: item.key,
    parent: item.parentKey ? { id: item.parentKey } : null,
    hasChildren: item.hasChildren,
    extension: item.extension ?? null,
    noAccess,
    isTrashed: item.isTrashed,
    createDate: item.createDate.toISOString(),
    mediaType: mediaTypeRef(item.contentTypeKey, item.icon, item.contentTypeCollectionKey),
    variants: variantsOf(item),
    flags: [],
  }
}

function toMediaItem(item: DocumentTreeItem) {
  return {
    id: item.key,
    isTrashed: item.isTrashed,
    parent: item.parentKey ? { id: item.parentKey } : null,
    hasChildren: item.hasChildren,
    extension: item.extension ?? null,
    mediaType: mediaTypeRef(item.contentTypeKey, item.icon, item.contentTypeCollectionKey),
    variants: variantsOf(item),
    flags: [],
  }
}

/** What stands for a media item the person may not open. */
const withheldMediaItem = (id: string) => ({
  id,
  isTrashed: false,
  parent: null,
  hasChildren: false,
  extension: null,
  mediaType: mediaTypeRef(id, 'icon-lock'),
  variants: [{ culture: null, name: HIDDEN_ITEM }],
  flags: [],
})

function toMediaRecycleBinItem(item: DocumentTreeItem) {
  return {
    id: item.key,
    createDate: item.createDate.toISOString(),
    hasChildren: item.hasChildren,
    parent: item.parentKey ? { id: item.parentKey } : null,
    mediaType: mediaTypeRef(item.contentTypeKey, item.icon, item.contentTypeCollectionKey),
    variants: variantsOf(item),
  }
}

/** Where an item's file is served: in each language it is in, or once for all of them. */
const urlsOf = (item: Awaited<ReturnType<MediaPort['urls']>>[number]) =>
  item.byCulture ?? (item.url ? [{ culture: null, url: item.url }] : [])

const PICTURES = [...DEFAULT_UPLOAD_SETTINGS.imageFileTypes, 'svg', 'avif', 'ico']

/** Anything else has no picture to show, and the back office draws its icon. */
const isPicture = (url: string) => {
  const extension = /\.([a-z0-9]+)$/i.exec(url)?.[1]?.toLowerCase() ?? ''
  return PICTURES.includes(extension)
}

const refId = (value: unknown): string | null => {
  if (!value || typeof value !== 'object') return null
  const id = (value as Record<string, unknown>).id
  return typeof id === 'string' && id ? id : null
}

const failed = (title: string, result: PortFailure) =>
  coveredResponse(result) ??
  problemResponse(problemDetails({ title, status: result.status ?? 400, detail: result.reason }))

/** A media request as the document save shape: `mediaType` names the type. */
function toSaveMedia(key: string, body: Record<string, unknown>) {
  return {
    ...toSaveDocument(key, body),
    contentTypeKey: refId(body.mediaType) ?? '',
    componentKey: null,
  }
}

export function registerMediaHandlers(
  router: ManagementApiRouter,
  port: MediaPort,
  operations: MediaOperations,
): void {
  const mediaStart = (ctx: RequestContext) => ctx.principal?.startNodes.media ?? ROOT_ACCESS

  /** The signed-in user, as the operations know them: their rules apply (story 165). */
  const DELETING_LATER =
    'This holds a lot of items, so it is being deleted in the background. It will be gone in a few moments.'
  const actorOf = requestActor
  const missing = (result: Refusal, title: string) =>
    result.kind === 'notFound'
      ? problemResponse(notFound('The media item could not be found'))
      : failed(title, result)
  const done = (ctx: RequestContext, message?: string) => {
    if (message) ctx.notifications.push({ message, category: 'Media', type: 'Success' })
    return new Response(null, { status: 200 })
  }
  /**
   * A large branch's write was queued (story 246): the editor is told it is under
   * way, and `Crombolo-Job` names the job its progress is read from.
   */
  const queuedOr = (
    ctx: RequestContext,
    result: { queued?: string; change?: MadeChange },
    message: string,
  ) => {
    if (result.change) return Response.json({ change: result.change })
    if (!result.queued) return done(ctx)
    ctx.notifications.push({ message, category: 'Media', type: 'Info' })
    return new Response(null, { status: 200, headers: { 'crombolo-job': result.queued } })
  }

  router.handle('GetItemMediaTypeAllowed', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const found = await port.typesForExtension(ctx.url.searchParams.get('fileExtension') ?? '')
    return Response.json({
      total: found.length,
      items: found.slice(page.skip, page.skip + page.take).map((t) => ({
        id: t.key,
        name: t.name,
        icon: t.icon,
        matchedFileExtension: t.matched,
        flags: [],
      })),
    })
  })

  router.handle('GetItemMediaTypeFolders', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const found = await port.folderTypes()
    return Response.json({
      total: found.length,
      items: found
        .slice(page.skip, page.skip + page.take)
        .map((t) => ({ id: t.key, name: t.name, icon: t.icon, flags: [] })),
    })
  })

  router.handle('GetMediaConfiguration', () =>
    Response.json({ disableDeleteWhenReferenced: false }),
  )

  router.handle('GetMediaById', async ({ params }) => {
    const media = await port.byKey(params.id as string)
    if (!media) return problemResponse(notFound('The media item could not be found'))
    return Response.json(toMediaResponse((await port.forEditor?.(media)) ?? media))
  })

  router.handle('PostMediaValidate', async (ctx) => {
    const body = await readBody(ctx)
    const input = toSaveMedia(crypto.randomUUID(), body)
    const errors = await port.validate(input)
    if (errors.length > 0) return problemResponse(validationProblem(errors, input.values))
    return new Response(null, { status: 200 })
  })

  router.handle('PutMediaByIdValidate', async (ctx) => {
    const key = ctx.params.id as string
    const existing = await port.byKey(key)
    if (!existing) return problemResponse(notFound('The media item could not be found'))
    const input = {
      ...toSaveMedia(key, await readBody(ctx)),
      contentTypeKey: existing.contentTypeKey,
    }
    const errors = await port.validate(input)
    if (errors.length > 0) return problemResponse(validationProblem(errors, input.values))
    return new Response(null, { status: 200 })
  })

  router.handle('PostMedia', async (ctx) => {
    const body = await readBody(ctx)
    const key = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID()
    const input = toSaveMedia(key, body)
    const errors = await port.validate(input)
    if (errors.length > 0) return problemResponse(validationProblem(errors, input.values))
    const result = await operations.create(actorOf(ctx), input)
    if (!result.ok) return failed('Could not create the media item', result)
    return created(`${ctx.url.origin}${API}/media/${result.key}`, result.key)
  })

  router.handle('PutMediaById', async (ctx) => {
    const key = ctx.params.id as string
    const existing = await port.byKey(key)
    if (!existing) return problemResponse(notFound('The media item could not be found'))
    const input = {
      ...toSaveMedia(key, await readBody(ctx)),
      contentTypeKey: existing.contentTypeKey,
      parentKey: existing.parentKey,
    }
    const errors = await port.validate(input)
    if (errors.length > 0) return problemResponse(validationProblem(errors, input.values))
    const result = await operations.save(actorOf(ctx), key, input)
    if (!result.ok) return failed('Could not save the media item', result)
    return done(ctx)
  })

  router.handle('DeleteMediaById', async (ctx) => {
    const result = await operations.delete(actorOf(ctx), ctx.params.id as string)
    return result.ok
      ? queuedOr(ctx, result, DELETING_LATER)
      : missing(result, 'Could not delete the media item')
  })

  router.handle('PutMediaByIdMoveToRecycleBin', async (ctx) => {
    const result = await operations.trash(actorOf(ctx), ctx.params.id as string)
    return result.ok
      ? queuedOr(
          ctx,
          result,
          'This holds a lot of items, so it is being moved to the recycle bin in the background. It will be there in a few moments.',
        )
      : missing(result, 'Could not move the media item')
  })

  router.handle('PutMediaByIdMove', async (ctx) => {
    const result = await operations.move(
      actorOf(ctx),
      ctx.params.id as string,
      refId((await readBody(ctx)).target),
    )
    return result.ok
      ? queuedOr(
          ctx,
          result,
          'This holds a lot of items, so it is being moved in the background. It will be in its new place in a few moments.',
        )
      : failed('Could not move the media item', result)
  })

  router.handle('PutMediaSort', async (ctx) => {
    const body = await readBody(ctx)
    if (!Array.isArray(body.sorting))
      return problemResponse(problemDetails({ title: 'sorting is required', status: 400 }))
    const sorting = (body.sorting as Array<Record<string, unknown>>).map((item) => ({
      key: String(item.id ?? ''),
      sortOrder: Number(item.sortOrder ?? 0),
    }))
    const result = await operations.sort(actorOf(ctx), refId(body.parent), sorting)
    return result.ok ? done(ctx) : failed('Could not sort', result)
  })

  const sortByField = async (ctx: RequestContext, parentKey: string | null) => {
    const body = await readBody(ctx)
    const field = String(body.field ?? '')
    const direction = String(body.direction ?? '')
    if (!['Name', 'CreateDate', 'UpdateDate'].includes(field))
      return problemResponse(problemDetails({ title: 'Unknown sort field', status: 400 }))
    if (!['Ascending', 'Descending'].includes(direction))
      return problemResponse(problemDetails({ title: 'Unknown sort direction', status: 400 }))
    const result = await operations.sortChildrenBy(
      actorOf(ctx),
      parentKey,
      field as 'Name' | 'CreateDate' | 'UpdateDate',
      direction as 'Ascending' | 'Descending',
      typeof body.culture === 'string' && body.culture ? body.culture : null,
    )
    return result.ok ? done(ctx) : failed('Could not sort', result)
  }
  router.handle('PutMediaByIdSortChildren', (ctx) => sortByField(ctx, ctx.params.id as string))
  router.handle('PutMediaRootSortChildren', (ctx) => sortByField(ctx, null))

  /** Thumbnail and crop URLs in the query vocabulary the media route understands. */
  router.handle('GetImagingResizeUrls', async (ctx) => {
    const params = new URLSearchParams()
    const width = ctx.url.searchParams.get('width')
    const height = ctx.url.searchParams.get('height')
    const mode = ctx.url.searchParams.get('mode')
    const format = ctx.url.searchParams.get('format')
    if (width) params.set('width', width)
    if (height) params.set('height', height)
    if (mode) params.set('rmode', mode.toLowerCase())
    if (format) params.set('format', format)
    const query = params.toString()
    const { named } = await namedOf(ctx, 'media', ctx.url.searchParams.getAll('id'))
    const found = await port.urls(named)
    return Response.json(
      found.map((m) => ({
        id: m.key,
        urlInfos: urlsOf(m)
          .filter((each) => isPicture(each.url))
          .map((each) => ({ ...each, url: query ? `${each.url}?${query}` : each.url })),
      })),
    )
  })

  router.handle('GetMediaUrls', async (ctx) => {
    const { named } = await namedOf(ctx, 'media', ctx.url.searchParams.getAll('id'))
    const found = await port.urls(named)
    return Response.json(
      found.map((m) => ({
        id: m.key,
        urlInfos: urlsOf(m),
      })),
    )
  })

  // The tree and items
  router.handle('GetTreeMediaRoot', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const result = await visibleRoot(mediaStart(ctx), port, page)
    return Response.json({
      total: result.total,
      items: result.items.map((v) => toMediaTreeItem(v.item, v.noAccess)),
    })
  })
  router.handle('GetTreeMediaChildren', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const parentId = ctx.url.searchParams.get('parentId')
    if (!parentId)
      return problemResponse(problemDetails({ title: 'parentId is required', status: 400 }))
    const result = await visibleChildren(mediaStart(ctx), port, parentId, page)
    return Response.json({
      total: result.total,
      items: result.items.map((v) => toMediaTreeItem(v.item, v.noAccess)),
    })
  })
  router.handle('GetTreeMediaAncestors', async (ctx) => {
    const descendantId = ctx.url.searchParams.get('descendantId')
    if (!descendantId) return Response.json([])
    const { named } = await namedOf(ctx, 'media', [descendantId])
    if (named.length === 0) return Response.json([])
    return Response.json((await port.treeAncestors(descendantId)).map((i) => toMediaTreeItem(i)))
  })
  router.handle('GetTreeMediaSiblings', async (ctx) => {
    const target = ctx.url.searchParams.get('target')
    if (!target)
      return problemResponse(problemDetails({ title: 'target is required', status: 400 }))
    const found = await port.treeSiblings(
      target,
      Number(ctx.url.searchParams.get('before') ?? 0),
      Number(ctx.url.searchParams.get('after') ?? 0),
    )
    if (!found) return problemResponse(notFound('The media item could not be found'))
    const window = await visibleSiblings(mediaStart(ctx), port, found)
    return Response.json({
      totalBefore: window.totalBefore,
      totalAfter: window.totalAfter,
      items: window.items.map((v) => toMediaTreeItem(v.item, v.noAccess)),
    })
  })
  router.handle('GetItemMedia', async (ctx) => {
    const { named, closed } = await namedOf(ctx, 'media', ctx.url.searchParams.getAll('id'))
    return Response.json([
      ...(await port.items(named)).map(toMediaItem),
      ...closed.map(withheldMediaItem),
    ])
  })
  router.handle('GetItemMediaAncestors', async (ctx) => {
    const { named, closed } = await namedOf(ctx, 'media', ctx.url.searchParams.getAll('id'))
    const result: Array<{ id: string; ancestors: unknown[] }> = []
    for (const id of named)
      result.push({ id, ancestors: (await port.treeAncestors(id)).map(toMediaItem) })
    return Response.json([...result, ...closed.map((id) => ({ id, ancestors: [] }))])
  })
  router.handle('GetItemMediaSearch', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const parentId = ctx.url.searchParams.get('parentId')
    const result = await visibleSearch(
      mediaStart(ctx),
      undefined,
      (paging) =>
        port.search(ctx.url.searchParams.get('query') ?? '', {
          trashed: ctx.url.searchParams.get('trashed') === 'true',
          parentKey: parentId,
          typeKeys: ctx.url.searchParams.getAll('allowedMediaTypes'),
          ...paging,
        }),
      page,
    )
    return Response.json({ total: result.total, items: result.items.map(toMediaItem) })
  })

  router.handle('GetCollectionMedia', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const direction =
      ctx.url.searchParams.get('orderDirection') === 'Descending' ? 'Descending' : 'Ascending'
    const culture = ctx.url.searchParams.get('orderCulture') || null
    const result = await port.collection(ctx.url.searchParams.get('id'), {
      ...page,
      filter: ctx.url.searchParams.get('filter') ?? undefined,
      culture,
      orderBy: ctx.url.searchParams.get('orderBy') ?? 'sortOrder',
      orderDirection: direction,
    })
    return Response.json({
      total: result.total,
      items: result.items.map((media) => ({
        ...toMediaResponse(media),
        mediaType: {
          ...mediaTypeRef(
            media.contentTypeKey,
            media.contentTypeIcon,
            media.contentTypeCollectionKey,
          ),
          alias: media.contentTypeAlias,
        },
        extension:
          (mediaViewOf({ ...media, name: '' }, culture).values.find(
            (v) => v.alias === EXTENSION_ALIAS,
          )?.value as string | null) || null,
        hasChildren: media.hasChildren,
        creator: media.creator,
        sortOrder: media.sortOrder,
      })),
    })
  })

  // The recycle bin
  router.handle('GetRecycleBinMediaRoot', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    // Only root access reaches the recycle bin
    if (!mediaStart(ctx).root) return Response.json({ total: 0, items: [] })
    const result = await port.recycleBin(null, page, ctx.principal)
    return Response.json({ total: result.total, items: result.items.map(toMediaRecycleBinItem) })
  })
  router.handle('GetRecycleBinMediaChildren', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const parentId = ctx.url.searchParams.get('parentId')
    if (!parentId)
      return problemResponse(problemDetails({ title: 'parentId is required', status: 400 }))
    if (!mediaStart(ctx).root) return Response.json({ total: 0, items: [] })
    const result = await port.recycleBin(parentId, page, ctx.principal)
    return Response.json({ total: result.total, items: result.items.map(toMediaRecycleBinItem) })
  })
  router.handle('GetRecycleBinMediaSiblings', async (ctx) => {
    const target = ctx.url.searchParams.get('target')
    if (!target)
      return problemResponse(problemDetails({ title: 'target is required', status: 400 }))
    if (!mediaStart(ctx).root) return Response.json({ totalBefore: 0, totalAfter: 0, items: [] })
    const window = await port.recycleBinSiblings(
      target,
      Number(ctx.url.searchParams.get('before') ?? 0),
      Number(ctx.url.searchParams.get('after') ?? 0),
      ctx.principal,
    )
    if (!window) return problemResponse(notFound('The media item could not be found'))
    return Response.json({
      totalBefore: window.totalBefore,
      totalAfter: window.totalAfter,
      items: window.items.map(toMediaRecycleBinItem),
    })
  })
  router.handle('GetRecycleBinMediaByIdOriginalParent', async ({ params }) => {
    const parent = await port.originalParent(params.id as string)
    if (parent === undefined) return problemResponse(notFound('The media item could not be found'))
    return Response.json(parent ? { id: parent } : null)
  })
  router.handle('PutRecycleBinMediaByIdRestore', async (ctx) => {
    const body = await readBody(ctx)
    const target = 'target' in body ? refId(body.target) : undefined
    // No target means where it was; Crombolo's own `top` means the top level itself (story 1154).
    const top = target === null && body.top === true
    const result = await operations.restore(
      actorOf(ctx),
      ctx.params.id as string,
      top ? null : (target ?? undefined),
      { orTop: target === null },
    )
    return result.ok
      ? queuedOr(
          ctx,
          result,
          'This holds a lot of items, so it is being restored in the background. It will be back in a few moments.',
        )
      : failed('Could not restore', result)
  })
  router.handle('DeleteRecycleBinMediaById', async (ctx) => {
    const key = ctx.params.id as string
    const media = await port.byKey(key)
    if (!media) return problemResponse(notFound('The media item could not be found'))
    if (!media.isTrashed)
      return problemResponse(
        problemDetails({ title: 'The media item is not in the recycle bin', status: 400 }),
      )
    const result = await operations.delete(actorOf(ctx), key, { fromBin: true })
    return result.ok
      ? queuedOr(ctx, result, DELETING_LATER)
      : missing(result, 'Could not delete the media item')
  })
  router.handle('DeleteRecycleBinMedia', async (ctx) => {
    const result = await operations.emptyBin(actorOf(ctx))
    if (result.ok && result.stays > 0 && !result.queued) return done(ctx, emptiedSays(result.stays))
    return result.ok
      ? queuedOr(
          ctx,
          result,
          'The recycle bin holds a lot of items, so it is being emptied in the background. This can take a few minutes.',
        )
      : failed('Could not empty the recycle bin', result)
  })

  // References arrive with relations (story 046); nothing is known to refer yet.
  for (const operation of [
    'GetMediaByIdReferencedBy',
    'GetMediaByIdReferencedDescendants',
    'GetMediaAreReferenced',
  ])
    router.handle(operation, (ctx) => {
      if (!paging(ctx)) return problemResponse(invalidSkipTake())
      return Response.json({ total: 0, items: [] })
    })
}
