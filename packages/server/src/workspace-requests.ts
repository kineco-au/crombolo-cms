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
import {
  acceptedAgain,
  type ContentPrincipal,
  type CoveredBy,
  type CoveredWrite,
  coveredWords,
  inReleaseWords,
  type MergePlan,
  type SkipInMain,
  type WorkspaceMergeOutcome,
} from '@crombolo/content'
import {
  DocumentPermissions,
  normaliseUuid,
  ObjectTypes,
  permissionsForPath,
  reached,
  type SchemaWorkflow,
  type WorkflowKind,
  workflowFor,
} from '@crombolo/core'
import {
  ApprovalNoticeRepository,
  ApprovalRepository,
  type ChangeApproval,
  ChangeRepository,
  type Db,
  goingAhead,
  hasSide,
  isWorkspaceMember,
  keptText,
  mainWriter,
  NodeRepository,
  PublishRequestRepository,
  readWorkflows,
  readWorkflowsHeld,
  requestOpen,
  type StoredWorkflow,
  sideSaid,
  type ThreadItem,
  UserRepository,
  WORKSPACE_SCHEDULED,
  WORKSPACE_UNSCHEDULED,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceGoLiveRepository,
  type WorkspaceMark,
  WorkspaceMarkRepository,
  WorkspaceReleaseRepository,
  WorkspaceRepository,
  type WorkspaceRequest,
  WorkspaceRequestRepository,
  type WorkspaceRequestState,
  type WorkspaceUntil,
  workflowsAreOn,
  workspaceHolds,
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
import type { ReadyToMerge } from './approved-ready.ts'
import { areaOfFile, type FileArea } from './change-areas.ts'
import { isWorkflowKey } from './definition-tree.ts'
import { stagedByImport } from './import-source.ts'
import { CommentRefused, type PageComments } from './page-comments.ts'
import { principalOf } from './principal.ts'
import { onlyRestores } from './restore-one.ts'
import { anythingScheduled, mainThen, touchesIn } from './scheduled-in-main.ts'
import { asStagingUnavailable, StagingUnavailable } from './staging-unavailable.ts'
import { type Told, withoutApprovalRefused } from './without-approval.ts'
import { sameWorkflows, skipStillThere } from './workflows-since.ts'
import {
  acceptedWith,
  agreedByAll,
  agreedNow,
  LOSS_MARK,
  type Loss,
  type LossShown,
  lossKey,
  lossStates,
  shownLoss,
  type WeighedLoss,
} from './workspace-acceptance.ts'
import {
  APPROVAL_READY,
  APPROVAL_SKIPPED,
  PUBLISHED_WITHOUT_APPROVAL,
  recordWorkspaceApproval,
  type WorkspaceApprovalAbout,
  type WorkspaceApprovalEvent,
  type WorkspaceApprovalFacts,
} from './workspace-approval-webhooks.ts'
import {
  type LosingPages,
  type LosingPagesShown,
  losingPagesFor,
  PAGE_DELETED,
} from './workspace-loss-pages.ts'
import { fileName, shownPath } from './workspace-marks.ts'
import { nowLivePages } from './workspace-now-live.ts'
import { versionOf } from './workspace-remembered.ts'
import { peopleOf, standingOf, type WorkspaceStanding } from './workspace-standing.ts'

/** What a workspace does to an item, as coverage reads it. */
export type CoveredDoing = 'make' | 'change' | 'publish' | 'unpublish' | 'move' | 'delete'

/**
 * One item a workspace changes, and what it does to it. A file is `types` or `settings`, the
 * kind it is of (story 673), keyed by its path as the workspace's routes show it.
 */
export interface CoveredItem {
  kind: 'page' | 'media' | 'library' | 'types' | 'settings'
  key: string
  name: string
  does: CoveredDoing[]
  /** Story 666: the item as the workspace has it, so a mark knows whether it changed since. */
  version: string
  /** The same as a release before 0.117 reads it, where that is another: a mark made there has it. */
  versionBefore?: string | undefined
}

/** Which workflows a workspace's change asks, and what each covers. */
export interface WorkspaceCoverage {
  /** Each covering workflow, as it stands now, with what of the workspace it covers. */
  workflows: Array<{ workflow: SchemaWorkflow; version: string; items: CoveredItem[] }>
  /** What no workflow covers: it rides along with what is covered. */
  uncovered: CoveredItem[]
}

const KIND_OF = { document: 'page', media: 'media', element: 'library' } as const

/**
 * Story 673: the kind each area of file is of, by the areas a merge's permissions use
 * (`areaOfFile`, docs/permissions.md); a file of no kind is not listed.
 */
const KIND_OF_AREA: Partial<Record<FileArea, 'types' | 'settings'>> = {
  type: 'types',
  memberType: 'types',
  form: 'types',
  workflow: 'types',
  code: 'types',
  settings: 'settings',
  mediaAccess: 'settings',
}

/** Story 673: the kind a workflow names that a workspace's file is of, by its key; none for the rest. Pure. */
export const workflowKindOfFile = (key: string): 'types' | 'settings' | undefined =>
  KIND_OF_AREA[areaOfFile(key)]

/** Story 673: the workflows naming an item's kind, for one that is not a page. Pure. */
function coveringKind(
  all: readonly SchemaWorkflow[],
  kind: Exclude<CoveredItem['kind'], 'page'>,
): Map<string, SchemaWorkflow> {
  const wanted: WorkflowKind = kind
  return new Map(
    all.filter((w) => (w.appliesTo.kinds ?? []).includes(wanted)).map((w) => [w.key ?? w.alias, w]),
  )
}

/** Where a workspace's pages stand, as coverage reads them: each one's chain, and its type. */
function placesIn(db: Db, nodes: NodeRepository, known?: ReadonlyMap<number, string[]>) {
  const chainCache = new Map<number, string[]>(known)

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

/** Whether a mark was made on an item as it is now, by this release or one before it. Pure. */
const isMarked = (
  mark: Pick<WorkspaceMark, 'version'>,
  item: Pick<CoveredItem, 'version' | 'versionBefore'> | undefined,
): boolean =>
  item !== undefined && (mark.version === item.version || mark.version === item.versionBefore)

/**
 * Story 664: every workflow covering anything a workspace makes, changes, publishes, takes
 * down, moves or deletes, by the rules a page uses: the nearest branch root above the page
 * (where it stands and, moved, where it goes), else its content type. Taking a page down
 * asks a workflow only where it covers unpublishing. Media, Library items and the files of
 * types and code and of settings are covered by each workflow naming their kind (story 673).
 */
export async function workspaceCoverage(
  db: Db,
  workspace: Pick<Workspace, 'id'> & Partial<Workspace>,
  plan: MergePlan,
  workflows?: readonly StoredWorkflow[],
): Promise<WorkspaceCoverage> {
  // Story 1151: nothing goes live by a restore, so none is asked.
  if (await onlyRestores(db, workspace, plan)) workflows = []
  return coverageOf(db, plan, {
    workspace: workspace.id,
    files: await new WorkspaceFileRepository(db).changes(workspace.id),
    workflows,
  })
}

/** The same of any plan and files: a workspace's, or a change being undone (story 833). */
export async function coverageOf(
  db: Db,
  plan: Pick<MergePlan, 'pages' | 'pending'>,
  held: {
    workspace?: number
    files: ReadonlyArray<{
      path: string
      base: string | null
      now: string | null
      lost?: ReadonlyArray<'base' | 'now'>
    }>
    workflows?: readonly StoredWorkflow[] | undefined
    /** Where a node counts as standing, as one in the bin does where it came from. */
    chains?: ReadonlyMap<number, string[]>
  },
): Promise<WorkspaceCoverage> {
  const stored = held.workflows ?? (await readWorkflows(db))
  const nodes = new NodeRepository(db, { workspace: held.workspace })
  const items = new Map<string, CoveredItem>()
  /** What the workspace holds of each item, read into its version; and as releases before 0.117 read it. */
  const facts = new Map<string, unknown[]>()
  const factsBefore = new Map<string, unknown[]>()
  const fact = (key: string, value: unknown, before = value) => {
    facts.set(key, [...(facts.get(key) ?? []), value])
    factsBefore.set(key, [...(factsBefore.get(key) ?? []), before])
  }
  /** Each page's chains (where it stands, and where a move takes it) and its type. */
  const where = new Map<string, { chains: string[][]; typeAlias: string | undefined }>()
  const { chainOfNode, aliasOfType, aliasOfNode } = placesIn(db, nodes, held.chains)
  const note = (item: Omit<CoveredItem, 'does' | 'version'>, doing: CoveredDoing) => {
    const held = items.get(item.key) ?? { ...item, does: [], version: '' }
    if (!held.does.includes(doing)) held.does.push(doing)
    items.set(item.key, held)
  }

  for (const { page, name, take, publish, unpublish } of plan.pages) {
    const kind = KIND_OF[page.kind as keyof typeof KIND_OF]
    if (!kind) continue
    const key = normaliseUuid(page.key)
    const facts = {
      made: page.made === true,
      fields: page.fields.map((f) => [f.field, f.mine ?? null]),
      publish: publish ?? null,
      unpublish: unpublish ?? null,
    }
    fact(key, page.made ? { ...facts, parent: page.parentKey ?? null } : facts, facts)
    if (page.made) note({ kind, key, name }, 'make')
    else if (take.length > 0) note({ kind, key, name }, 'change')
    if (publish) note({ kind, key, name }, 'publish')
    if (unpublish) note({ kind, key, name }, 'unpublish')
    if (kind !== 'page') continue
    const parent = page.parentKey ? (await nodes.byKey(page.parentKey))?.id : undefined
    where.set(key, {
      chains: [
        held.chains?.get(page.nodeId) ?? [...(parent ? await chainOfNode(parent) : []), key],
      ],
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
    const facts = [pending.kind, pending.targetParentId ?? null]
    fact(key, pending.sortOrder == null ? facts : [...facts, pending.sortOrder], facts)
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

  // Story 673: its files of types and code, and of settings; an action module among them (story 722).
  for (const change of held.files) {
    const kind = workflowKindOfFile(change.path)
    if (!kind || isWorkflowKey(change.path)) continue
    const key = shownPath(change.path)
    fact(key, sideSaid(change, 'now'))
    note(
      { kind, key, name: fileName(keptText(change), change.path) },
      !hasSide(change, 'base') ? 'make' : !hasSide(change, 'now') ? 'delete' : 'change',
    )
  }

  for (const item of items.values()) {
    item.version = versionOf(facts.get(item.key) ?? [])
    const before = versionOf(factsBefore.get(item.key) ?? [])
    if (before !== item.version) item.versionBefore = before
  }
  const all = stored.map((s) => s.workflow)
  const covering = new Map<string, WorkspaceCoverage['workflows'][number]>()
  const uncovered: CoveredItem[] = []
  for (const item of items.values()) {
    const at = item.kind === 'page' ? where.get(item.key) : undefined
    const found =
      item.kind === 'page'
        ? coveringPage(all, at?.chains ?? [], at?.typeAlias, item.does)
        : coveringKind(all, item.kind)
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
 * Only someone working in an open workspace, never Main. Coverage is the page's own, by
 * `workspaceCoverage`'s rule.
 */
export async function workflowApproves(
  db: Db,
  workspace: Pick<Workspace, 'id' | 'state' | 'ownerKey' | 'memberKeys' | 'groupKeys'>,
  principal: { id: string; groupKeys?: readonly string[] },
  key: string,
  act: 'publish' | 'unpublish',
): Promise<boolean> {
  if (workspace.state !== 'open') return false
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

/** Story 669: a write to Main where coverage reads it: its chains, its type and its page. */
async function placeOfWrite(
  nodes: NodeRepository,
  places: ReturnType<typeof placesIn>,
  write: CoveredWrite,
): Promise<
  | { chains: string[][]; typeAlias: string | undefined; page: string; key: string | null }
  | undefined
> {
  const { chainOfNode, aliasOfType, aliasOfNode } = places
  const parentChain = async (parentKey: string | null): Promise<string[]> => {
    if (!parentKey) return []
    const parent = await nodes.byKey(normaliseUuid(parentKey))
    return parent ? chainOfNode(parent.id) : []
  }
  if (write.does === 'make')
    return {
      chains: [[...(await parentChain(write.parentKey)), '']],
      typeAlias: await aliasOfType(write.contentTypeKey),
      page: write.name,
      key: null,
    }
  const node = await nodes.byKey(normaliseUuid(write.key))
  if (!node) return undefined
  const chains = [await chainOfNode(node.id)]
  if (write.to !== undefined) chains.push([...(await parentChain(write.to)), node.key])
  return {
    chains,
    typeAlias: await aliasOfNode(node.id),
    page: node.text ?? node.key,
    key: node.key,
  }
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
): Promise<(CoveredBy & { workflow: string }) | undefined> {
  const stored = workflows ?? (await readWorkflows(db))
  if (stored.length === 0) return undefined
  const all = stored.map((s) => s.workflow)
  const nodes = new NodeRepository(db)
  const places = placesIn(db, nodes)
  for (const write of writes) {
    const at = await placeOfWrite(nodes, places, write)
    if (!at) continue
    const workflow = coveringPage(all, at.chains, at.typeAlias, [write.does]).values().next().value
    if (workflow) return { workflow: workflow.name, page: at.page, key: at.key }
  }
  return undefined
}

/**
 * Where Main takes changes only from a workspace (`CROMBOLO_MAIN_WORKSPACE_ONLY`): every write to Main is
 * covered, as if a workflow covered it, naming the page it is about and any workflow covering it.
 */
export async function mergeOnlyInMain(
  db: Db,
  writes: readonly CoveredWrite[],
): Promise<CoveredBy | undefined> {
  const write = writes[0]
  if (!write) return undefined
  // Story 703: the workflow covering it too, so the prompt says why it needs a workspace.
  const by = await coveredInMain(db, writes)
  const workflow = by ? { workflow: by.workflow } : {}
  if (write.does === 'make')
    return { workspaceOnly: true, ...workflow, page: write.name, key: null }
  // A page that is not there is answered as not found, as a covered write's is.
  const node = await new NodeRepository(db).byKey(normaliseUuid(write.key))
  return node
    ? { workspaceOnly: true, ...workflow, page: node.text ?? node.key, key: node.key }
    : undefined
}

/** Story 671: who asks to skip a workflow, as far as the skip needs to know them. */
export type SkipPrincipal = Pick<ContentPrincipal, 'isAdmin' | 'groups' | 'viaExchange'>

/** Story 671: why a workflow is not skipped, in the site's words. */
export const SKIP_WORDS = {
  notAllowed: (name: string) => `"${name}" does not let publishers skip it.`,
  kinds: (name: string) => `"${name}" covers more than pages, so it cannot be skipped.`,
  mayNotPublish: (name: string) =>
    `Skipping "${name}" needs someone signed in who may publish every page it covers.`,
  exchanged: 'A sign-in through a provider never skips a workflow.',
} as const

/**
 * Story 671: why this person may not skip this workflow over the pages standing at these
 * chains, or undefined where they may: the workflow lets publishers skip it, covers pages
 * only, and they may publish every one of them. Pure.
 */
export function skipRefusal(
  workflow: SchemaWorkflow,
  chains: ReadonlyArray<readonly string[]>,
  principal: SkipPrincipal | undefined,
): string | undefined {
  if (!workflow.publishersMaySkip) return SKIP_WORDS.notAllowed(workflow.name)
  if ((workflow.appliesTo.kinds ?? []).length > 0) return SKIP_WORDS.kinds(workflow.name)
  if (principal?.viaExchange) return SKIP_WORDS.exchanged
  const mayPublish = (chain: readonly string[]) =>
    permissionsForPath(principal?.groups ?? [], chain).has(DocumentPermissions.Publish)
  if (!principal || (!principal.isAdmin && !chains.every(mayPublish)))
    return SKIP_WORDS.mayNotPublish(workflow.name)
  return undefined
}

/** Story 671: the writes to Main a publisher may make without approval: saving and publishing. */
const SKIPPABLE: ReadonlySet<CoveredWrite['does']> = new Set([
  'make',
  'change',
  'publish',
  'unpublish',
])

/**
 * Story 671: whether this person may make these writes to Main without approval: every
 * workflow covering them lets them skip it. Moving, copying, sorting and deleting are made in
 * a workspace whoever asks.
 */
export async function skipInMain(
  db: Db,
  principal: SkipPrincipal | undefined,
  writes: readonly CoveredWrite[],
): Promise<SkipInMain> {
  const stored = await readWorkflows(db)
  const all = stored.map((s) => s.workflow)
  const nodes = new NodeRepository(db)
  const places = placesIn(db, nodes)
  const covering = new Map<string, { workflow: SchemaWorkflow; chains: string[][] }>()
  for (const write of writes) {
    const at = await placeOfWrite(nodes, places, write)
    if (!at) continue
    for (const [id, workflow] of coveringPage(all, at.chains, at.typeAlias, [write.does])) {
      if (!SKIPPABLE.has(write.does))
        return { refused: coveredWords({ workflow: workflow.name, page: at.page, key: at.key }) }
      const held = covering.get(id) ?? { workflow, chains: [] }
      held.chains.push(...at.chains)
      covering.set(id, held)
    }
  }
  for (const { workflow, chains } of covering.values()) {
    const refused = skipRefusal(workflow, chains, principal)
    if (refused) return { refused }
  }
  return { workflows: [...covering.values()].map((c) => c.workflow.name) }
}

/**
 * Story 672: whether this person may make these writes to Main without approval with this
 * reason, past every workflow covering them, on a site that allows it; with no reason, whether
 * it would be offered. Saving and publishing only, as a publisher's skip.
 */
export async function withoutApprovalInMain(
  db: Db,
  principal: ContentPrincipal | undefined,
  writes: readonly CoveredWrite[],
  on: boolean,
  reason?: string,
): Promise<SkipInMain> {
  const stored = await readWorkflows(db)
  const all = stored.map((s) => s.workflow)
  const nodes = new NodeRepository(db)
  const places = placesIn(db, nodes)
  const names: string[] = []
  for (const write of writes) {
    const at = await placeOfWrite(nodes, places, write)
    if (!at) continue
    for (const workflow of coveringPage(all, at.chains, at.typeAlias, [write.does]).values()) {
      if (!SKIPPABLE.has(write.does))
        return { refused: coveredWords({ workflow: workflow.name, page: at.page, key: at.key }) }
      if (!names.includes(workflow.name)) names.push(workflow.name)
    }
  }
  const refused = await withoutApprovalRefused(db, principal, on, reason)
  return refused ? { refused } : { workflows: names }
}

/**
 * Story 671: for each workflow covering a workspace, why this person may not skip it, or
 * undefined where they may, by where its pages stand in the workspace.
 */
export async function workspaceSkips(
  db: Db,
  workspace: Pick<Workspace, 'id'>,
  coverage: WorkspaceCoverage,
  principal: SkipPrincipal | undefined,
): Promise<Map<string, string | undefined>> {
  const nodes = new NodeRepository(db, { workspace: workspace.id })
  const { chainOfNode } = placesIn(db, nodes)
  const chainOf = async (key: string): Promise<string[]> => {
    const node = await nodes.byKey(key)
    return node ? chainOfNode(node.id) : [key]
  }
  const out = new Map<string, string | undefined>()
  for (const { workflow, items } of coverage.workflows) {
    const chains: string[][] = []
    for (const item of items) if (item.kind === 'page') chains.push(await chainOf(item.key))
    out.set(workflow.alias, skipRefusal(workflow, chains, principal))
  }
  return out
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
 * needs no Publish or Unpublish for it. A workflow skipped approves nothing (story 671). Pure.
 */
export function approvedActs(
  coverage: WorkspaceCoverage,
  skipped: readonly string[] = [],
): ApprovedActs {
  const out = new Map<string, Set<'publish' | 'unpublish'>>()
  for (const { workflow, items } of coverage.workflows) {
    if (skipped.includes(workflow.alias)) continue
    for (const item of items) {
      if (item.kind !== 'page') continue
      const acts = out.get(item.key) ?? new Set()
      acts.add('publish')
      if (workflow.unpublish) acts.add('unpublish')
      out.set(item.key, acts)
    }
  }
  return out
}

/** A workspace's request as the routes and the command line show it. */
export interface WorkspaceRequestView {
  key: string
  workspace: { key: string; name: string }
  state: Exclude<WorkspaceRequestState, 'merged'> | 'published'
  sentBy: { key: string; name: string }
  sentAt: string
  note: string | null
  /** When what it publishes and takes down goes live; null for at the merge. */
  publishAt: string | null
  /** Story 1117: when the pages it puts up come down again. */
  until?: string
  /** How it ended, in words. */
  outcome: string | null
  /** The change its merge made. */
  changeKey: string | null
  finishedAt: string | null
  /** Story 787: who holds it once approved; null where it merges by itself. */
  heldBy: { key: string; name: string } | null
  /** Since when it is approved and waiting to be merged, for one that waited. */
  approvedAt: string | null
  /** The time it was to go live at, where that passed before it was merged. */
  passedAt: string | null
  /** Story 793: sent before the upgrade: the pages only saved in it, which now go live with it. */
  nowLive?: string[]
  /** For one approved and waiting: the items Main changed since, in the way of its merge. */
  changedInMain?: string[]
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
  /**
   * What the person asking may do with it now; story 672: `publishWithoutApproval`, an
   * administrator's *Publish without approval*; story 787: `publish` and `reopen`, for one
   * approved and waiting.
   */
  can: {
    withdraw: boolean
    decide: boolean
    publishWithoutApproval: boolean
    publish: boolean
    reopen: boolean
  }
  /**
   * Story 666: each item's marks standing on the workspace, at each stage that made one,
   * which sending it back carries to whoever works in it.
   */
  marks: MarkShown[]
  /**
   * Story 697: each workflow's stages as its graph and its items by stage, for the request a
   * workspace's people see: the one it waits on, or the last, sent back.
   */
  standing?: WorkspaceStanding
}

/** Story 666: an item's mark at a stage of a workflow, with who made it and when. */
export interface MarkShown {
  workflow: { alias: string; name: string }
  stage: { alias: string; name: string }
  item: { kind: string; key: string; name: string }
  mark: WorkspaceMark['mark']
  note: string | null
  by: { key: string; name: string }
  at: string
}

/** Story 666: an item as a request lists it: where it is, and the mark standing at your stage. */
export interface RequestItem extends CoveredItem {
  /** The places above it, by name: the pages above a page, else its section first. */
  where: string[]
  /** Its mark at the stage you decide; none for another workflow's item, or one not marked. */
  mark: {
    mark: WorkspaceMark['mark']
    note: string | null
    by: { key: string; name: string }
    at: string
    /** Made on the item as it was before it was changed (story 667). */
    changedSince: boolean
  } | null
  /** What another workflow's approver made of it as it is now, a rejection first. */
  marked?: { mark: WorkspaceMark['mark']; by: { key: string; name: string } }
  /** Story 925: one deleted: what goes with it, and `accept`, which approving it as shown sends. */
  goes?: Loss
}

/** Story 666: a waiting request as its approvers decide it. */
export interface WorkspaceRequestInFull extends WorkspaceRequestView {
  /** Each covering workflow's items, `mine` where you decide a stage of it now. */
  groups: Array<{
    key: string
    workflow: { alias: string; name: string }
    mine: boolean
    items: RequestItem[]
  }>
  /** What no workflow covers, riding along. */
  uncovered: RequestItem[]
  /** Story 842: what publishing it loses, removes or renames, each to be accepted by an approver. */
  toAccept: LossShown[]
  /** How many of those nobody has accepted: any refuses an approval. */
  stillToAccept: number
  /** Items, and losses, rejected at a stage you decide: any refuses your approval. */
  rejected: number
  /** The workspace may be looked round and compared by whoever reads this. */
  mayLook: boolean
  /** Story 924: each file whose text is lost, in words: any refuses an approval. */
  lost?: string[]
}

/**
 * Story 667: an item the workspace changes, with the workflows covering it now and the mark
 * that stands on it: a rejection at any stage over an acceptance, the latest of each.
 */
export interface ItemReview {
  kind: CoveredItem['kind']
  key: string
  name: string
  workflows: Array<{ alias: string; name: string }>
  mark: {
    mark: WorkspaceMark['mark']
    note: string | null
    by: { key: string; name: string }
    at: string
    workflow: { alias: string; name: string }
    stage: { alias: string; name: string }
    /** Made on the item as it was before it was changed. */
    changedSince: boolean
  } | null
}

/** Story 667: what a workspace's reviews left on its changes; null for one never sent. */
export interface WorkspaceReview {
  items: ItemReview[]
}

/**
 * Story 667: the mark standing on an item among these: the latest rejection, else the latest
 * acceptance. Pure.
 */
export function standingMark(marks: readonly WorkspaceMark[]): WorkspaceMark | undefined {
  const latest = (kind: WorkspaceMark['mark']) =>
    marks
      .filter((m) => m.mark === kind)
      .sort((a, b) => a.markedAt.getTime() - b.markedAt.getTime())
      .at(-1)
  return latest('rejected') ?? latest('accepted')
}

/** What sending, deciding and merging need of the workspaces' own routes. */
/** Story 687: a workspace waiting, or sent back, on workflows being turned off. */
export interface SwitchWaiting {
  key: string
  name: string
  state: 'waiting' | 'sent-back'
  sentBy: string
  /** The other workflows it waits on, which carry on. */
  alsoWaitingOn: string[]
}

/**
 * Story 693: a workspace in progress under one workflow: waiting at a stage of it, sent back
 * by it, approved and waiting to be merged (story 787), or approved and scheduled. A workspace under two workflows has a row in each.
 */
export interface InProgress {
  workflow: { alias: string; name: string }
  key: string
  name: string
  sentBy: string
  state: 'waiting' | 'sent-back' | 'approved' | 'scheduled'
  /** The stages waiting, with how many have approved of how many; the one that sent it back. */
  stages: Array<{ alias: string; name: string; approvals: number; needed: number }>
  sentAt: string
  /** When a scheduled one goes live. */
  publishAt: string | null
}

export interface WorkspaceRequestsOptions {
  db: Db
  approvals: () => Approvals | undefined
  /**
   * Story 695: why this person may not send a locked staged workspace, an import's: the
   * import's rights stand in for its sender. Undefined when they may. Without it, none is sent.
   */
  mayStage?(principal: Principal, workspace: Workspace): Promise<string | undefined>
  /** Story 849: what is said of the items rejected. */
  comments?(): Pick<PageComments, 'rejected' | 'settled' | 'settle'> | undefined
  /** Story 842: what its merge asks to be accepted, as it stands. */
  losses?(workspace: Workspace): Promise<WeighedLoss[]>
  /** Story 842: the pages one of those takes something from; undefined for one that names none. */
  losing?(workspace: Workspace, id: string): Promise<LosingPages | undefined>
  /** The merge's plan as it stands. */
  preview(workspace: Workspace, principal?: Principal): Promise<MergePlan>
  /**
   * What stands in the way of this person merging it now, in a merge's words: what they may
   * not change, then what a rehearsal of the merge meets.
   */
  rehearse(
    workspace: Workspace,
    principal: Principal,
    accepted: readonly string[],
    skipped?: readonly string[],
    approvedBy?: readonly StoredWorkflow[],
    /** Story 920: who is told what it meets, that person by default. */
    told?: Principal,
  ): Promise<{ refusals: string[]; blockers: string[]; outcome?: WorkspaceMergeOutcome }>
  /** Story 1220: why the packages it changes can't be installed, tried as it is sent with a time. */
  packagesRefused?(workspace: Workspace): Promise<string | undefined>
  /** Story 789: refuses giving it this time before a scheduled one it clashes with. */
  clashesAt?(workspace: Workspace, at: Date, reader: Principal): Promise<void>
  /** Story 787: whether this person may merge the workspace, approved: as they may any other. */
  mayMerge?(principal: Principal, workspace: Workspace): Promise<boolean>
  /** Story 787: what of the workspace this person may not change, as a merge says it. */
  refusals?(
    workspace: Workspace,
    principal: Principal,
    skipped: readonly string[],
    approvedBy: readonly StoredWorkflow[],
  ): Promise<string[]>
  /** Story 788: whether this person may take a scheduled workspace's time off. */
  mayTakeOff?(principal: Principal, workspace: Workspace): Promise<boolean>
  /** Story 788: the workspace was scheduled as its request was approved: checked at once. */
  scheduled?(workspaceId: number): Promise<void>
  /** Story 787: the names of what Main changed since that is in the way of its merge. */
  changedInMain?(workspace: Workspace): Promise<string[]>
  /** Story 666: the places above each item, by name, as the Changes panel says them. */
  places?(workspace: Workspace, keys: readonly string[]): Promise<Map<string, string[]>>
  /**
   * Merges it as its sender, approved, or (story 788) as whoever scheduled it; what only `skipped` workflows cover by the sender's own Publish (story 671).
   */
  merge(
    workspace: Workspace,
    sender: Principal,
    run: {
      accepted: readonly string[]
      approvals: string
      skipped: readonly string[]
      /** Story 672: an administrator merges it without these workflows' approval, saying why. */
      withoutApproval?: { reason: string }
      /** Story 700: an import nothing covers, merged at once as its importer. */
      imported?: boolean
      /** Story 787: the workflows that approved it, as they stood then, rather than as now. */
      approvedBy?: readonly StoredWorkflow[]
      /** Story 920: who is told why it is refused, its sender by default; null where it is kept. */
      told?: Principal | null
      /** Story 787: asked in the merge's transaction: why it may not go ahead, if it may not. */
      still?: (tx: Db) => Promise<string | undefined>
      /** Story 788: the last thing in it, once the change it made is known. */
      closing?: (tx: Db, change: { id: string; key: string }) => Promise<void>
      /** Story 788: the time it was scheduled for, and what is said of it in the audit log. */
      scheduled?: { at: Date; said: () => string }
      /** Story 1117: when what it puts up comes down again; as it has it otherwise. */
      until?: WorkspaceUntil | null | undefined
    },
  ): Promise<
    | { ok: true; changeId: string; warnings?: string[]; outcome?: WorkspaceMergeOutcome }
    | { ok: false; refusals: string[]; blockers: string[] }
  >
  /** Story 1117: called once one is published and its request over. */
  published?(): Promise<void>
  /** Story 672: whether this site lets an administrator publish without approval. */
  withoutApproval?(): boolean
  /** Story 672: the approvers of the workflows passed over, told. */
  tell?(told: Told): Promise<void>
  /** Story 787: its sender and whoever held it told it is approved and ready to merge. */
  tellReady?(ready: ReadyToMerge): Promise<void>
  /** Story 676: an approval webhook was written to the outbox: send it soon. */
  nudge?(): void
}

/** Story 788: the approval a scheduled workspace is published on. */
export interface ScheduledApproval {
  requestId: number
  /** The workflows that approved it, as they stood then, and those its sender skipped. */
  approvedBy: StoredWorkflow[]
  skipped: string[]
  /** What it is published with: what was agreed to on its approval, and as its time was set. */
  accepted: string[]
  /** What was agreed to on its approval alone. */
  agreed: string[]
  /** What it held as it was approved. */
  holds: string | null
  merge(
    setter: Principal,
    run: {
      scheduled: { at: Date; said: () => string }
      still(tx: Db): Promise<string | undefined>
      closing(tx: Db): Promise<void>
    },
  ): ReturnType<WorkspaceRequestsOptions['merge']>
  /** Story 790: published with others, as this person: its part of that one publish. */
  together(setter: Principal): Promise<ApprovedTogether>
}

/** Story 790: what a publish of several asks and records of each one that was approved. */
export interface ApprovedTogether {
  approvals: ChangeApproval[]
  /** Takes the request's row, so it is asked before any workspace's row is taken. */
  still(tx: Db): Promise<string | undefined>
  closing(tx: Db, change: { id: string; key: string }): Promise<void>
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

/** Story 927: a write refused where this server is behind its database, or editing is paused. */
export function asRequestRefused(error: unknown): unknown {
  const refused = asStagingUnavailable(error)
  return refused instanceof StagingUnavailable ? new RequestRefused(refused.message, 409) : error
}

/** Story 920: more goes with something accepted than whoever accepted it was shown. */
const notAsShownWords = ({ title, loses }: WeighedLoss, how = 'Accept') =>
  `"${title}" has changed since you looked.${loses ? ` Now ${loses[0]?.toLowerCase()}${loses.slice(1)}.` : ''} ${how} it again to go on.`

/** How often a send is worked out again where the workflows change as it is made. */
const SEND_TRIES = 5

const SAID = {
  notCovered: 'No workflow covers this workspace: publish it instead.',
  waiting: 'This workspace is already waiting for approval.',
  notWaiting: 'This workspace is not waiting for approval.',
  decided: 'This request has already been decided.',
  notTheirs: 'Only the person who sent it can withdraw it.',
  noStage: 'There is no stage waiting for your decision on this workspace.',
  past: 'Pick a time in the future.',
  sendRefused: 'You may not make every change it holds.',
  requested: 'It was requested already.',
  sendBlocked: 'It cannot be sent as it is.',
  staged: 'A staged change is not sent for approval: apply it, or open it to work in.',
  notYours: 'There is nothing for you to decide in this workspace.',
  mayNotSee: 'You may not see this request.',
  mergeBlocked: 'It cannot be published as it is.',
  approved: 'This workspace is already approved.',
  notApproved: 'This workspace is not approved and waiting to be published.',
  mayNotMerge: 'You may not publish this workspace.',
  mayNotOpen: 'Only someone working in it can open it to change.',
  senderGone: 'Whoever sent it can no longer sign in, so it cannot be published as them.',
  scheduled: 'This workspace is scheduled: unschedule it first.',
  inRelease: 'Scheduled, so it can’t be changed.',
  mayNotTakeOff: 'You may not take its time off.',
  workflowsChanging: 'The workflows are being changed. Try again in a moment.',
  changedSince: 'It was changed after it was approved: open it to change, and send it again.',
} as const

/** Story 666, the board's words: what a rejection does to Approve. */
export const rejectedWords = (n: number) => `${n} rejected: the whole workspace goes back`

/** Story 842, the board's words: what is not accepted yet does the same. */
export const toAcceptWords = (n: number) => `${n} still to accept`

/** A loss as a refusal lists it, and how the command line accepts it. */
const acceptLine = (loss: Pick<Loss, 'id' | 'kind' | 'says'>) =>
  `${loss.says} Accept "${loss.id}"${loss.kind === loss.id ? '' : ` or "${loss.kind}"`} to go ahead.`

/** The pages deleted under these workflows, which their approval decides. */
const deletedUnder = (coverage: WorkspaceCoverage, aliases: ReadonlySet<string>) =>
  new Set(
    coverage.workflows
      .filter((w) => aliases.has(w.workflow.alias))
      .flatMap((w) => w.items.flatMap((i) => (i.does.includes('delete') ? [i.key] : []))),
  )

/** A workflow a workspace would be sent to, and what of it that workflow covers. */
export interface AskedWorkflow {
  alias: string
  name: string
  items: Array<Omit<CoveredItem, 'version'>>
  /** Story 671: whether whoever asked may skip it. */
  maySkip: boolean
}

/**
 * Story 668: each covering workflow with what it covers, as checking and the send view list
 * it; story 671: whether it may be skipped, by `skips`. Pure.
 */
export const whoIsAsked = (
  coverage: WorkspaceCoverage,
  skips: ReadonlyMap<string, string | undefined> = new Map(),
): AskedWorkflow[] =>
  coverage.workflows.map(({ workflow, items }) => ({
    alias: workflow.alias,
    name: workflow.name,
    items: items.map(({ version: _version, versionBefore: _before, ...item }) => item),
    maySkip: skips.has(workflow.alias) && skips.get(workflow.alias) === undefined,
  }))

/** What sending a workspace is asked with. */
interface SendAsked {
  at?: Date | null
  accept?: readonly string[]
  /** Story 671: the workflows to skip, by alias, name or key. */
  skip?: readonly string[]
  /** Story 787: held once approved, rather than merged at the last approval. */
  hold?: boolean
  /** Story 1117: when what it puts up comes down again. */
  until?: WorkspaceUntil | null | undefined
}

/** What sending found it may go ahead with. */
interface Sendable {
  /** Story 842: what publishing it asks to be accepted, by an approver or, `asksSender`, now. */
  toAccept: LossShown[]
  asksSender: boolean
  coverage: WorkspaceCoverage
  /** Every workflow that applied as this was worked out. */
  applied: StoredWorkflow[]
  at: Date | null
  accepted: string[]
  /** Story 671: the workflows skipped, by alias. */
  skipped: string[]
  /** Story 671: why each covering workflow may not be skipped, by alias; undefined where it may. */
  skips: ReadonlyMap<string, string | undefined>
}

/** Story 705: a part's states that ask nothing more of anyone. */
/** The parts no one approved, which let past nothing the workflow holds. */
const PASSED_BY: ReadonlySet<string> = new Set(['skipped', 'not-approved'])

const MARKED = {
  accepted: { action: 'Accepted', says: 'Accepted' },
  rejected: { action: 'Rejected', says: 'Rejected' },
  none: { action: 'Unmarked', says: 'Took the mark off' },
} as const

const PART_DONE: ReadonlySet<string> = new Set(['approved', 'skipped', 'not-approved'])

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

  /**
   * Story 676: what every approval webhook says of a workspace's request: its workflows, from
   * its parts, and its pages and their types, from its merge as it stands.
   */
  async function aboutOf(
    principal: Principal,
    request: WorkspaceRequest,
    workspace: Workspace,
    held?: Pick<WorkspaceApprovalAbout, 'pages' | 'contentTypeKeys'>,
  ): Promise<WorkspaceApprovalAbout> {
    const parts = await engine().ofWorkspace(principal, request.id)
    return {
      request: request.key,
      workspace: { key: workspace.key, name: workspace.name },
      workflows: parts.map((p) => ({ alias: p.workflow.alias, name: p.workflow.name })),
      ...(held ?? (await pagesHeld(workspace))),
      ...(request.publishAt ? { publishAt: request.publishAt.toISOString() } : {}),
    }
  }

  /** Story 676: the pages a workspace's merge would touch, and their types. */
  async function pagesHeld(
    workspace: Workspace,
  ): Promise<Pick<WorkspaceApprovalAbout, 'pages' | 'contentTypeKeys'>> {
    const pages = new Map<string, string>()
    const types = new Set<string>()
    try {
      const plan = await options.preview(workspace)
      const coverage = await workspaceCoverage(db, workspace, plan)
      for (const item of [...coverage.workflows.flatMap((w) => w.items), ...coverage.uncovered])
        if (item.kind === 'page') pages.set(item.key, item.name)
      const typeOf = new Map(
        plan.pages.map(({ page }) => [normaliseUuid(page.key), page.contentTypeKey]),
      )
      for (const key of pages.keys()) {
        const known = typeOf.get(key)
        const found =
          known ??
          (
            await db.q
              .selectFrom('node as n')
              .innerJoin('content as c', 'c.node_id', 'n.id')
              .innerJoin('node as tn', 'tn.id', 'c.content_type_id')
              .select('tn.unique_id')
              .where('n.unique_id', '=', key)
              .executeTakeFirst()
          )?.unique_id
        if (found) types.add(normaliseUuid(String(found)))
      }
    } catch {
      // Its merge cannot be read here: the event still names the workspace and its workflows.
    }
    return { pages: [...pages].map(([key, name]) => ({ key, name })), contentTypeKeys: [...types] }
  }

  /** Story 676: one step of a workspace's request, as its approval webhook. */
  async function announce(
    alias: WorkspaceApprovalEvent,
    about: WorkspaceApprovalAbout,
    step: {
      workflow?: SchemaWorkflow
      stage?: string
      by?: { id: string; name: string }
      heldBy?: WorkspaceApprovalFacts['heldBy']
      outcome?: WorkspaceApprovalFacts['outcome']
    } = {},
    tx: Db = db,
  ): Promise<void> {
    const stage = step.stage ? step.workflow?.stages.find((s) => s.alias === step.stage) : undefined
    await recordWorkspaceApproval(tx, alias, about, {
      ...(step.workflow
        ? { workflow: { alias: step.workflow.alias, name: step.workflow.name } }
        : {}),
      ...(stage
        ? {
            stage: { alias: stage.alias, name: stage.name ?? stage.alias, groups: stage.approvers },
          }
        : {}),
      ...(step.by ? { by: { key: step.by.id, name: step.by.name } } : {}),
      ...(step.heldBy ? { heldBy: step.heldBy } : {}),
      ...(step.outcome ? { outcome: step.outcome } : {}),
    })
    options.nudge?.()
  }

  /** Story 676: each stage now waiting in a workflow's part that was not before. */
  async function announceReached(
    about: WorkspaceApprovalAbout,
    parts: readonly RequestView[],
    before: ReadonlyMap<string, ReadonlySet<string>> = new Map(),
  ): Promise<void> {
    for (const part of parts) {
      if (part.state !== 'waiting') continue
      for (const stage of part.stages)
        if (stage.state === 'waiting' && !before.get(part.key)?.has(stage.alias))
          await announce('Crombolo.ApprovalStageReached', about, {
            workflow: part.workflow,
            stage: stage.alias,
          })
    }
  }

  /** The stages waiting in each part, by its key. */
  const waitingIn = (parts: readonly RequestView[]) =>
    new Map(
      parts.map((p) => [
        p.key,
        new Set(p.stages.filter((s) => s.state === 'waiting').map((s) => s.alias)),
      ]),
    )

  const worksIn = (workspace: Workspace, principal: Principal) =>
    isWorkspaceMember(workspace, principal.id, principal.groupKeys ?? [])

  /** Story 787: the time of a request approved and waiting, once it has passed. */
  const passedOf = (request: WorkspaceRequest): Date | null =>
    request.passedAt ??
    (request.state === 'approved' && request.publishAt && request.publishAt.getTime() <= Date.now()
      ? request.publishAt
      : null)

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
    const marks = await new WorkspaceMarkRepository(db).forWorkspace(request.workspaceId)
    const people = await names([
      request.sentBy,
      ...(request.heldBy ? [request.heldBy] : []),
      ...parts.flatMap((p) => p.history.flatMap((h) => (h.userKey ? [h.userKey] : []))),
      ...marks.map((m) => m.markedBy),
    ])
    const person = (key: string) => ({ key, name: people.get(normaliseUuid(key)) ?? key })
    const waiting = request.state === 'waiting'
    const approved = request.state === 'approved' && found?.state === 'open'
    const passed = passedOf(request)
    const goLive = approved ? found.goLive : undefined
    const decides = waiting && parts.some((p) => p.can.approve.length + p.can.sendBack.length > 0)
    const sender = normaliseUuid(principal.id) === request.sentBy
    const nowLive =
      (waiting || approved) && found?.nowLive
        ? nowLivePages(found, await options.preview(found)).map((p) => p.name)
        : []
    return {
      key: request.key,
      workspace: { key: found?.key ?? '', name: found?.name ?? '' },
      state: request.state === 'merged' ? 'published' : request.state,
      sentBy: person(request.sentBy),
      sentAt: request.sentAt.toISOString(),
      note: request.note,
      publishAt: goLive
        ? goLive.at.toISOString()
        : passed
          ? null
          : (request.publishAt?.toISOString() ?? null),
      ...((waiting || approved) && found?.until ? { until: found.until.at.toISOString() } : {}),
      outcome: request.outcome,
      changeKey: request.changeKey,
      finishedAt: request.finishedAt?.toISOString() ?? null,
      heldBy: request.heldBy ? person(request.heldBy) : null,
      approvedAt: request.approvedAt?.toISOString() ?? null,
      ...(nowLive.length > 0 ? { nowLive } : {}),
      passedAt: goLive ? null : (passed?.toISOString() ?? null),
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
        withdraw: (waiting || approved) && sender,
        decide: decides,
        publishWithoutApproval:
          waiting &&
          !found?.release &&
          principal.isAdmin &&
          (await withoutApprovalRefused(db, principal, options.withoutApproval?.() === true)) ===
            undefined,
        publish:
          approved && !found?.release && (await options.mayMerge?.(principal, found)) === true,
        reopen: approved && !principal.ci && worksIn(found, principal),
      },
      marks: ofItems(marks).map((m) => {
        const workflow = parts.find((p) => p.workflow.alias === m.workflow)?.workflow
        const stage = workflow?.stages.find((st) => st.alias === m.stage)
        return {
          workflow: { alias: m.workflow, name: workflow?.name ?? m.workflow },
          stage: { alias: m.stage, name: stage?.name ?? m.stage },
          item: { kind: m.itemKind, key: m.itemKey, name: m.itemName },
          mark: m.mark,
          note: m.note,
          by: person(m.markedBy),
          at: m.markedAt.toISOString(),
        }
      }),
    }
  }

  const ofItems = (marks: readonly WorkspaceMark[]) => marks.filter((m) => m.itemKind !== LOSS_MARK)

  /**
   * Story 842: what a request must have accepted, as it stands now: all its publish loses, but for
   * the pages deleted under a workflow asked, which that workflow's approval decides.
   */
  async function weigh(
    workspace: Workspace,
    coverage: WorkspaceCoverage,
    asked: Iterable<string>,
  ): Promise<{ all: WeighedLoss[]; listed: WeighedLoss[]; deleted: ReadonlySet<string> }> {
    const all = (await options.losses?.(workspace)) ?? []
    const deleted = deletedUnder(coverage, new Set(asked))
    return { all, listed: all.filter((l) => !l.deletes || !deleted.has(l.deletes)), deleted }
  }

  /** The workflows of a request's parts that decide what they cover: all but those skipped. */
  const askedOf = (parts: readonly RequestView[]) =>
    parts.filter((p) => p.state !== 'skipped').map((p) => p.workflow.alias)

  /** What a request must have accepted, with who has, read by one person. */
  async function statesOf(
    request: Pick<WorkspaceRequest, 'sentBy' | 'sentAt' | 'accepted'>,
    listed: readonly WeighedLoss[],
    marks: readonly WorkspaceMark[],
    mine: (mark: WorkspaceMark) => boolean = () => false,
  ): Promise<LossShown[]> {
    if (listed.length === 0) return []
    const people = await names([request.sentBy, ...marks.map((m) => m.markedBy)])
    const person = (key: string) => ({ key, name: people.get(normaliseUuid(key)) ?? key })
    return lossStates(listed, {
      marks,
      accepted: request.accepted,
      sent: { by: person(request.sentBy), at: request.sentAt.toISOString() },
      person,
      mine,
    })
  }

  /** Story 697: where its approvals stand, its items as its merge has them now. */
  async function standing(
    principal: Principal,
    request: WorkspaceRequest,
    workspace: Workspace,
  ): Promise<WorkspaceStanding> {
    const parts = await engine().ofWorkspace(principal, request.id)
    const marks = await new WorkspaceMarkRepository(db).forWorkspace(workspace.id)
    const people = await names(peopleOf(parts, marks))
    let coverage: WorkspaceCoverage | undefined
    try {
      coverage = await workspaceCoverage(db, workspace, await options.preview(workspace))
    } catch {
      // Its merge cannot be read now: the stages still show, without the items.
    }
    const every = coverage
      ? [...coverage.workflows.flatMap((w) => w.items), ...coverage.uncovered]
      : []
    const places =
      every.length > 0
        ? ((await options.places?.(workspace, [...new Set(every.map((i) => i.key))])) ?? new Map())
        : new Map<string, string[]>()
    const toAccept =
      coverage && workspace.state === 'open'
        ? await statesOf(request, (await weigh(workspace, coverage, askedOf(parts))).listed, marks)
        : []
    return standingOf({
      parts,
      marks: ofItems(marks),
      coverage,
      toAccept,
      places,
      person: (key) => ({ key, name: people.get(normaliseUuid(key)) ?? key }),
    })
  }

  /** The stages of a workflow's part this person may decide now: theirs to mark. */
  const decidable = (part: RequestView) => (part.state === 'waiting' ? part.can.sendBack : [])

  const readerOf = (principal: Principal) => ({
    key: principal.id,
    groupKeys: principal.groupKeys ?? [],
  })

  /**
   * Story 666: whether this person reads a request: they decide it now or did, sent it, work
   * in its workspace, or are an administrator.
   */
  async function mayRead(
    principal: Principal,
    request: WorkspaceRequest,
    workspace: Workspace | undefined,
    parts?: readonly RequestView[],
  ): Promise<boolean> {
    const me = normaliseUuid(principal.id)
    if (principal.isAdmin || request.sentBy === me) return true
    if (workspace && isWorkspaceMember(workspace, principal.id, principal.groupKeys ?? []))
      return true
    const all = parts ?? (await engine().ofWorkspace(principal, request.id))
    return all.some(
      (p) =>
        decidable(p).length > 0 ||
        p.history.some((h) => h.kind !== 'sent' && h.userKey && normaliseUuid(h.userKey) === me),
    )
  }

  /** Story 666: the marks standing at these stages of a workflow, newest last. */
  const marksAt = (marks: readonly WorkspaceMark[], workflow: string, stages: readonly string[]) =>
    marks.filter((m) => m.workflow === workflow && stages.includes(m.stage))

  /** Story 666: the items rejected, on the item as it is now, among these marks. */
  const rejectedNow = (marks: readonly WorkspaceMark[], coverage: WorkspaceCoverage) => {
    const now = new Map(
      [...coverage.workflows.flatMap((w) => w.items), ...coverage.uncovered].map((i) => [
        `${i.kind}:${i.key}`,
        i,
      ]),
    )
    return new Set(
      marks
        .filter((m) => m.mark === 'rejected' && isMarked(m, now.get(`${m.itemKind}:${m.itemKey}`)))
        .map((m) => `${m.itemKind}:${m.itemKey}`),
    )
  }

  /**
   * Story 666: a rejection at a stage refuses its approval, whoever made it; each part with
   * the stage approved, or the first this person may approve. Story 842: so does anything its
   * publish loses that nobody has accepted as it is now; what `accept` names is accepted first.
   */
  async function refuseUndecided(
    principal: Principal,
    request: WorkspaceRequest,
    workspace: Workspace,
    parts: readonly RequestView[],
    approving: ReadonlyArray<readonly [RequestView, string | undefined]>,
    asked: {
      accept?: readonly string[] | undefined
      /** Each thing as it was shown (`<id>@p12.m0.u0.l0`), refused where more goes with it now. */
      shown?: readonly string[] | undefined
      /** Story 925: keeps how much goes with each deletion approved. */
      keep?: boolean
    } = {},
  ): Promise<void> {
    const { accept = [], shown = accept } = asked
    const stages = approving.map(
      ([part, stage]) => [part.workflow.alias, stage ?? part.can.approve[0] ?? ''] as const,
    )
    const coverage = await workspaceCoverage(db, workspace, await options.preview(workspace))
    const { all: losses, listed, deleted } = await weigh(workspace, coverage, askedOf(parts))
    const asShown = (loss: WeighedLoss) => shown.filter((a) => a.startsWith(`${loss.id}@`))
    const grown = losses.find((l) => asShown(l).length > 0 && !acceptedWith(l, asShown(l)))
    if (grown) {
      const approved = grown.deletes !== undefined && deleted.has(grown.deletes)
      throw new ApprovalRefused(notAsShownWords(grown, approved ? 'Approve' : 'Accept'), 409)
    }
    if (accept.length > 0) {
      const names = (loss: WeighedLoss, a: string) =>
        a === loss.id || a === loss.kind || a.startsWith(`${loss.id}@`)
      const named = listed.filter((l) => accept.some((a) => names(l, a)))
      // A deletion shown that is no longer one takes nothing.
      const none = accept.find(
        (a) => !losses.some((l) => names(l, a)) && !(a.startsWith(PAGE_DELETED) && a.includes('@')),
      )
      if (none !== undefined)
        throw new RequestRefused(`Nothing called "${none}" is to be accepted.`, 404)
      await markLosses(principal, request, workspace, named, stages, 'accepted', null)
    }
    const all = await new WorkspaceMarkRepository(db).forWorkspace(workspace.id)
    const at = (m: WorkspaceMark) =>
      stages.some(([workflow, stage]) => m.workflow === workflow && m.stage === stage)
    const states = await statesOf(request, listed, all, at)
    const rejected =
      rejectedNow(ofItems(all).filter(at), coverage).size +
      states.filter((l) => l.mine === 'rejected').length
    if (rejected > 0) throw new ApprovalRefused(rejectedWords(rejected), 409)
    const left = states.filter((l) => !l.accepted)
    if (left.length > 0)
      throw new RequestRefused(toAcceptWords(left.length), 409, left.map(acceptLine))
    if (!asked.keep) return
    const marks = new WorkspaceMarkRepository(db)
    for (const [workflow, stage] of stages) {
      const decides = deletedUnder(coverage, new Set([workflow]))
      for (const loss of losses) {
        if (!loss.deletes || !decides.has(loss.deletes)) continue
        const [as] = asShown(loss)
        await marks.set(
          {
            workspaceId: workspace.id,
            workflow,
            stage,
            itemKind: LOSS_MARK,
            itemKey: lossKey(loss.id),
          },
          {
            itemName: loss.title,
            mark: 'accepted',
            note: null,
            version: as ? as.slice(loss.id.length + 1) : loss.version,
            requestId: request.id,
            markedBy: principal.id,
          },
        )
      }
    }
  }

  /** Story 849: what a mark keeps of a rejection's note, which is a comment in its thread. */
  async function saidOf(
    principal: Principal,
    workspace: Workspace,
    item: ThreadItem,
    mark: 'accepted' | 'rejected' | null,
    note: string | null,
    version: string,
  ): Promise<{ note: string | null; commentId?: string | null }> {
    if (mark !== 'rejected') return { note: null }
    try {
      return (
        (await options.comments?.()?.rejected(principal, workspace, item, note, version)) ?? {
          note,
        }
      )
    } catch (error) {
      if (error instanceof CommentRefused) throw new ApprovalRefused(error.message, error.status)
      throw error
    }
  }

  /**
   * Story 849: an item's thread closed as it is accepted, unless `stands` finds a rejection of it
   * as it is now; and as a rejection is taken off, once there is no other.
   */
  async function settledOf(
    principal: Principal,
    workspace: Workspace,
    item: ThreadItem,
    mark: 'accepted' | 'rejected' | null,
    stands: (marks: readonly WorkspaceMark[]) => boolean,
  ): Promise<void> {
    if (mark === 'rejected') return
    const marks = (await new WorkspaceMarkRepository(db).forWorkspace(workspace.id)).filter(
      (m) => m.itemKind === item.kind && m.itemKey === item.key,
    )
    const left = mark === 'accepted' ? stands(marks) : marks.some((m) => m.mark === 'rejected')
    if (!left) await options.comments?.()?.settled(principal, workspace, item)
  }

  /** Story 842: losses marked at these stages, or their marks taken away. */
  async function markLosses(
    principal: Principal,
    request: WorkspaceRequest,
    workspace: Workspace,
    losses: readonly WeighedLoss[],
    stages: ReadonlyArray<readonly [workflow: string, stage: string]>,
    mark: 'accepted' | 'rejected' | null,
    note: string | null,
  ): Promise<void> {
    const marks = new WorkspaceMarkRepository(db)
    for (const loss of losses) {
      const item = { kind: LOSS_MARK, key: lossKey(loss.id), name: loss.title }
      const said = await saidOf(principal, workspace, item, mark, note, loss.version)
      for (const [workflow, stage] of stages)
        await marks.set(
          {
            workspaceId: workspace.id,
            workflow,
            stage,
            itemKind: LOSS_MARK,
            itemKey: lossKey(loss.id),
          },
          mark
            ? {
                itemName: loss.title,
                mark,
                ...said,
                version: loss.version,
                requestId: request.id,
                markedBy: principal.id,
              }
            : null,
        )
      await settledOf(principal, workspace, item, mark, (standing) => {
        const [now] = lossStates([loss], {
          marks: standing,
          accepted: [],
          sent: { by: { key: '', name: '' }, at: '' },
          person: (key) => ({ key, name: key }),
        })
        return now?.rejected !== null
      })
      await audit(
        principal,
        MARKED[mark ?? 'none'].action,
        workspace,
        `${MARKED[mark ?? 'none'].says} "${loss.title}"${mark && loss.loses ? `: ${loss.loses}` : ''}${note ? `: ${note}` : ''}`,
      )
    }
  }

  /** Story 666: a waiting request as its approvers decide it, each workflow's items grouped. */
  async function inFull(
    principal: Principal,
    request: WorkspaceRequest,
    workspace: Workspace,
  ): Promise<WorkspaceRequestInFull> {
    const parts = await engine().ofWorkspace(principal, request.id)
    if (!(await mayRead(principal, request, workspace, parts)))
      throw new ApprovalRefused(SAID.mayNotSee, 403)
    const shown = await view(principal, request, workspace)
    if (!requestOpen(request) || workspace.state !== 'open')
      return {
        ...shown,
        groups: [],
        uncovered: [],
        toAccept: [],
        stillToAccept: 0,
        rejected: 0,
        mayLook: false,
      }
    const coverage = await workspaceCoverage(db, workspace, await options.preview(workspace))
    const marks = await new WorkspaceMarkRepository(db).forWorkspace(workspace.id)
    const people = await names(marks.map((m) => m.markedBy))
    const every = [...coverage.workflows.flatMap((w) => w.items), ...coverage.uncovered]
    const places =
      (await options.places?.(workspace, [...new Set(every.map((i) => i.key))])) ?? new Map()
    const asked = new Set(parts.map((p) => p.workflow.alias))
    const row = (item: CoveredItem, mine: readonly WorkspaceMark[]): RequestItem => {
      const standing = mine
        .filter((m) => m.itemKind === item.kind && m.itemKey === item.key)
        .sort((a, b) => a.markedAt.getTime() - b.markedAt.getTime())
        .at(-1)
      const { versionBefore: _before, ...shown } = item
      return {
        ...shown,
        where: places.get(item.key) ?? [],
        mark: standing
          ? {
              mark: standing.mark,
              note: standing.note,
              by: {
                key: standing.markedBy,
                name: people.get(normaliseUuid(standing.markedBy)) ?? standing.markedBy,
              },
              at: standing.markedAt.toISOString(),
              changedSince: !isMarked(standing, item),
            }
          : null,
      }
    }
    const byOthers = (item: CoveredItem, workflow: string): Pick<RequestItem, 'marked'> => {
      const found = marks
        .filter(
          (m) =>
            m.workflow === workflow &&
            m.itemKind === item.kind &&
            m.itemKey === item.key &&
            isMarked(m, item),
        )
        .sort((a, b) => b.markedAt.getTime() - a.markedAt.getTime())
      const last = found.find((m) => m.mark === 'rejected') ?? found[0]
      if (!last) return {}
      const key = last.markedBy
      return {
        marked: { mark: last.mark, by: { key, name: people.get(normaliseUuid(key)) ?? key } },
      }
    }
    const { all: losses, listed, deleted } = await weigh(workspace, coverage, askedOf(parts))
    const goesOf = (item: CoveredItem): Pick<RequestItem, 'goes'> => {
      const loss = losses.find((l) => l.deletes === item.key && deleted.has(item.key))
      return loss ? { goes: shownLoss(loss) } : {}
    }
    let rejected = 0
    const groups = parts.map((part) => {
      const stages = decidable(part)
      const mine = marksAt(marks, part.workflow.alias, stages)
      const covered =
        coverage.workflows.find((w) => w.workflow.alias === part.workflow.alias)?.items ?? []
      rejected += rejectedNow(mine, coverage).size
      return {
        key: part.key,
        workflow: { alias: part.workflow.alias, name: part.workflow.name },
        mine: stages.length > 0,
        items: covered.map((item) => ({
          ...row(item, mine),
          ...goesOf(item),
          ...(stages.length > 0 ? {} : byOthers(item, part.workflow.alias)),
        })),
      }
    })
    const onlyOthers = new Set(
      coverage.workflows
        .filter((w) => !asked.has(w.workflow.alias))
        .flatMap((w) => w.items.map((i) => i.key)),
    )
    const coveredHere = new Set(
      coverage.workflows
        .filter((w) => asked.has(w.workflow.alias))
        .flatMap((w) => w.items.map((i) => i.key)),
    )
    const uncovered = [
      ...coverage.uncovered,
      ...every.filter((i) => onlyOthers.has(i.key) && !coveredHere.has(i.key)),
    ].filter((item, at, all) => all.findIndex((o) => o.key === item.key) === at)
    const lost = await new WorkspaceFileRepository(db).lostIn(workspace.id)
    const toAccept = await statesOf(request, listed, marks, (m) =>
      parts.some((p) => p.workflow.alias === m.workflow && decidable(p).includes(m.stage)),
    )
    return {
      ...shown,
      groups,
      uncovered: uncovered.map((item) => row(item, [])),
      toAccept,
      stillToAccept: toAccept.filter((l) => !l.accepted).length,
      rejected: rejected + toAccept.filter((l) => l.mine === 'rejected').length,
      mayLook: true,
      ...(lost.length > 0 ? { lost: lost.map((error) => error.message) } : {}),
    }
  }

  /**
   * Story 705: `then` on `tx`, under the workspace request's row, taken before any part's.
   * Undefined when it no longer waits, or when every part is done and the merge belongs to
   * the decision that approved the last one; `merging` is that decision.
   */
  const underLock = <T>(
    requestId: number,
    then: (tx: Db) => Promise<T>,
    merging = false,
  ): Promise<T | undefined> =>
    db.transaction(async (tx) => {
      const locked = await records(tx).locked(requestId)
      if (locked?.state !== 'waiting') return undefined
      const parts = await new ApprovalRepository(tx).ofWorkspaceRequest(requestId)
      if (!merging && parts.length > 0 && parts.every((p) => PART_DONE.has(p.state)))
        return undefined
      return then(tx)
    })

  /** Story 790: the open release a workspace is in, read now. */
  const releaseOf = async (workspaceId: number, tx: Db = db) =>
    (await new WorkspaceReleaseRepository(tx).openFor([workspaceId])).get(workspaceId)

  const waitingOf = async (workspace: Workspace): Promise<WorkspaceRequest> => {
    const request = await records().openFor(workspace.id)
    if (request?.state !== 'waiting')
      throw new ApprovalRefused(request ? SAID.approved : SAID.notWaiting, 409)
    return request
  }

  /**
   * Story 787: `then` on `tx`, under the row of a request approved and waiting. Undefined when
   * it no longer is: merged, withdrawn or opened again meanwhile.
   */
  const underApproved = <T>(
    request: WorkspaceRequest,
    then: (tx: Db) => Promise<T>,
  ): Promise<T | undefined> =>
    db.transaction(async (tx) => {
      if ((await records(tx).locked(request.id))?.state !== 'approved') return undefined
      if ((await new WorkspaceRepository(tx).byId(request.workspaceId))?.state !== 'open')
        return undefined
      return then(tx)
    })

  /** Story 787: a request approved and waiting ends unmerged, its approvals with it. */
  const endApproved = async (
    principal: Principal,
    request: WorkspaceRequest,
    workspace: Workspace,
    outcome: string | null,
  ): Promise<void> => {
    // Story 790: its time is its release's, which goes on without it only once it is taken out.
    if (workspace.release && workspace.goLive) throw new ApprovalRefused(SAID.inRelease, 409)
    const about = await aboutOf(principal, request, workspace)
    if (workspace.goLive && options.mayTakeOff && !(await options.mayTakeOff(principal, workspace)))
      throw new ApprovalRefused(SAID.mayNotTakeOff, 403)
    const done = await underApproved(request, async (tx) => {
      const now = (await new WorkspaceGoLiveRepository(tx).locked(workspace.id)).goLive
      if (now && !workspace.goLive) throw new ApprovalRefused(SAID.inRelease, 409)
      await records(tx).finish(request.id, 'withdrawn', outcome)
      await takeOff(tx, workspace, principal)
      await new ApprovalNoticeRepository(tx).noLongerReady(workspace.key)
      return true
    })
    if (!done) throw new ApprovalRefused(SAID.decided, 409)
    await announce('Crombolo.ApprovalWithdrawn', about, { by: principal })
  }

  /** Who approved each workflow, from its history: for the change the merge makes. */
  const approvalsOf = async (request: WorkspaceRequest, principal: Principal) => {
    const parts = await engine().ofWorkspace(principal, request.id)
    const people = await names(parts.flatMap((p) => p.history.flatMap((h) => h.userKey ?? [])))
    const person = (key: string) => ({ key, name: people.get(normaliseUuid(key)) ?? key })
    return parts.map((part) => {
      const skipped = part.history.find((h) => h.kind === 'skipped' && h.userKey)
      const passed = part.history.find((h) => h.kind === 'not-approved' && h.userKey)
      return {
        workflow: part.workflow.name,
        approvedBy: [
          ...new Set(
            part.history.flatMap((h) => (h.kind === 'approved' && h.userKey ? [h.userKey] : [])),
          ),
        ].map(person),
        ...(part.state === 'skipped' && skipped?.userKey
          ? { skippedBy: person(skipped.userKey) }
          : {}),
        ...(part.state === 'not-approved' && passed?.userKey
          ? { notApproved: { by: person(passed.userKey), reason: passed.comment ?? '' } }
          : {}),
      }
    })
  }

  /**
   * Sent back whole to whoever works in it, saying why. Story 705: under its lock; false,
   * with nothing done, when it was decided meanwhile. `merging`: its own merge sends it back.
   */
  const sendBackWhole = async (
    request: WorkspaceRequest,
    workspace: Workspace,
    by: Principal | undefined,
    outcome: string,
    partsComment: string,
    said: {
      about: WorkspaceApprovalAbout
      workflow?: SchemaWorkflow
      stage?: string
      merging?: boolean
    },
  ): Promise<boolean> => {
    const done = await underLock(
      request.id,
      async (tx) => {
        await records(tx).finish(request.id, 'sent-back', outcome)
        await engine().endWorkspace(
          request.id,
          { state: 'withdrawn', userKey: by?.id ?? null, comment: partsComment },
          tx,
        )
        return true
      },
      said.merging,
    )
    if (!done) return false
    await announce('Crombolo.ApprovalSentBack', said.about, {
      ...(said.workflow ? { workflow: said.workflow } : {}),
      ...(said.stage ? { stage: said.stage } : {}),
      ...(by ? { by } : {}),
    })
    await audit(by, 'Sent back', workspace, outcome)
    return true
  }

  /** "Editorial" (Eve), "Legal" (skipped by Sam): who let it through each workflow. */
  const throughWords = (approvals: Awaited<ReturnType<typeof approvalsOf>>) =>
    approvals
      .map((a) =>
        a.skippedBy
          ? `"${a.workflow}" (skipped by ${a.skippedBy.name})`
          : a.notApproved
            ? `"${a.workflow}" (not approved, by ${a.notApproved.by.name})`
            : `"${a.workflow}" (${a.approvedBy.map((b) => b.name).join(', ')})`,
      )
      .join(', ')

  /**
   * Its merge made, on the merge's own transaction (story 788): the change says who approved, the
   * request ends and it is announced, all of it or none.
   */
  const recordingIt =
    (
      principal: Principal,
      request: WorkspaceRequest,
      workspace: Workspace,
      /** None where the publish records them itself, with others'. */
      approvals: Awaited<ReturnType<typeof approvalsOf>> | undefined,
      about: WorkspaceApprovalAbout,
    ) =>
    async (tx: Db, change: { id: string; key: string }): Promise<void> => {
      if (approvals) await new ChangeRepository(tx).setApprovals(change.id, approvals)
      await records(tx).finish(request.id, 'merged', null, change.key)
      await new ApprovalNoticeRepository(tx).noLongerReady(workspace.key)
      await announce(
        'Crombolo.ApprovalFinished',
        about,
        { by: principal, outcome: 'published' },
        tx,
      )
    }

  /**
   * Why an approval no longer stands for what would be merged: it ended, or (story 788) the
   * workspace is not what was approved.
   */
  const noLongerApproved = async (
    tx: Db,
    request: WorkspaceRequest,
  ): Promise<string | undefined> => {
    if ((await records(tx).locked(request.id))?.state !== 'approved') return SAID.notApproved
    return request.approvedHolds &&
      (await workspaceHolds(tx, request.workspaceId)) !== request.approvedHolds
      ? SAID.changedSince
      : undefined
  }

  const mergeAudited = async (
    principal: Principal,
    workspace: Workspace,
    sender: Principal,
    approvals: Awaited<ReturnType<typeof approvalsOf>>,
  ): Promise<void> => {
    options.nudge?.()
    const allSkipped = approvals.every((a) => a.skippedBy)
    await audit(
      principal,
      allSkipped ? 'Published' : 'Published on approval',
      workspace,
      `Published "${workspace.name}", sent by ${sender.name}, ${allSkipped ? 'through' : 'approved through'} ${throughWords(approvals)}`,
    )
  }

  /** Story 788: its time taken off, on the transaction that ends what it waited on. */
  const takeOff = async (tx: Db, workspace: Workspace, principal: Principal): Promise<void> => {
    if (!(await new WorkspaceGoLiveRepository(tx).clear(workspace.id))) return
    await new ApprovalNoticeRepository(tx).goLiveSettled(workspace.key)
    if (workspace.goLive)
      await new WorkspaceRepository(tx).announceGoLive(
        workspace.id,
        WORKSPACE_UNSCHEDULED,
        { at: workspace.goLive.at.toISOString() },
        principal.id,
      )
  }

  /** Story 842: what its approvers accepted, and the pages they let go, kept with a request approved. */
  async function keepAccepted(
    principal: Principal,
    asked: WorkspaceRequest,
    workspace: Workspace,
  ): Promise<void> {
    const request = (await records().byId(asked.id)) ?? asked
    const parts = await engine().ofWorkspace(principal, request.id)
    const coverage = await workspaceCoverage(db, workspace, await options.preview(workspace))
    const { all, deleted } = await weigh(workspace, coverage, askedOf(parts))
    if (all.length === 0) return
    const marks = await new WorkspaceMarkRepository(db).forWorkspace(workspace.id)
    await records().setAccepted(
      request.id,
      agreedByAll(all, request.accepted, marks, deleted, request.id),
    )
  }

  /**
   * Its last approval given: merged; scheduled as its sender for the time it was sent with (story
   * 788); or, story 787, approved and waiting where it is held or its time has passed, with its
   * sender and whoever held it told.
   */
  async function approvedWhole(
    principal: Principal,
    asked: WorkspaceRequest,
    workspace: Workspace,
    about?: WorkspaceApprovalAbout,
  ): Promise<void> {
    await keepAccepted(principal, asked, workspace)
    const request = (await records().byId(asked.id)) ?? asked
    // Story 790: one in a release waits for the rest of it, whatever time it was sent with.
    const release = await releaseOf(workspace.id)
    const passed =
      !release && request.publishAt && request.publishAt.getTime() <= Date.now()
        ? request.publishAt
        : null
    const timed = request.heldBy || passed || release ? null : request.publishAt
    const until = (await workspaces.byId(workspace.id))?.until
    // Story 1117: asked for another, or none, by whoever publishes it.
    const untilPassed = !release && until !== undefined && until.at.getTime() <= Date.now()
    if (!request.heldBy && !passed && !timed && !release && !untilPassed)
      return mergeApproved(principal, request, workspace, about)
    const { publishAt, ...said } = about ?? (await aboutOf(principal, request, workspace))
    const done = await underLock(
      request.id,
      async (tx) => {
        if (timed) {
          await new WorkspaceGoLiveRepository(tx).locked(workspace.id)
          if (await releaseOf(workspace.id, tx)) return 'released' as const
        }
        if (release && request.publishAt) await records(tx).dropTime(request.id)
        await records(tx).approve(request, passed, timed !== null)
        if (timed) {
          await new WorkspaceGoLiveRepository(tx).set(workspace.id, {
            main: await mainThen(tx, await touchesIn(tx, workspace)),
            at: timed,
            by: request.sentBy,
            holds: (await records(tx).byId(request.id))?.approvedHolds ?? '',
            accepted: request.accepted,
            tried: false,
            until,
          })
          await new WorkspaceRepository(tx).announceGoLive(
            workspace.id,
            WORKSPACE_SCHEDULED,
            { at: timed.toISOString() },
            request.sentBy,
          )
        }
        return true
      },
      true,
    )
    if (!done) return
    if (done === 'released') return approvedWhole(principal, asked, workspace, about)
    if (timed) {
      options.nudge?.()
      await audit(
        principal,
        'Approved',
        workspace,
        `"${workspace.name}" is approved through ${throughWords(await approvalsOf(request, principal))} and scheduled for ${describeTime(timed)}`,
      )
      await options.scheduled?.(workspace.id)
      return
    }
    const holder = request.heldBy
      ? { key: request.heldBy, name: (await names([request.heldBy])).get(request.heldBy) ?? '' }
      : undefined
    await announce(
      APPROVAL_READY,
      { ...said, ...(publishAt && !passed && !release ? { publishAt } : {}) },
      { by: principal, ...(holder ? { heldBy: holder } : {}) },
    )
    const through = throughWords(await approvalsOf(request, principal))
    await audit(
      principal,
      'Approved',
      workspace,
      `"${workspace.name}" is approved through ${through} and waits to be published${release ? ` with the release "${release.name}"` : ''}${holder ? `, held by ${holder.name}` : ''}${passed ? `; its time, ${describeTime(passed)}, had passed` : ''}${untilPassed ? `; its time to unpublish, ${describeTime(until.at)}, had passed` : ''}`,
    )
    await options.tellReady?.({
      workspace: { key: workspace.key, name: workspace.name },
      workflows: said.workflows.map((w) => w.name),
      to: [request.sentBy, ...(request.heldBy ? [request.heldBy] : [])],
      by: { key: normaliseUuid(principal.id), name: principal.name },
    })
  }

  /** Story 787: a request's workflows as they approved it, and those its sender skipped. */
  const approvedWith = async (request: WorkspaceRequest, principal: Principal) => {
    const parts = await engine().ofWorkspace(principal, request.id)
    return {
      approvedBy: parts.map((p): StoredWorkflow => ({ workflow: p.workflow, version: '' })),
      skipped: parts.filter((p) => PASSED_BY.has(p.state)).map((p) => p.workflow.alias),
    }
  }

  /**
   * The last approval: the merge rehearsed again against Main as it is now, then made as
   * its sender. A new conflict or finding sends it back, naming it.
   */
  async function mergeApproved(
    principal: Principal,
    request: WorkspaceRequest,
    workspace: Workspace,
    about?: WorkspaceApprovalAbout,
  ): Promise<void> {
    const said = { about: about ?? (await aboutOf(principal, request, workspace)), merging: true }
    const sender = await senderOf(request.sentBy)
    if (!sender) {
      await sendBackWhole(
        request,
        workspace,
        principal,
        'Approved, but whoever sent it can no longer publish it.',
        'approved, but whoever sent it can no longer publish it',
        said,
      )
      return
    }
    const approvals = await approvalsOf(request, principal)
    const through = throughWords(approvals)
    // Story 971: by the workflows that approved it, whatever they say since.
    const { approvedBy, skipped } = await approvedWith(request, principal)
    const merged = await options.merge(workspace, sender, {
      accepted: request.accepted,
      told: null,
      approvals: through,
      skipped,
      approvedBy,
      closing: recordingIt(principal, request, workspace, approvals, said.about),
    })
    // Story 705: merged by another meanwhile (an administrator's, of one that never merged).
    if (!merged.ok && (await workspaces.byId(workspace.id))?.state === 'merged') return
    // Story 790: put in a release as this was approved, it waits with it.
    if (!merged.ok && (await releaseOf(workspace.id)))
      return approvedWhole(principal, request, workspace, about)
    if (!merged.ok && merged.refusals.length > 0) {
      await sendBackWhole(
        request,
        workspace,
        principal,
        `Approved, but ${sender.name} can no longer make all of its changes: ${merged.refusals.join(' ')}`,
        `approved, but ${sender.name} can no longer make all of its changes`,
        said,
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
        said,
      )
      return
    }
    await mergeAudited(principal, workspace, sender, approvals)
    await options.published?.()
  }

  /**
   * Story 789: the last approval publishes it, or gives it its time: refused before it is given
   * where that is in the way of another scheduled one, unless told to go ahead.
   */
  async function askOfScheduled(
    principal: Principal,
    request: WorkspaceRequest,
    workspace: Workspace,
    parts: readonly RequestView[],
    deciding: readonly RequestView[],
  ): Promise<void> {
    if (mainWriter()?.goesAhead !== false || request.heldBy || workspace.release) return
    const last = parts.every((p) => {
      if (p.state === 'approved' || p.state === 'skipped') return true
      const left = p.stages.filter((s) => s.state === 'waiting' || s.state === 'pending')
      const [stage] = left
      return (
        deciding.includes(p) &&
        left.length === 1 &&
        stage !== undefined &&
        stage.approvals + 1 >= stage.needed
      )
    })
    if (!last || !(await anythingScheduled(db))) return
    const at = request.publishAt
    if (at && at.getTime() <= Date.now()) return
    if (at) return options.clashesAt?.(workspace, at, principal)
    const sender = await senderOf(request.sentBy)
    if (!sender) return
    const skipped = parts.filter((p) => p.state === 'skipped').map((p) => p.workflow.alias)
    const losses = (await options.losses?.(workspace)) ?? []
    await options.rehearse(
      workspace,
      sender,
      [...request.accepted, ...losses.map((l) => l.id)],
      skipped,
    )
  }

  /** What sending a workspace meets before anything is written, refused as sending is. */
  async function sendable(
    principal: Principal,
    workspace: Workspace,
    asked: SendAsked,
    /** What covered it as it was asked first, where it is worked out again. */
    covered: readonly StoredWorkflow[] = [],
  ): Promise<Sendable> {
    if (workspace.state !== 'open')
      throw new ApprovalRefused('This workspace was published already.', 409)
    const open = await records().openFor(workspace.id)
    if (workspace.goLive) throw new ApprovalRefused(SAID.scheduled, 409)
    if (open)
      throw new ApprovalRefused(open.state === 'approved' ? SAID.approved : SAID.waiting, 409)
    if (workspace.stagedAsCame) {
      const refused = options.mayStage ? await options.mayStage(principal, workspace) : SAID.staged
      if (refused) throw new ApprovalRefused(refused, refused === SAID.staged ? 409 : 403)
    }
    const at = asked.at ?? null
    if (at && workspace.release) throw new ApprovalRefused(inReleaseWords(workspace.release), 409)
    if (at && (Number.isNaN(at.getTime()) || at.getTime() <= Date.now()))
      throw new ApprovalRefused(SAID.past, 400)
    await new WorkspaceFileRepository(db).assertKept(workspace.id)
    const applied = await readWorkflows(db)
    const coverage = await workspaceCoverage(
      db,
      workspace,
      await options.preview(workspace),
      applied,
    )
    if (coverage.workflows.length === 0) throw new ApprovalRefused(SAID.notCovered, 409)
    const skips = await workspaceSkips(db, workspace, coverage, principal)
    const skip = skipStillThere(asked.skip ?? [], covered, coverage.workflows)
    try {
      return {
        ...(await sendableCovered(principal, workspace, { ...asked, skip }, coverage, at, skips)),
        applied,
      }
    } catch (error) {
      // Story 668: the send view lists who is asked beside what to settle.
      if (error instanceof ApprovalRefused)
        Object.assign(error, { workflows: whoIsAsked(coverage, skips) })
      throw error
    }
  }

  /** Story 671: the workflows asked to be skipped, by alias, each refused where it may not be. */
  function skippedOf(
    coverage: WorkspaceCoverage,
    skips: ReadonlyMap<string, string | undefined>,
    refs: readonly string[],
  ): string[] {
    const skipped: string[] = []
    for (const ref of refs) {
      const wanted = ref.trim().toLowerCase()
      const found = coverage.workflows.find(
        ({ workflow }) =>
          workflow.alias.toLowerCase() === wanted ||
          workflow.name.toLowerCase() === wanted ||
          workflow.key?.toLowerCase() === wanted,
      )?.workflow
      if (!found)
        throw new ApprovalRefused(`No workflow called "${ref}" covers this workspace.`, 404)
      const refused = skips.get(found.alias)
      if (refused) throw new ApprovalRefused(refused, 403)
      if (!skipped.includes(found.alias)) skipped.push(found.alias)
    }
    return skipped
  }

  /** What sending meets once it is known who is asked. */
  async function sendableCovered(
    principal: Principal,
    workspace: Workspace,
    asked: SendAsked,
    coverage: WorkspaceCoverage,
    at: Date | null,
    skips: ReadonlyMap<string, string | undefined>,
  ): Promise<Omit<Sendable, 'applied'>> {
    const skipped = skippedOf(coverage, skips, asked.skip ?? [])
    const askedOf = coverage.workflows.filter((w) => !skipped.includes(w.workflow.alias))
    if (at)
      for (const { workflow } of askedOf) {
        const refusal = scheduleRefusal(workflow, 'publish', null, [
          { culture: null, publishTime: at, unpublishTime: null },
        ])
        if (refusal) throw new ApprovalRefused(refusal, 400)
      }
    // Story 229: every stage of each workflow must have someone who could approve it.
    const nobody = await stagesNobodyCanApprove(
      db,
      askedOf.map((w) => w.workflow),
      principal.id,
    )
    if (nobody.length > 0)
      throw new ApprovalRefused(
        `${nobody.map(nobodyWords).join(' ')} Ask an administrator to add someone who can approve, or to change the workflow.`,
        409,
      )
    // Story 842: its approvers accept what it loses, so only what nobody can accept refuses it.
    const named = [...(asked.accept ?? [])]
    const asking = askedOf.map((w) => w.workflow)
    const { all, listed } = await weigh(
      workspace,
      coverage,
      asking.map((w) => w.alias),
    )
    const asksSender = asking.length === 0 || (await engine().approvedAsSent(principal, asking))
    const toAccept = await statesOf(
      { sentBy: principal.id, sentAt: new Date(), accepted: named },
      listed,
      await new WorkspaceMarkRepository(db).forWorkspace(workspace.id),
    )
    const left = listed.filter((l) => !acceptedWith(l, named))
    const listing = { toAccept, asksSender }
    const tryOut = () =>
      options.rehearse(workspace, principal, [...named, ...all.map((l) => l.id)], skipped)
    // Story 789: asked of what is scheduled at the last approval, which this is with none to give.
    const rehearsed = await (askedOf.length === 0 && !at ? tryOut() : goingAhead(tryOut))
    if (rehearsed.refusals.length > 0)
      throw Object.assign(new RequestRefused(SAID.sendRefused, 403, rehearsed.refusals), listing)
    if (rehearsed.blockers.length > 0)
      throw Object.assign(new RequestRefused(SAID.sendBlocked, 409, rehearsed.blockers), listing)
    // Nobody else is asked, so whoever sends it is.
    if (asksSender && left.length > 0)
      throw Object.assign(
        new RequestRefused(toAcceptWords(left.length), 409, left.map(acceptLine)),
        { ...listing, stillToAccept: left.length },
      )
    return { ...listing, coverage, at, accepted: agreedNow(all, named), skipped, skips }
  }

  /** Sends it once: undefined, with nothing written, where the workflows changed meanwhile. */
  async function requestedOnce(
    principal: Principal,
    workspace: Workspace,
    asked: SendAsked & { note?: string },
    sending: Sendable,
  ): Promise<{ request: WorkspaceRequest; complete: boolean } | undefined> {
    const { coverage, applied, at, accepted, skipped } = sending
    const unpacked = at ? await options.packagesRefused?.(workspace) : undefined
    if (unpacked) throw new RequestRefused(SAID.sendBlocked, 409, [unpacked])
    const note = asked.note?.trim() || null
    const when = at ? `published at ${describeTime(at)}` : undefined
    return db.transaction(async (tx) => {
      await new WorkspaceGoLiveRepository(tx).locked(workspace.id)
      if (await new PublishRequestRepository(tx).waitingOn(workspace.id))
        throw new RequestRefused(SAID.requested, 409)
      if (!sameWorkflows(applied, await readWorkflowsHeld(tx))) return undefined
      const request = await records(tx).create({
        workspaceId: workspace.id,
        sentBy: principal.id,
        note,
        publishAt: at,
        accepted,
        heldBy: asked.hold ? principal.id : null,
        until: asked.until,
      })
      const complete = await engine().startWorkspace(
        principal,
        {
          workspaceRequestId: request.id,
          workspace: { key: workspace.key, name: workspace.name },
          workflows: coverage.workflows.map(({ workflow, version }) => ({
            workflow,
            version,
            skipped: skipped.includes(workflow.alias),
          })),
          note,
          ...(when ? { when } : {}),
        },
        tx,
      )
      return { request, complete }
    })
  }

  /** Sends it, asked of the workflows that apply as it is written (story 1306). */
  async function requested(
    principal: Principal,
    workspace: Workspace,
    asked: SendAsked & { note?: string },
  ): Promise<Sendable & { request: WorkspaceRequest; complete: boolean }> {
    const covered: StoredWorkflow[] = []
    for (let tried = 0; tried < SEND_TRIES; tried++) {
      const sending = await sendable(principal, workspace, asked, covered)
      await reached('send:worked-out')
      const done = await requestedOnce(principal, workspace, asked, sending)
      if (done) return { ...sending, ...done }
      covered.push(...sending.coverage.workflows)
    }
    throw new ApprovalRefused(SAID.workflowsChanging, 409)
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
      asked: SendAsked,
    ): Promise<{ workflows: AskedWorkflow[]; toAccept: LossShown[]; asksSender: boolean }> {
      const { coverage, skips, toAccept, asksSender } = await sendable(principal, workspace, asked)
      return { workflows: whoIsAsked(coverage, skips), toAccept, asksSender }
    },

    /**
     * Sends a workspace for approval, by someone working in it: the merge rehearsed first,
     * refused in its words; a workspace no workflow covers is merged instead. Story 671: the
     * workflows it skips are recorded as skipped; with every one skipped it merges at once.
     */
    async send(
      principal: Principal,
      workspace: Workspace,
      asked: SendAsked & { note?: string },
    ): Promise<WorkspaceRequestView> {
      const { request, complete, coverage, at, skipped } = await requested(
        principal,
        workspace,
        asked,
      )
      const asking = coverage.workflows.filter((w) => !skipped.includes(w.workflow.alias))
      for (const { workflow } of coverage.workflows)
        if (skipped.includes(workflow.alias))
          await audit(
            principal,
            'Skipped approval',
            workspace,
            `Skipped "${workflow.name}" for "${workspace.name}"`,
          )
      if (asking.length > 0)
        await audit(
          principal,
          'Sent for approval',
          workspace,
          `Sent "${workspace.name}" for approval through ${listed(asking.map((w) => `"${w.workflow.name}"`))}${at ? `, to go live at ${describeTime(at)}` : ''}${asked.hold ? ', held once approved' : ''}`,
        )
      const sent = (await workspaces.byId(workspace.id)) ?? workspace
      const about = await aboutOf(principal, request, sent)
      for (const { workflow } of coverage.workflows)
        if (skipped.includes(workflow.alias))
          await announce(APPROVAL_SKIPPED, about, { workflow, by: principal })
      if (asking.length > 0) {
        await announce('Crombolo.ApprovalSent', about, { by: principal })
        await announceReached(about, await engine().ofWorkspace(principal, request.id))
      }
      // Story 849: what it no longer changes has nothing left to say of.
      await options.comments?.()?.settle(principal, sent)
      if (complete) await approvedWhole(principal, request, sent, about)
      return view(principal, (await records().byId(request.id)) as WorkspaceRequest, sent)
    },

    /**
     * Story 672: an administrator merges it without the approval of the workflows not yet
     * approved, saying why: one waiting, or one not sent. Rehearsed first and refused as a
     * merge is; with `rehearse`, only asked. The request closes merged without approval, the
     * change and the audit log carry the reason, and the approvers passed over are told.
     * Story 705: the workflows passed over are claimed under the request's lock before the
     * merge, and given back if it is refused. One whose every part approved but which never
     * merged is merged on its approvals.
     */
    async mergeWithoutApproval(
      principal: Principal,
      workspace: Workspace,
      asked: {
        reason: string
        accept?: readonly string[]
        rehearse?: boolean
        /** Story 687: workflows being turned off, by an administrator already checked. */
        turningOff?: boolean
        /** Story 1117: when what it puts up comes down again; as it was sent otherwise. */
        until?: WorkspaceUntil | null | undefined
      },
    ): Promise<{
      workflows: string[]
      request: WorkspaceRequestView | null
      warnings?: string[]
    }> {
      const reason = asked.reason.trim()
      const refused = asked.turningOff
        ? undefined
        : await withoutApprovalRefused(db, principal, options.withoutApproval?.() === true, reason)
      if (refused) throw new ApprovalRefused(refused, 403)
      if (workspace.state !== 'open')
        throw new ApprovalRefused('This workspace was published already.', 409)
      if (workspace.stagedAsCame && !(await stagedByImport(db, workspace.id)))
        throw new ApprovalRefused(SAID.staged, 409)
      const release = await releaseOf(workspace.id)
      if (release) throw new ApprovalRefused(inReleaseWords(release), 409)
      if (workspace.approvedAt) throw new ApprovalRefused(SAID.approved, 409)
      const waiting = await records().waitingFor(workspace.id)
      const coverage = await workspaceCoverage(db, workspace, await options.preview(workspace))
      const parts = waiting ? await engine().ofWorkspace(principal, waiting.id) : []
      let passedOver: SchemaWorkflow[] = waiting
        ? parts.filter((p) => p.state === 'waiting').map((p) => p.workflow)
        : coverage.workflows.map((w) => w.workflow)
      const stuck = parts.length > 0 && parts.every((p) => PART_DONE.has(p.state))
      if (passedOver.length === 0 && !stuck) throw new ApprovalRefused(SAID.notCovered, 409)
      const approved = new Set(
        parts.filter((p) => p.state === 'approved').map((p) => p.workflow.alias),
      )
      const unapproved = [
        ...new Set([
          ...passedOver.map((w) => w.alias),
          ...coverage.workflows.map((w) => w.workflow.alias).filter((a) => !approved.has(a)),
        ]),
      ]
      // Story 842: what its approvers accepted stands; the rest is for whoever goes past them.
      const { all, deleted } = await weigh(
        workspace,
        coverage,
        asked.turningOff && waiting ? askedOf(parts) : approved,
      )
      const marks = waiting ? await new WorkspaceMarkRepository(db).forWorkspace(workspace.id) : []
      const accepted = acceptedAgain(
        agreedByAll(all, waiting?.accepted ?? [], marks, deleted, waiting?.id),
        asked.accept ?? [],
      )
      const rehearsed = await options.rehearse(
        workspace,
        principal,
        [...accepted, ...all.map((l) => l.id)],
        unapproved,
      )
      if (rehearsed.refusals.length > 0)
        throw new RequestRefused(SAID.sendRefused, 403, rehearsed.refusals)
      if (rehearsed.blockers.length > 0)
        throw new RequestRefused(SAID.mergeBlocked, 409, rehearsed.blockers)
      const left = all.filter((l) => !acceptedWith(l, accepted))
      if (left.length > 0)
        throw Object.assign(
          new RequestRefused(toAcceptWords(left.length), 409, left.map(acceptLine)),
          {
            asksSender: true,
            stillToAccept: left.length,
            toAccept: await statesOf(
              {
                sentBy: waiting?.sentBy ?? principal.id,
                sentAt: waiting?.sentAt ?? new Date(),
                accepted,
              },
              left,
              marks,
            ),
          },
        )
      const names = passedOver.map((w) => w.name)
      if (asked.rehearse) return { workflows: names, request: null }
      if (waiting && stuck) {
        await keepAccepted(principal, waiting, workspace)
        await mergeApproved(
          principal,
          (await records().byId(waiting.id)) as WorkspaceRequest,
          workspace,
        )
        return {
          workflows: [],
          request: await view(principal, (await records().byId(waiting.id)) as WorkspaceRequest),
        }
      }
      // Story 705: the request is locked, so no approval or withdraw comes between.
      let decided = false
      const still = async (tx: Db): Promise<string | undefined> => {
        if (!waiting) return undefined
        const request = await records(tx).locked(waiting.id)
        const now = await new ApprovalRepository(tx).ofWorkspaceRequest(waiting.id)
        decided = request?.state !== 'waiting' || !now.some((p) => p.state === 'waiting')
        return decided ? SAID.decided : undefined
      }
      const outcome = `Not approved: published by ${principal.name}. Reason: ${reason}`
      let finished = waiting
      // Story 1257: on the publish's own transaction, so one that isn't made leaves it waiting.
      const closing = async (tx: Db, change: { key: string }): Promise<void> => {
        if (waiting) {
          const repo = new ApprovalRepository(tx)
          const open = (await repo.ofWorkspaceRequest(waiting.id)).filter(
            (p) => p.state === 'waiting',
          )
          for (const part of open) {
            await repo.setState(part.id, 'not-approved')
            await repo.record(part.id, {
              kind: 'not-approved',
              userKey: principal.id,
              comment: reason,
            })
          }
          const keys = new Set(open.map((p) => p.key))
          passedOver = parts.filter((p) => keys.has(p.key)).map((p) => p.workflow)
          await records(tx).finish(waiting.id, 'merged', outcome, change.key)
          return
        }
        const made = await records(tx).create({
          workspaceId: workspace.id,
          sentBy: principal.id,
          note: null,
          publishAt: null,
          accepted,
        })
        await engine().startWorkspace(
          principal,
          {
            workspaceRequestId: made.id,
            workspace: { key: workspace.key, name: workspace.name },
            workflows: coverage.workflows.map(({ workflow, version }) => ({
              workflow,
              version,
              notApproved: { reason },
            })),
            note: null,
          },
          tx,
        )
        await records(tx).finish(made.id, 'merged', outcome, change.key)
        finished = made
      }
      const held = await pagesHeld(workspace)
      const without = listed(passedOver.map((w) => `"${w.name}"`))
      const merged = await options.merge(workspace, principal, {
        accepted,
        approvals: without,
        skipped: unapproved,
        withoutApproval: { reason },
        until: asked.until,
        still,
        closing,
      })
      if (!merged.ok) {
        if (decided) throw new ApprovalRefused(SAID.decided, 409)
        throw merged.refusals.length > 0
          ? new RequestRefused(SAID.sendRefused, 403, merged.refusals)
          : new RequestRefused(SAID.mergeBlocked, 409, merged.blockers)
      }
      const by = { key: normaliseUuid(principal.id), name: principal.name }
      const notApproved = { by, reason }
      const passed = new Set(passedOver.map((w) => w.alias))
      const approvals = waiting
        ? (await approvalsOf(waiting, principal)).map((a, at) =>
            passed.has(parts[at]?.workflow.alias ?? '') ? { ...a, notApproved } : a,
          )
        : passedOver.map((w) => ({ workflow: w.name, approvedBy: [], notApproved }))
      await new ChangeRepository(db).setApprovals(merged.changeId, approvals)
      const request = finished as WorkspaceRequest
      await announce(
        PUBLISHED_WITHOUT_APPROVAL,
        await aboutOf(principal, request, workspace, held),
        {
          by: principal,
        },
      )
      await audit(
        principal,
        'Published without approval',
        workspace,
        `Published "${workspace.name}" without the approval of ${without}: ${reason}`,
      )
      await options.tell?.({
        subject: { kind: 'workspace', key: workspace.key, name: workspace.name },
        workflows: passedOver,
        reason,
        by,
      })
      await options.published?.()
      return {
        workflows: passedOver.map((w) => w.name),
        request: await view(principal, (await records().byId(request.id)) as WorkspaceRequest),
        ...(merged.warnings ? { warnings: merged.warnings } : {}),
      }
    },

    /**
     * Story 700: a locked import's workspace nothing covers, merged at once as its importer,
     * on the import's rights. Refused as a merge is; left as it was.
     */
    async mergeImported(
      principal: Principal,
      workspace: Workspace,
      asked: { accept?: readonly string[] },
    ): Promise<{ changeId: string }> {
      if (workspace.state !== 'open')
        throw new ApprovalRefused('This workspace was published already.', 409)
      if (!workspace.stagedAsCame) throw new ApprovalRefused(SAID.mergeBlocked, 409)
      const merged = await options.merge(workspace, principal, {
        accepted: [...(asked.accept ?? [])],
        approvals: '',
        skipped: [],
        imported: true,
      })
      if (!merged.ok)
        throw merged.refusals.length > 0
          ? new RequestRefused(SAID.sendRefused, 403, merged.refusals)
          : new RequestRefused(SAID.mergeBlocked, 409, merged.blockers)
      return { changeId: merged.changeId }
    },

    /**
     * Story 687: the workspaces waiting, or sent back, on these workflows (every one where
     * `aliases` is undefined): each decided before they are turned off.
     */
    async waitingOn(principal: Principal, aliases?: readonly string[]): Promise<SwitchWaiting[]> {
      const on = (alias: string) => !aliases || aliases.includes(alias)
      const out: SwitchWaiting[] = []
      const people = await names([
        ...(await records().waiting()).map((r) => r.sentBy),
        ...(await workspaces.all()).map((w) => w.ownerKey),
      ])
      const person = (key: string) => people.get(normaliseUuid(key)) ?? key
      for (const request of await records().waiting()) {
        const workspace = await workspaces.byId(request.workspaceId)
        if (workspace?.state !== 'open') continue
        const parts = (await engine().ofWorkspace(principal, request.id)).filter(
          (p) => p.state === 'waiting',
        )
        if (!parts.some((p) => on(p.workflow.alias))) continue
        out.push({
          key: workspace.key,
          name: workspace.name,
          state: 'waiting',
          sentBy: person(request.sentBy),
          alsoWaitingOn: parts.filter((p) => !on(p.workflow.alias)).map((p) => p.workflow.name),
        })
      }
      const requests = new ApprovalRepository(db)
      for (const workspace of await workspaces.all()) {
        if (workspace.state !== 'open' || workspace.sent) continue
        const last = (await records().forWorkspace(workspace.id, 1))[0]
        if (last?.state !== 'sent-back') continue
        const parts = await requests.ofWorkspaceRequest(last.id)
        if (!parts.some((p) => on(p.workflow.alias))) continue
        out.push({
          key: workspace.key,
          name: workspace.name,
          state: 'sent-back',
          sentBy: person(last.sentBy),
          alsoWaitingOn: [],
        })
      }
      return out
    },

    /**
     * Story 693: every workspace in progress under a workflow, by workflow: waiting at its
     * stages, sent back by it, approved and waiting to be merged, then approved and scheduled,
     * each oldest first.
     */
    async inProgress(principal: Principal): Promise<InProgress[]> {
      const waiting = await records().waiting()
      const sentBack: Array<{ request: WorkspaceRequest; workspace: Workspace }> = []
      for (const workspace of await workspaces.all()) {
        if (workspace.state !== 'open' || workspace.sent) continue
        const last = (await records().forWorkspace(workspace.id, 1))[0]
        if (last?.state === 'sent-back') sentBack.push({ request: last, workspace })
      }
      const approved = await records().approved()
      const scheduled = await records().scheduledAfter(new Date())
      const people = await names(
        [...waiting, ...sentBack.map((s) => s.request), ...approved, ...scheduled].map(
          (r) => r.sentBy,
        ),
      )
      const named = (part: RequestView, alias: string) =>
        part.workflow.stages.find((s) => s.alias === alias)?.name ?? alias
      const row = (
        part: RequestView,
        request: WorkspaceRequest,
        workspace: Workspace,
        state: InProgress['state'],
        stages: InProgress['stages'],
      ): InProgress => ({
        workflow: { alias: part.workflow.alias, name: part.workflow.name },
        key: workspace.key,
        name: workspace.name,
        sentBy: people.get(normaliseUuid(request.sentBy)) ?? request.sentBy,
        state,
        stages,
        sentAt: request.sentAt.toISOString(),
        publishAt: request.publishAt?.toISOString() ?? null,
      })
      const out: InProgress[] = []
      for (const request of waiting) {
        const workspace = await workspaces.byId(request.workspaceId)
        if (workspace?.state !== 'open') continue
        for (const part of await engine().ofWorkspace(principal, request.id)) {
          if (part.state !== 'waiting') continue
          const stages = part.stages
            .filter((s) => s.state === 'waiting')
            .map((s) => ({
              alias: s.alias,
              name: named(part, s.alias),
              approvals: s.approvals,
              needed: s.needed,
            }))
          out.push(row(part, request, workspace, 'waiting', stages))
        }
      }
      for (const { request, workspace } of sentBack)
        for (const part of await engine().ofWorkspace(principal, request.id)) {
          // Only the workflow that sent it back: the others' parts were withdrawn with it.
          if (part.state !== 'sent-back') continue
          const from = part.history.findLast((h) => h.kind === 'sent-back')?.stage
          const stage = part.stages.find((s) => s.alias === from)
          const stages = from
            ? [
                {
                  alias: from,
                  name: named(part, from),
                  approvals: stage?.approvals ?? 0,
                  needed: stage?.needed ?? 0,
                },
              ]
            : []
          out.push(row(part, request, workspace, 'sent-back', stages))
        }
      for (const request of approved) {
        const workspace = await workspaces.byId(request.workspaceId)
        if (workspace?.state !== 'open') continue
        const goLive = workspace.goLive?.state === 'scheduled' ? workspace.goLive : undefined
        for (const part of await engine().ofWorkspace(principal, request.id))
          if (part.state === 'approved')
            out.push({
              ...row(part, request, workspace, goLive ? 'scheduled' : 'approved', []),
              ...(goLive ? { publishAt: goLive.at.toISOString() } : {}),
            })
      }
      for (const request of scheduled) {
        const workspace = await workspaces.byId(request.workspaceId)
        if (!workspace) continue
        for (const part of await engine().ofWorkspace(principal, request.id))
          if (part.state === 'approved') out.push(row(part, request, workspace, 'scheduled', []))
      }
      return out
    },

    /**
     * Story 687: one workspace decided as workflows are turned off. Accepted, the workflows
     * turned off are passed over: with none left waiting it merges, recorded as merged
     * without approval, else it carries on with the rest. Rejected, it is sent back whole.
     * `rehearse` only says whether its merge could go ahead.
     */
    async decideTurningOff(
      principal: Principal,
      workspace: Workspace,
      asked: {
        decision: 'accept' | 'reject'
        aliases?: readonly string[]
        reason: string
        rehearse?: boolean
      },
    ): Promise<'published' | 'carried-on' | 'sent-back' | 'left'> {
      const on = (alias: string) => !asked.aliases || asked.aliases.includes(alias)
      const waiting = await records().waitingFor(workspace.id)
      const parts = waiting
        ? (await engine().ofWorkspace(principal, waiting.id)).filter((p) => p.state === 'waiting')
        : []
      const others = parts.filter((p) => !on(p.workflow.alias))
      if (asked.decision === 'reject') {
        if (!waiting || asked.rehearse) return waiting ? 'sent-back' : 'left'
        const back = await sendBackWhole(
          waiting,
          workspace,
          principal,
          `Sent back by ${principal.name}: ${asked.reason}`,
          asked.reason,
          { about: await aboutOf(principal, waiting, workspace) },
        )
        return back ? 'sent-back' : 'left'
      }
      if (waiting && others.length > 0) {
        if (asked.rehearse) return 'carried-on'
        // Story 705: asked again under its lock; with nothing else left waiting it merges below.
        const passed = await underLock(waiting.id, async (tx) => {
          const repo = new ApprovalRepository(tx)
          const now = (await repo.ofWorkspaceRequest(waiting.id)).filter(
            (p) => p.state === 'waiting',
          )
          if (!now.some((p) => !on(p.workflow.alias))) return []
          const over = now.filter((p) => on(p.workflow.alias))
          for (const row of over) {
            await repo.setState(row.id, 'not-approved')
            await repo.record(row.id, {
              kind: 'not-approved',
              userKey: principal.id,
              comment: asked.reason,
            })
          }
          return over.map((p) => p.workflow.name)
        })
        if (passed === undefined) return 'left'
        if (passed.length > 0) {
          await audit(
            principal,
            'Passed over',
            workspace,
            `"${workspace.name}" goes on without the approval of ${listed(
              passed.map((name) => `"${name}"`),
            )}: ${asked.reason}`,
          )
          return 'carried-on'
        }
      }
      if (!waiting) {
        const coverage = await workspaceCoverage(db, workspace, await options.preview(workspace))
        if (
          coverage.workflows.length === 0 ||
          coverage.workflows.some((w) => !on(w.workflow.alias))
        )
          return 'left'
      }
      if (await releaseOf(workspace.id)) {
        // Story 790: in a release it is not published alone: it goes on, and waits with the rest.
        if (!waiting) return 'left'
        const coverage = await workspaceCoverage(db, workspace, await options.preview(workspace))
        const every = await engine().ofWorkspace(principal, waiting.id)
        const { listed: losses } = await weigh(workspace, coverage, askedOf(every))
        const marks = await new WorkspaceMarkRepository(db).forWorkspace(workspace.id)
        const left = (await statesOf(waiting, losses, marks)).filter((l) => !l.accepted)
        if (left.length > 0)
          throw new RequestRefused(toAcceptWords(left.length), 409, left.map(acceptLine))
        if (asked.rehearse) return 'carried-on'
        const passed = await underLock(waiting.id, async (tx) => {
          const repo = new ApprovalRepository(tx)
          for (const part of await repo.ofWorkspaceRequest(waiting.id))
            if (part.state === 'waiting') {
              await repo.setState(part.id, 'not-approved')
              await repo.record(part.id, {
                kind: 'not-approved',
                userKey: principal.id,
                comment: asked.reason,
              })
            }
          return true
        })
        if (!passed) return 'left'
        await approvedWhole(principal, waiting, workspace)
        return 'carried-on'
      }
      await this.mergeWithoutApproval(principal, workspace, {
        reason: asked.reason,
        rehearse: asked.rehearse === true,
        turningOff: true,
      })
      return 'published'
    },

    /** Its sender takes it back: the workspace opens again as it was. */
    async withdraw(principal: Principal, workspace: Workspace): Promise<WorkspaceRequestView> {
      if (principal.ci) throw new ApprovalRefused('CI cannot withdraw a request.', 403)
      const request = await records().openFor(workspace.id)
      if (!request) throw new ApprovalRefused(SAID.notWaiting, 409)
      if (normaliseUuid(principal.id) !== request.sentBy)
        throw new ApprovalRefused(SAID.notTheirs, 403)
      if (request.state === 'approved') {
        await endApproved(principal, request, workspace, null)
        await audit(
          principal,
          'Withdrew approval request',
          workspace,
          `Withdrew "${workspace.name}", which was approved`,
        )
        return view(principal, (await records().byId(request.id)) as WorkspaceRequest)
      }
      const about = await aboutOf(principal, request, workspace)
      const done = await underLock(request.id, async (tx) => {
        await records(tx).finish(request.id, 'withdrawn', null)
        await engine().endWorkspace(
          request.id,
          { state: 'withdrawn', userKey: principal.id, comment: null },
          tx,
        )
        return true
      })
      if (!done) throw new ApprovalRefused(SAID.decided, 409)
      await announce('Crombolo.ApprovalWithdrawn', about, { by: principal })
      await audit(principal, 'Withdrew approval request', workspace, `Withdrew "${workspace.name}"`)
      return view(principal, (await records().byId(request.id)) as WorkspaceRequest)
    },

    /**
     * Story 787: a workspace approved and waiting merged by hand, by someone who may merge it
     * and make each of its changes, on its approvals; written as its sender, as the last
     * approval's merge is. Refused, nothing is written and it stays approved.
     */
    async mergeHeld(
      principal: Principal,
      workspace: Workspace,
      asked: { rehearse?: boolean; until?: WorkspaceUntil | null | undefined } = {},
    ): Promise<WorkspaceMergeOutcome | undefined> {
      const request = await records().openFor(workspace.id)
      if (request?.state !== 'approved') throw new ApprovalRefused(SAID.notApproved, 409)
      if ((await options.mayMerge?.(principal, workspace)) !== true)
        throw new ApprovalRefused(SAID.mayNotMerge, 403)
      const release = await releaseOf(workspace.id)
      if (release) throw new ApprovalRefused(inReleaseWords(release), 409)
      const { approvedBy, skipped } = await approvedWith(request, principal)
      const own = (await options.refusals?.(workspace, principal, skipped, approvedBy)) ?? []
      if (own.length > 0) throw new RequestRefused(SAID.sendRefused, 403, own)
      const sender = await senderOf(request.sentBy)
      if (!sender) throw new ApprovalRefused(SAID.senderGone, 409)
      const refusedWith = (met: { refusals: string[]; blockers: string[] }) =>
        met.refusals.length > 0
          ? new RequestRefused(SAID.mergeBlocked, 409, [
              `${sender.name}, who sent it, can no longer make all of its changes.`,
              ...met.refusals,
            ])
          : new RequestRefused(SAID.mergeBlocked, 409, met.blockers)
      if (asked.rehearse) {
        const met = await options.rehearse(
          workspace,
          sender,
          request.accepted,
          skipped,
          approvedBy,
          principal,
        )
        if (met.refusals.length + met.blockers.length > 0) throw refusedWith(met)
        return met.outcome
      }
      const about = await aboutOf(principal, request, workspace)
      const approvals = await approvalsOf(request, principal)
      const merged = await options.merge(workspace, sender, {
        accepted: request.accepted,
        told: principal,
        approvals: throughWords(approvals),
        skipped,
        approvedBy,
        still: (tx) => noLongerApproved(tx, request),
        closing: recordingIt(principal, request, workspace, approvals, about),
        until: asked.until,
      })
      if (!merged.ok) throw refusedWith(merged)
      await mergeAudited(principal, workspace, sender, approvals)
      await options.published?.()
      return merged.outcome
    },

    /**
     * Story 788: the approval a scheduled workspace is published on, and publishing it on that:
     * undefined for one no workflow covered.
     */
    async approvalOf(workspace: Workspace): Promise<ScheduledApproval | undefined> {
      const request = await records().openFor(workspace.id)
      if (request?.state !== 'approved') return undefined
      const parts = await new ApprovalRepository(db).ofWorkspaceRequest(request.id)
      const approvedBy = parts.map((p): StoredWorkflow => ({ workflow: p.workflow, version: '' }))
      const skipped = parts.filter((p) => PASSED_BY.has(p.state)).map((p) => p.workflow.alias)
      // Stories 817 and 969: what was agreed to as the time was set, or a draft edited since.
      const accepted = [...new Set([...request.accepted, ...(workspace.goLive?.accepted ?? [])])]
      return {
        requestId: request.id,
        approvedBy,
        skipped,
        accepted,
        agreed: request.accepted,
        holds: request.approvedHolds,
        async merge(setter, run) {
          const about = await aboutOf(setter, request, workspace)
          const approvals = await approvalsOf(request, setter)
          const recording = recordingIt(setter, request, workspace, approvals, about)
          const merged = await options.merge(workspace, setter, {
            accepted,
            told: null,
            approvals: throughWords(approvals),
            skipped,
            approvedBy,
            scheduled: run.scheduled,
            // The request's row before the workspace's, as everywhere both are taken.
            still: async (tx) => (await noLongerApproved(tx, request)) ?? (await run.still(tx)),
            closing: async (tx, change) => {
              await recording(tx, change)
              await run.closing(tx)
            },
          })
          if (merged.ok) await mergeAudited(setter, workspace, setter, approvals)
          return merged
        },
        async together(setter) {
          const about = await aboutOf(setter, request, workspace)
          return {
            approvals: await approvalsOf(request, setter),
            still: (tx) => noLongerApproved(tx, request),
            closing: recordingIt(setter, request, workspace, undefined, about),
          }
        },
      }
    },

    /**
     * Story 788: requests with a time, or (story 790) in a release, whose last approval was given on
     * a server on 0.110.0 beside this one, which left them waiting: finished as that approval would have been here.
     */
    async finishLeft(before: Date): Promise<void> {
      for (const request of await records().waiting()) {
        if (!request.publishAt && !(await releaseOf(request.workspaceId))) continue
        const repo = new ApprovalRepository(db)
        const parts = await repo.ofWorkspaceRequest(request.id)
        if (parts.length === 0 || !parts.every((p) => PART_DONE.has(p.state))) continue
        const last = parts.flatMap((p) => p.finishedAt ?? []).sort((a, b) => +b - +a)[0]
        if (!last || last.getTime() > before.getTime()) continue
        const decided = (await Promise.all(parts.map((p) => repo.history(p.id))))
          .flat()
          .filter((h) => h.kind === 'approved' && h.userKey)
          .sort((a, b) => +a.createDate - +b.createDate)
          .at(-1)?.userKey
        const approver = await senderOf(decided ?? request.sentBy)
        const workspace = await workspaces.byId(request.workspaceId)
        if (approver && workspace?.state === 'open')
          await approvedWhole(approver, request, workspace)
      }
    },

    senderOf,

    /** Story 787: what of a workspace approved and waiting this person may not change. */
    async refusedToMerge(principal: Principal, workspace: Workspace): Promise<string[]> {
      const request = await records().openFor(workspace.id)
      if (request?.state !== 'approved') return []
      const { approvedBy, skipped } = await approvedWith(request, principal)
      return (await options.refusals?.(workspace, principal, skipped, approvedBy)) ?? []
    },

    /**
     * Story 787: a workspace approved and waiting opened to change again, by someone working
     * in it. Its approvals go: it is sent again from the start.
     */
    async reopen(principal: Principal, workspace: Workspace): Promise<WorkspaceRequestView> {
      if (principal.ci || !worksIn(workspace, principal))
        throw new ApprovalRefused(SAID.mayNotOpen, 403)
      const request = await records().openFor(workspace.id)
      if (request?.state !== 'approved') throw new ApprovalRefused(SAID.notApproved, 409)
      await endApproved(principal, request, workspace, `Opened to change by ${principal.name}.`)
      await audit(
        principal,
        'Opened to change',
        workspace,
        `Opened "${workspace.name}" to change, which takes its approvals away`,
      )
      return view(principal, (await records().byId(request.id)) as WorkspaceRequest)
    },

    /**
     * Story 789: one approved and waiting settled with another scheduled, by whoever may schedule
     * it: not what was approved, so it is sent again.
     */
    async settled(principal: Principal, workspace: Workspace): Promise<void> {
      const request = await records().openFor(workspace.id)
      if (request?.state !== 'approved') throw new ApprovalRefused(SAID.notApproved, 409)
      await endApproved(principal, request, workspace, `Opened to change by ${principal.name}.`)
      await audit(
        principal,
        'Opened to change',
        workspace,
        `Opened "${workspace.name}" to change, which takes its approvals away`,
      )
    },

    /**
     * Story 790: the same on the transaction that settles it with another in its release. Its
     * request's row is locked already. One waiting starts its approval again (story 971), `tell`
     * saying so once that is kept. Undefined where it asks nobody.
     */
    async settledWith(
      tx: Db,
      principal: Principal,
      workspace: Workspace,
    ): Promise<{ restarted: boolean; tell?: () => Promise<void> } | undefined> {
      const request = await records(tx).openFor(workspace.id)
      if (request?.state === 'waiting') {
        const before = await new ApprovalRepository(tx).ofWorkspaceRequest(request.id)
        // Its last approval is given, and its publish under way.
        if (before.length > 0 && before.every((p) => PART_DONE.has(p.state)))
          throw new ApprovalRefused(SAID.decided, 409)
        const about = await aboutOf(principal, request, workspace)
        const { reached, tell } = await engine().restartWorkspace(principal, request.id, tx)
        for (const { workflow, stage } of reached)
          await announce(
            'Crombolo.ApprovalStageReached',
            about,
            { workflow, stage, by: principal },
            tx,
          )
        return { restarted: true, tell }
      }
      if (request?.state !== 'approved') return undefined
      const about = await aboutOf(principal, request, workspace)
      await records(tx).finish(request.id, 'withdrawn', `Opened to change by ${principal.name}.`)
      await new ApprovalNoticeRepository(tx).noLongerReady(workspace.key)
      await announce('Crombolo.ApprovalWithdrawn', about, { by: principal }, tx)
      return { restarted: false }
    },

    /** Story 790: the stages a waiting workspace is at, and whether its last request came back. */
    async standsAt(workspace: Workspace): Promise<{ waitsFor: string[]; sentBack: boolean }> {
      const request = await records().openFor(workspace.id)
      if (!request) {
        const last = (await records().forWorkspace(workspace.id, 1))[0]
        return { waitsFor: [], sentBack: last?.state === 'sent-back' }
      }
      if (request.state !== 'waiting') return { waitsFor: [], sentBack: false }
      const reader = await senderOf(request.sentBy)
      const parts = reader ? await engine().ofWorkspace(reader, request.id) : []
      return {
        waitsFor: [
          ...new Set(
            parts.flatMap((p) =>
              p.stages.flatMap((s) =>
                s.state === 'waiting'
                  ? [p.workflow.stages.find((one) => one.alias === s.alias)?.name ?? s.alias]
                  : [],
              ),
            ),
          ),
        ],
        sentBack: false,
      }
    },

    /**
     * Approves or sends back one workflow's part, at a stage the person may decide. Sent back
     * to its editor, all of it goes back; the last approval merges it.
     */
    async decide(
      principal: Principal,
      workspace: Workspace,
      verb: 'approve' | 'send-back',
      asked: {
        workflow?: string
        stage?: string
        note?: string
        hold?: boolean
        /** Story 842: what it loses that approving accepts, by id or kind, or as it was shown. */
        accept?: readonly string[] | undefined
        /** What `accept` accepted already, as it was shown. */
        shown?: readonly string[]
      },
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
      if (verb === 'approve') {
        await new WorkspaceFileRepository(db).assertKept(workspace.id)
        await refuseUndecided(principal, request, workspace, parts, [[part, asked.stage]], {
          accept: asked.accept,
          shown: asked.shown ?? asked.accept,
          keep: true,
        })
        if (!asked.hold) await askOfScheduled(principal, request, workspace, parts, [part])
      }
      const about = await aboutOf(principal, request, workspace)
      const before = waitingIn(parts)
      const { part: decided, merge } = await engine().decideWorkspacePart(
        principal,
        part.key,
        verb,
        asked.stage,
        asked.note,
        asked.hold === true,
      )
      // The stage decided: the newest of this person's decisions in its history.
      const stage = decided.history
        .filter((h) => h.kind === (verb === 'approve' ? 'approved' : 'sent-back'))
        .at(-1)?.stage
      if (decided.state === 'sent-back') {
        const note = asked.note?.trim()
        await sendBackWhole(
          request,
          workspace,
          principal,
          `Sent back through "${part.workflow.name}" by ${principal.name}${note ? `: ${note}` : '.'}`,
          `sent back through "${part.workflow.name}"`,
          { about, workflow: part.workflow, ...(stage ? { stage } : {}) },
        )
      } else if (verb === 'send-back') {
        // Sent back to an earlier stage, it keeps waiting there.
        await announce('Crombolo.ApprovalSentBack', about, {
          workflow: part.workflow,
          ...(stage ? { stage } : {}),
          by: principal,
        })
        if (merge) await approvedWhole(principal, request, workspace, about)
        else await announceReached(about, await engine().ofWorkspace(principal, request.id), before)
      } else {
        await announce('Crombolo.ApprovalApproved', about, {
          workflow: part.workflow,
          ...(stage ? { stage } : {}),
          by: principal,
        })
        if (asked.hold && !request.heldBy)
          await audit(principal, 'Held', workspace, `Held "${workspace.name}" once approved`)
        // Story 705: asked under the request's lock, so only one decision merges it.
        if (merge) await goingAhead(() => approvedWhole(principal, request, workspace, about))
        else await announceReached(about, await engine().ofWorkspace(principal, request.id), before)
      }
      return view(principal, (await records().byId(request.id)) as WorkspaceRequest)
    },

    /**
     * Story 666: Approve or Send back in the Inbox, for every workflow this person decides it
     * in: approved in each, or sent back, which sends all of it back, through the first.
     */
    async decideMine(
      principal: Principal,
      workspace: Workspace,
      verb: 'approve' | 'send-back',
      note?: string,
      hold = false,
      accept: readonly string[] = [],
    ): Promise<WorkspaceRequestView> {
      const request = await waitingOf(workspace)
      const parts = await engine().ofWorkspace(principal, request.id)
      const mine = parts.filter(
        (p) =>
          p.state === 'waiting' &&
          (verb === 'approve' ? p.can.approve.length > 0 : p.can.sendBack.length > 0),
      )
      if (mine.length === 0) throw new ApprovalRefused(SAID.noStage, 403)
      if (verb === 'approve')
        await refuseUndecided(
          principal,
          request,
          workspace,
          parts,
          mine.map((part) => [part, undefined] as const),
          { accept },
        )
      if (verb === 'approve' && !hold)
        await askOfScheduled(principal, request, workspace, parts, mine)
      let done: WorkspaceRequestView | undefined
      for (const part of verb === 'approve' ? mine : mine.slice(0, 1))
        done = await goingAhead(() =>
          this.decide(principal, workspace, verb, {
            workflow: part.workflow.alias,
            ...(note ? { note } : {}),
            ...(hold ? { hold } : {}),
            shown: accept,
          }),
        )
      return done as WorkspaceRequestView
    },

    /**
     * Story 666: one item marked accepted or rejected, or its mark taken away, at each stage
     * of its workflow this person decides now; a rejection may say why. The latest standing.
     */
    async mark(
      principal: Principal,
      workspace: Workspace,
      asked: {
        item: string
        mark: 'accepted' | 'rejected' | null
        note?: string
        workflow?: string
        stage?: string
        /** Story 920: something to accept as it was shown; refused where more goes with it now. */
        accept?: string
      },
    ): Promise<WorkspaceRequestInFull> {
      const request = await waitingOf(workspace)
      const parts = await engine().ofWorkspace(principal, request.id)
      const wanted = asked.workflow?.trim().toLowerCase()
      const mine = parts.filter(
        (p) =>
          decidable(p).length > 0 &&
          (!wanted ||
            p.workflow.alias.toLowerCase() === wanted ||
            p.workflow.name.toLowerCase() === wanted),
      )
      if (mine.length === 0) throw new ApprovalRefused(SAID.notYours, 403)
      const coverage = await workspaceCoverage(db, workspace, await options.preview(workspace))
      const ref = asked.item.trim()
      const { listed: losses } = await weigh(workspace, coverage, askedOf(parts))
      const named = (item: CoveredItem) =>
        item.key === normaliseUuid(ref) ||
        item.key === ref ||
        item.name.toLowerCase() === ref.toLowerCase()
      const found = mine.flatMap((part) =>
        (coverage.workflows.find((w) => w.workflow.alias === part.workflow.alias)?.items ?? [])
          .filter(named)
          .map((item) => ({ part, item })),
      )
      // Story 842: something its publish loses, by its id, its kind or its title, which any approver marks.
      const lost = losses.filter((l) => l.id === ref)
      if (lost.length === 0 && found.length === 0)
        lost.push(
          ...losses.filter((l) => l.kind === ref || l.title.toLowerCase() === ref.toLowerCase()),
        )
      if (lost.length > 1)
        throw new ApprovalRefused(
          `More than one thing to accept is called "${ref}": give ${listed(lost.map((l) => `"${l.id}"`))}.`,
          400,
        )
      if (lost.length === 1) {
        const at = mine.flatMap((part) =>
          (asked.stage ? decidable(part).filter((s) => s === asked.stage) : decidable(part)).map(
            (stage) => [part.workflow.alias, stage] as const,
          ),
        )
        if (at.length === 0) throw new ApprovalRefused(SAID.noStage, 403)
        const [loss] = lost as [WeighedLoss]
        if (asked.mark === 'accepted' && asked.accept && !acceptedWith(loss, [asked.accept]))
          throw new ApprovalRefused(notAsShownWords(loss), 409)
        const why = asked.mark === 'rejected' ? asked.note?.trim() || null : null
        await markLosses(principal, request, workspace, lost, at, asked.mark, why)
        return inFull(principal, request, workspace)
      }
      if (found.length === 0) {
        const anywhere = [
          ...coverage.workflows.flatMap((w) => w.items),
          ...coverage.uncovered,
        ].some(named)
        throw new ApprovalRefused(
          anywhere
            ? `"${ref}" is not under a workflow you decide.`
            : `Nothing called "${ref}" is changed in this workspace.`,
          anywhere ? 403 : 404,
        )
      }
      if (new Set(found.map((f) => f.item.key)).size > 1)
        throw new ApprovalRefused(`More than one change is called "${ref}": give its key.`, 400)
      if (found.length > 1)
        throw new ApprovalRefused(
          `Say which workflow: you decide "${ref}" in ${listed(found.map((f) => `"${f.part.workflow.name}"`))}.`,
          400,
        )
      const [{ part, item }] = found as [(typeof found)[number]]
      const stages = asked.stage ? [asked.stage] : decidable(part)
      if (!stages.every((stage) => decidable(part).includes(stage)))
        throw new ApprovalRefused(SAID.noStage, 403)
      const note = asked.mark === 'rejected' ? asked.note?.trim() || null : null
      const said = await saidOf(principal, workspace, item, asked.mark, note, item.version)
      const marks = new WorkspaceMarkRepository(db)
      for (const stage of stages)
        await marks.set(
          {
            workspaceId: workspace.id,
            workflow: part.workflow.alias,
            stage,
            itemKind: item.kind,
            itemKey: item.key,
          },
          asked.mark
            ? {
                itemName: item.name,
                mark: asked.mark,
                ...said,
                version: item.version,
                requestId: request.id,
                markedBy: principal.id,
              }
            : null,
        )
      await settledOf(principal, workspace, item, asked.mark, (standing) =>
        standing.some((m) => m.mark === 'rejected' && isMarked(m, item)),
      )
      await audit(
        principal,
        asked.mark === 'rejected'
          ? 'Rejected'
          : asked.mark === 'accepted'
            ? 'Accepted'
            : 'Unmarked',
        workspace,
        `${asked.mark === 'rejected' ? 'Rejected' : asked.mark === 'accepted' ? 'Accepted' : 'Took the mark off'} "${item.name}" in "${part.workflow.name}"${note ? `: ${note}` : ''}`,
      )
      return inFull(principal, request, workspace)
    },

    /**
     * Story 667: each item the workspace changes with its workflows and the mark standing on
     * it, for its trees, its list of changes and its pages; null for one never sent.
     */
    async review(workspace: Workspace): Promise<WorkspaceReview | null> {
      // Story 687: workflows off, nothing of a review is shown.
      if (!(await workflowsAreOn(db))) return null
      const marks = await new WorkspaceMarkRepository(db).forWorkspace(workspace.id)
      if (marks.length === 0 && (await records().forWorkspace(workspace.id, 1)).length === 0)
        return null
      const coverage = await workspaceCoverage(db, workspace, await options.preview(workspace))
      const people = await names(marks.map((m) => m.markedBy))
      const flows = new Map(
        (await readWorkflows(db)).map(({ workflow }) => [workflow.alias, workflow] as const),
      )
      const workflowOf = (alias: string) => ({ alias, name: flows.get(alias)?.name ?? alias })
      const items = new Map<string, ItemReview & Pick<CoveredItem, 'version' | 'versionBefore'>>()
      const held = (item: CoveredItem) => {
        const id = `${item.kind}:${item.key}`
        const found = items.get(id) ?? {
          kind: item.kind,
          key: item.key,
          name: item.name,
          version: item.version,
          versionBefore: item.versionBefore,
          workflows: [],
          mark: null,
        }
        items.set(id, found)
        return found
      }
      for (const { workflow, items: covered } of coverage.workflows)
        for (const item of covered) {
          const found = held(item)
          if (!found.workflows.some((w) => w.alias === workflow.alias))
            found.workflows.push({ alias: workflow.alias, name: workflow.name })
        }
      for (const item of coverage.uncovered) held(item)
      for (const [id, item] of items) {
        const standing = standingMark(marks.filter((m) => `${m.itemKind}:${m.itemKey}` === id))
        if (!standing) continue
        const workflow = flows.get(standing.workflow)
        item.mark = {
          mark: standing.mark,
          note: standing.note,
          by: {
            key: standing.markedBy,
            name: people.get(normaliseUuid(standing.markedBy)) ?? standing.markedBy,
          },
          at: standing.markedAt.toISOString(),
          workflow: workflowOf(standing.workflow),
          stage: {
            alias: standing.stage,
            name: workflow?.stages.find((s) => s.alias === standing.stage)?.name ?? standing.stage,
          },
          changedSince: !isMarked(standing, item),
        }
      }
      return {
        items: [...items.values()].map(
          ({ version: _version, versionBefore: _before, ...item }) => item,
        ),
      }
    },

    /** Story 666: a request by its key as its approvers decide it, if this person may read it. */
    async inFull(principal: Principal, key: string): Promise<WorkspaceRequestInFull> {
      const request = await records().byKey(key)
      const found = request ? await workspaces.byId(request.workspaceId) : undefined
      if (!request || !found) throw new ApprovalRefused('There is no such request.', 404)
      return inFull(principal, request, found)
    },

    /** Story 666: the request of a workspace not merged yet, as its approvers decide it. */
    async waitingInFull(
      principal: Principal,
      workspace: Workspace,
    ): Promise<WorkspaceRequestInFull> {
      const request = await records().openFor(workspace.id)
      if (!request) throw new ApprovalRefused(SAID.notWaiting, 409)
      return inFull(principal, request, workspace)
    },

    /** Story 842: the pages one loss of a request takes something from, as this person may read them. */
    async losing(
      principal: Principal,
      workspace: Workspace,
      asked: { item: string; skip?: number; take?: number },
    ): Promise<LosingPagesShown> {
      const request = await records().openFor(workspace.id)
      if (!request) throw new ApprovalRefused(SAID.notWaiting, 409)
      if (!(await mayRead(principal, request, workspace)))
        throw new ApprovalRefused(SAID.mayNotSee, 403)
      const pages = await options.losing?.(workspace, asked.item)
      if (!pages) throw new ApprovalRefused('There are no pages to list for that.', 404)
      return losingPagesFor(db, principal, pages, asked)
    },

    /** Story 666: the workspace a request is of, by the request's key. */
    async workspaceOf(key: string): Promise<Workspace | undefined> {
      const request = await records().byKey(key)
      return request ? workspaces.byId(request.workspaceId) : undefined
    },

    /**
     * Story 666: whether this person decides a stage of the workspace's waiting request, or
     * decided one, so they may look round it and compare its changes without working in it.
     */
    async approves(principal: Principal, workspace: Workspace): Promise<boolean> {
      if (!workspace.sent || !options.approvals()) return false
      const request = await records().openFor(workspace.id)
      if (!request) return false
      const me = normaliseUuid(principal.id)
      const parts = await engine().ofWorkspace(principal, request.id)
      return parts.some(
        (p) =>
          decidable(p).length > 0 ||
          p.history.some((h) => h.kind !== 'sent' && h.userKey && normaliseUuid(h.userKey) === me),
      )
    },

    /** Story 666: whether this person reads a request listed in the Inbox. */
    async mayRead(principal: Principal, view: WorkspaceRequestView): Promise<boolean> {
      const request = await records().byKey(view.key)
      if (!request) return false
      return mayRead(principal, request, await workspaces.byId(request.workspaceId))
    },

    /** Story 854: whether any request is this person's to read, while workflows are on. */
    async involves(principal: Principal): Promise<boolean> {
      if (!options.approvals() || !(await workflowsAreOn(db))) return false
      if (principal.isAdmin || (await records().involves(readerOf(principal)))) return true
      for (const request of await records().waiting())
        if (await mayRead(principal, request, undefined)) return true
      return false
    },

    /** The request a workspace waits on, or is approved by, if any, and its earlier ones, newest first. */
    async ofWorkspace(
      principal: Principal,
      workspace: Workspace,
    ): Promise<{ request: WorkspaceRequestView | null; past: WorkspaceRequestView[] }> {
      const all = await records().forWorkspace(workspace.id, 10)
      const waiting = all.find(requestOpen)
      const past = all.filter((r) => r !== waiting)
      // Story 697: the request its people see, waiting or last sent back, with where it stands.
      const shown = waiting ?? (past[0]?.state === 'sent-back' ? past[0] : undefined)
      const withStanding = async (r: WorkspaceRequest) => {
        const seen = await view(principal, r, workspace)
        if (r !== shown) return seen
        return {
          ...seen,
          standing: await standing(principal, r, workspace),
          ...(r.state === 'approved' && workspace.state === 'open'
            ? { changedInMain: (await options.changedInMain?.(workspace)) ?? [] }
            : {}),
        }
      }
      return {
        request: waiting ? await withStanding(waiting) : null,
        past: await Promise.all(past.map(withStanding)),
      }
    },

    /**
     * Requests waiting, oldest first, then those approved and not merged; or ended, newest first;
     * `mine` keeps those waiting on this person. Only those they may read (story 854).
     */
    async list(
      principal: Principal,
      asked: { history?: boolean; mine?: boolean; skip?: number; take?: number },
    ): Promise<{ total: number; items: WorkspaceRequestView[] }> {
      const skip = asked.skip ?? 0
      const take = asked.take ?? 100
      if (asked.history) {
        const page = await records().finished(
          skip,
          take,
          principal.isAdmin ? undefined : readerOf(principal),
        )
        return {
          total: page.total,
          items: await Promise.all(page.items.map((r) => view(principal, r))),
        }
      }
      const open = [
        ...(await records().waiting()),
        ...(asked.mine ? [] : await records().approved()),
      ]
      const reads = principal.isAdmin
        ? open.map(() => true)
        : await Promise.all(
            open.map(async (r) => mayRead(principal, r, await workspaces.byId(r.workspaceId))),
          )
      const shown = await Promise.all(
        open.filter((_, i) => reads[i]).map((r) => view(principal, r)),
      )
      const kept = asked.mine ? shown.filter((r) => r.can.decide) : shown
      return { total: kept.length, items: kept.slice(skip, skip + take) }
    },

    /** A workspace waiting for approval, or approved and not merged, by its key or its name, for an approver who is not in it. */
    async waitingWorkspace(ref: string): Promise<Workspace | undefined> {
      const wanted = ref.trim().toLowerCase()
      for (const request of [...(await records().waiting()), ...(await records().approved())]) {
        const found = await workspaces.byId(request.workspaceId)
        if (found?.state !== 'open') continue
        if (found.key === wanted || found.name.toLowerCase() === wanted) return found
      }
      return undefined
    },
  }
}

export type WorkspaceRequests = ReturnType<typeof createWorkspaceRequests>
