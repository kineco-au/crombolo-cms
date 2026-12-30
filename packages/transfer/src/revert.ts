/**
 * Putting an import back.
 *
 * This is the existing rollback path driven in bulk. `DocumentRepository.rollback`
 * already appends the values as of a given event under a new event — history is
 * never rewritten — so reverting a run is: for each node it touched, roll back
 * to the event it was at beforehand, then restore the published state it was
 * serving. Nodes the run *created* are unpublished and recycled, never deleted.
 *
 * Because the values are append-only, the revert is itself a run and can be
 * reverted in turn.
 *
 * It has its own dry run for the same reason the import does: somebody may have
 * edited a page after the import, and discarding that without asking would be
 * the worst thing this command could do.
 */
import { normaliseUuid, ObjectTypes, SystemNodes } from '@crombolo/core'
import {
  ACCESS_PREFIX,
  AccessPageError,
  type Arrival,
  appendCacheInstruction,
  binnedBelow,
  binnedIn,
  binnedItems,
  type ChangeItem,
  type ChangeItemInput,
  ChangeRepository,
  type ComingBack,
  ContentAppliedRepository,
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  DbDate,
  DocumentRepository,
  editGoesOn,
  type Finding,
  FolderRepository,
  heldSchemaState,
  IMPORTED_PREFIX,
  isAsLeft,
  keptBinned,
  keptFolder,
  type LimitsBack,
  Locks,
  laterRuns,
  leavingDown,
  limitsBack,
  MEDIA_ACCESS_PREFIX,
  type Named,
  NodeRepository,
  type NodeRow,
  nameIn,
  newlyLeftWithout,
  ORDER_PREFIX,
  type OrderedKind,
  type OwnMediaLimits,
  openedBy,
  orderPlace,
  ownMediaLimits,
  type PageAccess,
  type PageFate,
  type PageMarkers,
  type PagePlace,
  PLACE_PREFIX,
  PublicAccessRepository,
  PublishBlockedError,
  putLimits,
  putOwnMediaLimits,
  type RemovedTop,
  SCHEDULE_PREFIX,
  type ServedLanguage,
  SIBLINGS_PREFIX,
  settleStanding,
  type TransferChange,
  type TransferRun,
  TransferRunRepository,
  usingOf,
  whyNotOutOfBin,
} from '@crombolo/data'
import { placesOf } from './import.ts'
import { BUNDLE_FOLDERS, type BundleFolderKind, isBundleFolder } from './model.ts'
import { inTheirPlaces, sortedBack } from './order.ts'
import { isPersonKind, removePerson } from './people-apply.ts'
import { movedSince } from './places.ts'

/** What to do about a node whose state has moved on since the import. */
export type RevertResolution = 'discard' | 'skip'

export const REVERT_RESOLUTIONS: readonly RevertResolution[] = ['discard', 'skip']

export const isRevertResolution = (value: string): value is RevertResolution =>
  (REVERT_RESOLUTIONS as readonly string[]).includes(value)

export function revertResolutionsFor(code: string): readonly string[] {
  switch (code) {
    case 'edited-since':
      return [
        '--resolve <key>=discard to revert it anyway, losing the later edit',
        '--resolve <key>=skip to leave the node as it is now',
      ]
    case 'moved-since':
      return [
        '--resolve <key>=discard to revert it from where it is now',
        '--resolve <key>=skip to leave it there, with what is in it',
      ]
    case 'children-added':
      return [
        '--resolve <key>=discard to recycle it with the children added since',
        '--resolve <key>=skip to leave the whole branch alone',
      ]
    case 'parent-in-bin':
      return [
        'take what it goes back into out of the recycle bin first',
        '--resolve <key>=skip to leave it in the recycle bin',
      ]
    case 'type-gone':
      return [
        'bring the type back first: undo the change that deleted it, or make a type of that name again',
        '--resolve <key>=skip to leave it in the recycle bin',
      ]
    case 'dictionary-changed-since':
      return [
        '--resolve dictionary=discard to put it back anyway, losing those words',
        '--resolve dictionary=skip to leave those items as they are now',
      ]
    case 'media-file-changed-since':
      return [
        '--resolve <key>=discard to put the earlier file back, losing the one there now',
        '--resolve <key>=skip to leave the item and its file as they are now',
      ]
    case 'later-run':
      return ['revert the later run first', '--force to revert this one regardless']
    case 'access-page-used':
      return ['give each page named another sign-in and no-access page first']
    case 'access-page-gone':
      return ['undo the deletion of its sign-in and no-access pages first']
    case 'opened-since':
      return ['put back who may see it first', '--resolve <key>=skip to leave it as it is now']
    case 'run-not-applied':
      return ['nothing to do: this run has already been reverted']
    default:
      return []
  }
}

export interface RevertOptions {
  resolutions?: Readonly<Record<string, RevertResolution>>
  resolveAll?: RevertResolution | undefined
  /** Revert even though a later run touched the same nodes. */
  force?: boolean
  nodeId?: string
  backOfficePath?: string
  /** Story 985: what the caller asks about beside the run's content, the dictionary. */
  asks?: readonly Finding[]
  /** Story 1041: the types there once the caller has put the run's files back; those there now if not given. */
  types?: ReadonlySet<string>
  /** Story 816: the pages a refusal may name, for who asked; none where it is not given. */
  mayOpen?: ((key: string) => Promise<boolean>) | 'everyone'
  /** Notes the new run in the transaction that puts the content back, for what the caller does after it (story 1064). */
  noting?: (tx: Db, runId: string) => Promise<void>
  /** Pages that go to the recycle bin with it, an extension's root. */
  alongside?: readonly string[]
  /** Story 840: pages it made that are taken down and stay as drafts, not put in the recycle bin. */
  drafts?: ReadonlySet<string>
  /**
   * Story 931: who may see what comes out of the bin. Given, the caller sets it, and
   * puts back what was below; else both are read from what the run kept.
   */
  limits?: ReadonlyMap<string, LimitsBack>
  /** Story 955: what the caller does beside it, that decides who may see what goes back. */
  beside?: {
    /** Pages it makes again after this: a rule that names one is put back by `putRulesLater`. */
    madeAgain?: ReadonlySet<string>
    /** Where it moves pages and media back to. */
    moved?: ReadonlyMap<string, string | null>
    /** It puts the change's files back too, after this, and asks `assertTypesBack`. */
    files?: boolean
  }
}

export interface RevertPlan {
  key: string
  name: string
  /**
   * `restore` puts values and published state back, `recycle` removes what the
   * run created, and `unrecycle` brings back what a *reverted* run recycled —
   * which is what makes a revert revertible in its own right. `unpublish` leaves
   * what it created as a draft.
   */
  action: 'restore' | 'recycle' | 'unrecycle' | 'skip' | 'gone' | 'remove' | 'keep' | 'unpublish'
  resolution: RevertResolution | undefined
}

export interface RevertCheck {
  runId: string
  findings: Finding[]
  outstanding: Finding[]
  plan: RevertPlan[]
  /** What it moves back to where the run found it (story 1018). */
  moves: MoveBack[]
}

/** Something a run moved, going back; to the recycle bin where the run took it out of that. */
export interface MoveBack {
  key: string
  name: string
  item: ChangeItem
  to: string | null
  bin: boolean
  sortOrder: number | undefined
}

export interface RevertResult {
  /** The new run, or undefined when the revert was refused. */
  runId: string | undefined
  check: RevertCheck
  restored: string[]
  recycled: string[]
  /** What came back as a draft, as who could see it can't be put back: by name where that may be told (story 931). */
  asDrafts: string[]
  /** Who may see these was changed since the run, and stays as it is, named likewise (story 955). */
  rulesLeft: string[]
  /** These stay where the run put them, as what they were in is gone or in the recycle bin (story 1018). */
  placesLeft: string[]
  /** The rules that wait for `putRulesLater`. */
  rulesLater: RuleBack[]
  /** Members, users and groups the run had created, now removed. */
  removed: string[]
}

const link = (backOfficePath: string | undefined, key: string): string | null =>
  backOfficePath ? `${backOfficePath}/section/content/workspace/document/edit/${key}` : null

/** Where a folder a run put in the bin goes back to: its own place, or the one the run noted. */
async function folderPlace(
  db: Db,
  folders: FolderRepository,
  node: NodeRow,
): Promise<string | null> {
  if ((await folders.binned([node.id])).has(node.id))
    return (await folders.originalParent(node.key)) ?? null
  const noted = (await new ContentAppliedRepository(db).byKeys([node.key])).get(node.key)?.parent
  return noted && (await new NodeRepository(db).byKey(noted)) ? noted : null
}

/** What a run kept whole of what it took, by key. */
const keptWhole = (items: readonly ChangeItem[]): Map<string, RemovedTop> =>
  new Map(
    items.flatMap((item) =>
      item.path.startsWith('pages/') && item.class === 'none' && item.before
        ? [
            [
              normaliseUuid(item.path.slice('pages/'.length)),
              JSON.parse(item.before) as RemovedTop,
            ] as const,
          ]
        : [],
    ),
  )

/** A blueprint and a folder of them have no recycle bin, so a revert makes them again (story 1018). */
const isRemade = (kind: string) => kind === 'blueprint' || kind === 'blueprint-folder'

/** A page's rule as a run found it, going back: `after` is what is here. */
export interface RuleBack {
  key: string
  path: string
  before: string | null
  after: string | null
}

