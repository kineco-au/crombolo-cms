/**
 * Running a workspace's merge into Main (story 380): in one transaction under
 * the content tree's lock, each page the workspace changed is saved in Main
 * with the fields it takes, published as the workspace left it, and each move,
 * reorder and delete is done; then the workspace is closed. Anything refused
 * undoes all of it. A rehearsal runs the same and undoes it on purpose.
 */
import { type DocumentValue, normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  ACCESS_PREFIX,
  appendCacheInstruction,
  type ChangeItemInput,
  ChangeRepository,
  type ContentKind,
  ContentTypeRepository,
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  FolderRepository,
  Locks,
  type PageAccess,
  PagesInHand,
  PublicAccessRepository,
  ReadAhead,
  type ScheduleEntryAt,
  type ServedLanguage,
  type StagedChange,
  SystemNodes,
  siblingsPath,
  TransferRunRepository,
  type Workspace,
  WorkspaceRepository,
} from '@crombolo/data'
import type { Actor } from './actor.ts'
import type { DocumentEvent, EventSink } from './events.ts'
import {
  fieldWords,
  type MergeConflict,
  type MergeFinding,
  type MergePlan,
  mergeBlockers,
  type PageMergePlan,
  planWorkspaceMerge,
} from './workspace-merge.ts'

export interface WorkspaceMergeOptions {
  db: Db
  repository?: DocumentRepositoryOptions
  events: EventSink
  actor: Actor
  /** The user's id, for the events a merge writes; the user's key, for the workspace's record. */
  userId?: number
  userKey: string
  /** The findings the person accepted, by id. */
  accepted?: readonly string[]
  /**
   * Why the merge may not publish a page itself: a workflow covers it. Such a
   * page is saved in Main and sent for approval once the merge commits.
   */
  publishRefusal?(key: string, action: 'publish' | 'unpublish'): Promise<string | undefined>
  /** The same of several pages, by key; one the merge may publish is absent. */
  publishRefusals?(
    keys: readonly string[],
    action: 'publish' | 'unpublish',
  ): Promise<ReadonlyMap<string, string>>
  /** Run it all and undo it: what a merge would do, with every refusal it would meet. */
  rehearse?: boolean
  /**
   * A workspace's files (story 376): what merging them would write and what
   * conflicts, then writing them on the merge's transaction, before its pages.
   */
  files?: WorkspaceFileMerging
  /**
   * The identity the change it records takes (story 383): a change brought from
   * another site keeps its own. By default a whole workspace's own key, so one
   * exported before it merged is known as the same change.
   */
  changeKey?: string
  /**
   * The changes from other sites this merge applies, recorded so each is applied once
   * (story 383). The schedules each one staged are set with it (story 423).
   */
  appliedChanges?: ReadonlyArray<{ key: string; name: string | null }>
  /** Story 462: findings the server makes of a workspace, by its id, accepted as the merge's own. */
  findings?: ReadonlyMap<number, readonly MergeFinding[]>
  /**
   * Story 664: approved to go live later: each page's publish and take-down is scheduled for
   * this time through the page's schedules, rather than done at the merge.
   */
  publishAt?: Date
}

/** How a merge plans and writes a workspace's files, which the server knows. */
export interface WorkspaceFileMerging {
  /**
   * `conflicts` refuse the merge outright; `findings` until each is accepted by
   * its id or its kind (story 382).
   */
  plan(
    workspaceId: number,
    tx: Db,
  ): Promise<{
    conflicts: string[]
    findings: Array<{ id: string; kind: string; says: string }>
    ready: unknown
  }>
  /**
   * Writes them, each through `undo` so an undone merge puts it back; `items` are
   * each file's text before and after, for the change it records.
   */
  apply(
    tx: Db,
    ready: unknown,
    undo: MergeUndo,
  ): Promise<{
    after(): Promise<void>
    items?: ChangeItemInput[]
    /** On the same transaction, once the workspace's pages and media are in Main. */
    afterPages?(): Promise<void>
  }>
}

/**
 * What a merge wrote outside its transaction, and how to put each back (story 559):
 * an undone merge, or one cut off as it stalled, leaves no file behind, and one
 * cut off writes nothing more.
 */
export class MergeUndo {
  #restores: Array<() => void> = []
  #undone = false

