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
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import {
  type CookieOptions,
  type InterceptedOperation,
  type InterceptPlace,
  isOutcome,
  KEEP_ENTRIES_ACTION,
  Ok,
  type RefusalStatus,
} from '@crombolo/common'
import {
  BUILT_IN_FORM_TYPES,
  type FormFieldTypeInfo,
  type FormTypes,
  type SchemaForm,
  type SiteForms,
} from '@crombolo/core'
import {
  connect,
  type Db,
  type DialectName,
  type NodeSchemaState,
  type WorkspaceScope,
} from '@crombolo/data'
import {
  contentForNode,
  type DrawEmail,
  type FormFieldRenderer,
  interceptionScope,
  MediaCache,
  type PageActions,
  PublishedCache,
  type PublishedNode,
  RawHtml,
  type RenderRequest,
  type RequestMember,
  requestScope,
  setActionFormSigner,
  setFormFieldTypes,
  setFormTokenSigner,
} from '@crombolo/render'
import {
  createMediaSource,
  createPublishedContentSource,
  loadDraftNode,
} from './adapters/documents.ts'
import { type ActionPost, runPosted } from './form-posts.ts'
import { formSigningSecret, signFormToken } from './form-submit.ts'
import { requestCookies } from './middleware.ts'
import { revivedNode } from './scratch-pages.ts'
import { signActionForm } from './site-forms.ts'
import { siteSearchFor } from './site-search.ts'
import { FormPostRefused } from './workspace-posts.ts'
import {
  createProcessServices,
  processInterceptionScope,
  processPostEntries,
  type ServiceAnswer,
  type ServiceCall,
  type ServicesInit,
} from './workspace-services.ts'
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
  renderTimeoutMs: number
  services: ServicesInit
  /** The field types the site's bundles add (story 719): the node draws them. */
  formFields: FormFieldTypeInfo[]
  /** Story 727: the site's config gives a rule for where to intercept, which the node asks. */
  siteRule?: boolean
  /** The manifest Main's pages name where Vite builds its islands (story 755). */
  viteIslands?: string
}

/** What of a render's request can cross to the process: plain values only. */
export type PlainRequest = Pick<
  RenderRequest,
  | 'member'
  | 'origin'
  | 'url'
  | 'seo'
  | 'preview'
  | 'antiforgery'
  | 'submission'
  | 'part'
  | 'product'
  | 'order'
  | 'outcome'
> & { headers?: Array<[string, string]>; flash?: PageActions['flash']; place?: string }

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
  /** The site's forms as JSON, when they are not those last sent. */
  forms?: string
  /** Story 725: where the page is, for what its templates wrap with `interceptable`. */
  place?: InterceptPlace
  /** Story 726: the page as the visit's scratch store has it, and its address. */
  node?: PublishedNode
  url?: string
}

/** Story 755: its views brought up to date, for a file of them another node was asked for. */
export interface ChildViews {
  type: 'views'
  id: number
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

type ChildMessage = ChildInit | ChildRender | ChildAct | ChildViews | ChildBuilt | ChildAnswered

export type ChildAnswer =
  | ChildActed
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
      /** Story 725: what its templates did not perform, for the node to log and list. */
      intercepted?: InterceptedOperation[]
      /** Story 748: what the forms of its views say, where only they were asked for. */
      siteForms?: SiteForms
    }

let db: Db | undefined
let cache: PublishedCache | undefined
let views: ReturnType<typeof createWorkspaceViews> | undefined
let workspace: WorkspaceScope | undefined
let revision = ''
let schema: { nodeState: NodeSchemaState; nodeId: string } | undefined

let services: ReturnType<typeof createProcessServices> | undefined
let forms: readonly SchemaForm[] = []
let siteRule = false
const asked = new Map<number, (answer: ServiceAnswer) => void>()
let nextCall = 1
/** The generations whose islands the node is building. */
const building = new Map<string, () => void>()

const send = (answer: ChildAnswer) => process.send?.(answer)

/** One call of the site's services, made on the node for the page rendering here. */
function ask(id: number, call: ServiceCall): Promise<ServiceAnswer> {
  return new Promise((resolve, reject) => {
    const number = nextCall++
    asked.set(number, resolve)
    try {
      send({ type: 'ask', id, call: number, ...call })
    } catch {
      asked.delete(number)
      reject(
        new Error(`site().${call.path.join('.')} was given something other than plain values.`),
      )
    }
  })
}