export async function checkRevert(
  db: Db,
  runId: string,
  options: RevertOptions = {},
): Promise<RevertCheck> {
  const findings: Finding[] = []
  const plan: RevertPlan[] = []
  const resolutions = options.resolutions ?? {}
  const runs = new TransferRunRepository(db)
  const run = await runs.byId(runId)

  const runFinding = (kind: Finding['kind'], code: string, message: string): Finding => ({
    kind,
    code,
    subjectType: 'bundle',
    subjectKey: runId,
    subjectName: runId,
    propertyAlias: null,
    culture: null,
    message,
    link: null,
  })

  if (!run) {
    findings.push(runFinding('blocking', 'run-not-applied', `there is no run ${runId} here`))
    return { runId, findings, outstanding: findings, plan, moves: [] }
  }
  if (run.status !== 'applied') {
    findings.push(
      runFinding(
        'blocking',
        'run-not-applied',
        `run ${runId} is ${run.status}, so there is nothing to put back`,
      ),
    )
    return { runId, findings, outstanding: findings, plan, moves: [] }
  }

  const state = await currentSchemaState(db)
  const nodeState = { version: state.version, revision: state.revision }
  const pagesOf = (kind: string) =>
    isBundleFolder(kind as never) || isPersonKind(kind) ? undefined : repoFor(db, nodeState, kind)
  const items = await new ChangeRepository(db).itemsOf(runId, { pages: true })
  const whole = keptWhole(items)
  const savedAfter = async (version: number, at: Date) => {
    const row = await db.q
      .selectFrom('content_version')
      .select('version_date')
      .where('id', '=', version)
      .executeTakeFirst()
    return row !== undefined && (DbDate.fromDb(row.version_date) ?? at) > at
  }
  /** Saved since the run left it at a version, whatever put it back since. */
  const savedSince = async (
    key: string,
    kind: string,
    left: number | null,
    /** The run may have left it at a later one than that. */
    unsure = false,
  ): Promise<boolean> => {
    const pages = pagesOf(kind)
    const head = (await pages?.eventMarkers(key))?.head
    if (!pages || left === null || head === undefined || head <= left) return false
    if (unsure && !(await savedAfter(head, run.finishedAt ?? run.startedAt))) return false
    return !(await isAsLeft(db, key, head, left, pages))
  }
  /** One that went to the recycle bin has no version of the run's own: it is as the bin found it. */
  const movedOn = ({ nodeKey, kind, eventId, action, beforeEventId }: TransferChange) => {
    if (eventId !== null || action !== 'recycle') return savedSince(nodeKey, kind, eventId)
    const stood = whole.get(normaliseUuid(nodeKey))?.stood?.head
    return savedSince(nodeKey, kind, stood ?? beforeEventId, stood === undefined)
  }

  const changes = await runs.changes(runId)
  const left = await leavingDown(db, { id: runId, kind: run.changeKind }, changes, items, pagesOf)
  const untouched = untouchedIn(run.changeKind, changes, items, left.again)
  // Reverting while a later run stands would quietly undo its work too.
  if (!options.force) {
    const inTheWay = new Set<string>()
    const taken = new Map(changes.map((c) => [normaliseUuid(c.nodeKey), c]))
    for (const [key, laters] of await laterRuns(db, runId, pagesOf)) {
      if (untouched.has(key)) continue
      const change = taken.get(key)
      for (const later of laters)
        if (
          !change ||
          !(await editGoesOn(db, runId, later)) ||
          !(
            (resolutions[change.nodeKey] ?? options.resolveAll) === 'skip' ||
            (await movedOn(change))
          )
        )
          inTheWay.add(later)
    }
    for (const later of inTheWay)
      findings.push(
        runFinding(
          'blocking',
          'later-run',
          `run ${later} touched the same content afterwards; revert that one first`,
        ),
      )
  }

  const docs = new DocumentRepository(db, { nodeState })

  const ownKeys = new Set(changes.map((c) => c.nodeKey))
  const backIds = new Set(
    (
      await docs.nodes.byKeys(
        changes.flatMap((c) =>
          c.action === 'recycle' && (resolutions[c.nodeKey] ?? options.resolveAll) !== 'skip'
            ? [c.nodeKey]
            : [],
        ),
      )
    ).map((node) => String(node.id)),
  )
  /** Story 930: an item that goes back into something in the bin, unless this brings that back too. */
  const heldInBin = async (node: NodeRow, name: string, to: string | null) => {
    const parent = node.trashed && to ? await docs.nodes.byKey(to) : undefined
    if (!parent?.trashed || parent.path.split(',').some((id) => backIds.has(id))) return
    const { mayOpen } = options
    const shown = mayOpen === 'everyone' || (await mayOpen?.(parent.key)) === true
    const folder = node.objectType !== ObjectTypes.Document
    const into = shown ? `"${parent.text ?? parent.key}"` : `a ${folder ? 'folder' : 'page'}`
    findings.push({
      kind: 'person',
      code: 'parent-in-bin',
      subjectType: 'document',
      subjectKey: node.key,
      subjectName: name,
      propertyAlias: null,
      culture: null,
      message: `"${name}" goes back ${folder ? 'into' : 'under'} ${into}, which is in the recycle bin`,
      link: null,
    })
  }

  /** Story 1041: an item that would come out of the bin with a type that is gone. The changes API asks that itself. */
  const typeGone = async (node: NodeRow, name: string) => {
    if (options.beside || !node.trashed) return
    // It comes back with what it is below, which says it.
    if (node.path.split(',').some((id) => id !== String(node.id) && backIds.has(id))) return
    const message = await whyNotOutOfBin(db, node, undefined, options.types)
    if (!message) return
    findings.push({
      kind: 'person',
      code: 'type-gone',
      subjectType: node.objectType === ObjectTypes.Media ? 'media' : 'document',
      subjectKey: node.key,
      subjectName: name,
      propertyAlias: null,
      culture: null,
      message,
      link: null,
    })
  }

  const moves: MoveBack[] = []
  const rowOf = new Map(changes.map((c) => [normaliseUuid(c.nodeKey), c]))
  const comesBack = (key: string) => {
    const row = rowOf.get(normaliseUuid(key))
    return (
      row?.action === 'recycle' &&
      isRemade(row.kind) &&
      whole.has(normaliseUuid(key)) &&
      (resolutions[row.nodeKey] ?? options.resolveAll) !== 'skip'
    )
  }
  const stays = (node: Pick<NodeRow, 'objectType' | 'key'>, name: string, why: string) =>
    findings.push({
      kind: 'auto',
      code: 'place-left',
      subjectType: node.objectType === ObjectTypes.Media ? 'media' : 'document',
      subjectKey: node.key,
      subjectName: name,
      propertyAlias: null,
      culture: null,
      message: `"${name}" ${why}`,
      link: null,
    })
  for (const item of items) {
    if (!item.path.startsWith(PLACE_PREFIX) || !item.before || !item.after) continue
    const [was, left] = [item.before, item.after].map((text) => JSON.parse(text)) as [
      PagePlace,
      PagePlace,
    ]
    const [bin, binned] = [was.trashed === true, left.trashed === true]
    if (was.parentKey === left.parentKey && bin === binned) continue
    const key = normaliseUuid(item.path.slice(PLACE_PREFIX.length))
    const row = rowOf.get(key)
    if (row && row.action !== 'update' && row.action !== 'unchanged') continue
    const node = await docs.nodes.byKey(key)
    const isFolder =
      node?.objectType === ObjectTypes.ElementContainer ||
      node?.objectType === ObjectTypes.DocumentBlueprintContainer
    // The caller moves its own pages, and has no folders among them.
    if (!node || (options.beside && !isFolder)) continue
    const resolution = resolutions[row?.nodeKey ?? key] ?? options.resolveAll
    if (resolution === 'skip') continue
    const name = node.text ?? key
    const above = node.parentId > 0 ? await docs.nodes.byId(node.parentId) : undefined
    const at = above && !node.trashed ? normaliseUuid(above.key) : null
    if (resolution === undefined && (node.trashed !== binned || (!binned && at !== left.parentKey)))
      findings.push({
        kind: 'person',
        code: 'moved-since',
        subjectType: node.objectType === ObjectTypes.Media ? 'media' : 'document',
        subjectKey: row?.nodeKey ?? key,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `"${name}" was moved since the import; reverting moves it back from where it is now`,
        link: link(options.backOfficePath, key),
      })
    if (!bin && was.parentKey && !comesBack(was.parentKey)) {
      const parent = await docs.nodes.byKey(was.parentKey)
      if (!parent || (parent.trashed && !parent.path.split(',').some((id) => backIds.has(id)))) {
        stays(
          node,
          name,
          `stays where it is, as what it was in ${parent ? 'is in the recycle bin' : 'has been deleted'}`,
        )
        continue
      }
    }
    if (!bin) await typeGone(node, name)
    moves.push({ key, name, item, to: was.parentKey, bin, sortOrder: was.sortOrder })
  }
  /** Of what is below something going, what this moves out of it first. */
  const movesOut = new Set(moves.flatMap(({ key, bin }) => (bin ? [] : [key])))
  const leavesWith = (d: NodeRow, below: readonly NodeRow[]) =>
    below.some(
      (each) => movesOut.has(normaliseUuid(each.key)) && d.path.startsWith(`${each.path},`),
    )
  const others = (below: readonly NodeRow[]) =>
    below.filter(
      (d) => !ownKeys.has(d.key) && !movesOut.has(normaliseUuid(d.key)) && !leavesWith(d, below),
    )

  // Story 1022: a page's move is a change of its own, which stands in the way above. A media
  // item's, a Library item's and a folder's are not.
  const madeHere = changes.filter(
    (c) => c.action === 'create' && c.kind !== 'document' && !isPersonKind(c.kind),
  )
  const moved = new Map(
    run.changeKind === 'edit' || madeHere.length === 0
      ? []
      : (
          await docs.nodes.byKeys([
            ...(await movedSince(
              db,
              madeHere.map((c) => c.nodeKey),
              run.finishedAt ?? run.startedAt,
            )),
          ])
        )
          .filter((node) => !node.trashed)
          .map((node) => [String(node.id), node] as const),
  )
  /** Of what it made and somebody moved, the topmost an item is in, itself if none is above it. */
  const movedWith = (node: NodeRow | undefined) =>
    node?.path
      .split(',')
      .map((id) => moved.get(id))
      .find((each) => each !== undefined)

  for (const change of changes) {
    if (change.action === 'skip') continue
    // People have no history to roll back to: what the run created goes, and
    // what it updated keeps the bundle's details.
    if (isPersonKind(change.kind)) {
      if (change.action === 'create')
        plan.push({
          key: change.nodeKey,
          name: change.nodeKey,
          action: 'remove',
          resolution: undefined,
        })
      else
        findings.push({
          kind: 'auto',
          code: 'person-kept',
          subjectType: change.kind,
          subjectKey: change.nodeKey,
          subjectName: change.nodeKey,
          propertyAlias: null,
          culture: null,
          message: `${change.kind} ${change.nodeKey} was updated by the run and keeps those details`,
          link: null,
        })
      continue
    }
    const node = await docs.nodes.byKey(change.nodeKey)
    const name = node?.text ?? change.nodeKey
    const along = change.action === 'create' ? movedWith(node) : undefined
    const resolution =
      resolutions[change.nodeKey] ??
      (along && resolutions[along.key] === 'skip' ? 'skip' : options.resolveAll)

    // The changes API makes the blueprints a change deleted again itself.
    const kept =
      !node &&
      change.action === 'recycle' &&
      isRemade(change.kind) &&
      (!options.beside || isBundleFolder(change.kind)) &&
      whole.get(normaliseUuid(change.nodeKey))
    if (kept) {
      const called = kept.variants[0]?.name ?? change.nodeKey
      const typed =
        isBundleFolder(change.kind) ||
        (await new ContentTypeRepository(db).byKey(kept.contentTypeKey)) !== undefined
      const said = { objectType: null, key: change.nodeKey }
      if (resolution === 'skip' || !typed) {
        if (!typed) stays(said, called, 'stays deleted, as its content type is gone')
        plan.push({ key: change.nodeKey, name: called, action: 'skip', resolution })
        continue
      }
      const { parentKey } = kept
      if (parentKey && !comesBack(parentKey) && !(await docs.nodes.byKey(parentKey)))
        stays(said, called, 'goes to the top level, as the folder it was in has been deleted')
      plan.push({ key: change.nodeKey, name: called, action: 'unrecycle', resolution })
      continue
    }

    if (!node) {
      findings.push({
        kind: 'auto',
        code: 'node-gone',
        subjectType: 'document',
        subjectKey: change.nodeKey,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `${change.nodeKey} is no longer here, so there is nothing to put back`,
        link: null,
      })
      plan.push({ key: change.nodeKey, name, action: 'gone', resolution })
      continue
    }

    if (resolution === 'skip') {
      plan.push({ key: change.nodeKey, name, action: 'skip', resolution })
      continue
    }

    if (node.key === along?.key && resolution === undefined)
      findings.push({
        kind: 'person',
        code: 'moved-since',
        subjectType: change.kind === 'media' ? 'media' : 'document',
        subjectKey: change.nodeKey,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `"${name}" was moved since the import; reverting puts it in the recycle bin from where it is now`,
        link: link(options.backOfficePath, change.nodeKey),
      })

    // A folder has no versions and nothing of its own to lose. It goes
    // when it is empty and stays when anything else has come to sit in it.
    if (isBundleFolder(change.kind)) {
      const { objectType, itemType } = BUNDLE_FOLDERS[change.kind]
      if (change.action === 'recycle') {
        const folders = new FolderRepository(db, objectType, itemType)
        await heldInBin(node, name, await folderPlace(db, folders, node))
        await typeGone(node, name)
        plan.push({ key: change.nodeKey, name, action: 'unrecycle', resolution })
        continue
      }
      if (node.trashed) {
        plan.push({ key: change.nodeKey, name, action: 'gone', resolution })
        continue
      }
      const added = others(await docs.nodes.descendants(node, [itemType, objectType]))
      // It came out of the recycle bin whole, and goes back so.
      const again = change.action === 'unrecycle'
      if (again && added.length > 0 && resolution === undefined)
        findings.push({
          kind: 'person',
          code: 'children-added',
          subjectType: 'document',
          subjectKey: change.nodeKey,
          subjectName: name,
          propertyAlias: null,
          culture: null,
          message: `the folder "${name}" was taken out of the recycle bin by this run and has ${added.length} other item(s) in it since, which go to the recycle bin with it`,
          link: null,
        })
      if (!again && added.length > 0)
        findings.push({
          kind: 'auto',
          code: 'folder-kept',
          subjectType: 'document',
          subjectKey: change.nodeKey,
          subjectName: name,
          propertyAlias: null,
          culture: null,
          message: `the folder "${name}" stays: ${added.length} other item(s) sit in it now`,
          link: null,
        })
      plan.push({
        key: change.nodeKey,
        name,
        action: !again && added.length > 0 ? 'keep' : 'recycle',
        resolution,
      })
      continue
    }

    const created = change.action === 'create'
    // A replace took it out of the recycle bin (story 476): reverting puts it back.
    const unrecycled = change.action === 'unrecycle'
    const repo = repoFor(db, nodeState, change.kind)
    if (change.action === 'recycle') {
      await heldInBin(node, name, (await repo.originalParent(change.nodeKey)) ?? null)
      await typeGone(node, name)
    }

    // One earlier version of a media item can be deleted for good (story 846).
    const before =
      !created && change.beforeEventId !== null
        ? await db.q
            .selectFrom('content_version')
            .select('id')
            .where('id', '=', change.beforeEventId)
            .executeTakeFirst()
        : undefined
    if (!created && change.beforeEventId !== null && !before)
      findings.push({
        kind: 'blocking',
        code: 'version-gone',
        subjectType: change.kind === 'media' ? 'media' : 'document',
        subjectKey: change.nodeKey,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `the version of "${name}" from before this was deleted`,
        link: link(options.backOfficePath, change.nodeKey),
      })

    // Somebody saved after the import: reverting discards their work, so it is
    // a decision rather than something to do quietly.
    if (
      resolution === undefined &&
      !untouched.has(normaliseUuid(change.nodeKey)) &&
      (await movedOn(change))
    )
      findings.push({
        kind: 'person',
        code: 'edited-since',
        subjectType: change.kind === 'media' ? 'media' : 'document',
        subjectKey: change.nodeKey,
        subjectName: name,
        propertyAlias: null,
        culture: null,
        message: `"${name}" has been saved since the import; reverting discards that`,
        link: link(options.backOfficePath, change.nodeKey),
      })

    // A node the run created is going to the recycle bin, and anything added
    // under it since goes with it.
    if (created || unrecycled) {
      // Only what somebody else put there counts. The run's own children are
      // going to the bin anyway, and flagging them would make reverting any
      // multi-node import need a decision for no reason.
      const added = others(await repo.nodes.descendants(node, [repo.objectType]))
      if (added.length > 0 && resolution === undefined)
        findings.push({
          kind: 'person',
          code: 'children-added',
          subjectType: change.kind === 'media' ? 'media' : 'document',
          subjectKey: change.nodeKey,
          subjectName: name,
          propertyAlias: null,
          culture: null,
          message: `"${name}" was ${created ? 'created' : 'taken out of the recycle bin'} by this run and has ${added.length} node(s) added under it since, which go to the recycle bin with it`,
          link: link(options.backOfficePath, change.nodeKey),
        })
    }

    plan.push({
      key: change.nodeKey,
      name,
      action:
        created && options.drafts?.has(normaliseUuid(change.nodeKey))
          ? 'unpublish'
          : created || unrecycled
            ? 'recycle'
            : change.action === 'recycle'
              ? 'unrecycle'
              : 'restore',
      resolution,
    })
  }

  // What went to the recycle bin below something, changed there since (story 1017).
  for (const [key, { kind, head, was }] of binnedIn(items)) {
    if (ownKeys.has(key) || options.resolveAll !== undefined || resolutions[key]) continue
    const node = await docs.nodes.byKey(key)
    if (!node?.trashed || !node.path.split(',').some((id) => backIds.has(id))) continue
    if (!(await savedSince(key, kind, head, was !== undefined))) continue
    const name = node.text ?? key
    findings.push({
      kind: 'person',
      code: 'edited-since',
      subjectType: kind === 'media' ? 'media' : 'document',
      subjectKey: key,
      subjectName: name,
      propertyAlias: null,
      culture: null,
      message: `"${name}" has been saved in the recycle bin since; reverting discards that`,
      link: link(options.backOfficePath, key),
    })
  }

  findings.push(...(options.asks ?? []))
  // Where it moves things back to decides who may see them, as where a caller does.
  const placed: RevertOptions = options.beside
    ? options
    : { ...options, beside: { moved: new Map(moves.map(({ key, to }) => [key, to])) } }
  const without = await accessLeft(db, runId, changes, plan, options)
  if (without) findings.push(runFinding('blocking', without.code, without.says))
  else findings.push(...(await openedSince(db, runId, left.rows, plan, placed)))

  return {
    runId,
    findings,
    outstanding: findings.filter((f) => f.kind === 'blocking' || f.kind === 'person'),
    plan,
    moves,
  }
}