  /** Runs `write`, which returns what puts it back; refused once the merge is undone. */
  keep(write: () => () => void): void {
    if (this.#undone) throw new Error('The merge was undone, so it writes nothing more.')
    this.#restores.push(write())
  }

  undo(): void {
    this.#undone = true
    for (const restore of this.#restores.reverse()) restore()
    this.#restores = []
  }
}

export type WorkspaceMergeOutcome =
  | {
      ok: true
      merged: Array<{ key: string; name: string; published: boolean; unpublished: boolean }>
      /** Pages a workflow covers: saved in Main, to be sent for approval. */
      forApproval: Array<{
        key: string
        name: string
        action: 'publish' | 'unpublish'
        cultures: string[] | null
        /** Story 423: the times it is to be published or taken down at, once approved. */
        schedule?: ScheduleEntryAt[]
      }>
      done: Array<{ key: string | null; name: string; kind: string }>
      rehearsed: boolean
      /** The change it was recorded as (story 381). */
      changeId?: string
    }
  | { ok: false; blockers: string[]; plan: MergePlan }

/** A page whose schedule a workspace set, as its merge carries it (story 414). */
interface ScheduledPage {
  nodeId: number
  key: string
  name: string
  entries: ScheduleEntryAt[]
}

/** Whether two schedules are the same, entry by entry. Pure. */
const sameSchedule = (a: unknown, b: unknown) => JSON.stringify(a ?? []) === JSON.stringify(b ?? [])

/** Where a deleted page's state is kept among its change's items (story 383). */
/** Story 492: the finding for the pages a staged change places where its type is not allowed. */
export const MISPLACED_PAGES = 'misplaced-pages'

export const REMOVED_PAGE_PREFIX = 'pages/'

/** Story 411: what a merge of a person's own page alone does, as its change is named and announced. */
export type OnlyKind = 'publish' | 'unpublish' | 'move' | 'reorder' | 'delete'

/**
 * `only`: the pages of a person's own workspace that go alone (story 380), with what waits
 * for a merge of them: a move, a reorder or a delete (story 411).
 */
export interface OnlyOptions {
  only?: string | readonly string[]
  onlyKind?: OnlyKind
}

const onlyKeys = (only: OnlyOptions['only']): ReadonlySet<string> | undefined =>
  only === undefined ? undefined : new Set(typeof only === 'string' ? [only] : only)

const ONLY_NAMES: Record<OnlyKind, string> = {
  publish: 'Published',
  unpublish: 'Unpublished',
  move: 'Moved',
  reorder: 'Reordered',
  delete: 'Deleted',
}

/** Records a merge as a change (story 381): its name, who made and merged it, its files and pages. */
async function recordChange(
  tx: Db,
  list: readonly Workspace[],
  options: WorkspaceMergeOptions & OnlyOptions,
  items: readonly ChangeItemInput[],
  pages: readonly PageChange[],
  merged: Done['merged'],
  done: Done['done'] = [],
): Promise<string> {
  const changes = new ChangeRepository(tx)
  const first = list[0] as Workspace
  const name =
    options.only !== undefined
      ? `${ONLY_NAMES[options.onlyKind ?? 'publish']} "${merged[0]?.name ?? done[0]?.name ?? 'a page'}"`
      : list.map((w) => w.name).join(', ')
  // Story 436: a change another workspace's merge applied already is held, and not again.
  const held = await changes.held((options.appliedChanges ?? []).map((c) => c.key))
  const isHeld = (key: string) => held.has(normaliseUuid(key))
  const id = await changes.begin({
    kind: 'merge',
    name,
    madeBy: first.ownerKey,
    appliedBy: options.userKey,
    workspaceKey: first.key,
    key:
      (options.changeKey && !isHeld(options.changeKey) ? options.changeKey : undefined) ??
      (list.length === 1 && options.only === undefined ? first.key : undefined),
  })
  for (const applied of options.appliedChanges ?? [])
    if (!isHeld(applied.key)) await changes.applied(applied, id)
  await changes.items(id, items)
  const runs = new TransferRunRepository(tx)
  await runs.recordAll(
    pages.map((page) => ({
      runId: id,
      nodeKey: page.key,
      kind: page.kind,
      action: page.action,
      beforeEventId: page.beforeEventId,
      beforePublishedEventId: page.beforePublishedEventId,
      servedBefore: page.servedBefore,
      eventId: page.eventId,
    })),
  )
  await runs.finish(id, pages.length)
  return id
}

/** A page's events before and after a merge, which its change records (story 381). */
interface PageChange {
  key: string
  kind: ContentKind
  action: 'create' | 'update' | 'recycle'
  beforeEventId: number | null
  beforePublishedEventId: number | null
  servedBefore?: ServedLanguage[]
  eventId: number | null
}

class Rehearsed extends Error {}

/** Main's definitions, the merge's files laid over them, refuse what the merge would write. */
class Undone extends Error {}

/** The plan for a workspace's merge as things stand, without writing anything. */
export async function previewWorkspaceMerge(
  db: Db,
  repository: DocumentRepositoryOptions | undefined,
  workspace: Workspace,
): Promise<MergePlan> {
  return planFor(new DocumentRepository(db, repository), new WorkspaceRepository(db), workspace, db)
}

/** What a workspace's merge would ask about these of Main's pages, as they stand now. */
export async function workspaceConflicts(
  db: Db,
  repository: DocumentRepositoryOptions | undefined,
  workspace: Workspace,
  nodeIds: readonly number[],
): Promise<MergeConflict[]> {
  const shared = new DocumentRepository(db, repository)
  const pages = []
  for (const kind of KINDS)
    pages.push(
      ...(await shared.ofKind(kind).inWorkspace(workspace.id).workspaceMergePages(nodeIds)),
    )
  return planWorkspaceMerge(pages, [], new Map()).conflicts
}

/** The kinds a workspace holds, in the order a merge writes them: what pages use, first (story 390). */
const KINDS = ['element', 'media', 'blueprint', 'document'] as const

/** What each pending change's node is, by its object type. */
const KIND_OF: Record<string, (typeof KINDS)[number]> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.WorkspaceDocument]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.WorkspaceMedia]: 'media',
  [ObjectTypes.Element]: 'element',
  [ObjectTypes.WorkspaceElement]: 'element',
  [ObjectTypes.DocumentBlueprint]: 'blueprint',
  [ObjectTypes.WorkspaceDocumentBlueprint]: 'blueprint',
}

const BINS: readonly number[] = [
  SystemNodes.ContentRecycleBin,
  SystemNodes.MediaRecycleBin,
  SystemNodes.ElementRecycleBin,
]

async function planFor(
  shared: DocumentRepository,
  workspaces: WorkspaceRepository,
  workspace: Workspace,
  db: Db,
): Promise<MergePlan> {
  const pages = []
  for (const kind of KINDS)
    pages.push(...(await shared.ofKind(kind).inWorkspace(workspace.id).workspaceMergePages()))
  const pending = await workspaces.pending(workspace.id)
  const where = new Map<number, { parentId: number; head: number | null }>()
  const reads = new ReadAhead()
  reads.expect(
    'id',
    pending.map((p) => p.nodeId),
  )
  reads.expect(
    'key',
    pages.flatMap((page) => (page.made ? (page.parentKey ?? []) : [])),
  )
  const reader = shared.reading({ pages: reads })
  for (const p of pending) {
    if (p.key === null) continue
    const node = await reader.nodes.byId(p.nodeId)
    if (!node) continue
    const kind = KIND_OF[node.objectType ?? ''] ?? 'document'
    p.objectKind = kind
    // Story 430: a move recorded while the page stood in the bin takes it out.
    const leaves = p.kind === 'move' && p.baseParentId !== null && BINS.includes(p.baseParentId)
    if (!node.trashed || leaves)
      where.set(p.nodeId, {
        parentId: node.parentId,
        head: await reader.ofKind(kind).sharedHeadEvent(node.id),
      })
  }
  const plan = planWorkspaceMerge(pages, pending, where)
  plan.findings.push(...(await sharedNoLongerFits(reader, db, plan)))
  return plan
}

/**
 * What Main changed under a workspace's pages since: a parent it sent to the recycle
 * bin, which blocks a page made beneath it, and a property it retired that the workspace
 * gave a value, which is accepted by name and kept on the retired property.
 */
