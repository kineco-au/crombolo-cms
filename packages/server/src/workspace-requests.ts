/**
 * A workspace sent for approval as one request (story 664). Every workflow covering
 * anything in it runs side by side, each with its own stages, through the approval
 * engine's rules for a stage (`approvals.ts`); the last approval merges it, as its
 * sender, and any workflow sending it back sends all of it back. While it waits the
 * workspace is read only (`Workspace.sent`). docs/workflows.md, "A workspace sent for
 * approval".
 */

import type { Principal } from '@crombolo/api-management/domain'
import { AuthService, AuthStore } from '@crombolo/auth'
import type { CoveredBy, CoveredWrite, MergePlan } from '@crombolo/content'
import { normaliseUuid, ObjectTypes, type SchemaWorkflow, workflowFor } from '@crombolo/core'
import {
  ChangeRepository,
  type Db,
  isWorkspaceMember,
  NodeRepository,
  readWorkflows,
  type StoredWorkflow,
  UserRepository,
  type Workspace,
  WorkspaceRepository,
  type WorkspaceRequest,
  WorkspaceRequestRepository,
  type WorkspaceRequestState,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import {
  ApprovalRefused,
  type Approvals,
  describeTime,
  nobodyWords,
  type RequestView,
  scheduleRefusal,
  stagesNobodyCanApprove,
} from './approvals.ts'
import { principalOf } from './principal.ts'

/** What a workspace does to an item, as coverage reads it. */
export type CoveredDoing = 'make' | 'change' | 'publish' | 'unpublish' | 'move' | 'delete'

/** One item a workspace changes, and what it does to it. */
export interface CoveredItem {
  kind: 'page' | 'media' | 'library'
  key: string
  name: string
  does: CoveredDoing[]
}

/** Which workflows a workspace's change asks, and what each covers. */
export interface WorkspaceCoverage {
  /** Each covering workflow, as it stands now, with what of the workspace it covers. */
  workflows: Array<{ workflow: SchemaWorkflow; version: string; items: CoveredItem[] }>
  /** What no workflow covers: it rides along with what is covered. */
  uncovered: CoveredItem[]
}

const KIND_OF = { document: 'page', media: 'media', element: 'library' } as const

/** Where a workspace's pages stand, as coverage reads them: each one's chain, and its type. */
function placesIn(db: Db, nodes: NodeRepository) {
  const chainCache = new Map<number, string[]>()

  const chainOfNode = async (id: number): Promise<string[]> => {
    const known = chainCache.get(id)
    if (known) return known
    const node = (await nodes.byIds([id]))[0]
    if (!node) return []
    const ids = node.path
      .split(',')
      .map(Number)
      .filter((n) => n > 0)
    const byId = new Map((await nodes.byIds(ids)).map((n) => [n.id, n.key]))
    const chain = ids.flatMap((n) => byId.get(n) ?? [])
    chainCache.set(id, chain)
    return chain
  }
  const aliasOfType = async (typeKey: string): Promise<string | undefined> => {
    const row = await db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select('ct.alias')
      .where('n.unique_id', '=', normaliseUuid(typeKey))
      .executeTakeFirst()
    return row?.alias ?? undefined
  }
  const aliasOfNode = async (nodeId: number): Promise<string | undefined> => {
    const row = await db.q
      .selectFrom('content as c')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .select('ct.alias')
      .where('c.node_id', '=', nodeId)
      .executeTakeFirst()
    return row?.alias ?? undefined
  }
  return { chainOfNode, aliasOfType, aliasOfNode }
}

/**
 * The workflows covering one page, by the rule a page uses: the nearest branch root above it
 * on any of its chains, else its type. Taking it down, and nothing else, asks only a workflow
 * that covers unpublishing. Pure.
 */
function coveringPage(
  all: readonly SchemaWorkflow[],
  chains: readonly string[][],
  typeAlias: string | undefined,
  does: readonly CoveredDoing[],
): Map<string, SchemaWorkflow> {
  const found = new Map<string, SchemaWorkflow>()
  for (const chain of chains) {
    const workflow = workflowFor([...all], [...chain], typeAlias)
    if (!workflow) continue
    if (!workflow.unpublish && does.every((d) => d === 'unpublish')) continue
    found.set(workflow.key ?? workflow.alias, workflow)
  }
  return found
}

/**
 * Story 664: every workflow covering anything a workspace makes, changes, publishes, takes
 * down, moves or deletes, by the rules a page uses: the nearest branch root above the page
 * (where it stands and, moved, where it goes), else its content type. Taking a page down
 * asks a workflow only where it covers unpublishing. Media and the Library are covered by
 * none yet (story 673).
 */
export async function workspaceCoverage(
  db: Db,
  workspace: Pick<Workspace, 'id'>,
  plan: MergePlan,
  workflows?: readonly StoredWorkflow[],
): Promise<WorkspaceCoverage> {
  const stored = workflows ?? (await readWorkflows(db))
  const nodes = new NodeRepository(db, { workspace: workspace.id })
  const items = new Map<string, CoveredItem>()
  /** Each page's chains (where it stands, and where a move takes it) and its type. */
  const where = new Map<string, { chains: string[][]; typeAlias: string | undefined }>()
  const { chainOfNode, aliasOfType, aliasOfNode } = placesIn(db, nodes)
  const note = (item: Omit<CoveredItem, 'does'>, doing: CoveredDoing) => {
    const held = items.get(item.key) ?? { ...item, does: [] }
    if (!held.does.includes(doing)) held.does.push(doing)
    items.set(item.key, held)
  }

  for (const { page, name, take, publish, unpublish } of plan.pages) {
    const kind = KIND_OF[page.kind as keyof typeof KIND_OF]
    if (!kind) continue
    const key = normaliseUuid(page.key)
    if (page.made) note({ kind, key, name }, 'make')
    else if (take.length > 0) note({ kind, key, name }, 'change')
    if (publish) note({ kind, key, name }, 'publish')
    if (unpublish) note({ kind, key, name }, 'unpublish')
    if (kind !== 'page') continue
    const parent = page.parentKey ? (await nodes.byKey(page.parentKey))?.id : undefined
    where.set(key, {
      chains: [[...(parent ? await chainOfNode(parent) : []), key]],
      typeAlias: await aliasOfType(page.contentTypeKey),
    })
  }
  for (const { pending } of plan.pending) {
    if (pending.key === null) continue
    const doing: CoveredDoing | undefined =
      pending.kind === 'move' || pending.kind === 'sort'
        ? 'move'
        : pending.kind === 'trash' || pending.kind === 'delete'
          ? 'delete'
          : undefined
    if (!doing) continue
    const kind = KIND_OF[(pending.objectKind ?? 'document') as keyof typeof KIND_OF]
    if (!kind) continue
    const key = normaliseUuid(pending.key)
    note({ kind, key, name: pending.name }, doing)
    if (kind !== 'page') continue
    const held = where.get(key) ?? {
      chains: [] as string[][],
      typeAlias: await aliasOfNode(pending.nodeId),
    }
    held.chains.push(await chainOfNode(pending.nodeId))
    if (pending.kind === 'move' && pending.targetParentId !== null)
      held.chains.push([
        ...(pending.targetParentId > 0 ? await chainOfNode(pending.targetParentId) : []),
        key,
      ])
    where.set(key, held)
  }

  // Story 665: a schedule set in it publishes or takes down later, so it counts as publishing.
  for (const row of await new WorkspaceRepository(db).scheduled(workspace.id)) {
    note({ kind: 'page', key: row.key, name: row.name }, 'publish')
    if (!where.has(row.key))
      where.set(row.key, {
        chains: [await chainOfNode(row.nodeId)],
        typeAlias: await aliasOfNode(row.nodeId),
      })
  }

  const all = stored.map((s) => s.workflow)
  const covering = new Map<string, WorkspaceCoverage['workflows'][number]>()
  const uncovered: CoveredItem[] = []
  for (const item of items.values()) {
    const at = item.kind === 'page' ? where.get(item.key) : undefined
    const found = coveringPage(all, at?.chains ?? [], at?.typeAlias, item.does)
    if (found.size === 0) uncovered.push(item)
    for (const [id, workflow] of found) {
      const entry = covering.get(id) ?? {
        workflow,
        version: stored.find((s) => (s.workflow.key ?? s.workflow.alias) === id)?.version ?? '',
        items: [],
      }
      entry.items.push(item)
      covering.set(id, entry)
    }
  }
  return { workflows: [...covering.values()], uncovered }
}

/**
 * Story 665: whether, in this workspace, a covering workflow approves this person publishing
 * (or scheduling) or taking down this page, so that it needs no Publish or Unpublish of them.
 * Only someone working in a named workspace, never Main nor their own unnamed one, whose
 * publish goes to Main at once. Coverage is the page's own, by `workspaceCoverage`'s rule.
 */
export async function workflowApproves(
  db: Db,
  workspace: Pick<Workspace, 'id' | 'personal' | 'state' | 'ownerKey' | 'memberKeys' | 'groupKeys'>,
  principal: { id: string; groupKeys?: readonly string[] },
  key: string,
  act: 'publish' | 'unpublish',
): Promise<boolean> {
  if (workspace.personal || workspace.state !== 'open') return false
  if (!isWorkspaceMember(workspace, principal.id, principal.groupKeys ?? [])) return false
  const stored = await readWorkflows(db)
  if (stored.length === 0) return false
  const nodes = new NodeRepository(db, { workspace: workspace.id })
  const node = await nodes.byKey(normaliseUuid(key))
  if (!node) return false
  const { chainOfNode, aliasOfNode } = placesIn(db, nodes)
  const covering = coveringPage(
    stored.map((s) => s.workflow),
    [await chainOfNode(node.id)],
    await aliasOfNode(node.id),
    [act],
  )
  return covering.size > 0
}

/**
 * Story 669: the workflow covering a write to Main, by `workspaceCoverage`'s rule for a page:
 * the nearest branch root above it (where it stands and, moved, where it goes), else its type;
 * a take-down only by a workflow covering unpublishing. Undefined where none does.
 */
export async function coveredInMain(
  db: Db,
  writes: readonly CoveredWrite[],
  workflows?: readonly StoredWorkflow[],
): Promise<CoveredBy | undefined> {
  const stored = workflows ?? (await readWorkflows(db))
  if (stored.length === 0) return undefined
  const all = stored.map((s) => s.workflow)
  const nodes = new NodeRepository(db)
  const { chainOfNode, aliasOfType, aliasOfNode } = placesIn(db, nodes)
  const parentChain = async (parentKey: string | null): Promise<string[]> => {
    if (!parentKey) return []
    const parent = await nodes.byKey(normaliseUuid(parentKey))
    return parent ? chainOfNode(parent.id) : []
  }
  for (const write of writes) {
    let chains: string[][]
    let typeAlias: string | undefined
    let page: string
    let key: string | null = null
    if (write.does === 'make') {
      chains = [[...(await parentChain(write.parentKey)), '']]
      typeAlias = await aliasOfType(write.contentTypeKey)
      page = write.name
    } else {
      const node = await nodes.byKey(normaliseUuid(write.key))
      if (!node) continue
      chains = [await chainOfNode(node.id)]
      if (write.to !== undefined) chains.push([...(await parentChain(write.to)), node.key])
      typeAlias = await aliasOfNode(node.id)
      page = node.text ?? node.key
      key = node.key
    }
    const workflow = coveringPage(all, chains, typeAlias, [write.does]).values().next().value
    if (workflow) return { workflow: workflow.name, page, key }
  }
  return undefined
}

/** Story 669: a page a bundle or an import carries that a workflow covers here. */
export interface CoveredPage {
  key: string
  name: string
  workflow: string
}

/**
 * Story 669: the pages of a bundle or import a workflow covers here, by the rule a page uses,
 * where each stands in Main and where the bundle puts it; with each new page below one of
 * them, which cannot stand without it. With `pruned`, a whole site's replace, also each page
 * here the file leaves out that a workflow covers taking away.
 */
export async function coveredInSet(
  db: Db,
  set: ReadonlyArray<{ key: string; name: string; parent: string | null; typeAlias: string }>,
  options: { under?: string | null; pruned?: boolean } = {},
): Promise<{ carried: CoveredPage[]; kept: CoveredPage[] }> {
  const stored = await readWorkflows(db)
  if (stored.length === 0) return { carried: [], kept: [] }
  const all = stored.map((w) => w.workflow)
  const nodes = new NodeRepository(db)
  const { chainOfNode } = placesIn(db, nodes)
  const byKey = new Map(set.map((n) => [normaliseUuid(n.key), n]))
  const here = new Map<string, number>()
  for (const n of set) {
    const found = await nodes.byKey(normaliseUuid(n.key))
    if (found) here.set(normaliseUuid(n.key), found.id)
  }
  const under = options.under ? await nodes.byKey(normaliseUuid(options.under)) : undefined
  const placed = new Map<string, string[]>()
  const placeOf = async (key: string): Promise<string[]> => {
    const known = placed.get(key)
    if (known) return known
    const node = byKey.get(key)
    const parent = node?.parent ? normaliseUuid(node.parent) : null
    let above: string[]
    if (parent && byKey.has(parent)) above = await placeOf(parent)
    else if (parent) {
      const there = await nodes.byKey(parent)
      above = there ? await chainOfNode(there.id) : under ? await chainOfNode(under.id) : []
    } else above = under ? await chainOfNode(under.id) : []
    const chain = [...above, key]
    placed.set(key, chain)
    return chain
  }
  const carried: CoveredPage[] = []
  const left = new Map<string, string>()
  // Parents before children, so a new page below one left out goes with it.
  const depths = new Map<string, number>()
  for (const n of set)
    depths.set(normaliseUuid(n.key), (await placeOf(normaliseUuid(n.key))).length)
  const ordered = [...set].sort(
    (a, b) => (depths.get(normaliseUuid(a.key)) ?? 0) - (depths.get(normaliseUuid(b.key)) ?? 0),
  )
  for (const n of ordered) {
    const key = normaliseUuid(n.key)
    const parent = n.parent ? normaliseUuid(n.parent) : null
    const id = here.get(key)
    const leftAbove = parent ? left.get(parent) : undefined
    if (leftAbove && id === undefined) {
      left.set(key, leftAbove)
      carried.push({ key, name: n.name, workflow: leftAbove })
      continue
    }
    const chains = [await placeOf(key), ...(id !== undefined ? [await chainOfNode(id)] : [])]
    const workflow = coveringPage(all, chains, n.typeAlias, ['change']).values().next().value
    if (!workflow) continue
    left.set(key, workflow.name)
    carried.push({ key, name: n.name, workflow: workflow.name })
  }
  const kept: CoveredPage[] = []
  if (options.pruned) {
    const rows = await db.q
      .selectFrom('node')
      .select(['unique_id', 'text'])
      .where('node_object_type', '=', ObjectTypes.Document)
      .where('trashed', '=', db.dialect.boolValue(false) as boolean)
      .execute()
    for (const row of rows) {
      const key = normaliseUuid(String(row.unique_id))
      if (byKey.has(key)) continue
      const by = await coveredInMain(db, [{ key, does: 'delete' }], stored)
      if (by) kept.push({ key, name: row.text ? String(row.text) : key, workflow: by.workflow })
    }
  }
  return { carried, kept }
}

/** What a covering workflow approves of a page: its publish always, its take-down where it covers that. */
export type ApprovedActs = ReadonlyMap<string, ReadonlySet<'publish' | 'unpublish'>>

/**
 * Story 665: what a workspace's covering workflows approve, by page key, so that its sender
 * needs no Publish or Unpublish for it. Pure.
 */
export function approvedActs(coverage: WorkspaceCoverage): ApprovedActs {
  const out = new Map<string, Set<'publish' | 'unpublish'>>()
  for (const { workflow, items } of coverage.workflows)
    for (const item of items) {
      if (item.kind !== 'page') continue
      const acts = out.get(item.key) ?? new Set()
      acts.add('publish')
      if (workflow.unpublish) acts.add('unpublish')
      out.set(item.key, acts)
    }
  return out
}

/** A workspace's request as the routes and the command line show it. */
export interface WorkspaceRequestView {
  key: string
  workspace: { key: string; name: string }
  state: WorkspaceRequestState
  sentBy: { key: string; name: string }
  sentAt: string
  note: string | null
  /** When what it publishes and takes down goes live; null for at the merge. */
  publishAt: string | null
  /** How it ended, in words. */
  outcome: string | null
  /** The change its merge made. */
  changeKey: string | null
  finishedAt: string | null
  /** Each covering workflow's part, with its stages. */
  workflows: Array<{
    key: string
    workflow: { alias: string; name: string }
    state: RequestView['state']
    stages: Array<RequestView['stages'][number] & { name: string; groups: string[] }>
    waitingOn: string[]
    history: Array<{
      kind: string
      stage: string | null
      by: { key: string; name: string } | null
      comment: string | null
      at: string
    }>
    can: { approve: string[]; sendBack: string[] }
  }>
  /** What the person asking may do with it now. */
  can: { withdraw: boolean; decide: boolean }
}

/** What sending, deciding and merging need of the workspaces' own routes. */
export interface WorkspaceRequestsOptions {
  db: Db
  approvals: () => Approvals | undefined
  /** The merge's plan as it stands. */
  preview(workspace: Workspace): Promise<MergePlan>
  /**
   * What stands in the way of this person merging it now, in a merge's words: what they may
   * not change, then what a rehearsal of the merge meets.
   */
  rehearse(
    workspace: Workspace,
    principal: Principal,
    accepted: readonly string[],
  ): Promise<{ refusals: string[]; blockers: string[] }>
  /** Merges it as its sender, approved: published at the merge, or scheduled for `publishAt`. */
  merge(
    workspace: Workspace,
    sender: Principal,
    run: { accepted: readonly string[]; publishAt: Date | null; approvals: string },
  ): Promise<{ ok: true; changeId: string } | { ok: false; refusals: string[]; blockers: string[] }>
}

/** A refusal with what stands in the way, as a merge lists it. */
export class RequestRefused extends ApprovalRefused {
  constructor(
    message: string,
    status: number,
    readonly items: string[] = [],
  ) {
    super(message, status)
  }
}

const SAID = {
  notCovered: 'No workflow covers this workspace: merge it instead.',
  waiting: 'This workspace is already waiting for approval.',
  notWaiting: 'This workspace is not waiting for approval.',
  notTheirs: 'Only the person who sent it can withdraw it.',
  noStage: 'There is no stage waiting for your decision on this workspace.',
  past: 'Pick a time in the future.',
  sendRefused: 'You may not make every change it holds.',
  sendBlocked: 'It cannot be sent as it is.',
  staged: 'A staged change is not sent for approval: apply it, or open it to work in.',
} as const

/** A workflow a workspace would be sent to, and what of it that workflow covers. */
export interface AskedWorkflow {
  alias: string
  name: string
  items: CoveredItem[]
}

/** Story 668: each covering workflow with what it covers, as checking and the send view list it. Pure. */
export const whoIsAsked = (coverage: WorkspaceCoverage): AskedWorkflow[] =>
  coverage.workflows.map(({ workflow, items }) => ({
    alias: workflow.alias,
    name: workflow.name,
    items,
  }))

/** "Legal" and "Brand", for a list of names. Pure. */
const listed = (names: readonly string[]) =>
  names.length <= 1
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`

export function createWorkspaceRequests(options: WorkspaceRequestsOptions) {
  const { db } = options
  const records = (tx: Db = db) => new WorkspaceRequestRepository(tx)
  const workspaces = new WorkspaceRepository(db)
  const auth = new AuthService(new AuthStore(db))

  const engine = (): Approvals => {
    const found = options.approvals()
    if (!found) throw new ApprovalRefused('Approvals are not available here.', 404)
    return found
  }

  const audit = (
    by: { id: string; name: string } | undefined,
    action: string,
    workspace: { key: string; name: string },
    detail: string,
  ) =>
    recordAudit(db, {
      category: 'content',
      action,
      source: 'request',
      userKey: by?.id ?? null,
      userName: by?.name ?? null,
      entityType: 'Workspace',
      entityKey: workspace.key,
      entityName: workspace.name,
      detail,
    })

  const names = async (keys: Iterable<string>) =>
    new Map(
      (await new UserRepository(db).byKeys([...new Set(keys)])).map((u) => [
        normaliseUuid(u.key),
        u.name,
      ]),
    )

  /** The sender as a principal, to merge as: undefined when they can no longer sign in. */
  const senderOf = async (key: string): Promise<Principal | undefined> => {
    const row = await db.q
      .selectFrom('user_account')
      .select('id')
      .where('key', '=', normaliseUuid(key))
      .executeTakeFirst()
    const identity = row ? await auth.identityOf(Number(row.id)) : undefined
    return identity ? principalOf(db, identity) : undefined
  }

  async function view(
    principal: Principal,
    request: WorkspaceRequest,
    workspace?: Workspace,
  ): Promise<WorkspaceRequestView> {
    const found = workspace ?? (await workspaces.byId(request.workspaceId))
    const parts = await engine().ofWorkspace(principal, request.id)
    const people = await names([
      request.sentBy,
      ...parts.flatMap((p) => p.history.flatMap((h) => (h.userKey ? [h.userKey] : []))),
    ])
    const person = (key: string) => ({ key, name: people.get(normaliseUuid(key)) ?? key })
    const waiting = request.state === 'waiting'
    return {
      key: request.key,
      workspace: { key: found?.key ?? '', name: found?.name ?? '' },
      state: request.state,
      sentBy: person(request.sentBy),
      sentAt: request.sentAt.toISOString(),
      note: request.note,
      publishAt: request.publishAt?.toISOString() ?? null,
      outcome: request.outcome,
      changeKey: request.changeKey,
      finishedAt: request.finishedAt?.toISOString() ?? null,
      workflows: parts.map((part) => ({
        key: part.key,
        workflow: { alias: part.workflow.alias, name: part.workflow.name },
        state: part.state,
        stages: part.stages.map((stage) => {
          const declared = part.workflow.stages.find((s) => s.alias === stage.alias)
          return {
            ...stage,
            name: declared?.name ?? stage.alias,
            groups: declared?.approvers ?? [],
          }
        }),
        waitingOn:
          part.state === 'waiting'
            ? part.stages.filter((s) => s.state === 'waiting').map((s) => s.alias)
            : [],
        history: part.history.map((h) => ({
          kind: h.kind,
          stage: h.stage,
          by: h.userKey ? person(h.userKey) : null,
          comment: h.comment,
          at: h.at,
        })),
        can: waiting
          ? { approve: part.can.approve, sendBack: part.can.sendBack }
          : { approve: [], sendBack: [] },
      })),
      can: {
        withdraw: waiting && normaliseUuid(principal.id) === request.sentBy,
        decide: waiting && parts.some((p) => p.can.approve.length + p.can.sendBack.length > 0),
      },
    }
  }

  const waitingOf = async (workspace: Workspace): Promise<WorkspaceRequest> => {
    const request = await records().waitingFor(workspace.id)
    if (!request) throw new ApprovalRefused(SAID.notWaiting, 409)
    return request
  }

  /** Who approved each workflow, from its history: for the change the merge makes. */
  const approvalsOf = async (request: WorkspaceRequest, principal: Principal) => {
    const parts = await engine().ofWorkspace(principal, request.id)
    const people = await names(parts.flatMap((p) => p.history.flatMap((h) => h.userKey ?? [])))
    return parts.map((part) => ({
      workflow: part.workflow.name,
      approvedBy: [
        ...new Set(
          part.history.flatMap((h) => (h.kind === 'approved' && h.userKey ? [h.userKey] : [])),
        ),
      ].map((key) => ({ key, name: people.get(normaliseUuid(key)) ?? key })),
    }))
  }

  /** Sent back whole to whoever works in it, saying why. */
  const sendBackWhole = async (
    request: WorkspaceRequest,
    workspace: Workspace,
    by: Principal | undefined,
    outcome: string,
    partsComment: string,
  ) => {
    await records().finish(request.id, 'sent-back', outcome)
    await engine().endWorkspace(request.id, {
      state: 'withdrawn',
      userKey: by?.id ?? null,
      comment: partsComment,
    })
    await audit(by, 'Sent back', workspace, outcome)
  }

  /**
   * The last approval: the merge rehearsed again against Main as it is now, then made as
   * its sender. A new conflict or finding sends it back, naming it.
   */
  async function mergeApproved(
    principal: Principal,
    request: WorkspaceRequest,
    workspace: Workspace,
  ): Promise<void> {
    const sender = await senderOf(request.sentBy)
    if (!sender) {
      await sendBackWhole(
        request,
        workspace,
        principal,
        'Approved, but whoever sent it can no longer merge it.',
        'approved, but whoever sent it can no longer merge it',
      )
      return
    }
    const approvals = await approvalsOf(request, principal)
    const through = approvals
      .map((a) => `"${a.workflow}" (${a.approvedBy.map((b) => b.name).join(', ')})`)
      .join(', ')
    const merged = await options.merge(workspace, sender, {
      accepted: request.accepted,
      publishAt: request.publishAt,
      approvals: through,
    })
    if (!merged.ok && merged.refusals.length > 0) {
      await sendBackWhole(
        request,
        workspace,
        principal,
        `Approved, but ${sender.name} can no longer make all of its changes: ${merged.refusals.join(' ')}`,
        `approved, but ${sender.name} can no longer make all of its changes`,
      )
      return
    }
    if (!merged.ok) {
      await sendBackWhole(
        request,
        workspace,
        principal,
        `Approved, but Main changed while it waited: ${merged.blockers.join(' ')}`,
        'approved, but Main changed while it waited',
      )
      return
    }
    const changes = new ChangeRepository(db)
    await changes.setApprovals(merged.changeId, approvals)
    const change = await changes.byId(merged.changeId)
    await records().finish(request.id, 'merged', null, change?.key ?? merged.changeId)
    await audit(
      principal,
      'Merged on approval',
      workspace,
      `Merged "${workspace.name}", sent by ${sender.name}, approved through ${through}${request.publishAt && request.publishAt.getTime() > Date.now() ? `; what it publishes goes live at ${describeTime(request.publishAt)}` : ''}`,
    )
  }

  /** What sending a workspace meets before anything is written, refused as sending is. */
  async function sendable(
    principal: Principal,
    workspace: Workspace,
    asked: { at?: Date | null; accept?: readonly string[] },
  ): Promise<{ coverage: WorkspaceCoverage; at: Date | null; accepted: string[] }> {
    if (workspace.state !== 'open')
      throw new ApprovalRefused('This workspace was merged already.', 409)
    if (workspace.sent || (await records().waitingFor(workspace.id)))
      throw new ApprovalRefused(SAID.waiting, 409)
    if (workspace.stagedReadOnly) throw new ApprovalRefused(SAID.staged, 409)
    const at = asked.at ?? null
    if (at && (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()))
      throw new ApprovalRefused(SAID.past, 400)
    const coverage = await workspaceCoverage(db, workspace, await options.preview(workspace))
    if (coverage.workflows.length === 0) throw new ApprovalRefused(SAID.notCovered, 409)
    try {
      return await sendableCovered(principal, workspace, asked, coverage, at)
    } catch (error) {
      // Story 668: the send view lists who is asked beside what to settle.
      if (error instanceof ApprovalRefused)
        Object.assign(error, { workflows: whoIsAsked(coverage) })
      throw error
    }
  }

  /** What sending meets once it is known who is asked. */
  async function sendableCovered(
    principal: Principal,
    workspace: Workspace,
    asked: { at?: Date | null; accept?: readonly string[] },
    coverage: WorkspaceCoverage,
    at: Date | null,
  ): Promise<{ coverage: WorkspaceCoverage; at: Date | null; accepted: string[] }> {
    if (at)
      for (const { workflow } of coverage.workflows) {
        const refusal = scheduleRefusal(workflow, 'publish', null, [
          { culture: null, publishTime: at, unpublishTime: null },
        ])
        if (refusal) throw new ApprovalRefused(refusal, 400)
      }
    // Story 229: every stage of each workflow must have someone who could approve it.
    const nobody = await stagesNobodyCanApprove(
      db,
      coverage.workflows.map((w) => w.workflow),
      principal.id,
    )
    if (nobody.length > 0)
      throw new ApprovalRefused(
        `${nobody.map(nobodyWords).join(' ')} Ask an administrator to add someone who can approve, or to change the workflow.`,
        409,
      )
    const accepted = [...(asked.accept ?? [])]
    const rehearsed = await options.rehearse(workspace, principal, accepted)
    if (rehearsed.refusals.length > 0)
      throw new RequestRefused(SAID.sendRefused, 403, rehearsed.refusals)
    if (rehearsed.blockers.length > 0)
      throw new RequestRefused(SAID.sendBlocked, 409, rehearsed.blockers)
    return { coverage, at, accepted }
  }

  return {
    /** The coverage of a workspace as it stands now. */
    async coverage(workspace: Workspace): Promise<WorkspaceCoverage> {
      return workspaceCoverage(db, workspace, await options.preview(workspace))
    },

    /**
     * Story 665: whether it may be sent, by the checks sending makes, refused in the same
     * words; nothing is sent. Answers the workflows it would go to.
     */
    async check(
      principal: Principal,
      workspace: Workspace,
      asked: { at?: Date | null; accept?: readonly string[] },
    ): Promise<{ workflows: AskedWorkflow[] }> {
      const { coverage } = await sendable(principal, workspace, asked)
      return { workflows: whoIsAsked(coverage) }
    },

    /**
     * Sends a workspace for approval, by someone working in it: the merge rehearsed first,
     * refused in its words; a workspace no workflow covers is merged instead.
     */
    async send(
      principal: Principal,
      workspace: Workspace,
      asked: { note?: string; at?: Date | null; accept?: readonly string[] },
    ): Promise<WorkspaceRequestView> {
      const { coverage, at, accepted } = await sendable(principal, workspace, asked)
      const note = asked.note?.trim() || null
      const when = at ? `published at ${describeTime(at)}` : undefined
      const { request, complete } = await db.transaction(async (tx) => {
        const request = await records(tx).create({
          workspaceId: workspace.id,
          sentBy: principal.id,
          note,
          publishAt: at,
          accepted,
        })
        const complete = await engine().startWorkspace(
          principal,
          {
            workspaceRequestId: request.id,
            workspace: { key: workspace.key, name: workspace.name },
            workflows: coverage.workflows.map(({ workflow, version }) => ({ workflow, version })),
            note,
            ...(when ? { when } : {}),
          },
          tx,
        )
        return { request, complete }
      })
      await audit(
        principal,
        'Sent for approval',
        workspace,
        `Sent "${workspace.name}" for approval through ${listed(coverage.workflows.map((w) => `"${w.workflow.name}"`))}${at ? `, to go live at ${describeTime(at)}` : ''}`,
      )
      const sent = (await workspaces.byId(workspace.id)) ?? workspace
      if (complete) await mergeApproved(principal, request, sent)
      return view(principal, (await records().byId(request.id)) as WorkspaceRequest, sent)
    },

    /** Its sender takes it back: the workspace opens again as it was. */
    async withdraw(principal: Principal, workspace: Workspace): Promise<WorkspaceRequestView> {
      if (principal.ci) throw new ApprovalRefused('CI cannot withdraw a request.', 403)
      const request = await waitingOf(workspace)
      if (normaliseUuid(principal.id) !== request.sentBy)
        throw new ApprovalRefused(SAID.notTheirs, 403)
      await records().finish(request.id, 'withdrawn', null)
      await engine().endWorkspace(request.id, {
        state: 'withdrawn',
        userKey: principal.id,
        comment: null,
      })
      await audit(principal, 'Withdrew approval request', workspace, `Withdrew "${workspace.name}"`)
      return view(principal, (await records().byId(request.id)) as WorkspaceRequest)
    },

    /**
     * Approves or sends back one workflow's part, at a stage the person may decide. Sent back
     * to its editor, all of it goes back; the last approval merges it.
     */
    async decide(
      principal: Principal,
      workspace: Workspace,
      verb: 'approve' | 'send-back',
      asked: { workflow?: string; stage?: string; note?: string },
    ): Promise<WorkspaceRequestView> {
      const request = await waitingOf(workspace)
      const parts = await engine().ofWorkspace(principal, request.id)
      const may = (p: RequestView) =>
        p.state === 'waiting' &&
        (verb === 'approve' ? p.can.approve.length > 0 : p.can.sendBack.length > 0)
      const wanted = asked.workflow?.trim().toLowerCase()
      const named = wanted
        ? parts.filter(
            (p) =>
              p.workflow.alias.toLowerCase() === wanted ||
              p.workflow.name.toLowerCase() === wanted ||
              p.workflow.key?.toLowerCase() === wanted,
          )
        : parts.filter(may)
      if (wanted && named.length === 0)
        throw new ApprovalRefused(
          `No workflow called "${asked.workflow}" covers this workspace.`,
          404,
        )
      if (named.length > 1)
        throw new ApprovalRefused(
          `Say which workflow: you may decide ${listed(named.map((p) => `"${p.workflow.name}"`))}.`,
          400,
        )
      const part = named[0]
      if (!part || !may(part)) throw new ApprovalRefused(SAID.noStage, 403)
      const decided = await engine().decideWorkspacePart(
        principal,
        part.key,
        verb,
        asked.stage,
        asked.note,
      )
      if (decided.state === 'sent-back') {
        const note = asked.note?.trim()
        await sendBackWhole(
          request,
          workspace,
          principal,
          `Sent back through "${part.workflow.name}" by ${principal.name}${note ? `: ${note}` : '.'}`,
          `sent back through "${part.workflow.name}"`,
        )
      } else if (verb === 'approve') {
        const now = await engine().ofWorkspace(principal, request.id)
        if (now.every((p) => p.state === 'approved'))
          await mergeApproved(principal, request, workspace)
      }
      return view(principal, (await records().byId(request.id)) as WorkspaceRequest)
    },

    /** The request a workspace waits on, if any, and its earlier ones, newest first. */
    async ofWorkspace(
      principal: Principal,
      workspace: Workspace,
    ): Promise<{ request: WorkspaceRequestView | null; past: WorkspaceRequestView[] }> {
      const all = await records().forWorkspace(workspace.id, 10)
      const waiting = all.find((r) => r.state === 'waiting')
      return {
        request: waiting ? await view(principal, waiting, workspace) : null,
        past: await Promise.all(
          all.filter((r) => r !== waiting).map((r) => view(principal, r, workspace)),
        ),
      }
    },

    /** Requests waiting, oldest first, or ended, newest first; `mine` keeps those waiting on this person. */
    async list(
      principal: Principal,
      asked: { history?: boolean; mine?: boolean; skip?: number; take?: number },
    ): Promise<{ total: number; items: WorkspaceRequestView[] }> {
      const skip = asked.skip ?? 0
      const take = asked.take ?? 100
      if (asked.history) {
        const page = await records().finished(skip, take)
        return {
          total: page.total,
          items: await Promise.all(page.items.map((r) => view(principal, r))),
        }
      }
      const shown = await Promise.all((await records().waiting()).map((r) => view(principal, r)))
      const kept = asked.mine ? shown.filter((r) => r.can.decide) : shown
      return { total: kept.length, items: kept.slice(skip, skip + take) }
    },

    /** A workspace waiting for approval, by its key or its name, for an approver who is not in it. */
    async waitingWorkspace(ref: string): Promise<Workspace | undefined> {
      const wanted = ref.trim().toLowerCase()
      for (const request of await records().waiting()) {
        const found = await workspaces.byId(request.workspaceId)
        if (found && (found.key === wanted || found.name.toLowerCase() === wanted)) return found
      }
      return undefined
    },
  }
}

export type WorkspaceRequests = ReturnType<typeof createWorkspaceRequests>

/** Story 669: a request for one page, made before pages were sent in workspaces, still open. */
export interface PerPageRequest {
  key: string
  page: string
  workflow: string
  action: string
  state: string
}

/**
 * Story 669: the requests for one page still open, which finish by the rules they were sent
 * under; nothing new is sent that way. None before approvals can be read.
 */
export async function perPageRequestsOpen(db: Db): Promise<PerPageRequest[]> {
  const rows = await db.q
    .selectFrom('approval_request')
    .leftJoin('node', 'node.unique_id', 'approval_request.node_key')
    .select([
      'approval_request.key as key',
      'approval_request.workflow as workflow',
      'approval_request.action as action',
      'approval_request.state as state',
      'approval_request.node_key as node_key',
      'node.text as text',
    ])
    .where('approval_request.workspace_request_id', 'is', null)
    .where('approval_request.node_key', 'is not', null)
    .where('approval_request.state', 'in', ['waiting', 'scheduled'])
    .orderBy('approval_request.requested_at')
    .execute()
    .catch(() => [])
  return rows.map((row) => ({
    key: String(row.key),
    page: row.text ? String(row.text) : String(row.node_key),
    workflow: String(row.workflow),
    action: String(row.action),
    state: String(row.state),
  }))
}
