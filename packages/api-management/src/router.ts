/**
 * Contract-first router: every route comes from the vendored OpenAPI document,
 * so a path that is not in the contract cannot be served, and an operation in
 * the contract without a handler answers 501 rather than 404.
 */

import { type HttpMethod, listOperations, loadSpec, type OperationInfo } from '@crombolo/contracts'
import {
  applyNotifications,
  type EventMessage,
  type GroupGrant,
  IdInUse,
  notFound,
  notImplemented,
  problemDetails,
  problemResponse,
  ROOT_ACCESS,
  type StartNodes,
  unauthorized,
} from '@crombolo/core'
import {
  type AuditPlan,
  type AuditRecord,
  type AuditSink,
  auditDrafts,
  auditNamesFirst,
  auditPlanFor,
  auditReadsBody,
} from './audit.ts'
import { authorize, LOCAL_LOGIN_OPERATIONS, type NodeLookup } from './authorization.ts'
import {
  DOCUMENT_WRITE_OPERATIONS,
  ELEMENT_WRITE_OPERATIONS,
  MEDIA_WRITE_OPERATIONS,
} from './document-writes.ts'
import type { PickedKind } from './named-items.ts'
import {
  changeReadsBody,
  contentChangeFor,
  type RaisedContentChange,
} from './notification-events.ts'
import { type ServerEvent, serverEventFor } from './server-events.ts'
import { withStoredIds } from './stored-ids.ts'

/**
 * Resolved back-office identity, assembled from a reference token plus the
 * user's group membership. Everything needed to authorise a request is here, so
 * a handler never queries the identity tables itself.
 */
export interface Principal {
  /** The user's key (a uuid), which is what the API exposes as its id. */
  id: string
  userName: string
  name: string
  email: string
  isAdmin: boolean
  languageIsoCode: string | undefined
  avatarUrls: string[]
  /** Section manifest aliases, e.g. `Umb.Section.Content`. */
  allowedSections: string[]
  /** Permission verbs granted globally by the user's groups. */
  permissions: string[]
  groupKeys: string[]
  hasAccessToAllLanguages: boolean
  /** Content languages the user may work in; everything when `hasAccessToAllLanguages`. */
  languages: string[]
  /** Where the user may work in each tree, groups' and own start nodes combined. */
  startNodes: {
    document: StartNodes
    media: StartNodes
    element: StartNodes
    /** Story 277: the blueprint folders they work in; none unless given. */
    blueprint?: StartNodes
  }
  /** Each group's verbs, for per-node permission checks. */
  groups: GroupGrant[]
  /**
   * Set when this is CI acting by a trust rule (story 160), not a person: the
   * rule's key, and where the run was. Such a principal is only ever given to
   * the remote protocol's routes.
   */
  ci?: { rule: string; claims: Record<string, string> }
  /**
   * Set when the person acts through one of their command-line tokens (story
   * 351): it is them, but like CI it never decides an approval.
   */
  viaToken?: { key: string; name: string }
  /**
   * Set when the person acts through a token exchanged at the remote for one
   * their identity provider issued (story 364), by that provider's id: it is
   * them for its fifteen minutes, but it decides no approval and makes nothing
   * that outlives it.
   */
  viaExchange?: { provider: string; forApplying?: true }
  /** The API client an API user signed in as (story 389), for a site whose users a directory keeps. */
  viaClient?: string
  /**
   * Set while an administrator's session views as user groups (story 314):
   * everything above is the groups', and they are who this really is.
   */
  viewingAs?: { groups: Array<{ key: string; name: string }>; until: Date }
}

export interface RequestContext {
  request: Request
  url: URL
  /** Path parameters, keyed by the name used in the contract. */
  params: Readonly<Record<string, string>>
  operation: OperationInfo
  /** Messages surfaced to the editor through the Umb-Notifications header. */
  notifications: EventMessage[]
  /**
   * Present only when the request authenticated. The router already rejected
   * unauthenticated requests to secured operations, so a handler for a secured
   * operation can rely on this being set.
   */
  principal: Principal | undefined
  /** Node positions, for a handler that filters what it returns per node. */
  nodes?: NodeLookup
  /** For a picker's lookup, the kinds named whatever a person's start folders. */
  kindsNamed?: ReadonlySet<PickedKind>
  /** Where the request came from, for an operation's audit entry. */
  client?: ClientAddress
}