/** The bundles' fields a page rendering holds, each a mark until the node has drawn it. */
const drawing = new AsyncLocalStorage<{ id: number; fields: Map<string, Promise<string>> }>()

/** Field types drawn by the node: a field is drawn at once, so what it draws goes in after. */
function useFormFields(added: readonly FormFieldTypeInfo[]) {
  const draws = (type: string): FormFieldRenderer => {
    return (props) => {
      const page = drawing.getStore()
      if (!page) return null
      const mark = `<!--field:${crypto.randomUUID()}-->`
      const drawn = ask(page.id, { path: ['fields', type], args: [props] }).then((answer) => {
        if (answer.kind === 'value') return String(answer.value)
        throw new Error(
          answer.kind === 'error' ? answer.message : `The ${type} field was not drawn.`,
        )
      })
      drawn.catch(() => {})
      page.fields.set(mark, drawn)
      return new RawHtml(mark)
    }
  }
  const types: FormTypes = {
    ...BUILT_IN_FORM_TYPES,
    fields: new Map([...BUILT_IN_FORM_TYPES.fields, ...added.map((f) => [f.type, f] as const)]),
  }
  setFormFieldTypes(types, new Map(added.map((f) => [f.type, draws(f.type)])))
}

async function init(message: ChildInit) {
  db = await connect({ dialect: message.dialect, file: message.sqliteFile, poolSize: 2 })
  workspace = message.workspace
  siteRule = message.siteRule === true
  schema = {
    nodeState: message.nodeState,
    nodeId: message.nodeId,
    ...(message.environment ? { environment: message.environment } : {}),
  }
  cache = new PublishedCache(
    createPublishedContentSource(db, {
      nodeState: message.nodeState,
      workspace: workspace.id,
      ...(message.environment ? { environment: message.environment } : {}),
    }),
    {
      media: new MediaCache(
        createMediaSource(db, { nodeState: message.nodeState, nodeId: message.nodeId }),
        { budgetBytes: MEDIA_CACHE_BYTES },
      ),
      form: (key) => forms.find((form) => (form.key ?? form.alias) === key),
      forms: () => forms,
      readersWait: true,
    },
  )
  const secret = await formSigningSecret(db)
  setFormTokenSigner((formKey, renderedAt) => signFormToken(secret, formKey, renderedAt))
  setActionFormSigner((form, place) => signActionForm(secret, form, place))
  useFormFields(message.formFields)
  services = createProcessServices({ db, cache, init: message.services })
  views = createWorkspaceViews({
    db,
    config: {
      componentsCacheDir: message.componentsCacheDir,
      componentsDir: message.componentsDir,
      schemaDir: message.schemaDir,
      renderTimeoutMs: message.renderTimeoutMs,
    },
    cache,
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
async function contentOf(message: ChildRender) {
  if (!cache || !db || !schema || !workspace) return undefined
  if (message.node) {
    const snapshot = await cache.snapshot()
    return contentForNode(
      revivedNode(message.node),
      message.url ?? `/${message.node.key}`,
      message.culture,
      snapshot.languages,
    ).withValueContext(await cache.valueContext(message.culture))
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
  ).withValueContext(await cache.valueContext(message.culture))
}

async function render(message: ChildRender) {
  if (!cache || !views || !workspace || !db) return
  if (message.forms !== undefined) forms = JSON.parse(message.forms) as SchemaForm[]
  if (message.revision !== revision) {
    cache.invalidate()
    revision = message.revision
  }
  try {
    const renderer = await views.rendererFor(workspace, cache)
    const content = await contentOf(message)
    if (!renderer || !content) {
      send({ type: 'rendered', id: message.id, status: 'notFound' })
      return
    }
    const { headers, flash, place, ...plain } = message.request
    const fields = new Map<string, Promise<string>>()
    const request: RenderRequest = {
      ...plain,
      ...(flash || place
        ? { actions: { ...(flash ? { flash } : {}), ...(place ? { place } : {}) } }
        : {}),
      ...(headers ? { headers: new Headers(headers) } : {}),
      search: siteSearchFor(db, cache, plain.member),
      ...(message.site && services
        ? { site: services(plain.member, (call) => ask(message.id, call)) }
        : {}),
    }
    const intercepted: InterceptedOperation[] = []
    const draw = () =>
      drawing.run({ id: message.id, fields }, () =>
        renderer.renderModel(content, message.culture, request),
      )
    const result = await (message.place
      ? interceptionScope(
          processInterceptionScope(placeHere(message.place), intercepted, siteRule, (call) =>
            ask(message.id, call),
          ),
          draw,
        )
      : draw())
    const answer: ChildAnswer = { type: 'rendered', id: message.id, status: result.status }
    if (result.status === 'ok' || result.status === 'outcome') {
      answer.personal = result.personal
      if (result.revalidate !== undefined) answer.revalidate = result.revalidate
      if (result.memberFiles) answer.memberFiles = result.memberFiles
    }
    if (result.status === 'ok') {
      let html = result.html
      for (const [mark, drawn] of fields) {
        const field = await drawn
        html = html.replaceAll(mark, () => field)
      }
      answer.html = html
    }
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
    send({ type: 'rendered', id: message.id, status: 'error', error: String(error) })
  }
}

/** Story 755: its views as its files are now, with what their forms say, and nothing drawn. */
async function bringViews(message: ChildViews) {
  if (!cache || !views || !workspace) return
  const answer = { type: 'rendered', id: message.id } as const
  await views.formsFor(workspace, cache).then(
    (siteForms) => send({ ...answer, status: 'ok', siteForms: siteForms ?? NO_FORMS }),
    (error: unknown) => send({ ...answer, status: 'error', error: String(error) }),
  )
}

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

/** Story 724: one of the workspace's own actions, run for a post its site took. */
async function act(message: ChildAct) {
  const intercepted: InterceptedOperation[] = []
  const answer = (said: Omit<ChildActed, 'type' | 'id'>) => {
    try {
      send({
        type: 'acted',
        id: message.id,
        ...said,
        ...(intercepted.length > 0 ? { intercepted } : {}),
      })
    } catch {
      send({
        type: 'acted',
        id: message.id,
        status: 'error',
        error: `The action ${message.action} answered something other than plain values, which a workspace that changed its views cannot send back.`,
      })
    }
  }
  if (!cache || !views || !workspace || !services) return
  if (message.revision !== revision) {
    cache.invalidate()
    revision = message.revision
  }
  const cookies: Array<[string, string, CookieOptions]> = []
  try {
    const registry = await views.actionsFor(workspace, cache)
    if (!registry) return answer({ status: 'unloaded' })
    const action = registry.byId(message.action)
    if (!action && message.action !== KEEP_ENTRIES_ACTION) return answer({ status: 'missing' })
    // Story 742: checked against its own forms, and its entry kept by the node that took the post.
    const said = (message.post && (await views.formsFor(workspace, cache))) ?? NO_FORMS
    const posts = { said, cache, entries: processPostEntries((call) => ask(message.id, call)) }
    const headers = new Headers(message.request.headers)
    const drawEmail: DrawEmail = async (alias, props) =>
      (await (
        await views?.rendererFor(workspace as WorkspaceScope, cache)
      )?.renderEmail(alias, props)) ?? { status: 'missing' }
    const site = services(message.member, (call) => ask(message.id, call), drawEmail)
    const context = {
      url: new URL(message.request.url),
      cookies: requestCookies(new Request(message.request.url, { headers })),
      setCookie: (name: string, value: string, options: CookieOptions = {}) => {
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
      result = await interceptionScope(
        processInterceptionScope(
          placeHere({ preview: message.preview, workspace: message.workspace }),
          intercepted,
          siteRule,
          (call) => ask(message.id, call),
        ),
        () =>
          requestScope(
            {
              headers,
              ...(message.request.address ? { address: message.request.address } : {}),
              ...(message.request.host ? { host: message.request.host } : {}),
            },
            site,
            () =>
              runPosted(posts, {
                id: message.action,
                action,
                form: formOf(message.form),
                context,
                ...(message.post ? { post: message.post } : {}),
              }),
          ),
      )
    } catch (error) {
      if (!isOutcome(error)) throw error
      result = error
    }
    if (result instanceof Response)
      return answer({
        status: 'response',
        cookies,
        response: {
          status: result.status,
          headers: [...result.headers.entries()],
          body: Buffer.from(await result.arrayBuffer()).toString('base64'),
        },
      })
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
  if (message.type === 'init') void init(message)
  else if (message.type === 'render') void render(message)
  else if (message.type === 'act') void act(message)
  else if (message.type === 'views') void bringViews(message)
  else if (message.type === 'built') {
    building.get(message.hash)?.()
    building.delete(message.hash)
  } else if (message.type === 'answered') {
    asked.get(message.call)?.(message.answer)
    asked.delete(message.call)
  }
})
