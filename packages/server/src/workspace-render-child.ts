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
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import {
  BUILT_IN_FORM_TYPES,
  type FormFieldTypeInfo,
  type FormTypes,
  type SchemaForm,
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
  type FormFieldRenderer,
  MediaCache,
  type PageActions,
  PublishedCache,
  RawHtml,
  type RenderRequest,
  setFormFieldTypes,
  setFormTokenSigner,
} from '@crombolo/render'
import {
  createMediaSource,
  createPublishedContentSource,
  loadDraftNode,
} from './adapters/documents.ts'
import type { CromboloConfig } from './config.ts'
import { formSigningSecret, signFormToken } from './form-submit.ts'
import { siteSearchFor } from './site-search.ts'
import {
  createProcessServices,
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
  /** Main's components, whose actions it renders with (story 645). */
  componentsDir: string
  renderTimeoutMs: number
  services: ServicesInit
  /** The field types the site's bundles add (story 719): the node draws them. */
  formFields: FormFieldTypeInfo[]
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
  | 'outcome'
> & { headers?: Array<[string, string]>; flash?: PageActions['flash'] }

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
}

/** The node's answer to an `ask`. */
export interface ChildAnswered {
  type: 'answered'
  call: number
  answer: ServiceAnswer
}

export type ChildAnswer =
  | { type: 'ready' }
  | { type: 'memory'; rss: number }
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
    }

let db: Db | undefined
let cache: PublishedCache | undefined
let views: ReturnType<typeof createWorkspaceViews> | undefined
let workspace: WorkspaceScope | undefined
let revision = ''
let schema: { nodeState: NodeSchemaState; nodeId: string } | undefined

let services: ReturnType<typeof createProcessServices> | undefined
let forms: readonly SchemaForm[] = []
const asked = new Map<number, (answer: ServiceAnswer) => void>()
let nextCall = 1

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
    },
  )
  const secret = await formSigningSecret(db)
  setFormTokenSigner((formKey, renderedAt) => signFormToken(secret, formKey, renderedAt))
  useFormFields(message.formFields)
  services = createProcessServices({ db, cache, init: message.services })
  views = createWorkspaceViews({
    db,
    config: {
      componentsCacheDir: message.componentsCacheDir,
      componentsDir: message.componentsDir,
      renderTimeoutMs: message.renderTimeoutMs,
    } as CromboloConfig,
    cache,
  })
  send({ type: 'ready' })
  setInterval(() => send({ type: 'memory', rss: process.memoryUsage().rss }), 2000).unref()
}

/** The page to render: the published one, or its draft as preview shows it. */
async function contentOf(message: ChildRender) {
  if (!cache || !db || !schema || !workspace) return undefined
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
    const { headers, flash, ...plain } = message.request
    const fields = new Map<string, Promise<string>>()
    const request: RenderRequest = {
      ...plain,
      ...(flash ? { actions: { flash } } : {}),
      ...(headers ? { headers: new Headers(headers) } : {}),
      search: siteSearchFor(db, cache, plain.member),
      ...(message.site && services
        ? { site: services(plain.member, (call) => ask(message.id, call)) }
        : {}),
    }
    const result = await drawing.run({ id: message.id, fields }, () =>
      renderer.renderModel(content, message.culture, request),
    )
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

process.on('message', (message: ChildInit | ChildRender | ChildAnswered) => {
  if (message.type === 'init') void init(message)
  else if (message.type === 'render') void render(message)
  else if (message.type === 'answered') {
    asked.get(message.call)?.(message.answer)
    asked.delete(message.call)
  }
})