async function sharedNoLongerFits(
  shared: DocumentRepository,
  db: Db,
  plan: MergePlan,
): Promise<MergeFinding[]> {
  const out: MergeFinding[] = []
  const types = new ContentTypeRepository(db)
  const retiredOf = new Map<string, Set<string>>()
  for (const { page, name, take } of plan.pages) {
    if (page.made && page.parentKey) {
      const parent = await shared.nodes.byKey(page.parentKey)
      if (parent?.trashed)
        out.push({
          id: `parent-in-bin:${page.key}`,
          key: page.key,
          name,
          blocking: true,
          says: `"${name}" is made under "${parent.text ?? page.parentKey}", which was moved to the recycle bin in Main: move it somewhere else in the workspace first.`,
        })
    }
    const typeKey = normaliseUuid(page.contentTypeKey)
    if (!retiredOf.has(typeKey)) {
      const live = new Set((await types.byKey(typeKey))?.properties.map((p) => p.alias) ?? [])
      retiredOf.set(
        typeKey,
        new Set(
          (await types.retiredProperties(typeKey)).map((r) => r.alias).filter((a) => !live.has(a)),
        ),
      )
    }
    const retired = retiredOf.get(typeKey) as Set<string>
    for (const alias of new Set(take.flatMap((f) => (f.value ? [f.value.alias] : []))))
      if (retired.has(alias))
        out.push({
          id: `value-on-removed-property:${page.key}|${alias}`,
          key: page.key,
          name,
          says: `"${name}": ${alias} was removed from its type in Main. The workspace's value is kept with the removed property, and comes back if the property is restored. Accept "value-on-removed-property" to go ahead.`,
        })
  }
  return out
}

/** The save a page's plan makes in Main: the fields it takes, the rest as Main has them. */
function saveOf(plan: PageMergePlan, userId: number | undefined) {
  const { page } = plan
  const taken = new Set(plan.take.map((f) => f.field))
  const pick = (field: string) => {
    const f = page.fields.find((x) => x.field === field)
    if (!f) return undefined
    return taken.has(field) ? f.mine : f.theirs
  }
  // A save sends every value: one it leaves out is cleared. One on a property Main
  // retired was accepted by name before the merge went ahead, and is kept on it.
  const values: DocumentValue[] = page.fields.flatMap((f) =>
    f.value ? [{ ...f.value, value: (taken.has(f.field) ? f.mine : f.theirs) ?? null }] : [],
  )
  const name = String(pick('@name') ?? plan.name)
  const variants =
    page.cultures.length > 0
      ? page.cultures.map((c) => ({
          culture: c.iso,
          segment: null,
          name: String(pick(`@name:${c.iso}`) ?? name),
        }))
      : [{ culture: null, segment: null, name }]
  const template = pick('@template')
  return {
    key: page.key,
    contentTypeKey: page.contentTypeKey,
    componentKey: typeof template === 'string' ? template : null,
    parentKey: page.parentKey,
    values,
    variants,
    keepRetired: true,
    ...(userId === undefined ? {} : { userId }),
  }
}

type Done = Extract<WorkspaceMergeOutcome, { ok: true }>

/** Fields two workspaces both take for one page, with different values: named before anything merges. */
function betweenThem(plans: ReadonlyArray<{ workspace: Workspace; plan: MergePlan }>): string[] {
  const taken = new Map<string, { workspace: string; value: unknown; name: string }>()
  const out: string[] = []
  for (const { workspace, plan } of plans)
    for (const page of plan.pages)
      for (const field of page.take) {
        const id = `${page.page.key}|${field.field}`
        const before = taken.get(id)
        if (!before)
          taken.set(id, { workspace: workspace.name, value: field.mine, name: page.name })
        else if (JSON.stringify(before.value ?? null) !== JSON.stringify(field.mine ?? null))
          out.push(
            `"${page.name}": ${fieldWords(field.field)} is changed differently in "${before.workspace}" and "${workspace.name}"; settle it in one of them.`,
          )
      }
  return out
}

/**
 * Merges workspaces into Main, all of them or none: each is planned against
 * Main as the ones before it left it. With `only`, one page of one workspace
 * goes (a person's own, story 380), and the workspace stays open.
 */
