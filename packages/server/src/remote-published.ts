/**
 * Story 546: the remote protocol's reads of what a site has published, for the working copy
 * that names it as its live site: a level of its page or media tree, items by key, a page as
 * published, a media item and its file. GET only, capability `published-items`, for a person
 * with Content (pages) or Media (media), never CI. Each item carries its ancestors' keys, so
 * the asking site checks its own rights, and the change that last applied it here.
 * docs/remote-protocol.md, "What the live site has published".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import {
  DEFAULT_UPLOAD_SETTINGS,
  type DocumentAggregate,
  type DocumentTreeItem,
  fileAddress,
  hasPathAccess,
  mediaFileOf,
  mediaFiles,
  mediaViewOf,
  normaliseUuid,
  ObjectTypes,
  type StartNodes,
} from '@crombolo/core'
import {
  type AppliedChange,
  ChangeRepository,
  currentSchemaState,
  type Db,
  DocumentRepository,
  NodeRepository,
  type NodeRow,
} from '@crombolo/data'
import { ImageProcessor, parseImagingQuery } from './imaging.ts'
import { MediaFileStore } from './media-files.ts'
import { contentTypeFor, type MediaStore } from './media-store.ts'
import type { RemoteContext } from './remote-context.ts'
import { type Params, read, routeTable } from './route-table.ts'
import { schemaLookup } from './seed/index.ts'
import { pageReader, pageVersion, userNames } from './undo.ts'

export const PUBLISHED_ITEMS = 'published-items'

/** 50 a level unless asked, 100 at most. */
export const PUBLISHED_TAKE = 50
export const PUBLISHED_TAKE_MAX = 100

interface Problem {
  code: string
  title: string
  detail?: string
}

export interface PublishedRouteOptions {
  db: Db
  store(): Promise<MediaStore>
  problem(status: number, body: Problem): Response
}

type Kind = 'content' | 'media'

const KINDS = {
  content: {
    objectType: ObjectTypes.Document,
    repo: 'document' as const,
    section: 'site' as const,
  },
  media: { objectType: ObjectTypes.Media, repo: 'media' as const, section: 'media' as const },
}

/** The change that last applied an item, as the protocol says it. */
export interface PublishedChange {
  key: string
  name: string | null
  appliedAt: string
  /** Story 560: the changes from elsewhere applied with it, where a merge took several. */
  includes?: string[]
}

export interface LiveItem {
  key: string
  name: string
  type: { alias: string; icon: string }
  hasChildren: boolean
  published: boolean
  cultures: string[]
  updatedAt: string | null
  change: PublishedChange | null
  /** Its ancestors' keys, the top first; not its own. */
  chain: string[]
  madeThere?: boolean
}

export interface ShownValueText {
  alias: string
  label: string
  culture: string | null
  text: string
}

const changeOf = (change: AppliedChange | undefined): PublishedChange | null =>
  change
    ? {
        key: change.key,
        name: change.name,
        appliedAt: change.appliedAt.toISOString(),
        ...(change.includes ? { includes: change.includes } : {}),
      }
    : null

/** A value as text: text as it is, anything else as JSON. Pure. */
export function valueText(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  return JSON.stringify(value)
}

/** The paging a request asks for: 50 unless said, 100 at most. Pure. */
export function publishedPaging(url: URL): { skip: number; take: number } {
  const skip = Math.max(0, Math.floor(Number(url.searchParams.get('skip')) || 0))
  const take = Math.floor(Number(url.searchParams.get('take')) || PUBLISHED_TAKE)
  return { skip, take: Math.min(PUBLISHED_TAKE_MAX, Math.max(1, take)) }
}

const KEY = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** The media fields a file's facts are read from, shown as `file` rather than values. */
const FILE_ALIASES = new Set([
  'umbracoFile',
  'umbracoBytes',
  'umbracoWidth',
  'umbracoHeight',
  'umbracoExtension',
])

