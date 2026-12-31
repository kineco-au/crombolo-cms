/**
 * The remote protocol's routes for the media library and for showing a page
 * (story 355): media listed, found, shown with what uses it, changed, given a
 * new file, folders made, and who may see an item read and set, through the core
 * the command line uses; and a page as `content show` gives it. Each answers as
 * the signed-in person, within their start nodes; CI is refused, since these act
 * for a person. An item is named by its key or its path, encoded as one segment.
 */
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { type MediaOperations, userActor } from '@crombolo/content'
import { ObjectTypes } from '@crombolo/core'
import { type Db, describeRefFailure, type Workspace } from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { PAGES_NEEDED } from './content-commands/library.ts'
import { resolveWithin } from './content-commands/reach.ts'
import type { MediaFileStore } from './media-files.ts'
import { mediaStorage } from './media-history.ts'
import { createMediaHistoryAnswers } from './media-history-routes.ts'
import {
  findMedia,
  listMedia,
  MediaLibraryError,
  type MediaWriter,
  makeFolders,
  mediaAccess,
  mediaNode,
  parseFocalPoint,
  readAccessChange,
  referencesTo,
  setMediaAccess,
  showMedia,
  updateMedia,
} from './media-library.ts'
import type { RemoteContext } from './remote-context.ts'
import { createMediaTransferAnswers, MEDIA_TRANSFER } from './remote-media-transfer.ts'
import { any, type Gate, type Params, routeTable } from './route-table.ts'
import { inSettingsPlace, type SettingsScope } from './settings-edits.ts'
import { pageShown } from './undo.ts'
import { takesUpTo } from './upload-limit.ts'

interface Problem {
  code: string
  title: string
  detail?: string
}

export interface MediaLibraryRouteOptions {
  db: Db
  media: MediaOperations
  files(): Promise<MediaFileStore>
  problem(status: number, body: Problem): Response
  /** A refusal when the site's remote access level takes no changes to content. */
  levelRefusal(): Response | undefined
  /** Streams a request's body to a file, refusing one past the site's upload limit. */
  receive(request: Request, path: string): Promise<{ sha256: string; size: number } | undefined>
  /** Told after an item's permissions change, for the media cache here. */
  onAccessChange?(key: string): void | Promise<void>
  /** This server's name, on the cache instruction a permissions change appends. */
  nodeId?: string
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
  /** The largest file taken, in bytes. */
  maxUploadBytes?: number
  /** Story 845: the workspace a request names, with its media, or why not. */
  inWorkspace?(
    request: Request,
    principal: Principal,
  ): Promise<{ id: number; media: MediaOperations; workspace: Workspace } | Response | undefined>
  /** Story 1120: the workspace a page's request names, or why not. */
  pageWorkspace?(request: Request, principal: Principal): Promise<Workspace | Response | undefined>
  /** Story 544: where an item's permissions are read and set, Main or the workspace named. */
  settingsScope?: SettingsScope
}

/** The header a new file's name comes in, encoded as a URI component. */
export const FILE_NAME_HEADER = 'crombolo-file-name'

const STATUS: Record<MediaLibraryError['kind'], [number, string]> = {
  not_found: [404, 'not-found'],
  usage: [400, 'bad-request'],
  refused: [422, 'refused'],
  forbidden: [403, 'forbidden'],
  covered: [409, 'covered'],
}

const body = async (request: Request): Promise<Record<string, unknown> | undefined> => {
  const read = await request.json().catch(() => undefined)
  return read && typeof read === 'object' ? (read as Record<string, unknown>) : undefined
}

