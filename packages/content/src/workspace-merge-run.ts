/**
 * Running a workspace's merge into Main (story 380): in one transaction under
 * the content tree's lock, each page the workspace changed is saved in Main
 * with the fields it takes, made live unless it stays down, and each move,
 * reorder and delete is done; then the workspace is closed. Anything refused
 * undoes all of it. A rehearsal runs the same and undoes it on purpose.
 */
import {
  type DocumentValue,
  type MediaPolicy,
  normaliseUuid,
  ObjectTypes,
  reached,
  sameValue,
} from '@crombolo/core'
import {
  ACCESS_PREFIX,
  type Arrival,
  appendCacheInstruction,
  type BinBack,
  type BroughtItems,
  type ChangeItemInput,
  ChangeRepository,
  ChangeSourceRepository,
  ContentAppliedRepository,
  type ContentKind,
  ContentTypeRepository,
  type ConvertValue,
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  draftOver,
  FolderRepository,
  filesOfNodes,
  givingWay,
  goesWith,
  isAsLeft,
  isOrdered,
  type KeptValue,
  keepMergedComments,
  keptFolder,
  type LimitsBack,
  LinkedWorkspaceRepository,
  Locks,
  limitsBack,
  lookAtCheckpoint,
  MediaAccessRepository,
  type Named,
  type NameTaken,
  NodeRepository,
  type NodeRow,
  NotKeptInMain,
  nameTakenWords,
  newerDrafts,
  noteFilesToDelete,
  type OrderedKind,
  orderedKindOf,
  orderedUnder,
  orderPath,
  type PageAccess,
  PagesInHand,
  PublicAccessRepository,
  PublishBlockedError,
  type PutUp,
  placesIn,
  putLimits,
  ReadAhead,
  restoreOf,
  type SaveDocumentInput,
  type ScheduledAnswer,
  type StagedChange,
  SystemNodes,
  settleTwins,
  siblingsPath,
  type ToldOfChange,
  TransferRunRepository,
  type Workspace,
  type WorkspaceFileChange,
  WorkspaceFileRepository,
  WorkspaceGoLiveRepository,
  type WorkspacePageMerge,
  type WorkspacePending,
  WorkspaceReleaseRepository,
  WorkspaceRepository,
  whyNotOutOfBinTold,
  workHappened,
} from '@crombolo/data'
import {
  accessFindings,
  accessPageGone,
  findingsFor,
  mayOpenPage,
  mayOpenParent,
  ofAccessPages,
  personOpens,
} from './access-pages.ts'
import type { Actor } from './actor.ts'
import { ofPage, Telling, type TellingBlocker, type Tells } from './blockers-told.ts'
import {
  folderGoesWords,
  folderNoteTold,
  folderRenamedWords,
  type MovedTo,
  movedSinceDeleted,
  movesTold,
} from './deleted-after-a-move.ts'
import type { DocumentEvent, EventSink } from './events.ts'
import { folderUseFindings, folderUsesTold, type MayOpen } from './folder-in-use.ts'
import {
  binFolders,
  folderStaysWords,
  foldersGoing,
  foldersToBin,
  withArriving,
} from './folders-binned.ts'
import { mergedPages, type PageOutcome } from './merged-pages.ts'
import { outOfTheBin, restoreHeld } from './restore-change.ts'
import { hostsPutBack, versionsDue } from './undo-gives-back.ts'
import {
  changedInBin,
  fieldWords,
  type InMain,
  type LinkedMergeConflict,
  type LossCounts,
  livenessSettled,
  lossAccepted,
  lossVersion,
  type MergeBlocker,
  type MergeConflict,
  type MergeFinding,
  type MergeNote,
  type MergePlan,
  mergeBlockersOf,
  mergedField,
  type PageMergePlan,
  planWorkspaceMerge,
  putUpBy,
  type SettledFor,
  SHARED_DRAFT,
  settledBy,
  settlePlan,
} from './workspace-merge.ts'
import {
  type PageChange,
  placeItem,
  REMOVED_PAGE_PREFIX,
  TakenFromMain,
} from './workspace-merge-taken.ts'

export { REMOVED_PAGE_PREFIX }

/** A change a publish made, with the items it wrote and the files. */
export interface PublishedChange {
  id: string
  key: string
  items: ReadonlyArray<Pick<PageChange, 'key' | 'kind' | 'action'>>
  files: readonly ChangeItemInput[]
}

export interface WorkspaceMergeOptions {
  db: Db
  repository?: DocumentRepositoryOptions
  /** The site's own converters before the built-in ones (story 1131). */
  convert?: ConvertValue
  events: EventSink
  actor: Actor
  /** The user's id, for the events a merge writes; the user's key, for the workspace's record. */
  userId?: number
  userKey: string
  /** The findings the person accepted, by id. */
  accepted?: readonly string[]
  /**
   * Why the merge may not publish or take down a page itself: a workflow covers it and the
   * merge was not approved. Story 669: the merge is refused, naming it; no page is sent on
   * its own.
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
   * (story 383). One `linked`
   * (story 730) goes on changing where it came from, so it is not recorded as held.
   */
  appliedChanges?: ReadonlyArray<{ key: string; name: string | null; linked?: true }>
  /** Story 462: findings the server makes of a workspace, by its id, accepted as the merge's own. */
  findings?: ReadonlyMap<number, readonly MergeFinding[]>
  /** Story 1273: which of these nodes whoever is told of a refusal may open; none by default. */
  mayOpen?(tx: Db, ids: readonly number[]): ReturnType<MayOpen>
  /** The same of a page, by its key; what the actor may open by default. */
  mayOpenPage?(tx: Db): (key: string) => Promise<boolean>
  /** Story 787: asked on the merge's transaction: why it may not go ahead, or undefined. */
  still?(tx: Db): Promise<string | undefined>
  /** Story 1314: run with the merge's locks held, before its transaction opens. */
  ahead?(): Promise<void>
  /** Story 788: the last thing on the merge's transaction, once the change it made is known. */
  closing?(tx: Db, change: { id: string; key: string; pages: WorkspacePagesDone }): Promise<void>
  /** Story 1119: what the publish's event says of its change besides its name, once it is written. */
  toldOf?(tx: Db, change: PublishedChange): Promise<ToldOfChange>
  /**
   * Story 1000: runs what follows the commit, and answers whether it could. What it couldn't do is
   * its own to say and to do later: the publish was made.
   */
  follow?(work: () => Promise<void>): Promise<boolean>
  /** Story 788: made at the time it was scheduled for, which its event says. */
  scheduledFor?: Date
  /** Story 789: what each settled with others scheduled, by its id; as it holds them by default. */
  answers?: ReadonlyMap<number, readonly ScheduledAnswer[]>
  /**
   * Story 790: the release they are published as, or tried out in. A workspace in any other open
   * one is refused.
   */
  release?: { id: number; name: string }
  /** Story 1151: what a restore of one that is no page is told as, on the merge's transaction. */
  restored?(
    tx: Db,
    what: {
      kind: 'media' | 'element' | 'folder'
      key: string
      binnedFrom: string | null | undefined
    },
  ): Promise<void>
  /** Puts back what an undo's publish puts in the recycle bin, in this change; answers what is said. */
  binBack?(
    tx: Db,
    undo: { undoes: string; binned: readonly BinBack[] },
    changeId: string,
  ): Promise<string[]>
  /** Story 1078: a Library folder a staged change put in the recycle bin, told in the same way. */
  folderBinned?(tx: Db, key: string): Promise<void>
}

/** Story 1117: by workspace id, the pages each put up, and the keys of those it took down. */
export type WorkspacePagesDone = ReadonlyMap<number, { up: PutUp[]; down: ReadonlySet<string> }>

/** How a merge plans and writes a workspace's files, which the server knows. */
export interface WorkspaceFileMerging {
  /**
   * `conflicts` refuse the merge outright; `findings` until each is accepted by
   * its id or its kind (story 382).
   */
  plan(
    workspaceId: number,
    tx: Db,
    /** What those merged before it make ready, whose files it is planned on top of. */
    before?: readonly unknown[],
  ): Promise<{
    conflicts: string[]
    findings: Array<{ id: string; kind: string; says: string; counts?: LossCounts }>
    ready: unknown
    /** Story 996: what the publish says and doesn't ask, as what was gone from Main already. */
    says?: readonly string[]
  }>
  /**
   * Writes them, but for the files themselves: those are prepared through `undo`, so an undone
   * merge takes them away, and `after` puts them in place once it has committed. `items` are each
   * file's text before and after, for the change it records.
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
    /** The policies the workspace sets for media, by its key. */
    mediaSaid?: ReadonlyMap<string, { readPolicy: MediaPolicy; writePolicy: MediaPolicy }>
    /** On the same transaction, once all of it is written and recorded. */
    atEnd?(): Promise<void>
  }>
}

/**
 * What puts something a merge did back; `file` where a server that starts does too. `made` is run
 * in its place once the merge has committed.
 */
export type Restore = (() => void) & { file?: true; made?: () => void }

/**
 * What a merge did outside its transaction, and how to put each back (story 559): an undone merge,
 * or one cut off as it stalled, leaves nothing behind, and one cut off does nothing more.
 */
export class MergeUndo {
  #restores: Restore[] = []
  #undone = false

  constructor(
    /** Story 788: a rehearsal, which writes no file at all. */
    readonly rehearsing = false,
  ) {}

