/**
 * Approval through a workflow's stages (story 028), for a workspace sent for approval (story
 * 664): which workflow covers a page, the gate a merge asks before it publishes a covered page,
 * and each covering workflow's part of a workspace's request, stage by stage. Since story 692 no
 * page is sent on its own. docs/workflows.md.
 *
 * The graph rules are `@crombolo/core`'s; the record is `ApprovalRepository`'s.
 */

import { mayChangeAt, type Principal } from '@crombolo/api-management/domain'
import type { ApprovalsGate, ContentPrincipal } from '@crombolo/content'
import {
  approvalsNeeded,
  DocumentPermissions,
  descendantStages,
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
  type Db,
  inChunks,
  NodeRepository,
  readWorkflows,
  type StoredWorkflow,
  UserGroupRepository,
  WorkspaceRequestRepository,
  workBegins,
  workHappened,
} from '@crombolo/data'
import { type EmailPort, emailReady } from './email.ts'

export interface ApprovalsOptions {
  db: Db
  email?: EmailPort
  /** Where a link in an e-mail points, e.g. `https://site.example/crombolo`. */
  backOfficeUrl?: string
}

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
  /** Story 692: the workflows covering a page, for its Info tab; none where it is not covered. */
  coveringPage(principal: Principal, key: string): Promise<SchemaWorkflow[]>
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
  /**
   * Story 971: a waiting workspace changed under its approvers starts again at the first stage of
   * each workflow it still asks, on `tx`; `tell` tells its sender and those approvers, once kept.
   */
  restartWorkspace(
    principal: Principal,
    workspaceRequestId: number,
    tx: Db,
  ): Promise<{
    reached: Array<{ workflow: SchemaWorkflow; stage: string }>
    tell: () => Promise<void>
  }>
  /** Story 842: whether sending through these asks nobody else: the sender's own approval is enough in each. */
  approvedAsSent(principal: Principal, workflows: readonly SchemaWorkflow[]): Promise<boolean>
  /** Story 664: each covering workflow's part of a workspace's request, as this person sees it. */
  ofWorkspace(principal: Principal, workspaceRequestId: number): Promise<RequestView[]>
  /**
   * Story 664: one workflow's part approved or sent back, by its workflow's rules.
   * Story 705: `merge` when this decision approved the last part, so the merge is the caller's.
   * Story 787: `hold` holds the workspace's request once approved, with the approval.
   */
  decideWorkspacePart(
    principal: Principal,
    requestKey: string,
    verb: 'approve' | 'send-back',
    stage: string | undefined,
    comment: string | undefined,
    hold?: boolean,
    /** Approving it publishes the workspace, which may take long. */
    publishes?: boolean,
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
}