export function createPublishedRoutes(options: PublishedRouteOptions) {
  const { db, problem } = options
  const nodes = new NodeRepository(db)
  const changes = new ChangeRepository(db)

  const repo = async (kind: Kind) => {
    const state = await currentSchemaState(db)
    return new DocumentRepository(db, {
      kind: KINDS[kind].repo,
      nodeState: { version: state.version, revision: state.revision },
    })
  }

  /** CI, and a person without the section, are refused first. */
  function refusal(principal: Principal, kind: Kind): Response | undefined {
    if (principal.ci)
      return problem(403, {
        code: kind === 'content' ? 'ci-cannot-read-pages' : 'ci-cannot-change-media',
        title: kind === 'content' ? 'Reading pages needs a person' : 'Reading media needs a person',
        detail: 'Sign in as yourself: CI cannot do this.',
      })
    if (!hasSection(principal, KINDS[kind].section))
      return problem(403, {
        code: 'forbidden',
        title: kind === 'content' ? 'You may not see pages here' : 'You may not see media here',
      })
    return undefined
  }

  const startOf = (principal: Principal, kind: Kind): StartNodes =>
    kind === 'content' ? principal.startNodes.document : principal.startNodes.media

  const notFound = (kind: Kind) =>
    problem(404, {
      code: 'not-found',
      title: kind === 'content' ? 'There is no such page here' : 'There is no such media item here',
    })

  /** The node a key names, of this kind, in Main and out of the bin. */
  const nodeOf = async (kind: Kind, key: string): Promise<NodeRow | undefined> => {
    if (!KEY.test(key)) return undefined
    const node = await nodes.byKey(normaliseUuid(key))
    return node &&
      node.objectType === KINDS[kind].objectType &&
      !node.trashed &&
      (node.workspaceId ?? null) === null
      ? node
      : undefined
  }

  /** Ancestors' keys, the top first, of this kind only. */
  const chainOf = async (kind: Kind, node: NodeRow): Promise<string[]> => {
    const ids = node.path
      .split(',')
      .map(Number)
      .filter((id) => id > 0 && id !== node.id)
    const byId = new Map((await nodes.byIds(ids)).map((row) => [row.id, row]))
    return ids.flatMap((id) => {
      const row = byId.get(id)
      return row && row.objectType === KINDS[kind].objectType ? [row.key] : []
    })
  }

  /** The items, in the order given, each with its type, latest version, change and marks. */
  async function liveItems(kind: Kind, rows: readonly NodeRow[]): Promise<LiveItem[]> {
    if (rows.length === 0) return []
    const tree = await (await repo(kind)).treeItems(rows)
    const byKey = new Map(tree.map((item) => [item.key, item]))
    const ids = rows.map((row) => row.id)
    const keys = rows.map((row) => row.key)
    const [types, updated, applied, made] = await Promise.all([
      typeAliases(tree.map((item) => item.contentTypeKey)),
      latestVersions(ids),
      changes.latestForPages(keys),
      kind === 'media' ? madeThere(ids) : Promise.resolve(new Set<number>()),
    ])
    return rows.flatMap((row) => {
      const item = byKey.get(row.key)
      if (!item) return []
      return [
        {
          key: item.key,
          name: item.name,
          type: { alias: types.get(item.contentTypeKey) ?? '', icon: item.icon },
          hasChildren: item.hasChildren,
          published: kind === 'media' || isPublished(item),
          cultures: item.variants.flatMap((v) =>
            v.culture && (v.state === 'Published' || v.state === 'PublishedPendingChanges')
              ? [v.culture]
              : [],
          ),
          updatedAt: updated.get(row.id)?.toISOString() ?? null,
          change: changeOf(applied.get(row.key)),
          chain: item.ancestorKeys,
          ...(kind === 'media' ? { madeThere: made.has(row.id) } : {}),
        },
      ]
    })
  }

  const isPublished = (item: DocumentTreeItem) =>
    item.variants.some((v) => v.state === 'Published' || v.state === 'PublishedPendingChanges')

  async function typeAliases(keys: readonly string[]): Promise<Map<string, string>> {
    const wanted = [...new Set(keys.map(normaliseUuid))]
    if (wanted.length === 0) return new Map()
    const rows = await db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['n.unique_id', 'ct.alias'])
      .where('n.unique_id', 'in', wanted)
      .where('n.workspace_id', 'is', null)
      .execute()
    return new Map(rows.map((r) => [normaliseUuid(String(r.unique_id)), String(r.alias)]))
  }

  async function latestVersions(ids: readonly number[]): Promise<Map<number, Date>> {
    const rows = await db.q
      .selectFrom('content_version')
      .select((eb) => ['node_id', eb.fn.max('version_date').as('at')])
      .where('node_id', 'in', [...ids])
      .where('workspace_id', 'is', null)
      .groupBy('node_id')
      .execute()
    const out = new Map<number, Date>()
    for (const r of rows) {
      const at = r.at instanceof Date ? r.at : r.at ? new Date(String(r.at)) : undefined
      if (at && !Number.isNaN(at.getTime())) out.set(Number(r.node_id), at)
    }
    return out
  }

  /** Media a member made here, through an extension's media capability or a form. */
  async function madeThere(ids: readonly number[]): Promise<Set<number>> {
    const rows = await db.q
      .selectFrom('content')
      .select('node_id')
      .where('node_id', 'in', [...ids])
      .where('creator_member_key', 'is not', null)
      .execute()
    return new Set(rows.map((r) => Number(r.node_id)))
  }

  /** A level of a tree: the items below `parent`, or at the top. */
  async function level(kind: Kind, { url, principal }: RemoteContext): Promise<Response> {
    const refused = refusal(principal, kind)
    if (refused) return refused
    const { skip, take } = publishedPaging(url)
    const parentKey = url.searchParams.get('parent') || null
    const parent = parentKey ? await nodeOf(kind, parentKey) : undefined
    if (parentKey && !parent) return notFound(kind)
    const chain = parent ? [...(await chainOf(kind, parent)), parent.key] : []
    const name = kind === 'media' ? url.searchParams.get('name')?.trim().toLowerCase() : undefined
    const made = kind === 'media' && url.searchParams.get('made') === 'there'
    const page =
      name || made
        ? await found(parent, name, made, skip, take)
        : await (await repo(kind)).children(parent?.key ?? null, skip, take)
    const start = startOf(principal, kind)
    const rows = page.items.filter((row) => (row.workspaceId ?? null) === null && !row.trashed)
    const items = await liveItems(kind, rows)
    return Response.json({
      total: page.total,
      chain,
      items: items.filter((item) => hasPathAccess(start, [...item.chain, item.key], false)),
    })
  }

  /** Media below `parent` whose names hold `name`, or that a member made. */
  async function found(
    parent: NodeRow | undefined,
    name: string | undefined,
    made: boolean,
    skip: number,
    take: number,
  ): Promise<{ total: number; items: NodeRow[] }> {
    let q = db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .where('n.node_object_type', '=', ObjectTypes.Media)
      .where('n.trashed', '=', db.dialect.boolValue(false))
      .where('n.workspace_id', 'is', null)
    if (parent) q = q.where('n.path', 'like', `${parent.path},%`)
    if (name) q = q.where((eb) => eb(eb.fn<string>('lower', ['n.text']), 'like', `%${name}%`))
    if (made) q = q.where('c.creator_member_key', 'is not', null)
    const counted = await q.select((eb) => eb.fn.countAll().as('n')).execute()
    const ids = (
      await q.select('n.id').orderBy('n.text').orderBy('n.id').offset(skip).limit(take).execute()
    ).map((r) => Number(r.id))
    const byId = new Map((await nodes.byIds(ids)).map((row) => [row.id, row]))
    return {
      total: Number(counted[0]?.n ?? 0),
      items: ids.flatMap((id) => {
        const row = byId.get(id)
        return row ? [row] : []
      }),
    }
  }

  /** Items by key, each with its own chain; keys not found here are left out. */
  async function byKeys(kind: Kind, { url, principal }: RemoteContext): Promise<Response> {
    const refused = refusal(principal, kind)
    if (refused) return refused
    const keys = (url.searchParams.get('keys') ?? '')
      .split(',')
      .map((k) => k.trim())
      .filter((k) => KEY.test(k))
      .map(normaliseUuid)
      .slice(0, PUBLISHED_TAKE_MAX)
    const rows = (await nodes.byKeys(keys)).filter(
      (row) =>
        row.objectType === KINDS[kind].objectType &&
        !row.trashed &&
        (row.workspaceId ?? null) === null,
    )
    const order = new Map(keys.map((k, i) => [k, i]))
    rows.sort((a, b) => (order.get(a.key) ?? 0) - (order.get(b.key) ?? 0))
    const start = startOf(principal, kind)
    const items = await liveItems(kind, rows)
    return Response.json({
      items: items.filter((item) => hasPathAccess(start, [...item.chain, item.key], false)),
    })
  }

  /** The item's versions, newest first, each with who made it and the change that did. */
  async function history(kind: Kind, key: string) {
    const versions = (await (await repo(kind)).versions(key)).slice(0, PUBLISHED_TAKE_MAX)
    const [names, made] = await Promise.all([
      userNames(
        db,
        versions.flatMap((v) => (v.userKey ? [v.userKey] : [])),
      ),
      changes.byEvents(key),
    ])
    return versions.map((v) => ({
      at: v.versionDate.toISOString(),
      by: v.userKey ? { key: v.userKey, name: names.get(v.userKey) ?? v.userKey } : null,
      change: changeOf(made.get(Number(v.id))),
      live: v.isCurrentPublished,
    }))
  }

  /** Labels by alias, from the type and its compositions. */
  async function labels(kind: Kind, typeKey: string): Promise<Map<string, string>> {
    const lookup = schemaLookup(db)
    const properties = await lookup.repos[KINDS[kind].repo].resolveProperties(typeKey)
    return new Map(properties.map((p) => [p.alias, p.name]))
  }

  async function page({ principal }: RemoteContext, { key }: Params): Promise<Response> {
    const refused = refusal(principal, 'content')
    if (refused) return refused
    const node = await nodeOf('content', key ?? '')
    if (!node) return notFound('content')
    const chain = await chainOf('content', node)
    if (!hasPathAccess(principal.startNodes.document, [...chain, node.key], false))
      return notFound('content')
    const docs = await repo('content')
    const draft = await docs.byKey(node.key)
    if (!draft) return notFound('content')
    const type = await schemaLookup(db).typeByKey('document', draft.contentTypeKey)
    const versions = await docs.versions(node.key)
    const live = versions.find((v) => v.isCurrentPublished)
    const shown = draft.published && live ? await pageVersion(db, live.id) : undefined
    const named = await labels('content', draft.contentTypeKey)
    const applied = await changes.latestForPages([node.key])
    return Response.json({
      key: node.key,
      name: node.text ?? '',
      type: {
        alias: type?.alias ?? draft.contentTypeAlias,
        name: type?.name ?? draft.contentTypeAlias,
        icon: type?.icon ?? draft.contentTypeIcon,
      },
      chain,
      published: draft.published,
      variants: variantsOf(draft),
      values: (shown?.values ?? []).map((v) => ({
        alias: v.property,
        label: named.get(v.property) ?? v.property,
        culture: v.culture,
        text: valueText(v.value),
      })),
      change: changeOf(applied.get(node.key)),
      history: await history('content', node.key),
    })
  }

  const variantsOf = (doc: DocumentAggregate) =>
    doc.variants
      .filter((v) => v.segment === null)
      .map((v) => ({
        culture: v.culture,
        name: v.name,
        publishedAt:
          (v.state === 'Published' || v.state === 'PublishedPendingChanges') && v.publishDate
            ? v.publishDate.toISOString()
            : null,
      }))

  const numberOf = (value: unknown): number | undefined => {
    const n = typeof value === 'string' ? Number(value) : value
    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : undefined
  }

  /** A media item's file, from its values in one language; null for a folder or an item without one. */
  const fileOf = (values: DocumentAggregate['values'], origin: string) => {
    const value = (alias: string) =>
      values.find((v) => v.alias === alias && v.segment === null)?.value
    const src = fileAddress(value('umbracoFile'))
    if (!src) return null
    const name = decodeURIComponent(src.split('/').pop() ?? '')
    const width = numberOf(value('umbracoWidth'))
    const height = numberOf(value('umbracoHeight'))
    return {
      name,
      url: new URL(src, origin).toString(),
      bytes: numberOf(value('umbracoBytes')) ?? 0,
      mime: contentTypeFor(name),
      ...(width ? { width } : {}),
      ...(height ? { height } : {}),
    }
  }

  async function mediaItem({ url, principal }: RemoteContext, { key }: Params): Promise<Response> {
    const refused = refusal(principal, 'media')
    if (refused) return refused
    const node = await nodeOf('media', key ?? '')
    if (!node) return notFound('media')
    const chain = await chainOf('media', node)
    if (!hasPathAccess(principal.startNodes.media, [...chain, node.key], false))
      return notFound('media')
    const doc = await (await repo('media')).byKey(node.key)
    if (!doc) return notFound('media')
    const lookup = schemaLookup(db)
    const type = await lookup.typeByKey('media', doc.contentTypeKey)
    const editors = type ? await lookup.editorsOf('media', type) : new Map()
    const reader = pageReader(db, lookup)
    const named = await labels('media', doc.contentTypeKey)
    const values = []
    for (const v of doc.values) {
      if (v.segment !== null || FILE_ALIASES.has(v.alias)) continue
      values.push({
        alias: v.alias,
        label: named.get(v.alias) ?? v.alias,
        culture: v.culture,
        text: valueText(await reader.shorthand(editors.get(v.alias)?.editor ?? '', v.value)),
      })
    }
    const [applied, made] = await Promise.all([
      changes.latestForPages([node.key]),
      madeThere([node.id]),
    ])
    return Response.json({
      key: node.key,
      name: node.text ?? '',
      type: {
        alias: type?.alias ?? doc.contentTypeAlias,
        name: type?.name ?? doc.contentTypeAlias,
        icon: type?.icon ?? doc.contentTypeIcon,
      },
      chain,
      madeThere: made.has(node.id),
      file: fileOf(mediaViewOf({ ...doc, name: '' }).values, url.origin),
      // Story 581: each language it is in, with its name and file there; none where it does not vary.
      languages: Object.entries(doc.languages?.names ?? {}).map(([culture, name]) => ({
        culture,
        name,
        file: fileOf(
          doc.values.filter((v) => v.culture === culture),
          url.origin,
        ),
      })),
      values,
      change: changeOf(applied.get(node.key)),
      history: await history('media', node.key),
    })
  }

  async function file({ url, principal }: RemoteContext, { key }: Params): Promise<Response> {
    const refused = refusal(principal, 'media')
    if (refused) return refused
    const node = await nodeOf('media', key ?? '')
    if (!node) return notFound('media')
    const chain = await chainOf('media', node)
    if (!hasPathAccess(principal.startNodes.media, [...chain, node.key], false))
      return notFound('media')
    const doc = await (await repo('media')).byKey(node.key)
    const culture = url.searchParams.get('culture')
    const named = doc?.languages && culture
    const src = named
      ? mediaFiles(doc.values).find((f) => f.culture?.toLowerCase() === culture.toLowerCase())?.src
      : doc && mediaFileOf(doc)
    const store = await options.store()
    const storeKey = src ? new MediaFileStore(store).key(src) : undefined
    const source = storeKey ? await store.get(storeKey) : undefined
    if (!storeKey || !source)
      return problem(404, { code: 'not-found', title: 'That item has no file here' })
    const headers = {
      'cache-control': 'private, no-store',
      'x-content-type-options': 'nosniff',
      'content-security-policy': 'sandbox',
    }
    const width = url.searchParams.get('width')
    const imaging = width ? parseImagingQuery(new URLSearchParams({ width })) : undefined
    const extension = storeKey.split('.').pop()?.toLowerCase() ?? ''
    if (imaging && DEFAULT_UPLOAD_SETTINGS.imageFileTypes.includes(extension)) {
      try {
        const variant = await new ImageProcessor(store).variant(source, imaging)
        return new Response(variant.bytes as Uint8Array<ArrayBuffer>, {
          headers: { ...headers, 'content-type': variant.contentType },
        })
      } catch {
        // An image that can't be resized is sent as it is.
      }
    }
    const body = source.localPath
      ? Bun.file(source.localPath)
      : source.stream
        ? await source.stream()
        : ((await source.bytes()) as Uint8Array<ArrayBuffer>)
    return new Response(body, { headers: { ...headers, 'content-type': source.contentType } })
  }

  const routes = routeTable<RemoteContext>([
    read('published/content', (context) => level('content', context)),
    read('published/content/items', (context) => byKeys('content', context)),
    read('published/content/:key', page),
    read('published/media', (context) => level('media', context)),
    read('published/media/items', (context) => byKeys('media', context)),
    read('published/media/:key', mediaItem),
    read('published/media/:key/file', file),
  ])

  return {
    /** The capability these routes add to discovery. */
    capabilities: [PUBLISHED_ITEMS],
    routes,
  }
}
