/**
 * A workspace's renders, in a process of its own (story 378). Started by the
 * server for a workspace that changed its views, it opens its own connection to
 * the site's database, builds the workspace's published cache and views from
 * what the workspace holds, and renders the pages it is asked for. A template
 * that hangs, crashes or grows only takes this process with it.
 *
 * Messages, over Bun's IPC: `init` (the database, the workspace, where to write
 * its views), then `render` with an id; it answers `ready`, `rendered` with the
 * same id, and `memory` now and then. While a page renders it may send `ask`, a call
 * of the site's services (story 717), answered by `answered` with the call's id.
 * Story 724: `act` runs one of the workspace's own actions for a post, answered by
 * `acted`, its services asked of the node the same way.
 * Story 755: `views` brings its views up to date and draws nothing, answered by `rendered`. It
 * sends `build` for the islands of a generation, answered by `built` once the node has built
 * them, or could not.
 * Story 772: `after-asked` tells of an `after()`, which `after` has it run once the node has sent
 * the answer (`workspace-afters.ts`).
 * Story 769: `route` runs one of the workspace's own routes, answered by `routed` before its body,
 * which is streamed (`workspace-streams.ts`), and by `route-over` once it has ended; `try-modules`
 * says what its routes and middleware would be with files changed.
 * Story 771: `middleware` runs one of its own middleware, answered by `middled` and `route-over`;
 * each `next()` goes to the node as `middleware-next`, answered by `middleware-nexted`.
 * Story 803: a call with `logs` has what its code writes sent as `logged`, all of it before its answer.
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import {
  type CookieOptions,
  type DrawnReport,
  type InterceptedOperation,
  type InterceptPlace,
  isOutcome,
  KEEP_ENTRIES_ACTION,
  Ok,
  type RefusalStatus,
  refuseAfterAnswer,
} from '@crombolo/common'
import type { SiteForms } from '@crombolo/core'
import {
  connect,
  type Db,
  type DialectName,
  followRaised,
  type NodeSchemaState,
  type WorkspaceScope,
} from '@crombolo/data/store'
import {
  contentForNode,
  type DrawEmail,
  interceptionScope,
  MediaCache,
  type PageActions,
  PublishedCache,
  type PublishedNode,
  type RenderRequest,
  type RequestMember,
  requestScope,
  type SeoSiteDefaults,
  sendingLines,
  setActionFormSigner,
  type WrittenLines,
} from '@crombolo/render'
import {
  createMediaSource,
  createPublishedContentSource,
  loadDraftNode,
} from './adapters/documents.ts'
import { refuseHeadersAfter } from './after.ts'
import { type ActionPost, type PostAsks, postAsks, runPosted } from './form-posts.ts'
import { configureLinesAlone } from './logging.ts'
import { errorSaid } from './lost-text.ts'
import { requestCookies } from './middleware.ts'
import { revivedNode } from './scratch-pages.ts'
import { formSigningSecret } from './signing.ts'
import { signActionForm } from './site-forms.ts'
import { siteSearchFor } from './site-search.ts'
import { VERSION } from './version.ts'
import {
  askedAs,
  type ChildAfter,
  type ChildAfterAsked,
  type ChildAfterOver,
  type ChildAfterRan,
  createChildAfters,
} from './workspace-afters.ts'
import {
  type ChildMiddled,
  type ChildMiddleware,
  type ChildMiddlewareCut,
  type ChildMiddlewareReady,
  type ChildNext,
  type ChildNexted,
  type CrossedPage,
  createChildMiddleware,
  type PlainMiddleware,
  plainMiddleware,
} from './workspace-middleware-calls.ts'
import { FormPostRefused } from './workspace-posts.ts'
import {
  type ChildRoute,
  type ChildRouteCut,
  type ChildRouted,
  type ChildRouteHeard,
  type ChildRouteOver,
  createChildRoutes,
  type PlainRoute,
  plainRoute,
} from './workspace-route-calls.ts'
import {
  askStaff,
  createProcessServices,
  processExtensionFields,
  processInterceptionScope,
  processPostEntries,
  type ServiceAnswer,
  type ServiceCall,
  type ServicesInit,
} from './workspace-services.ts'
import { type BodyMessage, createBodies, isBodyMessage } from './workspace-streams.ts'
import { createWorkspaceViews } from './workspace-views.ts'

/** The media a process keeps: a workspace's few pages, not a site's. */
const MEDIA_CACHE_BYTES = 8 * 1024 * 1024

