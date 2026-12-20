/**
 * Webhooks: kept with the site's files or in this environment, raised by
 * changes, delivered by a background job with retries, and every attempt
 * logged. A server bundle's event handlers ride the same queue. docs/webhooks.md.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { eventNameProblem, type RaisedWebhookEvent } from '@crombolo/api-management/domain'
import {
  ContentTypeRepository,
  type Db,
  NodeRepository,
  ReadAhead,
  type WebhookDelivery,
  WebhookDeliveryRepository,
  type WebhookLogEntry,
  WebhookRepository,
  type WebhookRow,
} from '@crombolo/data'
import type { SiteContentEvent } from '@crombolo/render'
import {
  DefinitionWriteError,
  loadSchemaDirectory,
  setupPlacesOf,
  setupText,
} from '@crombolo/schema'
import type { ApprovalWebhookFacts } from './approvals.ts'
import type { CommerceEventFacts } from './commerce-webhooks.ts'
import { type RunReport, retryAfter } from './form-handlers.ts'
import { logger } from './logging.ts'
import {
  checkedAddress,
  headerVariableProblem,
  type OutboundOptions,
  OutboundRefused,
  pinnedFetch,
} from './outbound-address.ts'
import { openSecret, SECRET_KEY_VARIABLE, sealSecret, usableSecretKey } from './secrets.ts'
import { isOwnChange } from './site-events.ts'
import { inSpan, recordWebhook, SpanKind, withTraceHeaders } from './telemetry.ts'
import {
  envReference,
  isWebhookFile,
  readWebhookFile,
  setupWebhookOf,
  type WebhookDefinition,
  type WebhookStore,
  webhookAliasFor,
  webhookProblems,
} from './webhook-files.ts'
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

export interface WebhookView extends WebhookDefinition {
  store: WebhookStore
}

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

/** What the "Where it's kept" panel shows: where it is, and whether it may move. Pure. */
export function webhookStoreView(
  store: WebhookStore,
  available: { files: boolean; database: boolean },
  locked?: WebhookFilesLocked,
) {
  return {
    store,
    available,
    unavailable: {
      files: available.files
        ? null
        : (locked?.reason ?? "This server cannot change the site's files."),
      database: available.database
        ? null
        : `Keeping it in this environment needs ${SECRET_KEY_VARIABLE} set on the server.`,
    },
  }
}

export type WebhookWriteResult =
  | { ok: true; key: string }
  | { ok: false; status: 400 | 404 | 409; reason: string; detail?: string; problems?: string[] }

/** Story 555: what a locked site says of its webhook files, which only a change writes. */
export interface WebhookFilesLocked {
  reason: string
  detail: string
}

export interface WebhookServiceOptions {
  db: Db
  schemaDir: string
  /** Where the site's types are, which a webhook in TypeScript imports. */
  componentsDir?: string
  /** Whether this node may write the site's files. */
  filesWritable: boolean
  /** Story 555: set while the site's content is locked, when its webhook files are a change's. */
  filesLocked?: () => WebhookFilesLocked | undefined
  secretKey?: string
  bundles?: readonly { id: string; events?: BundleEvents }[]
  fetch?: typeof fetch
  /** What a delivery may reach and send (story 301): the config's `webhooks`. */
  outbound?: {
    headerVariables?: readonly string[]
    allowPrivateAddresses?: boolean
    lookup?: OutboundOptions['lookup']
  }
  /** Publishes the schema directory to a shared store, when there is one. */
  onFilesChanged?: () => Promise<void>
  now?: () => Date
  /**
   * The origins a bundle's event `fetch` may reach (story 308); undefined for a
   * bundle written before schema 4, which the address rule alone holds.
   */
  bundleOrigins?(bundleId: string): readonly string[] | undefined
  /** Whether a bundle is turned on (story 222); its events are not delivered while it is off. */
  isBundleOn?(bundleId: string): boolean
  /** The site's own handlers (story 298): which events it handles, and how one is handed over. */
  siteEvents?: {
    handles(alias: string): boolean
    /** Queues the job that runs the handler; the delivery is done once it is queued. */
    deliver(event: SiteContentEvent): Promise<void>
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
    /** Story 411: what it did, other than a publish or a schedule. */
    kind?: 'unpublish' | 'move' | 'reorder' | 'delete' | 'schedule' | 'access'
    /** Story 417: the times the change set, per language, in UTC; empty when it cleared them. */
    schedule?: Array<{
      culture: string | null
      publishTime: string | null
      unpublishTime: string | null
    }>
    /** Story 411: the page a delete took, named as it was before it went. */
    page?: { key: string; name: string | null }
    /** Story 413: who approved it, and through which workflow. */
    approvedBy?: { key: string; name: string }
    workflow?: string
    /** Story 696: on a workspace's merge, each extension's choice, defaults included. */
    choices?: Array<{
      key: string
      label: string
      option: string
      optionLabel: string
      default: boolean
    }>
  }
  /** Story 400: the workspace a workspace event is about, as it was then. */
  workspace?: {
    key: string
    name: string
    owner: string
    state: 'open' | 'merged'
  }
  /** Who did it, for a workspace event: a person, or a tool acting for one. */
  by?: 'person' | 'tool'
  tool?: { id: string; name: string }
  /** The items a workspace event names: those newly in conflict with Main. */
  items?: Array<{ kind: string; key?: string; path?: string; name: string }>
}

