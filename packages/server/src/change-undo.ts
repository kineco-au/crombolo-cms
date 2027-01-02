/**
 * Undoing a change (story 833): what each thing in it goes back to, what that asks of a
 * person and of the workflows, what is in the way, and the undo held in a workspace.
 * docs/changes.md, "Reverting".
 */
import { mayChangeAt, type Principal } from '@crombolo/api-management/domain'
import type { MergePlan, PageMergePlan } from '@crombolo/content'
import {
  type DocumentAggregate,
  mediaFiles,
  normaliseUuid,
  ObjectTypes,
  reached,
  SITE_SETTINGS_FILE,
  SystemNodes,
  sameButVersion,
  sameValue,
} from '@crombolo/core'
import {
  ACCESS_PREFIX,
  type BinBack,
  type BinnedWith,
  binnedBelow,
  binnedIn,
  binnedItems,
  type Change,
  type ChangeItem,
  type ChangeItemInput,
  ChangeRepository,
  ChangeSourceRepository,
  ContentAppliedRepository,
  type ContentKind,
  ContentTypeRepository,
  currentSchemaState,
  type Db,
  DocumentRepository,
  DomainRepository,
  differsSince,
  type GivenBack,
  givingWay,
  hasNewerDraft,
  InvalidParentError,
  inChunks,
  isOrdered,
  type KeptLimits,
  type KeptVersion,
  LANGUAGE_ADDED_PREFIX,
  LanguageRepository,
  LEVELLED,
  type LimitsBack,
  laterRuns,
  leavingDown,
  limitsBack,
  MediaAccessRepository,
  type Named,
  NodeRepository,
  type NodeRow,
  type NodeSchemaState,
  ORDER_PREFIX,
  type OrderedKind,
  orderPlace,
  type PageAccess,
  type PagePlace,
  PagesInHand,
  PLACE_PREFIX,
  PublicAccessRepository,
  putLimits,
  putMediaLimits,
  ReadAhead,
  type RemovedItem,
  type RemovedTop,
  type RemovedWith,
  type ServedLanguage,
  sameIso,
  type TransferChange,
  TransferRunRepository,
  UNDO_SOURCE,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRefusedError,
  WorkspaceRepository,
} from '@crombolo/data'
import { describeFileChange, type SchemaLanguage, saidOfText } from '@crombolo/schema'
import {
  checkRevert,
  inTheirPlaces,
  leftAsTheyWere,
  movedSince,
  type RevertOptions,
  servedAgain,
  sortedBack,
  untouchedIn,
} from '@crombolo/transfer'
import { languagesIn, WORKSPACE_LANGUAGES } from './adapters/workspace-languages-read.ts'
import { areaOfFile } from './change-areas.ts'
import {
  belowIn,
  countsOf,
  type HoldsFile,
  type Left,
  nameOfDocument,
  topOfEach,
  whatComesBack,
} from './change-undo-below.ts'
import { DefinitionsRefused, isDefinitionKey } from './definition-tree.ts'
import { openToFill } from './filling-workspaces.ts'
import {
  folderStands,
  foldersBackInBin,
  foldersRemade,
  foldersTaken,
  isFolderRow,
  type UndoFolder,
} from './library-folder-change.ts'
import { versionAlone } from './mains-version.ts'
import { namesBack } from './names-back.ts'
import { problemsTold } from './openable.ts'
import { binnedApart, goneAgain, onlyWithinBin, outermost, stayingIn } from './undo-to-bin.ts'
import { cannotBeReverted, type Later, undoneSince } from './undone-since.ts'
import { unfiledAt, unfiledNotBack } from './unfiled-types.ts'
import { languagesPutBack } from './workspace-language-removal.ts'
import { fileName, shownPath } from './workspace-marks.ts'
import { coverageOf, type WorkspaceCoverage } from './workspace-requests.ts'
import { changeFileProblem, type WorkspaceSchema } from './workspace-schema.ts'
import {
  asKind,
  CODE_FILE_AREAS,
  chainsOf,
  fileRefusals,
  mayOpenAmong,
  mayOpenAt,
  mergeRefusals,
} from './workspaces.ts'

/** What becomes of a thing the change touched. */
export type Becomes = 'back' | 'bin' | 'removed' | 'unpublished' | 'empty'

export interface UndoItem {
  kind: ContentKind | 'file' | 'language'
  key: string
  name: string
  becomes: Becomes
  /** How many come back below it (story 931). */
  below?: number
  /** The languages it is live in again, by name; none named for one with no languages (story 1162). */
  live?: string[]
}

/** Something changed again since, and the change that did it; `by` is null where it has no name. */
export interface InTheWay {
  key: string
  name: string
  by: string | null
}

interface UndoPage {
  row: TransferChange
  key: string
  kind: ContentKind
  name: string
  node: NodeRow | undefined
  doc: DocumentAggregate | undefined
  /** Where it stood before, for one the change moved or deleted. */
  backTo?: { parentKey: string | null; sortOrder?: number | undefined }
  /** It was in the recycle bin before the change. */
  wasInBin: boolean
  /** What it was in there, in the bin still (story 1023). */
  binnedIn?: string
  /** The names it goes back there with, where the restore gave it others (story 1312). */
  names?: Named[]
  /** The change left its text and what is served as they were (story 1023). */
  asItWas?: true
  /** Made by the change, and left as a draft for someone who may not delete it (story 840). */
  staysDraft: boolean
  /** Its type goes too, or that of what it is in, so it is deleted for good (story 1013). */
  forGood?: true
  /** Deleted for good, and made again as the change kept it. */
  remake?: RemovedItem & { versions?: KeptVersion[] }
  /** It went with what was above it (story 931): the item the change deleted, where it comes back. */
  wentWith?: { top: string | null; parentKey: string | null }
  /** Deleted by a release that kept its newer draft alone, not what was live: a draft again (story 926). */
  onlyDraft: boolean
  /** What each language served before the change, and serves now. */
  before: ServedLanguage[]
  now: ServedLanguage[]
  access?: { before: PageAccess | null; after: PageAccess | null }
  /** Its rule was changed again since, so it is left (story 955). */
  accessLeft?: true
  /** Who might see what the change removed, as it kept that, and as it comes back (story 931). */
  limits?: KeptLimits
  back?: LimitsBack
}

/** Whether a page is a draft once it is back, whatever it was. */
const backAsDraft = (page: Pick<UndoPage, 'kind' | 'back' | 'onlyDraft'>): boolean =>
  page.onlyDraft || (page.kind === 'document' && page.back?.held !== undefined)

export interface ChangeUndo {
  change: Change
  /** The site's types as they are, which its pages are read by. */
  nodeState: NodeSchemaState
  files: ChangeItem[]
  /** The languages it added to Main, by code (story 900). */
  added: string[]
  pages: UndoPage[]
  /** The Library folders it deleted, or an undo brought back, outermost first (story 930). */
  folders: UndoFolder[]
  /** Those it named and did nothing to, by key: a later change of one is in no way (story 1023). */
  untouched: ReadonlySet<string>
  /** The folders of blueprints it deleted, by key, which a run's revert makes again. */
  remadeFolders: ReadonlySet<string>
  places: ChangeItem[]
  orders: Array<{
    item: ChangeItem
    kind: OrderedKind
    parentKey: string | null
    before: string[]
    after: string[]
  }>
  /** It holds what only an administrator undoes: people, or a whole site brought over. */
  administratorsOnly: boolean
  /** What it deleted that does not come back (story 931). */
  left: Left[]
  /** What was below what it deleted, by key. */
  removed: Map<string, RemovedWith>
}

const KINDS: ReadonlySet<string> = new Set(['document', 'media', 'element', 'blueprint'])

const parsed = <T>(text: string | null): T | null => JSON.parse(text ?? 'null') as T | null

const liveOf = (served: readonly ServedLanguage[]) => served.filter((s) => s.eventId !== null)

/** A page's parent's key; null at the top level. */
async function parentKeyOf(nodes: NodeRepository, node: NodeRow): Promise<string | null> {
  const parent = node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
  return parent ? normaliseUuid(parent.key) : null
}

/** Says where one goes that the undo leaves in the recycle bin, as what it was put in comes out. */
function sayApart({ key, name, row }: UndoPage, left: Left[]): void {
  const at = left.findIndex((one) => one.key === key && one.why === 'binWith')
  if (at >= 0) left[at] = { key, name, why: 'binAlone' }
  else if (!left.some((one) => one.key === key && one.why === 'binAlone'))
    left.push({ key, name, why: row.action === 'create' ? 'madeBinned' : 'binAgain' })
}

const inBinItself = (node: NodeRow) => node.trashed && node.parentId <= 0

/** The types a change made that undoing it takes away again, by key or, with none in the file, by alias. */
function typesTaken(files: readonly ChangeItem[]): Set<string> {
  const typeIn = (path: string, text: string | null) => {
    const said = text === null ? undefined : saidOfText(path, text)
    return said?.what === 'type' ? [said.value] : []
  }
  const definitions = files.filter((f) => isDefinitionKey(f.path))
  const kept = new Set(
    definitions
      .flatMap((f) => typeIn(f.path, f.before))
      .flatMap(({ key, alias }) => (key ? [normaliseUuid(key), alias] : [alias])),
  )
  return new Set(
    definitions
      .flatMap((f) => typeIn(f.path, f.after))
      .filter(({ key, alias }) => !kept.has(alias) && !(key && kept.has(normaliseUuid(key))))
      .map(({ key, alias }) => (key ? normaliseUuid(key) : alias)),
  )
}

/** Story 1013: marks what the change made of a type it made too, and all it made below that. */
async function markForGood(
  db: Db,
  { pages, files }: Pick<ChangeUndo, 'pages' | 'files'>,
): Promise<void> {
  const taken = typesTaken(files)
  if (taken.size === 0) return
  const made = pages.filter((p) => p.row.action === 'create' && p.node && p.doc)
  const goes = new Set<string>()
  for (const { kind, node, doc } of made) {
    const types = new ContentTypeRepository(db, { kind: kind === 'media' ? 'media' : 'document' })
    const key = normaliseUuid((doc as DocumentAggregate).contentTypeKey)
    if (taken.has(key) || taken.has((await types.byKey(key))?.alias ?? ''))
      goes.add(String((node as NodeRow).id))
  }
  for (const page of made)
    if ((page.node as NodeRow).path.split(',').some((id) => goes.has(id))) page.forGood = true
}

/** What the change this one undid had deleted from the recycle bin, by key; nothing where it undid none. */
async function deletedFromBin(db: Db, change: Change): Promise<Set<string>> {
  const undid =
    change.revertsId ??
    (await new ChangeSourceRepository(db).undos([change])).get(change.id)?.undoes?.id
  if (!undid) return new Set()
  const items = await new ChangeRepository(db).itemsOf(undid, { pages: true })
  return new Set(
    items.flatMap(({ path, before }) =>
      path.startsWith('pages/') && parsed<RemovedTop>(before)?.isTrashed
        ? [normaliseUuid(path.slice('pages/'.length))]
        : [],
    ),
  )
}