export interface ChildInit {
  type: 'init'
  dialect: DialectName
  sqliteFile: string
  workspace: WorkspaceScope
  nodeState: NodeSchemaState
  nodeId: string
  environment?: string
  /** Where its views are written: `<componentsCacheDir>-workspaces`. */
  componentsCacheDir: string
  /** Main's components. */
  componentsDir: string
  /** The site's definitions, which hold its member types. */
  schemaDir: string
  /** Where the back office is, which no route may take. */
  backOfficePath: string
  /** `CROMBOLO_COMPONENT_MIDDLEWARE`. */
  componentMiddleware: boolean
  renderTimeoutMs: number
  services: ServicesInit
  /** Story 727: the site's config gives a rule for where to intercept, which the node asks. */
  siteRule?: boolean
  /** The least severe event the site logs. */
  logLevel?: Parameters<typeof configureLinesAlone>[0]
  /** The manifest Main's pages name where Vite builds its islands (story 755). */
  viteIslands?: string
}

/** What of a render's request can cross to the process: plain values only. */
export type PlainRequest = Pick<
  RenderRequest,
  | 'member'
  | 'origin'
  | 'url'
  | 'preview'
  | 'developer'
  | 'antiforgery'
  | 'part'
  | 'product'
  | 'order'
  | 'outcome'
> & {
  seo?: SeoSiteDefaults
  headers?: Array<[string, string]>
  flash?: PageActions['flash']
  place?: string
}

/** A form's field as it crosses: its text, or a file's name, type and bytes. */
export type PlainField = [string, string | { file: string; type: string; data: string }]

/** Story 724: a post to one of the workspace's own actions. */
export interface ChildAct {
  type: 'act'
  id: number
  /** The action's id: `profile.save`. */
  action: string
  form: PlainField[]
  /** The form a component drew it came from, and the step it checks (story 741). */
  post?: ActionPost
  request: { url: string; headers: Array<[string, string]>; address?: string; host?: string }
  member?: RequestMember
  preview: boolean
  /** The workspace's name, as the action is told it. */
  workspace: string
  revision: string
  /** Story 802: whether the post is watched, and so told what its form asks. */
  watched?: true
  logs?: true
}

/** What an action answered, as plain values. */
export interface ChildActed {
  type: 'acted'
  id: number
  /** `missing`: it has no such action; `unloaded`: none of its actions could be loaded. */
  status: 'missing' | 'unloaded' | 'ok' | 'outcome' | 'response' | 'value' | 'error'
  value?: unknown
  outcome?: {
    status: number
    message?: string
    errors?: Array<{ field: string; message: string }>
    location?: string
  }
  response?: { status: number; headers: Array<[string, string]>; body: string }
  /** Story 742: it is no post of a form sent to this action, which was not run. */
  refused?: { status: RefusalStatus; message: string }
  error?: string
  cookies?: Array<[string, string, CookieOptions]>
  /** Story 725: what the action did not perform, for the node to log and list. */
  intercepted?: InterceptedOperation[]
  /** What the form of a watched post asks. */
  asks?: PostAsks
}

export interface ChildRender {
  type: 'render'
  id: number
  /** The page, its access already settled by the node: published, or its draft for a preview. */
  key: string
  culture: string | null
  draft: boolean
  request: PlainRequest
  /** The workspace's revision now: when it moved, the cache starts again. */
  revision: string
  /** Whether the page has the site's services: whoever asked for it gave them. */
  site: boolean
  /** Story 725: where the page is, for what its templates wrap with `interceptable`. */
  place?: InterceptPlace
  /** Story 726: the page as the visit's scratch store has it, and its address. */
  node?: PublishedNode
  url?: string
  logs?: true
}

