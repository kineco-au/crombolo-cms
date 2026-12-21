/**
 * Partial views, stylesheets and scripts: one file-system area each, served by
 * the same handlers — the tree, items, the file and its folders — keyed by path.
 */
import {
  invalidSkipTake,
  notFound,
  paged,
  parseSkipTake,
  problemDetails,
  problemResponse,
} from '@crombolo/core'
import {
  CONTENT_FILES_READ_ONLY,
  type FileEntry,
  type FileResult,
  type FileStatus,
  type FileSystemPort,
  type Snippet,
} from '../ports-files.ts'
import type { ManagementApiRouter, RequestContext } from '../router.ts'

export type FileArea = 'PartialView' | 'Stylesheet' | 'Script'

const LABEL: Record<FileArea, string> = {
  PartialView: 'Partial view',
  Stylesheet: 'Stylesheet',
  Script: 'Script',
}
const ROUTE: Record<FileArea, string> = {
  PartialView: 'partial-view',
  Stylesheet: 'stylesheet',
  Script: 'script',
}

const parentRef = (parentPath: string | null) => (parentPath ? { path: parentPath } : null)

const treeItem = (entry: FileEntry) => ({
  name: entry.name,
  path: entry.path,
  parent: parentRef(entry.parentPath),
  isFolder: entry.isFolder,
  hasChildren: entry.hasChildren,
})

function failure(area: FileArea, status: FileStatus, folder = false, detail?: string): Response {
  if (status === 'DoesNotCompile' || status === 'TooLarge')
    return problemResponse(
      problemDetails({
        title:
          status === 'DoesNotCompile'
            ? "The component doesn't compile, so it wasn't saved"
            : 'The file is too large to keep in a workspace',
        ...(detail ? { detail } : {}),
        status: 400,
        operationStatus: status,
      }),
    )
  if (status === 'ReadOnly')
    return problemResponse(
      problemDetails({
        title: "These files can't be changed here",
        detail: detail ?? CONTENT_FILES_READ_ONLY,
        status: 403,
        operationStatus: status,
      }),
    )
  const thing = folder ? 'Folder' : LABEL[area]
  const [code, title] = (
    {
      AlreadyExists: [400, `${thing} already exists`],
      NotFound: [404, `${thing} not found`],
      ParentNotFound: [404, 'Parent not found'],
      InvalidName: [400, 'Invalid name'],
      InvalidFileExtension: [400, 'Invalid file extension'],
      NotEmpty: [400, 'Folder is not empty'],
    } as const
  )[status]
  return problemResponse(
    problemDetails({ title, ...(detail ? { detail } : {}), status: code, operationStatus: status }),
  )
}

async function body(ctx: RequestContext): Promise<Record<string, unknown>> {
  return ((await ctx.request.json().catch(() => ({}))) ?? {}) as Record<string, unknown>
}

const parentPathOf = (value: unknown): string | null => {
  const path = (value as { path?: unknown } | null | undefined)?.path
  return typeof path === 'string' && path !== '' && path !== '/' ? path : null
}