/** The change as a payload names it (story 395). Pure. */
const changeOf = (change: NonNullable<WebhookFacts['change']>) => ({
  Key: change.key,
  Name: change.name,
  By: change.by ?? 'person',
  ...(change.tool ? { Tool: { Id: change.tool.id, Name: change.tool.name } } : {}),
  ...(change.needs
    ? {
        Needs: change.needs.map((n) => ({
          Key: n.key,
          Name: n.name,
          Items: n.items.map((i) => ({ Kind: i.kind, Alias: i.alias })),
        })),
      }
    : {}),
  ...(change.kind ? { Kind: change.kind } : {}),
  ...(change.page ? { Page: { Key: change.page.key, Name: change.page.name } } : {}),
  ...(change.approvedBy
    ? { ApprovedBy: { Key: change.approvedBy.key, Name: change.approvedBy.name } }
    : {}),
  ...(change.workflow ? { Workflow: change.workflow } : {}),
  ...(change.schedule
    ? {
        Schedule: change.schedule.map((e) => ({
          Culture: e.culture,
          PublishTime: e.publishTime,
          UnpublishTime: e.unpublishTime,
        })),
      }
    : {}),
})

/** An event as the site's own handler receives it (story 298). Pure. */
export function siteEventOf(facts: WebhookFacts): SiteContentEvent {
  return {
    alias: facts.alias,
    key: facts.key,
    contentType: facts.contentTypeAlias ?? null,
    cultures: facts.cultures ?? null,
    actor: { kind: facts.actor?.kind ?? 'unknown', name: facts.actor?.name ?? 'Unknown' },
  }
}

/** Story 696: a merge's choices as a payload names them. Pure. */
const choicesOf = (choices: NonNullable<NonNullable<WebhookFacts['change']>['choices']>) =>
  choices.map((c) => ({
    Key: c.key,
    Label: c.label,
    Option: c.option,
    OptionLabel: c.optionLabel,
    Default: c.default,
  }))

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
            ...(facts.change.choices?.length ? { Choices: choicesOf(facts.change.choices) } : {}),
          },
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
  ...(a.outcome ? { Outcome: a.outcome } : {}),
})

