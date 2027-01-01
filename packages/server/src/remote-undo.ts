/**
 * The remote protocol's routes for undoing a change (story 353): a page's
 * history, a version shown, rolled back and kept, and the recycle bin listed and
 * restored from. Each answers as the signed-in person, through the operations the
 * back office's handlers use; CI is refused, since these act for a person.
 */
import { hasSection, mayChangeAt, type Principal } from '@crombolo/api-management/domain'
import {
  type DocumentOperations,
  type ElementOperations,
  MEDIA_JOBS,
  type MediaOperations,
  type Refusal,
  userActor,
} from '@crombolo/content'
import { ROOT_ACCESS } from '@crombolo/core'
import {
  type Db,
  DocumentRepository,
  JobRepository,
  NodeRepository,
  nodePlaces,
} from '@crombolo/data'
import { languageHint } from './content-commands/pages.ts'
import { opensInBin } from './openable.ts'
import { mergedThreads, pageChange, pageChanges } from './page-changes.ts'
import { compareVersions, historyKindOf, itemHistory, rollsBack } from './page-history.ts'
import type { RemoteContext } from './remote-context.ts'
import { any, type Gate, routeTable } from './route-table.ts'
import { askBeforeServing } from './scheduled-in-main.ts'
import {
  BIN_ITEMS,
  BIN_KINDS,
  BIN_SECTION,
  type BinItem,
  type BinKind,
  binItems,
  binKindsOf,
  binTold,
  type Opens,
  pageVersion,
  placeGone,
  wentWith,
} from './undo.ts'

interface Problem {
  code: string
  title: string
  detail?: string
  items?: string[]
  hint?: string
}

export interface UndoRouteOptions {
  db: Db
  /** The site's own, for when each item of the bin goes (story 1152). */
  recycleBinDays: number
  operations: {
    documents: DocumentOperations
    media: MediaOperations
    elements?: ElementOperations
  }
  problem(status: number, body: Problem): Response
  /** A refusal when the site's remote access level takes no changes to content. */
  levelRefusal(): Response | undefined
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
  /** Story 691: the workspace the request works in, by its id; undefined for Main. */
  workspace?: () => number | undefined
}

const KEY = '[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}'
const UUID = new RegExp(`^${KEY}$`)
const RESTORED = { content: 'pages', media: 'media', library: 'Library items' } as const

const CODES: Partial<Record<Refusal['kind'], string>> = {
  notFound: 'not-found',
  forbidden: 'forbidden',
  needsApproval: 'needs-approval',
  invalid: 'invalid',
  conflict: 'conflict',
  blocked: 'blocked',
  validation: 'invalid',
  stale: 'conflict',
}

const body = async (request: Request): Promise<Record<string, unknown>> => {
  const read = await request.json().catch(() => ({}))
  return read && typeof read === 'object' ? (read as Record<string, unknown>) : {}
}