/** Story 604: the rules a run set that it still has, as they go back; and those changed since. */
async function rulesOf(
  db: Db,
  runId: string,
  kept: (key: string) => boolean,
): Promise<{ back: RuleBack[]; changed: string[] }> {
  const access = new PublicAccessRepository(db)
  const back: RuleBack[] = []
  const changed: string[] = []
  for (const item of await new ChangeRepository(db).itemsOf(runId, { pages: true })) {
    if (!item.path.startsWith(ACCESS_PREFIX) || item.before === item.after) continue
    const key = normaliseUuid(item.path.slice(ACCESS_PREFIX.length))
    if (!kept(key)) continue
    const now = JSON.stringify(await access.ruleOf(key))
    if (now === (item.after ?? 'null'))
      back.push({ key, path: item.path, before: item.before, after: item.after })
    else if (now !== (item.before ?? 'null')) changed.push(key)
  }
  return { back, changed }
}

const ruleOf = (text: string | null) => JSON.parse(text ?? 'null') as PageAccess | null

/** Story 955: who may see each media item an import set, as it found it, likewise. */
async function mediaLimitsOf(
  db: Db,
  runId: string,
  kept: (key: string) => boolean,
): Promise<{ back: Array<{ key: string; before: OwnMediaLimits }>; changed: string[] }> {
  const back: Array<{ key: string; before: OwnMediaLimits }> = []
  const changed: string[] = []
  for (const item of await new ChangeRepository(db).itemsOf(runId, { pages: true })) {
    if (!item.path.startsWith(MEDIA_ACCESS_PREFIX) || !item.before) continue
    const key = normaliseUuid(item.path.slice(MEDIA_ACCESS_PREFIX.length))
    if (!kept(key)) continue
    const now = JSON.stringify(await ownMediaLimits(db, key))
    if (now === item.after) back.push({ key, before: JSON.parse(item.before) as OwnMediaLimits })
    else if (now !== item.before) changed.push(key)
  }
  return { back, changed }
}