/** A time as a person reads it in a history or an e-mail, in UTC. Pure. */
export const describeTime = (time: Date): string =>
  `${time.toISOString().slice(0, 16).replace('T', ' ')} UTC`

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
  const requests = (tx: Db = db): ApprovalRepositoryType => new ApprovalRepository(tx)
  const nodes = new NodeRepository(db)
  const groups = new UserGroupRepository(db)
  const audit = new AuditLog(db)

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

  /** What a part is about: its workspace. */
  const factsOf = async (request: ApprovalRequest): Promise<PageFacts | undefined> => {
    if (request.workspaceRequestId === null) return undefined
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
      ? `"${facts.name}" needs approval through "${workflow.name}" before it is published. Make the change in a workspace and send it for approval.`
      : `Taking "${facts.name}" down needs approval through "${workflow.name}". Make the change in a workspace and send it for approval.`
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
    to: 'approvers' | 'editor',
    request: ApprovalRequest,
    stages: readonly string[],
    subject: string,
    body: string,
  ) => {
    if (!emailReady(options.email)) return
    let emails: string[] = []
    if (to === 'editor') {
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
    const workspace = await factsOf(request)
    const link =
      options.backOfficeUrl && workspace
        ? `\n\n${options.backOfficeUrl}/section/content/workspaces?workspace=${workspace.key}`
        : ''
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
    request: Pick<ApprovalRequest, 'requestedBy'>,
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

  /** Marks done whatever stages have their approvals and reaches what follows; true when every last stage has approved. */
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

  /** After a decision's transaction: the request as it stands, and whether to merge. */
  const concluded = async (
    principal: Principal,
    outcome: { request: ApprovalRequest; merge?: boolean },
  ): Promise<{ view: RequestView; merge: boolean }> => {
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
    hold = false,
    publishes = false,
  ): Promise<{ view: RequestView; merge: boolean }> => {
    refuseUnattended(principal)
    const request = await waitingRequest(requestKey)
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
    await workBegins(!publishes)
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
      if (hold && fresh.workspaceRequestId !== null)
        await new WorkspaceRequestRepository(tx).hold(fresh.workspaceRequestId, principal.id)
      const complete = await settle(repo, fresh, principal)
      const merge = complete && (await lastPart(repo, fresh))
      await auditStep(
        principal,
        await factsOf(fresh),
        'Approved',
        `stage "${target}" of "${fresh.workflow.name}"`,
      )
      if (fresh.workspaceRequestId !== null)
        await workHappened(tx, { request: fresh.workspaceRequestId })
      return { request: fresh, merge }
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
      return { request: fresh, merge }
    })
    return concluded(principal, outcome)
  }

  return {
    workflows: () => readWorkflows(db),

    async coveringPage(principal, key) {
      const facts = await page(key)
      if (!facts || !mayChangeAt(principal, 'document', facts.chain, ['read'], facts.trashed))
        throw new ApprovalRefused('The page could not be found.', 404)
      const workflow = await covering(facts)
      return workflow ? [workflow] : []
    },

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

    async restartWorkspace(principal, workspaceRequestId, tx) {
      const repo = requests(tx)
      const reached: Array<{ workflow: SchemaWorkflow; stage: string }> = []
      const asked: ApprovalRequest[] = []
      for (const part of await repo.ofWorkspaceRequest(workspaceRequestId)) {
        // One its sender skipped asks nobody, as before.
        if (part.state !== 'waiting' && part.state !== 'approved') continue
        await repo.setState(part.id, 'waiting')
        await repo.rebase(part.id, part.workflow, part.workflowVersion)
        await repo.record(part.id, {
          kind: 'restarted',
          userKey: principal.id,
          comment: 'a conflict in its release was settled',
        })
        const first = startStages(part.workflow)
        await reach(repo, part, first, undefined)
        if (await settle(repo, part, undefined)) await repo.setState(part.id, 'approved')
        else asked.push(part)
        reached.push(...first.map((stage) => ({ workflow: part.workflow, stage })))
      }
      return {
        reached,
        tell: async () => {
          const name = asked[0] ? ((await factsOf(asked[0]))?.name ?? '') : ''
          const why = `${principal.name} settled a conflict in its release, which changed "${name}". Its approval starts again.`
          for (const part of asked)
            await notify(
              'approvers',
              part,
              startStages(part.workflow),
              `Waiting for your approval again: ${name}`,
              why,
            )
          if (asked[0]) await notify('editor', asked[0], [], `Needs approval again: ${name}`, why)
        },
      }
    },

    async approvedAsSent(principal, workflows) {
      const requestedBy = normaliseUuid(principal.id)
      for (const workflow of workflows) {
        if (workflow.selfApproval !== 'automatic') return false
        const approved = new Set<string>()
        const reached = new Set<string>()
        for (let next = startStages(workflow); next.length > 0; ) {
          for (const alias of next) {
            reached.add(alias)
            const stage = stageOf(workflow, alias)
            const approvers = stage?.approvers ?? []
            if (
              stage &&
              approvalsNeeded(stage.required, await approversIn(db, approvers, undefined)) <= 1 &&
              (await requesterIn({ requestedBy }, approvers, principal))
            )
              approved.add(alias)
          }
          next = stagesNowWaiting(workflow, approved, reached)
        }
        if (!workflowComplete(workflow, approved)) return false
      }
      return true
    },

    async ofWorkspace(principal, workspaceRequestId) {
      const parts = await requests().ofWorkspaceRequest(workspaceRequestId)
      return Promise.all(parts.map((r) => view(principal, r)))
    },

    async decideWorkspacePart(principal, requestKey, verb, stage, comment, hold, publishes) {
      const { view: part, merge } =
        verb === 'approve'
          ? await approveRequest(principal, requestKey, stage, comment, hold, publishes)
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
  }
}