/** Deletes them, once the undo has put them in the recycle bin: its change keeps each whole. */
export async function deleteForGood(tx: Db, undo: ChangeUndo): Promise<void> {
  const documents = new DocumentRepository(tx, { nodeState: undo.nodeState })
  for (const { key, kind, forGood } of undo.pages) {
    const node = forGood ? await documents.nodes.byKey(key) : undefined
    if (node) await documents.ofKind(kind).delete(key, { accessChecked: true })
  }
}

/**
 * Story 840: marks the pages the change made that stay as drafts, for someone who may take them
 * down and not delete them. One above such a page stays with it, as the recycle bin takes a
 * whole branch; one whose type goes, or that is under one in the bin before, can't stay.
 */
async function markDrafts(
  db: Db,
  undo: Pick<ChangeUndo, 'pages'>,
  principal: Principal,
): Promise<void> {
  if (principal.isAdmin) return
  const made = undo.pages.filter(
    (p) =>
      p.row.action === 'create' &&
      (p.kind === 'document' || p.kind === 'element') &&
      p.node &&
      !p.node.trashed,
  )
  if (made.length === 0) return
  const chains = await chainsOf(
    db,
    made.map((p) => (p.node as NodeRow).id),
  )
  const chainOf = (page: UndoPage) => chains.get((page.node as NodeRow).id) ?? []
  const may = (page: UndoPage, act: 'delete' | 'unpublish') =>
    mayChangeAt(principal, page.kind as 'document' | 'element', chainOf(page), [act])
  const undeletable = made.filter((page) => !may(page, 'delete'))
  if (undeletable.length === 0) return
  const goes = new Set(undo.pages.filter((p) => p.wasInBin).map((p) => p.key))
  for (const page of made) if (!may(page, 'unpublish') || page.forGood) goes.add(page.key)
  for (const page of undeletable) {
    const chain = new Set(chainOf(page))
    if ([...chain].some((key) => goes.has(key))) continue
    for (const above of made) if (chain.has(above.key)) above.staysDraft = true
  }
}

/** Something deleted with what was above it, as the undo of a change makes it again. */
const wentWith = (
  changeId: string,
  key: string,
  was: RemovedWith,
  top: string | null,
): UndoPage => ({
  row: {
    id: 0,
    runId: changeId,
    nodeKey: key,
    kind: was.kind,
    action: 'recycle',
    beforeEventId: null,
    beforePublishedEventId: null,
    eventId: null,
  },
  key,
  kind: was.kind,
  name: nameOfDocument(was),
  node: undefined,
  doc: undefined,
  backTo: {
    parentKey: was.parentKey ? normaliseUuid(was.parentKey) : null,
    sortOrder: was.sortOrder,
  },
  wasInBin: false,
  staysDraft: false,
  remake: was,
  wentWith: { top, parentKey: was.parentKey ? normaliseUuid(was.parentKey) : null },
  onlyDraft: false,
  before: was.served,
  now: [],
  ...(was.limits ? { limits: was.limits } : {}),
})

/**
 * What the bin still holds below one that comes out of it (story 934), as the change kept each: it
 * is served again as it was. One of a change of an earlier release is a draft.
 */
async function comesOut(
  db: Db,
  documents: DocumentRepository,
  changeId: string,
  tops: ReadonlyArray<{ key: string; kind: ContentKind; node: NodeRow }>,
  kept: ReadonlyMap<string, BinnedWith>,
  own: ReadonlySet<string>,
  /** Those that go to the bin by themselves, by node, with what is below them. */
  apart: ReadonlySet<number>,
): Promise<{ pages: UndoPage[]; untold: Set<string> }> {
  const pages: UndoPage[] = []
  const untold = new Set<string>()
  const nodes = new NodeRepository(db)
  const languages = await new LanguageRepository(db).all()
  // A language removed since has nothing left to serve.
  const servedNow = (served: readonly ServedLanguage[]) =>
    served.filter(
      ({ culture }) => culture === null || languages.some((l) => sameIso(l.isoCode, culture)),
    )
  for (const top of tops) {
    const below = await nodes.below(top.node, [top.node.objectType as string])
    const keyOf = new Map([top.node, ...below].map((row) => [row.id, normaliseUuid(row.key)]))
    const inIt = [...below].sort((a, b) => a.level - b.level)
    const movedIn = new Set(
      inIt.flatMap(({ id, key, parentId }) => {
        const was = kept.get(normaliseUuid(key))
        return was && was.parentKey !== (keyOf.get(parentId) ?? null) ? [id] : []
      }),
    )
    const stays = stayingIn(inIt, apart, (id) => movedIn.has(id))
    const rows = below.filter(({ id }) => !stays.has(id))
    for (const some of inChunks(rows)) {
      const pagesAhead = new ReadAhead()
      pagesAhead.expect(
        'id',
        some.map((row) => row.id),
      )
      pagesAhead.expect(
        'key',
        some.map((row) => normaliseUuid(row.key)),
      )
      const reader = documents.ofKind(top.kind).reading({ pages: pagesAhead })
      for (const node of some) {
        const key = normaliseUuid(node.key)
        if (own.has(key)) continue
        const was = kept.get(key)
        const head = (await reader.eventMarkers(key))?.head ?? null
        const parentKey = keyOf.get(node.parentId) ?? null
        if (!was) untold.add(top.key)
        const moved = was && was.parentKey !== parentKey
        const page: UndoPage = {
          row: {
            id: 0,
            runId: changeId,
            nodeKey: key,
            kind: top.kind,
            action: 'recycle',
            beforeEventId: was ? was.head : head,
            beforePublishedEventId: was?.published ?? null,
            eventId: head,
          },
          key,
          kind: top.kind,
          name: node.text ?? key,
          node,
          doc: await reader.byKey(key),
          ...(moved ? { backTo: { parentKey: was.parentKey, sortOrder: was.sortOrder } } : {}),
          wasInBin: false,
          staysDraft: false,
          wentWith: { top: top.key, parentKey: moved ? was.parentKey : parentKey },
          onlyDraft: false,
          before: servedNow(was?.served ?? []),
          now: [],
          ...(was?.limits ? { limits: was.limits } : {}),
        }
        pages.push(page)
      }
    }
  }
  return { pages, untold }
}

/**
 * Story 1060: what went to the bin below one that comes out of it, and has been taken out of there
 * since: it is left where it is now, named to whoever may open it there.
 */
async function outSince(
  db: Db,
  principal: Principal,
  binned: ReadonlyMap<string, BinnedWith>,
  own: ReadonlySet<string>,
  tops: ReadonlyArray<{ key: string }>,
  coming: readonly UndoPage[],
): Promise<Left[]> {
  const back = new Set([...own, ...coming.map(({ key }) => key)])
  const below = topOfEach(binned, new Set(tops.map(({ key }) => key)))
  const nodes = await new NodeRepository(db, { mainOnly: true }).byKeys(
    [...below.keys()].filter((k) => !back.has(k)),
  )
  const open = await mayOpenAmong(
    db,
    principal,
    nodes.map((node) => normaliseUuid(node.key)),
  )
  const shown = [...nodes].sort((a, b) => a.level - b.level || a.sortOrder - b.sortOrder)
  return shown.flatMap((node) => {
    const key = normaliseUuid(node.key)
    if (!open.has(key)) return []
    return [{ key, name: node.text ?? key, why: node.trashed ? 'bin' : 'movedOut' } as const]
  })
}

const HOST_WHY = { taken: 'host', language: 'hostLanguage' } as const

/** Who may see each thing it brings back, and what is said of those less open than they were. */
async function sayLimits(db: Db, change: string, pages: UndoPage[], left: Left[]): Promise<void> {
  const coming = pages.filter((p) => p.row.action === 'recycle' && (p.backTo || p.wentWith))
  if (coming.length === 0) return
  const moved = pages.filter((p) => p.row.action === 'update' && p.backTo)
  const limits = await limitsBack(
    db,
    coming.map(({ key, kind, backTo, remake, limits, wentWith }) => ({
      key,
      kind,
      contentTypeKey: remake?.contentTypeKey,
      parentKey: (backTo ?? wentWith)?.parentKey ?? null,
      limits,
      madeAgain: remake !== undefined,
      below: wentWith !== undefined,
    })),
    {
      going: new Set(pages.filter((p) => goesAway(p) && !p.staysDraft).map((p) => p.key)),
      rules: new Map(pages.flatMap((p) => (p.access ? [[p.key, p.access.before]] : []))),
      moved: new Map(moved.map((p) => [p.key, p.backTo?.parentKey ?? null])),
      change,
    },
  )
  for (const page of coming) {
    page.back = limits.get(page.key)
    const { key, name, kind, back } = page
    if (back?.held === 'rule') left.push({ key, name, why: 'rule' })
    if (back?.held === 'unsure')
      left.push({ key, name, why: kind === 'media' ? 'unsureFile' : 'unsure' })
  }
  const hosts = coming.flatMap(({ key, remake, limits }) =>
    remake ? (limits?.domains ?? []).map((domain) => ({ key, domain })) : [],
  )
  const cannot = await new DomainRepository(db).cannotHave(hosts.map(({ domain }) => domain))
  for (const { key, domain } of hosts) {
    const why = cannot.get(domain)
    if (domain.name !== null && why) left.push({ key, name: domain.name, why: HOST_WHY[why] })
  }
}

/** Marks the pages that go back to the bin under the name they had there, and says so. */
async function markNames(
  documents: DocumentRepository,
  pages: readonly UndoPage[],
  left: Left[],
): Promise<void> {
  for (const page of pages) {
    const { key, kind, node, doc, row, wasInBin } = page
    if (!wasInBin || kind !== 'document' || row.action !== 'update' || !doc || node?.trashed)
      continue
    if (row.beforeEventId === null || row.beforeEventId === row.eventId) continue
    const before = await documents.atVersion(String(row.beforeEventId))
    const names = before && namesBack(before.document.variants, doc.variants)
    if (!names) continue
    page.names = names
    left.push({
      key,
      name: nameOfDocument({ key, variants: before.document.variants }),
      why: 'nameBack',
    })
  }
}