/** Puts back rules a revert left until the pages they name were there (`RevertResult.rulesLater`). */
export async function putRulesLater(
  db: Db,
  revertId: string,
  rules: readonly RuleBack[],
): Promise<void> {
  const access = new PublicAccessRepository(db)
  for (const { key, path, before, after } of rules) {
    if (!(await access.put(key, ruleOf(before))))
      throw new Error(`Who may see ${key} names a page that is not there.`)
    await new ChangeRepository(db).item(revertId, {
      path,
      kind: 'page',
      class: 'none',
      before: after,
      after: before,
    })
  }
}

/**
 * Story 955: each page and file that would be served as it was to more people than then, as the
 * rule that covered it is gone or lets more in. One already served so opens to nobody by this.
 */
async function openedSince(
  db: Db,
  runId: string,
  changes: readonly TransferChange[],
  plan: readonly RevertPlan[],
  options: RevertOptions,
): Promise<Finding[]> {
  const stays = new Set(plan.flatMap(({ key, action }) => (action === 'restore' ? [key] : [])))
  const rows = changes.filter(
    (c) => stays.has(c.nodeKey) && (c.kind === 'document' || c.kind === 'media'),
  )
  if (rows.length === 0) return []
  const held = new Set(rows.map((c) => normaliseUuid(c.nodeKey)))
  const kept = (key: string) => held.has(key)
  const rules = (await rulesOf(db, runId, kept)).back
  const media = (await mediaLimitsOf(db, runId, kept)).back
  const { moved, files } = options.beside ?? {}
  const opened = await openedBy(
    db,
    runId,
    rows.map(({ nodeKey, kind }) => ({ key: nodeKey, kind })),
    {
      rules: new Map(rules.map(({ key, before }) => [key, ruleOf(before)])),
      media: new Map(media.map(({ key, before }) => [key, before])),
      ...(moved ? { moved } : {}),
      ...(files ? { files } : {}),
    },
  )
  if (opened.length === 0) return []
  const nodes = new NodeRepository(db)
  const documents = new DocumentRepository(db)
  const rowOf = new Map(rows.map((c) => [normaliseUuid(c.nodeKey), c]))
  const at = new Date()
  const timed = new Map(
    (await new ChangeRepository(db).itemsOf(runId, { pages: true })).flatMap((item) =>
      item.path.startsWith(SCHEDULE_PREFIX)
        ? [[normaliseUuid(item.path.slice(SCHEDULE_PREFIX.length)), item.before] as const]
        : [],
    ),
  )
  const publishes = (times: Times) => ahead(times, at).some((each) => each.publishTime !== null)
  /** Whether it serves something it doesn't now, or something is to be published by itself. */
  const shows = async (key: string): Promise<boolean> => {
    const row = rowOf.get(key) as TransferChange
    const pages = documents.ofKind(row.kind as 'document' | 'media')
    const now = await pages.eventMarkers(key)
    if (row.kind === 'media') return now?.head !== (row.beforeEventId ?? undefined)
    const before = row.servedBefore ?? [
      { languageId: null, culture: null, eventId: row.beforePublishedEventId },
    ]
    const other = before.some(
      ({ languageId, eventId }) =>
        eventId !== null &&
        !now?.served.some((s) => s.languageId === languageId && s.eventId === eventId),
    )
    if (other) return true
    const back = JSON.parse(timed.get(key) ?? 'null') as Times | null
    if (back && publishes(back)) return true
    return now?.head !== row.beforeEventId && publishes(await pages.scheduleEntries(key))
  }
  const { mayOpen } = options
  const findings: Finding[] = []
  for (const { key, above, moved: away } of opened) {
    if (!(await shows(key))) continue
    const name = (await nodes.byKey(key))?.text ?? key
    const shown = mayOpen === 'everyone' || (await mayOpen?.(above)) === true
    const kind = rowOf.get(key)?.kind
    const top = shown
      ? `"${(await nodes.byKey(above))?.text ?? above}"`
      : `a ${kind === 'media' ? 'folder' : 'page'} above it`
    const why =
      above === key
        ? 'who may see it has changed since. Put that back first.'
        : away
          ? `it is no longer below ${top}. Put it back there first.`
          : `who may see ${top} has changed since. Put that back first.`
    findings.push({
      kind: 'blocking',
      code: 'opened-since',
      subjectType: kind === 'media' ? 'media' : 'document',
      subjectKey: key,
      subjectName: name,
      propertyAlias: null,
      culture: null,
      message: `"${name}" would be open to more people than it was, as ${why}`,
      link: link(options.backOfficePath, key),
    })
  }
  return findings
}

type Times = Array<{
  culture: string | null
  publishTime: string | null
  unpublishTime: string | null
}>

/** The times still to come, each language's together, those with none left out. Pure. */
const ahead = (times: Times, now: Date): Times => {
  const waits = (at: string | null) => (at && new Date(at) > now ? at : null)
  return times
    .map(({ culture, publishTime, unpublishTime }) => ({
      culture,
      publishTime: waits(publishTime),
      unpublishTime: waits(unpublishTime),
    }))
    .filter((each) => each.publishTime ?? each.unpublishTime)
    .sort((a, b) => (a.culture ?? '').localeCompare(b.culture ?? ''))
}

/**
 * Story 836: the times a run set or cleared, as it found them. One changed since stays, one
 * that has passed is not set again, and a run from before 0.117.0 doesn't say what it found.
 */
async function timesPutBack(
  tx: Db,
  runId: string,
  newRunId: string,
  pagesOf: (key: string) => DocumentRepository | undefined,
): Promise<void> {
  const changes = new ChangeRepository(tx)
  const at = new Date()
  for (const item of await changes.itemsOf(runId, { pages: true })) {
    if (!item.path.startsWith(SCHEDULE_PREFIX)) continue
    const found = JSON.parse(item.before ?? 'null') as Times | null
    const key = normaliseUuid(item.path.slice(SCHEDULE_PREFIX.length))
    const pages = pagesOf(key)
    if (!found || !pages) continue
    const now = await pages.scheduleEntries(key)
    const left = JSON.parse(item.after ?? '[]') as Times
    if (JSON.stringify(ahead(now, at)) !== JSON.stringify(ahead(left, at))) continue
    const back = ahead(found, at)
    const cleared = now
      .filter(({ culture }) => !back.some((each) => each.culture === culture))
      .map(({ culture }) => ({ culture, publishTime: null, unpublishTime: null }))
    if (back.length + cleared.length === 0) continue
    await pages.setSchedule(
      key,
      [...back, ...cleared].map(({ culture, publishTime, unpublishTime }) => ({
        culture,
        publishTime: publishTime ? new Date(publishTime) : null,
        unpublishTime: unpublishTime ? new Date(unpublishTime) : null,
      })),
    )
    await changes.item(newRunId, {
      path: item.path,
      kind: 'page',
      class: 'none',
      before: JSON.stringify(now),
      after: JSON.stringify([...back, ...cleared]),
    })
  }
}

/** Story 957: what came out of the recycle bin at its own place among those beside it, as the run kept it. */
async function placesInOrder(
  todo: readonly TransferChange[],
  items: readonly ChangeItem[],
  moves: readonly MoveBack[],
  pagesOf: (kind: string) => DocumentRepository,
): Promise<void> {
  const kept = new Map(items.map(({ path, before }) => [path, before]))
  const movedTo = new Map(moves.map(({ key, sortOrder }) => [key, sortOrder]))
  const places: Array<{ kind: string; parentKey: string | null; key: string; sortOrder: number }> =
    []
  for (const { nodeKey, kind, action } of todo) {
    const key = normaliseUuid(nodeKey)
    const was = action === 'recycle' ? kept.get(`pages/${key}`) : undefined
    const sortOrder = was ? (JSON.parse(was) as { sortOrder?: number }).sortOrder : movedTo.get(key)
    const node = sortOrder === undefined ? undefined : await pagesOf(kind).nodes.byKey(key)
    if (!node || node.trashed || sortOrder === undefined) continue
    const parent = node.parentId > 0 ? await pagesOf(kind).nodes.byId(node.parentId) : undefined
    places.push({ kind, parentKey: parent?.key ?? null, key, sortOrder })
  }
  for (const beside of Map.groupBy(places, (p) => `${p.kind}:${p.parentKey}`).values()) {
    const [{ kind, parentKey }] = beside as [(typeof places)[number]]
    await sortedBack(pagesOf(kind), parentKey, beside)
  }
}

/** Story 947: siblings a run put in another order, as they stood. An order made since stays. */
async function ordersPutBack(
  tx: Db,
  runId: string,
  newRunId: string,
  pagesOf: (kind: OrderedKind) => DocumentRepository,
): Promise<void> {
  const changes = new ChangeRepository(tx)
  for (const item of await changes.itemsOf(runId, { pages: true })) {
    if (!item.path.startsWith(ORDER_PREFIX) || !item.before || !item.after) continue
    const at = item.path.slice(ORDER_PREFIX.length)
    const place = await orderPlace(tx, at === 'root' ? null : at)
    if (!place) continue
    const pages = pagesOf(place.kind)
    const shown = async () => (await pages.children(place.parentKey, 0, 1_000_000)).items
    const before = JSON.parse(item.before) as string[]
    const after = JSON.parse(item.after) as string[]
    const rows = await shown()
    const byKey = new Map(rows.map((row) => [normaliseUuid(row.key), row]))
    const both = new Set(after.filter((key) => byKey.has(key) && before.includes(key)))
    const now = [...byKey.keys()]
    if (now.filter((k) => both.has(k)).join() !== after.filter((k) => both.has(k)).join()) continue
    const back = before.flatMap((key) => byKey.get(key) ?? [])
    if (back.length < 2) continue
    await pages.sort(place.parentKey, inTheirPlaces(back, back))
    await changes.item(newRunId, {
      path: item.path,
      kind: 'page',
      class: 'none',
      before: JSON.stringify(now),
      after: JSON.stringify((await shown()).map((row) => normaliseUuid(row.key))),
    })
  }
}

/** What came out of the recycle bin with one the run moved there, as the run kept it. */
type CameOut = Omit<TransferChange, 'id'> & { servedBefore: ServedLanguage[] }

/**
 * What the run moved to the bin and its revert brings out of it: who may see each (story 931), and
 * all that is below them (story 934).
 */
