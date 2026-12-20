/**
 * Story 546: the live site's pages and media, read-only, from its working copy. Each GET under
 * `<backoffice>/crombolo/api/live/` asks the live site's `published-items` routes with the one
 * client (story 545), naming the person, keeps what this site's rights let them browse by each
 * item's chain, and marks how each item stands here. Nothing is copied or cached; nothing
 * writes. docs/backoffice-hosting.md, "The two sides".
 */
import { canReadDocumentAt, hasSection, type Principal } from '@crombolo/api-management/domain'
import {
  fallbackPermissions,
  hasPathAccess,
  MediaPermissions,
  normaliseUuid,
  ObjectTypes,
} from '@crombolo/core'
import {
  type AppliedChange,
  ChangeRepository,
  type Db,
  NodeRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import type { LiveSiteReach } from './live-site.ts'
import {
  actingForPrincipal,
  type ClientWords,
  type MembersClient,
  MembersSourceError,
} from './members-remote.ts'
import { PUBLISHED_ITEMS, PUBLISHED_TAKE_MAX } from './remote-published.ts'
import { type Params, read, routeTable } from './route-table.ts'

export type LiveKind = 'content' | 'media'

/** How an item on the live site stands on this one. */
export type HereMark = 'same' | 'newer-here' | 'changed-there' | 'removed-here' | 'only-there'

export interface Here {
  mark: HereMark
  change?: { key: string; name: string | null }
  workspace?: { key: string; name: string }
  /** The same item in this side's back office, below its own path. */
  link?: string
}

/** What `hereMark` is told of one item: the live site's change and what this site holds. */
export interface HereFacts {
  kind: LiveKind
  key: string
  /** The change that last applied it on the live site, and those applied with it; null when none did. */
  liveChange: { key: string; includes?: string[] } | null
  /** Whether this site holds the live site's change (made here or applied here). */
  liveChangeHeld: boolean
  /** When this site took the live site's change, where it holds it (story 560). */
  liveChangeTakenAt?: Date
  /** The item here: absent when there is none. */
  node?: { trashed: boolean }
  /** The newest change here that touched it. */
  latest?: Pick<AppliedChange, 'key' | 'name' | 'appliedAt'>
  /** A workspace the person may see that holds a newer version of it. */
  workspace?: { key: string; name: string }
}

/** The address of an item in this side's back office, below its path. Pure. */
export const linkHere = (kind: LiveKind, key: string) =>
  kind === 'content'
    ? `section/content/workspace/document/edit/${key}`
    : `section/content/media/workspace/media/edit/${key}`

/**
 * How a live item stands here, by the change that last applied it there. Pure.
 * - none here: removed here when a change here touched it, else only there;
 * - in the bin here: removed here;
 * - the same change, or none there and none here: the same, unless a workspace holds more;
 * - a change this site holds, or none there: newer here, naming this side's newest change;
 * - a change unknown here: changed there.
 */
export function hereMark(facts: HereFacts): Here {
  const change = facts.latest ? { key: facts.latest.key, name: facts.latest.name } : undefined
  const workspace = facts.workspace ? { workspace: facts.workspace } : {}
  if (!facts.node || facts.node.trashed)
    return facts.node || change
      ? { mark: 'removed-here', ...(change ? { change } : {}) }
      : { mark: 'only-there' }
  const link = { link: linkHere(facts.kind, facts.key) }
  const live = facts.liveChange?.key
  // Story 560: a release names its last change for every item it carried, so the newest
  // change here is in it when this site took that change no later than the live one.
  const sameChange =
    live !== undefined &&
    (live === change?.key ||
      (change !== undefined && (facts.liveChange?.includes ?? []).includes(change.key)) ||
      (facts.liveChangeHeld &&
        facts.liveChangeTakenAt !== undefined &&
        facts.latest !== undefined &&
        facts.latest.appliedAt <= facts.liveChangeTakenAt))
  if (sameChange || (live === undefined && !change) || (facts.liveChangeHeld && !change))
    return facts.workspace
      ? { mark: 'newer-here', ...workspace, ...link }
      : { mark: 'same', ...link }
  if (live === undefined || facts.liveChangeHeld)
    return { mark: 'newer-here', ...(change ? { change } : {}), ...workspace, ...link }
  return { mark: 'changed-there', ...workspace, ...link }
}

/** Whether the person may browse a live item by its place: its ancestors' keys, then its own. Pure. */
export function mayBrowseLive(
  principal: Principal,
  kind: LiveKind,
  chain: readonly string[],
  key: string,
): boolean {
  const place = [...chain, key]
  if (kind === 'content') return canReadDocumentAt(principal, place)
  return (
    hasSection(principal, 'media') &&
    hasPathAccess(principal.startNodes.media, place, false) &&
    fallbackPermissions(principal.groups).has(MediaPermissions.Read)
  )
}

/** How the client speaks of the live site here. */
export const LIVE_WORDS: ClientWords = {
  what: 'pages and media',
  setting: 'liveSite.client',
  notAnswering: (source) => `${source} isn't answering.`,
}

/** One GET of the live site's remote protocol, for a capability it must offer, naming the person. */
export type LiveRead = (
  capability: string,
  path: string,
  principal: Pick<Principal, 'id' | 'name'>,
  query?: Record<string, string | number | undefined>,
  /** Bounds only the start of the answer, for a body streamed through. */
  stream?: boolean,
) => Promise<Response>

/** A reader over the live site's client; throws `MembersSourceError` as the client does. */
export function liveReader(client: MembersClient): LiveRead {
  return (capability, path, principal, query, stream) =>
    client.remote(capability, 'GET', path, {
      query,
      actingFor: actingForPrincipal(principal),
      ...(stream ? { stream } : {}),
    })
}

/**
 * What this side answers for a failed read: 409 `needs-newer-release` with `newerRelease`,
 * 503 `not-answering`, or the refusal; undefined for anything else.
 */
export function liveFailure(error: unknown, newerRelease: string): Response | undefined {
  if (!(error instanceof MembersSourceError)) return undefined
  if (error.kind === 'needs-newer-release')
    return Response.json({ code: 'needs-newer-release', title: newerRelease }, { status: 409 })
  if (error.kind === 'unreachable')
    return Response.json({ code: 'not-answering', title: error.message }, { status: 503 })
  return Response.json({ code: 'refused', title: error.message }, { status: error.status ?? 502 })
}

interface LiveItemShape {
  key: string
  chain: string[]
  change: { key: string; name?: string | null; includes?: string[] } | null
}

export interface LivePublishedOptions {
  db: Db
  reach: Pick<LiveSiteReach, 'client' | 'site'>
}

type Call = { request: Request; url: URL; principal: Principal }

const NO_STORE = { 'cache-control': 'no-store' }

export function createLivePublished(options: LivePublishedOptions) {
  const { db, reach } = options
  const liveRead = liveReader(reach.client.speaking(LIVE_WORDS))
  const live = reach.site.names.live
  const newerRelease = (kind: LiveKind) =>
    `${live} needs a newer release to show its ${kind === 'content' ? 'pages' : 'media'} here`

  const json = (body: unknown, status = 200) => Response.json(body, { status, headers: NO_STORE })

  /** The live site's answer as JSON, or its refusal passed on. */
  async function ask(
    principal: Principal,
    path: string,
    query?: Record<string, string | number | undefined>,
  ): Promise<{ body: Record<string, unknown> } | { refused: Response }> {
    const response = await liveRead(PUBLISHED_ITEMS, `published/${path}`, principal, query)
    if (!response.ok) {
      const said = (await response.json().catch(() => undefined)) as
        | { code?: unknown; title?: unknown }
        | undefined
      return {
        refused: json(
          {
            // Only a page that isn't there keeps its own code: anything else the live site refused.
            code: response.status === 404 ? 'not-found' : 'refused',
            title:
              typeof said?.title === 'string'
                ? said.title
                : `${live} refused that (${response.status})`,
          },
          response.status === 404 ? 404 : response.status === 403 ? 403 : 502,
        ),
      }
    }
    return { body: (await response.json()) as Record<string, unknown> }
  }

  /** Each item gains `here`, the batch looked up in one read of each kind. */
  async function marked<T extends LiveItemShape>(
    kind: LiveKind,
    items: readonly T[],
    principal: Principal,
  ): Promise<Array<T & { here: Here }>> {
    if (items.length === 0) return []
    const keys = items.map((item) => normaliseUuid(item.key))
    const liveKeys = items.flatMap((item) =>
      item.change ? [item.change.key, ...(item.change.includes ?? [])] : [],
    )
    const changes = new ChangeRepository(db)
    const objectType = kind === 'content' ? ObjectTypes.Document : ObjectTypes.Media
    const [nodes, latest, held, holding] = await Promise.all([
      new NodeRepository(db).byKeys(keys),
      changes.latestForPages(keys),
      changes.takenAt(liveKeys),
      new WorkspaceRepository(db).holdingPages(keys, {
        key: principal.id,
        groupKeys: principal.groupKeys,
      }),
    ])
    const here = new Map(
      nodes
        .filter((node) => node.objectType === objectType && (node.workspaceId ?? null) === null)
        .map((node) => [node.key, node]),
    )
    return items.map((item) => {
      const key = normaliseUuid(item.key)
      const node = here.get(key)
      const liveChange = item.change
        ? {
            key: normaliseUuid(item.change.key),
            ...(item.change.includes?.length
              ? { includes: item.change.includes.map(normaliseUuid) }
              : {}),
          }
        : null
      // Held when this site holds it or any change it was applied with; taken at the latest.
      const taken = liveChange
        ? [liveChange.key, ...(liveChange.includes ?? [])].flatMap((k) => held.get(k) ?? [])
        : []
      const takenAt = taken.length > 0 ? new Date(Math.max(...taken.map(Number))) : undefined
      return {
        ...item,
        here: hereMark({
          kind,
          key,
          liveChange,
          liveChangeHeld: takenAt !== undefined,
          ...(takenAt ? { liveChangeTakenAt: takenAt } : {}),
          ...(node ? { node: { trashed: node.trashed } } : {}),
          ...(latest.get(key) ? { latest: latest.get(key) } : {}),
          ...(holding.get(key) ? { workspace: holding.get(key) } : {}),
        }),
      }
    })
  }

  /** What the person may browse of a list, marked. */
  async function kept(kind: LiveKind, raw: unknown, principal: Principal) {
    const items = (Array.isArray(raw) ? raw : []) as LiveItemShape[]
    const browsable = items.filter((item) =>
      mayBrowseLive(principal, kind, item.chain ?? [], item.key),
    )
    return {
      items: await marked(kind, browsable, principal),
      left: items.length - browsable.length,
    }
  }

  const refusedSection = (kind: LiveKind) =>
    json(
      {
        code: 'forbidden',
        title: kind === 'content' ? 'You may not see pages' : 'You may not see media',
      },
      403,
    )

  const pagingOf = (url: URL) => ({
    skip: url.searchParams.get('skip') ?? undefined,
    take: url.searchParams.get('take') ?? undefined,
  })

  /** A level of the live tree. */
  async function level(kind: LiveKind, { url, principal }: Call) {
    const query: Record<string, string | undefined> = {
      parent: url.searchParams.get('parent') ?? undefined,
      ...pagingOf(url),
      ...(kind === 'media'
        ? {
            name: url.searchParams.get('name') || undefined,
            made: url.searchParams.get('made') || undefined,
          }
        : {}),
    }
    const asked = await ask(principal, kind, query)
    if ('refused' in asked) return asked.refused
    const { items, left } = await kept(kind, asked.body.items, principal)
    return json({
      total: Math.max(0, Number(asked.body.total ?? 0) - left),
      chain: asked.body.chain ?? [],
      items,
    })
  }

  /** Where the person starts: the live site's top level, or their own start nodes there. */
  async function roots(kind: LiveKind, call: Call) {
    const start =
      kind === 'content' ? call.principal.startNodes.document : call.principal.startNodes.media
    if (start.root) return level(kind, call)
    const keys = start.keys.slice(0, PUBLISHED_TAKE_MAX)
    if (keys.length === 0) return json({ total: 0, chain: [], items: [] })
    const asked = await ask(call.principal, `${kind}/items`, { keys: keys.join(',') })
    if ('refused' in asked) return asked.refused
    const { items } = await kept(kind, asked.body.items, call.principal)
    return json({ total: items.length, chain: [], items })
  }

  /** Pages whose names hold `q`, through the live site's own search, as items. */
  async function search({ url, principal }: Call) {
    const q = url.searchParams.get('q')?.trim()
    if (!q) return json({ total: 0, items: [] })
    const start = principal.startNodes.document
    const found = await reach.client
      .speaking(LIVE_WORDS)
      .remote('content-query', 'POST', 'content/query', {
        body: {
          entity: 'document',
          name: { op: 'contains', value: q },
          take: PUBLISHED_TAKE_MAX,
          ...(!start.root && start.keys.length === 1 ? { under: start.keys[0] } : {}),
        },
        actingFor: actingForPrincipal(principal),
      })
    if (!found.ok) return json({ code: 'refused', title: `${live} refused that search` }, 502)
    const hits = (((await found.json()) as { items?: Array<{ id?: unknown }> }).items ?? [])
      .map((hit) => hit.id)
      .filter((id): id is string => typeof id === 'string')
    if (hits.length === 0) return json({ total: 0, items: [] })
    const asked = await ask(principal, 'content/items', { keys: hits.join(',') })
    if ('refused' in asked) return asked.refused
    const { items } = await kept('content', asked.body.items, principal)
    return json({ total: items.length, items })
  }

  /** One item, if the person may browse it, marked. */
  async function item(kind: LiveKind, { principal }: Call, key: string) {
    const asked = await ask(principal, `${kind}/${encodeURIComponent(key)}`)
    if ('refused' in asked) return asked.refused
    const shown = asked.body as unknown as LiveItemShape & Record<string, unknown>
    if (!mayBrowseLive(principal, kind, shown.chain ?? [], shown.key))
      return json({ code: 'forbidden', title: 'You may not see this here' }, 403)
    const [one] = await marked(kind, [shown], principal)
    return json(one)
  }

  /** A media item's file, streamed through once the person may browse the item. */
  async function file({ url, principal }: Call, key: string) {
    const asked = await ask(principal, `media/${encodeURIComponent(key)}`)
    if ('refused' in asked) return asked.refused
    const shown = asked.body as unknown as LiveItemShape
    if (!mayBrowseLive(principal, 'media', shown.chain ?? [], shown.key))
      return json({ code: 'forbidden', title: 'You may not see this here' }, 403)
    const width = url.searchParams.get('width')
    const response = await liveRead(
      PUBLISHED_ITEMS,
      `published/media/${encodeURIComponent(key)}/file`,
      principal,
      width ? { width } : undefined,
      true,
    )
    if (!response.ok) return json({ code: 'not-found', title: 'That item has no file there' }, 404)
    return new Response(response.body, {
      headers: {
        'content-type': response.headers.get('content-type') ?? 'application/octet-stream',
        'cache-control': 'private, no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': 'sandbox',
      },
    })
  }

  const guarded =
    (kind: LiveKind, answer: (call: Call, params: Params) => Promise<Response>) =>
    async (call: Call, params: Params): Promise<Response> => {
      if (!hasSection(call.principal, kind === 'content' ? 'site' : 'media'))
        return refusedSection(kind)
      try {
        return await answer(call, params)
      } catch (error) {
        const failed = liveFailure(error, newerRelease(kind))
        if (failed) return failed
        throw error
      }
    }

  const routes = routeTable<Call>([
    read(
      'content',
      guarded('content', (call) => level('content', call)),
    ),
    read(
      'content/roots',
      guarded('content', (call) => roots('content', call)),
    ),
    read('content/search', guarded('content', search)),
    read(
      'content/:key',
      guarded('content', (call, { key }) => item('content', call, key ?? '')),
    ),
    read(
      'media',
      guarded('media', (call) => level('media', call)),
    ),
    read(
      'media/roots',
      guarded('media', (call) => roots('media', call)),
    ),
    read(
      'media/:key',
      guarded('media', (call, { key }) => item('media', call, key ?? '')),
    ),
    read(
      'media/:key/file',
      guarded('media', (call, { key }) => file(call, key ?? '')),
    ),
  ])

  return {
    /** The GET reads; another method on any of them is 405. */
    routes,
    /** Answers `rest`, the path below `live/`, for a signed-in person. */
    async handle(request: Request, url: URL, principal: Principal, rest: string) {
      if (request.method !== 'GET' && request.method !== 'HEAD')
        return new Response(null, { status: 405, headers: { allow: 'GET' } })
      return (
        (await routes.handle(request, rest, { request, url, principal })) ??
        json({ code: 'not-found', title: 'There is nothing here' }, 404)
      )
    },
  }
}