export async function runWorkspaceMerge(
  chosen: Workspace | readonly Workspace[],
  options: WorkspaceMergeOptions & OnlyOptions,
): Promise<WorkspaceMergeOutcome> {
  const list = Array.isArray(chosen) ? chosen : [chosen as Workspace]
  const documents = new DocumentRepository(options.db, options.repository)
  const events: DocumentEvent[] = []
  let outcome: WorkspaceMergeOutcome | undefined
  const written: Array<{ after(): Promise<void> }> = []
  const undo = new MergeUndo()
  // Files sync Main's schema, which takes the schema lock: taken first, as every
  // schema write takes it before the content tree's.
  const files = options.only === undefined ? options.files : undefined
  // Media is written too (story 390), under its own tree's lock.
  const locked = <T>(fn: () => Promise<T>) => {
    const media = () => options.db.locks.withLock(Locks.MediaTree, fn)
    return files ? options.db.locks.withLock(Locks.Schema, media) : media()
  }
  try {
    await locked(() =>
      documents.atomically(async (shared, tx) => {
        const workspaces = new WorkspaceRepository(tx)
        const only = onlyKeys(options.only)
        const narrowed = (plan: MergePlan): MergePlan =>
          only === undefined
            ? plan
            : {
                pages: plan.pages.filter((p) => only.has(p.page.key)),
                // Story 411: what waits for the merge of those pages goes with them.
                pending:
                  options.onlyKind && options.onlyKind !== 'publish'
                    ? plan.pending.filter((p) => p.pending.key !== null && only.has(p.pending.key))
                    : [],
                conflicts: plan.conflicts.filter((c) => c.key !== null && only.has(c.key)),
                findings: plan.findings.filter((f) => f.key !== null && only.has(f.key)),
              }
        const first: Array<{ workspace: Workspace; plan: MergePlan }> = []
        for (const workspace of list) {
          const plan = await planFor(shared, workspaces, workspace, tx)
          const more = options.findings?.get(workspace.id) ?? []
          first.push({
            workspace,
            plan: narrowed({ ...plan, findings: [...plan.findings, ...more] }),
          })
        }
        const filePlans: unknown[] = []
        const fileBlockers: string[] = []
        for (const workspace of list) {
          const planned = files
            ? await files.plan(workspace.id, tx)
            : { conflicts: [], findings: [], ready: null }
          filePlans.push(planned.ready)
          const accepted = options.accepted ?? []
          for (const c of [
            ...planned.conflicts,
            ...planned.findings
              .filter((f) => !accepted.includes(f.id) && !accepted.includes(f.kind))
              .map((f) => f.says),
          ])
            fileBlockers.push(list.length > 1 ? `In "${workspace.name}": ${c}` : c)
        }
        // A page alone cannot go without the media or Library items it uses that only
        // the workspace has (story 390): they come with the whole workspace.
        if (options.only !== undefined)
          for (const workspace of list) {
            const own = await tx.q
              .selectFrom('node')
              .select(['unique_id', 'text'])
              .where('workspace_id', '=', workspace.id)
              .where('node_object_type', 'in', [
                ObjectTypes.WorkspaceMedia,
                ObjectTypes.WorkspaceElement,
              ])
              .execute()
            for (const { plan } of first)
              for (const page of plan.pages) {
                const text = JSON.stringify(page.page.fields.map((f) => f.mine)).toLowerCase()
                for (const item of own) {
                  const key = String(item.unique_id).toLowerCase()
                  if (text.includes(key) || text.includes(key.replaceAll('-', '')))
                    fileBlockers.push(
                      `"${page.name}" uses "${item.text ?? key}", which is only in the workspace: merge the workspace to bring both.`,
                    )
                }
              }
          }
        // A page alone cannot go before the type it is made of (story 376).
        if (options.only !== undefined)
          for (const { plan } of first)
            for (const page of plan.pages)
              if (page.page.made && (await shared.madeOfWorkspaceType(page.page.nodeId)))
                fileBlockers.push(
                  `"${page.name}" is of a type made in the workspace: merge the workspace to bring both.`,
                )
        // Story 414: the schedules each workspace set, and any Main changed since.
        const schedules: ScheduledPage[][] = []
        const scheduleBlockers: string[] = []
        for (const workspace of list) {
          const planned: ScheduledPage[] = []
          for (const row of await workspaces.scheduled(workspace.id)) {
            if (only !== undefined && !only.has(row.key)) continue
            const entries = await shared.inWorkspace(workspace.id).scheduleEntries(row.key)
            const now = await shared.scheduleEntries(row.key)
            if (
              !sameSchedule(now, row.base) &&
              !sameSchedule(now, entries) &&
              !(options.accepted ?? []).includes('schedule-changed')
            )
              scheduleBlockers.push(
                `"${row.name}": its schedule was changed in Main since. Accept "schedule-changed" to set it as the workspace has it.`,
              )
            planned.push({ nodeId: row.nodeId, key: row.key, name: row.name, entries })
          }
          schedules.push(planned)
        }
        // Story 460: a rule a page takes names its sign-in and error pages, which Main must have.
        const accessBlockers: string[] = []
        const madeHere = new Set(
          first.flatMap(({ plan }) =>
            plan.pages.filter((p) => p.page.made).map((p) => normaliseUuid(p.page.key)),
          ),
        )
        for (const { plan } of first)
          for (const page of plan.pages) {
            const rule = takenAccess(page)
            if (!rule) continue
            for (const [key, what] of [
              [rule.loginNode, 'sign-in'],
              [rule.errorNode, 'error'],
            ] as const)
              if (!madeHere.has(normaliseUuid(key)) && !(await shared.nodes.byKey(key)))
                accessBlockers.push(
                  `"${page.name}": who may see it names its ${what} page (${key}), which Main does not have.`,
                )
          }
        const blockers = [
          ...accessBlockers,
          ...scheduleBlockers,
          ...fileBlockers,
          ...betweenThem(first),
          ...first.flatMap(({ workspace, plan }) =>
            mergeBlockers(plan, options.accepted ?? []).map((b) =>
              list.length > 1 ? `In "${workspace.name}": ${b}` : b,
            ),
          ),
        ]
        if (blockers.length > 0) {
          outcome = { ok: false, blockers, plan: first[0]?.plan as MergePlan }
          return
        }
        const merging = list.map((w) => w.id)
        const waiting: Array<{ event: DocumentEvent; at: Date }> = []
        /** Writes what was recorded, as the pages stand now: before anything moves or goes. */
        const flush = async () => {
          const some = waiting.splice(0)
          if (some.length === 0) return
          if (options.events.recordAll)
            await options.events.recordAll(tx, some, options.actor, merging)
          else for (const { event } of some) await options.events.record(tx, event, options.actor)
        }
        const later = async (event: DocumentEvent) => {
          events.push(event)
          waiting.push({ event, at: new Date() })
        }
        const record = async (event: DocumentEvent) => {
          await later(event)
          await flush()
        }
        const merged: Done['merged'] = []
        const refusals: string[] = []
        const scheduled: string[] = []
        const forApproval: Done['forApproval'] = []
        const done: Done['done'] = []
        const pages: PageChange[] = []
        const items: ChangeItemInput[] = []
        const applying = new Set((options.appliedChanges ?? []).map((c) => c.key))
        /**
         * A page's schedule set in Main and held by the merge's change. Story 423: one a
         * workflow covers is not set: its times go with the approval its publish waits for.
         */
        const schedule = async (
          repo: DocumentRepository,
          page: { key: string; name: string; kind: ContentKind; entries: ScheduleEntryAt[] },
        ): Promise<boolean> => {
          if (!merged.some((m) => m.key === page.key))
            merged.push({ key: page.key, name: page.name, published: false, unpublished: false })
          const action = page.entries.some((e) => e.publishTime)
            ? 'publish'
            : page.entries.some((e) => e.unpublishTime)
              ? 'unpublish'
              : undefined
          const waiting = forApproval.find((f) => f.key === page.key && f.action === 'publish')
          if (action && waiting) {
            waiting.schedule = page.entries
            return false
          }
          if (action && (await options.publishRefusal?.(page.key, action))) {
            forApproval.push({
              key: page.key,
              name: page.name,
              action,
              cultures: page.entries.some((e) => e.culture === null)
                ? null
                : page.entries.flatMap((e) => (e.culture === null ? [] : [e.culture])),
              schedule: page.entries,
            })
            return false
          }
          const had = await repo.scheduleEntries(page.key)
          await repo.setSchedule(page.key, [
            ...had
              .filter((h) => !page.entries.some((e) => e.culture === h.culture))
              .map((h) => ({ culture: h.culture, publishTime: null, unpublishTime: null })),
            ...page.entries.map((e) => ({
              culture: e.culture,
              publishTime: e.publishTime ? new Date(e.publishTime) : null,
              unpublishTime: e.unpublishTime ? new Date(e.unpublishTime) : null,
            })),
          ])
          await record({ type: 'scheduled', key: page.key })
          const path = `schedules/${page.key}`
          const held = items.findIndex((i) => i.path === path)
          if (held >= 0) items.splice(held, 1)
          items.push({
            path,
            kind: 'page',
            class: 'none',
            before: null,
            after: JSON.stringify(page.entries),
          })
          if (!pages.some((p) => p.key === page.key)) {
            const at = await repo.eventMarkers(page.key)
            pages.push({
              key: page.key,
              kind: page.kind,
              action: 'update',
              beforeEventId: at?.head ?? null,
              beforePublishedEventId: at?.published ?? null,
              servedBefore: at?.served,
              eventId: at?.head ?? null,
            })
          }
          return true
        }
        for (const [n, workspace] of list.entries()) {
          // Its files first, so its pages are written against the types they need.
          let afterPages: (() => Promise<void>) | undefined
          if (files) {
            const applied = await files.apply(tx, filePlans[n], undo)
            written.push(applied)
            items.push(...(applied.items ?? []))
            afterPages = applied.afterPages
          }
          // Each after the first is planned again against Main as the ones before left it.
          const plan =
            n === 0
              ? (first[0] as { plan: MergePlan }).plan
              : narrowed(await planFor(shared, workspaces, workspace, tx))
          const writer = shared.reading({
            settled: new ReadAhead(),
            transaction: new PagesInHand(),
          })
          const timed: Parameters<typeof apply>[5]['timed'] = new Map()
          await apply(writer, tx, plan, record, options, {
            later,
            timed,
            async written() {
              await flush()
              await writer.finishPages()
            },
            merged,
            forApproval,
            done,
            pages,
            removed: items,
            refuse: (says) =>
              refusals.push(list.length > 1 ? `In "${workspace.name}": ${says}` : says),
            misplacedAccepted: () =>
              Boolean(workspace.stagedChanges?.length) &&
              (options.accepted ?? []).includes(MISPLACED_PAGES),
          })
          for (const change of workspace.stagedChanges ?? [])
            if (applying.has(change.key)) await fileInFolders(shared, tx, change.filed ?? [])
          // Story 544: settings name media the workspace made, so they follow its pages.
          await afterPages?.()
          // Story 425: each page it made or moved, with its parent's children in order now.
          const placed = [
            ...plan.pages
              .filter((p) => p.page.made && p.page.kind === 'document')
              .map((p) => p.page.key),
            ...plan.pending.flatMap(({ pending }) =>
              pending.kind === 'move' && pending.key !== null ? [pending.key] : [],
            ),
          ]
          // A parent's children are listed once, where its last page stood among them.
          const parentOf = new ReadAhead()
          parentOf.expect('key', placed.map(normaliseUuid))
          const reader = shared.reading({ pages: parentOf })
          const parents = new Map<string, string | null>()
          for (const key of placed) {
            const node = await reader.nodes.byKey(key)
            if (!node || !reader.sees(node)) continue
            const parent = node.parentId > 0 ? await reader.nodes.byId(node.parentId) : undefined
            const parentKey = parent?.key ?? null
            const path = siblingsPath(parentKey)
            parents.delete(path)
            parents.set(path, parentKey)
          }
          for (const [path, parentKey] of parents) {
            const held = items.findIndex((i) => i.path === path)
            if (held >= 0) items.splice(held, 1)
            items.push({
              path,
              kind: 'page',
              class: 'none',
              before: null,
              after: JSON.stringify(
                (await shared.children(parentKey, 0, 10_000)).items.map((n) =>
                  normaliseUuid(n.key),
                ),
              ),
            })
          }
          // Story 423: the schedules of the changes staged in it, each naming its change.
          for (const change of workspace.stagedChanges ?? []) {
            if (!applying.has(change.key)) continue
            for (const page of change.schedules ?? []) {
              const repo = shared.ofKind(page.kind as ContentKind)
              const here = await repo.byKey(page.key)
              if (!here || here.isTrashed) continue
              const name =
                (here.variants.find((v) => v.culture === null) ?? here.variants[0])?.name ??
                page.key
              if (await schedule(repo, { ...page, kind: page.kind as ContentKind, name }))
                await repo.scheduleSetBy(page.key, change.key)
            }
          }
          // Story 664: what an approval for a later time publishes and takes down, scheduled.
          for (const page of timed.values()) {
            const repo = shared.ofKind('document')
            if (await schedule(repo, { ...page, kind: 'document' })) scheduled.push(page.key)
          }
          // Story 414: its schedules set in Main, and held by its change.
          for (const page of schedules[n] ?? []) {
            if (await schedule(shared, { ...page, kind: 'document' })) scheduled.push(page.key)
            if (options.only !== undefined) await workspaces.dropSchedule(workspace.id, page.nodeId)
          }
          if (options.only === undefined)
            await workspaces.closeMerged(workspace.id, options.userKey)
          else {
            for (const page of plan.pages)
              if (!page.page.made) await workspaces.dropPage(workspace.id, page.page.nodeId)
            for (const { pending } of plan.pending)
              await workspaces.dropPending(workspace.id, pending.nodeId)
          }
        }
        // What Main's definitions refuse of what was written: named, and all of it undone.
        if (refusals.length > 0) {
          outcome = { ok: false, blockers: refusals, plan: first[0]?.plan as MergePlan }
          throw new Undone()
        }
        // Story 381: the merge is a change, its files and pages each with before and after.
        const changeId = await recordChange(tx, list, options, items, pages, merged, done)
        // Story 414: each schedule it set names it, for when it fires.
        if (scheduled.length > 0) {
          const made = await new ChangeRepository(tx).byId(changeId)
          if (made) for (const key of scheduled) await shared.scheduleSetBy(key, made.key)
        }
        // Story 400: each workspace the merge closed, announced with the change it made.
        if (options.only === undefined) {
          const made = await new ChangeRepository(tx).byId(changeId)
          if (made)
            for (const workspace of list)
              await workspaces.announceMerged(
                workspace.id,
                { key: made.key, name: made.name },
                options.userKey ?? null,
              )
        }
        const alone = options.only === undefined ? undefined : merged[0]
        const kind = options.onlyKind ?? 'publish'
        if (options.only !== undefined && kind !== 'publish') {
          // Story 411: announced as what it did, naming the page a delete took.
          const first = done.find((d) => d.key !== null) ?? merged[0]
          if (first?.key)
            await options.events.ownPublished?.(
              tx,
              {
                changeId,
                key: first.key,
                kind,
                ...(kind === 'delete' ? { page: { key: first.key, name: first.name } } : {}),
              },
              options.actor,
            )
        } else if (alone && (alone.published || scheduled.includes(alone.key))) {
          // Story 414: a page only scheduled is announced as one published is; story 417:
          // saying so, with its times, and a publish that set a time carrying them.
          const times = schedules.flat().find((p) => p.key === alone.key)?.entries
          await options.events.ownPublished?.(
            tx,
            {
              changeId,
              key: alone.key,
              ...(alone.published ? {} : { kind: 'schedule' as const }),
              ...(times ? { schedule: times } : {}),
            },
            options.actor,
          )
        }
        outcome = {
          ok: true,
          merged,
          forApproval,
          done,
          rehearsed: options.rehearse === true,
          changeId,
        }
        if (options.rehearse) throw new Rehearsed()
      }),
    )
  } catch (error) {
    // The database is as it was: so are the files.
    undo.undo()
    if (!(error instanceof Rehearsed) && !(error instanceof Undone)) throw error
    return outcome as WorkspaceMergeOutcome
  }
  for (const w of written) await w.after()
  if (outcome?.ok) for (const event of events) options.events.afterCommit?.(event, options.actor)
  return outcome as WorkspaceMergeOutcome
}