export type Authenticator = (request: Request) => Promise<Principal | undefined>

/**
 * The operations a picker calls with its `dataTypeId` (story 270). A data type
 * with `ignoreUserStartNodes` on lets them see the whole tree; nothing else
 * may widen what a user reaches.
 */
const PICKER_OPERATIONS = new Set([
  'GetTreeDocumentRoot',
  'GetTreeDocumentChildren',
  'GetTreeDocumentSiblings',
  'GetItemDocumentSearch',
  'GetCollectionDocumentById',
  'GetTreeMediaRoot',
  'GetTreeMediaChildren',
  'GetTreeMediaSiblings',
  'GetItemMediaSearch',
  'GetCollectionMedia',
  'GetTreeElementRoot',
  'GetTreeElementChildren',
  'GetTreeElementSiblings',
])

/** The operations that name items by the ids given, or say where they are. */
const NAMING_OPERATIONS = new Set([
  'GetItemDocument',
  'GetItemDocumentAncestors',
  'GetDocumentUrls',
  'GetItemMedia',
  'GetItemMediaAncestors',
  'GetMediaUrls',
  'GetImagingResizeUrls',
  'GetItemElement',
  'GetItemElementAncestors',
  'GetItemElementFolder',
  'GetTreeDocumentAncestors',
  'GetTreeMediaAncestors',
  'GetTreeElementAncestors',
])

/**
 * Where a request's work happens, when not in Main (story 375): its handler
 * runs inside `run`, and what it changes is announced by the operations alone.
 */
export interface RequestScope {
  run<T>(fn: () => Promise<T>): Promise<T>
  /** Story 684: a write to Main run in a scope of its own, announced as Main's are. */
  main?: boolean
  /** What its work has to tell the person beside the answer. */
  notifications?: readonly EventMessage[]
}

export interface RouterOptions {
  operations?: readonly OperationInfo[]
  /**
   * The scope a request asks for, decided once it is authorised: a refusal to
   * answer with, a scope to run it in, or undefined for Main.
   */
  scope?(
    request: Request,
    principal: Principal | undefined,
    operation: OperationInfo,
  ): Promise<RequestScope | Response | undefined>
  /** Resolves the caller's identity. Omitted means every request is anonymous. */
  authenticate?: Authenticator
  /** Told about every request that reached an operation with no handler. */
  onNotImplemented?: (operation: OperationInfo, request: Request) => void
  /** Told about every change a handler made, before its response is sent. */
  onServerEvent?: (event: ServerEvent) => void
  /** Node positions for per-node permission checks; without it only section access is enforced. */
  nodes?: NodeLookup
  /** Whether users may sign in with a password, which opens the password-reset endpoints to everyone. */
  allowLocalLogin?: boolean
  /** Where every successful change is recorded. docs/audit-log.md. */
  audit?: AuditSink
  /** Where a request came from, for its audit entry. */
  clientAddress?: (request: Request) => ClientAddress
  /** Told of the request that stands in for one whose ids were written another way (story 988). */
  onRewritten?: (from: Request, to: Request) => void
  /** Answers an error a handler threw; undefined lets it propagate. */
  onError?: (error: unknown) => Response | undefined
  /** Whether a data type's picker ignores the user's start nodes. */
  ignoresStartNodes?: (dataTypeId: string) => Promise<boolean>
  /** The kinds that a picker of the site names whatever a person's start folders (story 1274). */
  kindsNamed?: () => Promise<ReadonlySet<PickedKind>>
  /** A change to a page that people can subscribe to, and who made it (story 045). */
  onContentChange?: (change: RaisedContentChange, principal: Principal | undefined) => void
}