/** Story 803: what the code of a call has written since it last said. */
export interface ChildLogged extends WrittenLines {
  type: 'logged'
  id: number
}

/** Story 755: its views brought up to date, for a file of them another node was asked for. */
export interface ChildViews {
  type: 'views'
  id: number
}

/** A generation's routes (story 769) and middleware (story 771), as the node is told of them. */
export interface PlainModules {
  generation: string
  routes: PlainRoute[]
  middleware: PlainMiddleware[]
}

/** Story 769: its modules with files changed, by path under `components/`; nothing is kept. */
export interface ChildTryModules {
  type: 'try-modules'
  id: number
  changes: Array<[string, string | null]>
}

/** What `try-modules` came to; `error` where its views could not be read at all. */
export interface ChildTriedModules {
  type: 'tried-modules'
  id: number
  routes: { routes: PlainRoute[]; problems: string[] }
  middleware: { middleware: PlainMiddleware[]; problems: string[] }
  error?: string
}

/** The node's answer to a `build`: the islands are in place, or it logged why not. */
export interface ChildBuilt {
  type: 'built'
  hash: string
}

/** The node's answer to an `ask`. */
export interface ChildAnswered {
  type: 'answered'
  call: number
  answer: ServiceAnswer
}

type ChildMessage =
  | ChildInit
  | ChildRender
  | ChildAct
  | ChildViews
  | ChildBuilt
  | ChildAnswered
  | ChildAfter
  | ChildAfterOver
  | ChildRoute
  | ChildRouteCut
  | ChildTryModules
  | ChildMiddleware
  | ChildMiddlewareCut
  | ChildNexted
  | BodyMessage

export type ChildAnswer =
  | BodyMessage
  | ChildRouted
  | ChildRouteOver
  | ChildRouteHeard
  | ChildTriedModules
  | ChildMiddlewareReady
  | ChildNext
  | ChildMiddled
  | ChildActed
  | ChildLogged
  | ChildAfterAsked
  | ChildAfterRan
  | { type: 'ready' }
  | { type: 'memory'; rss: number }
  | { type: 'build'; hash: string }
  | ({ type: 'ask'; id: number; call: number } & ServiceCall)
  | {
      type: 'rendered'
      id: number
      status: 'ok' | 'notFound' | 'noTemplate' | 'redirect' | 'outcome' | 'error'
      html?: string
      error?: string
      location?: string
      personal?: boolean
      revalidate?: number | false
      memberFiles?: string[]
      outcome?: { status: number; message?: string; location?: string }
      /** Story 799: what drew it, where that was asked for. */
      drawn?: DrawnReport
      /** Story 725: what its templates did not perform, for the node to log and list. */
      intercepted?: InterceptedOperation[]
      /** Story 748: what the forms of its views say, where only they were asked for. */
      siteForms?: SiteForms
      /** Its routes and middleware, asked for the same way, or why it has none to run. */
      modules?: PlainModules | { unloaded: string }
    }

let db: Db | undefined
let cache: PublishedCache | undefined
let views: ReturnType<typeof createWorkspaceViews> | undefined
let workspace: WorkspaceScope | undefined
let revision = ''
let schema: { nodeState: NodeSchemaState; nodeId: string } | undefined

let services: ReturnType<typeof createProcessServices> | undefined
let siteRule = false
const asked = new Map<number, (answer: ServiceAnswer) => void>()
let nextCall = 1
/** The generations whose islands the node is building. */
const building = new Map<string, () => void>()

/** What sends the lines a call has written so far, by its id. */
const unsent = new Map<number, () => void>()

const send = (answer: ChildAnswer) => {
  if ('id' in answer && answer.type !== 'logged') unsent.get(answer.id)?.()
  return process.send?.(answer)
}

/** Runs the code of a call, sending what it writes where that is asked for. */
async function logged<T>(
  { id, logs }: { id: number; logs?: true },
  run: () => Promise<T>,
): Promise<T> {
  if (!logs) return run()
  try {
    return await sendingLines(
      (lines) => void send({ type: 'logged', id, ...lines }),
      (flush) => {
        unsent.set(id, flush)
        return run()
      },
    )
  } finally {
    unsent.delete(id)
  }
}