/** Reads a recorded change as what undoing it does, for the person who would. */
export async function readUndo(
  db: Db,
  change: Change,
  principal: Principal,
  holds: HoldsFile,
): Promise<ChangeUndo> {
  const all = await new ChangeRepository(db).itemsOf(change.id, { pages: true })
  // Story 544: a settings file carried whole to level another site is no edit to undo.
  const files = all.filter((i) => i.kind !== 'page' && i.kind !== LEVELLED && !versionAlone(i))
  const under = (prefix: string) =>
    new Map(
      all
        .filter((i) => i.path.startsWith(prefix))
        .map((i) => [normaliseUuid(i.path.slice(prefix.length)), i]),
    )
  const [places, rules, kept] = [PLACE_PREFIX, ACCESS_PREFIX, 'pages/'].map(under) as [
    Map<string, ChangeItem>,
    Map<string, ChangeItem>,
    Map<string, ChangeItem>,
    Map<string, ChangeItem>,
  ]
  const found = await new TransferRunRepository(db).changes(change.id)
  const { version, revision } = await currentSchemaState(db)
  const nodeState = { version, revision }
  // What a workspace made again under its key is not there in Main.
  const nodes = new NodeRepository(db, { mainOnly: true })
  const documents = new DocumentRepository(db, { nodeState, mainOnly: true })
  const access = new PublicAccessRepository(db)
  const { rows, again } = await leavingDown(db, change, found, all, (kind) =>
    KINDS.has(kind) ? documents.ofKind(kind as ContentKind) : undefined,
  )
  /** Where one in the bin goes back to: where the change found it, or else where the bin took it from. */
  const cameFrom = async (repo: DocumentRepository, key: string, was: RemovedTop | undefined) => {
    if (was && !was.isTrashed) return was.parentKey ? normaliseUuid(was.parentKey) : null
    return (await repo.originalParent(key)) ?? null
  }
  let pages: UndoPage[] = []
  const left: Left[] = []
  const asTheyWere = leftAsTheyWere(change.kind, found, all, again)
  const keptThere = new Set([...kept.keys(), ...belowIn(all).keys()])
  for (const row of rows) {
    if (!KINDS.has(row.kind) || row.action === 'skip') continue
    const kind = row.kind as ContentKind
    const key = normaliseUuid(row.nodeKey)
    const repo = documents.ofKind(kind)
    const node = await nodes.byKey(key)
    const doc = node ? await repo.byKey(key) : undefined
    const was = parsed<RemovedTop>(kept.get(key)?.before ?? null) ?? undefined
    const placeItem = places.get(key)
    const place = parsed<PagePlace>(placeItem?.before ?? null)
    const placed = parsed<PagePlace>(placeItem?.after ?? null)
    const moved =
      place !== null &&
      (place.parentKey !== placed?.parentKey ||
        (place.trashed === true) !== (placed?.trashed === true))
    // It went to the bin below something the change made, which stays there.
    const besideOthers =
      node?.trashed === true &&
      was !== undefined &&
      !was.isTrashed &&
      (await parentKeyOf(nodes, node)) !== (was.parentKey && normaliseUuid(was.parentKey))
    const goneFromBin = row.action === 'recycle' && !node && was?.isTrashed === true
    const wasInBin =
      row.action === 'unrecycle' ||
      (row.action === 'update' && moved && place?.trashed === true) ||
      goneFromBin
    const wasIn = goneFromBin ? was.parentKey : wasInBin && place?.trashed ? place.parentKey : null
    const inThere = wasIn ? await nodes.byKey(wasIn) : undefined
    // One at the top of the bin is in the bin's own node.
    const itself = wasIn != null && !(inThere && inThere.id <= 0)
    // One it took out of the bin goes back there by itself (story 935).
    const within =
      itself &&
      (inThere ? inThere.trashed : keptThere.has(normaliseUuid(wasIn))) &&
      (goneFromBin || placed?.trashed)
    if (itself && !within)
      left.push({ key, name: node?.text ?? (was ? nameOfDocument(was) : key), why: 'binAlone' })
    else if (within && node) left.push({ key, name: node.text ?? key, why: 'binWith' })
    const rule = rules.get(key)
    const changes = rule !== undefined && rule.before !== rule.after
    const ruleNow = changes && node ? JSON.stringify(await access.ruleOf(key)) : undefined
    const ruleLeft = ruleNow !== undefined && ruleNow !== (rule?.after ?? 'null')
    pages.push({
      row,
      key,
      kind,
      name: node?.text ?? (was ? nameOfDocument(was) : key),
      node,
      doc,
      ...(row.action === 'recycle' && (!node || inBinItself(node) || besideOthers)
        ? {
            backTo: {
              parentKey:
                (node ? await cameFrom(repo, key, was) : was?.isTrashed ? null : was?.parentKey) ??
                null,
              ...(was && !was.isTrashed ? { sortOrder: was.sortOrder } : {}),
            },
          }
        : row.action === 'update' && moved && !place?.trashed
          ? { backTo: { parentKey: place?.parentKey ?? null, sortOrder: place?.sortOrder } }
          : {}),
      wasInBin,
      ...(within ? { binnedIn: normaliseUuid(wasIn) } : {}),
      ...(asTheyWere.has(key) ? { asItWas: true as const } : {}),
      staysDraft: false,
      ...(row.action === 'recycle' && !node && was
        ? { remake: was.isTrashed ? { ...was, parentKey: null } : was }
        : {}),
      onlyDraft:
        row.action === 'recycle' && !node && was !== undefined && !was.live && hasNewerDraft(was),
      before:
        row.action === 'create'
          ? []
          : (row.servedBefore ??
            (row.beforePublishedEventId === null
              ? (was?.served ?? [])
              : [{ languageId: null, culture: null, eventId: row.beforePublishedEventId }])),
      now: node && !node.trashed ? ((await repo.eventMarkers(key))?.served ?? []) : [],
      ...(rule && changes && !ruleLeft
        ? { access: { before: parsed(rule.before), after: parsed(rule.after) } }
        : {}),
      ...(ruleLeft && row.action === 'update' && ruleNow !== (rule?.before ?? 'null')
        ? { accessLeft: true as const }
        : {}),
      ...(row.action === 'recycle' && was?.limits ? { limits: was.limits } : {}),
    })
  }
  const taken = await foldersTaken(db, rows, (key) => {
    const was = parsed<DocumentAggregate>(kept.get(key)?.before ?? null)
    return was
      ? { parentKey: was.parentKey, name: nameOfDocument(was), inBin: was.isTrashed }
      : undefined
  })
  const removed = belowIn(all)
  const tops = pages.flatMap(({ key, kind, remake }) =>
    remake ? [{ key, kind, was: remake as RemovedTop }] : [],
  )
  const own = new Set(pages.map((p) => p.key))
  const binned = binnedIn(all)
  const fromBin = pages.flatMap(({ key, kind, node, backTo }) =>
    node?.trashed && backTo ? [{ key, kind, node }] : [],
  )
  const apart = binnedApart(pages)
  const out = await comesOut(
    db,
    documents,
    change.id,
    fromBin,
    binned,
    own,
    new Set(pages.flatMap(({ key, node }) => (node && apart.has(key) ? [node.id] : []))),
  )
  for (const page of outermost(pages.filter(({ key }) => apart.has(key)))) sayApart(page, left)
  const below = await whatComesBack(
    db,
    principal,
    tops,
    removed,
    own,
    holds,
    new Set([...fromBin, ...out.pages, ...taken.filter((f) => !f.goes)].map(({ key }) => key)),
  )
  const { back } = below
  // Deleted since by hand, which kept nothing of what was below it: that is named.
  const wasBelow = topOfEach(binned, new Set(tops.map(({ key }) => key)))
  const standing = new Set(
    (await nodes.byKeys([...wasBelow.keys()])).map((n) => normaliseUuid(n.key)),
  )
  const lost = [...wasBelow].filter(([key]) => !standing.has(key) && !own.has(key))
  const lostTops = new Set(lost.map(([, top]) => top))
  left.push(...below.left.filter(({ key, why }) => why !== 'unknown' || !lostTops.has(key)))
  for (const [key] of lost)
    left.push({ key, name: binned.get(key)?.variants[0]?.name ?? key, why: 'deleted' })
  left.push(...(await outSince(db, principal, binned, own, [...tops, ...fromBin], out.pages)))
  for (const { key, name, kind } of pages)
    if (kind === 'document' && out.untold.has(key)) left.push({ key, name, why: 'drafts' })
  const without = new Set(
    left.flatMap(({ key, why }) => (why === 'file' || why === 'madeHere' ? [key] : [])),
  )
  pages = pages.filter((p) => !(p.remake && without.has(p.key)))
  const topOf = topOfEach(
    new Map([
      ...removed,
      ...out.pages.map(
        ({ key, wentWith }) => [key, { parentKey: wentWith?.parentKey ?? null }] as const,
      ),
    ]),
    new Set([...tops, ...fromBin].map(({ key }) => key)),
  )
  pages.push(...out.pages)
  pages.push(...back.map(({ key, was }) => wentWith(change.id, key, was, topOf.get(key) ?? null)))
  const byKey = new Map(pages.map((page) => [page.key, page]))
  const levels = new Map<string, number>()
  // One that goes back beneath what is made again comes after it, wherever it stands now.
  const level = (page: UndoPage): number => {
    const known = levels.get(page.key)
    if (known !== undefined) return known
    levels.set(page.key, page.node?.level ?? 1)
    const above = byKey.get((page.backTo ?? page.wentWith)?.parentKey ?? '')
    const at =
      above && (!page.node || page.wentWith || above.remake)
        ? level(above) + 1
        : (page.node?.level ?? 1)
    levels.set(page.key, at)
    return at
  }
  await markForGood(db, { pages, files })
  const goes = goneAgain(pages, await deletedFromBin(db, change))
  for (const page of pages) if (goes.has(page.key)) page.forGood = true
  // What was below one deleted from the bin was in there with it, and goes back there so.
  for (const page of pages) {
    const top = byKey.get(page.wentWith?.top ?? '')
    if (top?.wasInBin && top.remake) page.wasInBin = true
  }
  await markDrafts(db, { pages }, principal)
  // A folder it made stays with a draft in it.
  const drafts = pages.flatMap(({ staysDraft, node }) => (staysDraft && node ? [node.path] : []))
  const staying = new Map(taken.flatMap((f) => (f.stays && f.node ? [[f.node.id, f]] : [])))
  for (const { key, name } of staying.values()) left.push({ key, name, why: 'folderStays' })
  for (const { key, name, node, row } of pages)
    if (row.action === 'create' && node && !node.trashed && staying.has(node.parentId))
      left.push({ key, name, why: 'outOfFolder' })
  const folders = taken.filter(
    ({ made, stays, node }) =>
      !stays && (!made || !drafts.some((path) => path.split(',').includes(String(node?.id)))),
  )
  await sayLimits(db, change.id, pages, left)
  await markNames(documents, pages, left)
  for (const page of pages) {
    const { key, kind, name, node, row, backTo, wasInBin } = page
    if (!node?.trashed || row.action !== 'update' || backTo || wasInBin || page.asItWas) continue
    const stood = await documents.ofKind(kind).servedBeforeBin(key)
    if (servedApart(page.before, stood, (a, b) => a.eventId !== b?.eventId))
      left.push({ key, name, why: 'down' })
  }
  for (const { key, name, accessLeft } of pages)
    if (accessLeft) left.push({ key, name, why: 'ruleChanged' })
  const orders: ChangeUndo['orders'] = []
  for (const item of all) {
    if (!item.path.startsWith(ORDER_PREFIX) || !item.before || !item.after) continue
    const at = item.path.slice(ORDER_PREFIX.length)
    const under = at === 'root' ? null : normaliseUuid(at)
    orders.push({
      item,
      ...((await orderPlace(db, under)) ?? { kind: 'document', parentKey: under }),
      before: parsed<string[]>(item.before) ?? [],
      after: parsed<string[]>(item.after) ?? [],
    })
  }
  const undo: ChangeUndo = {
    change,
    nodeState,
    files,
    added: all
      .filter((i) => i.path.startsWith(LANGUAGE_ADDED_PREFIX))
      .map((i) => i.path.slice(LANGUAGE_ADDED_PREFIX.length)),
    pages: pages.sort((a, b) => level(a) - level(b)),
    folders,
    untouched: untouchedIn(change.kind, found, all, again),
    remadeFolders: new Set(
      rows.flatMap((row) =>
        row.kind === 'blueprint-folder' && row.action === 'recycle'
          ? [normaliseUuid(row.nodeKey)]
          : [],
      ),
    ),
    places: [...places.values()],
    orders,
    administratorsOnly:
      change.kind === 'replace' ||
      rows.some((r) => r.action !== 'skip' && !KINDS.has(r.kind) && !isFolderRow(r)),
    left,
    removed,
  }
  if (!cannotHold(undo)) await withoutTypeless(db, undo)
  return undo
}