export interface ClientAddress {
  /** The peer that connected: a proxy, when there is one. */
  ipAddress: string | null
  /** What a proxy said the client was; anyone can send it, so it is kept apart. */
  forwardedFor: string | null
}

const forwardedOnly = (request: Request): ClientAddress => ({
  ipAddress: null,
  forwardedFor: request.headers.get('x-forwarded-for'),
})

export type OperationHandler = (ctx: RequestContext) => Response | Promise<Response>

interface CompiledRoute {
  operation: OperationInfo
  segments: string[]
  paramNames: (string | undefined)[]
  staticCount: number
}

export class ManagementApiRouter {
  readonly operations: readonly OperationInfo[]
  readonly #handlers = new Map<string, OperationHandler>()
  readonly #byMethodAndLength = new Map<string, CompiledRoute[]>()
  readonly #authenticate: Authenticator | undefined
  readonly #onNotImplemented: RouterOptions['onNotImplemented']
  readonly #onServerEvent: RouterOptions['onServerEvent']
  readonly #nodes: NodeLookup | undefined
  readonly #ignoresStartNodes: RouterOptions['ignoresStartNodes']
  readonly #kindsNamed: RouterOptions['kindsNamed']
  readonly #allowLocalLogin: boolean
  readonly #audit: AuditSink | undefined
  readonly #clientAddress: (request: Request) => ClientAddress
  readonly #onError: RouterOptions['onError']
  readonly #onContentChange: RouterOptions['onContentChange']
  readonly #scope: RouterOptions['scope']
  readonly #onRewritten: RouterOptions['onRewritten']

  constructor(options: RouterOptions = {}) {
    const operations = options.operations ?? listOperations(loadSpec())
    this.operations = operations
    this.#authenticate = options.authenticate
    this.#onNotImplemented = options.onNotImplemented
    this.#onServerEvent = options.onServerEvent
    this.#nodes = options.nodes
    this.#allowLocalLogin = options.allowLocalLogin ?? true
    this.#audit = options.audit
    this.#clientAddress = options.clientAddress ?? forwardedOnly
    this.#onError = options.onError
    this.#ignoresStartNodes = options.ignoresStartNodes
    this.#kindsNamed = options.kindsNamed
    this.#onContentChange = options.onContentChange
    this.#scope = options.scope
    this.#onRewritten = options.onRewritten
    for (const operation of operations) {
      const segments = operation.path.split('/').filter((s) => s.length > 0)
      const paramNames = segments.map((s) =>
        s.startsWith('{') && s.endsWith('}') ? s.slice(1, -1) : undefined,
      )
      const route: CompiledRoute = {
        operation,
        segments,
        paramNames,
        staticCount: paramNames.filter((p) => p === undefined).length,
      }
      const key = `${operation.method}:${segments.length}`
      const bucket = this.#byMethodAndLength.get(key)
      if (bucket) bucket.push(route)
      else this.#byMethodAndLength.set(key, [route])
    }
    // Prefer the most literal route when several shapes match.
    for (const bucket of this.#byMethodAndLength.values()) {
      bucket.sort((a, b) => b.staticCount - a.staticCount)
    }
  }

  /** Register the implementation of a contract operation. */
  handle(operationId: string, handler: OperationHandler): this {
    if (!this.operations.some((o) => o.operationId === operationId)) {
      throw new Error(`Unknown operationId '${operationId}' — it is not in the contract.`)
    }
    this.#handlers.set(operationId, handler)
    return this
  }

  has(operationId: string): boolean {
    return this.#handlers.has(operationId)
  }

  get implementedCount(): number {
    return this.#handlers.size
  }