const afters = createChildAfters(send, logged)
const bodies = createBodies(send)

/** One call of the site's services, made on the node for the page rendering here. */
function ask(id: number, call: ServiceCall): Promise<ServiceAnswer> {
  return new Promise((resolve, reject) => {
    const number = nextCall++
    asked.set(number, resolve)
    try {
      send({ type: 'ask', id: askedAs(id), call: number, ...call })
    } catch {
      asked.delete(number)
      reject(
        new Error(`site().${call.path.join('.')} was given something other than plain values.`),
      )
    }
  })
}

/** The page rendering, for what its forms' fields ask of the node. */
const drawing = new AsyncLocalStorage<number>()

const extensionFields = processExtensionFields((call) => ask(drawing.getStore() ?? 0, call))

async function init(message: ChildInit) {
  db = await connect({ dialect: message.dialect, file: message.sqliteFile, poolSize: 2 })
  workspace = message.workspace
  siteRule = message.siteRule === true
  configureLinesAlone(message.logLevel ?? 'info')
  schema = {
    nodeState: message.nodeState,
    nodeId: message.nodeId,
    ...(message.environment ? { environment: message.environment } : {}),
  }
  cache = new PublishedCache(
    createPublishedContentSource(db, {
      nodeState: message.nodeState,
      follow: (reader) => followRaised(reader, message.nodeState, VERSION),
      workspace: workspace.id,
      ...(message.environment ? { environment: message.environment } : {}),
    }),
    {
      media: new MediaCache(
        createMediaSource(db, { nodeState: message.nodeState, nodeId: message.nodeId }),
        { budgetBytes: MEDIA_CACHE_BYTES },
      ),
      readersWait: true,
    },
  )
  const secret = await formSigningSecret(db)
  setActionFormSigner((form, place) => signActionForm(secret, form, place))
  services = createProcessServices({ db, cache, init: message.services })
  views = createWorkspaceViews({
    db,
    config: {
      componentsCacheDir: message.componentsCacheDir,
      componentsDir: message.componentsDir,
      schemaDir: message.schemaDir,
      backOfficePath: message.backOfficePath,
      componentMiddleware: message.componentMiddleware,
      renderTimeoutMs: message.renderTimeoutMs,
    },
    cache,
    extensionFields,
    ...(message.viteIslands ? { viteIslands: message.viteIslands } : {}),
    buildIslands: (_workspace, hash) =>
      new Promise((resolve) => {
        building.set(hash, resolve)
        send({ type: 'build', hash })
      }),
  })
  send({ type: 'ready' })
  setInterval(() => send({ type: 'memory', rss: process.memoryUsage().rss }), 2000).unref()
}

/** A place in this workspace, with its key. */
const placeHere = (place: InterceptPlace): InterceptPlace =>
  workspace && place.workspace !== undefined ? { ...place, workspaceKey: workspace.key } : place

/** The page to render: the published one, or its draft as preview shows it. */
async function contentOf(message: CrossedPage & { draft?: boolean }) {
  if (!cache || !db || !schema || !workspace) return undefined
  if (message.node) {
    const snapshot = await cache.snapshot()
    const node = revivedNode(message.node)
    return contentForNode(
      node,
      message.url ?? `/${message.node.key}`,
      message.culture,
      snapshot.languages,
    )
      .withValueContext(await cache.valueContext(message.culture))
      .withAncestors(await cache.ancestorsOf(node, message.culture))
  }
  const published = await cache.byKey(message.key, message.culture)
  if (!message.draft) return published
  const draft = await loadDraftNode(db, message.key, { ...schema, workspace: workspace.id })
  if (!draft) return undefined
  const snapshot = await cache.snapshot()
  return contentForNode(
    draft,
    published?.url ?? `/${draft.key}`,
    message.culture,
    snapshot.languages,
  )
    .withValueContext(await cache.valueContext(message.culture))
    .withAncestors(await cache.ancestorsOf(draft, message.culture))
}

