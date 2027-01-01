/**
 * Webhooks: the environment's own, kept in its database (story 708), raised by changes,
 * delivered by a background job with retries, and every attempt logged. A server bundle's
 * event handlers ride the same queue. docs/webhooks.md.
 */

import { eventNameProblem, type RaisedWebhookEvent } from '@crombolo/api-management/domain'
import type { InterceptPlace } from '@crombolo/common'
import { IdInUse } from '@crombolo/core'
import {
  currentEvent,
  type Db,
  type MergedPage,
  NodeRepository,
  ReadAhead,
  type WebhookDelivery,
  WebhookDeliveryRepository,
  type WebhookLogEntry,
  WebhookRepository,
  type WebhookRow,
} from '@crombolo/data'
import type { SiteContentEvent } from '@crombolo/render'
import type { CommerceEventFacts } from './commerce-webhooks.ts'
import { logger } from './logging.ts'
import {
  checkedAddress,
  headerVariableProblem,
  type OutboundOptions,
  OutboundRefused,
  pinnedFetch,
} from './outbound-address.ts'
import { DELIVERY_STALE_AFTER_MS, MAX_ATTEMPTS, type RunReport, retryAfter } from './queue-retry.ts'
import { openSecret, SECRET_KEY_VARIABLE, sealSecret, usableSecretKey } from './secrets.ts'
import { isOwnChange } from './site-events.ts'
import { inSpan, recordWebhook, SpanKind, withTraceHeaders } from './telemetry.ts'
import { envReference, type WebhookDefinition, webhookProblems } from './webhook-files.ts'
import type { WorkspaceApprovalFacts } from './workspace-approval-webhooks.ts'

const log = logger('webhooks')

/** What the backoffice shows instead of a typed-in secret, and sends back to keep it. */
export const MASKED = '********'

/** The most of a receiver's text answer the delivery log keeps (story 301). */
const KEPT_ANSWER_BYTES = 1024

const TEXTUAL = /^text\/|json|xml|x-www-form-urlencoded/i

/**
 * What the log keeps of an answer: its `Content-Type`, and the first 1 KB of a
 * text body, read no further. Enough to see a refusal, not to read back a page.
 */