/** What becomes of each thing in it, pages first. */
export function undoItems(undo: ChangeUndo, languages: ReadonlyMap<string, string>): UndoItem[] {
  const liveAgain = (page: UndoPage): string[] | undefined => {
    if (page.row.action !== 'update' || page.node?.trashed || !isChanged(page)) return undefined
    const now = new Set(liveOf(page.now).map((each) => each.languageId))
    const back = liveOf(page.before).filter((each) => !now.has(each.languageId))
    if (back.length === 0) return undefined
    return back.flatMap(({ culture }) => (culture ? [languages.get(culture) ?? culture] : []))
  }
  const counts = countsOf(undo.pages.flatMap((page) => page.wentWith?.top ?? []))
  return [
    ...undo.folders.map(
      ({ key, name, goes, blueprints }): UndoItem => ({
        kind: blueprints ? 'blueprint' : 'element',
        key,
        name,
        becomes: blueprints ? 'removed' : goes ? 'bin' : 'back',
      }),
    ),
    ...undo.pages.flatMap((page): UndoItem[] => {
      const { key, kind, name, node, row, remake } = page
      if (!node && !remake) return []
      const goes = row.action === 'create' || page.wasInBin
      if (goes && node?.trashed && !page.forGood) return []
      // Story 931: counted with the item it was below.
      if (page.wentWith?.top) return []
      const below = counts.get(key)
      const becomes =
        page.staysDraft || backAsDraft(page)
          ? 'unpublished'
          : goes
            ? kind === 'blueprint' || page.forGood
              ? 'removed'
              : 'bin'
            : 'back'
      const live = becomes === 'back' ? liveAgain(page) : undefined
      return [{ kind, key, name, ...(below ? { below } : {}), becomes, ...(live ? { live } : {}) }]
    }),
    ...undo.files.map(
      (file): UndoItem => ({
        kind: 'file',
        key: file.path,
        name: shownPath(file.path),
        becomes: file.before === null ? 'removed' : 'back',
      }),
    ),
  ]
}

/** The versions a page goes back through: what it served as a whole, then each older language. */
function versionsBefore(page: UndoPage): Array<{ eventId: number; cultures?: string[] }> {
  const live = liveOf(page.before)
  const draft = page.row.beforeEventId
  if (live.length === 0) return draft === null ? [] : [{ eventId: draft }]
  const whole = page.row.beforePublishedEventId ?? Math.max(...live.map((s) => s.eventId as number))
  const down = page.before.flatMap((s) => (s.eventId === null && s.culture ? [s.culture] : []))
  return [
    { eventId: whole },
    ...live.flatMap((s) =>
      s.culture && s.eventId !== whole
        ? [{ eventId: s.eventId as number, cultures: [s.culture] }]
        : [],
    ),
    // A language that was not live goes back to the draft it had.
    ...(draft !== null && draft !== whole && down.length > 0
      ? [{ eventId: draft, cultures: down }]
      : []),
  ]
}

/** The languages one list serves that the other does not serve the same of; undefined for none. */
function servedApart(
  one: readonly ServedLanguage[],
  other: readonly ServedLanguage[],
  apart: (mine: ServedLanguage, theirs: ServedLanguage | undefined) => boolean,
): { cultures: string[] | null } | null {
  const found = liveOf(one).filter((s) =>
    apart(
      s,
      liveOf(other).find((o) => o.languageId === s.languageId),
    ),
  )
  if (found.length === 0) return null
  const cultures = found.flatMap((s) => (s.culture ? [s.culture] : []))
  return { cultures: cultures.length > 0 ? cultures : null }
}

/**
 * What publishing the change did and what undoing it does, as a plan publishing's own checks
 * read (`mergeRefusals`, `coverageOf`), with where what is in the bin counts as standing.
 * `closed` where it holds something the person may not open, which refuses it; `hidden`
 * the nodes of what it names that they may not open, whatever else they may do to them.
 */
async function askedOf(
  db: Db,
  undo: ChangeUndo,
  principal: Principal,
): Promise<{
  plan: MergePlan
  chains: Map<number, string[]>
  closed: boolean
  hidden: Set<number>
}> {
  const nodes = new NodeRepository(db, { mainOnly: true })
  const documents = new DocumentRepository(db, { nodeState: undo.nodeState, mainOnly: true })
  const plan: MergePlan = { pages: [], pending: [], conflicts: [], findings: [] }
  const chains = new Map<number, string[]>()
  let closed = false
  const opens = (what: ContentKind, chain: string[]) => {
    const kind = asKind(what)
    return principal.isAdmin || !kind || mayOpenAt(principal, { kind, chain, trashed: false })
  }
  // A page deleted for good has no node: each is known here by an id no node has.
  const ids = new Map(
    undo.pages.map((page, at) => [page.key, page.node?.id ?? SystemNodes.Root - 1_000_000 - at]),
  )
  const idOf = async (key: string | null) =>
    key === null
      ? SystemNodes.Root
      : (ids.get(key) ?? (await nodes.byKey(key))?.id ?? SystemNodes.Root)
  const byKey = new Map(undo.pages.map((page) => [page.key, page]))
  const known = new Map<string, Promise<string[]>>()
  /** The keys from the top level to a page, one in the bin where it goes back to. */
  const chainTo = (key: string | null): Promise<string[]> => {
    if (key === null) return Promise.resolve([])
    const chain = known.get(key) ?? chainRead(key)
    known.set(key, chain)
    return chain
  }
  const chainRead = async (key: string): Promise<string[]> => {
    const page = byKey.get(key)
    const folder = undo.folders.find((f) => f.key === key)
    const node = page?.node ?? (await nodes.byKey(key))
    if (folder && (!node || node.trashed)) return [...(await chainTo(folder.parentKey)), key]
    const above =
      page?.backTo && (!node || node.trashed)
        ? page.backTo.parentKey
        : node
          ? await parentKeyOf(nodes, node)
          : (undo.removed.get(key)?.parentKey ?? null)
    return [...(await chainTo(above)), key]
  }

  for (const page of undo.pages) {
    const { row, key, kind, name, node } = page
    const doc = page.remake ?? page.doc
    if (!doc) continue
    const nodeId = ids.get(key) as number
    const backId = page.backTo ? await idOf(page.backTo.parentKey) : undefined
    if (!node || node.trashed) chains.set(nodeId, await chainTo(key))
    if ((page.remake || page.wentWith) && !opens(kind, chains.get(nodeId) ?? [])) {
      closed = true
      continue
    }
    const made = row.action === 'create' || page.remake !== undefined
    const cultures = new Set<string | null>()
    if (made) {
      for (const v of doc.variants) cultures.add(v.culture)
      for (const v of doc.values) cultures.add(v.culture)
    } else if (!page.wentWith || row.beforeEventId !== row.eventId)
      for (const { eventId, cultures: only } of [
        ...versionsBefore(page),
        ...(row.beforeEventId === null
          ? []
          : [{ eventId: row.beforeEventId, cultures: undefined }]),
      ]) {
        const back = await documents
          .ofKind(kind)
          .rollbackPlan(String(eventId), { exact: true, ...(only ? { cultures: only } : {}) })
        if (back?.shared) cultures.add(null)
        for (const culture of back?.cultures ?? []) cultures.add(culture)
      }
    const take: PageMergePlan['take'] = [...cultures].map((culture) => ({
      field: `@undo:${culture ?? ''}`,
      base: null,
      mine: null,
      theirs: null,
      value: { alias: '', culture, segment: null },
    }))
    if (page.access)
      take.push({
        field: '@access',
        base: page.access.before,
        mine: page.access.after ?? page.access.before,
        theirs: page.access.before,
      })
    const differs = (a: ServedLanguage, b: ServedLanguage | undefined) => a.eventId !== b?.eventId
    const gone = (_: ServedLanguage, b: ServedLanguage | undefined) => b === undefined
    const publishes = [
      servedApart(page.now, page.before, differs),
      servedApart(page.before, page.now, differs),
    ]
    // Going to the bin or coming out of it is a delete, not a taking down.
    const takesDown = made || row.action === 'recycle' || page.wasInBin
    const unpublishes = takesDown
      ? []
      : [servedApart(page.now, page.before, gone), servedApart(page.before, page.now, gone)]
    const both = (acts: Array<{ cultures: string[] | null } | null>) => {
      const some = acts.flatMap((a) => (a ? [a] : []))
      if (some.length === 0) return null
      const langs = [...new Set(some.flatMap((a) => a.cultures ?? []))]
      return { cultures: langs.length > 0 ? langs : null }
    }
    const publish = both(publishes)
    const unpublish = page.staysDraft
      ? { cultures: culturesOf(liveOf(page.now)) }
      : both(unpublishes)
    if (made || take.length > 0 || publish || unpublish)
      plan.pages.push({
        page: {
          kind,
          key,
          nodeId,
          made,
          level: node?.level ?? 1,
          contentTypeKey: doc.contentTypeKey,
          parentKey: page.backTo ? page.backTo.parentKey : doc.parentKey,
          sharedHead: null,
          baseEvent: null,
          fields: take,
          published: { base: null, mine: true, theirs: true, here: false, sharedEdited: false },
          cultures: [],
        },
        name,
        take,
        publish,
        unpublish,
        stays: null,
      })
    const waits = (does: 'move' | 'sort' | 'trash', targetParentId: number | null = null) =>
      plan.pending.push({
        pending: {
          objectKind: kind,
          key,
          nodeId,
          name,
          kind: does,
          targetParentId,
          sortOrder: null,
          baseParentId: null,
          baseSortOrder: null,
          baseEventId: null,
        },
      })
    if ((made && !page.staysDraft) || page.wasInBin || row.action === 'recycle') waits('trash')
    if (backId !== undefined) waits('move', backId)
    // It was moved to where it stands, which asked the same of there.
    if (node && !node.trashed && (page.wasInBin || page.backTo)) waits('move', node.parentId)
  }
  for (const [at, { key, name, node, blueprints }] of undo.folders.entries()) {
    const nodeId = node?.id ?? SystemNodes.Root - 2_000_000 - at
    chains.set(nodeId, await chainTo(key))
    plan.pending.push({
      pending: {
        objectKind: blueprints ? 'blueprint' : 'element',
        key,
        nodeId,
        name,
        kind: blueprints ? 'delete' : 'trash',
        targetParentId: null,
        sortOrder: null,
        baseParentId: null,
        baseSortOrder: null,
        baseEventId: null,
      },
    })
  }
  for (const { kind, before, after } of undo.orders)
    for (const node of await nodes.byKeys([...new Set([...before, ...after])])) {
      if (node.trashed) continue
      plan.pending.push({
        pending: {
          objectKind: kind,
          key: normaliseUuid(node.key),
          nodeId: node.id,
          name: node.text ?? node.key,
          kind: 'sort',
          targetParentId: null,
          sortOrder: null,
          baseParentId: null,
          baseSortOrder: null,
          baseEventId: null,
        },
      })
    }
  for (const { key, why } of undo.left) {
    const was = undo.removed.get(key)
    // What stands is said only to who may open it there.
    if (was && why !== 'again' && why !== 'bin' && !opens(was.kind, await chainTo(key)))
      closed = true
  }
  const asked = [
    ...plan.pages.map(({ page }) => page),
    ...plan.pending.map(({ pending }) => ({
      kind: pending.objectKind as ContentKind,
      nodeId: pending.nodeId,
    })),
  ]
  const standing = await chainsOf(
    db,
    asked.flatMap(({ nodeId }) => (chains.has(nodeId) ? [] : [nodeId])),
  )
  const hidden = new Set(
    asked.flatMap(({ kind, nodeId }) =>
      opens(kind as ContentKind, chains.get(nodeId) ?? standing.get(nodeId) ?? []) ? [] : [nodeId],
    ),
  )
  return { plan, chains, closed, hidden }
}