async function render(message: ChildRender) {
  if (!cache || !views || !workspace || !db) return
  bringCache(message.revision)
  try {
    const renderer = await views.rendererFor(workspace, cache)
    const content = await contentOf(message)
    if (!renderer || !content) {
      send({ type: 'rendered', id: message.id, status: 'notFound' })
      return
    }
    const { headers, flash, place, ...plain } = message.request
    const request: RenderRequest = {
      ...plain,
      ...(flash || place
        ? { actions: { ...(flash ? { flash } : {}), ...(place ? { place } : {}) } }
        : {}),
      ...(headers ? { headers: new Headers(headers) } : {}),
      search: siteSearchFor(db, cache, plain.member),
      staff: () => askStaff((call) => ask(message.id, call)),
      ...(message.site && services
        ? { site: services(plain.member, (call) => ask(message.id, call)) }
        : {}),
    }
    const intercepted: InterceptedOperation[] = []
    const draw = () =>
      drawing.run(message.id, () => renderer.renderModel(content, message.culture, request))
    const { place: at } = message
    const result = await logged(message, () =>
      at
        ? interceptionScope(
            processInterceptionScope(placeHere(at), intercepted, siteRule, (call) =>
              ask(message.id, call),
            ),
            draw,
          )
        : draw(),
    )
    const answer: ChildAnswer = { type: 'rendered', id: message.id, status: result.status }
    if (result.status === 'ok' || result.status === 'outcome') {
      answer.personal = result.personal
      if (result.revalidate !== undefined) answer.revalidate = result.revalidate
      if (result.memberFiles) answer.memberFiles = result.memberFiles
    }
    if (result.status === 'ok') answer.html = result.html
    if (result.drawn) answer.drawn = result.drawn
    if (intercepted.length > 0) answer.intercepted = intercepted
    if (result.status === 'error') answer.error = result.error.message
    if (result.status === 'redirect') answer.location = result.location
    if (result.status === 'outcome')
      answer.outcome = {
        status: result.outcome.status,
        ...(result.outcome.message ? { message: result.outcome.message } : {}),
        ...(result.outcome.location ? { location: result.outcome.location } : {}),
      }
    send(answer)
  } catch (error) {
    send({ type: 'rendered', id: message.id, status: 'error', error: errorSaid(error) })
  }
}

/** Story 755: its views as its files are now, with what their forms say, and nothing drawn. */
async function bringViews(message: ChildViews) {
  if (!cache || !views || !workspace) return
  const answer = { type: 'rendered', id: message.id } as const
  try {
    const siteForms = (await views.formsFor(workspace, cache)) ?? NO_FORMS
    const own = await views.modulesFor(workspace, cache)
    const modules =
      own && 'generation' in own
        ? {
            generation: own.generation,
            routes: own.routes.map(plainRoute),
            middleware: own.middleware.map(plainMiddleware),
          }
        : own
    send({ ...answer, status: 'ok', siteForms, ...(modules ? { modules } : {}) })
  } catch (error) {
    send({ ...answer, status: 'error', error: errorSaid(error) })
  }
}

/** Story 769: what the workspace's routes and middleware would be with these files changed. */
async function tryModules({ id, changes }: ChildTryModules) {
  if (!cache || !views || !workspace) return
  try {
    const { routes, middleware } = await views.tryModules(workspace, new Map(changes), cache)
    send({
      type: 'tried-modules',
      id,
      routes: { routes: routes.routes.map(plainRoute), problems: routes.problems },
      middleware: {
        middleware: middleware.middleware.map(plainMiddleware),
        problems: middleware.problems,
      },
    })
  } catch (error) {
    send({
      type: 'tried-modules',
      id,
      routes: { routes: [], problems: [] },
      middleware: { middleware: [], problems: [] },
      error: errorSaid(error),
    })
  }
}

/** Starts the cache again where the workspace has moved on since. */
function bringCache(now: string) {
  if (now === revision) return
  cache?.invalidate()
  revision = now
}