async function keptAnswer(
  response: Response,
): Promise<{ responseHeaders: string; responseBody: string }> {
  const type = response.headers.get('content-type')
  const responseHeaders = JSON.stringify(type ? { 'content-type': type } : {})
  if (!response.body) return { responseHeaders, responseBody: '' }
  if (type && !TEXTUAL.test(type)) {
    await response.body.cancel().catch(() => {})
    return { responseHeaders, responseBody: '(a binary answer, not kept)' }
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  try {
    while (size < KEPT_ANSWER_BYTES) {
      const { done, value } = await reader.read()
      if (done) break
      chunks.push(value)
      size += value.length
    }
  } catch {
    // What arrived before the answer broke off is kept.
  } finally {
    await reader.cancel().catch(() => {})
  }
  const bytes = new Uint8Array(size)
  let at = 0
  for (const chunk of chunks) {
    bytes.set(chunk, at)
    at += chunk.length
  }
  return {
    responseHeaders,
    responseBody: new TextDecoder().decode(bytes.subarray(0, KEPT_ANSWER_BYTES)),
  }
}

/** How long a delivery may take before it counts as failed and is retried. */
const DELIVERY_TIMEOUT_MS = 30_000

/** A webhook as the service answers it. */
export type WebhookView = WebhookDefinition

/** What a bundle's event handler is given: the event, and narrow capabilities. */
export interface BundleEventContext {
  event: string
  /** Umbraco's Minimal payload: the item's key. */
  payload: { Id: string }
  deliveryId: string
  /** From 1; the queue makes up to five. */
  attempt: number
  fetch(input: string | URL | Request, init?: RequestInit): Promise<Response>
  log: {
    info(message: string, properties?: Record<string, unknown>): void
    warn(message: string, properties?: Record<string, unknown>): void
    error(message: string, properties?: Record<string, unknown>): void
  }
  signal: AbortSignal
}

/** Done, or failed: `retry` tries again on the back-off; a throw counts as retryable. */
export type BundleEventResult = { ok: true } | { ok: false; error: string; retry: boolean }

export type BundleEventHandler = (
  context: BundleEventContext,
) => BundleEventResult | Promise<BundleEventResult>

/** Event aliases to handlers, as a server bundle declares them. */
export type BundleEvents = Readonly<Record<string, BundleEventHandler>>

const BUNDLE = 'bundle:'
/** Story 440: events no content type narrows. */
const UNNARROWED = /^Crombolo\.(Element|\w+EmptiedRecycleBin$)/
/** Story 440: a later part of one event, kept apart in the queue and joined again in its header. */
const PART = '#part'
/** Story 440: the most keys one delivery of an emptied bin carries. */
export const KEYS_PER_DELIVERY = 1000
/** The site's own `events` handlers (story 298), as a subscriber. */
const SITE = 'site'

/** Why these bundles' event declarations cannot be accepted. Pure. */
export function bundleEventProblems(
  bundles: readonly { id: string; events?: BundleEvents }[],
): string[] {
  const problems: string[] = []
  for (const bundle of bundles)
    for (const [alias, handler] of Object.entries(bundle.events ?? {})) {
      const problem = eventNameProblem(alias)
      if (problem) problems.push(`The bundle "${bundle.id}": ${problem}`)
      if (typeof handler !== 'function')
        problems.push(`The bundle "${bundle.id}"'s handler for "${alias}" is not a function.`)
    }
  return problems
}

/**
 * Who should hear about an event: the matching webhooks, the bundles, then the
 * site's own handlers, unless the event is a site handler's own change to the
 * page it was called for. Pure.
 */
export function subscribersFor(
  event: RaisedWebhookEvent & {
    via?: string
    approval?: { workflow: { alias: string } }
    workspaceApproval?: Pick<WorkspaceApprovalFacts, 'workflow' | 'workflows'>
    contentTypeKeys?: readonly string[]
  },
  contentTypeKey: string | undefined,
  webhooks: readonly WebhookDefinition[],
  bundles: readonly { id: string; events?: BundleEvents }[],
  siteHandles: (alias: string) => boolean = () => false,
): string[] {
  const out: string[] = []
  for (const webhook of webhooks) {
    if (!webhook.enabled || !webhook.events.includes(event.alias)) continue
    // A deleted item's type cannot be read back, and a missed delete is worse
    // than an extra one, so an unknown type is not filtered out. Story 440: a Library
    // event, or a bin's, reaches every webhook that hears it.
    // Story 441: an approval reaches a webhook naming workflows for one of them only.
    if (
      event.approval &&
      webhook.workflows?.length &&
      !webhook.workflows.includes(event.approval.workflow.alias)
    )
      continue
    // Story 676: a workspace's request, by the workflow that acted, else by any of its own.
    const asked = event.workspaceApproval
    if (
      asked &&
      webhook.workflows?.length &&
      !(asked.workflow ? [asked.workflow] : asked.workflows).some((w) =>
        webhook.workflows?.includes(w.alias),
      )
    )
      continue
    if (
      event.contentTypeKeys &&
      webhook.contentTypeKeys.length > 0 &&
      !event.contentTypeKeys.some((key) => webhook.contentTypeKeys.includes(key))
    )
      continue
    if (
      !UNNARROWED.test(event.alias) &&
      webhook.contentTypeKeys.length > 0 &&
      contentTypeKey !== undefined &&
      !webhook.contentTypeKeys.includes(contentTypeKey)
    )
      continue
    out.push(webhook.key)
  }
  for (const bundle of bundles) if (bundle.events?.[event.alias]) out.push(`${BUNDLE}${bundle.id}`)
  if (siteHandles(event.alias) && !isOwnChange(event)) out.push(SITE)
  return out
}

export type WebhookWriteResult =
  | { ok: true; key: string }
  | { ok: false; status: 400 | 404 | 409; reason: string; detail?: string; problems?: string[] }

export interface WebhookServiceOptions {
  db: Db
  secretKey?: string
  bundles?: readonly { id: string; events?: BundleEvents }[]
  fetch?: typeof fetch
  /** What a delivery may reach and send (story 301): the config's `webhooks`. */
  outbound?: {
    headerVariables?: readonly string[]
    allowPrivateAddresses?: boolean
    lookup?: OutboundOptions['lookup']
  }
  now?: () => Date
  /**
   * The origins a bundle's event `fetch` may reach (story 308); undefined for a
   * bundle written before schema 4, which the address rule alone holds.
   */
  bundleOrigins?(bundleId: string): readonly string[] | undefined
  /** Whether a bundle is turned on (story 222); its events are not delivered while it is off. */
  isBundleOn?(bundleId: string): boolean
  /** Whether this server has a bundle at all, on or off; without it, one that is off is had. */
  hasBundle?(bundleId: string): boolean
  /** The site's own handlers (story 298): which events it handles, and how one is handed over. */
  siteEvents?: {
    handles(alias: string): boolean
    /** Queues the job that runs the handler; the delivery is done once it is queued. */
    deliver(event: SiteEventDelivery): Promise<void>
  }
}

/** An event as a webhook delivers it, with the item's type and place as they were when it happened. */
export interface WebhookFacts extends RaisedWebhookEvent {
  contentTypeKey?: string
  contentTypeAlias?: string
  /** The cultures the change was about, when it was about some (story 298). */
  cultures?: string[] | null
  /** Who made the change, and the site code it came through. */
  actor?: { kind: string; name: string; via?: string }
  /** The site code a change came through, so a site handler is not called for its own. */
  via?: string
  /** Story 725: where the request that made the change was made, off the live site. */
  place?: InterceptPlace
  /** Its ancestors' keys, nearest first, for Crombolo's payload (story 208). */
  ancestors?: string[]
  /** Story 441: an approval step, facts only. */
  approval?: ApprovalWebhookFacts
  /** Story 676: a step of a workspace's request, facts only. */
  workspaceApproval?: WorkspaceApprovalFacts
  /** Story 676: the types of the pages a workspace's request holds, which narrow it. */
  contentTypeKeys?: string[]
  /** Story 568: a shop's item that changed, and the purge tags a CDN knows it by. */
  commerce?: CommerceEventFacts
  /** Story 636: the release an upgrade brought, and the steps older servers could not follow. */
  upgrade?: { release: string; steps: string[] }
  /** Story 699: how a server stood against its memory limit as it shed, recovered or restarted. */
  memory?: { server: string; limitMb: number; usedMb: number; paused: string[] }
  /** Story 440: a Library item's published pages, for Crombolo's payload, and how many more. */
  usedBy?: string[]
  usedByMore?: number
  /** The change a publish finished (story 388), who made it, and what it needs (story 395). */
  change?: {
    key: string
    name: string | null
    by?: 'person' | 'tool'
    tool?: { id: string; name: string }
    needs?: Array<{
      key: string
      name: string | null
      items: Array<{ kind: string; alias: string }>
    }>
    /** Story 411: what it did, other than a publish. */
    kind?: 'unpublish' | 'move' | 'reorder' | 'delete' | 'access'
    /** Story 411: the page a delete took, named as it was before it went. */
    page?: { key: string; name: string | null }
    /** Story 413: who approved it, and through which workflow. */
    approvedBy?: { key: string; name: string }
    workflow?: string
  }
  /** Story 400: the workspace a workspace event is about, as it was then. */
  workspace?: {
    key: string
    name: string
    owner: string
    state: 'open' | 'published'
  }
  /** Story 790: the release a release event is about, its workspaces by their keys alone. */
  release?: { key: string; name: string; state: 'open' | 'published'; workspaces: string[] }
  /** What changed of it. */
  did?: 'renamed' | 'added' | 'removed' | 'settled' | 'deleted'
  /** Who did it, for a workspace event: a person, or a tool acting for one. */
  by?: 'person' | 'tool'
  tool?: { id: string; name: string }
  /** The items a workspace event names: those newly in conflict with Main. */
  items?: Array<{ kind: string; key?: string; path?: string; name: string }>
  /** Story 783: what a workspace's merge did to each page, and how many more there were. */
  pages?: MergedPage[]
  pagesMore?: number
  /** Story 788: when a workspace goes live, or went live, and why it did not or can't. */
  goLive?: { at: string; reason?: string }
}

type ChangeFacts = NonNullable<WebhookFacts['change']>

const needsOf = (needs: NonNullable<ChangeFacts['needs']>) =>
  needs.map((n) => ({
    Key: n.key,
    Name: n.name,
    Items: n.items.map((i) => ({ Kind: i.kind, Alias: i.alias })),
  }))

const approverIn = ({ approvedBy }: ChangeFacts) =>
  approvedBy ? { ApprovedBy: { Key: approvedBy.key, Name: approvedBy.name } } : {}

/** The change as a payload names it (story 395). Pure. */
const changeOf = (change: ChangeFacts) => ({
  Key: change.key,
  Name: change.name,
  By: change.by ?? 'person',
  ...(change.tool ? { Tool: { Id: change.tool.id, Name: change.tool.name } } : {}),
  ...(change.needs ? { Needs: needsOf(change.needs) } : {}),
  ...(change.kind ? { Kind: change.kind } : {}),
  ...(change.page ? { Page: { Key: change.page.key, Name: change.page.name } } : {}),
  ...approverIn(change),
  ...(change.workflow ? { Workflow: change.workflow } : {}),
})

/** An event as the site's own handler receives it (story 298). Pure. */
export function siteEventOf(facts: WebhookFacts): SiteEventDelivery {
  return {
    alias: facts.alias,
    key: facts.key,
    contentType: facts.contentTypeAlias ?? null,
    cultures: facts.cultures ?? null,
    actor: { kind: facts.actor?.kind ?? 'unknown', name: facts.actor?.name ?? 'Unknown' },
    ...(facts.place ? { place: facts.place } : {}),
  }
}

/** An event as the site's delivery carries it: with where its change was made (story 725). */
export type SiteEventDelivery = SiteContentEvent & { place?: InterceptPlace }

/** A workspace event as a payload names it (story 400). Pure. */
const workspaceOf = (facts: WebhookFacts) => {
  const w = facts.workspace as NonNullable<WebhookFacts['workspace']>
  return {
    Workspace: { Key: w.key, Name: w.name, Owner: w.owner, State: w.state },
    By: facts.by ?? 'person',
    ...(facts.tool ? { Tool: { Id: facts.tool.id, Name: facts.tool.name } } : {}),
    ...(facts.change
      ? {
          Change: {
            Key: facts.change.key,
            Name: facts.change.name,
            ...(facts.change.needs ? { Needs: needsOf(facts.change.needs) } : {}),
            ...approverIn(facts.change),
          },
        }
      : {}),
    ...(facts.goLive
      ? {
          GoLiveAt: facts.goLive.at,
          ...(facts.goLive.reason ? { Reason: facts.goLive.reason } : {}),
        }
      : {}),
    ...(facts.pages
      ? {
          Pages: facts.pages.map((p) => ({
            Key: p.key,
            Name: p.name,
            Did: p.did,
            ...(p.cultures ? { Cultures: p.cultures } : {}),
          })),
          ...(facts.pagesMore ? { PagesMore: facts.pagesMore } : {}),
        }
      : {}),
    ...(facts.items
      ? {
          Items: facts.items.map((i) => ({
            Kind: i.kind,
            ...(i.key ? { Key: i.key } : {}),
            ...(i.path ? { Path: i.path } : {}),
            Name: i.name,
          })),
        }
      : {}),
  }
}

/** A release event as a payload names it (story 790). Pure. */
const releaseOf = (facts: WebhookFacts, r: NonNullable<WebhookFacts['release']>) => ({
  Release: { Key: r.key, Name: r.name, State: r.state, Workspaces: r.workspaces },
  By: facts.by ?? 'person',
  ...(facts.tool ? { Tool: { Id: facts.tool.id, Name: facts.tool.name } } : {}),
  ...(facts.did ? { Did: facts.did } : {}),
  ...(facts.change ? { Change: { Key: facts.change.key, Name: facts.change.name } } : {}),
  ...(facts.goLive
    ? {
        GoLiveAt: facts.goLive.at,
        ...(facts.goLive.reason ? { Reason: facts.goLive.reason } : {}),
      }
    : {}),
})

/** Story 441: a page's approval step, facts only; raised before story 692, perhaps still queued. */
interface ApprovalWebhookFacts {
  request: string
  page: { key: string; name: string }
  workflow: { alias: string; name: string }
  stage?: { alias: string; name: string; groups: string[] }
  by?: { key: string; name: string }
  at: string
  action: string
  schedule?: Array<{
    culture: string | null
    publishTime: string | null
    unpublishTime: string | null
  }>
  outcome?: 'published' | 'unpublished' | 'scheduled'
}

/** Story 441: an approval step as a payload names it. Pure. */
const approvalOf = (a: ApprovalWebhookFacts) => ({
  Request: a.request,
  Page: { Key: a.page.key, Name: a.page.name },
  Workflow: { Alias: a.workflow.alias, Name: a.workflow.name },
  ...(a.stage
    ? { Stage: { Alias: a.stage.alias, Name: a.stage.name, Groups: a.stage.groups } }
    : {}),
  ...(a.by ? { By: { Key: a.by.key, Name: a.by.name } } : {}),
  At: a.at,
  Action: a.action,
  ...(a.schedule
    ? {
        Schedule: a.schedule.map((e) => ({
          Culture: e.culture,
          PublishTime: e.publishTime,
          UnpublishTime: e.unpublishTime,
        })),
      }
    : {}),
  ...(a.outcome ? { Outcome: a.outcome } : {}),
})

/** Story 676: a step of a workspace's request as a payload names it. Pure. */
const workspaceApprovalOf = (a: WorkspaceApprovalFacts) => ({
  Request: a.request,
  Workspace: { Key: a.workspace.key, Name: a.workspace.name },
  Workflows: a.workflows.map((w) => ({ Alias: w.alias, Name: w.name })),
  Pages: a.pages.map((p) => ({ Key: p.key, Name: p.name })),
  ...(a.workflow ? { Workflow: { Alias: a.workflow.alias, Name: a.workflow.name } } : {}),
  ...(a.stage
    ? { Stage: { Alias: a.stage.alias, Name: a.stage.name, Groups: a.stage.groups } }
    : {}),
  ...(a.by ? { By: { Key: a.by.key, Name: a.by.name } } : {}),
  At: a.at,
  ...(a.publishAt ? { PublishAt: a.publishAt } : {}),
  ...(a.heldBy ? { HeldBy: { Key: a.heldBy.key, Name: a.heldBy.name } } : {}),
  ...(a.outcome ? { Outcome: a.outcome } : {}),
})

/** An event the release before raised (story 794), by the names it has now. Pure. */
export function raisedAsNow(facts: WebhookFacts): WebhookFacts {
  const { workspace, workspaceApproval } = facts as {
    workspace?: { state: string }
    workspaceApproval?: { outcome?: string }
  }
  const alias = currentEvent(facts.alias)
  return {
    ...facts,
    alias,
    ...(facts.workspace && workspace?.state === 'merged'
      ? { workspace: { ...facts.workspace, state: 'published' as const } }
      : {}),
    ...(facts.workspaceApproval && workspaceApproval?.outcome === 'merged'
      ? { workspaceApproval: { ...facts.workspaceApproval, outcome: 'published' as const } }
      : {}),
  }
}

/** What a webhook is posted. Pure. */
export function webhookPayload(
  facts: WebhookFacts,
  payload: WebhookDefinition['payload'],
): Record<string, unknown> {
  if (facts.workspace) return { Id: facts.key, ...workspaceOf(facts) }
  if (facts.release) return { Id: facts.key, ...releaseOf(facts, facts.release) }
  if (facts.commerce)
    return {
      Id: facts.key,
      Commerce: {
        Kind: facts.commerce.kind,
        Id: facts.commerce.id,
        Handle: facts.commerce.handle,
        Tags: facts.commerce.tags,
      },
    }
  if (facts.upgrade)
    return {
      Id: facts.key,
      Upgrade: { Release: facts.upgrade.release, Steps: facts.upgrade.steps },
    }
  if (facts.memory)
    return {
      Id: facts.key,
      Memory: {
        Server: facts.memory.server,
        LimitMb: facts.memory.limitMb,
        UsedMb: facts.memory.usedMb,
        Paused: facts.memory.paused,
      },
    }
  // Story 440: a bin emptied names every item it deleted.
  if (facts.keys) return { Keys: facts.keys }
  // Story 441: an approval step, whichever payload the webhook asks for.
  if (facts.approval) return { Id: facts.key, Approval: approvalOf(facts.approval) }
  if (facts.workspaceApproval)
    return { Id: facts.key, Approval: workspaceApprovalOf(facts.workspaceApproval) }
  const change = facts.change ? { Change: changeOf(facts.change) } : {}
  if (payload !== 'crombolo') return { Id: facts.key, ...change }
  return {
    Id: facts.key,
    ContentType: facts.contentTypeAlias ?? null,
    Ancestors: facts.ancestors ?? [],
    ...(facts.usedBy
      ? { UsedBy: facts.usedBy, ...(facts.usedByMore ? { UsedByMore: facts.usedByMore } : {}) }
      : {}),
    ...change,
  }
}

export interface WebhookService {
  list(): Promise<WebhookView[]>
  get(key: string): Promise<WebhookView | undefined>
  create(definition: WebhookDefinition): Promise<WebhookWriteResult>
  update(key: string, definition: WebhookDefinition): Promise<WebhookWriteResult>
  remove(key: string): Promise<WebhookWriteResult>
  /** What a delivery needs to know about the item, read on `db` — the change's transaction. */
  /** `pages`: those several events are about, read together. */
  factsFor(db: Db, event: RaisedWebhookEvent, pages?: ReadAhead): Promise<WebhookFacts>
  /** Queues a delivery per subscriber, once per event however often it is repeated. */
  enqueueFor(db: Db, eventId: string | undefined, facts: WebhookFacts): Promise<number>
  /** Facts and queue at once, outside any outbox. Never throws into the caller. */
  raise(event: RaisedWebhookEvent): Promise<number>
  runDue(now?: Date, limit?: number): Promise<RunReport>
  logs(
    subscriber: string | undefined,
    paging: { skip: number; take: number },
  ): Promise<{ total: number; items: WebhookLogEntry[] }>
}

/** Story 708: why a typed-in secret is refused on a server without the key that seals it. */
export const SECRET_NEEDS_KEY = `A header typed in here is a secret, sealed with ${SECRET_KEY_VARIABLE}, which is not set on this server. Set it, or give the header as env:NAME.`

/** Story 708: why a webhook whose secrets this server cannot open is not changed here. */
export const SEALED_UNREAD = `This webhook's typed-in headers are sealed with ${SECRET_KEY_VARIABLE}, which is not set on this server, so it cannot be changed here.`

const SEALED_UNSENT = `This webhook's typed-in headers are sealed with ${SECRET_KEY_VARIABLE}, which is not set on this server.`

/** Story 1267: the key is set, and isn't the one they were sealed with. */
export const SEALED_WITH_ANOTHER =
  "This webhook's secret headers can't be opened with this site's secret key. Type them again."

/**
 * Why a webhook whose headers can't be opened isn't saved so, or undefined where it may be: with a
 * key, a header typed in takes the place of those that can't be opened. Pure.
 */
export function unreadRefusal(
  unread: Unread | undefined,
  headers: Record<string, string>,
): string | undefined {
  if (!unread) return undefined
  if (unread === 'no-key') return SEALED_UNREAD
  const secrets = Object.values(headers).filter((value) => !envReference(value))
  return secrets.length > 0 && !secrets.includes(MASKED) ? undefined : SEALED_WITH_ANOTHER
}

/** Why typed-in headers can't be opened here: no key to try, or not the one they were sealed with. */
type Unread = 'no-key' | 'another-key'

/** A webhook as stored: its headers whether or not they can be read. */
interface Stored extends WebhookDefinition {
  /** Why its typed-in headers can't be opened here, where they can't. */
  sealedUnread: Unread | undefined
}

export function createWebhookService(options: WebhookServiceOptions): WebhookService {
  const rows = new WebhookRepository(options.db)
  const deliveries = new WebhookDeliveryRepository(options.db)
  const secret = usableSecretKey(options.secretKey)
  const bundles = options.bundles ?? []
  const now = options.now ?? (() => new Date())

  /** A row as a webhook: its `env:` headers always, its typed-in ones where the key opens them. */
  const fromRow = (row: WebhookRow): Stored => {
    let sealed: Record<string, string> = {}
    let sealedUnread: Unread | undefined
    if (row.sealedHeaders)
      try {
        if (!secret) throw new Error('no key')
        sealed = JSON.parse(openSecret(row.sealedHeaders, secret)) as Record<string, string>
      } catch {
        sealedUnread = secret ? 'another-key' : 'no-key'
      }
    const { sealedHeaders: _, headerReferences, payload, workflows, ...rest } = row
    return {
      ...rest,
      headers: { ...sealed, ...headerReferences },
      ...(workflows.length > 0 ? { workflows } : {}),
      ...(payload === 'crombolo' ? { payload } : {}),
      sealedUnread,
    }
  }
  const stored = async (): Promise<Stored[]> => (await rows.all()).map(fromRow)
  const viewOf = ({ sealedUnread: _, ...webhook }: Stored): WebhookView => webhook
  const all = async (): Promise<WebhookView[]> => (await stored()).map(viewOf)
  const storedOne = async (key: string) =>
    (await stored()).find((webhook) => webhook.key === key.toLowerCase())

  /** Its `env:` headers kept as written; the rest sealed, which needs the key. */
  const writeRow = async (webhook: WebhookDefinition) => {
    const references: Record<string, string> = {}
    const secrets: Record<string, string> = {}
    for (const [name, value] of Object.entries(webhook.headers))
      if (envReference(value)) references[name] = value
      else secrets[name] = value
    const typed = Object.keys(secrets).length > 0
    if (typed && !secret) throw new Error('unreachable: a secret sealed without a key')
    await rows.save({
      key: webhook.key,
      name: webhook.name,
      description: webhook.description,
      url: webhook.url,
      enabled: webhook.enabled,
      events: webhook.events,
      contentTypeKeys: webhook.contentTypeKeys,
      workflows: webhook.workflows ?? [],
      payload: webhook.payload === 'crombolo' ? 'crombolo' : null,
      headerReferences: references,
      sealedHeaders: typed && secret ? sealSecret(JSON.stringify(secrets), secret) : null,
    })
  }

  const store = async (webhook: WebhookDefinition): Promise<WebhookWriteResult> => {
    const problems = [...webhookProblems(webhook), ...(await reachProblems(webhook))]
    if (problems.length > 0)
      return { ok: false, status: 400, reason: 'The webhook is not valid.', problems }
    if (!secret && Object.values(webhook.headers).some((value) => !envReference(value)))
      return { ok: false, status: 400, reason: SECRET_NEEDS_KEY }
    await writeRow(webhook)
    return { ok: true, key: webhook.key }
  }

  const outbound: OutboundOptions = {
    allowPrivateAddresses: options.outbound?.allowPrivateAddresses,
    lookup: options.outbound?.lookup,
    fetch: options.fetch,
  }

  /**
   * What saving a webhook refuses beyond its shape (story 301): a header naming a
   * variable it may not send, and an address this site does not send to, where
   * the host resolves already; one that does not yet is checked at each delivery.
   */
  const reachProblems = async (webhook: WebhookDefinition): Promise<string[]> => {
    const problems: string[] = []
    for (const [name, value] of Object.entries(webhook.headers)) {
      const variable = envReference(value)
      const problem =
        variable && headerVariableProblem(name, variable, options.outbound?.headerVariables)
      if (problem) problems.push(problem)
    }
    try {
      await checkedAddress(new URL(webhook.url), outbound)
    } catch (error) {
      if (error instanceof OutboundRefused && !/has no address/.test(error.message))
        problems.push(error.message)
    }
    return problems
  }

  /** A masked value sent back means "keep what is stored". */
  const unmask = (incoming: Record<string, string>, stored: Record<string, string>) => {
    const out: Record<string, string> = {}
    for (const [name, value] of Object.entries(incoming))
      out[name] = value === MASKED ? (stored[name] ?? '') : value
    return out
  }

  const resolveHeaders = (headers: Record<string, string>): Record<string, string> => {
    const out: Record<string, string> = {}
    for (const [name, value] of Object.entries(headers)) {
      const variable = envReference(value)
      if (!variable) {
        out[name] = value
        continue
      }
      const refused = headerVariableProblem(name, variable, options.outbound?.headerVariables)
      if (refused) throw new Error(refused)
      const found = Bun.env[variable]
      if (found === undefined)
        throw new Error(`The header "${name}" names ${variable}, which is not set on the server.`)
      out[name] = found
    }
    return out
  }

  /** Story 262: each delivery a span, counted by outcome, with retries counted too. */
  const deliverToWebhook = (
    delivery: WebhookDelivery,
    webhook: WebhookDefinition,
  ): Promise<{ ok: true } | { ok: false; error: string; retry: boolean }> =>
    inSpan(
      'webhook delivery',
      {
        'crombolo.webhook.event': delivery.eventAlias,
        'crombolo.webhook.attempt': delivery.attempts,
      },
      async (span) => {
        const result = await sendToWebhook(delivery, webhook)
        span.setAttribute('crombolo.webhook.outcome', result.ok ? 'delivered' : 'failed')
        recordWebhook(result.ok ? 'delivered' : 'failed', !result.ok && result.retry)
        return result
      },
      { kind: SpanKind.CLIENT },
    )

  const sendToWebhook = async (
    delivery: WebhookDelivery,
    webhook: WebhookDefinition,
  ): Promise<{ ok: true } | { ok: false; error: string; retry: boolean }> => {
    const body = JSON.stringify(delivery.payload)
    const fixed = {
      'Content-Type': 'application/json',
      'Webhook-Event': delivery.eventAlias,
      'Webhook-Retry-Count': String(delivery.attempts - 1),
      'Webhook-Id': webhook.key,
      'Webhook-Delivery': delivery.id,
      // The change itself, the same for every webhook it reaches (story 171).
      ...(delivery.eventId ? { 'Webhook-Event-Id': delivery.eventId.split(PART)[0] } : {}),
    }
    // The log shows which headers were sent, never what their values were.
    const logged = JSON.stringify({
      ...fixed,
      ...Object.fromEntries(Object.keys(webhook.headers).map((name) => [name, MASKED])),
    })
    const entry = {
      deliveryId: delivery.id,
      subscriber: webhook.key,
      eventAlias: delivery.eventAlias,
      url: webhook.url,
      retryCount: delivery.attempts - 1,
      requestHeaders: logged,
      requestBody: body,
    }
    let headers: Record<string, string>
    try {
      // The receiver can join the trace; logged above without it, as it names no secret.
      headers = withTraceHeaders({ ...resolveHeaders(webhook.headers), ...fixed })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await deliveries.log({
        ...entry,
        statusCode: null,
        success: false,
        exception: true,
        responseHeaders: '{}',
        responseBody: message,
      })
      return { ok: false, error: message, retry: false }
    }
    try {
      const response = await pinnedFetch(
        webhook.url,
        { method: 'POST', headers, body, signal: AbortSignal.timeout(DELIVERY_TIMEOUT_MS) },
        outbound,
      )
      await deliveries.log({
        ...entry,
        statusCode: response.status,
        success: response.ok,
        exception: false,
        ...(await keptAnswer(response)),
      })
      if (response.ok) return { ok: true }
      // A refusal will refuse again; a fault or a busy receiver may not last.
      const retry = response.status >= 500 || response.status === 408 || response.status === 429
      return { ok: false, error: `The receiver answered ${response.status}.`, retry }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      await deliveries.log({
        ...entry,
        statusCode: null,
        success: false,
        exception: true,
        responseHeaders: '{}',
        responseBody: message,
      })
      return { ok: false, error: message, retry: !(error instanceof OutboundRefused) }
    }
  }

  /** To the site's own handler: a job of its own, queued; the job runs it and retries it. */
  const deliverToSite = async (
    delivery: WebhookDelivery,
  ): Promise<{ ok: true } | { ok: false; error: string; retry: boolean }> => {
    if (!options.siteEvents?.handles(delivery.eventAlias))
      return {
        ok: false,
        error: `The site no longer handles ${delivery.eventAlias}.`,
        retry: false,
      }
    try {
      await options.siteEvents.deliver(delivery.payload as SiteEventDelivery)
      return { ok: true }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        retry: true,
      }
    }
  }

  /** Whether this server's code is what a delivery is for; one it has no part in waits. */
  const isForHere = ({ subscriber, eventAlias }: { subscriber: string; eventAlias: string }) => {
    if (subscriber === SITE) return options.siteEvents?.handles(eventAlias) ?? false
    if (!subscriber.startsWith(BUNDLE)) return true
    const id = subscriber.slice(BUNDLE.length)
    if (options.isBundleOn && !options.isBundleOn(id)) return options.hasBundle?.(id) ?? true
    return bundles.some((bundle) => bundle.id === id && bundle.events?.[eventAlias])
  }

  const deliverToBundle = async (
    delivery: WebhookDelivery,
    bundleId: string,
  ): Promise<{ ok: true } | { ok: false; error: string; retry: boolean }> => {
    // A bundle that is off runs nothing of its own (story 222).
    if (options.isBundleOn && !options.isBundleOn(bundleId))
      return {
        ok: false,
        error: `The bundle "${bundleId}" is waiting for an administrator to approve what it may do.`,
        retry: false,
      }
    const handler = bundles.find((bundle) => bundle.id === bundleId)?.events?.[delivery.eventAlias]
    const entry = {
      deliveryId: delivery.id,
      subscriber: `${BUNDLE}${bundleId}`,
      eventAlias: delivery.eventAlias,
      url: `${BUNDLE}${bundleId}`,
      retryCount: delivery.attempts - 1,
      requestHeaders: '{}',
      requestBody: JSON.stringify(delivery.payload),
      statusCode: null,
      responseHeaders: '{}',
    }
    if (!handler) {
      const message = `The bundle "${bundleId}" no longer handles ${delivery.eventAlias}.`
      await deliveries.log({ ...entry, success: false, exception: false, responseBody: message })
      return { ok: false, error: message, retry: false }
    }
    const named = logger('webhooks', bundleId)
    const signal = AbortSignal.timeout(DELIVERY_TIMEOUT_MS)
    let result: BundleEventResult
    try {
      result = await handler({
        event: delivery.eventAlias,
        payload: delivery.payload as { Id: string },
        deliveryId: delivery.id,
        attempt: delivery.attempts,
        fetch: (input, init) => {
          const origins = options.bundleOrigins?.(bundleId)
          const url = new URL(input instanceof Request ? input.url : String(input))
          if (origins && !origins.includes(url.origin))
            return Promise.reject(
              new OutboundRefused(
                `${bundleId} may not reach ${url.origin}: its http.outbound names ${origins.join(', ') || 'nothing'}.`,
              ),
            )
          return pinnedFetch(input, { signal, ...init }, outbound)
        },
        log: {
          info: (message, properties) => named.info(message, properties),
          warn: (message, properties) => named.warn(message, properties),
          error: (message, properties) => named.error(message, properties),
        },
        signal,
      })
    } catch (error) {
      result = {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        retry: true,
      }
    }
    await deliveries.log({
      ...entry,
      success: result.ok,
      exception: false,
      responseBody: result.ok ? '' : result.error,
    })
    return result
  }

  return {
    list: all,
    async get(key) {
      const found = await storedOne(key)
      return found ? viewOf(found) : undefined
    },
    async create(definition) {
      const key = definition.key.toLowerCase()
      if (await storedOne(key)) return { ok: false, status: 409, reason: new IdInUse().message }
      return store({ ...definition, key })
    },
    async update(key, definition) {
      const existing = await storedOne(key)
      if (!existing) return { ok: false, status: 404, reason: 'The webhook could not be found.' }
      const unread = unreadRefusal(existing.sealedUnread, definition.headers)
      if (unread) return { ok: false, status: 400, reason: unread }
      const next = {
        ...definition,
        key: existing.key,
        headers: unmask(definition.headers, existing.headers),
        // The back office has no field for it, so an edit there keeps the one it has.
        ...((definition.payload ?? existing.payload)
          ? { payload: definition.payload ?? existing.payload }
          : {}),
        // Story 441: nor for its workflows, which have a panel of their own.
        ...((definition.workflows ?? existing.workflows)?.length
          ? { workflows: definition.workflows ?? existing.workflows }
          : {}),
      }
      return store(next)
    },
    async remove(key) {
      const existing = await storedOne(key)
      if (!existing) return { ok: false, status: 404, reason: 'The webhook could not be found.' }
      await rows.remove(existing.key)
      return { ok: true, key: existing.key }
    },
    async factsFor(db, event, pages) {
      // Story 440: a bin emptied is about no one item.
      if (!event.key) return { ...event }
      const item = await itemFacts(db, event.key, pages)
      return item ? { ...event, ...item } : { ...event }
    },
    async enqueueFor(db, eventId, raised) {
      const facts = raisedAsNow(raised)
      const webhooks = await all()
      const subscribers = subscribersFor(
        facts,
        facts.contentTypeKey,
        webhooks,
        bundles,
        (alias) => options.siteEvents?.handles(alias) ?? false,
      )
      if (subscribers.length === 0) return 0
      // Story 440: an emptied bin's keys go 1,000 to a delivery, each a part of the one event.
      const parts: WebhookFacts[] = []
      if (facts.keys && facts.keys.length > KEYS_PER_DELIVERY)
        for (let at = 0; at < facts.keys.length; at += KEYS_PER_DELIVERY)
          parts.push({ ...facts, keys: facts.keys.slice(at, at + KEYS_PER_DELIVERY) })
      else parts.push(facts)
      const queued = await new WebhookDeliveryRepository(db).enqueue(
        parts.flatMap((part, n) =>
          subscribers.map((subscriber) => ({
            subscriber,
            eventAlias: facts.alias,
            payload:
              subscriber === SITE
                ? siteEventOf(part)
                : webhookPayload(part, webhooks.find((w) => w.key === subscriber)?.payload),
            ...(eventId ? { eventId: n === 0 ? eventId : `${eventId}${PART}${n + 1}` } : {}),
          })),
        ),
        now(),
      )
      return queued.length
    },
    async raise(event) {
      try {
        return await this.enqueueFor(options.db, undefined, await this.factsFor(options.db, event))
      } catch (error) {
        log.error('Could not queue {event} for {key}: {error}', { ...event, error })
        return 0
      }
    },
    async runDue(at = now(), limit = 25) {
      const report: RunReport = { claimed: 0, done: 0, retrying: 0, failed: 0 }
      await deliveries.releaseStale(new Date(at.getTime() - DELIVERY_STALE_AFTER_MS), MAX_ATTEMPTS)
      const elsewhere = (await deliveries.waitingFor()).filter((waiting) => !isForHere(waiting))
      for (const waiting of elsewhere) report.failed += await deliveries.failCodeless(waiting, at)
      for (const due of await deliveries.due(at, limit, elsewhere)) {
        const delivery = await deliveries.claim(due.id)
        if (!delivery) continue
        report.claimed++
        let result: { ok: true } | { ok: false; error: string; retry: boolean }
        if (delivery.subscriber.startsWith(BUNDLE))
          result = await deliverToBundle(delivery, delivery.subscriber.slice(BUNDLE.length))
        else if (delivery.subscriber === SITE) result = await deliverToSite(delivery)
        else {
          const webhook = await storedOne(delivery.subscriber)
          result = !webhook
            ? { ok: false, error: 'The webhook no longer exists.', retry: false }
            : webhook.sealedUnread
              ? {
                  ok: false,
                  error: webhook.sealedUnread === 'no-key' ? SEALED_UNSENT : SEALED_WITH_ANOTHER,
                  retry: false,
                }
              : await deliverToWebhook(delivery, viewOf(webhook))
        }
        if (result.ok) {
          await deliveries.succeed(delivery)
          report.done++
          continue
        }
        const again = result.retry ? retryAfter(delivery.attempts, at) : undefined
        await deliveries.fail(delivery, result.error, again)
        if (again) report.retrying++
        else report.failed++
      }
      return report
    },
    logs: (subscriber, paging) => deliveries.logs({ subscriber, ...paging }),
  }
}