async function comingOut(
  db: Db,
  runId: string,
  todo: readonly TransferChange[],
  documents: DocumentRepository,
  /** Below what comes out: it comes with that, and stays as it is now. */
  stays: (key: string) => boolean,
): Promise<{ limits: ReadonlyMap<string, LimitsBack>; below: CameOut[] }> {
  const binned = new Map(
    todo.filter((c) => c.action === 'recycle').map((c) => [normaliseUuid(c.nodeKey), c]),
  )
  const below: CameOut[] = []
  if (binned.size === 0) return { limits: new Map(), below }
  const items = await new ChangeRepository(db).itemsOf(runId, { pages: true })
  const kept = binnedIn(items)
  const whole = new Map(
    items.flatMap((item) => (item.before ? [[item.path, item.before] as const] : [])),
  )
  const coming: ComingBack[] = []
  for (const [key, row] of binned) {
    const node = await documents.nodes.byKey(key)
    if (!node?.trashed) continue
    const was = whole.get(`pages/${key}`)
    coming.push({
      key,
      kind: row.kind,
      parentKey: (await documents.originalParent(key)) ?? null,
      limits: was ? (JSON.parse(was) as RemovedTop).limits : undefined,
      madeAgain: false,
    })
    const rows = await documents.nodes.below(node, [node.objectType as string])
    const keyOf = new Map([node, ...rows].map((each) => [each.id, normaliseUuid(each.key)]))
    for (const each of rows) {
      const own = normaliseUuid(each.key)
      const item = kept.get(own)
      if (binned.has(own)) continue
      coming.push({
        key: own,
        kind: row.kind,
        parentKey: keyOf.get(each.parentId) ?? null,
        limits: item?.limits,
        madeAgain: false,
        below: true,
      })
      if (item && !stays(own))
        below.push({
          runId,
          nodeKey: own,
          kind: row.kind,
          action: 'recycle',
          beforeEventId: item.head,
          beforePublishedEventId: item.published,
          servedBefore: item.served,
          eventId: null,
        })
    }
  }
  const going = new Set(
    todo.filter((c) => c.action === 'create').map((c) => normaliseUuid(c.nodeKey)),
  )
  const rules = new Map<string, PageAccess | null>()
  for (const { key, before } of (await rulesOf(db, runId, (key) => !going.has(key))).back)
    rules.set(key, ruleOf(before))
  return { limits: await limitsBack(db, coming, { going, rules, change: runId }), below }
}

/**
 * Stories 816 and 955: why it would leave a page without its sign-in or no-access page, if it
 * would, a rule it can't put back as they are gone among them.
 */
async function accessLeft(
  db: Db,
  runId: string,
  changes: readonly TransferChange[],
  plan: readonly RevertPlan[],
  options: RevertOptions,
): Promise<{ code: string; says: string } | undefined> {
  const pages = new Set(
    changes
      .filter((c) => c.kind === 'document' || c.kind === 'blueprint')
      .map((c) => normaliseUuid(c.nodeKey)),
  )
  const nodes = new NodeRepository(db)
  const fates = new Map<number, PageFate>()
  const stays = new Set<string>()
  const comingOut = new Set<string>()
  for (const { key, action } of plan) {
    if (!pages.has(normaliseUuid(key))) continue
    if (action === 'restore' || action === 'unrecycle') stays.add(normaliseUuid(key))
    if (action === 'unrecycle') comingOut.add(normaliseUuid(key))
    if (action !== 'recycle' && action !== 'unrecycle') continue
    const node = await nodes.byKey(key)
    if (node && (action === 'recycle' || node.trashed))
      fates.set(node.id, action === 'recycle' ? 'bin' : 'live')
  }
  for (const node of await nodes.byKeys([...(options.alongside ?? [])])) fates.set(node.id, 'bin')
  const rules = new Map<number, PageAccess | null>()
  const madeAgain = options.beside?.madeAgain ?? new Set()
  for (const { key, before } of (await rulesOf(db, runId, (key) => stays.has(key))).back) {
    const node = await nodes.byKey(key)
    const rule = ruleOf(before)
    // Out of the recycle bin without them, it is a draft (story 931).
    if (
      node &&
      (!rule ||
        !comingOut.has(key) ||
        (await nodes.byKeys([rule.loginNode, rule.errorNode])).length > 0)
    )
      rules.set(node.id, rule)
  }
  const left = (await newlyLeftWithout(db, rules, fates)).filter(
    ({ use, key }) => use !== undefined || !madeAgain.has(normaliseUuid(key)),
  )
  if (left.length === 0) return undefined
  const { mayOpen } = options
  const gone = left.filter(({ use }) => use === undefined)
  if (gone.length > 0) {
    const named = new Map(gone.map(({ page }) => [page.key, page.name]))
    const open: string[] = []
    for (const [key, name] of named)
      if (mayOpen === 'everyone' || (await mayOpen?.(key)) === true) open.push(`"${name}"`)
    const hidden = named.size - open.length
    if (hidden > 0) open.push(hidden === 1 ? 'another page' : `${hidden} other pages`)
    return {
      code: 'access-page-gone',
      says: `The sign-in or no-access page of ${open.join(', ')} has been deleted. Undo that first.`,
    }
  }
  // One it takes away, else one it brings a page back without.
  const taken = left.filter((one) => one.useBy !== undefined)
  const using = (taken.length > 0 ? taken : left).map(({ page, key }) => usingOf(page, key))
  const error = new AccessPageError(taken.length > 0 ? 'remove' : 'restore', using)
  return { code: 'access-page-used', says: await error.said(mayOpen ?? (async () => false)) }
}

function repoFor(
  db: Db,
  nodeState: { version: string; revision: string },
  kind: string,
  inTreeLock = false,
): DocumentRepository {
  return new DocumentRepository(db, {
    kind: isBundleFolder(kind)
      ? BUNDLE_FOLDERS[kind].holds
      : kind === 'media' || kind === 'element' || kind === 'blueprint'
        ? kind
        : 'document',
    nodeState,
    inTreeLock,
  })
}

/**
 * Story 1023: the items a publish named and left as they were, text and what is served alike, by
 * key: undoing it has nothing to put back of either. Pure.
 */
export function leftAsTheyWere(
  changeKind: string | null | undefined,
  rows: readonly TransferChange[],
  items: ReadonlyArray<Pick<ChangeItem, 'path' | 'after'>>,
  /** Those it took down in a language, as `leavingDown` says (story 1162). */
  again: ReadonlySet<string>,
): Set<string> {
  // Only a publish says where it took one down: nothing else tells that from doing nothing.
  if (changeKind !== 'merge') return new Set()
  const down = new Set(
    items.flatMap(({ path, after }) =>
      path.startsWith(PLACE_PREFIX) &&
      after !== null &&
      (JSON.parse(after) as PagePlace).published === false
        ? [normaliseUuid(path.slice(PLACE_PREFIX.length))]
        : [],
    ),
  )
  return new Set(
    rows.flatMap((row) => {
      const key = normaliseUuid(row.nodeKey)
      const served = row.servedBefore ?? []
      const same =
        !again.has(key) &&
        row.action === 'update' &&
        row.eventId !== null &&
        row.eventId === row.beforeEventId &&
        // A page that served nothing may have been set live by it, which no version says.
        (row.kind === 'media' ||
          (down.has(key)
            ? served.every((each) => each.eventId === null)
            : served.some((each) => each.eventId !== null) &&
              served.every((each) => each.eventId === row.eventId)))
      return same ? [key] : []
    }),
  )
}

/** Of those, the ones whose place and who may see them it left too: only what is in them changed. Pure. */
export function untouchedIn(
  changeKind: string | null | undefined,
  rows: readonly TransferChange[],
  items: ReadonlyArray<Pick<ChangeItem, 'path' | 'before' | 'after'>>,
  again: ReadonlySet<string>,
): Set<string> {
  const placeOf = (text: string | null) => (text === null ? null : (JSON.parse(text) as PagePlace))
  const stays = ({ path, before, after }: (typeof items)[number]) => {
    if (path.startsWith(ORDER_PREFIX) || path.startsWith(SIBLINGS_PREFIX)) return true
    if (!path.startsWith(PLACE_PREFIX)) return false
    const [was, is] = [placeOf(before), placeOf(after)]
    return was?.parentKey === is?.parentKey && !was?.trashed === !is?.trashed
  }
  const said = new Set(
    items.flatMap((item) => (stays(item) ? [] : [item.path.slice(item.path.indexOf('/') + 1)])),
  )
  const alike = leftAsTheyWere(changeKind, rows, items, again)
  return new Set([...alike].filter((key) => !said.has(key)))
}

/** Whether a change says what each language of the page served before it (story 594). */
const servesAgain = (
  change: TransferChange,
): change is TransferChange & { servedBefore: ServedLanguage[] } =>
  change.servedBefore !== undefined &&
  (change.kind === 'document' || change.kind === 'element') &&
  change.action !== 'create' &&
  change.action !== 'unrecycle'

/**
 * Story 594: a page as it stood before a change. Each language live then serves what it
 * served, one that was not is taken down, and the draft it had comes back on top, unpublished.
 */
async function restoreServed(
  pages: DocumentRepository,
  change: Omit<TransferChange, 'id'> & { servedBefore: ServedLanguage[] },
  /** Published though one above it is not. */
  beneathUnpublished = false,
): Promise<void> {
  const key = change.nodeKey
  const bring = async (eventId: number, cultures?: string[]) => {
    const scope = { exact: true, ...(cultures ? { cultures } : {}) }
    const plan = await pages.rollbackPlan(String(eventId), scope)
    if (plan && (plan.shared || plan.cultures.length > 0))
      await pages.rollback(String(eventId), { scope })
  }
  const live = change.servedBefore.filter((s) => s.eventId !== null)
  const now = ((await pages.eventMarkers(key))?.served ?? []).filter((s) => s.eventId !== null)
  const says = (list: readonly ServedLanguage[]) =>
    list
      .map((s) => `${s.languageId}:${s.eventId}`)
      .sort()
      .join()
  if (says(live) !== says(now)) {
    const extra = now.filter((s) => !live.some((l) => l.languageId === s.languageId))
    if (live.length === 0) await pages.unpublish(key, null)
    else if (extra.length > 0)
      await pages.unpublish(
        key,
        extra.flatMap((s) => (s.culture ? [s.culture] : [])),
      )
    if (live.length > 0) {
      // The page's own live version holds the shared values; a language may have served an older.
      const whole =
        change.beforePublishedEventId ?? Math.max(...live.map((s) => s.eventId as number))
      await bring(whole)
      for (const s of live)
        if (s.culture && s.eventId !== whole) await bring(s.eventId as number, [s.culture])
      const cultures = live.flatMap((s) => (s.culture ? [s.culture] : []))
      try {
        await pages.publish(key, cultures.length > 0 ? cultures : null, { beneathUnpublished })
      } catch (error) {
        // An ancestor this same revert is about to recycle can make a publish
        // impossible, and the node is going away regardless.
        if (!(error instanceof PublishBlockedError)) throw error
      }
    }
  }
  if (change.beforeEventId !== null) await bring(change.beforeEventId)
}

