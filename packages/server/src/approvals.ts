/**
 * Approval before publishing (story 028): which workflow covers a page, the
 * gate that refuses publishing a covered page directly, and the requests that
 * go through a workflow's stages. docs/workflows.md.
 *
 * The graph rules are `@crombolo/core`'s; the record is `ApprovalRepository`'s.
 * This decides: who may act, what an edit does to a waiting request, when a
 * stage is done, and when the page is published — at once, or at the time the
 * request asked for (story 029), the schedule job doing the publishing.
 */

import { hasSection, type Principal } from '@crombolo/api-management/domain'
import {
  type Actor,
  type ApprovalsGate,
  type ContentPrincipal,
  systemActor,
} from '@crombolo/content'
import {
  ADMIN_GROUP_ALIAS,
  approvalsNeeded,
  DocumentPermissions,
  descendantStages,
  hasPathAccess,
  normaliseUuid,
  permissionsForPath,
  type SchemaWorkflow,
  SEND_BACK_TO_EDITOR,
  stagesNowWaiting,
  startStages,
  workflowComplete,
  workflowFor,
} from '@crombolo/core'
import {
  type ApprovalAction,
  ApprovalRepository,
  type ApprovalRepository as ApprovalRepositoryType,
  type ApprovalRequest,
  type ApprovalScheduleEntry,
  type ApprovalState,
  type ApprovalStep,
  AuditLog,
  ContentEventRepository,
  type Db,
  DocumentRepository,
  inChunks,
  NodeRepository,
  type NodeSchemaState,
  readWorkflows,
  type StoredWorkflow,
  UserGroupRepository,
  UserRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import type { ContentNotifier } from './content-notifications.ts'
import { type EmailPort, emailReady } from './email.ts'
import { type Compared, compareWithLive } from './page-history.ts'

/** What publishing and unpublishing go through when approval says yes. */
export interface ApprovalPublisher {
  /** As the site, on the approver's behalf: the gate has been passed by approving. */
  publish(
    key: string,
    cultures: string[] | null,
    actor: Actor,
    /** The event the request was approved on; anything later is not published (story 172). */
    approvedHead?: number,
  ): Promise<{ ok: true } | { ok: false; reason: string; kind?: string }>
  unpublish(
    key: string,
    cultures: string[] | null,
    actor: Actor,
  ): Promise<{ ok: true } | { ok: false; reason: string }>
  /** Story 413: the times an approval set, as the site, so its change is passed on. */
  schedule?(
    key: string,
    entries: ReadonlyArray<{
      culture: string | null
      publishTime: Date | null
      unpublishTime: Date | null
    }>,
    actor: Actor,
  ): Promise<{ ok: true } | { ok: false; reason: string }>
}

export interface ApprovalsOptions {
  db: Db
  publisher: ApprovalPublisher
  nodeState?: NodeSchemaState
  email?: EmailPort
  /** Where a link in an e-mail points, e.g. `https://site.example/crombolo`. */
  backOfficeUrl?: string
  /** Queues the content notifications a publish on approval makes (story 045). */
  notifier?: ContentNotifier
  /** Story 441: told an approval's webhook is waiting, so the outbox runs soon. */
  nudge?(): void
  /**
   * Story 669: a page is sent on its own only to make, in a test, a request as those open at
   * the upgrade; nothing else sets it.
   */
  perPageSends?: boolean
}

/** Story 669: why a page is not sent for approval on its own any more. */
export const PER_PAGE_RETIRED =
  'A page is no longer sent for approval on its own: make the change in a workspace and send the workspace.'

/** A refusal a person reads: why, and what to do instead. */
export class ApprovalRefused extends Error {
  constructor(
    message: string,
    readonly status = 400,
    /** The page changed since whoever decides it looked. */
    readonly changed = false,
  ) {
    super(message)
  }
}

/** The page a request or a check is about, as the engine needs it. */
interface PageFacts {
  key: string
  name: string
  chain: string[]
  trashed: boolean
  contentTypeAlias: string | undefined
  contentTypeKey?: string
  variesByCulture: boolean
  /** Story 664: a workspace's request is about the workspace, not a page. */
  workspace?: true
}

/** Story 441: the webhooks each step a request's history records raises. */
const STEP_EVENTS: Partial<
  Record<string, { aliases: string[]; outcome?: 'published' | 'unpublished' | 'scheduled' }>
> = {
  sent: { aliases: ['Crombolo.ApprovalSent'] },
  approved: { aliases: ['Crombolo.ApprovalApproved'] },
  'sent-back': { aliases: ['Crombolo.ApprovalSentBack'] },
  withdrawn: { aliases: ['Crombolo.ApprovalWithdrawn'] },
  superseded: { aliases: ['Crombolo.ApprovalWithdrawn'] },
  restarted: { aliases: ['Crombolo.ApprovalWithdrawn', 'Crombolo.ApprovalSent'] },
  stalled: { aliases: ['Crombolo.ApprovalStalled'] },
  published: { aliases: ['Crombolo.ApprovalFinished'], outcome: 'published' },
  unpublished: { aliases: ['Crombolo.ApprovalFinished'], outcome: 'unpublished' },
  scheduled: { aliases: ['Crombolo.ApprovalFinished'], outcome: 'scheduled' },
}

/** Story 441: what an approval's webhook says, facts only: never a comment, nor the page's content. */
export interface ApprovalWebhookFacts {
  request: string
  page: { key: string; name: string }
  workflow: { alias: string; name: string }
  stage?: { alias: string; name: string; groups: string[] }
  by?: { key: string; name: string }
  at: string
  action: ApprovalAction
  schedule?: Array<{
    culture: string | null
    publishTime: string | null
    unpublishTime: string | null
  }>
  /** ApprovalFinished: published, taken down, or scheduled. */
  outcome?: 'published' | 'unpublished' | 'scheduled'
}

export interface PageApproval {
  /** The workflow that covers the page, as it stands now. */
  workflow: SchemaWorkflow | undefined
  request: RequestView | undefined
  /** Earlier requests, newest first. */
  past: RequestView[]
  can: { send: boolean; requestUnpublish: boolean; publishDirectly: boolean }
}

export interface RequestView {
  key: string
  nodeKey: string
  nodeName: string
  /** The editor's variant segment for the page: `invariant`, or the culture to open. */
  variant: string
  action: ApprovalAction
  cultures: string[] | null
  state: ApprovalRequest['state']
  /** The times it asked for, in ISO form; null to publish on approval. */
  schedule: Array<{
    culture: string | null
    publishTime: string | null
    unpublishTime: string | null
  }> | null
  requestedBy: string
  requestedAt: string
  workflow: SchemaWorkflow
  stages: Array<{
    alias: string
    state: 'waiting' | 'approved' | 'pending' | 'discarded'
    approvals: number
    needed: number
    /** Story 229: waiting, with nobody who could approve it now: why, in words. */
    nobody?: string
    /**
     * Story 697: who approved its visit now, and when; for a request no longer waiting, its
     * last visit's.
     */
    approvedBy: Array<{ userKey: string; at: string }>
    /** Story 697: its last visit ended in a send-back from it. */
    sentBack?: true
  }>
  history: Array<{
    kind: string
    stage: string | null
    userKey: string | null
    comment: string | null
    at: string
  }>
  /** What the asking user may do now. */
  can: { approve: string[]; sendBack: string[]; withdraw: boolean }
}

export interface Approvals {
  /** The workflows the site has, as last synced. */
  workflows(): Promise<StoredWorkflow[]>
  /** Undefined when the caller may go ahead; otherwise why not. */
  publishRefusal(
    principal: Principal | undefined,
    key: string,
    action: ApprovalAction,
  ): Promise<string | undefined>
  /** The same of several pages, by key; one that may go ahead is absent. */
  publishRefusals(
    principal: Principal | undefined,
    keys: readonly string[],
    action: ApprovalAction,
  ): Promise<ReadonlyMap<string, string>>
  /** A branch publish: the root and every page below it. */
  branchRefusal(principal: Principal | undefined, key: string): Promise<string | undefined>
  /** For a page being created and published at once: by its parent and type. */
  newPageRefusal(
    principal: Principal | undefined,
    parentKey: string | null,
    contentTypeKey: string,
  ): Promise<string | undefined>
  /** Undefined when the save may go ahead; otherwise why not. */
  beforeSave(principal: Principal | undefined, key: string): Promise<string | undefined>
  /** What the save does to a waiting request, once it has gone through. */
  afterSave(principal: Principal | undefined, key: string): Promise<void>
  /** Which of these pages have an open request, by normalised key: one read for all of them. */
  withOpenRequest(keys: readonly string[]): Promise<Set<string>>
  /** A direct publish, schedule or unpublish by someone allowed to: a scheduled request ends. */
  afterDirectPublish(principal: Principal | undefined, key: string, what: string): Promise<void>
  /** The schedule job fired one of a page's schedules: a scheduled request goes on or ends. */
  scheduleFired(
    key: string,
    culture: string | null,
    action: 'Release' | 'Expire',
    result: { ok: true } | { ok: false; reason: string },
  ): Promise<void>
  /** Ends scheduled requests whose schedule is gone: the recycle bin, an import, the CLI. */
  sweepScheduled(now?: number): Promise<void>
  /**
   * Story 229: each waiting request whose stage now has nobody who could approve it, told
   * to the site's administrators once, and noted on the request.
   */
  sweepStalled(): Promise<void>
  send(
    principal: Principal,
    key: string,
    action: ApprovalAction,
    cultures: string[] | null,
    comment?: string,
    schedule?: ApprovalScheduleEntry[] | null,
  ): Promise<RequestView>
  approve(
    principal: Principal,
    requestKey: string,
    stage?: string,
    comment?: string,
    /** The save they looked at (`RequestInFull.seen`): refused when the page changed since. */
    seen?: string,
  ): Promise<RequestView>
  sendBack(
    principal: Principal,
    requestKey: string,
    stage: string | undefined,
    comment?: string,
  ): Promise<RequestView>
  withdraw(principal: Principal, requestKey: string): Promise<RequestView>
  forPage(principal: Principal, key: string): Promise<PageApproval>
  /** Requests waiting on a stage the user may approve. */
  waitingFor(principal: Principal): Promise<RequestView[]>
  /** These requests as this person sees them, in this order (story 632). */
  byKeys(principal: Principal, keys: readonly string[]): Promise<RequestView[]>
  /** One request with what it changes, for who may decide it or open its page (story 632). */
  inFull(principal: Principal, requestKey: string): Promise<RequestInFull>
  inFlight(principal: Principal): Promise<RequestView[]>
  finished(
    principal: Principal,
    skip: number,
    take: number,
  ): Promise<{ total: number; items: RequestView[] }>
  /**
   * Story 664: a workspace sent for approval: one request per covering workflow, each at its
   * first stages, on `tx`. True when every one is approved already (`selfApproval: automatic`)
   * or skipped: story 671's skipped part is recorded as its sender's, and nobody is asked.
   */
  startWorkspace(
    principal: Principal,
    input: {
      workspaceRequestId: number
      workspace: { key: string; name: string }
      workflows: ReadonlyArray<{
        workflow: SchemaWorkflow
        version: string
        skipped?: boolean
        /** Story 672: an administrator merges it without this workflow's approval, saying why. */
        notApproved?: { reason: string }
      }>
      note: string | null
      /** When what it publishes goes live, in words, for the approvers. */
      when?: string
    },
    tx: Db,
  ): Promise<boolean>
  /** Story 664: each covering workflow's part of a workspace's request, as this person sees it. */
  ofWorkspace(principal: Principal, workspaceRequestId: number): Promise<RequestView[]>
  /**
   * Story 664: one workflow's part approved or sent back, by the rules a page's request keeps.
   * Story 705: `merge` when this decision approved the last part, so the merge is the caller's.
   */
  decideWorkspacePart(
    principal: Principal,
    requestKey: string,
    verb: 'approve' | 'send-back',
    stage: string | undefined,
    comment: string | undefined,
  ): Promise<{ part: RequestView; merge: boolean }>
  /**
   * Story 664: the parts still waiting end with the workspace's request, saying why; story
   * 672: `not-approved` where an administrator merged it without them. Story 705: on `tx`
   * when given, under the workspace request's lock.
   */
  endWorkspace(
    workspaceRequestId: number,
    how: {
      state: 'withdrawn' | 'sent-back' | 'not-approved'
      userKey: string | null
      comment: string | null
    },
    tx?: Db,
  ): Promise<void>
  /** One page of requests: the pending first, oldest first, then the decided, newest first. */
  requests(
    principal: Principal,
    include: { pending: boolean; decided: boolean },
    skip: number,
    take: number,
  ): Promise<{ total: number; items: RequestView[] }>
}

/** A request in full, as the Inbox opens it (story 632). */
export interface RequestInFull {
  request: RequestView
  /** Who sent it, and what they said. */
  sentBy: string
  note: string | null
  /** The save it stands on, which an approval names to say what it looked at. */
  seen: string
  /** Whether this person may open the page. */
  mayOpen: boolean
  /** Not published yet. */
  fresh: boolean
  /** What publishing it would change; null once decided, and for taking a page down. */
  comparison: Pick<Compared, 'rows'> | null
  languages: Array<{ culture: string; name: string }>
}

const seenOf = (request: ApprovalRequest) => String(request.eventId ?? '')

const SWEEP_GRACE_MS = 5 * 60_000

/** A time as a person reads it in a history or an e-mail, in UTC. Pure. */
export const describeTime = (time: Date): string =>
  `${time.toISOString().slice(0, 16).replace('T', ' ')} UTC`

/** "published at …" for each time a request asks for, culture by culture. Pure. */
export function describeSchedule(
  action: ApprovalAction,
  entries: readonly ApprovalScheduleEntry[],
): string {
  return entries
    .flatMap((e) => {
      const culture = e.culture ? ` (${e.culture})` : ''
      return [
        ...(action === 'publish' && e.publishTime
          ? [`published at ${describeTime(e.publishTime)}${culture}`]
          : []),
        ...(e.unpublishTime ? [`taken down at ${describeTime(e.unpublishTime)}${culture}`] : []),
      ]
    })
    .join(', ')
}

/** Why a request may not carry these times, or undefined when it may. Pure. */
export function scheduleRefusal(
  workflow: SchemaWorkflow,
  action: ApprovalAction,
  cultures: readonly string[] | null,
  entries: readonly ApprovalScheduleEntry[],
  now = Date.now(),
): string | undefined {
  if (entries.length === 0) return undefined
  if (!workflow.scheduling)
    return `"${workflow.name}" does not let a request say when to publish. Send it without a time.`
  const named = new Set((cultures ?? []).map((c) => c.toLowerCase()))
  const seen = new Set<string>()
  for (const e of entries) {
    if (action === 'unpublish' && e.publishTime)
      return 'A request to take the page down can only say when to take it down.'
    for (const time of [e.publishTime, e.unpublishTime])
      if (time && (Number.isNaN(time.getTime()) || time.getTime() <= now))
        return 'Pick a time in the future.'
    if (e.publishTime && e.unpublishTime && e.unpublishTime <= e.publishTime)
      return 'The page has to be taken down after it is published.'
    const culture = e.culture?.toLowerCase() ?? null
    if (culture === null ? cultures !== null : !named.has(culture))
      return culture === null
        ? 'This request names its languages: give each one its own time.'
        : `"${e.culture}" is not one of the languages this request sends.`
    if (seen.has(culture ?? '')) return 'Give each language one time.'
    seen.add(culture ?? '')
  }
  return undefined
}

/**
 * CI, a command-line token and a token exchanged through a provider never
 * decide (stories 160, 351, 364): a person deciding, signed in, is the point
 * of an approval.
 */
function refuseUnattended(principal: Principal): void {
  if (principal.ci) throw new ApprovalRefused('CI cannot approve or send back a request.', 403)
  if (principal.viaToken)
    throw new ApprovalRefused(
      'A command-line token cannot approve or send back a request. Decide it signed in as yourself.',
      403,
    )
  if (principal.viaExchange)
    throw new ApprovalRefused(
      'A sign-in through another service cannot approve or send back a request. Decide it signed in as yourself.',
      403,
    )
}

/**
 * Story 229: the people in these groups who could approve: enabled, not locked, not a
 * service account, and not `except` (the sender, where the workflow refuses self-approval).
 */
export async function approversIn(
  db: Db,
  aliases: readonly string[],
  except?: string,
): Promise<number> {
  if (aliases.length === 0) return 0
  let query = db.q
    .selectFrom('user_account as u')
    .innerJoin('user_group_member as m', 'm.user_id', 'u.id')
    .innerJoin('user_group as g', 'g.id', 'm.user_group_id')
    .select((eb) => eb.fn.count('u.id').distinct().as('n'))
    .where('g.alias', 'in', aliases)
    .where('u.kind', '=', 0)
    .where('u.is_approved', '=', db.dialect.boolValue(true) as boolean)
    .where('u.is_locked_out', '=', db.dialect.boolValue(false) as boolean)
  if (except) query = query.where('u.key', '!=', normaliseUuid(except))
  const rows = await query.execute()
  return Number(rows[0]?.n ?? 0)
}

/** Story 229: a stage nobody can approve, and why: each of its groups, and whether it is there. */
export interface StageNobodyCanApprove {
  workflow: string
  workflowKey: string
  stage: string
  stageName: string
  groups: Array<{ alias: string; name: string | undefined }>
}

/** Story 229: the stages of these workflows nobody could approve, sent by `sender` when given. */
export async function stagesNobodyCanApprove(
  db: Db,
  workflows: readonly SchemaWorkflow[],
  sender?: string,
): Promise<StageNobodyCanApprove[]> {
  const known = new Map(
    (await new UserGroupRepository(db).all()).map((g) => [g.alias, g.name] as const),
  )
  const out: StageNobodyCanApprove[] = []
  for (const workflow of workflows)
    for (const stage of workflow.stages) {
      const except = sender && workflow.selfApproval === 'refused' ? sender : undefined
      if ((await approversIn(db, stage.approvers, except)) > 0) continue
      out.push({
        workflow: workflow.name,
        workflowKey: workflow.key ?? workflow.alias,
        stage: stage.alias,
        stageName: stage.name ?? stage.alias,
        groups: stage.approvers.map((alias) => ({ alias, name: known.get(alias) })),
      })
    }
  return out
}

/** "Legal has no one who can approve it", "Legal is not a group here", for each group. */
export function nobodyWords(stage: StageNobodyCanApprove): string {
  const why = stage.groups.map((g) =>
    g.name === undefined
      ? `"${g.alias}" is not a group here`
      : `${g.name} has nobody who can approve`,
  )
  return `Nobody can approve "${stage.stageName}": ${why.join('; ')}.`
}

export function createApprovals(options: ApprovalsOptions): Approvals {
  const { db } = options
  /**
   * Story 441: the requests on `tx`, each step recorded or stage reached announced as its
   * webhook in the same transaction, so no tool that takes a step can leave it unsaid.
   */
  const requests = (tx: Db = db): ApprovalRepositoryType => {
    const repo = new ApprovalRepository(tx)
    const nameOf = async (key: string | null | undefined) => {
      if (!key) return undefined
      const row = await tx.q
        .selectFrom('user_account')
        .select('user_name')
        .where('key', '=', normaliseUuid(key))
        .executeTakeFirst()
      return { id: key, name: String(row?.user_name ?? 'Someone') }
    }
    const addStep = repo.addStep.bind(repo)
    const record = repo.record.bind(repo)
    // Story 664: a workspace's request raises none of a page's webhooks.
    repo.addStep = async (requestId, stage) => {
      const id = await addStep(requestId, stage)
      const request = await repo.byId(requestId)
      if (request && request.workspaceRequestId === null)
        await announce(tx, 'Crombolo.ApprovalStageReached', request, { stage })
      return id
    }
    repo.record = async (requestId, entry) => {
      await record(requestId, entry)
      const said = STEP_EVENTS[entry.kind]
      if (!said) return
      const request = await repo.byId(requestId)
      if (!request || request.workspaceRequestId !== null) return
      const stage =
        entry.stage ??
        (entry.stepId
          ? (await repo.steps(requestId)).find((s) => s.id === entry.stepId)?.stage
          : undefined)
      const by = await nameOf(entry.userKey)
      for (const alias of said.aliases)
        await announce(tx, alias, request, {
          ...(stage ? { stage } : {}),
          ...(by ? { by } : {}),
          ...(said.outcome ? { outcome: said.outcome } : {}),
        })
    }
    return repo
  }
  const nodes = new NodeRepository(db)
  const groups = new UserGroupRepository(db)
  const audit = new AuditLog(db)
  const documents = () => new DocumentRepository(db, { nodeState: options.nodeState })

  /** What a workflow asks of each page, by key, read for all of them at once. */
  const pagesOf = async (keys: readonly string[]): Promise<Map<string, PageFacts>> => {
    const out = new Map<string, PageFacts>()
    for (const some of inChunks(new Set(keys.map(normaliseUuid)))) {
      const found = await nodes.byKeys(some)
      if (found.length === 0) continue
      const idsOf = (path: string) =>
        path
          .split(',')
          .map(Number)
          .filter((id) => id > 0)
      const keyOf = new Map<number, string>()
      for (const ids of inChunks(new Set(found.flatMap((node) => idsOf(node.path)))))
        for (const row of await nodes.byIds(ids)) keyOf.set(row.id, row.key)
      const types = new Map(
        (
          await db.q
            .selectFrom('content as c')
            .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
            .innerJoin('node as tn', 'tn.id', 'c.content_type_id')
            .select(['c.node_id', 'ct.alias', 'ct.variations', 'tn.unique_id as type_key'])
            .where(
              'c.node_id',
              'in',
              found.map((node) => node.id),
            )
            .execute()
        ).map((row) => [Number(row.node_id), row]),
      )
      for (const node of found) {
        const type = types.get(node.id)
        out.set(node.key, {
          key: node.key,
          contentTypeKey: type?.type_key ? normaliseUuid(String(type.type_key)) : undefined,
          name: node.text ?? node.key,
          chain: idsOf(node.path).flatMap((id) => keyOf.get(id) ?? []),
          trashed: node.trashed,
          contentTypeAlias: type?.alias,
          // Umbraco's flags: 1 is culture, 2 is segment.
          variesByCulture: (Number(type?.variations ?? 0) & 1) === 1,
        })
      }
    }
    return out
  }

  const page = async (key: string): Promise<PageFacts | undefined> =>
    key ? (await pagesOf([key])).get(normaliseUuid(key)) : undefined

  /** Story 664: the workspaces requests are being made for, named before their rows are committed. */
  const knownWorkspaces = new Map<number, { key: string; name: string }>()

  /** What a request is about: its page, or for one workflow's part of a workspace's, the workspace. */
  const factsOf = async (request: ApprovalRequest): Promise<PageFacts | undefined> => {
    if (request.workspaceRequestId === null) return page(request.nodeKey)
    const known = knownWorkspaces.get(request.workspaceRequestId)
    const workspaceFacts = (key: string, name: string): PageFacts => ({
      key: normaliseUuid(key),
      name,
      chain: [],
      trashed: false,
      contentTypeAlias: undefined,
      variesByCulture: false,
      workspace: true,
    })
    const row = await db.q
      .selectFrom('workspace_request as r')
      .innerJoin('workspace as w', 'w.id', 'r.workspace_id')
      .select(['w.key', 'w.name'])
      .where('r.id', '=', request.workspaceRequestId)
      .executeTakeFirst()
    if (row) return workspaceFacts(String(row.key), String(row.name))
    return known ? workspaceFacts(known.key, known.name) : undefined
  }

  const covering = async (facts: PageFacts): Promise<SchemaWorkflow | undefined> =>
    workflowFor(
      (await readWorkflows(db)).map((s) => s.workflow),
      facts.chain,
      facts.contentTypeAlias,
    )

  const groupAliases = async (principal: Principal): Promise<Set<string>> =>
    new Set((await groups.byKeys(principal.groupKeys)).map((g) => g.alias))

  /**
   * A tool acting for a person through an exchanged token (story 367) is gated
   * as the command line is: it never stands in for a person deciding to skip.
   */
  const unattended = (principal: Principal | undefined): boolean =>
    principal === undefined || principal.viaExchange !== undefined

  /** A local operator (no principal) holds no publishing rights of their own. */
  const mayPublish = (
    principal: Principal | undefined,
    facts: PageFacts,
    action: ApprovalAction,
  ): boolean =>
    !unattended(principal) &&
    principal !== undefined &&
    (principal.isAdmin ||
      permissionsForPath(principal.groups, facts.chain).has(
        action === 'publish' ? DocumentPermissions.Publish : DocumentPermissions.Unpublish,
      ))

  /**
   * Refuses, with a 403, a caller who cannot reach the page through their start
   * nodes or lacks a verb on it: asking about a page needs what opening it does.
   */
  const assertMayReach = (principal: Principal, facts: PageFacts, verbs: readonly string[]) => {
    const granted = permissionsForPath(principal.groups, facts.chain)
    if (
      !hasPathAccess(principal.startNodes.document, facts.chain, facts.trashed) ||
      !verbs.every((verb) => granted.has(verb))
    )
      throw new ApprovalRefused('You do not have access to this page.', 403)
  }

  const covers = (workflow: SchemaWorkflow | undefined, action: ApprovalAction) =>
    workflow !== undefined && (action === 'publish' || workflow.unpublish)

  const refusalFor = (
    principal: Principal | undefined,
    facts: PageFacts,
    workflow: SchemaWorkflow | undefined,
    action: ApprovalAction,
  ): string | undefined => {
    if (!workflow || !covers(workflow, action)) return undefined
    if (workflow.publishersMaySkip && mayPublish(principal, facts, action)) return undefined
    return action === 'publish'
      ? `"${facts.name}" needs approval through "${workflow.name}" before it is published. Send it for approval from its Workflow tab.`
      : `Taking "${facts.name}" down needs approval through "${workflow.name}". Request it from its Workflow tab.`
  }

  /**
   * Story 441: an approval step's webhook, in the step's own transaction through the outbox,
   * narrowed as a page's by the page's content type, and by its workflow.
   */
  const announce = async (
    tx: Db,
    alias: string,
    request: ApprovalRequest,
    step: {
      stage?: string
      by?: Principal | { id: string; name: string }
      outcome?: ApprovalWebhookFacts['outcome']
    } = {},
  ) => {
    const facts = await page(request.nodeKey)
    const stage = step.stage ? stageOf(request.workflow, step.stage) : undefined
    const approval: ApprovalWebhookFacts = {
      request: request.key,
      page: { key: request.nodeKey, name: facts?.name ?? request.nodeKey },
      workflow: { alias: request.workflow.alias, name: request.workflow.name },
      ...(stage
        ? {
            stage: { alias: stage.alias, name: stage.name ?? stage.alias, groups: stage.approvers },
          }
        : {}),
      ...(step.by ? { by: { key: normaliseUuid(step.by.id), name: step.by.name } } : {}),
      at: new Date().toISOString(),
      action: request.action,
      ...(request.schedule?.length
        ? {
            schedule: request.schedule.map((e) => ({
              culture: e.culture,
              publishTime: e.publishTime?.toISOString() ?? null,
              unpublishTime: e.unpublishTime?.toISOString() ?? null,
            })),
          }
        : {}),
      ...(step.outcome ? { outcome: step.outcome } : {}),
    }
    await new ContentEventRepository(tx).record({
      // The outbox's kind is 32 characters at most: `approval:StageReached`.
      kind: `approval:${alias.replace('Crombolo.Approval', '')}`,
      entityType: 'ApprovalRequest',
      entityKey: request.key,
      facts: {
        v: 1,
        webhook: {
          alias,
          key: request.key,
          ...(facts?.contentTypeKey ? { contentTypeKey: facts.contentTypeKey } : {}),
          ...(facts?.contentTypeAlias ? { contentTypeAlias: facts.contentTypeAlias } : {}),
          approval,
        },
      },
      actor: step.by
        ? { kind: 'user', name: step.by.name, userKey: normaliseUuid(step.by.id) }
        : { kind: 'system', name: 'System', userKey: null },
    })
    options.nudge?.()
  }

  /** Story 229: who could approve a stage of this request: not its sender, where refused. */
  const membersOf = async (request: ApprovalRequest, aliases: readonly string[]) =>
    approversIn(
      db,
      aliases,
      request.workflow.selfApproval === 'refused' ? request.requestedBy : undefined,
    )

  const stageOf = (workflow: SchemaWorkflow, alias: string) =>
    workflow.stages.find((s) => s.alias === alias)

  /** Approvals given in a stage visit, by distinct user. */
  const approvalsIn = async (
    repo: ApprovalRepositoryType,
    request: ApprovalRequest,
    step: ApprovalStep,
  ) => {
    const history = await repo.history(request.id)
    return new Set(
      history
        .filter((h) => h.kind === 'approved' && h.stepId === step.id && h.userKey)
        .map((h) => h.userKey as string),
    )
  }

  const notify = async (
    to: 'approvers' | 'editor' | 'administrators',
    request: ApprovalRequest,
    stages: readonly string[],
    subject: string,
    body: string,
  ) => {
    if (!emailReady(options.email)) return
    let emails: string[] = []
    if (to === 'administrators') {
      const rows = await db.q
        .selectFrom('user_account as u')
        .innerJoin('user_group_member as m', 'm.user_id', 'u.id')
        .innerJoin('user_group as g', 'g.id', 'm.user_group_id')
        .select('u.email')
        .distinct()
        .where('g.alias', '=', ADMIN_GROUP_ALIAS)
        .where('u.kind', '=', 0)
        .where('u.is_approved', '=', db.dialect.boolValue(true) as boolean)
        .execute()
      emails = rows.map((r) => r.email).filter(Boolean)
    } else if (to === 'editor') {
      const rows = await db.q
        .selectFrom('user_account')
        .select('email')
        .where('key', '=', request.requestedBy)
        .execute()
      emails = rows.map((r) => r.email)
    } else {
      const aliases = stages.flatMap((s) => stageOf(request.workflow, s)?.approvers ?? [])
      if (aliases.length === 0) return
      const rows = await db.q
        .selectFrom('user_account as u')
        .innerJoin('user_group_member as m', 'm.user_id', 'u.id')
        .innerJoin('user_group as g', 'g.id', 'm.user_group_id')
        .select('u.email')
        .distinct()
        .where('g.alias', 'in', aliases)
        .where('u.is_approved', '=', db.dialect.boolValue(true) as boolean)
        .execute()
      emails = rows.map((r) => r.email)
    }
    if (emails.length === 0) return
    const workspace = request.workspaceRequestId === null ? undefined : await factsOf(request)
    const link = !options.backOfficeUrl
      ? ''
      : workspace
        ? `\n\n${options.backOfficeUrl}/section/content/workspaces?workspace=${workspace.key}`
        : `\n\n${options.backOfficeUrl}/section/content/workspace/document/edit/${request.nodeKey}`
    await options.email.send({
      to: emails.map((email) => ({ email })),
      subject,
      text: `${body}${link}`,
    })
  }

  const auditStep = async (
    principal: Principal | undefined,
    facts: PageFacts | undefined,
    action: string,
    detail: string,
  ) => {
    await audit.record({
      category: 'content',
      action,
      source: 'request',
      userKey: principal?.id ?? null,
      userName: principal?.name ?? null,
      entityType: facts?.workspace ? 'Workspace' : 'Document',
      entityKey: facts?.key ?? null,
      entityName: facts?.name ?? null,
      detail,
    })
  }

  /** Whether the person who made the change is in one of these groups. */
  const requesterIn = async (
    request: ApprovalRequest,
    approvers: readonly string[],
    actor: Principal | undefined,
  ): Promise<boolean> => {
    // Story 314: the requester viewing as groups is in exactly those.
    if (actor?.viewingAs && normaliseUuid(actor.id) === request.requestedBy)
      return actor.groups.some((g) => approvers.includes(g.alias))
    const member = await db.q
      .selectFrom('user_group_member as m')
      .innerJoin('user_group as g', 'g.id', 'm.user_group_id')
      .innerJoin('user_account as u', 'u.id', 'm.user_id')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('u.key', '=', request.requestedBy)
      .where('g.alias', 'in', approvers.length > 0 ? approvers : [''])
      .execute()
    return Number(member[0]?.n ?? 0) > 0
  }

  /**
   * Stages just reached count the person who made the change as approving
   * when the workflow says so and they are in the stage's groups.
   */
  const reach = async (
    repo: ApprovalRepositoryType,
    request: ApprovalRequest,
    stages: readonly string[],
    actor: Principal | undefined,
  ): Promise<void> => {
    for (const stage of stages) {
      const stepId = await repo.addStep(request.id, stage)
      if (request.workflow.selfApproval !== 'automatic') continue
      const approvers = stageOf(request.workflow, stage)?.approvers ?? []
      if (await requesterIn(request, approvers, actor))
        await repo.record(request.id, {
          kind: 'approved',
          stepId,
          stage,
          userKey: request.requestedBy,
          comment: 'counted automatically: they made the change',
        })
    }
  }

  /** Marks done whatever stages have their approvals, reaches what follows, and publishes at the end. */
  /** True when every last stage has approved: the caller publishes, once its transaction is over. */
  const settle = async (
    repo: ApprovalRepositoryType,
    request: ApprovalRequest,
    actor: Principal | undefined,
  ): Promise<boolean> => {
    for (let round = 0; round < request.workflow.stages.length + 1; round++) {
      const steps = await repo.steps(request.id)
      let moved = false
      for (const step of steps.filter((s) => s.state === 'waiting')) {
        const stage = stageOf(request.workflow, step.stage)
        if (!stage) continue
        const given = await approvalsIn(repo, request, step)
        if (
          given.size >= approvalsNeeded(stage.required, await membersOf(request, stage.approvers))
        ) {
          await repo.setStepState(step.id, 'approved')
          moved = true
        }
      }
      const now = await repo.steps(request.id)
      const approved = new Set(now.filter((s) => s.state === 'approved').map((s) => s.stage))
      const reached = new Set(
        now.filter((s) => s.state === 'waiting' || s.state === 'approved').map((s) => s.stage),
      )
      if (workflowComplete(request.workflow, approved)) return true
      const next = stagesNowWaiting(request.workflow, approved, reached)
      if (next.length > 0) {
        await reach(repo, request, next, actor)
        const facts = await factsOf(request)
        await notify(
          'approvers',
          request,
          next,
          `Waiting for your approval: ${facts?.name ?? 'a page'}`,
          `"${facts?.name}" is waiting for approval through "${request.workflow.name}".`,
        )
        moved = true
      }
      if (!moved) return false
    }
    return false
  }

  /** The time a request's entry asks it to act at: publish for a publish request, take down otherwise. */
  const dueAt = (request: ApprovalRequest, entry: ApprovalScheduleEntry) =>
    request.action === 'publish' ? entry.publishTime : entry.unpublishTime

  /** Removes the schedule rows a request wrote, culture by culture. */
  const clearSchedule = async (request: ApprovalRequest) => {
    if (!request.schedule) return
    await documents().setSchedule(
      request.nodeKey,
      request.schedule.map((e) => ({ culture: e.culture, publishTime: null, unpublishTime: null })),
    )
  }

  /** An approved page that could not be published goes back to its editor with the reason. */
  const unpublishable = async (
    request: ApprovalRequest,
    facts: PageFacts | undefined,
    reason: string,
  ) => {
    const repo = requests()
    await repo.setState(request.id, 'sent-back')
    await repo.record(request.id, {
      kind: 'sent-back',
      comment: `approved, but it could not be ${request.action === 'publish' ? 'published' : 'taken down'}: ${reason}`,
    })
    await notify(
      'editor',
      request,
      [],
      `Could not publish: ${facts?.name ?? 'a page'}`,
      `"${facts?.name}" was approved but could not be published: ${reason}`,
    )
  }

  /** The request is done: recorded as approved, and its editor told. */
  const approved = async (request: ApprovalRequest, principal: Principal | undefined) => {
    const facts = await page(request.nodeKey)
    await requests().setState(request.id, 'approved')
    await auditStep(
      principal,
      facts,
      request.action === 'publish' ? 'Published on approval' : 'Unpublished on approval',
      `through "${request.workflow.name}"`,
    )
    await notify(
      'editor',
      request,
      [],
      `Approved: ${facts?.name ?? 'a page'}`,
      `"${facts?.name}" was approved through "${request.workflow.name}" and is now ${request.action === 'publish' ? 'published' : 'taken down'}.`,
    )
  }

  /**
   * Publishes (or takes down) a fully approved page, outside any transaction:
   * publishing takes the content tree's lock, which must never be waited on
   * from inside one. What the request asked to happen later is scheduled
   * instead, and the request stays open until it has. A page that cannot be
   * published goes back to its editor with the reason, rather than sitting
   * approved and unpublished.
   */
  const finish = async (
    request: ApprovalRequest,
    principal: Principal | undefined,
  ): Promise<void> => {
    const repo = requests()
    const facts = await page(request.nodeKey)
    const now = Date.now()
    const later: ApprovalScheduleEntry[] = []
    const expires: ApprovalScheduleEntry[] = []
    let cultures: string[] | null | undefined = request.cultures
    let passed = false
    if (request.schedule) {
      const nowCultures: Array<string | null> = []
      for (const entry of request.schedule) {
        const due = dueAt(request, entry)
        if (due && due.getTime() > now) {
          later.push(request.action === 'publish' ? entry : { ...entry, publishTime: null })
          continue
        }
        if (due) passed = true
        nowCultures.push(entry.culture)
        if (request.action === 'publish' && entry.unpublishTime)
          expires.push({ ...entry, publishTime: null })
      }
      // Cultures the request names without a time publish on approval.
      const timed = new Set(request.schedule.map((e) => e.culture?.toLowerCase()))
      const untimed = (request.cultures ?? []).filter((c) => !timed.has(c.toLowerCase()))
      cultures = nowCultures.includes(null)
        ? request.cultures
        : nowCultures.length + untimed.length > 0
          ? [...(nowCultures as string[]), ...untimed]
          : undefined
    }
    // As the site, on the approver's behalf; the publish raises the notification, with this
    // note, and story 413: passes the editor's change on, naming the approver.
    const approvalActor = () =>
      systemActor('Approval', {
        source: principal ? 'request' : 'job',
        user: principal ? { id: principal.id, name: principal.name } : undefined,
        note: `approved through "${request.workflow.name}"`,
        approval: { editorKey: request.requestedBy, workflow: request.workflow.name },
      })
    if (cultures !== undefined) {
      const actor = approvalActor()
      const result =
        request.action === 'publish'
          ? await options.publisher.publish(
              request.nodeKey,
              cultures,
              actor,
              request.eventId ?? undefined,
            )
          : await options.publisher.unpublish(request.nodeKey, cultures, actor)
      if (!result.ok)
        return unpublishable(
          request,
          facts,
          'kind' in result && result.kind === 'stale'
            ? 'it was changed after it was approved, so it needs approving again'
            : result.reason,
        )
      await repo.record(request.id, {
        kind: request.action === 'publish' ? 'published' : 'unpublished',
        userKey: principal?.id ?? null,
        comment: passed ? 'the requested time had passed when it was approved' : null,
      })
    }
    if (later.length + expires.length > 0) {
      // Story 413: through the operations, so the editor's change carries the times on.
      const set = options.publisher.schedule
        ? await options.publisher.schedule(request.nodeKey, [...later, ...expires], approvalActor())
        : undefined
      if (!set?.ok) await documents().setSchedule(request.nodeKey, [...later, ...expires])
    }
    if (later.length === 0) return approved(request, principal)
    const when = describeSchedule(request.action, later)
    await repo.setState(request.id, 'scheduled')
    await repo.record(request.id, {
      kind: 'scheduled',
      userKey: principal?.id ?? null,
      comment: when,
    })
    await auditStep(
      principal,
      facts,
      'Scheduled on approval',
      `${when}, through "${request.workflow.name}"`,
    )
    await notify(
      'editor',
      request,
      [],
      `Approved: ${facts?.name ?? 'a page'}`,
      `"${facts?.name}" was approved through "${request.workflow.name}" and will be ${when}.`,
    )
  }

  const view = async (principal: Principal, request: ApprovalRequest): Promise<RequestView> => {
    const repo = requests()
    const steps = await repo.steps(request.id)
    const history = await repo.history(request.id)
    const mine = await groupAliases(principal)
    const facts = await factsOf(request)
    const current = new Map<string, ApprovalStep>()
    const latest = new Map<string, ApprovalStep>()
    for (const step of steps) {
      latest.set(step.stage, step)
      if (step.state === 'waiting' || step.state === 'approved') current.set(step.stage, step)
    }
    // A stage's last visit counts in the run that ended it unless a stage before it ran again
    // after it, as a send-back to that stage does.
    const lastRun = (alias: string) => {
      const last = latest.get(alias)
      if (!last) return undefined
      for (const [other, step] of latest)
        if (step.id > last.id && descendantStages(request.workflow, other).has(alias))
          return undefined
      return last
    }
    const stages: RequestView['stages'] = []
    for (const stage of request.workflow.stages) {
      const step = current.get(stage.alias)
      const given = step
        ? history.filter((h) => h.kind === 'approved' && h.stepId === step.id).length
        : 0
      const shownStep = step ?? (request.state === 'waiting' ? undefined : lastRun(stage.alias))
      const approvedBy = shownStep
        ? history
            .filter((h) => h.kind === 'approved' && h.stepId === shownStep.id && h.userKey)
            .map((h) => ({ userKey: h.userKey as string, at: h.createDate.toISOString() }))
        : []
      const able = await membersOf(request, stage.approvers)
      const stuck =
        step?.state === 'waiting' && request.state === 'waiting' && able === 0
          ? (
              await stagesNobodyCanApprove(
                db,
                [{ ...request.workflow, stages: [stage] }],
                request.workflow.selfApproval === 'refused' ? request.requestedBy : undefined,
              )
            )[0]
          : undefined
      stages.push({
        alias: stage.alias,
        state: step
          ? (step.state as 'waiting' | 'approved')
          : steps.some((s) => s.stage === stage.alias)
            ? 'discarded'
            : 'pending',
        approvals: given,
        needed: approvalsNeeded(stage.required, able),
        ...(stuck ? { nobody: nobodyWords(stuck) } : {}),
        approvedBy,
        ...(!step && shownStep?.state === 'sent-back' ? { sentBack: true as const } : {}),
      })
    }
    const waiting = request.state === 'waiting'
    const actionable = waiting
      ? request.workflow.stages.filter(
          (s) => current.get(s.alias)?.state === 'waiting' && s.approvers.some((a) => mine.has(a)),
        )
      : []
    const already = (alias: string) =>
      history.some(
        (h) =>
          h.kind === 'approved' &&
          h.stepId === current.get(alias)?.id &&
          h.userKey === normaliseUuid(principal.id),
      )
    const ownChange = normaliseUuid(principal.id) === request.requestedBy
    let variant = 'invariant'
    if (facts?.variesByCulture) {
      const fallback = await db.q
        .selectFrom('language')
        .select('iso_code')
        .where('is_default', '=', db.dialect.boolValue(true) as boolean)
        .execute()
      variant = request.cultures?.[0] ?? fallback[0]?.iso_code ?? 'invariant'
    }
    return {
      key: request.key,
      nodeKey: request.nodeKey,
      nodeName: facts?.name ?? request.nodeKey,
      variant,
      action: request.action,
      cultures: request.cultures,
      state: request.state,
      schedule:
        request.schedule?.map((e) => ({
          culture: e.culture,
          publishTime: e.publishTime?.toISOString() ?? null,
          unpublishTime: e.unpublishTime?.toISOString() ?? null,
        })) ?? null,
      requestedBy: request.requestedBy,
      requestedAt: request.requestedAt.toISOString(),
      workflow: request.workflow,
      stages,
      history: history.map((h) => ({
        kind: h.kind,
        stage: h.stage,
        userKey: h.userKey,
        comment: h.comment,
        at: h.createDate.toISOString(),
      })),
      can: {
        approve:
          ownChange && request.workflow.selfApproval === 'refused'
            ? []
            : actionable.filter((s) => !already(s.alias)).map((s) => s.alias),
        sendBack: actionable.map((s) => s.alias),
        withdraw: (waiting || request.state === 'scheduled') && (ownChange || principal.isAdmin),
      },
    }
  }

  /** After a decision's transaction: publishes when it completed a page's workflow, then the request as it stands. */
  const concluded = async (
    principal: Principal,
    outcome: { request: ApprovalRequest; complete: boolean; merge?: boolean },
  ): Promise<{ view: RequestView; merge: boolean }> => {
    if (outcome.complete && outcome.request.workspaceRequestId === null)
      await finish(outcome.request, principal)
    return {
      view: await view(principal, (await requests().byKey(outcome.request.key)) as ApprovalRequest),
      merge: outcome.merge ?? false,
    }
  }

  /**
   * Story 705: the request read again under its row's lock, and its workspace request's
   * before that, so decisions given at the same moment run one after the other.
   */
  const lockOpen = async (
    tx: Db,
    repo: ApprovalRepositoryType,
    request: ApprovalRequest,
    open: readonly ApprovalState[] = ['waiting'],
  ): Promise<ApprovalRequest> => {
    const whole =
      request.workspaceRequestId === null
        ? undefined
        : await new WorkspaceRequestRepository(tx).locked(request.workspaceRequestId)
    const fresh = await repo.locked(request.id)
    if (!fresh || !open.includes(fresh.state) || (whole && whole.state !== 'waiting'))
      throw new ApprovalRefused('This request has already been decided.', 409)
    return fresh
  }

  /**
   * Story 664: a workspace's part that completed is approved. Story 705: asked under the
   * workspace request's lock, true for the one decision that leaves every part done.
   */
  const lastPart = async (repo: ApprovalRepositoryType, request: ApprovalRequest) => {
    if (request.workspaceRequestId === null) return false
    await repo.setState(request.id, 'approved')
    return (await repo.ofWorkspaceRequest(request.workspaceRequestId)).every(
      (p) => p.state === 'approved' || p.state === 'skipped' || p.state === 'not-approved',
    )
  }

  const needsComment = (
    workflow: SchemaWorkflow,
    decision: 'approve' | 'send-back',
    comment: string | undefined,
  ) =>
    (workflow.comments === 'always' ||
      (workflow.comments === 'on-send-back' && decision === 'send-back')) &&
    !comment?.trim()

  const waitingRequest = async (requestKey: string): Promise<ApprovalRequest> => {
    const request = await requests().byKey(requestKey)
    if (!request) throw new ApprovalRefused('There is no such request.', 404)
    if (request.state !== 'waiting')
      throw new ApprovalRefused('This request has already been decided.', 409)
    return request
  }

  const approveRequest = async (
    principal: Principal,
    requestKey: string,
    stage?: string,
    comment?: string,
    seen?: string,
  ): Promise<{ view: RequestView; merge: boolean }> => {
    refuseUnattended(principal)
    const request = await waitingRequest(requestKey)
    if (seen !== undefined && seen !== seenOf(request))
      throw new ApprovalRefused(
        'This page has changed since you opened it. Check the changes again.',
        409,
        true,
      )
    const current = await view(principal, request)
    const target = stage ?? current.can.approve[0]
    if (!target || !current.can.approve.includes(target))
      throw new ApprovalRefused(
        normaliseUuid(principal.id) === request.requestedBy &&
          request.workflow.selfApproval === 'refused'
          ? 'You made this change, so someone else has to approve it.'
          : 'There is no stage waiting for your approval on this request.',
        403,
      )
    if (needsComment(request.workflow, 'approve', comment))
      throw new ApprovalRefused('This workflow asks for a comment with every decision.')
    const outcome = await db.transaction(async (tx) => {
      const repo = requests(tx)
      const fresh = await lockOpen(tx, repo, request)
      const step = (await repo.steps(fresh.id)).find(
        (s) => s.stage === target && s.state === 'waiting',
      )
      const me = normaliseUuid(principal.id)
      if (
        !step ||
        (await repo.history(fresh.id)).some(
          (h) => h.kind === 'approved' && h.stepId === step.id && h.userKey === me,
        )
      )
        throw new ApprovalRefused(
          'There is no stage waiting for your approval on this request.',
          403,
        )
      await repo.record(fresh.id, {
        kind: 'approved',
        stepId: step.id,
        stage: target,
        userKey: principal.id,
        comment: comment?.trim() || null,
      })
      const complete = await settle(repo, fresh, principal)
      const merge = complete && (await lastPart(repo, fresh))
      await auditStep(
        principal,
        await factsOf(fresh),
        'Approved',
        `stage "${target}" of "${fresh.workflow.name}"`,
      )
      return { request: fresh, complete, merge }
    })
    return concluded(principal, outcome)
  }

  const sendBackRequest = async (
    principal: Principal,
    requestKey: string,
    stage: string | undefined,
    comment?: string,
  ): Promise<{ view: RequestView; merge: boolean }> => {
    refuseUnattended(principal)
    const request = await waitingRequest(requestKey)
    const current = await view(principal, request)
    const from = stage ?? current.can.sendBack[0]
    if (!from || !current.can.sendBack.includes(from))
      throw new ApprovalRefused('There is no stage waiting for your decision on this request.', 403)
    if (needsComment(request.workflow, 'send-back', comment))
      throw new ApprovalRefused('Say why it is being sent back.')
    const outcome = await db.transaction(async (tx) => {
      const repo = requests(tx)
      const fresh = await lockOpen(tx, repo, request)
      const steps = await repo.steps(fresh.id)
      if (!steps.some((s) => s.stage === from && s.state === 'waiting'))
        throw new ApprovalRefused(
          'There is no stage waiting for your decision on this request.',
          403,
        )
      const to = stageOf(fresh.workflow, from)?.sendBack ?? SEND_BACK_TO_EDITOR
      let complete = false
      await repo.record(fresh.id, {
        kind: 'sent-back',
        stage: from,
        userKey: principal.id,
        comment: comment?.trim() || null,
      })
      const facts = await factsOf(fresh)
      if (to === SEND_BACK_TO_EDITOR) {
        for (const step of steps.filter((s) => s.state === 'waiting' || s.state === 'approved'))
          await repo.setStepState(step.id, step.stage === from ? 'sent-back' : 'discarded')
        await repo.setState(fresh.id, 'sent-back')
        await notify(
          'editor',
          fresh,
          [],
          `Sent back: ${facts?.name ?? 'a page'}`,
          `"${facts?.name}" was sent back${comment ? `:\n\n${comment}` : '.'}`,
        )
      } else {
        // The stage it goes back to runs again, and so does everything after it.
        const redo = new Set([to, ...descendantStages(fresh.workflow, to)])
        for (const step of steps.filter(
          (s) => (s.state === 'waiting' || s.state === 'approved') && redo.has(s.stage),
        ))
          await repo.setStepState(step.id, step.stage === from ? 'sent-back' : 'discarded')
        await reach(repo, fresh, [to], principal)
        await notify(
          'approvers',
          fresh,
          [to],
          `Back for your approval: ${facts?.name ?? 'a page'}`,
          `"${facts?.name}" was sent back to you${comment ? `:\n\n${comment}` : '.'}`,
        )
        complete = await settle(repo, fresh, principal)
      }
      const merge = complete && (await lastPart(repo, fresh))
      await auditStep(
        principal,
        facts,
        'Sent back',
        `from stage "${from}" of "${fresh.workflow.name}" to ${to === SEND_BACK_TO_EDITOR ? 'the editor' : `"${to}"`}`,
      )
      return { request: fresh, complete, merge }
    })
    return concluded(principal, outcome)
  }

  /** Story 664: one workflow's part of a workspace's request is decided on the workspace. */
  const refuseWorkspacePart = async (requestKey: string) => {
    if ((await requests().byKey(requestKey))?.workspaceRequestId != null)
      throw new ApprovalRefused(
        'This is part of a workspace sent for approval: decide it there.',
        409,
      )
  }

  return {
    workflows: () => readWorkflows(db),

    async publishRefusal(principal, key, action) {
      const facts = await page(key)
      if (!facts) return undefined
      return refusalFor(principal, facts, await covering(facts), action)
    },

    async publishRefusals(principal, keys, action) {
      const out = new Map<string, string>()
      const workflows = (await readWorkflows(db)).map((s) => s.workflow)
      if (workflows.length === 0) return out
      for (const [key, facts] of await pagesOf(keys)) {
        const workflow = workflowFor(workflows, facts.chain, facts.contentTypeAlias)
        const refusal = refusalFor(principal, facts, workflow, action)
        if (refusal) out.set(key, refusal)
      }
      return out
    },

    async branchRefusal(principal, key) {
      const root = await nodes.byKey(key)
      if (!root) return undefined
      const workflows = (await readWorkflows(db)).map((s) => s.workflow)
      if (workflows.length === 0) return undefined
      const below = await db.q
        .selectFrom('node')
        .select('unique_id')
        .where((eb) => eb.or([eb('id', '=', root.id), eb('path', 'like', `${root.path},%`)]))
        .orderBy('level')
        .execute()
      for (const row of below) {
        const facts = await page(String(row.unique_id))
        if (!facts) continue
        const refusal = refusalFor(principal, facts, await covering(facts), 'publish')
        if (refusal) return refusal
      }
      return undefined
    },

    async newPageRefusal(principal, parentKey, contentTypeKey) {
      const parent = parentKey ? await page(parentKey) : undefined
      const type = await db.q
        .selectFrom('content_type as ct')
        .innerJoin('node as n', 'n.id', 'ct.node_id')
        .select('ct.alias')
        .where('n.unique_id', '=', normaliseUuid(contentTypeKey))
        .execute()
      const facts: PageFacts = {
        key: '',
        name: 'This page',
        chain: parent?.chain ?? [],
        trashed: false,
        contentTypeAlias: type[0]?.alias,
        variesByCulture: false,
      }
      return refusalFor(principal, facts, await covering(facts), 'publish')
    },

    async beforeSave(principal, key) {
      const request = await requests().openFor(key)
      if (!request || (principal?.isAdmin && !unattended(principal))) return undefined
      const edit = request.workflow.onEdit
      if (request.state === 'scheduled') {
        if (edit === 'lock' || edit === 'lock-after-first-approval')
          return `This page is approved and will be ${describeSchedule(request.action, request.schedule ?? [])}. It cannot be changed until then; withdraw the request to change it.`
        return undefined
      }
      if (edit === 'lock')
        return 'This page is waiting for approval and cannot be changed until it is decided.'
      if (edit === 'lock-after-first-approval') {
        const history = await requests().history(request.id)
        if (history.some((h) => h.kind === 'approved'))
          return 'This page has been approved by someone already, and cannot be changed until the request is decided.'
      }
      return undefined
    },

    async withOpenRequest(keys) {
      return keys.length === 0 ? new Set() : requests().openAmong(keys)
    },

    async afterSave(principal, key) {
      const repo = requests()
      const request = await repo.openFor(key)
      if (!request) return
      const head =
        (await new DocumentRepository(db, { nodeState: options.nodeState }).eventMarkers(key))
          ?.head ?? null
      if (head === request.eventId) return
      // Administrators may always edit; the request goes on, on what they saved.
      if (
        !(principal?.isAdmin && !unattended(principal)) &&
        request.workflow.onEdit === 'withdraw'
      ) {
        await repo.setState(request.id, 'withdrawn')
        await repo.record(request.id, {
          kind: 'withdrawn',
          userKey: principal?.id ?? null,
          comment: 'the page was changed after it was sent',
        })
        if (request.state === 'scheduled') await clearSchedule(request)
        return
      }
      await repo.setEvent(request.id, head)
      await repo.record(request.id, { kind: 'edited', userKey: principal?.id ?? null })
    },

    async send(principal, key, action, cultures, comment, schedule) {
      // Story 669: a covered change is made in a workspace, and the workspace is sent.
      if (!options.perPageSends) throw new ApprovalRefused(PER_PAGE_RETIRED, 410)
      const facts = await page(key)
      if (!facts) throw new ApprovalRefused('The page could not be found.', 404)
      assertMayReach(principal, facts, [DocumentPermissions.Read, DocumentPermissions.Update])
      const workflow = await covering(facts)
      if (!workflow || !covers(workflow, action))
        throw new ApprovalRefused(
          action === 'publish'
            ? 'No workflow covers this page: it can be published directly.'
            : 'Taking this page down needs no approval.',
        )
      const timed = (schedule ?? []).filter((e) => e.publishTime || e.unpublishTime)
      const refusal = scheduleRefusal(workflow, action, cultures, timed)
      if (refusal) throw new ApprovalRefused(refusal)
      // Story 229: every stage on its path must have someone who could approve it.
      const nobody = await stagesNobodyCanApprove(db, [workflow], principal.id)
      if (nobody.length > 0)
        throw new ApprovalRefused(
          `${nobody.map(nobodyWords).join(' ')} Ask an administrator to add someone who can approve to ${
            nobody
              .flatMap((n) => n.groups.filter((g) => g.name !== undefined).map((g) => g.name))
              .filter((name, i, all) => all.indexOf(name) === i)
              .join(' or ') || 'its groups'
          }, or to change the workflow.`,
          409,
        )
      const stored = (await readWorkflows(db)).find(
        (s) => (s.workflow.key ?? s.workflow.alias) === (workflow.key ?? workflow.alias),
      )
      const outcome = await db.transaction(async (tx) => {
        const repo = requests(tx)
        const open = await repo.openFor(key)
        if (open)
          throw new ApprovalRefused(
            open.state === 'scheduled'
              ? `This page is already approved and will be ${describeSchedule(open.action, open.schedule ?? [])}. Withdraw that request to send it with another time.`
              : 'This page is already waiting for approval.',
            409,
          )
        const head =
          (await new DocumentRepository(tx, { nodeState: options.nodeState }).eventMarkers(key))
            ?.head ?? null
        const request = await repo.create({
          nodeKey: key,
          cultures,
          action,
          eventId: head,
          workflow,
          workflowVersion: stored?.version ?? '',
          requestedBy: principal.id,
          schedule: timed.length > 0 ? timed : null,
        })
        const when = timed.length > 0 ? describeSchedule(action, timed) : ''
        await repo.record(request.id, {
          kind: 'sent',
          userKey: principal.id,
          comment: [comment?.trim(), when && `to be ${when}`].filter(Boolean).join('\n\n') || null,
        })
        const first = startStages(workflow)
        await reach(repo, request, first, principal)
        await notify(
          'approvers',
          request,
          first,
          `Waiting for your approval: ${facts.name}`,
          `${principal.name} sent "${facts.name}" for approval through "${workflow.name}".${when ? ` It is to be ${when}.` : ''}${comment ? `\n\n${comment}` : ''}`,
        )
        const complete = await settle(repo, request, principal)
        await auditStep(
          principal,
          facts,
          action === 'publish' ? 'Sent for approval' : 'Requested unpublish',
          `through "${workflow.name}"`,
        )
        return { request, complete }
      })
      return (await concluded(principal, outcome)).view
    },

    async approve(principal, requestKey, stage, comment, seen) {
      await refuseWorkspacePart(requestKey)
      return (await approveRequest(principal, requestKey, stage, comment, seen)).view
    },

    async sendBack(principal, requestKey, stage, comment) {
      await refuseWorkspacePart(requestKey)
      return (await sendBackRequest(principal, requestKey, stage, comment)).view
    },

    async withdraw(principal, requestKey) {
      await refuseWorkspacePart(requestKey)
      const request = await requests().byKey(requestKey)
      if (!request) throw new ApprovalRefused('There is no such request.', 404)
      if (request.state !== 'waiting' && request.state !== 'scheduled')
        throw new ApprovalRefused('This request has already been decided.', 409)
      // Story 240: a script may take back what it sent, never another's; CI sends nothing.
      if (principal.ci) throw new ApprovalRefused('CI cannot withdraw a request.', 403)
      const own = normaliseUuid(principal.id) === request.requestedBy
      if (!own && (principal.viaToken || principal.viaExchange))
        throw new ApprovalRefused(
          'A command-line token can withdraw only a request its person sent. Withdraw this one signed in as yourself.',
          403,
        )
      if (!own && !principal.isAdmin)
        throw new ApprovalRefused(
          'Only the person who sent it, or an administrator, can withdraw it.',
          403,
        )
      const was = await db.transaction(async (tx) => {
        const repo = requests(tx)
        const fresh = await lockOpen(tx, repo, request, ['waiting', 'scheduled'])
        await repo.setState(fresh.id, 'withdrawn')
        await repo.record(fresh.id, { kind: 'withdrawn', userKey: principal.id })
        return fresh.state
      })
      if (was === 'scheduled') await clearSchedule(request)
      await auditStep(
        principal,
        await factsOf(request),
        'Withdrew approval request',
        `under "${request.workflow.name}"`,
      )
      return view(principal, (await requests().byKey(request.key)) as ApprovalRequest)
    },

    async afterDirectPublish(principal, key, what) {
      const repo = requests()
      const request = await repo.openFor(key)
      if (request?.state !== 'scheduled') return
      await repo.setState(request.id, 'superseded')
      await repo.record(request.id, {
        kind: 'superseded',
        userKey: principal?.id ?? null,
        comment: `${principal?.name ?? 'Someone at the command line'} ${what} directly`,
      })
      await auditStep(
        principal,
        await page(key),
        'Superseded approval request',
        `scheduled under "${request.workflow.name}"`,
      )
    },

    async scheduleFired(key, culture, action, result) {
      const repo = requests()
      const request = await repo.openFor(key)
      if (request?.state !== 'scheduled' || !request.schedule) return
      // An expiry on a page a request published is an ordinary schedule by then.
      if (action !== (request.action === 'publish' ? 'Release' : 'Expire')) return
      const same = (a: string | null, b: string | null) =>
        (a?.toLowerCase() ?? null) === (b?.toLowerCase() ?? null)
      if (!request.schedule.some((e) => same(e.culture, culture))) return
      const facts = await page(key)
      if (!result.ok) {
        await clearSchedule(request)
        return unpublishable(request, facts, result.reason)
      }
      await repo.record(request.id, {
        kind: request.action === 'publish' ? 'published' : 'unpublished',
        comment: `as scheduled${culture ? ` (${culture})` : ''}`,
      })
      const left = (await documents().schedules(key)).some(
        (row) =>
          row.action === action && request.schedule?.some((e) => same(e.culture, row.culture)),
      )
      if (!left) await approved(request, undefined)
    },

    async sweepStalled() {
      if (!emailReady(options.email)) return
      for (const stored of await readWorkflows(db)) {
        const workflowKey = stored.workflow.key ?? stored.workflow.alias
        for (const request of await requests().waitingUnder(workflowKey)) {
          const history = await requests().history(request.id)
          for (const step of (await requests().steps(request.id)).filter(
            (s) => s.state === 'waiting',
          )) {
            if (history.some((h) => h.kind === 'stalled' && h.stepId === step.id)) continue
            const stage = stageOf(request.workflow, step.stage)
            if (!stage || (await membersOf(request, stage.approvers)) > 0) continue
            const [stuck] = await stagesNobodyCanApprove(
              db,
              [{ ...request.workflow, stages: [stage] }],
              request.workflow.selfApproval === 'refused' ? request.requestedBy : undefined,
            )
            if (!stuck) continue
            const facts = await page(request.nodeKey)
            const said = nobodyWords(stuck)
            await notify(
              'administrators',
              request,
              [],
              `Nobody can approve "${facts?.name ?? 'a page'}"`,
              `"${facts?.name ?? 'A page'}" is waiting for approval through "${request.workflow.name}". ${said} Add someone who can approve to the stage's groups, or withdraw the request.`,
            )
            await requests().record(request.id, {
              kind: 'stalled',
              stepId: step.id,
              comment: `${said} Administrators were told.`,
            })
          }
        }
      }
    },

    async sweepScheduled(now = Date.now()) {
      for (const request of await requests().scheduled()) {
        const node = await nodes.byKey(request.nodeKey)
        if (!node || node.trashed) {
          if (node) await clearSchedule(request)
          await requests().setState(request.id, 'withdrawn')
          await requests().record(request.id, {
            kind: 'withdrawn',
            comment: node ? 'the page was moved to the recycle bin' : 'the page was deleted',
          })
          continue
        }
        const action = request.action === 'publish' ? 'Release' : 'Expire'
        const rows = await documents().schedules(request.nodeKey)
        const left = rows.some(
          (row) =>
            row.action === action &&
            request.schedule?.some(
              (e) => (e.culture?.toLowerCase() ?? null) === (row.culture?.toLowerCase() ?? null),
            ),
        )
        if (left) continue
        // A row the job has claimed and is publishing is gone too: give it time to report.
        const due = (request.schedule ?? []).flatMap((e) => dueAt(request, e) ?? [])
        if (due.some((d) => d.getTime() <= now && d.getTime() > now - SWEEP_GRACE_MS)) continue
        await requests().setState(request.id, 'withdrawn')
        await requests().record(request.id, {
          kind: 'withdrawn',
          comment: 'the schedule was removed',
        })
      }
    },

    async forPage(principal, key) {
      const facts = await page(key)
      if (!facts) throw new ApprovalRefused('The page could not be found.', 404)
      assertMayReach(principal, facts, [DocumentPermissions.Read])
      const workflow = await covering(facts)
      const all = await requests().forNode(key)
      const waiting = all.find((r) => r.state === 'waiting' || r.state === 'scheduled')
      return {
        workflow,
        request: waiting ? await view(principal, waiting) : undefined,
        past: await Promise.all(
          all
            .filter((r) => r !== waiting)
            .slice(0, 10)
            .map((r) => view(principal, r)),
        ),
        // Story 669: a page is no longer sent on its own; nor is a covered one published in Main.
        can: {
          send: false,
          requestUnpublish: false,
          publishDirectly: workflow === undefined,
        },
      }
    },

    async startWorkspace(principal, input, tx) {
      knownWorkspaces.set(input.workspaceRequestId, input.workspace)
      const repo = requests(tx)
      let complete = true
      for (const { workflow, version, skipped, notApproved } of input.workflows) {
        const request = await repo.create({
          nodeKey: null,
          cultures: null,
          action: 'publish',
          eventId: null,
          workflow,
          workflowVersion: version,
          requestedBy: principal.id,
          workspaceRequestId: input.workspaceRequestId,
        })
        if (skipped) {
          await repo.setState(request.id, 'skipped')
          await repo.record(request.id, { kind: 'skipped', userKey: principal.id, comment: null })
          continue
        }
        if (notApproved) {
          await repo.setState(request.id, 'not-approved')
          await repo.record(request.id, {
            kind: 'not-approved',
            userKey: principal.id,
            comment: notApproved.reason,
          })
          continue
        }
        await repo.record(request.id, {
          kind: 'sent',
          userKey: principal.id,
          comment:
            [input.note?.trim(), input.when && `to be ${input.when}`]
              .filter(Boolean)
              .join('\n\n') || null,
        })
        const first = startStages(workflow)
        await reach(repo, request, first, principal)
        await notify(
          'approvers',
          request,
          first,
          `Waiting for your approval: ${input.workspace.name}`,
          `${principal.name} sent "${input.workspace.name}" for approval through "${workflow.name}".${input.when ? ` What it publishes is to be ${input.when}.` : ''}${input.note ? `\n\n${input.note}` : ''}`,
        )
        if (await settle(repo, request, principal)) await repo.setState(request.id, 'approved')
        else complete = false
      }
      return complete
    },

    async ofWorkspace(principal, workspaceRequestId) {
      const parts = await requests().ofWorkspaceRequest(workspaceRequestId)
      return Promise.all(parts.map((r) => view(principal, r)))
    },

    async decideWorkspacePart(principal, requestKey, verb, stage, comment) {
      const { view: part, merge } =
        verb === 'approve'
          ? await approveRequest(principal, requestKey, stage, comment)
          : await sendBackRequest(principal, requestKey, stage, comment)
      return { part, merge }
    },

    async endWorkspace(workspaceRequestId, how, tx) {
      const repo = requests(tx)
      for (const part of await repo.ofWorkspaceRequest(workspaceRequestId)) {
        if (part.state !== 'waiting') continue
        await repo.setState(part.id, how.state)
        await repo.record(part.id, {
          kind: how.state,
          userKey: how.userKey,
          comment: how.comment,
        })
      }
    },

    async waitingFor(principal) {
      const out: RequestView[] = []
      for (const request of await requests().open()) {
        const v = await view(principal, request)
        if (v.can.approve.length > 0 || v.can.sendBack.length > 0) out.push(v)
      }
      return out
    },

    async byKeys(principal, keys) {
      const out: RequestView[] = []
      for (const key of keys) {
        const request = await requests().byKey(key)
        if (request) out.push(await view(principal, request))
      }
      return out
    },

    async inFull(principal, requestKey) {
      const request = await requests().byKey(requestKey)
      if (!request) throw new ApprovalRefused('There is no such request.', 404)
      const shown = await view(principal, request)
      const facts = await page(request.nodeKey)
      const mayOpen =
        facts !== undefined &&
        hasSection(principal, 'site') &&
        hasPathAccess(principal.startNodes.document, facts.chain, facts.trashed) &&
        permissionsForPath(principal.groups, facts.chain).has(DocumentPermissions.Read)
      if (!mayOpen && shown.can.approve.length === 0 && shown.can.sendBack.length === 0)
        throw new ApprovalRefused('You do not have access to this page.', 403)
      const open = request.state === 'waiting' || request.state === 'scheduled'
      const compared =
        open && request.action === 'publish'
          ? await compareWithLive(db, request.nodeKey, request.cultures)
          : undefined
      const [sender] = await new UserRepository(db).byKeys([request.requestedBy])
      return {
        request: shown,
        sentBy: sender?.name ?? request.requestedBy,
        note: shown.history.find((h) => h.kind === 'sent')?.comment ?? null,
        seen: seenOf(request),
        mayOpen,
        fresh: compared?.fresh ?? false,
        comparison: compared ? { rows: compared.rows } : null,
        languages: compared?.languages ?? [],
      }
    },

    async inFlight(principal) {
      return Promise.all((await requests().open()).map((r) => view(principal, r)))
    },

    async finished(principal, skip, take) {
      const page = await requests().finished(skip, take)
      return {
        total: page.total,
        items: await Promise.all(page.items.map((r) => view(principal, r))),
      }
    },

    async requests(principal, include, skip, take) {
      const pending = include.pending ? await requests().open() : []
      const shown = pending.slice(skip, skip + take)
      const decidedSkip = Math.max(0, skip - pending.length)
      const decidedTake = take - shown.length
      // Asked even for none, since its total counts toward the pages.
      const decided = include.decided
        ? await requests().finished(decidedSkip, Math.max(1, decidedTake))
        : { total: 0, items: [] }
      const page = [...shown, ...(decidedTake > 0 ? decided.items : [])]
      return {
        total: pending.length + decided.total,
        items: await Promise.all(page.map((r) => view(principal, r))),
      }
    },
  }
}

/**
 * The approval workflows as the document operations meet them. A user's principal
 * is the backoffice's own, passed straight through; a local operator has none.
 */
export function approvalsGate(approvals: Approvals): ApprovalsGate {
  const as = (who: ContentPrincipal | undefined) => who as Principal | undefined
  return {
    publishRefusal: (who, key, action) => approvals.publishRefusal(as(who), key, action),
    publishRefusals: (who, keys, action) => approvals.publishRefusals(as(who), keys, action),
    branchRefusal: (who, key) => approvals.branchRefusal(as(who), key),
    newPageRefusal: (who, parentKey, typeKey) =>
      approvals.newPageRefusal(as(who), parentKey, typeKey),
    beforeSave: (who, key) => approvals.beforeSave(as(who), key),
    afterSave: (who, key) => approvals.afterSave(as(who), key),
    afterDirectPublish: (who, key, what) => approvals.afterDirectPublish(as(who), key, what),
  }
}
