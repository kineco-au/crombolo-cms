/**
 * The Library section: Umbraco 18's Elements, and the folders they sit in.
 *
 * An element is publishable, versioned content with no URL and no template, so
 * this mirrors the document handlers without the parts a route needs — no URLs,
 * no preview, no domains. The contract keys an element's type as
 * `documentType`, because an element type *is* a content type carrying
 * `isElement`; the Library offers the ones that also carry `allowedInLibrary`,
 * which `document-type/allowed-in-library` answers.
 *
 * The tree mixes folders and elements. A folder reports `documentType: null` and a
 * single `NotCreated` variant, which is the contract's way of saying there is no
 * content at that row.
 *
 * Every write goes through the Library operations (story 361) as the signed-in
 * user, so it is checked and audited as one from the command line is.
 */
import type { ElementOperations, MadeChange } from '@crombolo/content'
import { ITEM_HAS_NO_TIME } from '@crombolo/content/rules'
import type { DocumentAggregate, ElementTreeItem } from '@crombolo/core'
import {
  hasPathAccess,
  invalidSkipTake,
  notFound,
  problemDetails,
  problemResponse,
  ROOT_ACCESS,
} from '@crombolo/core'
import { startOf } from '../authorization.ts'
import { HIDDEN_ITEM, namedOf } from '../named-items.ts'
import type { ElementPort, PortFailure, ReferencePort } from '../ports-content.ts'
import type { ManagementApiRouter, RequestContext } from '../router.ts'
import { created, deleteFolder, paging, refOf, registerFolderHandlers } from './content-type.ts'
import {
  asksTime,
  coveredResponse,
  emptiedSays,
  failureResponse,
  readBody,
  requestActor,
  toSaveDocument,
} from './document.ts'
import {
  type TreeSource,
  visibleChildren,
  visibleRoot,
  visibleSearch,
  visibleSiblings,
} from './start-node-trees.ts'

const API = '/umbraco/management/api/v1'

const typeRef = (key: string, icon: string | null, collection?: string | null) => ({
  id: key,
  icon: icon ?? 'icon-document',
  collection: collection ? { id: collection } : null,
})

export function toElementResponse(element: DocumentAggregate) {
  return {
    id: element.key,
    isTrashed: element.isTrashed,
    documentType: typeRef(
      element.contentTypeKey,
      element.contentTypeIcon,
      element.contentTypeCollectionKey,
    ),
    values: element.values
      .filter((v) => !v.environment)
      .map((v) => ({
        alias: v.alias,
        culture: v.culture,
        segment: v.segment,
        value: v.value,
        editorAlias: v.editorAlias ?? '',
      })),
    variants: element.variants.map((v) => ({
      id: element.key,
      culture: v.culture,
      name: v.name,
      state: v.state,
      createDate: v.createDate.toISOString(),
      updateDate: v.updateDate.toISOString(),
      publishDate: v.publishDate?.toISOString() ?? null,
      scheduledPublishDate: null,
      scheduledUnpublishDate: null,
      flags: [],
    })),
    flags: [],
  }
}

const variantItems = (item: ElementTreeItem) =>
  item.variants.map((v) => ({
    id: item.key,
    name: v.name,
    culture: v.culture,
    state: v.state,
    flags: [],
  }))

/** One shape serves the tree and the recycle bin; the contract's models match. */
function toElementTreeItem(item: ElementTreeItem, noAccess = false) {
  return {
    id: item.key,
    name: item.name,
    parent: item.parentKey ? { id: item.parentKey } : null,
    hasChildren: item.hasChildren,
    isFolder: item.isFolder,
    noAccess,
    createDate: item.createDate.toISOString(),
    documentType: item.isFolder
      ? null
      : typeRef(item.contentTypeKey, item.icon, item.contentTypeCollectionKey),
    variants: variantItems(item),
    flags: [],
  }
}

function toElementItem(item: ElementTreeItem) {
  return {
    id: item.key,
    isTrashed: item.isTrashed,
    parent: item.parentKey ? { id: item.parentKey } : null,
    hasChildren: item.hasChildren,
    documentType: item.isFolder
      ? null
      : typeRef(item.contentTypeKey, item.icon, item.contentTypeCollectionKey),
    variants: variantItems(item),
    flags: [],
  }
}