/** What the person lacks of what publishing the change, and undoing it, ask; and what covers it. */
export async function undoAsks(
  db: Db,
  undo: ChangeUndo,
  principal: Principal,
): Promise<{ refusals: string[]; coverage: WorkspaceCoverage }> {
  const { plan, chains, closed, hidden } = await askedOf(db, undo, principal)
  const lacking = (of: MergePlan) => mergeRefusals(db, principal, of, undefined, { chains })
  const all = principal.isAdmin ? [] : await lacking(plan)
  // What they lack is said by name only of what they may open.
  const named =
    all.length === 0 || hidden.size === 0
      ? all
      : await lacking({
          ...plan,
          pages: plan.pages.filter(({ page }) => !hidden.has(page.nodeId)),
          pending: plan.pending.filter(({ pending }) => !hidden.has(pending.nodeId)),
        })
  const unnamed = closed || all.some((each) => !named.includes(each))
  const refusals = principal.isAdmin
    ? []
    : [
        ...(unnamed ? ['It holds something you may not open.'] : []),
        ...named,
        ...fileRefusals(principal, Object.fromEntries(undo.files.map((f) => [f.path, true]))),
      ]
  return {
    refusals: [...new Set(refusals)],
    coverage: await coverageOf(db, plan, {
      chains,
      files: undo.files.map((f) => ({ path: f.path, base: f.after, now: f.before })),
    }),
  }
}

/** Whether it changes code, which a site whose code is locked keeps as it is. */
export const undoesCode = (undo: ChangeUndo): boolean =>
  undo.files.some((f) => CODE_FILE_AREAS.has(areaOfFile(f.path)))

/** Whether two texts of a definition say the same, as one written again may differ in its layout. */
const sameFile = (path: string, one: string | null, other: string | null): boolean =>
  sameButVersion(path, one, other) ||
  (isDefinitionKey(path) &&
    one !== null &&
    other !== null &&
    describeFileChange(path, one, other).length === 0)

/** What undoing it does beside what a run's revert does, for who may see what goes back (story 955). */
export const besideRevert = ({ pages }: ChangeUndo): NonNullable<RevertOptions['beside']> => ({
  madeAgain: new Set(pages.flatMap(({ key, remake }) => (remake ? [key] : []))),
  moved: new Map(
    pages.flatMap(({ key, row, backTo }) =>
      row.action === 'update' && backTo ? [[key, backTo.parentKey] as const] : [],
    ),
  ),
  files: true,
  toBin: new Set(pages.flatMap(({ key, wasInBin }) => (wasInBin ? [key] : []))),
})

/** What was changed again since, or stands where something goes back to. */
export async function undoInTheWay(
  db: Db,
  undo: ChangeUndo,
  schema: Pick<WorkspaceSchema, 'standsAt'> | undefined,
  mayOpen: (key: string) => Promise<boolean> = async () => false,
  /** Whether whoever asks may open an item, and so be told what of it is different. */
  opens: (key: string) => Promise<boolean> = async () => false,
): Promise<{
  rows: InTheWay[]
  files: string[]
  changes: string[]
  moved: InTheWay[]
  /** Those with a later version of their own, which it would take away. */
  edited: InTheWay[]
  says: string[]
  /** What is said where every later change in the way is undone already. */
  undone: string[]
}> {
  const changes = new ChangeRepository(db)
  const nodes = new NodeRepository(db, { mainOnly: true })
  const documents = new DocumentRepository(db, { nodeState: undo.nodeState, mainOnly: true })
  const { id } = undo.change
  const rows: InTheWay[] = []
  const names = new Map<string, string | null>()
  const nameOf = async (changeId: string) => {
    if (!names.has(changeId)) names.set(changeId, (await changes.byId(changeId))?.name ?? null)
    return names.get(changeId) ?? null
  }
  const files: Array<{ path: string; changeId: string }> = []
  for (const later of await changes.laterTouching(id, sameFile)) {
    // Story 927: before 0.116.0 each publish of a type kept the version it raised as a change.
    const raisedAlone =
      later.path === SITE_SETTINGS_FILE &&
      (await changes.itemsOf(later.changeId))
        .filter((i) => i.path === SITE_SETTINGS_FILE)
        .every(versionAlone)
    if (!raisedAlone) files.push(later)
  }
  // Story 895: a file that is not as the change left it, where no later change says why.
  const unsaid: InTheWay[] = []
  for (const { path, after } of undo.files) {
    if (files.some((f) => f.path === path)) continue
    const now = await schema?.standsAt(path, db)
    if (!now || now.text === after || sameFile(path, after, now.text)) continue
    const changeId = await changes.lastLeaving(path, now.text, id)
    if (changeId) files.push({ path, changeId })
    else unsaid.push({ key: path, name: shownPath(path), by: null })
  }
  const pagesOf = (kind: string) =>
    KINDS.has(kind) ? documents.ofKind(kind as ContentKind) : undefined
  const touching = await laterRuns(db, id, pagesOf)
  for (const key of undo.untouched) touching.delete(key)
  const later = new Set([...touching.values()].flatMap((runs) => [...runs]))
  const since: Array<Later & { called: string | null }> = []
  for (const { path, changeId } of files)
    since.push({
      key: path,
      name: shownPath(path),
      change: changeId,
      called: await nameOf(changeId),
    })
  for (const { key, name } of [...undo.folders, ...undo.pages])
    for (const change of touching.get(key) ?? [])
      since.push({ key, name, change, called: await nameOf(change) })
  const undos = await new ChangeSourceRepository(db).undos(
    [...new Set(since.map(({ change }) => change))].map((id) => ({ id })),
  )
  const { undone: back, standing } = undoneSince(
    since,
    new Map([...undos].flatMap(([change, { undoneBy }]) => (undoneBy ? [[change, undoneBy]] : []))),
  )
  const undone: string[] = []
  for (const { key, name } of back) {
    const told = touching.has(key) && (await opens(key))
    undone.push(
      ...cannotBeReverted(name, told ? await differsSince(db, id, key, pagesOf) : ['text']),
    )
  }
  const settled = new Set(since.map(({ change }) => change))
  for (const { key, name, change, called } of back.length > 0 ? since : standing) {
    rows.push({ key, name, by: called })
    settled.delete(change)
  }
  const known = new Set(rows.map((r) => r.key))
  const says: string[] = []
  const edited: InTheWay[] = []
  const { outstanding } = await checkRevert(db, id, { mayOpen, beside: besideRevert(undo) })
  for (const finding of outstanding) {
    if (finding.code === 'later-run') continue
    if (finding.kind !== 'person') says.push(finding.message)
    // `heldUp` says that one, naming what it goes back into where that may be told.
    else if (finding.code !== 'parent-in-bin' && !known.has(normaliseUuid(finding.subjectKey)))
      edited.push({ key: normaliseUuid(finding.subjectKey), name: finding.subjectName, by: null })
  }

  const moved: InTheWay[] = [...unsaid]
  const own = new Set(undo.pages.map((p) => p.key))
  const comingBack = new Set([
    ...undo.pages.filter((p) => p.row.action === 'recycle').map((p) => p.key),
    ...undo.folders.filter((f) => !f.goes).map((f) => f.key),
    ...undo.remadeFolders,
  ])
  const goingBack = new Set(undo.folders.flatMap((f) => (f.goes && f.node ? [f.node.id] : [])))
  const wentOut = ({ node }: { node: NodeRow | undefined }) =>
    node !== undefined && !node.trashed && !goingBack.has(node.parentId)
  // What a Library folder holds goes back to the bin with it, unless somebody has moved it out.
  const movedOut = await movedSince(
    db,
    goingBack.size === 0
      ? []
      : [
          ...undo.pages.filter((page) => page.row.action === 'unrecycle' && wentOut(page)),
          ...undo.folders.filter((folder) => folder.goes && !folder.made && wentOut(folder)),
        ].map(({ key }) => key),
    undo.change.finishedAt ?? undo.change.startedAt,
    ['Move'],
  )
  const movesBack = new Set(undo.pages.flatMap((p) => (p.backTo && p.node ? [p.node.id] : [])))
  /** Whether what an item goes back into is outside it, or is once the undo has moved what is between. */
  const goesFirst = (node: NodeRow, parent: NodeRow) => {
    const above = parent.path.split(',').map(Number)
    const at = above.indexOf(node.id)
    return at < 0 || above.slice(at + 1).some((id) => movesBack.has(id))
  }
  /** Whether something is below what came out of the bin that didn't come with it. */
  const holdsMore = async (key: string, node: NodeRow | undefined): Promise<boolean> => {
    const item = undo.places.find((i) => i.path === `${PLACE_PREFIX}${key}`)
    if (!item || !node) return false
    const along = new Set(parsed<PagePlace>(item.before)?.along)
    const kinds = [node.objectType as string, ObjectTypes.Element]
    const below = await nodes.descendants(node, kinds)
    return below.some((d) => !own.has(normaliseUuid(d.key)) && !along.has(normaliseUuid(d.key)))
  }
  const stands = async (page: UndoPage): Promise<boolean> => {
    const { row, node, backTo } = page
    if (movedOut.has(page.key)) return false
    if (row.action === 'unrecycle') {
      // In the bin again below something else, it can't go back there by itself (story 1060).
      const into = node?.trashed && node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
      if (into && !own.has(normaliseUuid(into.key)) && page.binnedIn !== normaliseUuid(into.key))
        if (!goingBack.has(into.id)) return false
      return !(await holdsMore(page.key, node))
    }
    if (row.action === 'create') return true
    if (row.action === 'update') {
      if (!node) return false
      const item = undo.places.find((i) => i.path === `${PLACE_PREFIX}${page.key}`)
      const after = parsed<PagePlace>(item?.after ?? null)
      // One whose place it didn't change was in the bin all along: a later binning is a later change.
      const was = parsed<PagePlace>(item?.before ?? null)
      const moved = was?.parentKey !== after?.parentKey || was?.trashed !== after?.trashed
      if (after && moved && node.trashed !== (after.trashed === true)) return false
      if (after && !node.trashed && (await parentKeyOf(nodes, node)) !== after.parentKey)
        return false
      if (page.wasInBin && (await holdsMore(page.key, node))) return false
    }
    if (row.action === 'recycle' && node && !node.trashed) return false
    if (row.action === 'recycle' && !node && !page.remake) return false
    if (node && backTo?.parentKey && !comingBack.has(backTo.parentKey)) {
      const parent = await nodes.byKey(backTo.parentKey)
      if (parent && !parent.trashed && !goesFirst(node, parent)) return false
    }
    return true
  }
  /** Why something can't go back into what it was in, where that is gone or in the bin (story 1023). */
  const heldUp = async (name: string, into: string | null | undefined): Promise<void> => {
    if (!into || comingBack.has(into)) return
    const parent = await nodes.byKey(into)
    if (parent && !parent.trashed) return
    const shown = parent && (await mayOpen?.(into)) ? `"${parent.text ?? into}"` : 'something'
    says.push(
      parent
        ? `"${name}" goes back into ${shown}, which is in the recycle bin. Take that out first.`
        : `"${name}" goes back into something that has been deleted. Revert that deletion first.`,
    )
  }
  for (const folder of undo.folders)
    if (
      !folderStands(folder) ||
      movedOut.has(folder.key) ||
      (await holdsMore(folder.key, folder.node))
    )
      moved.push({ key: folder.key, name: folder.name, by: null })
    else if (!folder.goes) await heldUp(folder.name, folder.parentKey)
  for (const page of undo.pages)
    if (!page.wentWith && !(await stands(page)))
      moved.push({ key: page.key, name: page.name, by: null })
    else if (page.node || !page.wentWith) await heldUp(page.name, page.backTo?.parentKey)
  // Story 1015: what came out of the bin with something and was moved out of it since is not binned with it.
  for (const { path, before } of undo.places) {
    const along = parsed<PagePlace>(before)?.along ?? []
    const top = along.length > 0 ? await nodes.byKey(path.slice(PLACE_PREFIX.length)) : undefined
    if (!top || top.trashed) continue
    for (const node of await nodes.byKeys(along))
      if (!node.trashed && !node.path.split(',').includes(String(top.id)))
        moved.push({ key: normaliseUuid(node.key), name: node.text ?? '', by: null })
  }
  for (const { kind, parentKey, after } of undo.orders) {
    const now = await documents.ofKind(kind).childOrder(parentKey)
    const [here, held] = [new Set(now), new Set(after)]
    if (now.filter((key) => held.has(key)).join() === after.filter((key) => here.has(key)).join())
      continue
    const parent = parentKey ? await nodes.byKey(parentKey) : undefined
    moved.push({ key: parentKey ?? 'root', name: parent?.text ?? 'The top level', by: null })
  }
  for (const row of [...moved, ...edited]) if (!rows.some((r) => r.key === row.key)) rows.push(row)
  return {
    rows: rows.filter(
      (row, at) => rows.findIndex((r) => r.key === row.key && r.by === row.by) === at,
    ),
    files: [...new Set(files.map((f) => f.path))],
    changes: [...new Set([...files.map((f) => f.changeId), ...later])].filter(
      (change) => !settled.has(change),
    ),
    moved,
    edited,
    says,
    undone,
  }
}