const FOLDERS = {
  element: [ObjectTypes.ElementContainer, ObjectTypes.Element],
  blueprint: [ObjectTypes.DocumentBlueprintContainer, ObjectTypes.DocumentBlueprint],
} as const

/**
 * Story 616: makes the folders Main lacks for what a staged change put in them, and files
 * each item there, unless somebody has placed it elsewhere since.
 */
async function fileInFolders(
  shared: DocumentRepository,
  tx: Db,
  filed: NonNullable<StagedChange['filed']>,
): Promise<void> {
  for (const item of filed) {
    const repo = shared.ofKind(item.kind)
    const node = await repo.nodes.byKey(item.key)
    if (!node || node.trashed || node.workspaceId !== null) continue
    const parent = node.parentId > 0 ? await repo.nodes.byId(node.parentId) : undefined
    if ((parent?.key ?? null) !== item.from) continue
    const [container, holds] = FOLDERS[item.kind]
    const folders = new FolderRepository(tx, container, holds)
    let into: string | null = null
    for (const folder of item.folders) {
      const here = await repo.nodes.byKey(folder.key)
      if (here && (here.objectType !== container || here.trashed)) break
      if (!here) await folders.create({ key: folder.key, name: folder.name, parentKey: into })
      into = folder.key
    }
    if (into !== null) await repo.move(item.key, into)
  }
}