/** What stands for a Library item the person may not open. */
const withheldElementItem = (id: string) => ({
  id,
  isTrashed: false,
  parent: null,
  hasChildren: false,
  documentType: typeRef(id, 'icon-lock', null),
  variants: [{ id, name: HIDDEN_ITEM, culture: null, state: 'Published' as const, flags: [] }],
  flags: [],
})

const toNamedItem = (item: ElementTreeItem) => ({
  id: item.key,
  name: item.variants[0]?.name ?? '',
  flags: [],
})

const readCultures = (body: Record<string, unknown>): string[] | null => {
  const raw =
    body.cultures ??
    body.culturesToPublish ??
    (Array.isArray(body.publishSchedules)
      ? (body.publishSchedules as Array<Record<string, unknown>>).map((s) => s.culture)
      : undefined)
  if (!Array.isArray(raw)) return null
  const cultures = raw.filter((c): c is string => typeof c === 'string' && c.length > 0)
  return cultures.length > 0 ? cultures : null
}

const refId = (value: unknown): string | null => {
  if (!value || typeof value !== 'object') return null
  const id = (value as Record<string, unknown>).id
  return typeof id === 'string' && id ? id : null
}

export function registerElementHandlers(
  router: ManagementApiRouter,
  port: ElementPort,
  operations: ElementOperations,
  /** For the warning a folder delete shows: what points into the branch. */
  references?: ReferencePort,
): void {
  const has = (id: string) => router.operations.some((o) => o.operationId === id)
  const handle = (id: string, handler: Parameters<ManagementApiRouter['handle']>[1]) => {
    if (has(id)) router.handle(id, handler)
  }
  const foldersOnly = (ctx: RequestContext) => ctx.url.searchParams.get('foldersOnly') === 'true'
  /** The caller's Library folder (story 635): the tree, siblings and search show what is in it. */
  const libraryStart = (ctx: RequestContext) => ctx.principal?.startNodes.element ?? ROOT_ACCESS
  const treeOf = (ctx: RequestContext): TreeSource<ElementTreeItem> => ({
    treeRoot: (page) => port.treeRoot({ ...page, foldersOnly: foldersOnly(ctx) }),
    treeChildren: (key, page) => port.treeChildren(key, { ...page, foldersOnly: foldersOnly(ctx) }),
    items: (keys) => port.items(keys),
  })
  const failed = (title: string, result: PortFailure) =>
    coveredResponse(result) ??
    problemResponse(problemDetails({ title, status: result.status ?? 400, detail: result.reason }))
  const done = (ctx: RequestContext, message: string, change?: MadeChange) => {
    ctx.notifications.push({ message, category: 'Element', type: 'Success' })
    return change ? Response.json({ change }) : new Response(null, { status: 200 })
  }

  /** The signed-in user, as the operations know them: their Library verbs apply. */
  const actorOf = requestActor
  /** A write the operations found nothing to do it to, as the 404 the back office reads. */
  const missing = (title: string, detail: string, result: PortFailure & { kind?: string }) =>
    result.kind === 'notFound' ? problemResponse(notFound(detail)) : failed(title, result)

  registerFolderHandlers(router, 'Element', port.folders)
  // A folder made or renamed is a Library write too, so these replace the shared ones.
  handle('PostElementFolder', async (ctx) => {
    const body = (await ctx.request.json()) as Record<string, unknown>
    const result = await operations.createFolder(actorOf(ctx), {
      key: typeof body.id === 'string' && body.id ? body.id : undefined,
      name: String(body.name ?? ''),
      parentKey: refOf(body.parent),
    })
    if (!result.ok) return failed('Could not create the folder', result)
    return created(`${ctx.url.origin}${API}/element/folder/${result.key}`, result.key)
  })
  handle('PutElementFolderById', async (ctx) => {
    const body = (await ctx.request.json()) as Record<string, unknown>
    const result = await operations.renameFolder(
      actorOf(ctx),
      ctx.params.id as string,
      String(body.name ?? ''),
    )
    if (!result.ok)
      return missing('Could not rename the folder', 'The folder could not be found', result)
    return new Response(null, { status: 200 })
  })

  handle('DeleteElementFolderById', async (ctx) => {
    const key = ctx.params.id as string
    const reason = await operations.inBinWords(actorOf(ctx), key, 'remove')
    if (reason) return failed('Could not delete the folder', { ok: false, status: 409, reason })
    return deleteFolder(port.folders, key)
  })

  // ── the tree ──────────────────────────────────────────────────────────────
  handle('GetTreeElementRoot', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const result = await visibleRoot(libraryStart(ctx), treeOf(ctx), page)
    return Response.json({
      total: result.total,
      items: result.items.map((v) => toElementTreeItem(v.item, v.noAccess)),
    })
  })

  handle('GetTreeElementChildren', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const parentId = ctx.url.searchParams.get('parentId')
    if (!parentId)
      return problemResponse(problemDetails({ title: 'parentId is required', status: 400 }))
    const result = await visibleChildren(libraryStart(ctx), treeOf(ctx), parentId, page)
    return Response.json({
      total: result.total,
      items: result.items.map((v) => toElementTreeItem(v.item, v.noAccess)),
    })
  })

  handle('GetTreeElementAncestors', async (ctx) => {
    const descendantId = ctx.url.searchParams.get('descendantId')
    if (!descendantId) return Response.json([])
    const { named } = await namedOf(ctx, 'element', [descendantId])
    if (named.length === 0) return Response.json([])
    return Response.json((await port.ancestors(descendantId)).map((i) => toElementTreeItem(i)))
  })

  handle('GetTreeElementSiblings', async (ctx) => {
    const target = ctx.url.searchParams.get('target')
    if (!target)
      return problemResponse(problemDetails({ title: 'target is required', status: 400 }))
    const before = Number(ctx.url.searchParams.get('before') ?? 0)
    const after = Number(ctx.url.searchParams.get('after') ?? 0)
    const found = await port.treeSiblings(target, before, after)
    if (!found) return problemResponse(notFound('The element could not be found'))
    const window = await visibleSiblings(libraryStart(ctx), treeOf(ctx), found)
    return Response.json({
      totalBefore: window.totalBefore,
      totalAfter: window.totalAfter,
      items: window.items.map((v) => toElementTreeItem(v.item, v.noAccess)),
    })
  })

  // ── item lookups a picker makes ───────────────────────────────────────────
  handle('GetItemElement', async (ctx) => {
    const { named, closed } = await namedOf(ctx, 'element', ctx.url.searchParams.getAll('id'))
    return Response.json([
      ...(await port.items(named)).map(toElementItem),
      ...closed.map(withheldElementItem),
    ])
  })

  handle('GetItemElementAncestors', async (ctx) => {
    const { named, closed } = await namedOf(ctx, 'element', ctx.url.searchParams.getAll('id'))
    const result: Array<{ id: string; ancestors: unknown[] }> = []
    for (const id of named)
      result.push({ id, ancestors: (await port.ancestors(id)).map(toNamedItem) })
    return Response.json([...result, ...closed.map((id) => ({ id, ancestors: [] }))])
  })

  handle('GetItemElementSearch', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const query = ctx.url.searchParams.get('query') ?? ''
    const parentId = ctx.url.searchParams.get('parentId')
    const result = await visibleSearch(
      libraryStart(ctx),
      undefined,
      (window) =>
        port.search(query, {
          ...window,
          trashed: ctx.url.searchParams.get('trashed') === 'true',
          parentKey: parentId ?? undefined,
          typeKeys: ctx.url.searchParams.getAll('allowedElementTypes'),
        }),
      page,
    )
    return Response.json({ total: result.total, items: result.items.map(toElementItem) })
  })

  // ── the editor ────────────────────────────────────────────────────────────
  handle('GetElementConfiguration', () =>
    Response.json({
      disableDeleteWhenReferenced: false,
      disableUnpublishWhenReferenced: false,
    }),
  )

  handle('GetElementById', async (ctx) => {
    const element = await port.byKey(ctx.params.id as string)
    if (!element) return problemResponse(notFound('The element could not be found'))
    return Response.json(toElementResponse((await port.forEditor?.(element)) ?? element))
  })

  handle('GetElementBatch', async (ctx) => {
    const items = []
    const ids = new Set(ctx.url.searchParams.getAll('id'))
    const { principal, nodes } = ctx
    // Stories 988, 989: one with no place, or outside their folder, is left out as one not there.
    const placed =
      principal && nodes && !principal.startNodes.element.root
        ? await (
            (await nodes.inWorkspace?.(ctx.request, principal, ctx.operation)) ?? nodes
          ).elements([...ids])
        : undefined
    for (const id of ids) {
      const place = placed?.get(id.toLowerCase())
      if (
        placed &&
        principal &&
        !(place && hasPathAccess(startOf(principal, 'element'), place.chain, place.trashed))
      )
        continue
      const element = await port.byKey(id)
      if (element) items.push(toElementResponse((await port.forEditor?.(element)) ?? element))
    }
    return Response.json({ total: items.length, items })
  })

  handle('GetElementByIdPublished', async (ctx) => {
    const element = await port.byKeyPublished(ctx.params.id as string)
    if (!element) return problemResponse(notFound('The element is not published'))
    return Response.json(toElementResponse((await port.forEditor?.(element)) ?? element))
  })

  handle('PostElement', async (ctx) => {
    const body = await readBody(ctx)
    const key = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID()
    const input = toSaveDocument(key, body)
    const result = await operations.create(actorOf(ctx), input)
    if (!result.ok) return failureResponse('Could not create the element', result, input.values)
    ctx.notifications.push({ message: 'Element created', category: 'Element', type: 'Success' })
    return created(`${ctx.url.origin}${API}/element/${result.key}`, result.key)
  })

  handle('PutElementById', async (ctx) => {
    const key = ctx.params.id as string
    const existing = await port.byKey(key)
    if (!existing) return problemResponse(notFound('The element could not be found'))
    const body = await readBody(ctx)
    const input = { ...toSaveDocument(key, body), contentTypeKey: existing.contentTypeKey }
    const result = await operations.save(actorOf(ctx), key, input)
    if (!result.ok) return failureResponse('Could not save the element', result, input.values)
    return done(ctx, 'Element saved')
  })

  handle('PostElementCreateAndPublish', async (ctx) => {
    const body = await readBody(ctx)
    const key = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID()
    const input = toSaveDocument(key, body)
    const result = await operations.createAndPublish(actorOf(ctx), input, readCultures(body))
    if (!result.ok) return failureResponse('Could not create the element', result, input.values)
    return created(`${ctx.url.origin}${API}/element/${result.key}`, result.key)
  })

  handle('PutElementByIdUpdateAndPublish', async (ctx) => {
    const key = ctx.params.id as string
    const body = await readBody(ctx)
    const existing = await port.byKey(key)
    if (!existing) return problemResponse(notFound('The element could not be found'))
    const input = { ...toSaveDocument(key, body), contentTypeKey: existing.contentTypeKey }
    const result = await operations.saveAndPublish(actorOf(ctx), key, input, readCultures(body))
    if (!result.ok) return failureResponse('Could not publish the element', result, input.values)
    return done(ctx, 'Element published')
  })

  const validateHandler = async (ctx: RequestContext) => {
    const body = await readBody(ctx)
    const key = (ctx.params.id as string | undefined) ?? 'validate'
    const input = toSaveDocument(key, body)
    const errors = await port.validate(input, readCultures(body))
    if (errors.length === 0) return new Response(null, { status: 200 })
    return failureResponse(
      'One or more properties did not pass validation',
      { ok: false, reason: 'invalid', status: 400, errors },
      input.values,
    )
  }
  handle('PostElementValidate', validateHandler)
  handle('PutElementByIdValidate', validateHandler)

  handle('PutElementByIdPublish', async (ctx) => {
    const key = ctx.params.id as string
    if (!(await port.byKey(key))) return problemResponse(notFound('The element could not be found'))
    const body = await readBody(ctx)
    if (asksTime(body))
      return problemResponse(problemDetails({ title: ITEM_HAS_NO_TIME, status: 409 }))
    const result = await operations.publish(actorOf(ctx), key, readCultures(body))
    if (!result.ok) return failed('Could not publish the element', result)
    return done(ctx, 'Element published')
  })

  handle('PutElementByIdUnpublish', async (ctx) => {
    const key = ctx.params.id as string
    if (!(await port.byKey(key))) return problemResponse(notFound('The element could not be found'))
    const result = await operations.unpublish(actorOf(ctx), key, readCultures(await readBody(ctx)))
    return result.ok
      ? done(ctx, 'Element unpublished')
      : failed('Could not unpublish the element', result)
  })

  // ── moving, copying and the bin ───────────────────────────────────────────
  handle('PutElementByIdMove', async (ctx) => {
    const result = await operations.move(
      actorOf(ctx),
      ctx.params.id as string,
      refId((await readBody(ctx)).target),
    )
    return result.ok ? done(ctx, 'Element moved') : failed('Could not move the element', result)
  })

  handle('PostElementByIdCopy', async (ctx) => {
    const body = await readBody(ctx)
    const result = await operations.copy(
      actorOf(ctx),
      ctx.params.id as string,
      refId(body.target),
      {
        includeDescendants: body.includeDescendants === true,
      },
    )
    if (!result.ok) return failed('Could not copy the element', result)
    ctx.notifications.push({ message: 'Element copied', category: 'Element', type: 'Success' })
    return created(`${ctx.url.origin}${API}/element/${result.key}`, result.key)
  })

  handle('PutElementByIdMoveToRecycleBin', async (ctx) => {
    const result = await operations.trash(actorOf(ctx), ctx.params.id as string)
    if (!result.ok)
      return missing('Could not delete the element', 'The element could not be found', result)
    return done(ctx, 'Moved to the recycle bin')
  })

  handle('DeleteElementById', async (ctx) => {
    const removed = await operations.delete(actorOf(ctx), ctx.params.id as string)
    if (!removed.ok)
      return missing('Could not delete it', 'The element could not be found', removed)
    return done(ctx, 'Element deleted')
  })

  handle('PutElementFolderByIdMove', async (ctx) => {
    const result = await operations.moveFolder(
      actorOf(ctx),
      ctx.params.id as string,
      refId((await readBody(ctx)).target),
    )
    return result.ok ? done(ctx, 'Folder moved') : failed('Could not move the folder', result)
  })

  handle('PutElementFolderByIdMoveToRecycleBin', async (ctx) => {
    const result = await operations.trashFolder(actorOf(ctx), ctx.params.id as string)
    if (!result.ok)
      return missing('Could not delete the folder', 'The folder could not be found', result)
    const { change, waits } = result
    if (!waits || !change) return done(ctx, 'Moved to the recycle bin', change)
    done(ctx, `"${change.name}" is waiting for approval`)
    return Response.json({ change, waits })
  })

  // The contract scopes this to a folder rather than to an element, so the generic
  // reference handlers (which register `Get<Area>ByIdReferencedDescendants`) do not
  // cover it.
  if (references)
    handle('GetElementFolderByIdReferencedDescendants', async (ctx) => {
      const page = paging(ctx)
      if (!page) return problemResponse(invalidSkipTake())
      const result = await references.referencedDescendants(
        ctx.params.id as string,
        page,
        ctx.principal,
      )
      return Response.json({ total: result.total, items: result.items })
    })

  handle('GetItemElementFolder', async (ctx) => {
    const { named, closed } = await namedOf(ctx, 'element', ctx.url.searchParams.getAll('id'))
    const folders = await port.folderItems(named)
    return Response.json([
      ...folders.map(({ key, name }) => ({ id: key, name, flags: [] })),
      ...closed.map((id) => ({ id, name: HIDDEN_ITEM, flags: [] })),
    ])
  })

  handle('GetRecycleBinElementRoot', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    // Only the whole Library reaches the recycle bin, as for media
    if (!libraryStart(ctx).root) return Response.json({ total: 0, items: [] })
    const result = await port.recycleBin(null, page, ctx.principal)
    return Response.json({
      total: result.total,
      items: result.items.map((i) => toElementTreeItem(i)),
    })
  })

  handle('GetRecycleBinElementChildren', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const parentId = ctx.url.searchParams.get('parentId')
    if (!parentId)
      return problemResponse(problemDetails({ title: 'parentId is required', status: 400 }))
    if (!libraryStart(ctx).root) return Response.json({ total: 0, items: [] })
    const result = await port.recycleBin(parentId, page, ctx.principal)
    return Response.json({
      total: result.total,
      items: result.items.map((i) => toElementTreeItem(i)),
    })
  })

  handle('GetRecycleBinElementSiblings', async (ctx) => {
    const target = ctx.url.searchParams.get('target')
    if (!target)
      return problemResponse(problemDetails({ title: 'target is required', status: 400 }))
    if (!libraryStart(ctx).root) return Response.json({ totalBefore: 0, totalAfter: 0, items: [] })
    const found = await port.recycleBinSiblings(
      target,
      Number(ctx.url.searchParams.get('before') ?? 0),
      Number(ctx.url.searchParams.get('after') ?? 0),
      ctx.principal,
    )
    if (!found) return problemResponse(notFound('The element could not be found'))
    return Response.json({
      totalBefore: found.totalBefore,
      totalAfter: found.totalAfter,
      items: found.items.map((i) => toElementTreeItem(i)),
    })
  })

  for (const operation of [
    'GetRecycleBinElementByIdOriginalParent',
    'GetRecycleBinElementFolderByIdOriginalParent',
  ])
    handle(operation, async (ctx) => {
      const parent = await port.originalParent(
        ctx.params.id as string,
        operation === 'GetRecycleBinElementFolderByIdOriginalParent',
      )
      if (parent === undefined) return problemResponse(notFound('The item could not be found'))
      return Response.json(parent ? { id: parent } : null)
    })

  for (const operation of [
    'PutRecycleBinElementByIdRestore',
    'PutRecycleBinElementFolderByIdRestore',
  ])
    handle(operation, async (ctx) => {
      const body = await readBody(ctx)
      const folder = operation === 'PutRecycleBinElementFolderByIdRestore'
      // Story 440: through the operations, which audit it and raise its event.
      const result = await operations[folder ? 'restoreFolder' : 'restore'](
        actorOf(ctx),
        ctx.params.id as string,
        'target' in body ? refId(body.target) : undefined,
      )
      return result.ok
        ? done(ctx, folder ? 'Folder restored' : 'Element restored', result.change)
        : failed(folder ? 'Could not restore the folder' : 'Could not restore the element', result)
    })

  handle('DeleteRecycleBinElement', async (ctx) => {
    const emptied = await operations.emptyBin(actorOf(ctx))
    if (!emptied.ok) return failed('Could not empty the recycle bin', emptied)
    return done(ctx, emptiedSays(emptied.stays))
  })

  for (const operation of ['DeleteRecycleBinElementById', 'DeleteRecycleBinElementFolderById'])
    handle(operation, async (ctx) => {
      const removed = await operations.remove(actorOf(ctx), ctx.params.id as string)
      if (!removed.ok) return missing('Could not delete it', 'The item could not be found', removed)
      return done(ctx, 'Element deleted')
    })

  // ── history ───────────────────────────────────────────────────────────────

  handle('GetElementVersion', async (ctx) => {
    const elementId = ctx.url.searchParams.get('elementId')
    if (!elementId)
      return problemResponse(problemDetails({ title: 'elementId is required', status: 400 }))
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const versions = await port.versions(elementId)
    const element = await port.byKey(elementId)
    const documentType = { id: element?.contentTypeKey ?? '' }
    const fallbackUser = await port.systemUserKey()
    return Response.json({
      total: versions.length,
      items: versions.slice(page.skip, page.skip + page.take).map((version) => ({
        id: version.id,
        element: { id: version.documentKey },
        documentType,
        user: { id: version.userKey ?? fallbackUser },
        versionDate: version.versionDate.toISOString(),
        isCurrentPublishedVersion: version.isCurrentPublished,
        isCurrentDraftVersion: version.isCurrentDraft,
        preventCleanup: version.preventCleanup,
      })),
    })
  })

  handle('GetElementVersionById', async (ctx) => {
    const found = await port.atVersion(ctx.params.id as string)
    if (!found) return problemResponse(notFound('The version could not be found'))
    return Response.json(toElementResponse(found.document))
  })

  handle('PostElementVersionByIdRollback', async (ctx) => {
    const culture = ctx.url.searchParams.get('culture')
    const rolled = await operations.rollback(
      actorOf(ctx),
      ctx.params.id as string,
      culture ? { cultures: [culture] } : {},
    )
    if (!rolled.ok)
      return missing('Could not roll it back', 'The version could not be found', rolled)
    return done(ctx, 'Element rolled back')
  })

  handle('PutElementVersionByIdPreventCleanup', async (ctx) => {
    const asked = ctx.url.searchParams.get('preventCleanup')
    const prevent =
      asked === null ? (await readBody(ctx)).preventCleanup === true : asked === 'true'
    const set = await port.setPreventCleanup(ctx.params.id as string, prevent)
    if (!set) return problemResponse(notFound('The version could not be found'))
    return new Response(null, { status: 200 })
  })
}