export function registerFileSystemHandlers(
  router: ManagementApiRouter,
  area: FileArea,
  port: FileSystemPort,
  snippets: readonly Snippet[] = [],
  /**
   * What the tree leaves out, being listed somewhere else: folders by name, and files by
   * an ending that starts with a dot, such as `.form.ts`.
   */
  leftOut: readonly string[] = [],
  /**
   * The folder the tree starts in, when it is not the area's own (story 538): its entries are
   * the tree's root, and what is made at the root is made in it. Paths stay the area's.
   */
  top?: string,
): void {
  const root = top ?? null
  const isTop = (path: string | null) =>
    top !== undefined && path !== null && path.replace(/^\/+/, '') === top
  /** An entry as the tree places it: one in `top` sits at the root. */
  const placed = <T extends { parentPath: string | null }>(entry: T): T =>
    isTop(entry.parentPath) ? { ...entry, parentPath: null } : entry
  /** Where something made under `parent` goes: `top`, made if need be, for the root. */
  const madeIn = async (parent: string | null): Promise<string | null> => {
    if (parent !== null || top === undefined) return parent
    if (!(await port.entry(top))) await port.createFolder(null, top)
    return top
  }
  const base = `/umbraco/management/api/v1/${ROUTE[area]}`
  const created = (ctx: RequestContext, path: string, folder = false) =>
    new Response(null, {
      status: 201,
      headers: {
        location: `${ctx.url.origin}${base}${folder ? '/folder' : ''}/${encodeURIComponent(path)}`,
        'umb-generated-resource': encodeURIComponent(path),
      },
    })
  const result = (ctx: RequestContext, outcome: FileResult, create: boolean, folder = false) => {
    if (!outcome.ok) return failure(area, outcome.status, folder, outcome.detail)
    return create ? created(ctx, outcome.path, folder) : new Response(null, { status: 200 })
  }
  const page = (
    ctx: RequestContext,
    entries: readonly FileEntry[] | undefined,
    extra: { count?: number } = {},
  ) => {
    const parsed = parseSkipTake(ctx.url.searchParams)
    if (!parsed.ok) return problemResponse(invalidSkipTake())
    const all = (entries ?? []).map((entry) => treeItem(placed(entry)))
    const { skip, take } = parsed.value
    return Response.json({ ...paged(all.slice(skip, skip + take), all.length), ...extra })
  }

  // A folder is left out at the top only; a file ending at any depth.
  const shown = (entries: readonly FileEntry[] | undefined, atTop: boolean) =>
    entries?.filter((entry) =>
      entry.isFolder
        ? !(atTop && leftOut.includes(entry.name))
        : !leftOut.some((end) => end.startsWith('.') && entry.name.endsWith(end)),
    )
  /** Every file in a folder and the folders below it, as the tree shows them (story 532). */
  const countBelow = async (entries: readonly FileEntry[] | undefined): Promise<number> => {
    let count = 0
    for (const entry of entries ?? [])
      count += entry.isFolder ? await countBelow(shown(await port.children(entry.path), false)) : 1
    return count
  }
  router.handle(`GetTree${area}Root`, async (ctx) => {
    const entries = shown(await port.children(root), root === null)
    return page(ctx, entries, { count: await countBelow(entries) })
  })
  router.handle(`GetTree${area}Children`, async (ctx) => {
    const parent = ctx.url.searchParams.get('parentPath') || root
    return page(ctx, shown(await port.children(parent), parent === null))
  })
  router.handle(`GetTree${area}Ancestors`, async (ctx) => {
    const path = ctx.url.searchParams.get('descendantPath')
    const chain: FileEntry[] = []
    let current = path ? await port.entry(path) : undefined
    while (current && !isTop(current.path)) {
      chain.unshift(placed(current))
      current = current.parentPath ? await port.entry(current.parentPath) : undefined
    }
    return Response.json(chain.map(treeItem))
  })
  router.handle(`GetTree${area}Siblings`, async (ctx) => {
    const path = ctx.url.searchParams.get('path') ?? ''
    const target = await port.entry(path)
    // As the tree answers for a path it cannot find: no siblings
    if (!target) return Response.json({ totalBefore: 0, totalAfter: 0, items: [] })
    const all = (await port.children(target.parentPath)) ?? []
    const siblings = shown(all, !target.parentPath) ?? []
    const index = siblings.findIndex((s) => s.path === target.path)
    const before = Math.max(0, Number(ctx.url.searchParams.get('before') ?? 0))
    const after = Math.max(0, Number(ctx.url.searchParams.get('after') ?? 0))
    const from = Math.max(0, index - before)
    return Response.json({
      totalBefore: from,
      totalAfter: Math.max(0, siblings.length - (index + after + 1)),
      items: siblings.slice(from, index + after + 1).map((entry) => treeItem(placed(entry))),
    })
  })

  router.handle(`GetItem${area}`, async (ctx) => {
    const items = []
    for (const path of ctx.url.searchParams.getAll('path')) {
      const entry = await port.entry(path)
      if (entry)
        items.push({
          isFolder: entry.isFolder,
          name: entry.name,
          parent: parentRef(placed(entry).parentPath),
          path: entry.path,
        })
    }
    return Response.json(items)
  })

  router.handle(`Get${area}ByPath`, async (ctx) => {
    const file = await port.read(ctx.params.path as string)
    if (!file) return failure(area, 'NotFound')
    return Response.json({
      name: file.name,
      path: file.path,
      parent: parentRef(placed(file).parentPath),
      content: file.content,
    })
  })
  router.handle(`Post${area}`, async (ctx) => {
    const b = await body(ctx)
    const outcome = await port.create(
      await madeIn(parentPathOf(b.parent)),
      String(b.name ?? ''),
      typeof b.content === 'string' ? b.content : '',
      ctx.principal?.id,
    )
    return result(ctx, outcome, true)
  })
  router.handle(`Put${area}ByPath`, async (ctx) => {
    const b = await body(ctx)
    const content = typeof b.content === 'string' ? b.content : ''
    return result(
      ctx,
      await port.update(ctx.params.path as string, content, ctx.principal?.id),
      false,
    )
  })
  router.handle(`Put${area}ByPathRename`, async (ctx) => {
    const b = await body(ctx)
    return result(
      ctx,
      await port.rename(ctx.params.path as string, String(b.name ?? ''), ctx.principal?.id),
      true,
    )
  })
  router.handle(`Delete${area}ByPath`, async (ctx) =>
    result(ctx, await port.delete(ctx.params.path as string, ctx.principal?.id), false),
  )

  router.handle(`Post${area}Folder`, async (ctx) => {
    const b = await body(ctx)
    return result(
      ctx,
      await port.createFolder(await madeIn(parentPathOf(b.parent)), String(b.name ?? '')),
      true,
      true,
    )
  })
  router.handle(`Get${area}FolderByPath`, async (ctx) => {
    const entry = await port.entry(ctx.params.path as string)
    if (!entry?.isFolder) return failure(area, 'NotFound', true)
    return Response.json({
      name: entry.name,
      path: entry.path,
      parent: parentRef(placed(entry).parentPath),
    })
  })
  router.handle(`Delete${area}FolderByPath`, async (ctx) =>
    result(ctx, await port.deleteFolder(ctx.params.path as string), false, true),
  )

  if (area !== 'PartialView') return
  router.handle('GetPartialViewSnippet', (ctx) => {
    const parsed = parseSkipTake(ctx.url.searchParams)
    if (!parsed.ok) return problemResponse(invalidSkipTake())
    const { skip, take } = parsed.value
    return Response.json(
      paged(
        snippets.slice(skip, skip + take).map((s) => ({ id: s.id, name: s.name })),
        snippets.length,
      ),
    )
  })
  router.handle('GetPartialViewSnippetById', (ctx) => {
    const snippet = snippets.find((s) => s.id === ctx.params.id)
    if (!snippet) return problemResponse(notFound('Snippet not found'))
    return Response.json(snippet)
  })
}