export function createUndoRoutes(options: UndoRouteOptions) {
  const { db, operations, problem } = options
  const workspace = () => options.workspace?.()
  const refused = (
    result: Refusal & { blocked?: Array<{ key: string; reasons: string[] }> },
  ): Response =>
    problem(result.kind === 'needsApproval' ? 409 : result.status || 400, {
      code: CODES[result.kind] ?? 'refused',
      title: result.reason,
      ...(result.blocked ? { items: result.blocked.flatMap((b) => b.reasons) } : {}),
      ...(result.languages ? { hint: languageHint(result) } : {}),
    })
  const actorOf = (principal: Principal, request: Request, skipApproval = false) =>
    userActor(
      principal,
      { source: 'request', forwardedFor: request.headers.get('x-forwarded-for') },
      { skipApproval },
    )
  const notHere = (title: string) => problem(404, { code: 'not-found', title })
  const noSection = (what: string) =>
    problem(403, { code: 'forbidden', title: `You may not ${what} here` })

  /** Whether a person may open a page or a Library item, or `act` on it, where the request's place has it. */
  async function maySee(
    principal: Principal,
    key: string,
    kind: 'document' | 'element',
    act: 'read' | 'update' = 'read',
  ): Promise<boolean> {
    const nodes = new NodeRepository(db, { workspace: workspace() })
    const node = await nodes.byKey(key)
    if (!node) return false
    const place = (await nodePlaces(db, [node], workspace())).get(node.id)
    return !!place && mayChangeAt(principal, kind, place.chain, [act], place.trashed)
  }

  /** Whether they may see what a version is of, a page or a Library item, or `act` on it. */
  async function maySeeVersion(
    principal: Principal,
    key: string,
    act: 'read' | 'update' = 'read',
  ): Promise<boolean> {
    const kind = await historyKindOf(db, key, workspace())
    return kind !== undefined && maySee(principal, key, kind, act)
  }

  /** The recycle bin is its own place: theirs only who starts at the root, as a restore asks. */
  const startsAtRoot = (principal: Principal, kind: BinKind) =>
    (principal.startNodes[BIN_ITEMS[kind]] ?? ROOT_ACCESS).root

  async function rollback(request: Request, principal: Principal, id: string) {
    const level = options.levelRefusal()
    if (level) return level
    const asked = await body(request)
    const publish = asked.publish === true
    const skipApproval = asked.skipApproval === true
    if (skipApproval && !principal.isAdmin)
      return problem(403, { code: 'forbidden', title: 'Only an administrator can skip approval' })
    if (skipApproval && principal.viaExchange)
      return problem(403, {
        code: 'forbidden',
        title: 'A sign-in through a provider cannot skip approval',
        detail: 'Sign in with your own command-line sign-in to skip it.',
      })
    const version = await versionOwner(id)
    if (!version || !(await maySee(principal, version.key, version.kind)))
      return notHere('There is no such version')
    const actor = actorOf(principal, request, skipApproval)
    // Story 592: one language, some, or chosen properties, as the request says.
    const scope = scopeOf(asked)
    if (scope instanceof Response) return scope
    // Story 887: someone limited to some languages publishes those they name; asked before
    // anything is rolled back.
    const named = [
      ...(scope.cultures ?? []),
      ...(scope.properties ?? []).flatMap((p) => p.culture ?? []),
    ]
    const cultures = principal.hasAccessToAllLanguages || named.length === 0 ? null : named
    if (publish) {
      const barred =
        version.kind === 'element'
          ? await operations.elements?.languagesRefused(actor, version.key, 'publish', cultures)
          : await operations.documents.languagesRefused(actor, [version.key], 'publish', cultures)
      if (barred) return refused(barred)
    }
    if (publish && workspace() === undefined)
      await askBeforeServing(db, version.key, { version: Number(id), scope })
    const rolled =
      version.kind === 'element'
        ? operations.elements
          ? await operations.elements.rollback(actor, id, scope)
          : ({
              ok: false,
              kind: 'notFound',
              status: 404,
              reason: 'There is no such version',
            } as const)
        : await operations.documents.rollback(actor, id, { overwrite: true }, scope)
    if (!rolled.ok) return refused(rolled)
    if (publish) {
      const published =
        version.kind === 'element' && operations.elements
          ? await operations.elements.publish(actor, version.key, cultures)
          : await operations.documents.publishMany(actor, [version.key], cultures, 'publish')
      if (!published.ok)
        return refused({
          ...published,
          reason: `It was rolled back to a draft, and not published: ${published.reason}`,
        })
    }
    const given = 'named' in rolled ? rolled.named : undefined
    return Response.json({
      page: { key: version.key, name: given?.[0]?.name ?? version.name },
      version: id,
      published: publish,
      // Story 739: a name it brought back that a page there has now.
      ...(given ? { warnings: rolled.warnings } : {}),
      ...(scope.cultures ? { cultures: scope.cultures } : {}),
      ...(scope.properties ? { properties: scope.properties } : {}),
    })
  }

  /** What a rollback would do, writing nothing (story 599). */
  async function rollbackPlan(request: Request, principal: Principal, id: string) {
    const version = await versionOwner(id)
    if (!version || !(await maySee(principal, version.key, version.kind)))
      return notHere('There is no such version')
    const scope = scopeOf(await body(request))
    if (scope instanceof Response) return scope
    const actor = actorOf(principal, request)
    const planned =
      version.kind === 'element' && operations.elements
        ? await operations.elements.rollbackPlan(actor, id, scope)
        : await operations.documents.rollbackPlan(actor, id, scope)
    return planned.ok ? Response.json(planned.plan) : refused(planned)
  }

  /** The item a version belongs to: a page or a Library item. */
  async function versionOwner(id: string) {
    const row = await db.q
      .selectFrom('content_version as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .select(['n.unique_id', 'n.text'])
      .where('v.id', '=', Number(id))
      .where((eb) => {
        const here = workspace()
        return here === undefined
          ? eb('v.workspace_id', 'is', null)
          : eb.or([eb('v.workspace_id', 'is', null), eb('v.workspace_id', '=', here)])
      })
      .executeTakeFirst()
    if (!row) return undefined
    const key = String(row.unique_id).toLowerCase()
    const kind = await historyKindOf(db, key, workspace())
    return kind ? { key, name: String(row.text ?? key), kind } : undefined
  }

  function scopeOf(asked: Record<string, unknown>) {
    const cultures =
      asked.cultures ?? (typeof asked.culture === 'string' ? [asked.culture] : undefined)
    const properties = asked.properties
    if (
      cultures !== undefined &&
      !(Array.isArray(cultures) && cultures.every((c) => typeof c === 'string'))
    )
      return problem(400, { code: 'bad-request', title: 'cultures is a list of language codes' })
    if (
      properties !== undefined &&
      !(
        Array.isArray(properties) &&
        properties.every(
          (p) =>
            p &&
            typeof p === 'object' &&
            typeof (p as { alias?: unknown }).alias === 'string' &&
            ((p as { culture?: unknown }).culture === null ||
              typeof (p as { culture?: unknown }).culture === 'string'),
        )
      )
    )
      return problem(400, {
        code: 'bad-request',
        title: 'properties is a list of { alias, culture }, culture null for a shared one',
      })
    return {
      ...(cultures ? { cultures: cultures as string[] } : {}),
      ...(properties
        ? { properties: properties as Array<{ alias: string; culture: string | null }> }
        : {}),
    }
  }

  async function keep(request: Request, principal: Principal, id: string) {
    const level = options.levelRefusal()
    if (level) return level
    const keeping = (await body(request)).keep !== false
    const version = await pageVersion(db, id, { workspace: workspace() })
    if (!version || !(await maySeeVersion(principal, version.page.key)))
      return notHere('There is no such version')
    if (!(await maySeeVersion(principal, version.page.key, 'update')))
      return problem(403, { code: 'forbidden', title: 'You may not change this page.' })
    const repo = new DocumentRepository(db, { workspace: workspace() })
    if (!(await repo.setPreventCleanup(id, keeping))) return notHere('There is no such version')
    return Response.json({ version: id, kept: keeping })
  }

  const kindsFor = (principal: Principal, asked: string | null): BinKind[] | Response => {
    const every = binKindsOf(principal)
    const one = BIN_KINDS.find((kind) => kind === asked)
    if (one) return every.includes(one) ? [one] : noSection(`see the ${one} recycle bin`)
    if (asked)
      return problem(400, { code: 'bad-query', title: 'kind is content, media or library' })
    // Asked for by name only: an older command line knows pages and media (story 930).
    const held = every.filter((kind) => kind !== 'library')
    return held.length > 0 ? held : noSection('see the recycle bin')
  }

  const opensTo =
    (principal: Principal): Opens =>
    (nodes) =>
      opensInBin(db, principal, nodes)

  async function restore(request: Request, principal: Principal, key: string) {
    const level = options.levelRefusal()
    if (level) return level
    const opens = opensTo(principal)
    const item = (await binItems(db, { opens })).find(
      (candidate) => candidate.key === key.toLowerCase(),
    )
    if (!item) {
      const nested = await wentWith(db, key, binKindsOf(principal), opens)
      return nested
        ? problem(409, { code: 'conflict', title: nested.says })
        : notHere('That is not in the recycle bin')
    }
    const library = operations.elements
    if (!hasSection(principal, BIN_SECTION[item.kind]) || (item.kind === 'library' && !library))
      return noSection(`restore ${RESTORED[item.kind]}`)
    if (!startsAtRoot(principal, item.kind)) return notHere('That is not in the recycle bin')
    const asked = await body(request)
    const target = asked.target
    if (
      target !== undefined &&
      target !== null &&
      !(typeof target === 'string' && UUID.test(target))
    )
      return problem(400, { code: 'bad-key', title: 'target is a key, or null for the top level' })
    const gone = placeGone(item)
    if (target === undefined && gone)
      return problem(409, {
        code: 'place-gone',
        title: gone,
        detail: 'Name another place to restore it to.',
      })
    const actor = actorOf(principal, request)
    const to = target === undefined ? undefined : (target as string | null)
    const done =
      item.kind === 'media'
        ? await operations.media.restore(actor, item.key, to)
        : item.kind === 'library' && library
          ? await library[item.folder ? 'restoreFolder' : 'restore'](actor, item.key, to)
          : await operations.documents.restore(actor, item.key, to)
    if (!done.ok) return refused(done)
    const queued = (done as { queued?: string }).queued
    if (queued) return Response.json({ item: described(item), queued }, { status: 202 })
    const given = 'named' in done ? done.named : undefined
    return Response.json({
      item: { ...described(item), name: given?.[0]?.name ?? item.name },
      restored: true,
      ...(done.warnings?.length ? { warnings: done.warnings } : {}),
      ...(done.change ? { change: done.change } : {}),
    })
  }

  const described = (item: BinItem) => ({ key: item.key, name: item.name, kind: item.kind })

  async function restoreJob(principal: Principal, id: string) {
    if (!hasSection(principal, 'media')) return noSection('restore media')
    const job = await new JobRepository(db).get(id)
    if (!job || job.name !== MEDIA_JOBS.restore) return notHere('There is no such restore')
    return Response.json({
      state: job.state,
      progress: job.progress,
      error: job.state === 'failed' ? job.lastError : null,
    })
  }

  const ciRefused = () =>
    problem(403, {
      code: 'needs-person',
      title: 'Reverting a change needs a person',
      detail: 'Sign in as yourself: CI cannot do this.',
    })
  const isKey = (value: string | undefined) => new RegExp(`^${KEY}$`).test(value ?? '')
  /** CI and those without the Content section are refused a page's history and versions. */
  const historyRefusal = (principal: Principal) =>
    principal.ci
      ? ciRefused()
      : hasSection(principal, 'site')
        ? undefined
        : noSection('see the history of pages')

  const routes = routeTable<RemoteContext>([
    any('content/:key/history', 'allowed', async ({ request, url, principal }, { key }) => {
      if (!isKey(key)) return undefined
      const refusal = historyRefusal(principal)
      if (refusal) return refusal
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      const kind = await historyKindOf(db, key as string, workspace())
      const found =
        kind && (await maySee(principal, key as string, kind))
          ? await itemHistory(db, key as string, {
              workspace: workspace(),
              show: url.searchParams.get('show') ?? 'all',
              skip: Math.max(0, Number(url.searchParams.get('skip')) || 0),
              ...(url.searchParams.has('take')
                ? { take: Math.min(500, Math.max(1, Number(url.searchParams.get('take')) || 50)) }
                : {}),
            })
          : undefined
      return found ? Response.json(found) : notHere('There is no such page')
    }),
    // Story 592: two versions compared, or one with the draft or nothing, in a language or all.
    any('content/:key/compare', 'allowed', async ({ request, url, principal }, { key }) => {
      if (!isKey(key)) return undefined
      const refusal = historyRefusal(principal)
      if (refusal) return refusal
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      const from = url.searchParams.get('from') ?? ''
      const to = url.searchParams.get('to') ?? undefined
      if (!/^(\d+|none)$/.test(from) || (to !== undefined && !/^\d+$/.test(to)))
        return problem(400, { code: 'bad-query', title: 'from and to are versions, by number' })
      const kind = await historyKindOf(db, key as string, workspace())
      const compared =
        kind && (await maySee(principal, key as string, kind))
          ? await compareVersions(
              db,
              key as string,
              from === 'none' ? undefined : from,
              to,
              url.searchParams.get('show') ?? 'all',
              workspace(),
            )
          : undefined
      return compared ? Response.json(compared) : notHere('There is no such version')
    }),
    // Story 675: what changed the page, newest first.
    any('content/:key/changes', 'allowed', async ({ request, url, principal }, { key }) => {
      if (!isKey(key)) return undefined
      const refusal = historyRefusal(principal)
      if (refusal) return refusal
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      const found = (await maySee(principal, key as string, 'document'))
        ? await pageChanges(db, key as string, {
            skip: Math.max(0, Number(url.searchParams.get('skip')) || 0),
            take: Math.min(100, Math.max(1, Number(url.searchParams.get('take')) || 5)),
          })
        : undefined
      return found ? Response.json(found) : notHere('There is no such page')
    }),
    any('content/:key/changes/:id', 'allowed', async ({ request, principal }, { key, id }) => {
      if (!isKey(key) || !/^(workspace|version)-[0-9a-f-]+$/i.test(id ?? '')) return undefined
      const refusal = historyRefusal(principal)
      if (refusal) return refusal
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      const found = (await maySee(principal, key as string, 'document'))
        ? await pageChange(db, key as string, id as string)
        : undefined
      return found ? Response.json(found) : notHere('There is no such change')
    }),
    any(
      'content/:key/changes/:id/comments',
      'allowed',
      async ({ request, principal }, { key, id }) => {
        if (!isKey(key) || !/^workspace-[0-9a-f-]+$/i.test(id ?? '')) return undefined
        const refusal = historyRefusal(principal)
        if (refusal) return refusal
        if (request.method !== 'GET') return new Response(null, { status: 405 })
        const threads = (await maySee(principal, key as string, 'document'))
          ? await mergedThreads(db, key as string, (id as string).slice('workspace-'.length))
          : undefined
        return threads ? Response.json({ threads }) : notHere('There is no such change')
      },
    ),
    any('content/versions/:id', 'allowed', async ({ request, url, principal }, { id }) => {
      if (!/^\d+$/.test(id ?? '')) return undefined
      const refusal = historyRefusal(principal)
      if (refusal) return refusal
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      const shown = await pageVersion(db, id as string, {
        diff: url.searchParams.get('diff') === 'true',
        workspace: workspace(),
      })
      return shown && (await maySeeVersion(principal, shown.page.key))
        ? Response.json(shown)
        : notHere('There is no such version')
    }),
    // Story 691: what rolling back to it changes, as the draft stands, Main's changes since marked.
    any('content/versions/:id/rolls-back', 'allowed', async ({ request, principal }, { id }) => {
      if (!/^\d+$/.test(id ?? '')) return undefined
      const refusal = historyRefusal(principal)
      if (refusal) return refusal
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      const version = await versionOwner(id as string)
      const found =
        version && (await maySee(principal, version.key, version.kind))
          ? await rollsBack(db, id as string, workspace())
          : undefined
      return found ? Response.json(found) : notHere('There is no such version')
    }),
    // Read with a body, as it takes the scope a rollback does.
    any('content/versions/:id/plan', 'allowed', ({ request, principal }, { id }) => {
      if (!/^\d+$/.test(id ?? '')) return undefined
      const refusal = historyRefusal(principal)
      if (refusal) return refusal
      return request.method === 'POST'
        ? rollbackPlan(request, principal, id as string)
        : new Response(null, { status: 405 })
    }),
    any('content/versions/:id/:action', 'content', ({ request, principal }, { id, action }) => {
      if (!/^\d+$/.test(id ?? '') || (action !== 'rollback' && action !== 'keep')) return undefined
      const refusal = historyRefusal(principal)
      if (refusal) return refusal
      if (action === 'rollback' && request.method === 'POST')
        return rollback(request, principal, id as string)
      if (action === 'keep' && request.method === 'PUT')
        return keep(request, principal, id as string)
      return new Response(null, { status: 405 })
    }),
    any('recycle-bin', 'allowed', async ({ request, url, principal }) => {
      if (principal.ci) return ciRefused()
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      const kinds = kindsFor(principal, url.searchParams.get('kind'))
      if (kinds instanceof Response) return kinds
      const days = url.searchParams.get('olderThan')
      if (days !== null && !/^\d+$/.test(days))
        return problem(400, { code: 'bad-query', title: 'olderThan is a whole number of days' })
      return Response.json(
        await binTold(db, {
          kinds,
          ...(days !== null ? { olderThanDays: Number(days) } : {}),
          recycleBinDays: options.recycleBinDays,
          opens: opensTo(principal),
        }),
      )
    }),
    any('recycle-bin/:key/restore', 'content', ({ request, principal }, { key }) => {
      if (!isKey(key)) return undefined
      if (principal.ci) return ciRefused()
      return request.method === 'POST'
        ? restore(request, principal, key as string)
        : new Response(null, { status: 405 })
    }),
    any('recycle-bin/jobs/:id', 'allowed', ({ request, principal }, { id }) => {
      if (!isKey(id)) return undefined
      if (principal.ci) return ciRefused()
      return request.method === 'GET'
        ? restoreJob(principal, id as string)
        : new Response(null, { status: 405 })
    }),
  ])

  return {
    routes,

    /** Answers one of these routes, or undefined when `what` is none of them. */
    handle(
      request: Request,
      url: URL,
      principal: Principal,
      what: string,
    ): Promise<Response | undefined> {
      return routes.handle(request, what, { request, url, principal }, options.gate)
    },
  }
}