export function createMediaLibraryRoutes(options: MediaLibraryRouteOptions) {
  const { db, problem } = options
  const refused = (error: unknown): Response => {
    if (!(error instanceof MediaLibraryError)) throw error
    const [status, code] = STATUS[error.kind]
    return problem(status, {
      code,
      title: error.message,
      ...(error.hint ? { detail: error.hint } : {}),
    })
  }
  const actorOf = (principal: Principal, request: Request) =>
    userActor(principal, {
      source: 'request',
      forwardedFor: request.headers.get('x-forwarded-for'),
    })
  const paging = (url: URL) => ({
    skip: Number(url.searchParams.get('skip')) || 0,
    take: Number(url.searchParams.get('take')) || 25,
  })
  const notAllowed = () => new Response(null, { status: 405 })

  /** CI, those without the Media section, and a write below the level are refused first. */
  function mediaRefusal(request: Request, principal: Principal): Response | undefined {
    const reading = request.method === 'GET'
    if (principal.ci)
      return problem(403, {
        code: 'ci-cannot-change-media',
        title: reading ? 'Reading media needs a person' : 'Changing media needs a person',
        detail: 'Sign in as yourself: CI cannot do this.',
      })
    if (!hasSection(principal, 'media'))
      return problem(403, { code: 'forbidden', title: 'You may not see media here' })
    if (!reading) {
      const level = options.levelRefusal()
      if (level) return level
    }
    return undefined
  }

  type Actor = ReturnType<typeof actorOf>

  /** A media route: its refusals first, then `answer`, the library's errors said. */
  const media =
    (
      answer: (
        context: RemoteContext,
        actor: Actor,
        ref: string,
        params: Params,
      ) => Response | Promise<Response>,
    ) =>
    async (context: RemoteContext, params: Params): Promise<Response> => {
      try {
        const refusal = mediaRefusal(context.request, context.principal)
        if (refusal) return refusal
        return await answer(
          context,
          actorOf(context.principal, context.request),
          params.ref ?? '',
          params,
        )
      } catch (error) {
        return refused(error)
      }
    }

  async function listed(context: RemoteContext, actor: Actor): Promise<Response> {
    const { request, url, principal } = context
    if (request.method !== 'GET') return notAllowed()
    const named = await options.inWorkspace?.(request, principal)
    if (named instanceof Response) return named
    const query = {
      under: url.searchParams.get('under') || undefined,
      type: url.searchParams.get('type') || undefined,
      culture: url.searchParams.get('culture') || undefined,
      ...paging(url),
    }
    const name = url.searchParams.get('name')
    return Response.json(
      name !== null
        ? await findMedia(db, actor, { ...query, name }, named?.id)
        : await listMedia(db, actor, query, named?.id),
    )
  }

  /** Where a request changes media: the workspace its header names, or Main. */
  async function writer({ request, principal }: RemoteContext): Promise<MediaWriter | Response> {
    const named = await options.inWorkspace?.(request, principal)
    if (named instanceof Response) return named
    return {
      db,
      media: named?.media ?? options.media,
      files: await options.files(),
      workspace: named?.workspace,
    }
  }

  async function folders(context: RemoteContext, actor: Actor): Promise<Response> {
    const { request } = context
    if (request.method !== 'POST') return notAllowed()
    const path = (await body(request))?.path
    if (typeof path !== 'string')
      return problem(400, { code: 'bad-request', title: 'Send the path of the folder to make' })
    const into = await writer(context)
    if (into instanceof Response) return into
    return Response.json(await makeFolders(into, actor, path))
  }

  async function item(context: RemoteContext, actor: Actor, ref: string): Promise<Response> {
    const { request, url } = context
    const into = await writer(context)
    if (into instanceof Response) return into
    if (request.method === 'GET')
      return Response.json(
        await showMedia(db, actor, ref, {
          workspace: into.workspace,
          references: url.searchParams.get('references') === 'true',
          culture: url.searchParams.get('culture') || undefined,
          ...paging(url),
        }),
      )
    if (request.method !== 'PATCH') return notAllowed()
    const asked = await body(request)
    if (!asked) return problem(400, { code: 'bad-request', title: 'Send the change to make' })
    const focal = typeof asked.focal === 'string' ? parseFocalPoint(asked.focal) : undefined
    if (asked.focal !== undefined && !focal)
      return problem(400, {
        code: 'bad-request',
        title: 'focal is two numbers from 0 to 1, as 0.4,0.6',
      })
    for (const field of ['name', 'alt', 'culture'] as const)
      if (asked[field] !== undefined && typeof asked[field] !== 'string')
        return problem(400, { code: 'bad-request', title: `${field} is text` })
    const set = asked.set === undefined ? [] : Object.entries(asked.set ?? {})
    if (set.some(([, value]) => typeof value !== 'string'))
      return problem(400, { code: 'bad-request', title: 'set is text by property' })
    return Response.json(
      await updateMedia(
        into,
        actor,
        ref,
        {
          ...(typeof asked.culture === 'string' ? { culture: asked.culture } : {}),
          ...(asked.remove === true ? { remove: true } : {}),
          ...(set.length > 0 ? { set: set as Array<[string, string]> } : {}),
          ...(typeof asked.name === 'string' ? { name: asked.name } : {}),
          ...(typeof asked.alt === 'string' ? { alt: asked.alt } : {}),
          ...(focal ? { focal } : {}),
        },
        { dryRun: asked.dryRun === true },
      ),
    )
  }

  async function file(context: RemoteContext, actor: Actor, ref: string): Promise<Response> {
    const { request, url } = context
    if (request.method !== 'PUT') return notAllowed()
    const into = await writer(context)
    if (into instanceof Response) return into
    const name = decodeURIComponent(request.headers.get(FILE_NAME_HEADER) ?? '').trim()
    if (!name)
      return problem(400, { code: 'bad-request', title: `${FILE_NAME_HEADER} names the file` })
    const local = join(tmpdir(), `crombolo-remote-file-${crypto.randomUUID()}`)
    try {
      let received: { size: number } | undefined
      try {
        received = await options.receive(request, local)
      } catch {
        return problem(413, {
          code: 'too-large',
          title: 'The file is larger than this remote takes',
          ...(options.maxUploadBytes === undefined
            ? {}
            : { detail: takesUpTo(options.maxUploadBytes) }),
        })
      }
      if (!received)
        return problem(400, { code: 'body-required', title: 'The request carried no file' })
      const file = new File([await Bun.file(local).bytes()], name)
      return Response.json(
        await updateMedia(
          into,
          actor,
          ref,
          { file, culture: url.searchParams.get('culture') || undefined },
          { dryRun: url.searchParams.get('dryRun') === 'true' },
        ),
      )
    } finally {
      await rm(local, { force: true })
    }
  }

  /** An item's permissions, where the request works (story 544). */
  const access = (remote: RemoteContext, actor: Actor, ref: string): Promise<Response> =>
    inSettingsPlace(
      options.settingsScope,
      remote.request,
      remote.principal as unknown as Parameters<SettingsScope>[1],
      () => accessHere(remote, actor, ref),
    )

  async function accessHere(
    { request, principal }: RemoteContext,
    actor: Actor,
    ref: string,
  ): Promise<Response> {
    const context = { db, onChange: options.onAccessChange, nodeId: options.nodeId }
    if (request.method === 'GET') return Response.json(await mediaAccess(context, actor, ref))
    if (request.method !== 'PUT') return notAllowed()
    const change = readAccessChange(await body(request))
    if (typeof change === 'string') return problem(400, { code: 'bad-request', title: change })
    const set = await setMediaAccess(context, actor, ref, change)
    await recordAudit(db, {
      category: 'media',
      action: 'SetPermissions',
      entityType: 'MediaAccess',
      entityKey: set.key,
      entityName: set.path,
      detail: set.summary,
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      ipAddress: null,
      forwardedFor: request.headers.get('x-forwarded-for'),
    })
    return Response.json(set)
  }

  const ofItem = (answer: keyof ReturnType<typeof createMediaHistoryAnswers>) =>
    media(async (context, actor, ref, params) => {
      const place = await writer(context)
      if (place instanceof Response) return place
      const workspace = place.workspace?.id
      const answers = createMediaHistoryAnswers({
        db,
        media: place.media,
        files: options.files,
        problem,
        workspace: () => workspace,
      })
      return answers[answer](context, actor, await mediaNode(db, actor, ref, workspace), params)
    })

  async function contentRoute(
    request: Request,
    url: URL,
    principal: Principal,
    named: string,
  ): Promise<Response> {
    if (request.method !== 'GET') return notAllowed()
    if (principal.ci)
      return problem(403, {
        code: 'ci-cannot-read-pages',
        title: 'Reading pages needs a person',
        detail: 'Sign in as yourself: CI cannot do this.',
      })
    if (!hasSection(principal, 'pages'))
      return problem(403, { code: 'forbidden', title: PAGES_NEEDED })
    const ref = named
    const place = await options.pageWorkspace?.(request, principal)
    if (place instanceof Response) return place
    // One they may not open is answered as one that is not there.
    const resolved = await resolveWithin(db, principal, [ObjectTypes.Document], ref, place?.id)
    if (!resolved.ok)
      return problem(404, { code: 'not-found', title: describeRefFailure(ref, resolved) })
    const { node } = resolved
    const page = await pageShown(db, node.key, place)
    if (!page) return problem(404, { code: 'not-found', title: `"${ref}" is not a page.` })
    return Response.json({
      ...page,
      workspace: place?.name ?? null,
      ...(url.searchParams.get('references') === 'true'
        ? { references: await referencesTo(db, node.key, principal, paging(url)) }
        : {}),
    })
  }

  const transfer = createMediaTransferAnswers({ ...options, body, notAllowed })

  const routes = routeTable<RemoteContext>([
    // Story 845: files in, and files out.
    any('media-import', 'content', media(transfer.begin)),
    any('media-import/folder', 'content', media(transfer.folder)),
    any('media-import/owner', 'content', media(transfer.owner)),
    any('media-import/file', 'content', media(transfer.file)),
    any('media-files', 'content', media(transfer.listed)),
    any('media-files/:ref', 'content', media(transfer.sent)),
    any('media-items', 'content', media(listed)),
    any('media-items/folders', 'content', media(folders)),
    any('media-items/:ref', 'content', media(item)),
    any('media-items/:ref/file', 'content', media(file)),
    // Every write sets the item's rule, which a change carries.
    any('media-items/:ref/access', 'content', media(access)),
    any('media-items/:ref/history', 'content', ofItem('history')),
    any('media-items/:ref/compare', 'content', ofItem('compare')),
    any('media-items/:ref/versions/:id', 'content', ofItem('version')),
    any('media-items/:ref/versions/:id/plan', 'content', ofItem('plan')),
    any('media-items/:ref/versions/:id/rollback', 'content', ofItem('rollback')),
    any(
      'media-storage',
      'content',
      media(async ({ request }) =>
        request.method === 'GET'
          ? Response.json(await mediaStorage(db, await options.files()))
          : notAllowed(),
      ),
    ),
    any(
      'media-items/:ref/*rest',
      'allowed',
      media(() => problem(404, { code: 'not-found', title: 'There is nothing here' })),
    ),
    any('content-items/:ref', 'allowed', async ({ request, url, principal }, { ref }) => {
      try {
        return await contentRoute(request, url, principal, ref as string)
      } catch (error) {
        return refused(error)
      }
    }),
  ])

  return {
    /** The capabilities these routes add to discovery. */
    capabilities: [
      'media-library',
      'media-access',
      'media-history',
      MEDIA_TRANSFER,
      'content-show',
    ],

    /** Whether a principal may use the media routes: a person with the Media section. */
    mayMedia: (principal: Principal) => !principal.ci && hasSection(principal, 'media'),

    /** Whether a principal may show pages: a person with the Content section. */
    mayContent: (principal: Principal) => !principal.ci && hasSection(principal, 'site'),

    /** Whether a request is a new file, streamed past the usual body limit. */
    isUpload: (what: string, method: string) =>
      method === 'PUT' && /^(media-items\/[^/]+|media-import)\/file$/.test(what),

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