/** The text and names of the first of its versions, where it has more than one kept. */
const firstOf = ({ versions = [] }: { versions?: KeptVersion[] }) => {
  const [first] = versions
  return first?.values && first.variants && versions.length > 1
    ? { values: first.values, variants: first.variants }
    : {}
}

/** The files an undo brings back with the media it makes again, those of earlier versions too. */
export const filesBack = (undo: Pick<ChangeUndo, 'pages'>): Set<string> =>
  new Set(
    undo.pages.flatMap(({ kind, remake }) =>
      kind === 'media' && remake
        ? [remake, ...(remake.versions ?? [])].flatMap(({ values = [] }) =>
            mediaFiles(values).map(({ src }) => src),
          )
        : [],
    ),
  )

const saveOf = (doc: DocumentAggregate) => ({
  key: doc.key,
  contentTypeKey: doc.contentTypeKey,
  parentKey: doc.parentKey,
  values: doc.values,
  variants: doc.variants.map((v) => ({ culture: v.culture, segment: v.segment, name: v.name })),
})

const culturesOf = (served: readonly ServedLanguage[]): string[] | null => {
  const cultures = served.flatMap((s) => (s.culture ? [s.culture] : []))
  return cultures.length > 0 ? cultures : null
}

/** Puts pages back at their own places among those beside them, where that is known. */
async function placeBack(documents: DocumentRepository, pages: readonly UndoPage[]): Promise<void> {
  const beneath = Map.groupBy(
    pages.filter((p) => p.backTo && p.backTo.sortOrder !== undefined),
    (p) => `${p.kind}:${p.backTo?.parentKey ?? ''}`,
  )
  for (const beside of beneath.values()) {
    const { kind, backTo } = beside[0] as UndoPage
    await sortedBack(
      documents.ofKind(kind),
      backTo?.parentKey ?? null,
      beside.map((p) => ({ key: p.key, sortOrder: p.backTo?.sortOrder as number })),
    )
  }
}

/**
 * In a workspace: puts what goes back where it stood, an order given only where it would not be.
 * What it moves there shows none of its places until it is published, so the rest give way to it.
 */
async function backInPlace(own: DocumentRepository, pages: readonly UndoPage[]): Promise<void> {
  const again = pages.filter(
    (p) => p.backTo?.sortOrder !== undefined && !goesAway(p) && isOrdered(p.kind),
  )
  for (const beside of Map.groupBy(
    again,
    (p) => `${p.kind}:${p.backTo?.parentKey ?? ''}`,
  ).values()) {
    const { kind, backTo } = beside[0] as UndoPage
    const repo = own.ofKind(kind)
    const parentKey = backTo?.parentKey ?? null
    const at = new Map(beside.map((p) => [p.key, p.backTo?.sortOrder as number]))
    const items = await repo.everyChild(parentKey, { inBin: true })
    const rows = await repo.nodes.byKeys(items.map((item) => item.key))
    const moving = await repo.waitingToMove(rows.map((row) => row.id))
    const away = new Set(
      rows.flatMap((row) => (moving.has(row.id) ? [normaliseUuid(row.key)] : [])),
    )
    const movedIn = beside.flatMap((p) =>
      p.remake ? [] : [{ key: p.key, sortOrder: p.backTo?.sortOrder as number }],
    )
    const made = beside.length > movedIn.length
    const now = items.filter(
      (item) =>
        !away.has(normaliseUuid(item.key)) &&
        !movedIn.some((one) => one.key === normaliseUuid(item.key)),
    )
    const order = givingWay<{ key: string; sortOrder: number }>([...now, ...movedIn], at)
    for (const { item, sortOrder } of order ?? [])
      if (movedIn.includes(item) && sortOrder !== item.sortOrder)
        await repo.move(item.key, parentKey, { keepNames: true, accessChecked: true, sortOrder })
    if (order) {
      const others = order.filter(({ item }) => !movedIn.includes(item))
      await repo.sort(
        parentKey,
        others
          // Main's stay in no order of the workspace's but where they give way.
          .filter(({ item, sortOrder }) => made || sortOrder !== item.sortOrder)
          .map(({ item, sortOrder }) => ({ key: item.key, sortOrder })),
        { exact: true },
      )
      continue
    }
    if (!made) continue
    const placeOf = (item: (typeof now)[number]) =>
      at.get(normaliseUuid(item.key)) ?? item.sortOrder
    const wanted = [...now].sort((a, b) => placeOf(a) - placeOf(b))
    // Those below one made again are all the workspace's own: nothing of Main's is put in an order.
    if (now.some((item) => !at.has(normaliseUuid(item.key)))) {
      // By number, as media folders are listed before files whatever theirs are.
      const standing = [...now].sort((a, b) => a.sortOrder - b.sortOrder)
      if (wanted.every((item, n) => item === standing[n])) continue
    }
    await repo.sort(
      parentKey,
      wanted.map((item) => ({ key: item.key, sortOrder: placeOf(item) })),
      { exact: true },
    )
  }
}

/**
 * Puts a parent's children in the order they had, those still beneath it, in the places they hold:
 * what was put among them since stays where it is (story 1133).
 */
async function sortBack(
  repo: DocumentRepository,
  parentKey: string | null,
  before: readonly string[],
): Promise<void> {
  const here = new Map(
    (await repo.placedChildren(parentKey, { inBin: true })).map((row) => [
      normaliseUuid(row.key),
      row,
    ]),
  )
  const back = before.flatMap((key) => here.get(key) ?? [])
  if (back.length === 0) return
  const moving = await repo.waitingToMove(back.map(({ id }) => id))
  const moved = new Set(back.flatMap(({ id, key }) => (moving.has(id) ? [key] : [])))
  const places = inTheirPlaces(back, back)
  for (const { key, sortOrder } of places)
    if (moved.has(key))
      await repo.move(key, parentKey, { keepNames: true, accessChecked: true, sortOrder })
  await repo.sort(
    parentKey,
    places.filter(({ key }) => !moved.has(key)),
    { exact: true },
  )
}

/**
 * Where its pages stood, in Main: `out` before their content goes back, as one in the bin is
 * published nowhere, and the rest after. Answers what the undo's own change records of it.
 */