/** Story 769: the workspace's own routes, each run in the place and with the services of its caller. */
const routes = createChildRoutes({
  bodies,
  send,
  async prepare(message, intercepted) {
    if (!cache || !views || !workspace || !services) return undefined
    bringCache(message.revision)
    const asked = [workspace, message.generation, message.file, message.name] as const
    let route = views.routeIn(...asked)
    if (!route) {
      // Started again since the node read them: its files have not been read yet.
      await views.modulesFor(workspace, cache)
      route = views.routeIn(...asked)
    }
    if (!route) return undefined
    const { address, host, headers } = message.request
    const site = services(message.member, (call) => ask(message.id, call), drawEmail)
    return {
      route,
      site,
      scoped: (run) =>
        interceptionScope(
          processInterceptionScope(
            placeHere({ preview: message.preview, workspace: message.workspace }),
            intercepted,
            siteRule,
            (call) => ask(message.id, call),
          ),
          () =>
            requestScope(
              {
                headers: new Headers(headers),
                ...(address ? { address } : {}),
                ...(host ? { host } : {}),
              },
              site,
              () => afters.within(message.id, run),
            ),
        ),
    }
  },
})

/** Story 771: the workspace's own middleware, each run at its request's place, as Main's are. */
const middleware = createChildMiddleware({
  bodies,
  send,
  async prepare(message, intercepted) {
    if (!cache || !views || !workspace || !services) return undefined
    bringCache(message.revision)
    const asked = [workspace, message.generation, message.file, message.exported] as const
    let loaded = views.middlewareIn(...asked)
    if (!loaded) {
      await views.modulesFor(workspace, cache)
      loaded = views.middlewareIn(...asked)
    }
    if (!loaded) return undefined
    const page = message.page && (await contentOf(message.page))
    if (message.page && !page) throw new Error('The page it is asked for could not be read.')
    const { address, host, headers } = message.request
    const site = services(message.member, (call) => ask(message.id, call), drawEmail)
    return {
      loaded,
      site,
      ...(page ? { page } : {}),
      scoped: (run) =>
        logged(message, () =>
          interceptionScope(
            processInterceptionScope(placeHere(message.place), intercepted, siteRule, (call) =>
              ask(message.id, call),
            ),
            () =>
              afters.within(message.id, run, (work) =>
                requestScope(
                  { headers: new Headers(headers), ...(address ? { address } : {}), host },
                  site,
                  work,
                ),
              ),
          ),
        ),
    }
  },
})

/** The form as it was posted, files and all. */
function formOf(fields: readonly PlainField[]): FormData {
  const form = new FormData()
  for (const [name, value] of fields)
    if (typeof value === 'string') form.append(name, value)
    else
      form.append(
        name,
        new File([Buffer.from(value.data, 'base64')], value.file, { type: value.type }),
      )
  return form
}

const NO_FORMS: SiteForms = { forms: [], problems: [] }

/** An e-mail one of its actions or routes sends, drawn with its own views. */
const drawEmail: DrawEmail = async (alias, props) =>
  (await (
    await views?.rendererFor(workspace as WorkspaceScope, cache)
  )?.renderEmail(alias, props)) ?? { status: 'missing' }

