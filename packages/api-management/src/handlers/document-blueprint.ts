/**
 * Document blueprints: their tree and folders in the Library, the editor, "Create
 * Document Blueprint" from a page, and the scaffold a new page starts from.
 */
import type { DocumentAggregate, StartNodes, TreeItem } from '@crombolo/core'
import {
  hasPathAccess,
  invalidSkipTake,
  notFound,
  problemDetails,
  problemResponse,
} from '@crombolo/core'
import { startsFromAny } from '../authorization.ts'
import type { BlueprintPort, PortFailure, SkipTake } from '../ports-content.ts'
import type { ManagementApiRouter, RequestContext } from '../router.ts'
import { created, paging, registerFolderHandlers } from './content-type.ts'
import { readBody, toDocumentResponse, toSaveDocument } from './document.ts'

const API = '/umbraco/management/api/v1'

function toBlueprintResponse(aggregate: DocumentAggregate, id = aggregate.key) {
  const document = toDocumentResponse(aggregate)
  return {
    id,
    documentType: document.documentType,
    values: document.values,
    variants: document.variants.map((variant) => ({ ...variant, id, state: 'Draft' })),
    flags: [],
  }
}

function toBlueprintTreeItem(item: TreeItem & { noAccess?: boolean }) {
  return {
    id: item.key,
    name: item.name,
    isFolder: item.isFolder,
    noAccess: item.noAccess ?? false,
    hasChildren: item.hasChildren,
    parent: item.parentKey ? { id: item.parentKey } : null,
    variants: (item.variants ?? [{ culture: null, name: item.name }]).map((variant) => ({
      ...variant,
      state: item.isFolder ? 'NotCreated' : 'Draft',
      id: item.key,
      flags: [],
    })),
    documentType: item.isFolder
      ? null
      : { id: item.contentTypeKey ?? '', icon: item.icon ?? 'icon-blueprint', collection: null },
    flags: [],
  }
}

const refId = (value: unknown): string | null => {
  if (!value || typeof value !== 'object') return null
  const id = (value as Record<string, unknown>).id
  return typeof id === 'string' && id ? id : null
}

const failed = (title: string, result: PortFailure) =>
  problemResponse(problemDetails({ title, status: result.status ?? 400, detail: result.reason }))