export function placesBack(tx: Db, undo: ChangeUndo) {
  /** On the schema as it stands then: undoing a change to a type moves it on. */
  const pagesNow = async () => {
    const { version, revision } = await currentSchemaState(tx)
    return new DocumentRepository(tx, { nodeState: { version, revision } })
  }
  const items: ChangeItemInput[] = []
  const record = ({ path, before, after }: ChangeItem) =>
    items.push({ path, kind: 'page', class: 'none', before: after, after: before })
  const recordPlace = ({ key, node }: UndoPage) => {
    const item = undo.places.find((i) => i.path === `${PLACE_PREFIX}${key}`)
    if (!item) return
    // Its number too, which a change keeps of where it was alone, so undoing this has it (story 1070).
    const left = parsed<PagePlace>(item.after)
    const at = left && !left.trashed && node && !node.trashed ? { sortOrder: node.sortOrder } : {}
    record({ ...item, after: left ? JSON.stringify({ ...left, ...at }) : item.after })
  }
  const move = async (documents: DocumentRepository, page: UndoPage) => {
    const moved = await documents.ofKind(page.kind).move(page.key, page.backTo?.parentKey ?? null, {
      keepNames: true,
      accessChecked: true,
      typesLater: true,
    })
    if (moved !== 'moved') throw new UndoRefused(cannotGoBack(page))
  }
  // What the page goes back beneath is itself back first (stories 931 and 934).
  const back = new Set(undo.pages.flatMap((p) => (p.row.action === 'recycle' ? [p.key] : [])))
  const waits = new Set(
    undo.pages.filter((p) => p.row.action === 'update' && back.has(p.backTo?.parentKey ?? '')),
  )
  return {
    async out(): Promise<void> {
      const documents = await pagesNow()
      for (const page of undo.pages) {
        if (page.row.action !== 'update' || !page.backTo || waits.has(page)) continue
        await move(documents, page)
        recordPlace(page)
      }
    },
    async rest(runId: string): Promise<ChangeItemInput[]> {
      // What each page made again would do for itself is done once for them all (story 931).
      const documents = (await pagesNow()).reading({
        settled: new ReadAhead(),
        transaction: new PagesInHand(),
      })
      const nodes = new NodeRepository(tx)
      const again: UndoPage[] = []
      await foldersRemade(tx, undo.folders, runId)
      for (const page of undo.pages) {
        const repo = documents.ofKind(page.kind)
        if (page.wasInBin && page.row.action === 'update') {
          const node = await nodes.byKey(page.key)
          if (node) items.push(...binnedItems(await binnedBelow(tx, repo, node)))
          await repo.moveToRecycleBin(page.key, { accessChecked: true })
          recordPlace(page)
        }
        if (waits.has(page)) {
          await move(documents, page)
          recordPlace(page)
          continue
        }
        if (page.row.action !== 'recycle' || !page.backTo) continue
        if (page.remake) {
          const live = backAsDraft(page) ? [] : liveOf(page.before)
          const newer = live.length > 0 ? page.remake.live : undefined
          await repo.make({ ...saveOf(newer ?? page.remake), ...firstOf(page.remake) })
          if (live.length > 0)
            await repo.publish(page.key, culturesOf(live), { beneathUnpublished: true })
          if (newer) await repo.update(saveOf(page.remake), { answer: false })
          again.push(page)
          continue
        }
        const node = await nodes.byKey(page.key)
        if (node && (node.trashed || (await parentKeyOf(nodes, node)) !== page.backTo.parentKey))
          await move(documents, page)
      }
      await placeBack(documents, undo.pages)
      for (const { item, kind, parentKey, before } of undo.orders) {
        await sortBack(documents.ofKind(kind), parentKey, before)
        record(item)
      }
      await documents.finishPages()
      // Once all that was below each is there, to go with it.
      const settled = await pagesNow()
      for (const { kind, remake } of again)
        if (remake?.versions)
          await settled.ofKind(kind).versionsBack(saveOf(remake), remake.versions)
      for (const { key, kind, wentWith } of again.filter((page) => page.wasInBin)) {
        if (wentWith) continue
        await settled.ofKind(kind).moveToRecycleBin(key, { accessChecked: true })
      }
      await foldersBackInBin(tx, undo.folders)
      for (const { key, kind, binnedIn } of undo.pages)
        if (binnedIn) await settled.ofKind(kind).backInBin(key, binnedIn)
      const out = undo.pages.filter((page) => page.wentWith && !page.remake)
      const kinds = Map.groupBy(out, ({ kind }) => kind)
      for (const [kind, pages] of kinds)
        await servedAgain(
          (await pagesNow()).ofKind(kind),
          pages.map((page) => ({
            ...page.row,
            servedBefore: backAsDraft(page) ? [] : page.before,
          })),
        )
      // Once every page a rule may name is there.
      await putLimits(tx, [
        ...undo.pages.flatMap(({ key, back, remake }) => (back && !remake ? [{ key, back }] : [])),
        ...again.map(({ key, back = {}, limits }) => ({ key, back, limits })),
      ])
      for (const { key, back } of again)
        if (back?.access)
          items.push({
            path: `${ACCESS_PREFIX}${key}`,
            kind: 'page',
            class: 'none',
            before: JSON.stringify(null),
            after: JSON.stringify(back.access),
          })
      const pages = new ReadAhead()
      const back = [...out, ...again]
      pages.expect(
        'key',
        back.map((page) => page.key),
      )
      const written = (await pagesNow()).reading({ pages })
      const made: Array<Omit<TransferChange, 'id'>> = []
      for (const { key, kind, remake, row } of back)
        made.push({
          runId,
          nodeKey: key,
          kind,
          action: remake ? 'create' : 'unrecycle',
          beforeEventId: remake ? null : row.eventId,
          beforePublishedEventId: null,
          eventId: (await written.ofKind(kind).eventMarkers(key))?.head ?? null,
        })
      await new TransferRunRepository(tx).recordAll(made)
      return items
    },
  }
}

/** The undo cannot be held in a workspace, and why. */
export class UndoRefused extends Error {}

/** What does not go back as it was. */
export interface NotBack {
  name: string
  what: 'draft'
}

/**
 * What undoing it, in Main or in a workspace, does not put back.
 */
export async function notBackOf(
  db: Db,
  undo: ChangeUndo,
  inWorkspace: boolean,
): Promise<NotBack[]> {
  return inWorkspace
    ? (await losingDrafts(db, undo)).map(({ name }) => ({ name, what: 'draft' }))
    : []
}

/** The pages whose draft beside what was live is only among their versions after it. */
async function losingDrafts(db: Db, undo: ChangeUndo): Promise<UndoPage[]> {
  const documents = new DocumentRepository(db, { nodeState: undo.nodeState })
  const out: UndoPage[] = []
  for (const page of undo.pages)
    if (await losesDraft(documents.ofKind(page.kind), page)) out.push(page)
  return out
}

/**
 * The languages undoing it brings back that Main has not got, so what was in them is gone (story
 * 888). Apart from `notBack`, whose words an older command line looks up (story 900).
 */
export async function languagesEmptied(
  db: Db,
  { files }: Pick<ChangeUndo, 'files'>,
): Promise<SchemaLanguage[]> {
  const file = files.find((f) => f.path === WORKSPACE_LANGUAGES)
  if (!file?.before) return []
  const read = (text: string | null) =>
    (text === null ? undefined : languagesIn(WORKSPACE_LANGUAGES, text)) ?? []
  const after = read(file.after)
  const here = await new LanguageRepository(db).all()
  return read(file.before).filter(
    ({ iso }) =>
      !after.some((l) => sameIso(l.iso, iso)) && !here.some((l) => sameIso(l.isoCode, iso)),
  )
}

/** The pages it leaves as drafts. */
export const draftsLeft = (undo: ChangeUndo): Array<{ key: string; name: string }> =>
  undo.pages.flatMap(({ staysDraft, onlyDraft, key, name }) =>
    staysDraft || onlyDraft ? [{ key, name }] : [],
  )

/** Whether what the change wrote to a page is not what stood before it. */
const isChanged = (page: UndoPage): boolean =>
  !page.asItWas &&
  (page.row.beforeEventId !== page.row.eventId || !sameValue(liveOf(page.before), liveOf(page.now)))

const goesAway = (page: UndoPage): boolean => page.row.action === 'create' || page.wasInBin

/**
 * Whether a page had a draft on top of its live version, which a workspace does not hold: read
 * from its versions, so it is known before the undo is made.
 */
async function losesDraft(documents: DocumentRepository, page: UndoPage): Promise<boolean> {
  const draft = page.row.beforeEventId
  if (page.remake)
    return page.remake.live !== undefined && liveOf(page.before).length > 0 && !backAsDraft(page)
  if (goesAway(page) || draft === null || !isChanged(page)) return false
  if (liveOf(page.before).length === 0) return false
  const [whole, ...parts] = versionsBefore(page)
  if (!whole || whole.eventId === draft) return false
  const apart = async (against: number, cultures?: string[]) => {
    const plan = await documents.rollbackPlan(String(draft), {
      exact: true,
      against,
      ...(cultures ? { cultures } : {}),
    })
    return { shared: plan?.shared === true, cultures: plan?.cultures ?? [] }
  }
  const own = new Set(parts.flatMap((p) => p.cultures ?? []))
  const { shared, cultures } = await apart(whole.eventId)
  if (shared || cultures.some((c) => !own.has(c))) return true
  for (const part of parts)
    if (part.eventId !== draft && (await apart(part.eventId, part.cultures)).cultures.length > 0)
      return true
  return false
}

/** What the change that undoes one is called. */
export const undoName = ({ name }: { name: string | null }): string =>
  `Revert of ${name ?? 'a change'}`

const BACK_IN_BIN = 'All it does is put things back in the recycle bin.'
const WHOLE_SITE = 'This replaced the whole site, so only an administrator can revert it.'

/** Whether all it does is put things back within the recycle bin. */
export const onlyBackInBin = ({ pages, files, folders, orders }: ChangeUndo): boolean =>
  files.length + folders.length + orders.length === 0 && onlyWithinBin(pages)

/** Whether a folder the change deleted is in the recycle bin still, which a change takes it out of. */
const fromBin = ({ goes, node }: UndoFolder): boolean => !goes && node?.trashed === true

/** Why it can't be a change to publish, for the first thing in it that no workspace holds. */
export function cannotHold(undo: ChangeUndo): string | undefined {
  for (const { path, before } of undo.files) {
    if (unfiledAt(path)) return unfiledNotBack(fileName(before, path))
    const why = changeFileProblem(path)
    if (why) return `${shownPath(path)} ${why}.`
  }
  if (undo.change.kind === 'replace') return WHOLE_SITE
  if (undo.folders.some((folder) => !folder.made && !fromBin(folder)))
    return 'The Library’s folders are the site’s, and are changed in Main.'
  if (undo.remadeFolders.size > 0)
    return 'Blueprint folders belong to the whole site. Change them in Main.'
  return onlyBackInBin(undo) ? BACK_IN_BIN : undefined
}

/**
 * Puts everything the change touched, as it was before it, in a workspace: `into`, one the caller
 * opened, or one opened here. Where this fails with one of the caller's, the caller takes it away.
 */