/** Story 460: the rule a page's plan takes, when it takes one: `null` removes Main's. */
function takenAccess(plan: PageMergePlan): PageAccess | null | undefined {
  const field = plan.take.find((f) => f.field === '@access')
  return field ? ((field.mine ?? null) as PageAccess | null) : undefined
}

/** One workspace's plan, written into Main through its own save, publish, move and delete. */
async function apply(
  sharedAll: DocumentRepository,
  tx: Db,
  plan: MergePlan,
  record: (event: DocumentEvent) => Promise<void>,
  options: WorkspaceMergeOptions,
  out: Pick<Done, 'merged' | 'forApproval' | 'done'> & {
    /** Story 664: what is published or taken down later, by page, as its schedule. */
    timed: Map<string, { key: string; name: string; entries: ScheduleEntryAt[] }>
    pages: PageChange[]
    removed: ChangeItemInput[]
    /** Records an event with those of the other pages written. */
    later(event: DocumentEvent): Promise<void>
    /** The pages are written: what was recorded of them, and what is to be indexed, goes in. */
    written(): Promise<void>
    /** What Main's definitions refuse of a page as it is written: the merge is undone. */
    refuse(says: string): void
    /** Story 492: whether a page standing where its type is not allowed was accepted there. */
    misplacedAccepted?(): boolean
  },
): Promise<void> {
  const keyOf = async (id: number | null) =>
    id === null || id === SystemNodes.Root ? null : ((await sharedAll.nodes.byId(id))?.key ?? null)
  const types = new ContentTypeRepository(tx)
  const refuseAt = (name: string, why: string) => {
    // Story 492: a staged change's page arrives where the change has it, once that is accepted.
    if (!out.misplacedAccepted?.()) out.refuse(`"${name}": ${why}`)
  }
  /** Why a page may not stand where it now is, as its parent's type allows children. */
  const misplaced = async (key: string, name: string) => {
    const page = await sharedAll.byKey(key)
    const why = page ? await types.placementRefusal(page.contentTypeKey, page.parentKey) : undefined
    if (why) refuseAt(name, why)
  }
  // Story 430: out of the recycle bin first, as a page in it cannot be published.
  const outOfBin = new Map<
    number,
    {
      from: { parentKey: string | null; trashed: boolean }
      before: Awaited<ReturnType<DocumentRepository['eventMarkers']>>
    }
  >()
  for (const { pending } of plan.pending) {
    if (pending.kind !== 'move' || pending.key === null) continue
    const shared = sharedAll.ofKind(pending.objectKind ?? 'document')
    const node = await shared.nodes.byId(pending.nodeId)
    if (!node?.trashed) continue
    const from = { parentKey: await keyOf(node.parentId ?? null), trashed: true }
    const before = await shared.eventMarkers(pending.key)
    await shared.move(pending.key, await keyOf(pending.targetParentId))
    await record({ type: 'moved', key: pending.key, from })
    outOfBin.set(pending.nodeId, { from, before })
  }
  const keys = plan.pages.map(({ page }) => normaliseUuid(page.key))
  /** The pages as they stand, for reading only: taken again once they are written. */
  const standing = () => {
    const pages = new ReadAhead()
    pages.expect('key', keys)
    return sharedAll.reading({ pages })
  }
  const start = standing()
  for (const kind of KINDS)
    await sharedAll
      .ofKind(kind)
      .adoptWorkspacePages(
        plan.pages.flatMap(({ page }) => (page.made && page.kind === kind ? [page.nodeId] : [])),
      )
  const placed = plan.pages.filter(({ page }) => page.made && page.kind === 'document')
  const placement = new Map(
    (
      await types.placementRefusals(
        placed.map(({ page }) => ({ typeKey: page.contentTypeKey, parentKey: page.parentKey })),
      )
    ).map((why, n) => [placed[n]?.page.key, why]),
  )
  // A page taken out of the bin above stands elsewhere now: it is asked about on its own.
  const refusals = async (action: 'publish' | 'unpublish') =>
    outOfBin.size === 0
      ? options.publishRefusals?.(
          plan.pages.flatMap((p) => (p[action] ? [normaliseUuid(p.page.key)] : [])),
          action,
        )
      : undefined
  const refused = { publish: await refusals('publish'), unpublish: await refusals('unpublish') }
  const refusal = async (key: string, action: 'publish' | 'unpublish') =>
    refused[action]
      ? refused[action].get(normaliseUuid(key))
      : options.publishRefusal?.(key, action)
  const takenDown: string[] = []
  // Nothing moves until every page is written, so where each is and its type are read once.
  await sharedAll.writingTogether(keys, async (writer) => {
    for (const pagePlan of plan.pages) {
      const { page } = pagePlan
      // Each kind through its own repository: pages, media, Library items (story 390).
      const shared = writer.ofKind(page.kind)
      const before = page.made ? undefined : await start.ofKind(page.kind).eventMarkers(page.key)
      if (page.made || pagePlan.take.some((f) => f.field !== '@access')) {
        const save = saveOf(pagePlan, options.userId)
        // Story 456: blocks the merged definitions no longer offer where the workspace put them.
        const taken = new Set(pagePlan.take.flatMap((f) => (f.value ? [f.value.alias] : [])))
        for (const error of await shared.validate(save, null, 'blocks'))
          if (page.made || taken.has(error.alias))
            out.refuse(`"${pagePlan.name}": ${error.alias}: ${error.messages.join(' ')}`)
        await shared.update(save, { answer: false })
        await out.later({ type: page.made ? 'created' : 'saved', key: page.key })
      }
      const why = placement.get(page.key)
      if (why) refuseAt(pagePlan.name, why)
      let published = false
      let unpublished = false
      // Story 664: approved for a later time, a page's publish and take-down wait for it.
      const at = page.kind === 'document' ? options.publishAt?.toISOString() : undefined
      const timed = (cultures: string[] | null, action: 'publish' | 'unpublish') => {
        const held = out.timed.get(page.key) ?? { key: page.key, name: pagePlan.name, entries: [] }
        for (const culture of cultures ?? [null]) {
          let entry = held.entries.find((e) => e.culture === culture)
          if (!entry) {
            entry = { culture, publishTime: null, unpublishTime: null }
            held.entries.push(entry)
          }
          if (action === 'publish') entry.publishTime = at as string
          else entry.unpublishTime = at as string
        }
        out.timed.set(page.key, held)
      }
      if (pagePlan.publish && at) timed(pagePlan.publish.cultures, 'publish')
      else if (pagePlan.publish) {
        const cultures = pagePlan.publish.cultures
        if (await refusal(page.key, 'publish'))
          out.forApproval.push({ key: page.key, name: pagePlan.name, action: 'publish', cultures })
        else {
          await shared.publish(page.key, cultures, { answer: false })
          await out.later({ type: 'published', key: page.key, cultures })
          published = true
        }
      }
      if (pagePlan.unpublish && at) timed(pagePlan.unpublish.cultures, 'unpublish')
      else if (pagePlan.unpublish) {
        const cultures = pagePlan.unpublish.cultures
        if (await refusal(page.key, 'unpublish'))
          out.forApproval.push({
            key: page.key,
            name: pagePlan.name,
            action: 'unpublish',
            cultures,
          })
        else {
          await shared.unpublish(page.key, cultures)
          await out.later({ type: 'unpublished', key: page.key, cultures })
          unpublished = true
          takenDown.push(page.key)
        }
      }
      out.merged.push({ key: page.key, name: pagePlan.name, published, unpublished })
      out.pages.push({
        key: page.key,
        kind: page.kind,
        action: page.made ? 'create' : 'update',
        beforeEventId: before?.head ?? null,
        beforePublishedEventId: before?.published ?? null,
        servedBefore: before?.served,
        eventId: null,
      })
    }
  })
  await out.written()
  const end = standing()
  const headOf = new Map<string, number | null>()
  for (const { page } of plan.pages)
    headOf.set(page.key, (await end.ofKind(page.kind).eventMarkers(page.key))?.head ?? null)
  for (const page of out.pages) {
    const head = headOf.get(page.key)
    if (head !== undefined) page.eventId = head
  }
  for (const { page } of plan.pages) {
    if (!takenDown.includes(page.key)) continue
    // Story 411: its change says it was taken down, as the page read back cannot.
    const now = await end.ofKind(page.kind).byKey(page.key)
    if (now)
      out.removed.push(
        placeItem(
          page.key,
          { parentKey: now.parentKey, published: true },
          { parentKey: now.parentKey, published: now.published },
        ),
      )
  }

  // Story 460: who may see each page, once every page it may name is in Main.
  const rules = new PublicAccessRepository(tx)
  let rulesChanged = false
  for (const pagePlan of plan.pages) {
    const after = takenAccess(pagePlan)
    if (after === undefined) continue
    const key = pagePlan.page.key
    const before = await rules.ruleOf(key)
    if (JSON.stringify(before) === JSON.stringify(after)) continue
    if (!(await rules.put(key, after)))
      throw new Error(`"${pagePlan.name}": who may see it names a page Main does not have.`)
    rulesChanged = true
    await record({
      type: 'publicAccessChanged',
      key,
      change: after === null ? 'removed' : before === null ? 'added' : 'set',
      before,
      after,
    })
    const path = `${ACCESS_PREFIX}${normaliseUuid(key)}`
    const held = out.removed.findIndex((i) => i.path === path)
    const first = held >= 0 ? (out.removed.splice(held, 1)[0]?.before ?? null) : undefined
    out.removed.push({
      path,
      kind: 'page',
      class: 'none',
      before: first === undefined ? JSON.stringify(before) : first,
      after: JSON.stringify(after),
    })
  }
  if (rulesChanged)
    await appendCacheInstruction(tx, {
      kind: 'content',
      payload: { publicAccess: true },
      by: options.repository?.nodeId,
    })

  // Story 411: each parent's children's order before its first reorder, for the change.
  const orders = new Map<string, { parentKey: string | null; before: string[] }>()
  let madeAndBinned = false
  const childKeys = async (parentKey: string | null) =>
    (await sharedAll.children(parentKey, 0, 10_000)).items.map((n) => normaliseUuid(n.key))
  /** Puts pages in their new places, a parent's together, and records each. */
  const reorder = async (sorts: ReadonlyArray<MergePlan['pending'][number]['pending']>) => {
    const ahead = new ReadAhead()
    ahead.expect(
      'id',
      sorts.map((p) => p.nodeId),
    )
    ahead.expect(
      'key',
      sorts.map((p) => p.key && normaliseUuid(p.key)),
    )
    const reader = sharedAll.reading({ pages: ahead })
    const beneath = new Map<string | null, Array<{ key: string; sortOrder: number }>>()
    const parentOf = new Map<string, string | null>()
    for (const { key, nodeId, sortOrder } of sorts) {
      const node = await reader.nodes.byId(nodeId)
      const parent =
        node && node.parentId !== SystemNodes.Root
          ? await reader.nodes.byId(node.parentId)
          : undefined
      const parentKey = parent?.key ?? null
      parentOf.set(key as string, parentKey)
      const places = beneath.get(parentKey) ?? []
      beneath.set(parentKey, places)
      places.push({ key: key as string, sortOrder: sortOrder as number })
    }
    for (const [parentKey, places] of beneath) {
      const slot = parentKey ?? ''
      if (!orders.has(slot)) orders.set(slot, { parentKey, before: await childKeys(parentKey) })
      // One that is not there any more keeps none of the others from its place.
      if ((await sharedAll.sort(parentKey, places)) === 'notFound')
        for (const place of places) await sharedAll.sort(parentKey, [place])
    }
    for (const pending of sorts) {
      const key = pending.key as string
      await out.later({ type: 'sorted', parentKey: parentOf.get(key) ?? null })
      out.done.push({ key, name: pending.name, kind: pending.kind })
      if (out.pages.some((p) => p.key === key)) continue
      const at = await reader.ofKind(pending.objectKind ?? 'document').eventMarkers(key)
      out.pages.push({
        key,
        kind: pending.objectKind ?? 'document',
        action: 'update',
        beforeEventId: at?.head ?? null,
        beforePublishedEventId: at?.published ?? null,
        servedBefore: at?.served,
        eventId: at?.head ?? null,
      })
    }
    await out.written()
  }
  for (let n = 0; n < plan.pending.length; n++) {
    const sorts = []
    for (; plan.pending[n]?.pending.kind === 'sort'; n++) {
      const { pending } = plan.pending[n] as MergePlan['pending'][number]
      if (pending.key !== null && pending.sortOrder !== null) sorts.push(pending)
    }
    if (sorts.length > 0) await reorder(sorts)
    const pending = plan.pending[n]?.pending
    if (!pending) break
    const key = pending.key
    if (pending.kind === 'gone' || key === null) continue
    const shared = sharedAll.ofKind(pending.objectKind ?? 'document')
    const left = pending.kind === 'move' ? outOfBin.get(pending.nodeId) : undefined
    const before = left ? left.before : await shared.eventMarkers(key)
    // A delete takes the page's history with it: its change keeps the page as it stood (story 383).
    // Story 411: so does one moved to the bin, which the bin may empty before the change is taken.
    if (pending.kind === 'delete' || pending.kind === 'trash') {
      const doc = await shared.byKey(key)
      if (doc)
        out.removed.push({
          path: `${REMOVED_PAGE_PREFIX}${key}`,
          kind: 'page',
          class: 'none',
          before: JSON.stringify(doc),
          after: null,
        })
    }
    if (pending.kind === 'move') {
      const node = await shared.nodes.byId(pending.nodeId)
      const from = left?.from ?? {
        parentKey: await keyOf(node?.parentId ?? null),
        trashed: node?.trashed ?? false,
      }
      const to = await keyOf(pending.targetParentId)
      if (!left) {
        await shared.move(key, to)
        await record({ type: 'moved', key, from })
      }
      if ((pending.objectKind ?? 'document') === 'document') await misplaced(key, pending.name)
      const published = (await shared.byKey(key))?.published ?? false
      out.removed.push(
        placeItem(
          key,
          {
            ...from,
            published: from.trashed ? false : published,
            ...(from.trashed ? { trashed: true } : {}),
          },
          { parentKey: to, published },
        ),
      )
    } else if (pending.kind === 'trash') {
      // One that went with its branch stays in it.
      // By key: a page made in the workspace may have gone into Main's copy of it.
      if (!(await shared.nodes.byKey(key))?.trashed) await shared.moveToRecycleBin(key)
      await record({ type: 'trashed', key })
    } else if (pending.kind === 'delete') {
      await shared.delete(key)
      await record({ type: 'deleted', key, name: pending.name })
    }
    out.done.push({ key, name: pending.name, kind: pending.kind })
    // Story 383: what it moved or deleted is in its change too, once per page.
    const gone = pending.kind === 'trash' || pending.kind === 'delete'
    const after = gone ? undefined : await shared.eventMarkers(key)
    const recorded = out.pages.find((p) => p.key === key)
    if (recorded?.action === 'create' && gone) {
      // Left in the bin by the merge that made it: taken out of its change below (story 606).
      madeAndBinned = true
    } else if (recorded) {
      if (gone) Object.assign(recorded, { action: 'recycle', eventId: null })
      else recorded.eventId = after?.head ?? recorded.eventId
    } else
      out.pages.push({
        key,
        kind: pending.objectKind ?? 'document',
        action: gone ? 'recycle' : 'update',
        beforeEventId: before?.head ?? null,
        beforePublishedEventId: before?.published ?? null,
        servedBefore: before?.served,
        eventId: after?.head ?? null,
      })
  }
  await out.written()
  if (madeAndBinned) {
    const left = new Set<string>()
    for (const page of out.pages)
      if (
        page.action === 'create' &&
        (await sharedAll.ofKind(page.kind as ContentKind).nodes.byKey(page.key))?.trashed
      )
        left.add(normaliseUuid(page.key))
    const keep = <T>(list: T[], key: (item: T) => string) => {
      const kept = list.filter((item) => !left.has(normaliseUuid(key(item))))
      list.splice(0, list.length, ...kept)
    }
    keep(out.pages, (p) => p.key)
    keep(out.removed, (i) => i.path.slice(i.path.lastIndexOf('/') + 1))
  }
  for (const { parentKey, before } of orders.values()) {
    const after = await childKeys(parentKey)
    if (after.join() !== before.join())
      out.removed.push({
        path: `orders/${parentKey ? normaliseUuid(parentKey) : 'root'}`,
        kind: 'page',
        class: 'none',
        before: JSON.stringify(before),
        after: JSON.stringify(after),
      })
  }
}

/** Story 411: a page's place before and after, as its change keeps it. */
const placeItem = (
  key: string,
  before: { parentKey: string | null; published: boolean; trashed?: boolean },
  after: { parentKey: string | null; published: boolean },
): ChangeItemInput => ({
  path: `places/${normaliseUuid(key)}`,
  kind: 'page',
  class: 'none',
  before: JSON.stringify(before),
  after: JSON.stringify(after),
})