  match(
    method: string,
    pathname: string,
  ): { operation: OperationInfo; params: Record<string, string> } | undefined {
    const segments = pathname.split('/').filter((s) => s.length > 0)
    const bucket = this.#byMethodAndLength.get(
      `${method.toLowerCase() as HttpMethod}:${segments.length}`,
    )
    if (!bucket) return undefined
    for (const route of bucket) {
      const params: Record<string, string> = {}
      let matched = true
      for (let i = 0; i < segments.length; i++) {
        const name = route.paramNames[i]
        const segment = segments[i] as string
        if (name === undefined) {
          if (route.segments[i] !== segment) {
            matched = false
            break
          }
        } else {
          params[name] = decodeURIComponent(segment)
        }
      }
      if (matched) return { operation: route.operation, params }
    }
    return undefined
  }

  /**
   * The caller as a picker's request sees them: with root access, when the
   * picker's data type ignores start nodes. Their permissions still apply.
   */
  async #forPicker(
    operation: OperationInfo,
    url: URL,
    principal: Principal | undefined,
  ): Promise<Principal | undefined> {
    const dataTypeId = url.searchParams.get('dataTypeId')
    if (!principal || !dataTypeId || !PICKER_OPERATIONS.has(operation.operationId)) return principal
    if (!(await this.#ignoresStartNodes?.(dataTypeId))) return principal
    return {
      ...principal,
      startNodes: {
        document: ROOT_ACCESS,
        media: ROOT_ACCESS,
        element: ROOT_ACCESS,
        blueprint: ROOT_ACCESS,
      },
    }
  }

  async dispatch(incoming: Request): Promise<Response> {
    const { pathname } = new URL(incoming.url)
    const matched = this.match(incoming.method, pathname)
    if (!matched) {
      return problemResponse(
        notFound(
          'Not Found',
          `No operation in the contract matches ${incoming.method} ${pathname}`,
        ),
      )
    }
    const { operation } = matched
    const notifications: EventMessage[] = []

    // Authorisation is driven by the contract: the document requires a
    // back-office user globally, and 10 operations opt out with `security: []`.
    const caller = await this.#authenticate?.(incoming)
    const anonymous =
      operation.anonymous ||
      (this.#allowLocalLogin && LOCAL_LOGIN_OPERATIONS.has(operation.operationId))
    if (!anonymous && !caller) {
      return problemResponse(unauthorized())
    }
    const { params, request } = await withStoredIds(operation, matched.params, incoming)
    if (request !== incoming) this.#onRewritten?.(incoming, request)
    const url = new URL(request.url)
    const principal = await this.#forPicker(operation, url, caller)
    // Umbraco answers a failed authorization policy with a bare 403.
    if (principal && !(await authorize(operation, params, request, principal, this.#nodes)))
      return new Response(null, { status: 403, headers: { 'cache-control': 'no-store' } })

    // Asked of Main's data types, as a picker's own request is.
    const kindsNamed =
      principal && NAMING_OPERATIONS.has(operation.operationId)
        ? await this.#kindsNamed?.()
        : undefined
    const scope = await this.#scope?.(request, principal, operation)
    if (scope instanceof Response) return scope
    const handler = this.#handlers.get(operation.operationId)
    if (!handler) this.#onNotImplemented?.(operation, request)
    // A document write announces itself from its operation (story 170).
    const announces = !DOCUMENT_WRITE_OPERATIONS.has(operation.operationId)
    const audits =
      announces &&
      !MEDIA_WRITE_OPERATIONS.has(operation.operationId) &&
      !ELEMENT_WRITE_OPERATIONS.has(operation.operationId)
    const plan = handler && this.#audit && audits ? auditPlanFor(operation.operationId) : undefined
    // An operation with nothing in its path names what it changes in the query.
    const named = operation.path.includes('{') ? params : Object.fromEntries(url.searchParams)
    // What a workspace holds is named by what it is called there.
    const naming: Naming = (entityType, key) => {
      const asked = () => (this.#audit as AuditSink).describe(entityType, key)
      return scope && !scope.main ? scope.run(asked).catch(asked) : asked()
    }
    const audit = plan ? await this.#beforeAudit(plan, named, request, naming) : undefined
    const changeBody =
      handler && this.#onContentChange && changeReadsBody(operation.operationId)
        ? await request
            .clone()
            .json()
            .catch(() => undefined)
        : undefined
    const context: RequestContext = {
      request,
      url,
      params,
      operation,
      notifications,
      principal,
      nodes: this.#nodes,
      kindsNamed,
      client: this.#clientAddress(request),
    }
    const response = !handler
      ? problemResponse(notImplemented(operation.operationId))
      : scope
        ? await scope.run(() => this.#run(handler, context))
        : await this.#run(handler, context)
    if (plan && audit && response.status >= 200 && response.status < 300)
      await this.#recordAudit(plan, audit, named, request, response, principal, naming)
    // A workspace's change is nobody else's to hear of until its merge.
    const inMain = !scope || scope.main === true
    if (handler && announces && inMain && this.#onServerEvent) {
      const event = serverEventFor(operation, params, response)
      if (event) this.#onServerEvent(event)
    }
    if (handler && announces && inMain && this.#onContentChange) {
      const change = contentChangeFor(operation.operationId, params, response, changeBody)
      if (change) this.#onContentChange(change, principal)
    }
    const headers = new Headers(response.headers)
    applyNotifications(headers, request.method, [
      ...notifications,
      ...(response.ok ? (scope?.notifications ?? []) : []),
    ])
    headers.set('cache-control', 'no-store')
    return new Response(response.body, { status: response.status, headers })
  }

  async #run(handler: OperationHandler, ctx: RequestContext): Promise<Response> {
    try {
      return await handler(ctx)
    } catch (error) {
      if (error instanceof IdInUse)
        return problemResponse(
          problemDetails({
            title: 'The id is in use',
            detail: error.message,
            status: 400,
            operationStatus: 'DuplicateKey',
          }),
        )
      const answered = this.#onError?.(error)
      if (answered) return answered
      throw error
    }
  }

  /** Reads what the entry needs before the handler consumes the body or removes the item. */
  async #beforeAudit(
    plan: AuditPlan,
    params: Readonly<Record<string, string>>,
    request: Request,
    naming: Naming,
  ): Promise<AuditState> {
    const body = auditReadsBody(plan)
      ? await request
          .clone()
          .json()
          .catch(() => undefined)
      : undefined
    const named = new Map<string, Subject>()
    if (auditNamesFirst(plan) && this.#audit)
      for (const draft of auditDrafts(plan, params, new Response(), body))
        if (draft.entityKey)
          named.set(draft.entityKey, await naming(draft.entityType, draft.entityKey))
    return { body, named }
  }

  async #recordAudit(
    plan: AuditPlan,
    state: AuditState,
    params: Readonly<Record<string, string>>,
    request: Request,
    response: Response,
    principal: Principal | undefined,
    naming: Naming,
  ): Promise<void> {
    const sink = this.#audit
    if (!sink) return
    const address = this.#clientAddress(request)
    let detail: string | null = null
    if (plan.related) {
      const names: string[] = []
      for (const key of plan.related.keys(state.body))
        names.push((await sink.describe(plan.related.entityType, key)).entityName ?? key)
      detail = `${plan.related.label}: ${names.length > 0 ? names.join(', ') : 'none'}`
    }
    const records: AuditRecord[] = []
    for (const draft of auditDrafts(plan, params, response, state.body)) {
      const key = draft.entityKey ?? (plan.entityType === 'User' ? (principal?.id ?? null) : null)
      const subject = key
        ? (state.named.get(key) ?? (await naming(draft.entityType, key)))
        : undefined
      // A reset link or an accepted invite is anonymous: the user it names is who acted.
      const self = !principal && draft.entityType === 'User' && subject
      records.push({
        ...draft,
        entityType: subject?.entityType ?? draft.entityType,
        entityKey: subject?.entityKey ?? key,
        entityName: subject?.entityName ?? null,
        detail,
        userKey: principal?.id ?? (self ? subject.entityKey : null),
        userName: principal?.name ?? (self ? subject.entityName : null),
        ipAddress: address.ipAddress,
        forwardedFor: address.forwardedFor,
      })
    }
    await sink.record(records)
  }
}

interface Subject {
  entityType: string
  entityKey: string
  entityName: string | null
}

type Naming = (entityType: string, key: string) => Promise<Subject>

interface AuditState {
  body: unknown
  named: Map<string, Subject>
}