/** The item's type and ancestors, read in the change's transaction so a delete still knows them. */
async function itemFacts(
  db: Db,
  key: string,
  pages: ReadAhead = new ReadAhead(),
): Promise<Pick<WebhookFacts, 'contentTypeKey' | 'contentTypeAlias' | 'ancestors'> | undefined> {
  const row = await pages.one('key', 'webhook-facts', key, async (keys) => {
    const found = await db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .innerJoin('node as tn', 'tn.id', 'c.content_type_id')
      .leftJoin('content_type as ct', 'ct.node_id', 'tn.id')
      .leftJoin('document as d', (join) =>
        join
          .onRef('d.node_id', '=', 'n.id')
          .on('n.trashed', '=', db.dialect.boolValue(true) as boolean),
      )
      .leftJoin('node as op', 'op.id', 'd.original_parent_id')
      .select([
        'n.unique_id as key',
        'tn.unique_id as type_key',
        'ct.alias as type_alias',
        'n.path as path',
        'op.path as original_path',
        'd.original_parent_id as original_parent_id',
      ])
      .where('n.unique_id', 'in', keys)
      // Story 436: Main's item under the key first.
      .orderBy((eb) => eb.case().when('n.workspace_id', 'is', null).then(0).else(1).end())
      .execute()
    const first = new Map<string, (typeof found)[number]>()
    for (const each of found) if (!first.has(String(each.key))) first.set(String(each.key), each)
    return first
  })
  if (!row) return undefined
  // In the recycle bin its path is the bin's, so its ancestors are where it was.
  const chain = row.original_path
    ? String(row.original_path).split(',')
    : String(row.path).split(',').slice(0, -1)
  const ids = chain.map(Number).filter((id) => id > 0)
  pages.expect('id', ids)
  const nodes = new NodeRepository(db, { pages })
  const keyOf = new Map<number, string>()
  for (const id of ids) {
    const node = await nodes.byId(id)
    if (node) keyOf.set(id, node.key)
  }
  return {
    contentTypeKey: String(row.type_key).toLowerCase(),
    ...(row.type_alias ? { contentTypeAlias: String(row.type_alias) } : {}),
    ancestors: ids
      .reverse()
      .map((id) => keyOf.get(id))
      .filter((k): k is string => Boolean(k)),
  }
}