/** What a webhook is posted. Pure. */
export function webhookPayload(
  facts: WebhookFacts,
  payload: WebhookDefinition['payload'],
): Record<string, unknown> {
  if (facts.workspace) return { Id: facts.key, ...workspaceOf(facts) }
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
  /** Which stores a new or moved webhook may use on this node. */
  stores(): { files: boolean; database: boolean }
  /** Why the files are not, while the site's content is locked (story 555). */
  filesLocked(): WebhookFilesLocked | undefined
  list(): Promise<WebhookView[]>
  get(key: string): Promise<WebhookView | undefined>
  create(definition: WebhookDefinition, store?: WebhookStore): Promise<WebhookWriteResult>
  update(key: string, definition: WebhookDefinition): Promise<WebhookWriteResult>
  remove(key: string): Promise<WebhookWriteResult>
  move(key: string, store: WebhookStore): Promise<WebhookWriteResult>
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

const unavailable = (store: WebhookStore): WebhookWriteResult => ({
  ok: false,
  status: 400,
  reason:
    store === 'database'
      ? `Keeping a webhook in this environment needs ${SECRET_KEY_VARIABLE} set on the server.`
      : "This server cannot change the site's files, so a webhook cannot be kept with them here.",
})

export function createWebhookService(options: WebhookServiceOptions): WebhookService {
  const rows = new WebhookRepository(options.db)
  const deliveries = new WebhookDeliveryRepository(options.db)
  const dir = join(options.schemaDir, 'webhooks')
  const secret = usableSecretKey(options.secretKey)
  const bundles = options.bundles ?? []
  const now = options.now ?? (() => new Date())

  const filesLocked = () => options.filesLocked?.()
  const stores = () => ({
    files: options.filesWritable && !filesLocked(),
    database: secret !== undefined,
  })
  const unavailableHere = (where: WebhookStore): WebhookWriteResult => {
    const locked = where === 'files' ? filesLocked() : undefined
    return locked ? { ok: false, status: 409, ...locked } : unavailable(where)
  }

  /** Each webhook file, by its file name, as written: content types still aliases. */
  const filesOnDisk = (): Array<{ name: string; webhook: WebhookDefinition }> => {
    if (!existsSync(dir)) return []
    const out: Array<{ name: string; webhook: WebhookDefinition }> = []
    for (const name of readdirSync(dir).filter(isWebhookFile).sort()) {
      const parsed = readWebhookFile(dir, name)
      if (parsed.webhook) out.push({ name, webhook: parsed.webhook })
      else log.warning('A webhook file was skipped: {problems}', { problems: parsed.problems })
    }
    return out
  }

  /**
   * The files' webhooks with their content types as keys (story 161). An alias
   * no type has is logged and kept as a filter nothing matches, so a webhook
   * meant for some types never widens to every type.
   */
  const fromFiles = async (): Promise<WebhookDefinition[]> => {
    const types = new ContentTypeRepository(options.db)
    const out: WebhookDefinition[] = []
    for (const { name, webhook } of filesOnDisk()) {
      const keys: string[] = []
      for (const value of webhook.contentTypeKeys) {
        if (/^[0-9a-f-]{36}$/i.test(value)) keys.push(value)
        else {
          const found = await types.byAlias(value)
          if (found) keys.push(found.key.toLowerCase())
          else {
            log.warning('Webhook {file} names a content type {alias} this site has not got', {
              file: `schema/webhooks/${name}`,
              alias: value,
            })
            keys.push(`unknown:${value}`)
          }
        }
      }
      out.push({ ...webhook, contentTypeKeys: keys })
    }
    return out
  }

  const headersOf = (row: WebhookRow): Record<string, string> => {
    if (!row.sealedHeaders) return {}
    if (!secret)
      throw new Error(
        `${SECRET_KEY_VARIABLE} is not set, so this webhook's headers cannot be read.`,
      )
    return JSON.parse(openSecret(row.sealedHeaders, secret)) as Record<string, string>
  }

  const fromDatabase = async (): Promise<WebhookDefinition[]> =>
    (await rows.all()).map((row) => {
      let headers: Record<string, string> = {}
      try {
        headers = headersOf(row)
      } catch {
        headers = {}
      }
      const { sealedHeaders: _, ...rest } = row
      return { ...rest, headers }
    })

  const all = async (): Promise<WebhookView[]> => [
    ...(await fromFiles()).map((webhook) => ({ ...webhook, store: 'files' as const })),
    ...(await fromDatabase()).map((webhook) => ({ ...webhook, store: 'database' as const })),
  ]

  /** Content types by alias, as a file names them; a key no type has stays a key. */
  const contentTypeAliases = async (keys: readonly string[]) => {
    const types = new ContentTypeRepository(options.db)
    const out: string[] = []
    for (const key of keys) out.push((await types.byKey(key))?.alias ?? key)
    return out
  }
  /** The files that hold a webhook. */
  const filesFor = (key: string) =>
    filesOnDisk()
      .filter(({ webhook }) => webhook.key === key.toLowerCase())
      .map(({ name }) => name)
  /** Changed where it differs; a renamed one moves to its new name. */
  const writeFile = async (webhook: WebhookDefinition) => {
    mkdirSync(dir, { recursive: true })
    const alias = webhook.alias ?? webhookAliasFor(webhook.name, webhook.key)
    const old = filesFor(webhook.key)
    const aliases = await contentTypeAliases(webhook.contentTypeKeys)
    const loaded = loadSchemaDirectory(options.schemaDir, {
      ...(options.componentsDir ? { componentsDir: options.componentsDir } : {}),
    })
    const name = `${alias}.ts`
    const text = setupText(
      join(dir, name),
      old[0] ? readFileSync(join(dir, old[0]), 'utf8') : undefined,
      { kind: 'webhook', webhook: setupWebhookOf({ ...webhook, alias }, aliases) },
      setupPlacesOf(loaded),
      `schema/webhooks/${name}`,
    )
    for (const was of old) if (was !== name) rmSync(join(dir, was), { force: true })
    writeFileSync(join(dir, name), text, 'utf8')
    await options.onFilesChanged?.()
  }
  const removeFile = async (key: string) => {
    for (const name of filesFor(key)) rmSync(join(dir, name), { force: true })
    await options.onFilesChanged?.()
  }
  const writeRow = async (webhook: WebhookDefinition) => {
    const headers = Object.keys(webhook.headers).length > 0 ? webhook.headers : undefined
    if (headers && !secret) throw new Error('unreachable: a database write without a key')
    await rows.save({
      ...webhook,
      workflows: webhook.workflows ?? [],
      sealedHeaders: headers && secret ? sealSecret(JSON.stringify(headers), secret) : null,
    })
  }

  const store = async (
    webhook: WebhookDefinition,
    where: WebhookStore,
  ): Promise<WebhookWriteResult> => {
    if (!stores()[where]) return unavailableHere(where)
    const problems = [...webhookProblems(webhook, where), ...(await reachProblems(webhook))]
    if (problems.length > 0)
      return { ok: false, status: 400, reason: 'The webhook is not valid.', problems }
    if (where === 'files')
      try {
        await writeFile(webhook)
      } catch (error) {
        if (!(error instanceof DefinitionWriteError)) throw error
        return { ok: false, status: 409, reason: error.message }
      }
    else await writeRow(webhook)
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
      await options.siteEvents.deliver(delivery.payload as SiteContentEvent)
      return { ok: true }
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : String(error),
        retry: true,
      }
    }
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
    stores,
    filesLocked,
    list: all,
    async get(key) {
      return (await all()).find((webhook) => webhook.key === key.toLowerCase())
    },
    async create(definition, where) {
      const key = definition.key.toLowerCase()
      if (await this.get(key))
        return { ok: false, status: 409, reason: 'A webhook with that key exists.' }
      // A new webhook starts in this environment when it can, so a typed-in
      // secret is never written to the files by default.
      const chosen = where ?? (stores().database ? 'database' : 'files')
      if (!stores().database && !stores().files)
        return {
          ok: false,
          status: 400,
          reason: `Webhooks cannot be added on this server: set ${SECRET_KEY_VARIABLE}, or add them where the site's files can be changed.`,
        }
      return store({ ...definition, key }, chosen)
    },
    async update(key, definition) {
      const existing = await this.get(key)
      if (!existing) return { ok: false, status: 404, reason: 'The webhook could not be found.' }
      const next = {
        ...definition,
        key: existing.key,
        headers: unmask(definition.headers, existing.headers),
        // The back office has no field for it, so an edit there keeps the file's choice.
        ...((definition.payload ?? existing.payload)
          ? { payload: definition.payload ?? existing.payload }
          : {}),
        // Story 441: nor for its workflows, which have a panel of their own.
        ...((definition.workflows ?? existing.workflows)?.length
          ? { workflows: definition.workflows ?? existing.workflows }
          : {}),
      }
      return store(next, existing.store)
    },
    async remove(key) {
      const existing = await this.get(key)
      if (!existing) return { ok: false, status: 404, reason: 'The webhook could not be found.' }
      if (existing.store === 'files') {
        if (!stores().files) return unavailableHere('files')
        await removeFile(existing.key)
      } else await rows.remove(existing.key)
      return { ok: true, key: existing.key }
    },
    async move(key, where) {
      const existing = await this.get(key)
      if (!existing) return { ok: false, status: 404, reason: 'The webhook could not be found.' }
      if (existing.store === where) return { ok: true, key: existing.key }
      if (existing.store === 'files' && !stores().files) return unavailableHere('files')
      const { store: _, ...definition } = existing
      const written = await store(definition, where)
      if (!written.ok) return written
      if (existing.store === 'files') await removeFile(existing.key)
      else await rows.remove(existing.key)
      return written
    },
    async factsFor(db, event, pages) {
      // Story 440: a bin emptied is about no one item.
      if (!event.key) return { ...event }
      const item = await itemFacts(db, event.key, pages)
      return item ? { ...event, ...item } : { ...event }
    },
    async enqueueFor(db, eventId, facts) {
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
      for (const due of await deliveries.due(at, limit)) {
        const delivery = await deliveries.claim(due.id)
        if (!delivery) continue
        report.claimed++
        let result: { ok: true } | { ok: false; error: string; retry: boolean }
        if (delivery.subscriber.startsWith(BUNDLE))
          result = await deliverToBundle(delivery, delivery.subscriber.slice(BUNDLE.length))
        else if (delivery.subscriber === SITE) result = await deliverToSite(delivery)
        else {
          const webhook = await this.get(delivery.subscriber)
          result = webhook
            ? await deliverToWebhook(delivery, webhook)
            : { ok: false, error: 'The webhook no longer exists.', retry: false }
        }
        if (result.ok) {
          await deliveries.succeed(delivery.id)
          report.done++
          continue
        }
        const again = result.retry ? retryAfter(delivery.attempts, at) : undefined
        await deliveries.fail(delivery.id, result.error, again)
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