export async function undoInWorkspace(
  db: Db,
  undo: ChangeUndo,
  principal: Principal,
  schema: WorkspaceSchema | undefined,
  { into }: { into?: Workspace } = {},
): Promise<{ key: string; name: string; notBack: NotBack[] }> {
  const why = cannotHold(undo)
  if (why) throw new UndoRefused(why)
  const workspaces = new WorkspaceRepository(db)
  const store = new WorkspaceFileRepository(db)
  const opened =
    into ??
    (await openToFill(db, (on) =>
      on.open({ name: undoName(undo.change).slice(0, 255), ownerKey: principal.id }),
    ))
  const losing = await losingDrafts(db, undo)
  const notBack = losing.map(({ name }) => ({ name, what: 'draft' as const }))
  try {
    if (!into) await schema?.snapshot(opened.id)
    for (const file of undo.files) {
      await store.rebase(opened.id, file.path, file.after, file.after)
      const before =
        file.path === WORKSPACE_LANGUAGES
          ? (await languagesPutBack(db, file, undo.added)).text
          : file.before
      const loses = isDefinitionKey(file.path) ? 'breaking' : file.class
      await store.write(opened.id, file.path, before, loses)
    }
    for (const [path, text] of await groupsWithout(db, undo, schema))
      await store.write(opened.id, path, text, 'none')
    const own = new DocumentRepository(db, { nodeState: undo.nodeState }).inWorkspace(opened.id)
    const going = undo.pages.filter((p) => goesAway(p) && !p.staysDraft)
    for (const page of takenAway(going, undo.places)) {
      if (!page.node || (page.node.trashed && !page.forGood)) continue
      const repo = own.ofKind(page.kind)
      if (page.names) await repo.rename(page.key, page.names, { publishName: false })
      if (page.kind === 'blueprint' || page.forGood)
        await repo.delete(page.key, { accessChecked: true })
      else await repo.moveToRecycleBin(page.key, { accessChecked: true })
    }
    // Story 1293: the folders it made, outermost first, as they were made.
    for (const { node, made, blueprints } of [...undo.folders].reverse())
      if (made && node && !node.trashed)
        await workspaces.binsFolder(opened.id, node, blueprints ? 'delete' : 'trash')
    if (undo.files.some((f) => isDefinitionKey(f.path)))
      await schema?.build(
        { id: opened.id, key: opened.key },
        db,
        going.map((p) => p.key),
      )
    // Story 1273: a folder first, then what is in it; one in another there comes out with it.
    const binned = new Map(undo.folders.filter(fromBin).map((f) => [f.node?.id, f]))
    for (const { node, parentKey } of binned.values())
      if (node && !binned.has(node.parentId))
        await workspaces.restoresFolder(opened.id, node, parentKey)
    const media = new MediaAccessRepository(db, { workspace: opened.id })
    for (const page of parentsBackFirst(undo.pages)) {
      if (goesAway(page)) continue
      await pageBack(own.ofKind(page.kind), page)
      if (page.back?.access) await own.setWorkspaceAccess(page.key, page.back.access)
      if (page.back?.media) await putMediaLimits(media, page.key, page.back.media)
      await reached('staging:part-written')
    }
    // Once what they are in is out of the bin, and what was moved into them is out of them.
    const apart = binnedApart(undo.pages)
    for (const page of takenAway(
      going.filter(({ key }) => apart.has(key)),
      undo.places,
    ))
      await own.ofKind(page.kind).moveToRecycleBin(page.key, { accessChecked: true })
    for (const page of undo.pages) {
      if (!page.staysDraft) continue
      const repo = own.ofKind(page.kind)
      await repo.unpublish(page.key, null)
      if (page.kind !== 'document') continue
      // A page that comes back has its name again, so this one takes a free one.
      const { names } = await repo.namesArriving([
        {
          key: page.key,
          parentKey: page.doc?.parentKey ?? null,
          names: await repo.names(page.key),
        },
      ])
      const free = names.get(page.key)
      if (free) await repo.rename(page.key, free)
    }
    await backInPlace(own, undo.pages)
    for (const { kind, parentKey, before } of undo.orders)
      await sortBack(own.ofKind(kind), parentKey, before)
    const items = await new ChangeRepository(db).itemsOf(undo.change.id, { pages: true })
    const undone = await new ContentAppliedRepository(db).before(undo.change.id, items)
    await new ChangeSourceRepository(db).staged(
      opened.id,
      `${UNDO_SOURCE}${undo.change.id}`,
      JSON.stringify({
        undone,
        ...givenBack(undo.pages),
        binned: await binnedAgain(db, undo, principal),
        drafts: losing.flatMap(({ key, remake }) => (remake ? [] : [key])),
      }),
    )
    return { key: opened.key, name: opened.name, notBack }
  } catch (error) {
    const problems =
      error instanceof DefinitionsRefused
        ? await problemsTold(db, principal, error, opened.id)
        : undefined
    if (!into) {
      await store.discard(opened.id)
      await workspaces.discard(opened.id, principal.id, { quiet: true })
    }
    if (problems) throw new UndoRefused(new DefinitionsRefused(problems).message)
    if (error instanceof InvalidParentError || error instanceof WorkspaceRefusedError)
      throw new UndoRefused(error.message)
    throw error
  }
}

/**
 * What an undo deletes, in the order it does: what was in the recycle bin by itself first, as it
 * goes back there so, then the rest, each but what goes with something above it. Pure.
 */
export function takenAway<P extends Pick<UndoPage, 'key' | 'kind' | 'forGood' | 'node'>>(
  pages: readonly P[],
  places: ReadonlyArray<Pick<ChangeItem, 'path' | 'before'>>,
): P[] {
  const alone = new Set(
    places.flatMap(({ path, before }) => {
      const place = parsed<PagePlace>(before)
      return place?.trashed && place.parentKey === null ? [path.slice(PLACE_PREFIX.length)] : []
    }),
  )
  const wasAlone = ({ key, forGood }: P) => !forGood && alone.has(key)
  const byId = new Map(pages.flatMap((page) => (page.node ? [[page.node.id, page] as const] : [])))
  const goesAlong = (page: P) =>
    page.node?.path.split(',').some((id) => {
      const above = byId.get(Number(id))
      return above !== undefined && above !== page && (!page.forGood || above.forGood === true)
    }) === true
  return [...pages.filter(wasAlone), ...pages.filter((p) => !wasAlone(p) && !goesAlong(p))]
}

/** The user groups' files that name a language it takes out, without it (story 900). */
async function groupsWithout(
  db: Db,
  { files, added }: ChangeUndo,
  schema: WorkspaceSchema | undefined,
): Promise<Array<[string, string | null]>> {
  if (added.length === 0) return []
  const { writes = {} } = (await schema?.undone(db, files, added)) ?? {}
  return Object.entries(writes).filter(([path]) => !files.some((file) => file.path === path))
}

/** Whether it was deleted from the recycle bin and goes back there, as the undo is published. */
export const backInBin = (page: Pick<UndoPage, 'wasInBin' | 'remake'>): boolean =>
  page.wasInBin && page.remake !== undefined

/** What the undo's publish puts back in the recycle bin itself, each with what that asks. */
async function binnedAgain(db: Db, undo: ChangeUndo, principal: Principal): Promise<BinBack[]> {
  const pages = undo.pages.filter(backInBin)
  if (pages.length === 0) return []
  const { plan, chains } = await askedOf(db, undo, principal)
  const nodeOf = new Map(plan.pending.map(({ pending }) => [pending.key, pending.nodeId]))
  const fieldsOf = new Map(plan.pages.map(({ page, take }) => [page.key, take]))
  return pages.map((page) => ({
    key: page.key,
    kind: page.kind,
    name: page.name,
    chain: chains.get(nodeOf.get(page.key) ?? 0) ?? [],
    cultures: (fieldsOf.get(page.key) ?? []).flatMap(({ value }) => value?.culture ?? []),
    files: [...filesBack({ pages: [page] })],
  }))
}

/** Leaves out what would go back in the bin with a type the site hasn't got, and what was in it. */
export async function withoutTypeless(db: Db, undo: ChangeUndo): Promise<void> {
  const brought = typesTaken(
    undo.files.map((file) => ({ ...file, before: file.after, after: file.before })),
  )
  const gone = new Set<string>()
  // Each comes after what it is in.
  for (const { key, name, kind, remake, wentWith } of undo.pages.filter(backInBin)) {
    const type = normaliseUuid((remake as DocumentAggregate).contentTypeKey)
    const types = new ContentTypeRepository(db, { kind: kind === 'media' ? 'media' : 'document' })
    const under = gone.has(wentWith?.parentKey ?? '')
    if (!under && (brought.has(type) || (await types.byKey(type)))) continue
    gone.add(key)
    undo.left.push({ key, name, why: under ? 'under' : 'binType' })
  }
  if (gone.size > 0) undo.pages = undo.pages.filter(({ key }) => !gone.has(key))
}

/** The drafts something it makes again had beside what was live, oldest first, as versions. Pure. */
function draftsUnder(page: Pick<UndoPage, 'kind' | 'remake' | 'back' | 'before' | 'onlyDraft'>) {
  const { remake } = page
  if (!remake?.live || liveOf(page.before).length === 0 || backAsDraft(page)) return []
  return [...(remake.drafts ?? []), remake].map(({ values, variants }): KeptVersion => {
    const at = Math.max(...variants.map(({ updateDate }) => new Date(updateDate).getTime()))
    return { at: new Date(at).toISOString(), by: null, kind: 'save', keep: false, values, variants }
  })
}

/** What each thing it makes again had that no workspace holds, for its publish to give back. Pure. */
export const givenBack = (
  pages: ReadonlyArray<
    Pick<UndoPage, 'key' | 'kind' | 'remake' | 'limits' | 'back' | 'before' | 'onlyDraft'>
  >,
): Omit<GivenBack, 'binned' | 'drafts'> => ({
  hosts: pages.flatMap(({ key, remake, limits }) =>
    remake && limits?.domains?.length ? [{ key, domains: limits.domains }] : [],
  ),
  rules: pages.flatMap(({ key, back }) => (back?.access ? [{ key, access: back.access }] : [])),
  versions: pages.flatMap((page) => {
    const { key, remake } = page
    const earlier = remake?.versions?.slice(0, -1) ?? draftsUnder(page)
    return earlier.length > 0 ? [{ key, versions: earlier }] : []
  }),
})

/** Each after what it goes back beneath, which may be coming out of the bin (story 1024). */
function parentsBackFirst(pages: readonly UndoPage[]): UndoPage[] {
  const byKey = new Map(pages.map((page) => [page.key, page]))
  const depthOf = (page: UndoPage): number => {
    let depth = 0
    for (let at: UndoPage | undefined = page; at && depth <= pages.length; depth++)
      at = byKey.get((at.backTo ?? at.wentWith)?.parentKey ?? '')
    return depth
  }
  const depths = new Map(pages.map((page) => [page, depthOf(page)]))
  return [...pages].sort((a, b) => (depths.get(a) ?? 0) - (depths.get(b) ?? 0))
}

const cannotGoBack = ({ name }: UndoPage) =>
  `"${name}" can’t go back to where it was. Move it by hand, then revert the rest.`

/** One page as it was, in the workspace: live, a draft on top of that is not held. */
async function pageBack(own: DocumentRepository, page: UndoPage): Promise<void> {
  const { key, backTo, remake } = page
  const live = backAsDraft(page) ? [] : liveOf(page.before)
  if (remake) {
    await own.make(saveOf((live.length > 0 ? remake.live : undefined) ?? remake))
    const down = page.before.flatMap((s) => (s.eventId === null && s.culture ? [s.culture] : []))
    if (live.length === 0) await own.arrivesDown(key)
    else if (down.length > 0) await own.arrivesDown(key, down)
    return
  }
  if (backTo) {
    const moved = await own.move(key, backTo.parentKey, {
      keepNames: true,
      accessChecked: true,
      sortOrder: backTo.sortOrder,
    })
    if (moved !== 'moved') throw new UndoRefused(cannotGoBack(page))
  }
  const bring = async (eventId: number, cultures?: string[]) => {
    const scope = { exact: true, ...(cultures ? { cultures } : {}) }
    const plan = await own.rollbackPlan(String(eventId), scope)
    if (plan && (plan.shared || plan.cultures.length > 0))
      await own.rollback(String(eventId), { scope })
  }
  if (isChanged(page)) {
    for (const { eventId, cultures } of versionsBefore(page)) await bring(eventId, cultures)
    // Still in the recycle bin, it isn't live: what it is in may have come out with it.
    if (page.node && (await own.placeOf(page.node)).binned) return
    const still = new Set(live.map((s) => s.languageId))
    const extra = liveOf(page.now).filter((s) => !still.has(s.languageId))
    if (live.length > 0) await own.bringBack(key, culturesOf(live), { beneathUnpublished: true })
    if (extra.length > 0) await own.unpublish(key, live.length > 0 ? culturesOf(extra) : null)
  }
  if (page.access) await own.setWorkspaceAccess(key, page.access.before)
}