/** `checkRevert` refuses it first: nothing is left in the bin unsaid. */
const stillInBin = (change: TransferChange) =>
  new Error(
    `"${change.nodeKey}" could not be taken out of the recycle bin: what it goes back into is in it.`,
  )

/** Puts back what a run had the next import remember, as the items its undo records. */
export async function importsForgotten(
  tx: Db,
  runId: string,
  wasAt: readonly ChangeItem[] = [],
): Promise<ChangeItemInput[]> {
  const moves = await new ContentAppliedRepository(tx).revert(runId, wasAt)
  return moves.map(({ key, before, after }) => ({
    path: `${IMPORTED_PREFIX}${key}`,
    kind: 'page',
    class: 'none',
    before,
    after,
  }))
}

/** Story 934: what came out of the recycle bin with what is above it, as each was served before. */
export async function servedAgain(
  pages: DocumentRepository,
  items: ReadonlyArray<Omit<TransferChange, 'id'> & { servedBefore: ServedLanguage[] }>,
): Promise<void> {
  const not = await pages.serveAgain(
    items.map((change) => ({
      key: change.nodeKey,
      head: change.beforeEventId,
      published: change.beforePublishedEventId,
      served: change.servedBefore,
      change,
    })),
  )
  for (const { change } of not) await restoreServed(pages, change, true)
}

const kindOfNode = (node: NodeRow): string =>
  node.objectType === ObjectTypes.Media
    ? 'media'
    : node.objectType === ObjectTypes.Element
      ? 'element'
      : node.objectType === ObjectTypes.DocumentBlueprint
        ? 'blueprint'
        : 'document'

/** Moves things back where a run found them, each once what it goes into is there. */
async function movedBack(
  tx: Db,
  moves: readonly MoveBack[],
  pagesOf: (kind: string) => DocumentRepository,
): Promise<{ items: ChangeItemInput[]; left: string[] }> {
  const nodes = new NodeRepository(tx)
  const items: ChangeItemInput[] = []
  let waiting = moves.filter(({ bin }) => !bin)
  const containers = Object.values(BUNDLE_FOLDERS)
  const goesBack = async ({ key, to }: MoveBack): Promise<PagePlace | undefined> => {
    const node = await nodes.byKey(key)
    if (!node) return undefined
    const holder = containers.find(({ objectType }) => objectType === node.objectType)
    const folders = holder && new FolderRepository(tx, holder.objectType, holder.itemType)
    const now = folders
      ? { parentKey: (await folders.byKey(key))?.parentKey ?? null, published: false }
      : (await placesOf(tx, [key])).get(key)
    const done = folders
      ? await folders.move(key, to, { typesLater: true })
      : await pagesOf(kindOfNode(node)).move(key, to, {
          keepNames: true,
          accessChecked: true,
          typesLater: true,
        })
    return done === 'moved' ? now : undefined
  }
  for (;;) {
    const still: MoveBack[] = []
    for (const move of waiting) {
      const now = await goesBack(move)
      if (!now) still.push(move)
      else
        items.push({
          path: move.item.path,
          kind: 'page',
          class: 'none',
          before: JSON.stringify(now),
          after: move.item.before,
        })
    }
    if (still.length === 0 || still.length === waiting.length) {
      const left = still.map(({ name }) => `"${name}" stays where it is, as it can't go back`)
      return { items, left }
    }
    waiting = still
  }
}

/**
 * Story 1065: the Library items and folders a run brings out of the bin that are there by themselves,
 * and not in the folder they go back into, which comes out too; each with what is in it.
 */
async function aloneInBin(
  tx: Db,
  affected: readonly TransferChange[],
  byKey: ReadonlyMap<string, NodeRow>,
): Promise<Array<{ key: string; along: string[] }>> {
  const nodes = new NodeRepository(tx)
  const { objectType, itemType } = BUNDLE_FOLDERS['element-folder']
  const folders = new FolderRepository(tx, objectType, itemType)
  const elements = new DocumentRepository(tx, { kind: 'element' })
  const coming = new Set(
    affected.flatMap(({ kind, action, nodeKey }) =>
      kind === 'element-folder' && action === 'recycle' && byKey.get(nodeKey)?.trashed
        ? [normaliseUuid(nodeKey)]
        : [],
    ),
  )
  const out: Array<{ key: string; along: string[] }> = []
  for (const { kind, action, nodeKey } of affected) {
    const node = byKey.get(nodeKey)
    const isFolder = kind === 'element-folder'
    if ((!isFolder && kind !== 'element') || action !== 'recycle') continue
    if (!node?.trashed || node.parentId > 0) continue
    const from = isFolder
      ? await folderPlace(tx, folders, node)
      : await elements.originalParent(nodeKey)
    if (!from || !coming.has(normaliseUuid(from))) continue
    const below = isFolder ? await nodes.descendants(node, [objectType, itemType]) : []
    out.push({ key: normaliseUuid(nodeKey), along: below.map((each) => normaliseUuid(each.key)) })
  }
  return out
}

/** That each came out of the recycle bin by itself, to where it is now. */
async function cameOutAlone(
  tx: Db,
  alone: ReadonlyArray<{ key: string; along: string[] }>,
): Promise<ChangeItemInput[]> {
  const places = await placesOf(
    tx,
    alone.map(({ key }) => key),
  )
  const nodes = new NodeRepository(tx)
  const items: ChangeItemInput[] = []
  for (const { key, along } of alone) {
    const node = await nodes.byKey(key)
    if (!node || node.trashed) continue
    const parent = node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
    // A folder is in no list of pages.
    const now = places.get(key) ?? { parentKey: parent?.key ?? null, published: false }
    const was: PagePlace = {
      parentKey: null,
      published: false,
      trashed: true,
      ...(along.length > 0 ? { along } : {}),
    }
    const path = `${PLACE_PREFIX}${key}`
    const [before, after] = [JSON.stringify(was), JSON.stringify(now)]
    items.push({ path, kind: 'page', class: 'none', before, after })
  }
  return items
}

/** Those a run took out of the recycle bin, where each was by itself. Pure. */
const aloneBefore = (items: readonly ChangeItem[]): Set<string> =>
  new Set(
    items.flatMap(({ path, before }) => {
      if (!path.startsWith(PLACE_PREFIX) || !before) return []
      const was = JSON.parse(before) as PagePlace | null
      return was?.trashed && was.parentKey === null
        ? [normaliseUuid(path.slice(PLACE_PREFIX.length))]
        : []
    }),
  )

/** Puts what a run took out of the recycle bin back in it. */
async function binnedAgain(
  tx: Db,
  moves: readonly MoveBack[],
  pagesOf: (kind: string) => DocumentRepository,
): Promise<ChangeItemInput[]> {
  const items: ChangeItemInput[] = []
  for (const { key, bin, item } of moves) {
    const node = bin ? await new NodeRepository(tx).byKey(key) : undefined
    if (!node || node.trashed) continue
    const pages = pagesOf(kindOfNode(node))
    const now = (await placesOf(tx, [key])).get(key)
    items.push(...binnedItems(await binnedBelow(tx, pages, node)))
    await pages.moveToRecycleBin(key, { accessChecked: true })
    items.push({
      path: item.path,
      kind: 'page',
      class: 'none',
      before: JSON.stringify(now),
      after: item.before,
    })
  }
  return items
}