  /** Runs `write`, which returns what puts it back; refused once the merge is undone. */
  keep(write: () => Restore): void {
    if (this.#undone) throw new Error('Publishing it was undone, so it writes nothing more.')
    this.#restores.push(write())
  }

  undo(): void {
    this.#undone = true
    for (const restore of this.#restores.splice(0).reverse()) restore()
  }

  /**
   * Runs `write`, whose transaction is all of the publish, and once that has committed `follow`,
   * which puts its files in place (story 1098). Whoever calls it holds the schema lock, so nobody
   * compares or publishes files between the two.
   */
  async committed(
    write: () => Promise<void>,
    how: {
      /** All of it was written, so only its commit can have failed. */
      written(): boolean
      /** Whether the database has it. */
      made(): Promise<boolean>
      follow(): Promise<void>
    },
  ): Promise<void> {
    try {
      await write()
    } catch (error) {
      if (!how.written() || !(await this.#madeAfterAll(how.made))) {
        this.undo()
        throw error
      }
    }
    for (const restore of this.#restores) restore.made?.()
    await how.follow()
  }

  /**
   * After a commit that failed (story 1000): whether it was made all the same, its answer lost.
   * Where nobody can say, its prepared files are left, and whoever finds them asks again.
   */
  async #madeAfterAll(asked: () => Promise<boolean>): Promise<boolean> {
    if (this.#undone) return false
    let made: boolean | undefined
    for (let tries = 0; made === undefined && tries < 3; tries++) {
      if (tries > 0) await new Promise((resolve) => setTimeout(resolve, 500))
      made = await asked().catch(() => undefined)
    }
    if (made === undefined) this.#restores = this.#restores.filter((restore) => !restore.file)
    return made === true
  }
}

export type WorkspaceMergeOutcome =
  | {
      ok: true
      merged: Array<{
        key: string
        name: string
        published: boolean
        unpublished: boolean
        /** Story 793: changed and still not live. */
        down?: boolean
        /** Story 793: the languages of each, for a page that varies by language. */
        languages?: { published?: string[]; unpublished?: string[]; down?: string[] }
      }>
      done: Array<{ key: string | null; name: string; kind: string }>
      rehearsed: boolean
      /** The change it was recorded as (story 381). */
      changeId?: string
      /** Story 782: it held nothing Main did not have already, so nothing was changed. */
      nothingToDo?: true
      /** Story 739: the names Main gained since, each with the one its page has instead. */
      named?: NameTaken[]
      /** What `named` says to a person. */
      warnings?: string[]
      /** Story 1027: what was accepted that comes of those published before it. */
      inTurn?: AskedInTurn[]
    }
  | {
      ok: false
      blockers: string[]
      /** Those of `blockers` that not everybody is told: `blockersTold`. */
      telling?: TellingBlocker[]
      plan: MergePlan
      inTurn?: AskedInTurn[]
    }

/**
 * Story 1027: what a workspace is asked about only once those before it are published, accepted or
 * not. A rehearsal gathers all of it.
 */
export interface AskedInTurn {
  workspace: Workspace
  /** Those it comes of, as a sentence begins: `"Spring" is published`. */
  once: string
  /** Its plan after them, with these findings alone. */
  plan: MergePlan
  files: Array<{ id: string; kind: string; says: string; counts?: LossCounts }>
}

/** Story 492: the finding for the pages a staged change places where its type is not allowed. */
export const MISPLACED_PAGES = 'misplaced-pages'

/** Records a merge as a change (story 381): its name, who made and merged it, its files and pages. */
async function recordChange(
  tx: Db,
  list: readonly Workspace[],
  options: WorkspaceMergeOptions,
  items: readonly ChangeItemInput[],
  pages: readonly PageChange[],
  _merged: Done['merged'],
  _done: Done['done'] = [],
  folders: readonly FolderMade[] = [],
): Promise<string> {
  const changes = new ChangeRepository(tx)
  const first = list[0] as Workspace
  const name = options.release?.name ?? list.map((w) => w.name).join(', ')
  // Story 436: a change another workspace's merge applied already is held, and not again.
  const applied = (options.appliedChanges ?? []).filter((c) => !c.linked)
  const linked = (options.appliedChanges ?? []).filter((c) => c.linked)
  const held = await changes.held(applied.map((c) => c.key))
  const isHeld = (key: string) =>
    held.has(normaliseUuid(key)) || linked.some((c) => normaliseUuid(c.key) === normaliseUuid(key))
  const id = await changes.begin({
    kind: 'merge',
    name,
    madeBy: first.ownerKey,
    appliedBy: options.userKey,
    workspaceKey: first.key,
    key:
      (options.changeKey && !isHeld(options.changeKey) ? options.changeKey : undefined) ??
      (list.length === 1 ? first.key : undefined),
  })
  for (const change of applied) if (!isHeld(change.key)) await changes.applied(change, id)
  await changes.items(id, items)
  const runs = new TransferRunRepository(tx)
  await runs.recordAll(
    oncePerPage(pages).map((page) => ({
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
  // Story 1017: undone, they go to the recycle bin with what is in them.
  await runs.recordAll(
    folders.map(({ key, kind }) => ({
      runId: id,
      nodeKey: key,
      kind,
      action: 'create',
      beforeEventId: null,
      beforePublishedEventId: null,
      eventId: null,
    })),
  )
  await runs.finish(id, pages.length)
  return id
}

/** A page several of the workspaces changed, once: as it was before the first, and after the last. Pure. */
function oncePerPage(pages: readonly PageChange[]): PageChange[] {
  const out = new Map<string, PageChange>()
  for (const page of pages) {
    const first = out.get(page.key)
    out.set(
      page.key,
      first
        ? {
            ...first,
            action: page.action === 'recycle' ? page.action : first.action,
            eventId: page.eventId,
          }
        : page,
    )
  }
  return [...out.values()]
}

/** Accepting that a value is kept with its property, which its type in Main no longer has. */
const VALUE_ON_REMOVED = 'value-on-removed-property'

class Rehearsed extends Error {}

/** Main's definitions, the merge's files laid over them, refuse what the merge would write. */
class Undone extends Error {}

/** The plan for a workspace's merge as things stand, without writing anything. */
export async function previewWorkspaceMerge(
  db: Db,
  repository: DocumentRepositoryOptions | undefined,
  workspace: Workspace,
  /** Story 789: what it settles with others scheduled; what it holds, by default. */
  answers?: readonly ScheduledAnswer[],
): Promise<MergePlan> {
  return planFor(
    new DocumentRepository(db, repository),
    new WorkspaceRepository(db),
    workspace,
    db,
    answers,
  )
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

/** Whether a workspace took an item out of Main's bin, put things in it and binned it again (story 1050). */
const binnedAgain = (p: WorkspacePending): boolean =>
  p.kind === 'trash' && p.baseParentId !== null && BINS.includes(p.baseParentId)

/** Tells whether a workspace moves an item, or what it is below, out of the bin (story 430), if only to bin it again. */
const comingOut = (pending: readonly WorkspacePending[]): ((node: NodeRow) => boolean) => {
  const moved = new Set(
    pending.flatMap((p) =>
      binnedAgain(p) ||
      (p.kind === 'move' && p.baseParentId !== null && BINS.includes(p.baseParentId))
        ? [p.nodeId]
        : [],
    ),
  )
  return (node) => node.path.split(',').some((id) => moved.has(Number(id)))
}

async function planFor(
  shared: DocumentRepository,
  workspaces: WorkspaceRepository,
  workspace: Workspace,
  db: Db,
  answers?: readonly ScheduledAnswer[],
): Promise<MergePlan> {
  const settled = settledBy(
    answers ?? (await new WorkspaceGoLiveRepository(db).answersInMain(workspace.id)),
  )
  const pages = []
  for (const kind of KINDS)
    pages.push(
      ...(await shared.ofKind(kind).inWorkspace(workspace.id).workspaceMergePages()).map((page) =>
        livenessSettled(page, settled),
      ),
    )
  const pending = await workspaces.pending(workspace.id)
  // Story 789: one another took to the bin, settled as its own, comes back where it was.
  for (const page of pages)
    if (page.trashed && !page.made && settled(page.key, '@deleted')?.take === 'mine')
      if (!pending.some((p) => p.nodeId === page.nodeId)) pending.push(await backFromBin(db, page))
  const where = new Map<number, InMain>()
  const given: GivenPlace[] = []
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
  const places = await placesIn(db, workspace.id)
  for (const p of pending) {
    if (p.key === null) continue
    const node = await reader.nodes.byId(p.nodeId)
    if (!node) continue
    const blueprints = node.objectType === ObjectTypes.DocumentBlueprintContainer
    const folder = blueprints || node.objectType === ObjectTypes.ElementContainer
    const kind = blueprints
      ? 'blueprint'
      : folder
        ? 'element'
        : (KIND_OF[node.objectType ?? ''] ?? 'document')
    p.objectKind = kind
    if (folder) p.folder = true
    // Stories 430 and 935: a move recorded while the page stood in the bin, at any depth, takes it out.
    const leaves = p.kind === 'move' && p.baseParentId !== null && BINS.includes(p.baseParentId)
    const binned = node.trashed && !leaves && p.kind === 'move'
    if (p.kind === 'sort' && !node.trashed) given.push({ pending: p, node })
    where.set(p.nodeId, {
      parentId: leaves && node.trashed ? (p.baseParentId as number) : node.parentId,
      head: await headSeen(db, p, reader.ofKind(kind)),
      ...(binned ? { binned } : {}),
      ...(movedSinceDeleted(p, node, BINS) ? { movedTo: await placeOf(reader, node) } : {}),
    })
  }
  const below = await goesWith(db, workspace.id, pending)
  const sources = new ChangeSourceRepository(db)
  const plan = settlePlan(
    planWorkspaceMerge(pages, pending, where, {
      ...(workspace.asPublished ? { asPublished: true } : {}),
      goesWith: new Map([...below].map(([id, items]) => [id, items.length])),
      draftsLost: await draftsLost(db, pending, below),
      draftsLeft: new Set((await sources.givenBackBy(workspace.id)).drafts),
    }),
    settled,
    where,
  )
  // Story 1117: what is gone, or down already, is passed over.
  if (workspace.changeOnly && workspace.takesDown)
    return {
      pages: plan.pages.filter((p) => p.unpublish),
      pending: [],
      conflicts: [],
      findings: [],
    }
  if (workspace.changeOnly) plan.findings.push(...(await outAlready(reader, pending)))
  plan.findings.push(...changedInBin(plan))
  plan.findings.push(...(await sharedNoLongerFits(reader, db, workspace, plan, places)))
  plan.findings.push(...(await stillBeside(shared, workspace, plan)))
  plan.findings.push(...(await accessFindings(db, workspace.id, plan)))
  // Story 1293: an undo takes the folders its change made as it takes the items.
  if (!(await sources.isUndo(workspace.id)))
    plan.findings.push(...(await folderUseFindings(db, workspace.id, pending)))
  const notes = [
    ...(await ordersReplaced(reader, given)),
    ...(await foldersChanged(reader.ofKind('element'), pending, pages)),
  ]
  if (notes.length > 0) plan.notes = notes
  const linked = await linkedConflicts(shared, db, workspace, plan)
  if (linked.length > 0) plan.linked = linked
  return plan
}

/**
 * Main's latest version of what a workspace takes out of it: the one it began from, where undoing
 * has put the item back to that since (story 1119).
 */
async function headSeen(
  db: Db,
  { kind, nodeId, key, baseEventId: base }: WorkspacePending,
  reader: DocumentRepository,
): Promise<number | null> {
  const head = await reader.sharedHeadEvent(nodeId)
  if (kind !== 'trash' && kind !== 'delete') return head
  if (key === null || head === null || base === null || head === base) return head
  return (await isAsLeft(db, key, head, base, reader)) ? base : head
}

/** What an item of Main's is in, or null at the top level. */
async function placeOf(reader: DocumentRepository, { parentId }: NodeRow): Promise<MovedTo> {
  const parent = parentId > 0 ? await reader.nodes.byId(parentId) : undefined
  return parent ? { key: normaliseUuid(parent.key), name: parent.text ?? parent.key } : null
}

/** Story 1151: what a change restores that is out of the recycle bin since: there is nothing to restore. */
async function outAlready(
  reader: DocumentRepository,
  pending: readonly WorkspacePending[],
): Promise<MergeFinding[]> {
  const out: MergeFinding[] = []
  for (const p of pending) {
    if (!outOfTheBin(p) || p.key === null || (await reader.nodes.byId(p.nodeId))?.trashed) continue
    const says = `"${p.name}" was taken out of the recycle bin already.`
    out.push({ id: `restored-already:${p.key}`, key: p.key, name: p.name, blocking: true, says })
  }
  return out
}

/** An item of Main's that a workspace gave a place in an order, and where Main has it. */
interface GivenPlace {
  pending: WorkspacePending
  node: NodeRow
}

const orderReplaced = (where: string) =>
  `The order of what is ${where} was changed in Main since; the workspace's replaces it.`

/** What a plan says it does, naming nothing its reader may not open. */
export const notesTold = (
  notes: readonly MergeNote[],
  mayOpen: (key: string) => Promise<boolean>,
  mayOpenFolder: (key: string) => Promise<boolean>,
  done = false,
): Promise<MergeNote[]> =>
  Promise.all(
    notes.map(async ({ folder, ...note }) =>
      folder
        ? folderNoteTold(note, folder, mayOpenFolder, done)
        : note.key === null || (await mayOpen(note.key))
          ? note
          : { key: null, name: '', says: orderReplaced('in an item you may not open') },
    ),
  )

/** Which waiting Library folders the publish will bin, by key: those nothing else is left in. */
async function foldersThatGo(
  library: DocumentRepository,
  pending: readonly WorkspacePending[],
  pages: ReadonlyArray<Pick<WorkspacePageMerge, 'key' | 'made' | 'parentKey'>>,
): Promise<Set<string>> {
  const arriving = pages.flatMap(({ key, made, parentKey }) =>
    made && parentKey ? [{ key: normaliseUuid(key), parentKey: normaliseUuid(parentKey) }] : [],
  )
  const leaving = new Set<string>()
  for (const { key, kind, targetParentId } of pending) {
    if (key === null || !['trash', 'delete', 'move'].includes(kind)) continue
    leaving.add(normaliseUuid(key))
    const to =
      kind === 'move' && targetParentId !== null
        ? await library.nodes.byId(targetParentId)
        : undefined
    if (to) arriving.push({ key: `moved:${key}`, parentKey: normaliseUuid(to.key) })
  }
  const folders = await foldersToBin(
    library.nodes,
    pending.flatMap((p) => (p.folder && p.kind === 'trash' && p.key !== null ? [p.key] : [])),
  )
  const { going } = foldersGoing(withArriving(folders, arriving), leaving)
  return new Set(going.map(({ key }) => key))
}

/** What is said of each waiting Library folder moved or renamed since (story 1302). */
async function foldersChanged(
  library: DocumentRepository,
  pending: readonly WorkspacePending[],
  pages: ReadonlyArray<Pick<WorkspacePageMerge, 'key' | 'made' | 'parentKey'>>,
): Promise<MergeNote[]> {
  const out: MergeNote[] = []
  let going: Set<string> | undefined
  for (const p of pending) {
    if (!p.folder || p.kind !== 'trash' || p.name === null) continue
    const node = await library.nodes.byId(p.nodeId)
    if (!node || node.trashed) continue
    const was = p.nameThen ?? p.name
    const moved = p.baseParentId !== null && p.baseParentId !== node.parentId
    const name = node.text ?? node.key
    const says = folderGoesWords(was, { name, moved })
    if (!says) continue
    const key = normaliseUuid(node.key)
    going ??= await foldersThatGo(library, pending, pages)
    if (!going.has(key)) {
      const named = folderStaysWords(name)
      const folder = { in: null, named, unnamed: folderStaysWords(was), goes: false }
      out.push({ key, name: was, says: named, folder })
      continue
    }
    const to = moved ? await placeOf(library, node) : undefined
    out.push({
      key,
      name: was,
      says,
      folder: {
        in: to?.key ?? null,
        named: folderGoesWords(was, { name, moved, movedTo: to }) ?? says,
        unnamed: folderGoesWords(was, { moved }) ?? folderRenamedWords(was),
        goes: true,
      },
    })
  }
  return out
}

/** Story 1027: the orders a workspace gives over one Main was given since it was opened. */
async function ordersReplaced(
  reader: DocumentRepository,
  given: readonly GivenPlace[],
): Promise<MergeNote[]> {
  const out: MergeNote[] = []
  // One Main has moved since is no part of the order (1071).
  const stayed = given.filter(
    ({ pending: p, node }) =>
      p.sortOrder !== null &&
      p.baseSortOrder !== null &&
      (p.baseParentId === null || p.baseParentId === node.parentId),
  )
  const beneath = Map.groupBy(
    stayed,
    ({ pending, node }) => `${pending.objectKind}:${node.parentId}`,
  )
  for (const places of beneath.values()) {
    const inOrder = (place: (one: GivenPlace) => number | null) =>
      [...places]
        .sort((a, b) => Number(place(a)) - Number(place(b)) || a.node.id - b.node.id)
        .map(({ node }) => node.id)
        .join()
    const now = inOrder(({ node }) => node.sortOrder)
    if (now === inOrder(({ pending }) => pending.baseSortOrder)) continue
    if (now === inOrder(({ pending }) => pending.sortOrder)) continue
    const { node } = places[0] as GivenPlace
    const parent = node.parentId > 0 ? await reader.nodes.byId(node.parentId) : undefined
    const says = parent ? orderReplaced(`in "${parent.text}"`) : orderReplaced('at the top level')
    out.push({ key: parent?.key ?? null, name: parent?.text ?? '', says })
  }
  return out
}

/** Story 926: the newer drafts that go for good with each item deleted, as one mark of them all. */
async function draftsLost(
  db: Db,
  pending: readonly WorkspacePending[],
  below: ReadonlyMap<number, readonly number[]>,
): Promise<Map<number, string>> {
  const out = new Map<number, string>()
  for (const { kind, nodeId } of pending) {
    if (kind !== 'delete') continue
    const drafts = await newerDrafts(db, [nodeId, ...(below.get(nodeId) ?? [])])
    if (drafts.length > 0)
      out.set(nodeId, new Bun.CryptoHasher('sha1').update(drafts.join()).digest('hex').slice(0, 12))
  }
  return out
}

/** Story 789: the move that takes a page out of the bin, to the parent it was beneath. */
async function backFromBin(db: Db, page: WorkspacePageMerge): Promise<WorkspacePending> {
  const [node, was] = [
    await db.q
      .selectFrom('node')
      .select(['parent_id', 'text'])
      .where('id', '=', page.nodeId)
      .executeTakeFirst(),
    await db.q
      .selectFrom('document')
      .select('original_parent_id')
      .where('node_id', '=', page.nodeId)
      .executeTakeFirst(),
  ]
  const from = Number(node?.parent_id)
  return {
    objectKind: page.kind,
    key: page.key,
    nodeId: page.nodeId,
    name: String(node?.text ?? ''),
    kind: 'move',
    // One that went with its branch goes back where that branch was.
    targetParentId: BINS.includes(from)
      ? Number(was?.original_parent_id ?? SystemNodes.Root)
      : from,
    sortOrder: null,
    baseParentId: from,
    baseSortOrder: null,
    baseEventId: null,
  }
}

/** Story 739: the pages a site file or a change brought two of one name of, which stay so. */
const broughtTogether = (workspace: Workspace): ReadonlySet<string> =>
  new Set((workspace.stagedChanges ?? []).flatMap((c) => c.together ?? []))

/**
 * Story 739: a page a staged change brought beside one here of the same name, as it still is:
 * where it came from it has that name, and another given it here would part the two.
 */
async function stillBeside(
  shared: DocumentRepository,
  workspace: Workspace,
  plan: MergePlan,
): Promise<MergeFinding[]> {
  const beside = new Set((workspace.stagedChanges ?? []).flatMap((c) => c.beside ?? []))
  if (beside.size === 0) return []
  const { taken } = await namesAtMerge(shared, plan, broughtTogether(workspace))
  return taken
    .filter((t) => beside.has(t.key))
    .map((t) => ({
      id: `same-address:${t.key}`,
      key: t.key,
      name: t.asked,
      blocking: true,
      says: `"${t.asked}" is at the address of another page here: rename one of them first.`,
    }))
}

/**
 * Story 730: what the workspace and its copy on another site both changed apart and nobody
 * has settled, with what each has now. One the workspace has since made the same is none.
 */
async function linkedConflicts(
  shared: DocumentRepository,
  db: Db,
  workspace: Workspace,
  plan: Pick<MergePlan, 'pages' | 'pending'>,
): Promise<LinkedMergeConflict[]> {
  const { site, items } = await new LinkedWorkspaceRepository(db).conflictsOf(workspace.id)
  const out: LinkedMergeConflict[] = []
  if (items.length === 0) return out
  const store = new WorkspaceFileRepository(db)
  const placeName = async (key: unknown) =>
    typeof key === 'string' ? ((await shared.nodes.byKey(key))?.text ?? key) : 'The top level'
  for (const c of items) {
    const shown = { site, kind: c.kind, key: c.key, name: c.name, base: c.base ?? c.was ?? null }
    if (c.kind === 'file') {
      // One whose text is lost is refused by name at the publish, with nothing here to compare.
      if (await store.isLost(workspace.id, c.key)) continue
      const mine = (await store.held(workspace.id, c.key))?.text ?? null
      const theirs = 'theirs' in c ? (c.theirs ?? null) : (c.was ?? null)
      if (mine !== theirs) out.push({ ...shown, mine, theirs })
      continue
    }
    const field = c.field as string
    const page = plan.pages.find((p) => normaliseUuid(p.page.key) === c.key)?.page
    const waiting = plan.pending.filter(
      (p) => p.pending.key && normaliseUuid(p.pending.key) === c.key,
    )
    if (field === '@deleted') {
      const mine = waiting.some(({ pending: p }) => p.kind === 'trash' || p.kind === 'delete')
      if (mine !== (c.theirs === true))
        out.push({ ...shown, field, mine, theirs: c.theirs === true })
      continue
    }
    const doc = await shared
      .ofKind((c.pageKind ?? 'document') as ContentKind)
      .inWorkspace(workspace.id)
      .byKey(c.key)
    if (field === '@place') {
      const moved = waiting.find(({ pending: p }) => p.kind === 'move')?.pending
      const at = moved?.targetParentId
        ? ((await shared.nodes.byId(moved.targetParentId))?.key ?? null)
        : (doc?.parentKey ?? null)
      const theirs = 'theirs' in c ? c.theirs : c.was
      if (sameValue(at, theirs)) continue
      out.push({
        ...shown,
        field,
        base: await placeName(shown.base),
        mine: await placeName(at),
        theirs: await placeName(theirs),
      })
      continue
    }
    const held = page?.fields.find((f) => f.field === field)
    const mine =
      field === '@published'
        ? (page?.published.mine ?? doc?.published ?? false)
        : held
          ? held.mine
          : field === '@name'
            ? (doc?.variants.find((v) => v.culture === null) ?? doc?.variants[0])?.name
            : doc?.values.find(
                (v) =>
                  `${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}${v.environment ? `|${v.environment}` : ''}` ===
                  field,
              )?.value
    const theirs = 'theirs' in c ? c.theirs : (held?.base ?? c.was)
    if (!sameValue(mine, theirs))
      out.push({ ...shown, field, mine: mine ?? null, theirs: theirs ?? null })
  }
  return out
}

/**
 * Story 909: whether the workspace itself gave a type a property, or took it away: its
 * definitions begin or cease to name the property, or the type it is composed from. Pure.
 */
function itsOwnDoing(
  changes: readonly WorkspaceFileChange[],
  type: string,
  owner: string,
  property: string,
): 'gave' | 'took' | undefined {
  const turned = (file: string, name: string) => {
    const names = new RegExp(`\\b${name}\\b`)
    for (const { path, base, now } of changes) {
      if (path.split('/').at(-1) !== `${file}.type.ts`) continue
      const has = names.test(now ?? '')
      if (names.test(base ?? '') !== has) return has ? 'gave' : 'took'
    }
    return undefined
  }
  return turned(owner, property) ?? (owner === type ? undefined : turned(type, owner))
}

const madeUnderBinned = (name: string, parent: string) =>
  `"${name}" is under ${parent} now in the recycle bin. Move "${name}" somewhere else in this workspace, then publish.`

/**
 * What Main changed under a workspace's pages since: a parent it sent to the recycle
 * bin, which blocks a page made beneath it, and a property it retired that the workspace
 * gave a value, which is accepted by name and kept on the retired property.
 */
async function sharedNoLongerFits(
  shared: DocumentRepository,
  db: Db,
  workspace: Workspace,
  plan: MergePlan,
  places: Awaited<ReturnType<typeof placesIn>>,
): Promise<MergeFinding[]> {
  const out: MergeFinding[] = []
  const types = new ContentTypeRepository(db)
  const aliases = new Map<string, string>()
  let changes: WorkspaceFileChange[] | undefined
  const comesOut = comingOut(plan.pending.map((p) => p.pending))
  for (const { page, name, take } of plan.pages) {
    if (page.made && page.parentKey) {
      const parent = await shared.nodes.byKey(page.parentKey)
      // Deleted in the workspace, it takes with it what was made in it (story 1086).
      if (parent?.trashed && !comesOut(parent) && !places.of(parent).gone)
        out.push({
          id: `parent-in-bin:${page.key}`,
          key: page.key,
          name,
          blocking: true,
          says: madeUnderBinned(name, `"${parent.text ?? page.parentKey}", which is`),
          tells: { keys: [parent.key], untold: madeUnderBinned(name, 'a page that is') },
        })
    }
    const asked = new Set<string>()
    for (const { value, property } of take) {
      if (!value || !property || property.inMain || asked.has(value.alias)) continue
      const typeKey = normaliseUuid(page.contentTypeKey)
      if (!aliases.has(typeKey)) aliases.set(typeKey, (await types.byKey(typeKey))?.alias ?? '')
      changes ??= (await new WorkspaceFileRepository(db).changes(workspace.id)).filter(
        (change) => !change.lost,
      )
      const own = itsOwnDoing(changes, aliases.get(typeKey) as string, property.type, value.alias)
      // One it gave back is its type's at the publish; one of that name made anew is another.
      if (own === 'took' || (own === 'gave' && property.live)) continue
      asked.add(value.alias)
      out.push({
        id: `${VALUE_ON_REMOVED}:${page.key}|${value.alias}`,
        key: page.key,
        name,
        says: `"${name}": ${value.alias} was removed from its type in Main. The workspace's value is kept with the removed property, and comes back if the property is restored. Accept "${VALUE_ON_REMOVED}" to go ahead.`,
      })
    }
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
    f.value && !f.property?.beside
      ? [{ ...f.value, value: (taken.has(f.field) ? f.mine : f.theirs) ?? null }]
      : [],
  )
  // Story 922: one on a property whose name is another's now is kept there, and not in that one.
  const kept: KeptValue[] = page.fields.flatMap(({ field, value, mine, property }) =>
    value && property?.beside && taken.has(field)
      ? [{ ...value, value: mine ?? null, property: property.id, storage: property.beside }]
      : [],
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
    keptOn: page.fields.flatMap((f) => (f.property ? [f.property.id] : [])),
    kept,
    ...(userId === undefined ? {} : { userId }),
  }
}

type Done = Extract<WorkspaceMergeOutcome, { ok: true }>

/** Fields two workspaces both take for one page, with different values: named before anything merges. */
function betweenThem(
  plans: ReadonlyArray<{ workspace: Workspace; plan: MergePlan }>,
  settled: (workspace: Workspace) => SettledFor,
): string[] {
  const taken = new Map<string, { workspace: string; value: unknown }>()
  const out: string[] = []
  for (const { workspace, plan } of plans)
    for (const page of plan.pages)
      for (const field of page.take) {
        const id = `${page.page.key}|${field.field}`
        const before = taken.get(id)
        if (before && settled(workspace)(page.page.key, field.field)) continue
        if (!before) {
          taken.set(id, { workspace: workspace.name, value: field.mine })
          continue
        }
        if (JSON.stringify(before.value ?? null) === JSON.stringify(field.mine ?? null)) continue
        // Blocks changed in other languages are merged as one goes after the other.
        const both = field.value
          ? mergedField(field.value.culture, field.base, field.mine, before.value)
          : undefined
        if (both !== undefined) taken.set(id, { workspace: workspace.name, value: both })
        else
          out.push(
            `"${page.name}": ${fieldWords(field.field)} is changed differently in "${before.workspace}" and "${workspace.name}"; resolve it in one of them.`,
          )
      }
  return out
}

/**
 * Whether a publish whose commit was not answered was made. Its rows are locked first, so a commit
 * still on its way is waited for.
 */
const wasPublished = (db: Db, list: readonly Workspace[]): Promise<boolean> =>
  db.transaction(async (tx) => {
    for (const id of list.map((w) => w.id).sort((a, b) => a - b))
      await new WorkspaceGoLiveRepository(tx).locked(id)
    return (await new WorkspaceRepository(tx).byId((list[0] as Workspace).id))?.state === 'merged'
  })

/** Whether a change to an item is lost to a deletion its workspace settled for in the release. */
const settledAsDeleted = (finding: MergeFinding, before: MergePlan, settled: SettledFor): boolean =>
  before.pages.some(
    ({ page }) =>
      finding.id === `gone:${page.nodeId}` && settled(page.key, '@deleted') !== undefined,
  )

/** A finding as it is accepted: how much goes with it, or which draft of Main's it publishes. */
const askedAs = (plan: MergePlan, { id, key, counts }: MergeFinding): string => {
  const draft = id.startsWith(`${SHARED_DRAFT}:`)
    ? plan.pages.find((p) => p.page.key === key)?.page.sharedHead
    : undefined
  return `${id}@${counts ? lossVersion(counts) : (draft ?? '')}`
}

/** Which of the workspaces published before it changed what one is refused for: all of them, where it can't be told. Pure. */
function madeBy(
  { key, nodeId }: MergeBlocker,
  earlier: ReadonlyArray<{ workspace: Workspace; plan: MergePlan }>,
): string {
  const same = (its: string | null, node: number) =>
    node === nodeId || (key !== null && its !== null && normaliseUuid(its) === normaliseUuid(key))
  const did = earlier.filter(
    ({ plan }) =>
      plan.pages.some((p) => same(p.page.key, p.page.nodeId)) ||
      plan.pending.some(({ pending }) => same(pending.key, pending.nodeId)),
  )
  const names = (did.length > 0 ? did : earlier).map((e) => `"${e.workspace.name}"`)
  const last = names.pop() ?? ''
  return names.length > 0 ? `${names.join(', ')} and ${last} are published` : `${last} is published`
}

/** Story 790: what a workspace in a release says of being published alone. Pure. */
export const inReleaseWords = (release: { name: string }) => `In release ${release.name}`

/** Those in an open release besides this one, read under each one's row lock. */
async function inAnotherRelease(
  tx: Db,
  list: readonly Workspace[],
  own: number | undefined,
): Promise<string[]> {
  const ids = list.map((w) => w.id).sort((a, b) => a - b)
  for (const id of ids) await new WorkspaceGoLiveRepository(tx).locked(id)
  const releases = await new WorkspaceReleaseRepository(tx).openFor(ids)
  return list.flatMap((w) => {
    const held = releases.get(w.id)
    if (!held || held.id === own) return []
    return [list.length > 1 ? `"${w.name}": ${inReleaseWords(held)}` : inReleaseWords(held)]
  })
}

/**
 * Merges workspaces into Main, all of them or none: each is planned against
 * Main as the ones before it left it.
 */
export async function runWorkspaceMerge(
  chosen: Workspace | readonly Workspace[],
  options: WorkspaceMergeOptions,
): Promise<WorkspaceMergeOutcome> {
  const list = Array.isArray(chosen) ? chosen : [chosen as Workspace]
  const documents = new DocumentRepository(options.db, options.repository)
  const events: Array<{ event: DocumentEvent; kind?: ContentKind }> = []
  let outcome: WorkspaceMergeOutcome | undefined
  const written: Array<{ after(): Promise<void>; atEnd?(): Promise<void> }> = []
  const undo = new MergeUndo(options.rehearse === true)
  let committed = false
  const follow =
    options.follow ??
    (async (work: () => Promise<void>) => {
      await work()
      return true
    })
  // Files sync Main's schema, which takes the schema lock: taken first, as every
  // schema write takes it before the content tree's.
  const files = options.files
  // Media is written too (story 390), under its own tree's lock.
  const locked = (fn: () => Promise<void>) => {
    const whole = () =>
      undo.committed(() => options.db.locks.withLock(Locks.MediaTree, fn), {
        written: () => outcome?.ok === true && options.rehearse !== true,
        made: () => wasPublished(options.db, list),
        async follow() {
          committed = true
          if (written.length === 0) return
          await reached('publish:to-place')
          for (const w of written) await follow(() => w.after())
        },
      })
    return files ? options.db.locks.withLock(Locks.Schema, whole) : whole()
  }
  try {
    await locked(async () => {
      await options.ahead?.()
      await documents.atomically(async (shared, tx) => {
        const workspaces = new WorkspaceRepository(tx)
        const brought: BroughtItems = {}
        const first: Array<{ workspace: Workspace; plan: MergePlan }> = []
        const opens: MayOpen = async (ids) => (await options.mayOpen?.(tx, ids)) ?? new Set()
        const planned = async (workspace: Workspace): Promise<MergePlan> => {
          const answers = options.answers?.get(workspace.id)
          const plan = await planFor(shared, workspaces, workspace, tx, answers)
          const findings = await movesTold(plan.findings, personOpens(tx, options.actor))
          return { ...plan, findings: await folderUsesTold(findings, opens) }
        }
        for (const workspace of list) {
          const plan = await planned(workspace)
          const more = options.findings?.get(workspace.id) ?? []
          first.push({
            workspace,
            plan: { ...plan, findings: [...plan.findings, ...more] },
          })
        }
        /** Story 1027: a rehearsal of several goes on past what can be accepted, to find all of it. */
        const goesOn = options.rehearse === true && list.length > 1
        const inTurn: AskedInTurn[] = []
        const fileAsks: AskedInTurn['files'][] = []
        const hardFiles: string[] = []
        const filePlans: unknown[] = []
        const fileSays: string[] = []
        const fileBlockers: string[] = []
        for (const [n, workspace] of list.entries()) {
          const planned = files
            ? await files.plan(workspace.id, tx, [...filePlans])
            : { conflicts: [], findings: [], ready: null }
          filePlans.push(planned.ready)
          fileSays.push(...(planned.says ?? []))
          const accepted = options.accepted ?? []
          const saidOf = (plan: typeof planned) => [
            ...plan.conflicts,
            ...plan.findings.filter((f) => !lossAccepted(f, accepted)).map((f) => f.says),
          ]
          const said = saidOf(planned)
          // Those not there without the ones before it come of them.
          const apart =
            files && n > 0 && planned.conflicts.length + planned.findings.length > 0
              ? await files.plan(workspace.id, tx, [])
              : planned
          const alone = new Set([...apart.conflicts, ...apart.findings.map((f) => f.says)])
          fileAsks.push(planned.findings.filter((f) => !alone.has(f.says)))
          const once = madeBy({ says: '', key: null }, first.slice(0, n))
          for (const c of said) {
            const words =
              list.length === 1
                ? c
                : `In "${workspace.name}": ${alone.has(c) ? '' : `once ${once}, `}${c}`
            fileBlockers.push(words)
            if (planned.conflicts.includes(c)) hardFiles.push(words)
          }
        }
        // Story 816: those of a workspace merged after another are asked once that one is in Main.
        const madeHere = new Set(
          first.flatMap(({ plan }) =>
            plan.pages.filter((p) => p.page.made).map((p) => normaliseUuid(p.page.key)),
          ),
        )
        const mayOpen = options.mayOpenPage?.(tx) ?? mayOpenPage(tx, options.actor)
        const telling = new Telling()
        const accessBlockers = async (findings: readonly MergeFinding[]) =>
          findingsFor(
            findings.filter((f) => ofAccessPages(f) && !madeHere.has(accessPageGone(f) ?? '')),
            mayOpen,
          )
        const accessNow = (await accessBlockers(first[0]?.plan.findings ?? [])).map((f) =>
          telling.say(f, (list[0] as Workspace).id),
        )
        // Story 705: two merges of one workspace at once, the second finds it merged.
        const mergedAlready: string[] = []
        for (const workspace of list)
          if ((await workspaces.byId(workspace.id))?.state === 'merged')
            mergedAlready.push(
              list.length > 1
                ? `"${workspace.name}" was published already.`
                : 'This workspace was published already.',
            )
        const stopped = mergedAlready.length === 0 ? await options.still?.(tx) : undefined
        const firstBlockers = (which: (f: MergeFinding) => boolean) =>
          first.flatMap(({ workspace, plan }) =>
            mergeBlockersOf(
              { ...plan, findings: plan.findings.filter((f) => !ofAccessPages(f) && which(f)) },
              options.accepted ?? [],
            ).map((blocker) =>
              telling.say(blocker, workspace.id, (b) =>
                list.length > 1 ? `In "${workspace.name}": ${b}` : b,
              ),
            ),
          )
        const never = [
          ...mergedAlready,
          ...(stopped ? [stopped] : []),
          ...(options.rehearse ? [] : await inAnotherRelease(tx, list, options.release?.id)),
          ...accessNow,
          ...betweenThem(first, (w) => settledBy(options.answers?.get(w.id) ?? [])),
        ]
        const blockers = [...never, ...fileBlockers, ...firstBlockers(() => true)]
        const hard =
          never.length + hardFiles.length + firstBlockers((f) => f.blocking === true).length > 0
        /** What is still to be accepted, where a rehearsal goes on past it. */
        const unagreed: string[] = []
        if (blockers.length > 0 && goesOn && !hard) unagreed.push(...blockers)
        else if (blockers.length > 0) {
          outcome = {
            ok: false,
            blockers,
            telling: telling.all,
            plan: first[0]?.plan as MergePlan,
          }
          return
        }
        const merging = list.map((w) => w.id)
        const waiting: Array<{ event: DocumentEvent; at: Date; kind?: ContentKind }> = []
        /** Writes what was recorded, as the pages stand now: before anything moves or goes. */
        const flush = async () => {
          const some = waiting.splice(0)
          if (some.length === 0) return
          if (options.events.recordAll)
            await options.events.recordAll(tx, some, options.actor, merging)
          else for (const { event } of some) await options.events.record(tx, event, options.actor)
        }
        const later = async (event: DocumentEvent, kind?: ContentKind) => {
          const said = { event, ...(kind ? { kind } : {}) }
          events.push(said)
          waiting.push({ ...said, at: new Date() })
        }
        const record = async (event: DocumentEvent, kind?: ContentKind) => {
          await later(event, kind)
          await flush()
        }
        const merged: Done['merged'] = []
        const refusals: string[] = []
        /** Story 1027: what it does that nobody is asked to accept. */
        const noted: string[] = []
        const undoneAgain: Array<{ undoes: string; binned: BinBack[]; name: string }> = []
        /** What stops the workspace being written, naming it, and those published before it. */
        let inIts = (blocker: MergeBlocker) => blocker.says
        const done: Done['done'] = []
        const named: NameTaken[] = []
        const pages: PageChange[] = []
        const folders: FolderMade[] = []
        const items: ChangeItemInput[] = []
        const applying = new Set((options.appliedChanges ?? []).map((c) => c.key))
        // Story 783: what each workspace did to its pages, kept apart for its own event.
        const said: PageOutcome[][] = []
        const pagesDone = new Map<number, { up: PutUp[]; down: ReadonlySet<string> }>()
        let saying: PageOutcome[] = []
        for (const [n, workspace] of list.entries()) {
          saying = []
          said.push(saying)
          const earlier = first.slice(0, n)
          if (list.length > 1)
            inIts = (b) =>
              `In "${workspace.name}": ${n > 0 ? `once ${madeBy(b, earlier)}, ` : ''}${b.says}`
          // Its files first, so its pages are written against the types they need.
          let afterPages: (() => Promise<void>) | undefined
          let mediaSaid: Awaited<ReturnType<WorkspaceFileMerging['apply']>>['mediaSaid']
          if (files) {
            const applied = await files.apply(tx, filePlans[n], undo)
            written.push(applied)
            for (const item of applied.items ?? []) {
              // Story 790: a file more than one of them writes is one item, from before the first.
              const held = items.findIndex((i) => i.kind === item.kind && i.path === item.path)
              const [before] = held >= 0 ? items.splice(held, 1) : []
              items.push(
                before
                  ? {
                      ...item,
                      before: before.before,
                      class: before.class === 'breaking' ? before.class : item.class,
                    }
                  : item,
              )
            }
            afterPages = applied.afterPages
            mediaSaid = applied.mediaSaid
          }
          // Each after the first is planned again against Main as the ones before left it.
          const plan = n === 0 ? (first[0] as { plan: MergePlan }).plan : await planned(workspace)
          const notes = plan.notes ?? []
          const noting = (says: string) =>
            noted.push(
              inIts({
                says: list.length > 1 ? `${says[0]?.toLowerCase()}${says.slice(1)}` : says,
                key: null,
              }),
            )
          const folderNotes: Array<{ key: string | null; says: string }> = []
          for (const [i, { says }] of (
            await notesTold(
              notes,
              mayOpenParent(tx, options.actor),
              options.actor.kind === 'user' ? personOpens(tx, options.actor) : async () => true,
              !options.rehearse,
            )
          ).entries())
            if (notes[i]?.folder) folderNotes.push({ key: notes[i].key, says })
            else noting(says)
          if (n > 0) {
            const settled = settledBy(options.answers?.get(workspace.id) ?? [])
            const before = first[n] as { plan: MergePlan }
            const findings = plan.findings.filter(
              (f) => !ofAccessPages(f) && !settledAsDeleted(f, before.plan, settled),
            )
            const asksItself = new Set(before.plan.findings.map((f) => askedAs(before.plan, f)))
            const turn: AskedInTurn = {
              workspace,
              once: madeBy({ says: '', key: null }, earlier),
              plan: {
                ...plan,
                conflicts: [],
                findings: findings.filter((f) => !f.blocking && !asksItself.has(askedAs(plan, f))),
              },
              files: fileAsks[n] ?? [],
            }
            if (turn.plan.findings.length + turn.files.length > 0) inTurn.push(turn)
            const accepted = options.accepted ?? []
            const found = [
              ...(await accessBlockers(plan.findings)).map((f) => ({ ...f, key: null })),
              ...mergeBlockersOf(
                { ...plan, findings: goesOn ? findings.filter((f) => f.blocking) : findings },
                accepted,
              ),
            ]
            const told = (b: MergeBlocker) =>
              telling.say(b, workspace.id, (says) => inIts({ ...b, says }))
            refusals.push(...found.map(told))
            if (goesOn)
              unagreed.push(
                ...mergeBlockersOf({ ...turn.plan, pending: [], linked: [] }, accepted).map(told),
              )
          }
          if (refusals.length > 0) break
          pagesDone.set(workspace.id, {
            up: putUpBy(plan, workspace.movedFromMain?.what === 'times'),
            down: new Set(plan.pages.flatMap((p) => (p.unpublish ? [p.page.key] : []))),
          })
          const writer = shared.reading({
            settled: new ReadAhead(),
            transaction: new PagesInHand(),
          })
          const here = (says: string) => inIts({ says, key: null })
          await apply(writer, tx, plan, record, options, {
            later,
            async written() {
              await flush()
              await writer.finishPages()
            },
            merged,
            done,
            said: saying,
            named,
            together: broughtTogether(workspace),
            asPublished: workspace.asPublished === true,
            restores: restoreHeld(workspace, plan) !== undefined,
            staged: Boolean(workspace.stagedChanges?.length),
            note: (says) => noted.push(inIts({ says, key: null })),
            workspace: workspace.id,
            pages,
            removed: items,
            refuse: (says, tells) =>
              refusals.push(telling.say({ says, tells }, workspace.id, here)),
            misplacedAccepted: () =>
              Boolean(workspace.stagedChanges?.length) &&
              (goesOn || (options.accepted ?? []).includes(MISPLACED_PAGES)),
          })
          for (const change of workspace.stagedChanges ?? [])
            if (applying.has(change.key))
              folders.push(...(await makeFolders(shared, tx, change.foldersMade ?? [])))
          for (const change of workspace.stagedChanges ?? [])
            if (applying.has(change.key))
              folders.push(...(await fileInFolders(shared, tx, change.filed ?? [])))
          for (const says of await takeFolders(shared, tx, { workspace, applying, plan }, options, {
            pages,
            items,
            done,
          }))
            noted.push(inIts({ says, key: null }))
          for (const { key, says } of folderNotes)
            if (pages.some((p) => p.kind === 'element-folder' && p.key === key)) noting(says)
          // Story 1076: a draft it leaves beside what went live, unless that is no longer what it goes beside.
          for (const change of workspace.stagedChanges ?? [])
            for (const draft of applying.has(change.key) ? (change.drafts ?? []) : []) {
              const page = pages.find((p) => normaliseUuid(p.key) === normaliseUuid(draft.key))
              const repo = shared.ofKind(draft.kind as ContentKind)
              const now = page && (await repo.byKey(draft.key))
              if (!page || !now?.published || now.isTrashed || draftOver(now) !== draft.over)
                continue
              await repo.update(
                {
                  key: now.key,
                  contentTypeKey: now.contentTypeKey,
                  parentKey: now.parentKey,
                  values: draft.values,
                  variants: draft.variants,
                  keepNames: true,
                } as SaveDocumentInput,
                { answer: false },
              )
              await record({ type: 'saved', key: now.key }, draft.kind as ContentKind)
              page.eventId = (await repo.eventMarkers(now.key))?.head ?? page.eventId
            }
          // Story 544: settings name media the workspace made, so they follow its pages.
          await afterPages?.()
          await new MediaAccessRepository(tx).stampPublished(
            plan.pages.flatMap(({ page }) =>
              page.made && page.kind === 'media' ? [page.nodeId] : [],
            ),
            mediaSaid,
          )
          // Story 425: each page it made or moved, with its parent's children in order now.
          const placed = [
            ...plan.pages
              .filter((p) => p.page.made && isOrdered(p.page.kind))
              .map((p) => p.page.key),
            ...plan.pending.flatMap(({ pending }) =>
              pending.kind === 'move' && pending.key !== null ? [pending.key] : [],
            ),
          ]
          // A parent's children are listed once, where its last page stood among them.
          const parentOf = new ReadAhead()
          parentOf.expect('key', placed.map(normaliseUuid))
          const reader = shared.reading({ pages: parentOf })
          const parents = new Map<string, { kind: OrderedKind; parentKey: string | null }>()
          for (const key of placed) {
            const node = await reader.nodes.byKey(key)
            const kind = node && orderedKindOf(node)
            if (!kind || !shared.ofKind(kind).sees(node)) continue
            const parent = node.parentId > 0 ? await reader.nodes.byId(node.parentId) : undefined
            const parentKey = parent?.key ?? null
            const path = siblingsPath(orderedUnder(kind, parentKey))
            parents.delete(path)
            parents.set(path, { kind, parentKey })
          }
          for (const [path, { kind, parentKey }] of parents) {
            const held = items.findIndex((i) => i.path === path)
            if (held >= 0) items.splice(held, 1)
            items.push({
              path,
              kind: 'page',
              class: 'none',
              before: null,
              after: JSON.stringify(await shared.ofKind(kind).childOrder(parentKey)),
            })
          }
          const madeHere = plan.pages.flatMap(({ page }) => (page.made ? [page.key] : []))
          for (const says of await hostsPutBack(tx, workspace.id, madeHere))
            noted.push(inIts({ says, key: null }))
          const sources = new ChangeSourceRepository(tx)
          Object.assign(brought, await sources.broughtIn(workspace.id))
          const again = await sources.binnedBy(workspace.id)
          if (again) undoneAgain.push({ ...again, name: workspace.name })
          await workspaces.closeMerged(workspace.id, options.userKey)
          // Story 1039: what another workspace has under the key of one made here is its change of it.
          await settleTwins(tx, shared, madeHere)
        }
        // What Main's definitions refuse of what was written: named, and all of it undone.
        if (refusals.length + unagreed.length > 0) {
          outcome = {
            ok: false,
            blockers: [...refusals, ...unagreed],
            telling: telling.all,
            plan: first[0]?.plan as MergePlan,
            ...(inTurn.length > 0 ? { inTurn } : {}),
          }
          throw new Undone()
        }
        // Story 381: the merge is a change, its files and pages each with before and after.
        const changeId = await recordChange(tx, list, options, items, pages, merged, done, folders)
        // Story 980: what an import brought is what the next compares with, once it is in Main.
        const remembered = await new ContentAppliedRepository(tx).published(brought, changeId)
        await new ChangeRepository(tx).items(changeId, remembered)
        for (const { name, ...undo } of undoneAgain)
          for (const says of (await options.binBack?.(tx, undo, changeId)) ?? [])
            noted.push(list.length > 1 ? `In "${name}": ${says}` : says)
        // Story 675: the workspaces' comments stay with their pages, closed and read only.
        await keepMergedComments(
          tx,
          list.map((w) => w.id),
          changeId,
          options.userKey ?? null,
        )
        const made = await new ChangeRepository(tx).byId(changeId)
        if (made) {
          if (!options.rehearse)
            await options.closing?.(tx, { id: changeId, key: made.key, pages: pagesDone })
          const written = { id: changeId, key: made.key, items: pages, files: items }
          const told = options.rehearse ? undefined : await options.toldOf?.(tx, written)
          // Story 400: each workspace the merge closed, announced with the change it made.
          for (const [n, workspace] of list.entries())
            await workspaces.announceMerged(
              workspace.id,
              { key: made.key, name: made.name, ...told },
              options.userKey ?? null,
              mergedPages(said[n] ?? []),
              options.scheduledFor,
            )
        }
        for (const each of written) await each.atEnd?.()
        if (!options.rehearse) {
          await reached('publish:all-written')
          await workHappened(tx, { change: changeId })
        }
        outcome = {
          ok: true,
          merged,
          done,
          rehearsed: options.rehearse === true,
          changeId,
          ...(merged.length + done.length + items.length + fileSays.length === 0
            ? { nothingToDo: true as const }
            : {}),
          ...(named.length > 0 ? { named } : {}),
          ...(named.length + fileSays.length + noted.length > 0
            ? { warnings: [...named.map(nameTakenWords), ...fileSays, ...noted] }
            : {}),
          ...(inTurn.length > 0 ? { inTurn } : {}),
        }
        if (options.rehearse) {
          await lookAtCheckpoint()
          throw new Rehearsed()
        }
      })
    })
  } catch (error) {
    if (!committed) {
      undo.undo()
      if (!(error instanceof Rehearsed) && !(error instanceof Undone)) throw error
      return outcome as WorkspaceMergeOutcome
    }
  }
  await reached('publish:committed')
  if (outcome?.ok)
    await follow(async () => {
      for (const { event, kind } of events) options.events.afterCommit?.(event, options.actor, kind)
    })
  return outcome as WorkspaceMergeOutcome
}

/**
 * Bins the Library folders it deletes, kept with the change: those its staged changes did (story
 * 1078), and those that wait in it (story 1273); and deletes those of blueprints (story 1302).
 * Answers what is said of them.
 */
async function takeFolders(
  shared: DocumentRepository,
  tx: Db,
  {
    workspace,
    applying,
    plan,
  }: { workspace: Workspace; applying: ReadonlySet<string>; plan: MergePlan },
  options: Pick<WorkspaceMergeOptions, 'folderBinned' | 'actor'>,
  out: { pages: PageChange[]; items: ChangeItemInput[]; done: Done['done'] },
): Promise<string[]> {
  const waiting = plan.pending.flatMap(({ pending: p }) =>
    p.folder && p.kind === 'trash' && p.key !== null ? [p.key] : [],
  )
  const staged = (workspace.stagedChanges ?? []).flatMap((change) =>
    applying.has(change.key) ? (change.foldersBinned ?? []).map(({ key }) => key) : [],
  )
  const keys = [...staged, ...waiting]
  const left = (await takeBlueprintFolders(tx, plan, out)).map(folderStaysWords)
  if (keys.length === 0) return left
  const { binned, items, stays } = await binFolders(shared, tx, keys, out)
  out.items.push(...items)
  for (const { key, name } of binned) {
    if (waiting.includes(key)) out.done.push({ key, name, kind: 'trash' })
    out.pages.push({
      key,
      kind: 'element-folder',
      action: 'recycle',
      beforeEventId: null,
      beforePublishedEventId: null,
      eventId: null,
    })
    await options.folderBinned?.(tx, key)
  }
  return [...left, ...stays.map(({ name }) => folderStaysWords(name))]
}

/** Deletes the folders of blueprints it takes, deepest first. Answers those something else is in. */
async function takeBlueprintFolders(
  tx: Db,
  { pending }: MergePlan,
  out: { pages: PageChange[]; items: ChangeItemInput[]; done: Done['done'] },
): Promise<string[]> {
  const folders = new FolderRepository(tx, ...FOLDERS.blueprint)
  const nodes = new NodeRepository(tx)
  const stays: string[] = []
  const going: NodeRow[] = []
  for (const { pending: p } of pending)
    if (p.folder && p.kind === 'delete') going.push(...(await nodes.byIds([p.nodeId])))
  for (const { key, text } of going.sort((a, b) => b.level - a.level)) {
    const was = await folders.byKey(key)
    if (!was) continue
    const name = text ?? key
    if ((await folders.delete(key)) !== 'deleted') {
      stays.push(name)
      continue
    }
    out.items.push(keptFolder(was))
    out.done.push({ key, name, kind: 'delete' })
    out.pages.push({
      key,
      kind: 'blueprint-folder',
      action: 'recycle',
      beforeEventId: null,
      beforePublishedEventId: null,
      eventId: null,
    })
  }
  return stays
}

interface FolderMade {
  key: string
  kind: 'element-folder' | 'blueprint-folder'
}

const FOLDERS = {
  element: [ObjectTypes.ElementContainer, ObjectTypes.Element],
  blueprint: [ObjectTypes.DocumentBlueprintContainer, ObjectTypes.DocumentBlueprint],
} as const

/** Story 1293: makes the folders a staged change brings that Main still lacks, in their order. */
async function makeFolders(
  shared: DocumentRepository,
  tx: Db,
  folders: NonNullable<StagedChange['foldersMade']>,
): Promise<FolderMade[]> {
  const made: FolderMade[] = []
  for (const { key, kind, name, parentKey } of folders) {
    const { nodes } = shared.ofKind(kind)
    if (await nodes.byKey(key)) continue
    const [container, holds] = FOLDERS[kind]
    const parent = parentKey === null ? undefined : await nodes.byKey(parentKey)
    const into = parent?.objectType === container && !parent.trashed ? parent.key : null
    await new FolderRepository(tx, container, holds).create({ key, name, parentKey: into })
    made.push({ key, kind: `${kind}-folder` })
  }
  return made
}

/**
 * Story 616: makes the folders Main lacks for what a staged change put in them, and files
 * each item there, unless somebody has placed it elsewhere since. Answers each folder it made.
 */
async function fileInFolders(
  shared: DocumentRepository,
  tx: Db,
  filed: NonNullable<StagedChange['filed']>,
): Promise<FolderMade[]> {
  const made: FolderMade[] = []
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
      // Binned or deleted in Main since, what was to go in it goes to the top (story 1021).
      if (folder.here && (!here || here.trashed)) continue
      if (here && (here.objectType !== container || here.trashed)) break
      if (!here) {
        await folders.create({ key: folder.key, name: folder.name, parentKey: into })
        made.push({ key: folder.key, kind: `${item.kind}-folder` })
      }
      into = folder.key
    }
    if (into !== null) await repo.move(item.key, into)
  }
  return made
}

/** Story 1151: what came out of the recycle bin with what it was in, as its change keeps it. */
const cameOut = (
  node: NodeRow,
  kind: ContentKind,
  versions: ReadonlyMap<string, number>,
): PageChange => {
  const key = normaliseUuid(node.key)
  // As it is, for another site that has to make it again (story 1279).
  const head = versions.get(key) ?? null
  return {
    key,
    kind: node.objectType === ObjectTypes.ElementContainer ? 'element-folder' : kind,
    action: 'unrecycle',
    beforeEventId: head,
    beforePublishedEventId: null,
    eventId: head,
  }
}

/** Story 460: the rule a page's plan takes, when it takes one: `null` removes Main's. */
function takenAccess(plan: PageMergePlan): PageAccess | null | undefined {
  const field = plan.take.find((f) => f.field === '@access')
  return field ? ((field.mine ?? null) as PageAccess | null) : undefined
}

/** A parent's key by its node; null for the top level. */
const keyIn = (shared: DocumentRepository) => async (id: number | null) =>
  id === null || id === SystemNodes.Root ? null : ((await shared.nodes.byId(id))?.key ?? null)

/** A plan's names for a page, in each of its languages, as its save has them. */
const NAME_FIELD = '@name'
const namesOf = (plan: PageMergePlan): Named[] =>
  saveOf(plan, undefined).variants.map(({ culture, name }) => ({ culture, name }))

/**
 * Story 739: the names of the pages a plan makes, renames or moves, each beside those that will
 * be there once all of it is done: one Main gained since the workspace opened keeps its name,
 * and the workspace's page takes a free one. What the plan takes away or moves on stands in the
 * way of none. Two of `together` that share a name keep it.
 */
async function namesAtMerge(
  shared: DocumentRepository,
  plan: MergePlan,
  together: ReadonlySet<string>,
): Promise<{ names: Map<string, Named[]>; taken: NameTaken[] }> {
  const keyOf = keyIn(shared)
  const ofPages = plan.pending.filter((p) => (p.pending.objectKind ?? 'document') === 'document')
  const going = new Set<string>()
  const placed = new Map<string, string | null>()
  for (const { pending } of ofPages) {
    if (pending.key === null) continue
    const key = normaliseUuid(pending.key)
    if (pending.kind === 'trash' || pending.kind === 'delete') going.add(key)
    if (pending.kind === 'move') placed.set(key, await keyOf(pending.targetParentId))
  }
  const arrivals: Arrival[] = []
  for (const each of plan.pages) {
    const key = normaliseUuid(each.page.key)
    if (each.page.kind !== 'document' || going.has(key)) continue
    const moved = placed.has(key)
    const given = new Set(
      each.take
        .filter((f) => f.field.startsWith(NAME_FIELD) && !sameValue(f.mine, f.theirs))
        .map((f) => f.field.slice(NAME_FIELD.length + 1)),
    )
    if (!each.page.made && !moved && given.size === 0) continue
    const node = each.page.made ? undefined : await shared.nodes.byKey(key)
    if (node?.trashed && !moved) continue
    arrivals.push({
      key,
      parentKey: moved
        ? (placed.get(key) as string | null)
        : node
          ? await keyOf(node.parentId)
          : each.page.parentKey && normaliseUuid(each.page.parentKey),
      names: namesOf(each),
      ...(each.page.made || moved ? {} : { gave: (n) => given.has(n.culture ?? '') }),
    })
  }
  for (const [key, parentKey] of placed)
    if (!going.has(key) && !arrivals.some((a) => a.key === key)) {
      const names = await shared.names(key)
      if (names.length > 0) arrivals.push({ key, parentKey, names })
    }
  return shared.namesArriving(arrivals, { without: going, together })
}

/** One workspace's plan, written into Main through its own save, publish, move and delete. */
async function apply(
  sharedAll: DocumentRepository,
  tx: Db,
  plan: MergePlan,
  record: (event: DocumentEvent, kind?: ContentKind) => Promise<void>,
  options: WorkspaceMergeOptions,
  out: Pick<Done, 'merged' | 'done'> & {
    /** Story 783: what it did to each page, for its workspace's event. */
    said: PageOutcome[]
    /** Story 739: the names it could not have, and the pages staged with others of their name. */
    named: NameTaken[]
    together: ReadonlySet<string>
    /** Story 793: the publishing request's own workspace, held to what a publish in Main is. */
    asPublished: boolean
    /** Story 1151: it is a change that restores something and does nothing else. */
    restores: boolean
    /** It came from another site, which says itself who may see what it brings. */
    staged: boolean
    /** Says something it does that nobody is asked to accept. */
    note(says: string): void
    /** The workspace being published. */
    workspace: number
    pages: PageChange[]
    removed: ChangeItemInput[]
    /** Records an event with those of the other pages written. */
    later(event: DocumentEvent, kind?: ContentKind): Promise<void>
    /** The pages are written: what was recorded of them, and what is to be indexed, goes in. */
    written(): Promise<void>
    /** What Main's definitions refuse of a page as it is written: the merge is undone. */
    refuse(says: string, tells?: Tells): void
    /** Story 492: whether a page standing where its type is not allowed was accepted there. */
    misplacedAccepted?(): boolean
  },
): Promise<void> {
  const keyOf = keyIn(sharedAll)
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
  const given = await namesAtMerge(sharedAll, plan, out.together)
  out.named.push(...given.taken)
  const folderTo = async (key: string, to: string | null) => {
    const folders = new FolderRepository(tx, ...FOLDERS.element)
    const moved = await folders.move(key, to)
    if (moved === 'moved') return moved
    return moved === 'not-found' || moved === 'target-not-found' ? 'notFound' : 'invalid'
  }
  /**
   * Story 892: moves an item where the workspace has it, or refuses the publish: its new parent
   * may have been deleted, binned or moved beneath it in Main. Undefined where it was refused.
   */
  const moveTo = async (
    { key, name, objectKind, folder, targetParentId }: MergePlan['pending'][number]['pending'],
    options: { accessChecked?: boolean } = {},
  ): Promise<{ to: string | null } | undefined> => {
    const to = await keyOf(targetParentId)
    const shared = sharedAll.ofKind(objectKind ?? 'document')
    const node = await shared.nodes.byKey(key as string)
    const why = node?.trashed ? await whyNotOutOfBinTold(tx, node) : undefined
    if (why) {
      out.refuse(why.says, why.tells)
      return undefined
    }
    const gone = to === null && targetParentId !== null && targetParentId !== SystemNodes.Root
    const moved = gone
      ? 'notFound'
      : folder
        ? await folderTo(key as string, to)
        : await shared.move(key as string, to, { ...options, keepNames: true })
    if (moved === 'moved') return { to }
    out.refuse(
      moved === 'notFound'
        ? `"${name}": where it was moved to is no longer in Main. Move it somewhere else first.`
        : `"${name}": where it was moved to is in the recycle bin in Main, or beneath it there. Move it somewhere else first.`,
    )
    return undefined
  }
  /** Whether the plan writes nothing of a page: one only moved, or published as it is. */
  const asItIs = ({ page, take, publish, unpublish }: MergePlan['pages'][number]) =>
    !page.made && !publish && !unpublish && take.every((f) => f.field === '@access')
  /** A moved page's name where it goes, live with it where the page is and may be. */
  const nameWhere = async (key: string) => {
    const names = given.names.get(normaliseUuid(key))
    const own = plan.pages.find((p) => normaliseUuid(p.page.key) === normaliseUuid(key))
    if (!names || (own && !asItIs(own))) return
    await sharedAll.rename(key, names, {
      userId: options.userId,
      publishName: (await options.publishRefusal?.(key, 'publish')) === undefined,
    })
  }
  // Story 430: out of the recycle bin first, as a page in it cannot be published.
  const outOfBin = new Map<
    number,
    {
      from: { parentKey: string | null; trashed: boolean }
      along: string[]
      before: Awaited<ReturnType<DocumentRepository['eventMarkers']>>
      /** It went back to where it was, which asks no rule of what it is in. */
      back: boolean
      /** What came out with it, as its change keeps each. */
      with: PageChange[]
    }
  >()
  /** Story 1151: who may see what came out of the bin, as it was before it went there. */
  const limits: Array<{ key: string; name: string; media: boolean; back: LimitsBack }> = []
  const from = { pages: out.pages.length, items: out.removed.length }
  const taken = await TakenFromMain.before(
    tx,
    sharedAll,
    out.workspace,
    plan.pending.map(({ pending }) => pending),
    new Set(plan.pages.flatMap(({ page }) => (page.made ? [] : [page.nodeId]))),
    (type) => KIND_OF[type],
  )
  // What it made is there first, for what comes out of the bin to go after it, or into it.
  for (const kind of KINDS)
    await sharedAll
      .ofKind(kind)
      .adoptWorkspacePages(
        plan.pages.flatMap(({ page }) => (page.made && page.kind === kind ? [page.nodeId] : [])),
      )
  // What is to be binned again is out while the workspace's go in it, and its own change is none.
  const backInBin = new Set<number>()
  const movedOut = new Set(
    plan.pending.flatMap(({ pending: p }) => (p.kind === 'move' ? [p.nodeId] : [])),
  )
  for (const { pending } of plan.pending) {
    if (!binnedAgain(pending) || pending.key === null) continue
    const shared = sharedAll.ofKind(pending.objectKind ?? 'document')
    const binned = await shared.nodes.byId(pending.nodeId)
    if (!binned?.trashed) continue
    // It comes out with what it is in, and is binned by itself after (story 1302).
    if (binned.path.split(',').some((id) => movedOut.has(Number(id)))) continue
    const was = (await shared.originalParent(pending.key)) ?? null
    const alone = { accessChecked: true, keepNames: true }
    if ((await shared.move(pending.key, was, alone)) !== 'moved' && was !== null)
      await shared.move(pending.key, null, alone)
    backInBin.add(pending.nodeId)
  }
  for (const { pending } of plan.pending) {
    if (pending.kind !== 'move' || pending.key === null) continue
    const shared = sharedAll.ofKind(pending.objectKind ?? 'document')
    const node = await shared.nodes.byId(pending.nodeId)
    if (!node?.trashed) continue
    const from = {
      parentKey: await keyOf(node.parentId ?? null),
      trashed: true,
      binnedFrom: await shared.binnedFrom(pending.key),
    }
    const before = await shared.eventMarkers(pending.key)
    const found = out.staged
      ? undefined
      : await restoreOf(tx, pending.key, await keyOf(pending.targetParentId))
    const were = found && (await limitsBack(tx, found.items, { change: found.change }))
    const below = await shared.nodes.below(
      node,
      pending.folder ? [...FOLDERS.element] : [node.objectType as string],
    )
    if (!(await moveTo(pending, { accessChecked: true }))) continue
    const names = new Map([node, ...below].map((one) => [normaliseUuid(one.key), one.text ?? '']))
    // In another place, one nothing is kept of is under that place's rules, and has none to ask of.
    const keptOf = new Set(found?.items.flatMap(({ key, limits }) => (limits ? [key] : [])))
    for (const [key, back] of were ?? [])
      if (found?.back || keptOf.has(key))
        limits.push({
          key,
          name: names.get(key) ?? key,
          media: pending.objectKind === 'media',
          back,
        })
    if (!pending.folder) await nameWhere(pending.key)
    const kind = pending.objectKind ?? 'document'
    if ((out.restores || pending.folder) && kind !== 'document')
      await options.restored?.(tx, {
        kind: pending.folder ? 'folder' : (kind as 'media' | 'element'),
        key: pending.key,
        binnedFrom: from.binnedFrom,
      })
    else if (out.restores)
      await record({ type: 'restored', key: pending.key, binnedFrom: from.binnedFrom }, kind)
    else await record({ type: 'moved', key: pending.key, from }, pending.objectKind)
    const cameWith = kind !== 'document' && (out.restores || pending.folder)
    const versions = cameWith
      ? await new ChangeRepository(tx).newestVersions(below.map((one) => one.key))
      : new Map<string, number>()
    outOfBin.set(pending.nodeId, {
      from,
      along: below.map((one) => normaliseUuid(one.key)),
      before,
      back: found?.back === true,
      with: cameWith ? [...below].reverse().map((one) => cameOut(one, kind, versions)) : [],
    })
  }
  const keys = plan.pages.map(({ page }) => normaliseUuid(page.key))
  /** The pages as they stand, for reading only: taken again once they are written. */
  const standing = () => {
    const pages = new ReadAhead()
    pages.expect('key', keys)
    return sharedAll.reading({ pages })
  }
  const start = standing()
  const made = plan.pages.filter(({ page }) => page.made)
  const typeless = await sharedAll.ofWorkspaceTypes(made.map(({ page }) => page.nodeId))
  for (const { page, name } of made)
    if (typeless.has(page.nodeId))
      out.refuse(
        `"${name}" is made of a type that is not in Main. Bring the type back, or delete it first.`,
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
    outOfBin.size + backInBin.size === 0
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
  /** What it took down, each with the languages; none for a page as a whole. */
  const takenDown = new Map<string, string[]>()
  /** Story 1043: one for each page, from where it stood before the first thing done to it. */
  const keepPlace = (...[key, before, after]: Parameters<typeof placeItem>) => {
    const { path } = placeItem(key, before, after)
    const held = out.removed.findIndex((i) => i.path === path)
    const first = held < 0 ? {} : JSON.parse(out.removed[held]?.before ?? '{}')
    const item = placeItem(
      key,
      { ...before, ...first },
      { ...after, down: takenDown.get(normaliseUuid(key)) ?? [] },
    )
    if (held < 0) out.removed.push(item)
    else out.removed[held] = item
  }
  const earlierOf = await versionsDue(tx, out.workspace)
  // Nothing moves until every page is written, so where each is and its type are read once.
  await sharedAll.writingTogether(keys, async (writer) => {
    for (const pagePlan of plan.pages) {
      const { page } = pagePlan
      // Each kind through its own repository: pages, media, Library items (story 390).
      const shared = writer.ofKind(page.kind)
      const before = page.made ? undefined : await start.ofKind(page.kind).eventMarkers(page.key)
      const own = given.names.get(normaliseUuid(page.key))
      const names = asItIs(pagePlan) ? undefined : own
      const called = own?.[0]?.name ?? pagePlan.name
      const say = (did: PageOutcome['did'], cultures: string[] | null) => {
        if (page.kind !== 'document') return
        for (const culture of cultures ?? [null])
          out.said.push({ key: page.key, name: called, did, culture })
      }
      let invalid = false
      if (page.made || names || pagePlan.take.some((f) => f.field !== '@access')) {
        const save: SaveDocumentInput = { ...saveOf(pagePlan, options.userId), keepNames: true }
        if (names) save.variants = names.map((name) => ({ ...name, segment: null }))
        try {
          save.values = await shared.asMainKeeps(
            save,
            out.workspace,
            new Set(pagePlan.take.map((f) => f.field)),
            options.convert,
          )
        } catch (error) {
          if (!(error instanceof NotKeptInMain)) throw error
          out.refuse(
            `"${pagePlan.name}": "${error.field}" has another editor in Main now, and what the workspace has in it ${error.message}. Change it in the workspace first.`,
            ofPage(page.key, pagePlan.name),
          )
          continue
        }
        // Story 456: blocks the merged definitions no longer offer where the workspace put them.
        const taken = new Set(pagePlan.take.flatMap((f) => (f.value ? [f.value.alias] : [])))
        for (const error of await shared.validate(save, null, 'blocks'))
          if (page.made || taken.has(error.alias)) {
            invalid = true
            out.refuse(
              `"${pagePlan.name}": ${error.alias}: ${error.messages.join(' ')}`,
              ofPage(page.key, pagePlan.name),
            )
          }
        const earlier = page.made ? earlierOf.get(normaliseUuid(page.key)) : undefined
        if (earlier) await shared.earlierVersionsBack(save, earlier)
        await shared.update(save, { answer: false })
        await out.later({ type: page.made ? 'created' : 'saved', key: page.key }, page.kind)
        say('changed', null)
      }
      const why = placement.get(page.key)
      if (why) refuseAt(pagePlan.name, why)
      let published = false
      let unpublished = false
      if (pagePlan.publish && !invalid) {
        const cultures = pagePlan.publish.cultures
        const why = await refusal(page.key, 'publish')
        if (why) out.refuse(`"${pagePlan.name}": ${why}`)
        else {
          try {
            await shared.publish(page.key, cultures, {
              answer: false,
              beneathUnpublished: !out.asPublished,
            })
          } catch (error) {
            if (!(error instanceof PublishBlockedError)) throw error
            out.refuse(
              `"${pagePlan.name}": ${error.message}`,
              error.errors.length > 0 ? ofPage(page.key, pagePlan.name) : undefined,
            )
            continue
          }
          await out.later({ type: 'published', key: page.key, cultures }, page.kind)
          say('published', cultures)
          published = true
        }
      }
      if (pagePlan.unpublish) {
        const cultures = pagePlan.unpublish.cultures
        const why = await refusal(page.key, 'unpublish')
        if (why) out.refuse(`"${pagePlan.name}": ${why}`)
        else {
          if (!(await shared.unpublish(page.key, cultures))) {
            out.refuse(`"${pagePlan.name}": it could not be taken down, as it is not in Main.`)
            continue
          }
          await out.later({ type: 'unpublished', key: page.key, cultures }, page.kind)
          say('unpublished', cultures)
          unpublished = true
          takenDown.set(normaliseUuid(page.key), cultures ?? [])
        }
      }
      if (takenAccess(pagePlan) !== undefined) say('changed', null)
      out.merged.push({
        key: page.key,
        name: called,
        published,
        unpublished,
        ...(pagePlan.stays ? { down: true } : {}),
        ...(page.cultures.length > 0
          ? {
              languages: {
                ...(published ? { published: pagePlan.publish?.cultures ?? [] } : {}),
                ...(unpublished ? { unpublished: pagePlan.unpublish?.cultures ?? [] } : {}),
                ...(pagePlan.stays ? { down: pagePlan.stays.cultures ?? [] } : {}),
              },
            }
          : {}),
      })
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
    if (!takenDown.has(normaliseUuid(page.key))) continue
    // Story 411: its change says it was taken down, as the page read back cannot.
    const now = await end.ofKind(page.kind).byKey(page.key)
    if (now)
      keepPlace(
        page.key,
        { parentKey: now.parentKey, published: true },
        { parentKey: now.parentKey, published: now.published },
      )
  }

  // Story 460: who may see each page, once every page it may name is in Main.
  const rules = new PublicAccessRepository(tx)
  let rulesChanged = false
  const asked = new Set(
    plan.pages.flatMap((p) => (takenAccess(p) === undefined ? [] : [normaliseUuid(p.page.key)])),
  )
  const putBack = limits.filter(({ key }) => !asked.has(key))
  for (const { key, name, media, back } of putBack) {
    if (back.access)
      await record({
        type: 'publicAccessChanged',
        key,
        change: (await rules.ruleOf(key)) === null ? 'added' : 'set',
      })
    if (back.held)
      out.note(
        media
          ? `"${name}" is closed to visitors, as nothing says who could see it before it was deleted.`
          : `"${name}" was open to fewer people before it was deleted. Check who may see it before you publish it.`,
      )
  }
  await putLimits(tx, putBack)
  for (const pagePlan of plan.pages) {
    const after = takenAccess(pagePlan)
    if (after === undefined) continue
    const key = pagePlan.page.key
    const before = await rules.ruleOf(key)
    if (JSON.stringify(before) === JSON.stringify(after)) continue
    if (!(await rules.put(key, after))) {
      out.refuse(
        `"${pagePlan.name}": who may see it names a page Main does not have.`,
        ofPage(key, pagePlan.name),
      )
      continue
    }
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
  // Story 1165: a save says nothing itself of media, as the media operations do for theirs.
  const media = plan.pages.flatMap(({ page }) => (page.kind === 'media' ? [page.key] : []))
  if (media.length > 0)
    await appendCacheInstruction(tx, {
      kind: 'content',
      payload: { media },
      by: options.repository?.nodeId,
    })

  // Story 411: each parent's children's order before its first reorder, for the change.
  const orders = new Map<
    string | null,
    { kind: ContentKind; parentKey: string | null; before: string[] }
  >()
  /** The places the workspace gives below each parent, which what came there in Main since gives way to. */
  const ordered = new Map<
    string,
    { kind: ContentKind; parentKey: string | null; at: Map<string, number> }
  >()
  const place = (kind: ContentKind, parentKey: string | null, key: string, sortOrder: number) => {
    const slot = `${kind}:${parentKey ?? ''}`
    const held = ordered.get(slot) ?? { kind, parentKey, at: new Map<string, number>() }
    ordered.set(slot, held)
    held.at.set(normaliseUuid(key), sortOrder)
  }
  let madeAndBinned = false
  /** What is directly below one, in order: in the bin where that is in the bin (story 1011). */
  const childKeys = (kind: ContentKind, parentKey: string | null) =>
    sharedAll.ofKind(kind).childOrder(parentKey, { inBin: true })
  /** Keeps a parent's order as it is now, unless it is kept already. */
  const orderedFrom = async (kind: ContentKind, parentKey: string | null) => {
    const under = orderedUnder(kind, parentKey)
    if (isOrdered(kind) && !orders.has(under))
      orders.set(under, { kind, parentKey, before: await childKeys(kind, parentKey) })
  }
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
    interface Beneath {
      parentKey: string | null
      kind: ContentKind
      places: Array<{ key: string; sortOrder: number }>
    }
    const beneath = new Map<string, Beneath>()
    const parentOf = new Map<string, string | null>()
    const elsewhere = new Set<number>()
    for (const { key, nodeId, sortOrder, objectKind, baseParentId } of sorts) {
      const node = await reader.nodes.byId(nodeId)
      // One Main has moved since keeps its place there: the order given was of what it was in (1071).
      // One it has binned stays in the bin (1141).
      const moved = baseParentId !== null && node?.parentId !== baseParentId
      if (node && (node.trashed || moved)) {
        elsewhere.add(nodeId)
        continue
      }
      const parent =
        node && node.parentId !== SystemNodes.Root
          ? await reader.nodes.byId(node.parentId)
          : undefined
      const parentKey = parent?.key ?? null
      parentOf.set(key as string, parentKey)
      // Each kind has a top level of its own, and its own repository.
      const kind = objectKind ?? 'document'
      const slot = `${kind}:${parentKey ?? ''}`
      const held: Beneath = beneath.get(slot) ?? { parentKey, kind, places: [] }
      beneath.set(slot, held)
      held.places.push({ key: key as string, sortOrder: sortOrder as number })
      place(kind, parentKey, key as string, sortOrder as number)
    }
    for (const { parentKey, kind, places } of beneath.values()) {
      const shared = sharedAll.ofKind(kind)
      await orderedFrom(kind, parentKey)
      // One that is not there any more keeps none of the others from its place.
      if ((await shared.sort(parentKey, places)) === 'notFound')
        for (const place of places) await shared.sort(parentKey, [place])
    }
    for (const pending of sorts) {
      if (elsewhere.has(pending.nodeId)) continue
      const key = pending.key as string
      await out.later({ type: 'sorted', parentKey: parentOf.get(key) ?? null }, pending.objectKind)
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
  let rulesDropped = false
  for (let n = 0; n < plan.pending.length; n++) {
    const sorts = []
    for (; plan.pending[n]?.pending.kind === 'sort'; n++) {
      const { pending } = plan.pending[n] as MergePlan['pending'][number]
      if (pending.key !== null && pending.sortOrder !== null) sorts.push(pending)
    }
    if (sorts.length > 0) await reorder(sorts)
    for (const { key, name, objectKind } of sorts)
      if (key !== null && (objectKind ?? 'document') === 'document')
        out.said.push({ key, name, did: 'sorted', culture: null })
    const pending = plan.pending[n]?.pending
    if (!pending) break
    const key = pending.key
    if (pending.kind === 'gone' || key === null) continue
    // Story 1273: a folder goes once what is in it has (`takeFolders`).
    if (pending.folder && (pending.kind === 'trash' || pending.kind === 'delete')) continue
    const shared = sharedAll.ofKind(pending.objectKind ?? 'document')
    const left = pending.kind === 'move' ? outOfBin.get(pending.nodeId) : undefined
    const before = left ? left.before : await shared.eventMarkers(key)
    const there = taken.has(key) ? await shared.nodes.byKey(key) : undefined
    // Gone already, by itself or with what was above it.
    if (taken.has(key) && !there) continue
    // A delete takes the page's history with it: its change keeps the page as it stood (story 383).
    // Story 411: so does one moved to the bin, which the bin may empty before the change is taken.
    if (pending.kind === 'delete' || pending.kind === 'trash') {
      const doc = there || backInBin.has(pending.nodeId) ? undefined : await shared.asRemoved(key)
      if (there && pending.kind === 'delete') await taken.goes(there)
      else if (doc)
        out.removed.push({
          path: `${REMOVED_PAGE_PREFIX}${key}`,
          kind: 'page',
          class: 'none',
          before: JSON.stringify(doc),
          after: null,
        })
    }
    let stays = false
    if (pending.kind === 'move') {
      const node = await shared.nodes.byId(pending.nodeId)
      const from = left?.from ?? {
        parentKey: await keyOf(node?.parentId ?? null),
        trashed: node?.trashed ?? false,
        ...(node?.trashed ? { binnedFrom: await shared.binnedFrom(key) } : {}),
        ...(node ? { sortOrder: node.sortOrder } : {}),
      }
      const isThere =
        !left && node !== undefined && !node.trashed && node.parentId === pending.targetParentId
      // Main has it there already: it keeps the place Main gave it (story 1141).
      stays = isThere && pending.sortOrder === null
      // Given one by the workspace too, it is put in order and not moved.
      if (isThere && !stays)
        await orderedFrom(pending.objectKind ?? 'document', await keyOf(pending.targetParentId))
      const moved =
        left || stays ? { to: await keyOf(pending.targetParentId) } : await moveTo(pending)
      if (!moved) continue
      const { to } = moved
      if (!left) {
        await nameWhere(key)
        if (!stays) await record({ type: 'moved', key, from }, pending.objectKind)
      }
      if (pending.sortOrder !== null) {
        await shared.sort(to, [{ key, sortOrder: pending.sortOrder }])
        place(pending.objectKind ?? 'document', to, key, pending.sortOrder)
      }
      if ((pending.objectKind ?? 'document') === 'document' && !left?.back)
        await misplaced(key, pending.name)
      // Nothing to say, unless it took a free name there.
      if (stays && (await shared.eventMarkers(key))?.head === before?.head) continue
      const published = (await shared.byKey(key))?.published ?? false
      if (!stays)
        keepPlace(
          key,
          {
            ...from,
            published: from.trashed ? false : published,
            ...(from.trashed ? { trashed: true } : {}),
            ...(left ? { along: left.along } : {}),
          },
          { parentKey: to, published },
        )
    } else if (pending.kind === 'trash') {
      // By itself, also where what it was in is there already (story 1021).
      if (!(await shared.moveToRecycleBin(key, { accessChecked: true }))) {
        out.refuse(`"${pending.name}": it could not be moved to the recycle bin in Main.`)
        continue
      }
      await record({ type: 'trashed', key }, pending.objectKind)
    } else if (pending.kind === 'delete') {
      if (!rulesDropped) {
        rulesDropped = true
        const still = plan.pending.slice(n).flatMap(({ pending: p }) => (p.key ? [p] : []))
        const of = (kind: string) =>
          still.flatMap((p) => (p.kind === kind ? [p.key as string] : []))
        await sharedAll.ofKind('document').dropAccess(of('delete'), of('move'))
      }
      const node = pending.objectKind === 'media' ? await shared.nodes.byKey(key) : undefined
      const files = node ? await filesOfNodes(tx, { branch: node }) : []
      if (files.length > 0) await noteFilesToDelete(tx, files, { keep: true })
      // One deleted in Main since, or with what it was beneath, is gone already.
      if (!(await shared.delete(key, { accessChecked: true })) && (await shared.nodes.byKey(key))) {
        out.refuse(`"${pending.name}": it could not be deleted in Main.`)
        continue
      }
      await record({ type: 'deleted', key, name: pending.name }, pending.objectKind)
    }
    if (!stays) out.done.push({ key, name: pending.name, kind: pending.kind })
    if (!stays && (pending.objectKind ?? 'document') === 'document' && pending.kind !== 'orphaned')
      out.said.push({
        key,
        name: pending.name,
        did: pending.kind === 'move' ? 'moved' : 'deleted',
        culture: null,
      })
    // Story 383: what it moved or deleted is in its change too, once per page.
    const gone = pending.kind === 'trash' || pending.kind === 'delete'
    if (backInBin.has(pending.nodeId)) {
      madeAndBinned = true
      continue
    }
    const after = gone ? undefined : await shared.eventMarkers(key)
    const recorded = out.pages.find((p) => p.key === key)
    for (const one of left?.with ?? []) {
      const had = out.pages.find((p) => normaliseUuid(p.key) === one.key)
      if (!had) out.pages.push(one)
      // Changed here too, it goes back in with its folder all the same.
      else if (pending.folder && had.action === 'update') had.action = 'unrecycle'
    }
    if (recorded?.action === 'create' && gone) {
      // Left in the bin by the merge that made it: taken out of its change below (story 606).
      madeAndBinned = true
    } else if (recorded) {
      if (gone) Object.assign(recorded, { action: 'recycle', eventId: null })
      else recorded.eventId = after?.head ?? recorded.eventId
    } else
      out.pages.push({
        key,
        kind: pending.folder ? 'element-folder' : (pending.objectKind ?? 'document'),
        action: gone
          ? 'recycle'
          : pending.folder || (out.restores && pending.objectKind !== 'document')
            ? 'unrecycle'
            : 'update',
        beforeEventId: before?.head ?? null,
        beforePublishedEventId: before?.published ?? null,
        servedBefore: before?.served,
        eventId: after?.head ?? null,
      })
  }
  await out.written()
  await taken.record({ pages: out.pages, items: out.removed, from })
  if (madeAndBinned) {
    const left = new Set<string>()
    for (const page of out.pages) {
      if (page.action !== 'create') continue
      const node = await sharedAll.ofKind(page.kind as ContentKind).nodes.byKey(page.key)
      if (!node || node.trashed) left.add(normaliseUuid(page.key))
    }
    const keep = <T>(list: T[], key: (item: T) => string) => {
      const kept = list.filter((item) => !left.has(normaliseUuid(key(item))))
      list.splice(0, list.length, ...kept)
    }
    keep(out.pages, (p) => p.key)
    keep(out.said, (o) => o.key)
    keep(out.removed, (i) => i.path.slice(i.path.lastIndexOf('/') + 1))
  }
  // Story 1133: no two are left at one place, whatever Main put there since the workspace began.
  const created = new Set(
    out.pages.flatMap((p) => (p.action === 'create' ? [normaliseUuid(p.key)] : [])),
  )
  for (const { kind, parentKey, at } of ordered.values()) {
    if (!isOrdered(kind)) continue
    const items = await sharedAll.ofKind(kind).everyChild(parentKey, { inBin: true })
    const given = new Map(
      items.flatMap(({ key, sortOrder }) => {
        const own = normaliseUuid(key)
        return at.has(own) || created.has(own) ? [[own, sortOrder] as const] : []
      }),
    )
    const order = givingWay(items, given)
    if (order)
      await sharedAll.ofKind(kind).sort(
        parentKey,
        order.map(({ item, sortOrder }) => ({ key: item.key, sortOrder })),
      )
  }
  for (const [under, { kind, parentKey, before }] of orders) {
    const after = await childKeys(kind, parentKey)
    if (after.join() !== before.join())
      out.removed.push({
        path: orderPath(under),
        kind: 'page',
        class: 'none',
        before: JSON.stringify(before),
        after: JSON.stringify(after),
      })
  }
}