export function registerDocumentBlueprintHandlers(
  router: ManagementApiRouter,
  port: BlueprintPort,
): void {
  const principal = (ctx: RequestContext) => ctx.principal as NonNullable<typeof ctx.principal>
  const notifyDone = (ctx: RequestContext, message: string) =>
    ctx.notifications.push({ message, category: 'Document Blueprint', type: 'Success' })

  router.handle('GetDocumentBlueprintById', async ({ params }) => {
    const blueprint = await port.byKey(params.id as string)
    if (!blueprint) return problemResponse(notFound('The blueprint could not be found'))
    return Response.json(toBlueprintResponse((await port.forEditor?.(blueprint)) ?? blueprint))
  })

  /** A fresh copy to start a page from: the blueprint's values under a new id. */
  router.handle('GetDocumentBlueprintByIdScaffold', async ({ params }) => {
    const blueprint = await port.byKey(params.id as string)
    if (!blueprint) return problemResponse(notFound('The blueprint could not be found'))
    return Response.json(
      toBlueprintResponse((await port.forEditor?.(blueprint)) ?? blueprint, crypto.randomUUID()),
    )
  })

  router.handle('PostDocumentBlueprint', async (ctx) => {
    const body = await readBody(ctx)
    const key = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID()
    const result = await port.create(toSaveDocument(key, body), principal(ctx))
    if (!result.ok) return failed('Could not create the blueprint', result)
    notifyDone(ctx, 'Document Blueprint saved')
    return created(`${ctx.url.origin}${API}/document-blueprint/${key}`, key)
  })

  router.handle('PutDocumentBlueprintById', async (ctx) => {
    const key = ctx.params.id as string
    const existing = await port.byKey(key)
    if (!existing) return problemResponse(notFound('The blueprint could not be found'))
    const body = await readBody(ctx)
    const result = await port.update(
      key,
      {
        ...toSaveDocument(key, body),
        contentTypeKey: existing.contentTypeKey,
        parentKey: existing.parentKey,
      },
      principal(ctx),
    )
    if (!result.ok) return failed('Could not save the blueprint', result)
    notifyDone(ctx, 'Document Blueprint saved')
    return new Response(null, { status: 200 })
  })

  router.handle('DeleteDocumentBlueprintById', async (ctx) => {
    const removed = await port.remove(ctx.params.id as string, ctx.principal)
    if (!removed) return problemResponse(notFound('The blueprint could not be found'))
    return new Response(null, { status: 200 })
  })

  router.handle('PostDocumentBlueprintFromDocument', async (ctx) => {
    const body = await readBody(ctx)
    const documentKey = refId(body.document)
    const name = String(body.name ?? '').trim()
    if (!documentKey || !name)
      return problemResponse(
        problemDetails({ title: 'A document and a name are required', status: 400 }),
      )
    const key = typeof body.id === 'string' && body.id ? body.id : crypto.randomUUID()
    const result = await port.fromDocument(
      documentKey,
      { key, name, parentKey: refId(body.parent) },
      principal(ctx),
    )
    if (!result.ok) return failed('Could not create the blueprint', result)
    notifyDone(ctx, 'Document Blueprint created')
    return created(`${ctx.url.origin}${API}/document-blueprint/${result.key}`, result.key)
  })

  router.handle('PutDocumentBlueprintByIdMove', async (ctx) => {
    const result = await port.move(ctx.params.id as string, refId((await readBody(ctx)).target))
    if (!result.ok) return failed('Could not move the blueprint', result)
    return new Response(null, { status: 200 })
  })

  router.handle('GetDocumentTypeByIdBlueprint', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const start = startOf(ctx)
    const typeKey = ctx.params.id as string
    const result = startsFromAny(start)
      ? await port.forContentType(typeKey, page)
      : await belowStart(start, typeKey, page)
    return Response.json({
      total: result.total,
      items: result.items.map((b) => ({ id: b.key, name: b.name, flags: [] })),
    })
  })

  router.handle('GetItemDocumentBlueprint', async (ctx) => {
    const found = await port.items(ctx.url.searchParams.getAll('id'))
    return Response.json(
      found.map((b) => ({
        id: b.key,
        name: b.name,
        documentType: { id: b.contentTypeKey, icon: b.icon, collection: null },
        flags: [],
      })),
    )
  })

  router.handle('GetItemDocumentBlueprintFolder', async (ctx) => {
    const found = await Promise.all(
      ctx.url.searchParams.getAll('id').map((id) => port.folders.folder(id)),
    )
    return Response.json(
      found.flatMap((folder) => (folder ? [{ id: folder.key, name: folder.name, flags: [] }] : [])),
    )
  })

  const foldersOnly = (ctx: RequestContext) => ctx.url.searchParams.get('foldersOnly') === 'true'
  const startOf = (ctx: RequestContext): StartNodes =>
    ctx.principal?.startNodes.blueprint ?? { root: false, keys: [] }
  /** The folders above an item then its own key. */
  const chainOf = async (key: string) => [
    ...(await port.treeAncestors(key)).map((item) => item.key),
    key,
  ]
  /** A type's blueprints below a person's folder, as the scaffold of one asks (story 989). */
  async function belowStart(
    start: StartNodes,
    typeKey: string,
    page: { skip: number; take: number },
  ) {
    const { items } = await port.forContentType(typeKey, { skip: 0, take: 10_000 })
    const held = []
    for (const item of items)
      if (hasPathAccess(start, await chainOf(item.key), false)) held.push(item)
    return { total: held.length, items: held.slice(page.skip, page.skip + page.take) }
  }
  const within = async (start: StartNodes, key: string) =>
    start.root || (await chainOf(key)).some((above) => start.keys.includes(above))
  /** What of `items` the caller sees: their start folders and the way down to them. */
  const seen = async (
    start: StartNodes,
    parentKey: string | null,
    items: readonly TreeItem[],
  ): Promise<Array<TreeItem & { noAccess?: boolean }>> => {
    if (start.root || (parentKey && (await within(start, parentKey)))) return [...items]
    const way = new Set((await Promise.all(start.keys.map(chainOf))).flat())
    return items
      .filter((item) => way.has(item.key))
      .map((item) => ({ ...item, noAccess: !start.keys.includes(item.key) }))
  }
  const EVERY = { skip: 0, take: 10_000 }
  const treePage = async (
    ctx: RequestContext,
    parentKey: string | null,
    page: SkipTake,
  ): Promise<{ total: number; items: Array<TreeItem & { noAccess?: boolean }> }> => {
    const start = startOf(ctx)
    const read = (paged: SkipTake) =>
      parentKey
        ? port.treeChildren(parentKey, { ...paged, foldersOnly: foldersOnly(ctx) })
        : port.treeRoot({ ...paged, foldersOnly: foldersOnly(ctx) })
    if (start.root || (parentKey && (await within(start, parentKey)))) return read(page)
    const items = await seen(start, parentKey, (await read(EVERY)).items)
    return { total: items.length, items: items.slice(page.skip, page.skip + page.take) }
  }
  /** Every blueprint in a folder and the folders below it, as the tree lists them (story 532). */
  const countBelow = async (parentKey: string | null): Promise<number> => {
    const { items } = parentKey
      ? await port.treeChildren(parentKey, EVERY)
      : await port.treeRoot(EVERY)
    let count = 0
    for (const item of items) count += item.isFolder ? await countBelow(item.key) : 1
    return count
  }
  router.handle('GetTreeDocumentBlueprintRoot', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const result = await treePage(ctx, null, page)
    const start = startOf(ctx)
    const counts = await Promise.all((start.root ? [null] : start.keys).map(countBelow))
    return Response.json({
      total: result.total,
      items: result.items.map(toBlueprintTreeItem),
      count: counts.reduce((sum, count) => sum + count, 0),
    })
  })
  router.handle('GetTreeDocumentBlueprintChildren', async (ctx) => {
    const page = paging(ctx)
    if (!page) return problemResponse(invalidSkipTake())
    const parentId = ctx.url.searchParams.get('parentId')
    if (!parentId)
      return problemResponse(problemDetails({ title: 'parentId is required', status: 400 }))
    const result = await treePage(ctx, parentId, page)
    return Response.json({ total: result.total, items: result.items.map(toBlueprintTreeItem) })
  })
  router.handle('GetTreeDocumentBlueprintAncestors', async (ctx) => {
    const descendantId = ctx.url.searchParams.get('descendantId')
    if (!descendantId) return Response.json([])
    return Response.json((await port.treeAncestors(descendantId)).map(toBlueprintTreeItem))
  })
  router.handle('GetTreeDocumentBlueprintSiblings', async (ctx) => {
    const target = ctx.url.searchParams.get('target')
    if (!target)
      return problemResponse(problemDetails({ title: 'target is required', status: 400 }))
    const window = await port.treeSiblings(
      target,
      Number(ctx.url.searchParams.get('before') ?? 0),
      Number(ctx.url.searchParams.get('after') ?? 0),
      foldersOnly(ctx),
    )
    if (!window) return problemResponse(notFound('The item could not be found'))
    const items = await seen(startOf(ctx), window.items[0]?.parentKey ?? null, window.items)
    const whole = items.length === window.items.length
    return Response.json({
      totalBefore: whole ? window.totalBefore : 0,
      totalAfter: whole ? window.totalAfter : 0,
      items: items.map(toBlueprintTreeItem),
    })
  })

  registerFolderHandlers(router, 'DocumentBlueprint', port.folders, toBlueprintTreeItem)
}