export async function revertRun(
  db: Db,
  runId: string,
  options: RevertOptions = {},
): Promise<RevertResult> {
  return db.locks.withLock(Locks.ContentTree, async () =>
    db.transaction(async (tx) => {
      const state = await heldSchemaState(tx)
      const check = await checkRevert(tx, runId, options)
      if (check.outstanding.length > 0)
        return {
          runId: undefined,
          check,
          restored: [],
          recycled: [],
          asDrafts: [],
          rulesLeft: [],
          placesLeft: [],
          rulesLater: [],
          removed: [],
        }

      const runs = new TransferRunRepository(tx)
      const original = (await runs.byId(runId)) as TransferRun
      const changes = await runs.changes(runId)
      const nodeState = { version: state.version, revision: state.revision }
      const repo = (kind: string) => repoFor(tx, nodeState, kind, true)

      const newRunId = crypto.randomUUID()
      await runs.start({
        id: newRunId,
        bundleId: original.bundleId,
        bundleLabel: `revert of ${runId}`,
        packageName: original.packageName,
        packageVersion: original.packageVersion,
        bundleType: original.bundleType,
        // A members or users file's revert is one too, so it stays out of the site's runs (477, 479).
        ...(original.changeKind === 'members' || original.changeKind === 'users'
          ? { changeKind: original.changeKind }
          : {}),
        direction: 'revert',
        revertsRunId: runId,
        schemaStateId: state.id,
        startedAt: new Date(),
        appliedBy: options.nodeId ?? null,
        nodeCount: 0,
      })
      await options.noting?.(tx, newRunId)

      const skipped = new Set(
        check.plan
          .filter((p) => p.action === 'skip' || p.action === 'gone' || p.action === 'keep')
          .map((p) => p.key),
      )
      const affected = changes.filter(
        (c) => c.action !== 'skip' && !skipped.has(c.nodeKey) && !isPersonKind(c.kind),
      )
      const todo = affected.filter((c) => !isBundleFolder(c.kind))
      const folderChanges = affected.flatMap((c) =>
        isBundleFolder(c.kind) ? [{ ...c, kind: c.kind }] : [],
      )
      const foldersOf = (kind: BundleFolderKind) =>
        new FolderRepository(tx, BUNDLE_FOLDERS[kind].objectType, BUNDLE_FOLDERS[kind].itemType)
      const applied = new ContentAppliedRepository(tx)
      // Members before the groups they belong to.
      const removed: string[] = []
      const order = ['member', 'user', 'member-group', 'user-group']
      for (const change of changes
        .filter((c) => isPersonKind(c.kind) && c.action === 'create')
        .sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)))
        if (
          await removePerson(tx, change.kind as Parameters<typeof removePerson>[1], change.nodeKey)
        )
          removed.push(change.nodeKey)
      const byKey = new Map<string, NodeRow>()
      for (const change of affected) {
        const node = await repo(change.kind).nodes.byKey(change.nodeKey)
        if (node) byKey.set(change.nodeKey, node)
      }
      // One in the bin by itself stands where it goes back to, beneath another there or not.
      const depths = new Map<string, number>()
      const affectedBy = new Map(affected.map((c) => [normaliseUuid(c.nodeKey), c]))
      const depthOf = async (change: TransferChange): Promise<number> => {
        const node = byKey.get(change.nodeKey)
        const known = depths.get(change.nodeKey)
        if (known !== undefined || !node) return known ?? 0
        depths.set(change.nodeKey, node.level)
        const from =
          node.trashed && change.action === 'recycle'
            ? await repo(change.kind).originalParent(change.nodeKey)
            : undefined
        const above = from ? affectedBy.get(normaliseUuid(from)) : undefined
        const depth = above
          ? (await depthOf(above)) + 1
          : from
            ? ((await repo(change.kind).nodes.byKey(from))?.level ?? 0) + 1
            : node.level
        depths.set(change.nodeKey, depth)
        return depth
      }
      for (const change of affected) await depthOf(change)
      /** Shallowest first: publishing needs parents live before children. */
      const inTreeOrder = <C extends TransferChange>(list: readonly C[]) =>
        [...list].sort((a, b) => (depths.get(a.nodeKey) ?? 0) - (depths.get(b.nodeKey) ?? 0))

      const restored: string[] = []
      const recycled: string[] = []
      const remade = new Set<string>()
      const changesOf = new ChangeRepository(tx)
      const wasAt = await changesOf.itemsOf(runId, { pages: true })
      const keptOf = keptWhole(wasAt)
      const stand = await leavingDown(
        tx,
        { id: runId, kind: original.changeKind },
        todo,
        wasAt,
        (kind) => (isBundleFolder(kind as never) ? undefined : repo(kind)),
      )
      const served = new Map(stand.rows.map((change) => [change.nodeKey, change]))
      const asTheyWere = leftAsTheyWere(original.changeKind, todo, wasAt, stand.again)
      const stays = (change: TransferChange) =>
        change.action === 'create' && options.drafts?.has(normaliseUuid(change.nodeKey)) === true

      // Where each node stands *now*, before this revert touches it, so the
      // revert records its own "before" and can itself be reverted.
      const before = new Map<string, PageMarkers>()
      const calledBefore = new Map<string, Named[]>()
      const recordedAs = (change: { nodeKey: string; action: string }) =>
        recycled.includes(change.nodeKey)
          ? 'recycle'
          : remade.has(change.nodeKey)
            ? 'create'
            : change.action === 'recycle'
              ? 'unrecycle'
              : 'update'
      for (const change of todo) {
        const markers = await repo(change.kind).eventMarkers(change.nodeKey)
        if (markers) before.set(change.nodeKey, markers)
        if (change.kind === 'document')
          calledBefore.set(change.nodeKey, await repo(change.kind).names(change.nodeKey))
      }

      const byItself = await aloneInBin(tx, affected, byKey)

      // Folders the previous revert recycled come back first, so what was in them
      // has somewhere to return to. It recorded them deepest first, so this is
      // parents first, and it kept where each one was.
      // Asked of already: by `checkRevert`, or by the caller once its files are back.
      const typesLater = !options.beside || options.beside.files === true
      const backFolders: Array<{ key: string; kind: BundleFolderKind }> = []
      for (const change of [...folderChanges].reverse()) {
        if (change.action !== 'recycle') continue
        const folders = foldersOf(change.kind)
        const node = byKey.get(change.nodeKey)
        const was = node ? undefined : keptOf.get(normaliseUuid(change.nodeKey))
        if (was) {
          const parent = was.parentKey ? await folders.byKey(was.parentKey) : undefined
          await folders.create({
            key: change.nodeKey,
            name: was.variants[0]?.name ?? '',
            parentKey: parent?.key ?? null,
          })
          remade.add(change.nodeKey)
          restored.push(change.nodeKey)
          backFolders.push({ key: change.nodeKey, kind: change.kind })
          continue
        }
        const to = node ? await folderPlace(tx, folders, node) : null
        if ((await folders.restore(change.nodeKey, to, { typesLater })) === 'invalid')
          throw stillInBin(change)
        restored.push(change.nodeKey)
        backFolders.push({ key: change.nodeKey, kind: change.kind })
      }

      const { limits, below } = options.limits
        ? { limits: options.limits, below: [] }
        : await comingOut(
            tx,
            runId,
            todo,
            repo('document'),
            (key) => (options.resolutions?.[key] ?? options.resolveAll) === 'skip',
          )
      const held = (change: { nodeKey: string }) =>
        limits.get(normaliseUuid(change.nodeKey))?.held !== undefined

      // What the previous run recycled comes back out of the bin first, so the
      // rollback and publish below have a node in the tree to work on.
      for (const change of inTreeOrder(todo)) {
        if (change.action !== 'recycle') continue
        const was = byKey.has(change.nodeKey)
          ? undefined
          : keptOf.get(normaliseUuid(change.nodeKey))
        if (was) {
          const parent = was.parentKey
            ? await repo(change.kind).nodes.byKey(was.parentKey)
            : undefined
          await repo(change.kind).make({
            key: normaliseUuid(change.nodeKey),
            contentTypeKey: was.contentTypeKey,
            parentKey: parent?.key ?? null,
            values: was.values,
            variants: was.variants.map(({ culture, segment, name }) => ({
              culture,
              segment,
              name,
            })),
            keepNames: true,
          })
          remade.add(change.nodeKey)
          restored.push(change.nodeKey)
          continue
        }
        const back = await repo(change.kind).restore(change.nodeKey, undefined, {
          keepNames: true,
          accessChecked: true,
          typesLater,
        })
        if (back === 'invalid') throw stillInBin(change)
        restored.push(change.nodeKey)
      }

      // Out of what goes away below, and before anything is published where it was.
      const placedBack = await movedBack(tx, check.moves, repo)
      await changesOf.items(newRunId, placedBack.items)

      // Values, for everything the run changed rather than created.
      for (const change of todo) {
        if (change.action === 'create' || change.beforeEventId === null) continue
        if (remade.has(change.nodeKey)) continue
        if (servesAgain(change) || asTheyWere.has(normaliseUuid(change.nodeKey))) continue
        await repo(change.kind).rollback(String(change.beforeEventId), {
          scope: { exact: true },
        })
        if (!restored.includes(change.nodeKey)) restored.push(change.nodeKey)
      }

      // Then the published state, parents before children: a published node
      // under an unpublished one is unreachable, so the repository refuses it.
      for (const found of inTreeOrder(todo)) {
        const change = served.get(found.nodeKey) ?? found
        if (change.action === 'create' || change.action === 'unrecycle' || change.kind === 'media')
          continue
        if (remade.has(change.nodeKey) || asTheyWere.has(normaliseUuid(change.nodeKey))) continue
        const documents = repo(change.kind)
        // Out of the bin it is a draft already.
        if (held(change)) continue
        if (servesAgain(change)) {
          // Beneath a page that is down too: it is as it was, reached or not.
          await restoreServed(documents, change, true)
          if (!restored.includes(change.nodeKey)) restored.push(change.nodeKey)
          continue
        }
        // A run from before story 594 says only whether the page was live.
        try {
          if (change.beforePublishedEventId !== null) {
            // It was live before, so put it back in front of visitors. The
            // values are the ones just restored, so what it serves is what it
            // served.
            await documents.publish(change.nodeKey, null)
          } else {
            await documents.unpublish(change.nodeKey, null)
          }
        } catch (error) {
          // An ancestor this same revert is about to recycle can make a publish
          // impossible, and the node is going away regardless.
          if (!(error instanceof PublishBlockedError)) throw error
        }
      }

      for (const [kind, pages] of Map.groupBy(below, (each) => each.kind))
        await servedAgain(
          repo(kind),
          pages.map((page) => (held(page) ? { ...page, servedBefore: [] } : page)),
        )

      // Story 604: who may see each page it leaves in place, as the run found it.
      const access = new PublicAccessRepository(tx)
      const kept = new Set(
        todo.filter((c) => c.action !== 'create').map((c) => normaliseUuid(c.nodeKey)),
      )
      const rules = await rulesOf(tx, runId, (key) => kept.has(key))
      const madeAgain = options.beside?.madeAgain ?? new Set()
      const rulesLater: RuleBack[] = []
      for (const item of rules.back) {
        const rule = ruleOf(item.before)
        if (rule && [rule.loginNode, rule.errorNode].some((k) => madeAgain.has(normaliseUuid(k)))) {
          rulesLater.push(item)
          continue
        }
        if (!(await access.put(item.key, rule))) {
          // Out of the bin without its pages it is a draft; `checkRevert` refuses any other.
          if (held({ nodeKey: item.key })) continue
          throw new Error(`Who may see ${item.key} names a page that is not there.`)
        }
        await changesOf.item(newRunId, {
          path: item.path,
          kind: 'page',
          class: 'none',
          before: item.after,
          after: item.before,
        })
      }
      const files = await mediaLimitsOf(tx, runId, (key) => kept.has(key))
      for (const { key, before: found } of files.back) {
        const was = await ownMediaLimits(tx, key)
        await putOwnMediaLimits(tx, key, found)
        await changesOf.item(newRunId, {
          path: `${MEDIA_ACCESS_PREFIX}${key}`,
          kind: 'page',
          class: 'none',
          before: JSON.stringify(was),
          after: JSON.stringify(await ownMediaLimits(tx, key)),
        })
      }

      const timed = new Map(
        todo
          .filter((c) => c.action !== 'create' && c.action !== 'unrecycle')
          .map((c) => [normaliseUuid(c.nodeKey), c.kind]),
      )
      await timesPutBack(tx, runId, newRunId, (key) => {
        const kind = held({ nodeKey: key }) ? undefined : timed.get(key)
        return kind === 'document' || kind === 'element' ? repo(kind) : undefined
      })

      if (!options.limits) await placesInOrder(todo, wasAt, check.moves, repo)
      await ordersPutBack(tx, runId, newRunId, repo)

      if (!options.limits)
        await putLimits(
          tx,
          [...limits].map(([key, back]) => ({ key, back })),
        )

      await changesOf.items(newRunId, await cameOutAlone(tx, byItself))

      // Finally what the run created or took out of the bin, shallowest first: the
      // recycle bin takes a whole branch, so a deeper node is already gone by then.
      const goes = ({ action }: TransferChange) => action === 'create' || action === 'unrecycle'
      const changed = new Set(
        todo.flatMap((c) => (goes(c) ? [] : [`pages/${normaliseUuid(c.nodeKey)}`])),
      )
      const goneFolders: Array<{ key: string; kind: BundleFolderKind; parent: string | null }> = []
      const goesKeys = new Set([
        ...todo.flatMap((c) => (goes(c) && !stays(c) ? [normaliseUuid(c.nodeKey)] : [])),
        ...folderChanges.flatMap((c) => (goes(c) ? [normaliseUuid(c.nodeKey)] : [])),
      ])
      const leftAlone = new Set([...skipped].map(normaliseUuid))
      /** What goes with a folder though the run has no row of it. */
      const along: Array<Omit<TransferChange, 'id'>> = []
      // Story 934: one that goes with what is above it is kept with that, not as a row of its own.
      const wentBelow = new Set<string>()
      const toBin = async (change: TransferChange) => {
        const items = (await keptBinned(tx, repo(change.kind), change.nodeKey)).filter(
          ({ path }) => !changed.has(path),
        )
        await changesOf.items(newRunId, items)
        for (const { path } of items) wentBelow.add(path)
        wentBelow.delete(`pages/${normaliseUuid(change.nodeKey)}`)
        await repo(change.kind).moveToRecycleBin(change.nodeKey, { accessChecked: true })
        recycled.push(change.nodeKey)
      }
      // Story 1065: what was in the bin by itself goes back there so, before the folder it is in now.
      const wasAlone = aloneBefore(wasAt)
      const isAlone = ({ nodeKey }: TransferChange) => wasAlone.has(normaliseUuid(nodeKey))
      for (const change of inTreeOrder(todo)) {
        if (change.kind !== 'element' || !goes(change) || !isAlone(change)) continue
        if ((await repo('element').nodes.byKey(change.nodeKey))?.trashed === false)
          await toBin(change)
      }
      // Story 1017: a Library folder goes with all that is in it, as the back office moves one.
      const folderOrder = inTreeOrder(folderChanges)
      for (const change of [
        ...folderOrder.filter(isAlone).reverse(),
        ...folderOrder.filter((each) => !isAlone(each)),
      ]) {
        if (change.kind !== 'element-folder' || !goes(change)) continue
        const folders = foldersOf(change.kind)
        const elements = repo('element')
        const node = await elements.nodes.byKey(change.nodeKey)
        if (!node || node.trashed) continue
        const inside = await elements.nodes.descendants(node, [
          ObjectTypes.ElementContainer,
          ObjectTypes.Element,
        ])
        const since = inside.filter((each) => !goesKeys.has(normaliseUuid(each.key)))
        const whole =
          since.length === 0 ||
          (change.action === 'unrecycle' &&
            !since.some((each) => leftAlone.has(normaliseUuid(each.key))))
        if (!whole) continue
        const isFolder = (each: NodeRow) => each.objectType === ObjectTypes.ElementContainer
        for (const each of inside.filter((one) => !isFolder(one))) {
          const at = await elements.eventMarkers(each.key)
          await changesOf.items(
            newRunId,
            (await keptBinned(tx, elements, each.key)).filter(({ path }) => !changed.has(path)),
          )
          recycled.push(each.key)
          if (since.includes(each))
            along.push({
              runId: newRunId,
              nodeKey: each.key,
              kind: 'element',
              action: 'recycle',
              beforeEventId: at?.head ?? null,
              beforePublishedEventId: at?.published ?? null,
              servedBefore: at?.served,
              eventId: at?.head ?? null,
            })
        }
        for (const each of [node, ...inside.filter(isFolder)].reverse()) {
          const was = await folders.byKey(each.key)
          if (!was) continue
          await changesOf.item(newRunId, keptFolder(was))
          recycled.push(each.key)
          goneFolders.push({ key: each.key, kind: 'element-folder', parent: was.parentKey })
        }
        await folders.toRecycleBin(node.key, SystemNodes.ElementRecycleBin)
      }

      for (const change of inTreeOrder(todo)) {
        if (!goes(change)) continue
        const node = await repo(change.kind).nodes.byKey(change.nodeKey)
        if (!node || node.trashed) continue
        if (stays(change)) {
          await repo(change.kind).unpublish(change.nodeKey, null)
          continue
        }
        // A blueprint has no bin: it goes for good (story 616), kept whole for an undo of this.
        if (change.kind === 'blueprint') {
          await changesOf.items(newRunId, await keptBinned(tx, repo('blueprint'), change.nodeKey))
          await repo(change.kind).delete(change.nodeKey)
          recycled.push(change.nodeKey)
        } else await toBin(change)
      }

      await changesOf.items(newRunId, await binnedAgain(tx, check.moves, repo))

      // Story 739: a name it brings back that a page made since has is a free one instead.
      const pages = repo('document')
      const back: Arrival[] = []
      // One left as a draft comes last, so it is the one to give its name up.
      for (const change of [...todo.filter((c) => !stays(c)), ...todo.filter(stays)]) {
        const node = change.kind === 'document' && (await pages.nodes.byKey(change.nodeKey))
        if (!node || node.trashed) continue
        const was = calledBefore.get(change.nodeKey) ?? []
        const above = node.parentId > 0 ? await pages.nodes.byId(node.parentId) : undefined
        back.push({
          key: node.key,
          parentKey: above?.key ?? null,
          names: await pages.names(node.key),
          ...(byKey.get(change.nodeKey)?.trashed || stays(change)
            ? {}
            : { gave: (n: Named) => nameIn(was, n.culture) !== n.name }),
        })
      }
      for (const [key, names] of (await pages.namesArriving(back)).names)
        await pages.rename(key, names)

      // Folders last and deepest first, once what the run put in them has gone, and
      // only if nothing else is left in them.
      const wentWhole = new Set(goneFolders.map(({ key }) => normaliseUuid(key)))
      for (const change of inTreeOrder(folderChanges).reverse()) {
        const folders = foldersOf(change.kind)
        if (wentWhole.has(normaliseUuid(change.nodeKey))) continue
        if (change.action === 'recycle' || (await folders.holdsAnything(change.nodeKey))) continue
        const was = await folders.byKey(change.nodeKey)
        const parent = was?.parentKey ?? null
        if (was) await changesOf.item(newRunId, keptFolder(was))
        if (change.kind === 'blueprint-folder') await folders.delete(change.nodeKey)
        else await folders.toRecycleBin(change.nodeKey, SystemNodes.ElementRecycleBin)
        recycled.push(change.nodeKey)
        goneFolders.push({ key: change.nodeKey, kind: change.kind, parent })
      }

      for (const change of todo) {
        if (wentBelow.has(`pages/${normaliseUuid(change.nodeKey)}`)) continue
        const markers = await repo(change.kind).eventMarkers(change.nodeKey)
        const was = before.get(change.nodeKey)
        await runs.record({
          runId: newRunId,
          nodeKey: change.nodeKey,
          kind: change.kind,
          // `recycle` tells a revert of *this* run to bring the node back out
          // of the bin, not merely to restore its values.
          action: recordedAs(change),
          beforeEventId: was?.head ?? null,
          beforePublishedEventId: was?.published ?? null,
          servedBefore: was?.served,
          eventId: markers?.head ?? null,
        })
      }
      // What came out of the bin beneath those goes back in with them.
      for (const { nodeKey, kind, eventId } of below)
        await runs.record({
          runId: newRunId,
          nodeKey,
          kind,
          action: 'unrecycle',
          beforeEventId: eventId,
          beforePublishedEventId: null,
          eventId: (await repo(kind).eventMarkers(nodeKey))?.head ?? null,
        })
      for (const row of along) await runs.record(row)
      for (const [nodeKey, kind, action] of [
        ...goneFolders.map(({ key, kind }) => [key, kind, 'recycle'] as const),
        ...backFolders.map(
          ({ key, kind }) => [key, kind, remade.has(key) ? 'create' : 'unrecycle'] as const,
        ),
      ])
        await runs.record({
          runId: newRunId,
          nodeKey,
          kind,
          action,
          beforeEventId: null,
          beforePublishedEventId: null,
          eventId: null,
        })
      // What the next import compares against goes back with the content.
      await changesOf.items(newRunId, await importsForgotten(tx, runId, wasAt))
      // A folder keeps no parent of its own in the bin, so this run notes it.
      for (const { key, parent } of goneFolders)
        await applied.record(key, newRunId, {
          values: {},
          names: {},
          parent,
          bundleSortOrder: 0,
          sortOrder: 0,
        })
      await runs.finish(
        newRunId,
        todo.length + goneFolders.length + backFolders.length + removed.length,
      )
      await settleStanding(tx, newRunId)

      await appendCacheInstruction(tx, {
        kind: 'content',
        payload: { revert: runId },
        by: options.nodeId,
      })

      const { mayOpen } = options
      const nameFor = async (key: string) =>
        mayOpen === 'everyone' || (await mayOpen?.(key)) === true
          ? ((await repo('document').nodes.byKey(key))?.text ?? key)
          : key
      const asDrafts: string[] = []
      for (const { nodeKey } of [...todo, ...below].filter(held))
        asDrafts.push(await nameFor(nodeKey))
      const rulesLeft: string[] = []
      for (const key of [...rules.changed, ...files.changed].filter((key) => !limits.has(key)))
        rulesLeft.push(await nameFor(key))
      return {
        runId: newRunId,
        check,
        restored,
        recycled,
        asDrafts,
        rulesLeft,
        placesLeft: [
          ...check.findings.flatMap((f) => (f.code === 'place-left' ? [f.message] : [])),
          ...placedBack.left,
        ],
        rulesLater,
        removed,
      }
    }),
  )
}