/** Story 724: one of the workspace's own actions, run for a post its site took. */
async function act(message: ChildAct) {
  const intercepted: InterceptedOperation[] = []
  let asks: PostAsks | undefined
  const answer = (said: Omit<ChildActed, 'type' | 'id'>) => {
    try {
      send({
        type: 'acted',
        id: message.id,
        ...said,
        ...(intercepted.length > 0 ? { intercepted } : {}),
        ...(asks ? { asks } : {}),
      })
    } catch {
      send({
        type: 'acted',
        id: message.id,
        ...(asks ? { asks } : {}),
        status: 'error',
        error: `The action ${message.action} answered something other than plain values, which a workspace that changed its views cannot send back.`,
      })
    }
  }
  if (!cache || !views || !workspace || !services) return
  bringCache(message.revision)
  const cookies: Array<[string, string, CookieOptions]> = []
  try {
    const registry = await views.actionsFor(workspace, cache)
    if (!registry) return answer({ status: 'unloaded' })
    const action = registry.byId(message.action)
    if (!action && message.action !== KEEP_ENTRIES_ACTION) return answer({ status: 'missing' })
    // Story 742: checked against its own forms, and its entry kept by the node that took the post.
    const said = (message.post && (await views.formsFor(workspace, cache))) ?? NO_FORMS
    if (message.watched) asks = postAsks(said, message.post)
    const posts = {
      said,
      cache,
      entries: processPostEntries((call) => ask(message.id, call)),
      extensionFields: processExtensionFields((call) => ask(message.id, call)),
    }
    const headers = new Headers(message.request.headers)
    const site = services(message.member, (call) => ask(message.id, call), drawEmail)
    const context = {
      url: new URL(message.request.url),
      cookies: requestCookies(new Request(message.request.url, { headers })),
      setCookie: (name: string, value: string, options: CookieOptions = {}) => {
        refuseAfterAnswer('setCookie()')
        cookies.push([name, value, options])
      },
      site,
      member: async () => message.member,
      signal: new AbortController().signal,
      preview: message.preview,
      workspace: message.workspace,
    }
    let result: unknown
    try {
      // Story 725: what it wraps is intercepted where it was posted from; the node logs each.
      const scope = processInterceptionScope(
        placeHere({ preview: message.preview, workspace: message.workspace }),
        intercepted,
        siteRule,
        (call) => ask(message.id, call),
      )
      result = await logged(message, () =>
        interceptionScope(scope, () =>
          requestScope(
            {
              headers,
              ...(message.request.address ? { address: message.request.address } : {}),
              ...(message.request.host ? { host: message.request.host } : {}),
            },
            site,
            () =>
              afters.within(message.id, () =>
                runPosted(posts, {
                  id: message.action,
                  action,
                  form: formOf(message.form),
                  context,
                  ...(message.post ? { post: message.post } : {}),
                }),
              ),
          ),
        ),
      )
    } catch (error) {
      if (!isOutcome(error)) throw error
      result = error
    }
    if (result instanceof Response) {
      refuseHeadersAfter(result)
      return answer({
        status: 'response',
        cookies,
        response: {
          status: result.status,
          headers: [...result.headers.entries()],
          body: Buffer.from(await result.arrayBuffer()).toString('base64'),
        },
      })
    }
    if (isOutcome(result))
      return answer({
        status: 'outcome',
        cookies,
        outcome: {
          status: result.status,
          ...(result.message !== undefined ? { message: result.message } : {}),
          ...(result.errors.length > 0 ? { errors: [...result.errors] } : {}),
          ...(result.location !== undefined ? { location: result.location } : {}),
        },
      })
    if (result instanceof Ok) return answer({ status: 'ok', cookies, value: result.value })
    answer({ status: 'value', cookies, value: result })
  } catch (error) {
    if (error instanceof FormPostRefused) {
      const { status, message = '' } = error.outcome
      return answer({ status: 'outcome', refused: { status, message } })
    }
    answer({
      status: 'error',
      cookies,
      error: error instanceof Error ? error.message : String(error),
    })
  }
}

process.on('message', (message: ChildMessage) => {
  if (isBodyMessage(message)) bodies.take(message)
  else if (message.type === 'init') void init(message)
  else if (message.type === 'route') void routes.run(message)
  else if (message.type === 'route-cut') routes.cut(message)
  else if (message.type === 'middleware') void middleware.run(message)
  else if (message.type === 'middleware-nexted') middleware.nexted(message)
  else if (message.type === 'middleware-cut') middleware.cut(message)
  else if (message.type === 'try-modules') void tryModules(message)
  else if (message.type === 'render') void render(message)
  else if (message.type === 'act') void act(message)
  else if (message.type === 'views') void bringViews(message)
  else if (message.type === 'after') void afters.run(message)
  else if (message.type === 'after-cut' || message.type === 'after-drop') afters.over(message)
  else if (message.type === 'built') {
    building.get(message.hash)?.()
    building.delete(message.hash)
  } else if (message.type === 'answered') {
    asked.get(message.call)?.(message.answer)
    asked.delete(message.call)
  }
})
