/**
 * Documents, versions and publishing on the append-only value model.
 *
 * A value never changes in place: every change appends a `property_value` row
 * tagged with the event that wrote it and the schema state the writer was at.
 * `content_version` rows are events (save | publish | rollback | migrate).
 * Publish is an event and a pointer, not a copy; rollback appends the old
 * values under a new event. See docs/data-model.md.
 */

import {
  BLOCK_EDITORS,
  blockTypeKeys,
  blockValueProblems,
  COMMERCE_PRODUCTS_EDITOR,
  type DocumentAggregate,
  type DocumentTreeItem,
  type DocumentValidationError,
  type DocumentValue,
  type DocumentVariant,
  type DocumentVersionSummary,
  fileAddress,
  fileIconFor,
  variesByCulture as flagVariesByCulture,
  variesByEnvironment as flagVariesByEnvironment,
  hasGridWithin,
  isEmptyValue,
  isFileType,
  isNamed,
  isRecast,
  MEDIA_FILE_PROPERTIES,
  type MediaItemAccess,
  type MediaLanguages,
  type MediaSaved,
  type MediaTypeLanguages,
  mediaFiles,
  mediaLanguagesOf,
  normaliseUuid,
  ObjectTypes,
  type Page,
  parseMediaPolicy,
  propertyMessages,
  type RestoreNote,
  type RestoreNotes,
  type RollbackPlan,
  STORAGE_COLUMN,
  SYSTEM_MEDIA_TYPE_KEYS,
  SystemNodes,
  sameBlocks,
  sameValue,
  threeWay,
  toEditorValue,
  URL_NAME_ALIAS,
  type ValidatedElementType,
  type ValueStorageTypeName,
  type VariantState,
  variationFlags,
  withAreasSettled,
  withBlocksExposed,
  withSharedFieldsNamed,
} from '@crombolo/core'
import { keyMade, withBeforehand } from '../beforehand.ts'
import { blocksVaryByLanguage, restoreBlockLanguage } from '../block-languages.ts'
import {
  allPlaces,
  asPlaced,
  type LeftBelow,
  leftBelow,
  movedInto,
  placeMade,
  placesWithMovedIn,
  putBackInOrder,
} from '../child-order.ts'
import { appendCacheInstruction, appendCacheInstructions } from '../cluster.ts'
import { AnswerOutdatedError, shownAs } from '../conflict-shown.ts'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { HeldWrites, heldWritesOf, holdingWrites } from '../held-writes.ts'
import { refuseIdInUse } from '../id-in-use.ts'
import { type KeptBases, keptBasesOf, keptFor } from '../kept-bases.ts'
import { holdsValue, rowsAsTypesAre, sameStored, writtenRows } from '../language-carry.ts'
import { type LockId, Locks } from '../locks.ts'
import { type NodePlace, nodePlaces, pagesBelow } from '../node-places.ts'
import {
  type Arrival,
  freeNames,
  type Named,
  NamesThere,
  type NameTaken,
  nameIn,
  namesOnArrival,
  namesTaken,
  type PageBelow,
  uniqueName,
} from '../page-names.ts'
import { isPending } from '../pending.ts'
import { type Insertable, type Selectable, sql } from '../query.ts'
import { grouped, inChunks, PagesInHand, ReadAhead, type SharedReads } from '../read-ahead.ts'
import {
  assertNodeMayWrite,
  BASELINE_NODE_STATE,
  type NodeSchemaState,
  type SchemaStateRow,
  visibleStateIdFor,
} from '../schema-state.ts'
import { queueForSearch } from '../search.ts'
import { recordSearchRemovals, searchesOutsideDatabase } from '../search-providers.ts'
import type { CoreTables } from '../tables.gen.ts'
import { TREE_GROUP_FOLDER, TREE_GROUP_ITEM } from '../tree-groups.ts'
import { nodeSlices } from '../tree-invariants.ts'
import { fromStorage, toStorage } from '../value-columns.ts'
import { assertOpen } from '../workspace-open.ts'
import { AccessPageError, inTheWay } from './access-pages.ts'
import { binnedFrom } from './binned-from.ts'
import { assertOutOfBin, whyNotOutOfBin } from './binned-types.ts'
import { childrenByParent, inPlacedOrder } from './branch-here.ts'
import { propertyAliasOf } from './content-types.ts'
import { keepBelowInBin } from './deleted-from-bin.ts'
import { languagesDown } from './languages-down.ts'
import { putOwnMediaLimits } from './limits-opened.ts'
import {
  answerForFiles,
  fileOwners,
  MediaAccessRepository,
  recordFiles,
  recordNodeFiles,
} from './media-access.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { type PageAccess, PublicAccessRepository, storedAccess } from './public-access.ts'
import { type ConvertValue, keptInMain, NotKeptInMain, readInWorkspace } from './recast-fields.ts'
import { mediaLimitsOfCopy, pageRuleOfCopy } from './rule-of-copy.ts'
import type { PageMarkers, ServedLanguage } from './served-before.ts'
import { workedIn } from './workspace-activity.ts'
import { WorkspaceFileRepository } from './workspace-files.ts'
import { goneIn } from './workspace-gone.ts'
import {
  holdsOwn,
  keepFromBin,
  keepFromDelete,
  markTrashed,
  putBackMade,
} from './workspace-lost-places.ts'
import { placeInMain, placesIn, type WorkspacePlace } from './workspace-places.ts'
import { WorkspaceRefusedError } from './workspace-refused.ts'
import { intoMains, settleTwins } from './workspace-twins.ts'
import { draftOver, WorkspaceRepository } from './workspaces.ts'

export type EventKind = 'save' | 'publish' | 'rollback' | 'migrate'

interface PropertyTypeRow {
  id: number
  /** Main's property it is the workspace's copy of. */
  standsFor?: number
  alias: string
  name: string
  variesByCulture: boolean
  variesByEnvironment: boolean
  storage: ValueStorageTypeName
  editorAlias: string
  /** The data type's configuration, for converters that depend on it. */
  config: Record<string, unknown>
  mandatory: boolean
  mandatoryMessage: string | null
  regEx: string | null
  regExMessage: string | null
  /** Not yet live on this node: editable, never validated, never rendered. */
  pending: boolean
}

/** A property's variation flags but for language, which its values are read across. */
const withoutCulture = (flags: unknown) => Number(flags) & ~variationFlags(true, false)

interface LanguageRow {
  id: number
  isoCode: string
  name: string
  isDefault: boolean
  isMandatory: boolean
}

const languageOptions = (languages: readonly LanguageRow[]) => ({
  languageIds: languages.map((l) => l.id),
  defaultLanguageId: languages.find((l) => l.isDefault)?.id,
})

/** Story 887: an item's languages, those it is live in, and those the site requires. */
export interface ItemLanguages {
  has: string[]
  live: string[]
  mandatory: string[]
}

export interface CurrentValue {
  rowId: number
  eventId: number
  schemaStateId: number
  alias: string
  culture: string | null
  segment: string | null
  /** The environment it overrides the shared value for (story 387). */
  environment?: string | null
  value: unknown
}

export interface MigratedValue {
  alias: string
  culture: string | null
  segment: string | null
  environment?: string | null
  value: unknown
  /** The event to file the value under; defaults to the row it supersedes. */
  eventId?: number
  /** The storage column to write, when the value is in a new editor's format ahead of the cut-over. */
  storage?: ValueStorageTypeName
}

interface PublishedCulture {
  languageId: number
  isoCode: string
  eventId: number
  name: string
}

/** Story 592: a page's history, as `history` reads it. */
export interface PageHistory {
  key: string
  name: string
  /** Whether it varies by language, so its history is shown per language. */
  varies: boolean
  /** The version served: the page's, and each language's by its code. */
  live: { page: string | null; cultures: Record<string, string> }
  /** Oldest first. */
  versions: Array<
    DocumentVersionSummary & {
      changes: Array<{ alias: string; culture: string | null }>
      /** The languages it published or brought back. */
      cultures: string[]
    }
  >
  /** Saves cleanup removed, as it recorded them. */
  records: Array<{
    versionId: string
    kind: EventKind
    versionDate: Date
    userKey: string | null
    changes: Array<{ alias: string; culture: string | null }>
  }>
}

/** Story 592: what a rollback brings back: everything, some languages, or chosen properties. */
export interface RollbackScope {
  /** Only these languages' values and names; what every language shares is left as it is. */
  cultures?: readonly string[]
  /** Only these properties, each in one language or, with null, shared; `@name` is the name. */
  properties?: ReadonlyArray<{ alias: string; culture: string | null }>
  /**
   * Everything exactly as it was, as undoing a change puts it: a property added since is
   * emptied, and one removed since has its value back.
   */
  exact?: boolean
  /** Files the site no longer holds: a value naming one is not brought back (story 846). */
  gone?: readonly string[]
  /** Measured against this version, as though the page stood at it, rather than as it stands. */
  against?: number
}

/** What deleting one version for good came to. */
export type VersionDeleted =
  | { status: 'deleted'; key: string }
  | { status: 'notFound' }
  | { status: 'current' }
  /** Open workspaces started from it, by name. */
  | { status: 'held'; workspaces: string[] }

interface ValueRow {
  eventId: number
  id: number
  propertyTypeId: number
  languageId: number | null
  segment: string | null
  /** The environment it overrides the shared value for, or null for the shared value (story 387). */
  environment: string | null
  raw: unknown
}

interface MainVersion {
  id: number
  kind: string | null
  userId: number | null
  versionDate: unknown
  date: number
  /** The draft, or what is published. */
  shown: boolean
  /** Left by cleanup, whatever its age. */
  pinned: boolean
}

/** `answer: false` for a write whose result is not used: the item is not read back. */
export interface WriteAnswer {
  answer?: boolean
}

export interface SaveDocumentInput {
  key: string
  contentTypeKey: string
  /** Taken and not kept (story 498): a page is drawn by its type's template. */
  componentKey?: string | null
  parentKey: string | null
  values: DocumentValue[]
  variants: Array<{ culture: string | null; segment: string | null; name: string }>
  userId?: number
  /** The revision the values were based on; a different one refuses the save (story 172). */
  expectedRevision?: string
  /** A value for a property its type retired is kept on it, as a merge accepted; ignored otherwise. */
  keepRetired?: boolean
  /** Story 909: and those sent for these properties, which its type no longer has at all. */
  keptOn?: readonly number[]
  kept?: readonly KeptValue[]
  /** Its names as given, a sibling's or not: a change's, or a file's, or settled already (story 739). */
  keepNames?: boolean
  /** What a save leaves as it is: these languages' values, and the shared ones (story 581). */
  keeps?: MediaSaved['keeps']
  /** Story 1010: what a new one is a copy of, a blueprint too: who may see that may see it. */
  copyOf?: string
}

/** How a removal or a restore is made. */
export interface RemovalOptions {
  /** Story 816: `assertAccess` was asked of all that goes or comes back with it. */
  accessChecked?: boolean
  /** Story 931: `keepDeleted` was asked of it, before its rule was dropped. */
  kept?: boolean
}

/** What an item served, by its versions, and its latest one. */
export interface ServedAgain {
  key: string
  head: number | null
  published: number | null
  served: readonly ServedLanguage[]
}

/** How a page moved or restored is named where it goes (story 739). */
export interface PlacedOptions
  extends Pick<SaveDocumentInput, 'keepNames' | 'userId'>,
    RemovalOptions {
  /** Whether a name it takes there is published with it, where it is live as it stands. */
  publishName?: boolean
  /** Story 833: in a workspace, its place among the pages there, taken as it is published. */
  sortOrder?: number | undefined
  /** Out of the bin though its type is deleted: whoever asks brings the type back after, and asks `assertTypesBack`, or asked first. */
  typesLater?: boolean | undefined
}

/** A published document plus the values of its published version. */
export interface PublishedNodeRow {
  id: number
  key: string
  parentId: number
  level: number
  path: string
  sortOrder: number
  name: string
  contentTypeAlias: string
  createDate: Date
  updateDate: Date
  cultures: string[]
  /** Each published culture's name, as it was published. */
  names: Record<string, string>
  values: DocumentValue[]
}

/**
 * What a repository holds. Media, members and blueprints are stored exactly as
 * documents are (node, content, versions, values); they differ in object type,
 * recycle bin, and in never being published.
 */
export type ContentKind = 'document' | 'media' | 'member' | 'blueprint' | 'element'

const KINDS: Record<
  ContentKind,
  {
    objectType: string
    recycleBin: number | undefined
    container: string | undefined
    lock: LockId
    /** What an item of this kind made in a workspace is (stories 375, 390); none, never made in one. */
    workspaceObjectType?: string
  }
> = {
  document: {
    objectType: ObjectTypes.Document,
    recycleBin: SystemNodes.ContentRecycleBin,
    container: undefined,
    lock: Locks.ContentTree,
    workspaceObjectType: ObjectTypes.WorkspaceDocument,
  },
  media: {
    objectType: ObjectTypes.Media,
    recycleBin: SystemNodes.MediaRecycleBin,
    container: undefined,
    lock: Locks.MediaTree,
    workspaceObjectType: ObjectTypes.WorkspaceMedia,
  },
  // Members are a flat list at the tree root: no bin to trash them into, and
  // no folders to gather them in.
  member: {
    objectType: ObjectTypes.Member,
    recycleBin: undefined,
    container: undefined,
    lock: Locks.MemberTree,
  },
  blueprint: {
    objectType: ObjectTypes.DocumentBlueprint,
    recycleBin: undefined,
    container: ObjectTypes.DocumentBlueprintContainer,
    lock: Locks.ContentTree,
    workspaceObjectType: ObjectTypes.WorkspaceDocumentBlueprint,
  },
  // Umbraco 18's Elements: publishable content with no URL, gathered in folders
  // and trashed into a bin of its own at -22, as its Constants.System says.
  element: {
    objectType: ObjectTypes.Element,
    recycleBin: SystemNodes.ElementRecycleBin,
    container: ObjectTypes.ElementContainer,
    lock: Locks.ContentTree,
    workspaceObjectType: ObjectTypes.WorkspaceElement,
  },
}

/**
 * A step every save runs on its values before they are stored, knowing each
 * property's editor: where uploaded files are placed and file facts filled in.
 */
export type ValueIntake = (
  values: readonly DocumentValue[],
  propertyTypes: ReadonlyArray<{ alias: string; editorAlias: string }>,
  /** The item and the version being written, where a save knows them. */
  item?: { key: string; version: number },
) => Promise<DocumentValue[]>

export interface DocumentRepositoryOptions {
  /** The environment whose own values rendering shows (story 387); the repository keeps every one. */
  environment?: string
  /** The schema state this process runs at; writes are refused if the database is ahead. */
  nodeState?: NodeSchemaState
  /** Stamped on the cache instructions this repository appends. */
  nodeId?: string
  kind?: ContentKind
  valueIntake?: ValueIntake
  /**
   * Set when the caller already holds the content-tree lock, so the writes
   * below must not take it again.
   *
   * Neither lock manager survives re-entry: the SQLite one is a promise queue
   * that would wait on itself for ever, and the Postgres one acquires inside
   * its own `transaction`. Transactions *do* nest — both implementations join
   * an enclosing one — so this flag is only ever about the lock.
   *
   * It exists for an operation that spans many documents and has to be atomic
   * across all of them, like importing a content bundle: one lock and one
   * transaction for the run, rather than one of each per node.
   */
  inTreeLock?: boolean
  /** The workspace it reads and writes in (story 375); absent, Main. */
  workspace?: number
  /** A key only a workspace holds is not here (story 1016). */
  mainOnly?: boolean
  /** What a job going through many pages reads through (story 607); absent, each read is its own. */
  reads?: SharedReads
  /** Where each name a page could not have is noted (story 739). */
  taken?: NameTaken[]
}

/** Thrown when a publish is refused by a business rule rather than failing. */
export class PublishBlockedError extends Error {
  /** The properties that stopped it, when it was their values (story 298). */
  readonly errors: DocumentValidationError[]

  constructor(message: string, errors: DocumentValidationError[] = []) {
    super(message)
    this.errors = errors
  }
}

/** Why an item can't go into another. */
export type NotInto = 'holds-none' | 'below-itself' | 'in-bin'

/** What is said of putting an item in another of a kind gathered in folders. */
export const HOLDS_NONE: { readonly [kind in ContentKind]?: string } = {
  element: 'A Library item can’t hold another. Choose a folder.',
  blueprint: 'A blueprint can’t hold another. Choose a folder.',
}

/** The parent named for a new item is gone, holds none, or is in the recycle bin. */
export class InvalidParentError extends Error {}

/**
 * One field of a page as a merge compares it (story 380): a value by
 * `alias|culture|segment`, `@name` or `@name:<iso>`, `@template` (a key), or `@access`,
 * who may see it (story 460): a rule, or `null` for none.
 * `undefined` is "not there".
 */
export interface MergeField {
  field: string
  base: unknown
  mine: unknown
  theirs: unknown
  /** Which value it is, when the field is a value. */
  value?: {
    alias: string
    culture: string | null
    segment: string | null
    environment?: string | null
  }
  /** Story 909: the property it is on, where the workspace's type or Main's has it not. */
  property?: MergeProperty
}

/**
 * A page as it stood when it was deleted: `live` is what visitors had, where its draft was newer,
 * and `wasLive` what they had last of one that was down, where that differs (story 1075).
 */
export type RemovedItem = DocumentAggregate & {
  live?: DocumentAggregate
  wasLive?: Pick<DocumentAggregate, 'values' | 'variants'>
  /** The drafts before its own that changes found or left since it was last published. */
  drafts?: Array<Pick<DocumentAggregate, 'values' | 'variants'>>
}

/** Story 1075: how many drafts written since a page was last published are named, the newest. */
export const DRAFTS_NAMED = 10

/** A version as it is kept of an item deleted for good; the newest says no text, being the item's. */
export interface KeptVersion {
  at: string
  by: string | null
  kind: EventKind
  keep: boolean
  /** The time of the version it was a rollback to. */
  from?: string
  values?: DocumentValue[]
  variants?: DocumentVariant[]
}

/** Says whose and from when each of a node's versions after one is, in their order. */
async function versionsAsTheyWere(
  db: Db,
  nodeId: number,
  after: number,
  versions: readonly KeptVersion[],
): Promise<void> {
  const people = new Map<string, number>()
  for (const some of inChunks(new Set(versions.flatMap(({ by }) => by ?? []))))
    for (const row of await db.q
      .selectFrom('user_account')
      .select(['id', 'key'])
      .where('key', 'in', some)
      .execute())
      people.set(normaliseUuid(String(row.key)), Number(row.id))
  const made = await db.q
    .selectFrom('content_version')
    .select('id')
    .where('node_id', '=', nodeId)
    .where('workspace_id', 'is', null)
    .where('id', '>', after)
    .orderBy('id')
    .execute()
  for (const [n, { at, by, kind, keep, from }] of versions.entries()) {
    const id = made[n]?.id
    if (id === undefined) continue
    await db.q
      .updateTable('content_version')
      .set({
        version_date: DbDate.toDb(new Date(at)),
        user_id: (by && people.get(normaliseUuid(by))) || null,
        kind,
        prevent_cleanup: db.dialect.boolValue(keep) as boolean,
        rolled_back_to: from ? DbDate.toDb(new Date(from)) : null,
      })
      .where('id', '=', id)
      .execute()
  }
}

/** Whether what is live is older than the draft, in any language. */
export const hasNewerDraft = (doc: Pick<DocumentAggregate, 'variants'>): boolean =>
  doc.variants.some((v) => v.state === 'PublishedPendingChanges')

/** Story 926: the drafts in Main newer than what is live, among these, each as `node.version`. */
export async function newerDrafts(db: Db, nodeIds: readonly number[]): Promise<string[]> {
  const yes = db.dialect.boolValue(true) as boolean
  const out: string[] = []
  for (const some of inChunks(nodeIds))
    for (const row of await db.q
      .selectFrom('document as d')
      .innerJoin('content_version as v', 'v.node_id', 'd.node_id')
      .select((eb) => ['d.node_id', eb.fn.max('v.id').as('id')])
      .where('d.node_id', 'in', some)
      .where('d.published', '=', yes)
      .where('d.edited', '=', yes)
      .where('v.workspace_id', 'is', null)
      .groupBy('d.node_id')
      .execute())
      out.push(`${row.node_id}.${row.id}`)
  return out.sort()
}

export interface MergeProperty {
  id: number
  name: string
  /** The type it is a property of: the page's, or one that type is composed of. */
  type: string
  /** Whether the page's type has it in Main now, and in the workspace. */
  inMain: boolean
  live: boolean
  /** Story 922: how its value is stored, where another property of its name is the type's now. */
  beside?: ValueStorageTypeName
}

/** Story 922: a value kept on a property whose name is another's on its type now. */
export interface KeptValue extends DocumentValue {
  property: number
  storage: ValueStorageTypeName
}

/** A page a workspace changed or made, as its merge reads it. */
export interface WorkspacePageMerge {
  /** Pages, media or Library items (story 390). */
  kind: ContentKind
  key: string
  nodeId: number
  made: boolean
  /**
   * Story 436: Main's node under the same key, when the workspace made its own copy of
   * an item Main has since: it merges as a change to Main's from a blank start.
   */
  twinNodeId?: number
  /** Something of another kind has its key in Main, so it can't be published (story 1007). */
  idInUse?: true
  /** Story 1010: the rule one made here was copied with. */
  ruleCopied?: PageAccess
  level: number
  contentTypeKey: string
  parentKey: string | null
  /** Main's latest event now, and the one the workspace began from. */
  sharedHead: number | null
  baseEvent: number | null
  /** Story 907: fields left unanswered when another was, whose base is older than `baseEvent`. */
  kept?: string[]
  fields: MergeField[]
  /**
   * Published state for the page, and per language: as begun, in the workspace, in
   * Main now. `here` says the workspace published its own version, of the page or in the
   * language, which a merge publishes; `sharedEdited` says Main has changes it has not published.
   */
  published: {
    base: boolean | null
    mine: boolean
    theirs: boolean
    here: boolean
    sharedEdited: boolean
  }
  cultures: Array<{
    iso: string
    base: boolean | null
    mine: boolean
    theirs: boolean
    here: boolean
    /** Story 817: Main has changes in this language it has not published. */
    sharedEdited?: boolean
    /** Story 899: live in Main, and published before a shared value that is live in another. */
    behind?: boolean
  }>
  /** Story 899: the languages it is live in in Main that the workspace's copy has not got. */
  liveElsewhere?: Array<{ iso: string; sharedEdited: boolean; behind: boolean }>
  /** The nodes above it, nearest first, and whether Main has it in the bin. */
  above?: number[]
  trashed?: boolean
  /** Story 1039: in Main's bin, and made in the workspace before Main had it. */
  madeInBoth?: true
}

/** Story 793: whether a page is live with its workspace, and was when it began, in each language. */
export interface WorkspaceLiveness {
  /** Made there, and live with it: never taken down there. */
  made: boolean
  live: boolean
  was: boolean
  cultures: Array<{ culture: string; live: boolean; was: boolean; made: boolean }>
}

export { WorkspaceRefusedError }

const ITEM_NOUN: Record<ContentKind, string> = {
  document: 'document',
  media: 'media item',
  member: 'member',
  blueprint: 'blueprint',
  element: 'element',
}

/**
 * A save named a property its item's type has not (story 558): refused, never dropped.
 * `inShared`: the workspace's own version of the type lacks it, and Main's has it.
 */
export class UnknownPropertyError extends Error {
  constructor(
    readonly alias: string,
    kind: ContentKind,
    readonly inShared = false,
  ) {
    const noun = ITEM_NOUN[kind]
    super(
      inShared
        ? `This ${noun}'s type has no property "${alias}" in this workspace. Update the workspace from Main to use it.`
        : `This ${noun}'s type has no property "${alias}".`,
    )
  }
}

/** What the back office names in place of a language, publishing a page that has none. */
const NO_LANGUAGE = 'invariant'

/**
 * A save is written in a language that Main lacks (story 897): refused, never dropped.
 * `added`: the workspace it is saved in has added it.
 */
export class UnknownLanguageError extends Error {
  constructor(culture: string, added: boolean) {
    super(
      added
        ? `${culture} is only in this workspace. You can write in it once the workspace is published.`
        : `The site has no language "${culture}".`,
    )
  }
}

/** A page a workspace has touched: where it started from, and where it stands there. */
interface WorkspaceDocumentRow {
  baseEventId: number | null
  created: boolean
  published: boolean
  publishedEventId: number | null
  edited: boolean
  keptBases: string | null
}

/** The draft changed after the revision a write was based on (story 172). */
export class StaleRevisionError extends Error {
  constructor(
    readonly expected: string,
    readonly actual: string,
  ) {
    super('The page changed after this copy of it was read.')
  }
}

const revisionString = (head: unknown, value: unknown): string =>
  `${Number(head ?? 0)}.${Number(value ?? 0)}`

/** Which rules a validation applies: all of them, or only blocks' (a draft save, story 456). */
export type ValidationScope = 'all' | 'blocks'

/**
 * Mandatory and pattern rules over a set of values, and Umbraco's block rules
 * (story 456) over each block editor's. Invariant properties are checked once;
 * culture-varying ones once per culture given. Pending properties are never checked.
 */
function validateValues(
  propertyTypes: readonly PropertyTypeRow[],
  values: readonly DocumentValue[],
  cultures: readonly string[],
  elementType: (key: string) => ValidatedElementType | undefined = () => undefined,
  scope: ValidationScope = 'all',
): DocumentValidationError[] {
  const errors: DocumentValidationError[] = []
  for (const type of propertyTypes) {
    if (type.pending) continue
    const targets: Array<string | null> = type.variesByCulture ? [...cultures] : [null]
    if (type.variesByCulture && targets.length === 0) continue
    for (const culture of targets) {
      const value = values.find(
        (v) =>
          v.alias === type.alias &&
          (type.variesByCulture ? v.culture === culture : true) &&
          (v.segment ?? null) === null,
      )
      const messages = scope === 'all' ? propertyMessages(type, value?.value) : []
      if (messages.length > 0) errors.push({ alias: type.alias, culture, segment: null, messages })
      for (const problem of blockValueProblems(
        type,
        value?.value,
        elementType,
        culture === null ? cultures : [culture],
      )) {
        const own =
          problem.path === ''
            ? errors.find((e) => e.alias === type.alias && e.culture === culture && !e.path)
            : undefined
        if (own) own.messages.push(...problem.messages.filter((m) => !own.messages.includes(m)))
        else
          errors.push({
            alias: type.alias,
            culture,
            segment: null,
            messages: problem.messages,
            ...(problem.path ? { path: problem.path } : {}),
          })
      }
    }
  }
  return errors
}

const isMandatoryMessage = (
  propertyTypes: readonly PropertyTypeRow[],
  alias: string,
  message: string,
): boolean => {
  const type = propertyTypes.find((p) => p.alias === alias)
  return message === (type?.mandatoryMessage || 'Value cannot be empty')
}

const storedDate = (value: unknown) => DbDate.toDb(DbDate.fromDb(value as never) as Date)

const sameKey = (a: ValueRow, b: ValueRow) =>
  a.propertyTypeId === b.propertyTypeId &&
  a.languageId === b.languageId &&
  a.segment === b.segment &&
  a.environment === b.environment

const keyOf = (
  propertyTypeId: number,
  languageId: number | null,
  segment: string | null,
  environment: string | null = null,
) => `${propertyTypeId}|${languageId ?? ''}|${segment ?? ''}|${environment ?? ''}`

/** A value's property, whichever language it is in. */
const propertyOf = (row: ValueRow) => keyOf(row.propertyTypeId, null, row.segment, row.environment)

/**
 * The value rows a published node shows, from its history in id order:
 * invariant values as of its latest publish, each culture's as of its own.
 * A culture that is not published contributes nothing. Pure.
 */
export function publishedValueRows<
  R extends {
    eventId: number
    propertyTypeId: number
    languageId: number | null
    segment: string | null
    environment?: string | null
  },
>(
  history: readonly R[],
  invariantEventId: number,
  cultures: ReadonlyArray<{ languageId: number; eventId: number }>,
): R[] {
  const cutoff = new Map(cultures.map((c) => [c.languageId, c.eventId]))
  const chosen = new Map<string, R>()
  for (const row of history) {
    const limit = row.languageId === null ? invariantEventId : cutoff.get(row.languageId)
    if (limit === undefined || row.eventId > limit) continue
    chosen.set(keyOf(row.propertyTypeId, row.languageId, row.segment, row.environment ?? null), row)
  }
  return [...chosen.values()]
}

/** A page about to be published, with what is saved to it first, if anything is. */
export interface PublishingPage {
  key: string
  saving?: Pick<SaveDocumentInput, 'variants' | 'values'>
}

/** What a page's own part of its address is made from. */
interface AddressParts {
  name: string
  /** By lowercase language; empty for a page in none. */
  names: ReadonlyMap<string, string>
  values: DocumentValue[]
}

/** Whether a property gives its page its part of an address: the field for it, or a product it owns (story 570). */
const givesAddress = (property: PropertyTypeRow) =>
  property.alias === URL_NAME_ALIAS ||
  (property.editorAlias === COMMERCE_PRODUCTS_EDITOR &&
    [true, 'true', 1, '1'].includes(property.config.ownsAddress as never))

function sameAddressValues(a: readonly DocumentValue[], b: readonly DocumentValue[]): boolean {
  const keyed = (values: readonly DocumentValue[]) =>
    new Map(
      values.map((v) => [
        [v.alias, v.culture?.toLowerCase(), v.segment, v.environment].map((k) => k ?? '').join('|'),
        v.value,
      ]),
    )
  const [mine, theirs] = [keyed(a), keyed(b)]
  return [...new Set([...mine.keys(), ...theirs.keys()])].every((key) =>
    sameValue(mine.get(key), theirs.get(key)),
  )
}

/** Which nodes `loadCurrent` reads: by key, by id, or by the file address a media item serves. */
export type CurrentFilter =
  | { keys: readonly string[]; ids?: undefined; urls?: undefined }
  | { ids: readonly number[]; keys?: undefined; urls?: undefined }
  | { urls: readonly string[]; keys?: undefined; ids?: undefined }

/** A node as an editor sees it now. */
export interface CurrentNodeRow {
  id: number
  key: string
  name: string
  contentTypeAlias: string
  values: DocumentValue[]
  parentId: number
  path: string
  sortOrder: number
  createDate: Date
  updateDate: Date
  /** A media item's own read and write settings (story 196); `inherit` for anything else. */
  access: MediaItemAccess
  /** Its languages, where its type varies by language (story 581). */
  languages?: MediaLanguages
}

/** Ids in slices small enough for either dialect's parameter limit. */
/** A turn for whatever else is waiting: a request, while a long read runs. */
const giveWay = () => new Promise<void>((resolve) => setImmediate(resolve))

const slices = <T>(items: readonly T[], size = 500): T[][] =>
  Array.from({ length: Math.ceil(items.length / size) }, (_, n) =>
    items.slice(n * size, (n + 1) * size),
  )

/** A value to write for a page, over the one it supersedes. */
interface ValueWrite {
  propertyType: PropertyTypeRow
  languageId: number | null
  segment: string | null
  environment: string | null
  value: unknown
  supersedes: number | undefined
  /** An earlier version of the value: never the current one. */
  past?: boolean
}

type PageLanguageRow = Pick<
  Selectable<CoreTables['document_culture_variation']>,
  | 'node_id'
  | 'language_id'
  | 'name'
  | 'available'
  | 'published'
  | 'edited'
  | 'published_event_id'
  | 'published_name'
>

/** What of a page a job's writes leave as it was, until it writes its values (`#insertValues`). */
const UNWRITTEN_READS: ReadonlySet<string> = new Set([
  'type',
  'current-values',
  'workspace-row',
  'workspace-values',
  'head-event',
  'published-event',
  'document',
  'page-languages',
])

/** A page to copy, and the keys of those directly below it, in order. */
interface BranchToCopy {
  page: DocumentAggregate
  below: string[]
}

/** The property a media file's extension is kept in. */
const EXTENSION_ALIAS = 'umbracoExtension'

export class DocumentRepository {
  #db: Db
  #nodes: NodeRepository
  #nodeState: NodeSchemaState
  #nodeId: string | undefined
  readonly kind: ContentKind
  readonly objectType: string
  #recycleBin: number | undefined
  #intake: ValueIntake | undefined
  #inTreeLock: boolean
  #workspace: number | undefined
  #here: ((row: Record<string, unknown>) => Record<string, unknown>) | undefined
  #mainOnly: boolean | undefined
  #reads: SharedReads | undefined
  #taken: NameTaken[] | undefined

  constructor(db: Db, options: DocumentRepositoryOptions = {}) {
    this.#db = db
    this.#reads = options.reads
    this.#taken = options.taken
    this.#nodes = new NodeRepository(db, {
      workspace: options.workspace,
      mainOnly: options.mainOnly,
      pages: options.reads?.pages ?? options.reads?.transaction?.start,
    })
    this.#nodeState = options.nodeState ?? BASELINE_NODE_STATE
    this.#nodeId = options.nodeId
    this.kind = options.kind ?? 'document'
    this.objectType = KINDS[this.kind].objectType
    this.#recycleBin = KINDS[this.kind].recycleBin
    this.#intake = options.valueIntake
    this.#inTreeLock = options.inTreeLock ?? false
    this.#workspace = options.workspace
    this.#mainOnly = options.mainOnly
  }

  /** The workspace it reads and writes in (story 375); undefined for Main. */
  get workspace(): number | undefined {
    return this.#workspace
  }

  /** The same repository, in a workspace (undefined: Main). */
  inWorkspace(workspace: number | undefined): DocumentRepository {
    return new DocumentRepository(this.#db, {
      nodeState: this.#nodeState,
      nodeId: this.#nodeId,
      kind: this.kind,
      valueIntake: this.#intake,
      inTreeLock: this.#inTreeLock,
      workspace,
      mainOnly: workspace === undefined ? this.#mainOnly : undefined,
      reads: this.#reads,
      taken: this.#taken,
    })
  }

  /**
   * The same repository reading through `reads` (story 607). With `pages`, for reading only:
   * what it holds is as the pages were when first asked for.
   */
  reading(reads: SharedReads): DocumentRepository {
    return new DocumentRepository(this.#db, {
      nodeState: this.#nodeState,
      nodeId: this.#nodeId,
      kind: this.kind,
      valueIntake: this.#intake,
      inTreeLock: this.#inTreeLock,
      workspace: this.#workspace,
      mainOnly: this.#mainOnly,
      reads: { ...this.#reads, ...reads },
      taken: this.#taken,
    })
  }

  /** What `load` reads of a page, with the same of the pages expected beside it. */
  async #read<K extends string | number, V>(
    domain: 'id' | 'key' | 'event',
    name: string,
    key: K,
    load: (keys: K[]) => Promise<ReadonlyMap<K, V>>,
  ): Promise<V | undefined> {
    const pages = this.#reads?.pages ?? (UNWRITTEN_READS.has(name) ? this.#hand?.start : undefined)
    return pages
      ? pages.one(domain, `${name}:${this.#workspace ?? ''}`, key, load)
      : (await load([key])).get(key)
  }

  /** What a job writing many pages in one transaction holds of them. */
  get #hand(): PagesInHand | undefined {
    return this.#reads?.transaction
  }

  /**
   * Does for every page written in the transaction what each left for its end: `edited`, its
   * files, its place in the search queue, and the word to the other nodes.
   */
  async finishPages(): Promise<void> {
    const hand = this.#hand
    if (!hand) return
    await this.#recomputeEdited([...hand.edited])
    hand.edited.clear()
    for (const [kind, ids] of hand.files) {
      const pages = new ReadAhead()
      pages.expect('id', ids)
      const reader = this.ofKind(kind as ContentKind).reading({ pages })
      const items = []
      for (const nodeId of ids) items.push({ nodeId, values: await reader.#draftValues(nodeId) })
      if (kind === 'media')
        for (const { nodeId, values } of items)
          await recordFiles(this.#db, kind, nodeId, { values })
      else await recordNodeFiles(this.#db, items)
    }
    hand.files.clear()
    await queueForSearch(this.#db, hand.queued)
    hand.queued.clear()
    await appendCacheInstructions(this.#db, 'content', hand.changed.splice(0), this.#nodeId)
  }

  /**
   * Several writes to one page in one transaction, which read what they share once. A
   * publish refused leaves the writes before it, as it does on its own. Moves nothing.
   */
  async onPage(write: (page: DocumentRepository) => Promise<void>): Promise<void> {
    let refused: PublishBlockedError | undefined
    await this.atomically(async (repo) => {
      const page = repo.reading({ transaction: new PagesInHand() }).writingFrom([])
      try {
        await write(page)
      } catch (error) {
        // Refused before it wrote anything.
        if (!(error instanceof PublishBlockedError)) throw error
        refused = error
      }
      await page.finishPages()
    })
    if (refused) throw refused
  }

  /** The transaction's pages about to be written, read ahead; undefined once anything may move. */
  writingFrom(keys: readonly string[] | undefined): DocumentRepository {
    if (this.#hand) {
      this.#hand.start = keys && new ReadAhead()
      this.#hand.start?.expect('key', keys ?? [])
    }
    return this.reading({})
  }

  /**
   * Writes the pages of `keys` in the open transaction, what they were read ahead and what is
   * written of them held until the end, to be sent together (story 615). Moves nothing.
   */
  async writingTogether<T>(
    keys: readonly string[],
    write: (pages: DocumentRepository) => Promise<T>,
  ): Promise<T> {
    this.writingFrom(keys)
    const { db, writes } = holdingWrites(this.#db)
    const pages = new DocumentRepository(db, {
      nodeState: this.#nodeState,
      nodeId: this.#nodeId,
      kind: this.kind,
      valueIntake: this.#intake,
      inTreeLock: this.#inTreeLock,
      workspace: this.#workspace,
      mainOnly: this.#mainOnly,
      reads: this.#reads,
      taken: this.#taken,
    })
    const done = await write(pages)
    await writes.flush()
    this.writingFrom(undefined)
    return done
  }

  /**
   * Writes many pages in one transaction. A page refused undoes them all, for the caller to
   * write each on its own.
   */
  async onPages(
    keys: readonly string[],
    write: (pages: DocumentRepository) => Promise<void>,
  ): Promise<void> {
    await this.atomically(async (repo) => {
      const job = repo.reading({ transaction: new PagesInHand() })
      await job.writingTogether(keys, write)
      await job.finishPages()
    })
  }

  /** What holds this repository's writes, inside `writingTogether`. */
  get #held(): HeldWrites | undefined {
    return heldWritesOf(this.#db)
  }

  #written(nodeId: number, ...reads: string[]): void {
    for (const read of reads)
      this.#hand?.start?.forgetOf('id', `${read}:${this.#workspace ?? ''}`, nodeId)
  }

  /** What a read of a page would now answer, where its writes are held. */
  #holds(nodeId: number, read: string, value: unknown): void {
    this.#hand?.start?.hold('id', `${read}:${this.#workspace ?? ''}`, nodeId, value)
  }

  async #draftValues(nodeId: number): Promise<DocumentValue[]> {
    const type = await this.#contentTypeNodeId(nodeId)
    if (!type) return []
    return this.#readValues(nodeId, await this.#propertyTypes(type), await this.#languages(), {})
  }

  /** Refuses a write this node may not make, and answers the state to stamp on it. */
  async #assertMayWrite(tx: Db): Promise<SchemaStateRow> {
    const hand = this.#hand
    if (!hand) return assertNodeMayWrite(tx, this.#nodeState)
    hand.mayWrite ??= await assertNodeMayWrite(tx, this.#nodeState)
    return hand.mayWrite
  }

  async #queueForSearch(nodeIds: readonly number[]): Promise<void> {
    if (this.#hand) for (const id of nodeIds) this.#hand.queued.add(id)
    else await queueForSearch(this.#db, nodeIds)
  }

  /** What no page a job writes changes: read once for it. */
  #settled<V>(name: string, load: () => Promise<V>): Promise<V> {
    const held = this.#reads?.settled ?? this.#reads?.pages
    return held ? held.once(`${name}:${this.#workspace ?? ''}`, load) : load()
  }

  get nodes(): NodeRepository {
    return this.#nodes
  }

  /**
   * The tree's lock, unless the caller already holds it. Every write goes
   * through here, as every Umbraco content service write takes its tree's write
   * lock: two saves, or a save and a move, never interleave. The node a write
   * acts on is read inside, so it acts on where the node is now.
   */
  async #withTree<T>(fn: () => Promise<T>): Promise<T> {
    const done = await (this.#inTreeLock
      ? fn()
      : this.#db.locks.withLock(KINDS[this.kind].lock, fn))
    if (this.#workspace !== undefined) await workedIn(this.#db, this.#workspace)
    return done
  }

  /**
   * Runs `fn` under the tree lock in one transaction, with a repository bound to
   * it, so several writes commit together or not at all (story 170).
   */
  async atomically<T>(fn: (repo: DocumentRepository, tx: Db) => Promise<T>): Promise<T> {
    return withBeforehand(() =>
      this.#withTree(() => this.#db.transaction((tx) => fn(this.#child(tx, []), tx))),
    )
  }

  /** The same repository, on the same handle and inside the same lock, for another kind (story 390). */
  ofKind(kind: ContentKind): DocumentRepository {
    return new DocumentRepository(this.#db, {
      nodeState: this.#nodeState,
      nodeId: this.#nodeId,
      kind,
      valueIntake: this.#intake,
      inTreeLock: this.#inTreeLock,
      workspace: this.#workspace,
      mainOnly: this.#mainOnly,
      reads: this.#reads,
      taken: this.#taken,
    })
  }

  #child(tx: Db, taken = this.#taken): DocumentRepository {
    return new DocumentRepository(tx, {
      nodeState: this.#nodeState,
      nodeId: this.#nodeId,
      kind: this.kind,
      valueIntake: this.#intake,
      // A child runs inside whatever its parent took.
      inTreeLock: true,
      workspace: this.#workspace,
      mainOnly: this.#mainOnly,
      // Never the pages': a write reads what it writes as it stands.
      ...(this.#reads ? { reads: { ...this.#reads, pages: undefined } } : {}),
      taken,
    })
  }

  /** The names pages could not have, noted since `atomically` began and not asked for yet. */
  namesNotFree(): NameTaken[] {
    return this.#taken?.splice(0) ?? []
  }

  // ---------------------------------------------------------------- workspaces (story 375)

  /** Whether a node is there, as this repository sees it, to put an item in: one it sees, or a folder. */
  #isThere(node: NodeRow): boolean {
    return this.sees(node) || node.objectType === KINDS[this.kind].container
  }

  /**
   * Story 1024: why an item can't go into one that is there, or `node` be moved into it: it holds
   * none, as what is gathered in folders doesn't, or it is in the bin or below the item itself.
   */
  async whyNotInto(target: NodeRow, node?: NodeRow): Promise<NotInto | undefined> {
    const container = KINDS[this.kind].container
    if (container !== undefined && target.objectType !== container) return 'holds-none'
    const place = await this.placeOf(target)
    if (node && place.ids.includes(node.id)) return 'below-itself'
    return place.binned ? 'in-bin' : undefined
  }

  /** The node an item is to be made in; refused with what is wrong with it. */
  async #parentFor(key: string): Promise<NodeRow> {
    const parent = await this.nodes.byKey(key)
    if (!parent || !this.#isThere(parent))
      throw new InvalidParentError('The parent could not be found.')
    const why = await this.whyNotInto(parent)
    if (why === 'holds-none') throw new InvalidParentError(HOLDS_NONE[this.kind] ?? '')
    if (why) throw new InvalidParentError('The parent is in the recycle bin.')
    return parent
  }

  /** Whether a node is one this repository may see: Main's, or its workspace's own, and not deleted there. */
  sees(node: NodeRow): boolean {
    if (node.gone) return false
    if (node.objectType === this.objectType) return true
    return (
      this.#workspace !== undefined &&
      node.objectType === KINDS[this.kind].workspaceObjectType &&
      node.workspaceId === this.#workspace
    )
  }

  /** Story 890: whether a node was made in a workspace other than this one: from Main, in any. */
  #madeElsewhere(node: NodeRow): boolean {
    return (node.workspaceId ?? null) !== null && node.workspaceId !== this.#workspace
  }

  /** The workspace's row for a page, as it is held. */
  async #workspaceRow(nodeId: number) {
    const workspace = this.#workspace
    if (workspace === undefined) return undefined
    return this.#read('id', 'workspace-row', nodeId, async (ids) => {
      const rows = await this.#db.q
        .selectFrom('workspace_document')
        .selectAll()
        .where('workspace_id', '=', workspace)
        .where('node_id', 'in', ids)
        .execute()
      this.#reads?.pages?.expect(
        'event',
        rows.flatMap((row) =>
          [row.base_event_id, row.published_event_id].map((id) =>
            id === null ? null : Number(id),
          ),
        ),
      )
      return new Map(rows.map((row) => [Number(row.node_id), row]))
    })
  }

  async #workspaceDocument(nodeId: number): Promise<WorkspaceDocumentRow | undefined> {
    const row = await this.#workspaceRow(nodeId)
    if (!row) return undefined
    return {
      baseEventId: row.base_event_id === null ? null : Number(row.base_event_id),
      created: fromDbBool(row.created),
      published: fromDbBool(row.published),
      publishedEventId: row.published_event_id === null ? null : Number(row.published_event_id),
      edited: fromDbBool(row.edited),
      keptBases: row.kept_bases,
    }
  }

  /**
   * The workspace's row for a Main page, made the first time it writes one:
   * the event it starts from, and Main's published state and languages as
   * they stand, which it then keeps apart.
   */
  async #touch(node: NodeRow): Promise<WorkspaceDocumentRow> {
    const workspace = this.#workspace as number
    const existing = await this.#workspaceDocument(node.id)
    if (existing) return existing
    const head = await this.#headEvent(node.id)
    const document = await this.#documentRow(node.id)
    const row: WorkspaceDocumentRow = {
      baseEventId: head?.id ?? null,
      created: false,
      published: fromDbBool(document?.published),
      publishedEventId: (await this.#publishedEventId(node.id)) ?? null,
      edited: fromDbBool(document?.edited),
      keptBases: null,
    }
    const begun = {
      workspace_id: workspace,
      node_id: node.id,
      base_event_id: row.baseEventId,
      created: this.#db.dialect.boolValue(false) as boolean,
      published: this.#db.dialect.boolValue(row.published) as boolean,
      published_event_id: row.publishedEventId,
      edited: this.#db.dialect.boolValue(row.edited) as boolean,
      // What Main had published when the workspace began, for the merge (story 380).
      base_published: this.#db.dialect.boolValue(row.published) as boolean,
    }
    const held = this.#held
    const started = await this.#startedVarying(node.id, row)
    if (held) {
      const languages = started
        ? [started]
        : await this.inWorkspace(undefined).#pageLanguages(node.id)
      held.insert('workspace_document', begun)
      for (const each of languages)
        held.insert('workspace_document_culture', {
          workspace_id: workspace,
          ...each,
          base_published: each.published,
          base_published_event_id: each.published_event_id,
        })
      this.#holds(node.id, 'workspace-row', {
        ...begun,
        access: null,
        base_access: null,
        kept_bases: null,
      })
      this.#holds(node.id, 'page-languages', languages)
      return row
    }
    const made = await this.#db.q
      .insertInto('workspace_document')
      .values(begun)
      .returningAll()
      .executeTakeFirstOrThrow()
    this.#hand?.start?.hold('id', `workspace-row:${workspace}`, node.id, made)
    await this.#db.q
      .insertInto('workspace_document_culture')
      .columns([
        'workspace_id',
        'node_id',
        'language_id',
        'name',
        'available',
        'published',
        'edited',
        'published_event_id',
        'published_name',
        'base_published',
        'base_published_event_id',
      ])
      .expression((eb) =>
        eb
          .selectFrom('document_culture_variation')
          .select([
            eb.val(workspace).as('workspace_id'),
            'node_id',
            'language_id',
            'name',
            'available',
            'published',
            'edited',
            'published_event_id',
            'published_name',
            'published as base_published',
            'published_event_id as base_published_event_id',
          ])
          .where('node_id', '=', node.id),
      )
      .execute()
    if (started)
      await this.#db.q
        .insertInto('workspace_document_culture')
        .values({
          workspace_id: workspace,
          ...started,
          base_published: started.published,
          base_published_event_id: started.published_event_id,
        })
        .execute()
    return row
  }

  /**
   * Story 628: the default language's row for a page of Main's in no language, where its
   * type varies by language in this workspace alone.
   */
  async #startedVarying(
    nodeId: number,
    row: WorkspaceDocumentRow,
  ): Promise<PageLanguageRow | undefined> {
    if (!(await this.#variesByCulture(nodeId))) return undefined
    if ((await this.inWorkspace(undefined).#pageLanguages(nodeId)).length > 0) return undefined
    const language = (await this.#languages()).find((l) => l.isDefault)
    const head = await this.#versionHead(row.baseEventId)
    if (!language || !head) return undefined
    const live = row.published ? await this.#versionHead(row.publishedEventId) : undefined
    const b = (value: boolean) => this.#db.dialect.boolValue(value) as boolean
    return {
      node_id: nodeId,
      language_id: language.id,
      name: String(head.text ?? ''),
      available: b(true),
      published: b(row.published),
      edited: b(row.edited),
      published_event_id: row.publishedEventId,
      published_name: live ? String(live.text ?? '') : null,
    }
  }

  /** Story 1039: makes the workspace's row for an item of Main's, as its first write there would. */
  async begin(key: string): Promise<void> {
    const node = await this.#nodes.byKey(key)
    if (node && this.#workspace !== undefined) await this.#touch(node)
  }

  async #setWorkspaceDocument(
    nodeId: number,
    change: Partial<Pick<WorkspaceDocumentRow, 'published' | 'publishedEventId' | 'edited'>>,
  ): Promise<void> {
    const b = (value: boolean) => this.#db.dialect.boolValue(value) as boolean
    const set = {
      ...(change.published === undefined ? {} : { published: b(change.published) }),
      ...(change.publishedEventId === undefined
        ? {}
        : { published_event_id: change.publishedEventId }),
      ...(change.edited === undefined ? {} : { edited: b(change.edited) }),
    }
    const held = this.#held
    if (held) {
      const before = await this.#workspaceRow(nodeId)
      const key = { workspace_id: this.#workspace as number, node_id: nodeId }
      held.change('workspace_document', key, set)
      this.#holds(nodeId, 'workspace-row', { ...before, ...set })
      return
    }
    const row = await this.#db.q
      .updateTable('workspace_document')
      .set(set)
      .where('workspace_id', '=', this.#workspace as number)
      .where('node_id', '=', nodeId)
      .returningAll()
      .executeTakeFirst()
    this.#hand?.start?.hold('id', `workspace-row:${this.#workspace}`, nodeId, row)
  }

  /** An event of the workspace's: never current, never Main's head. */
  async #insertWorkspaceEvent(
    nodeId: number,
    kind: EventKind,
    name: string,
    userId: number | undefined,
  ): Promise<number> {
    const eventId = await this.#insertVersion(
      {
        node_id: nodeId,
        kind,
        version_date: DbDate.toDb(new Date()),
        user_id: userId ?? null,
        current: this.#db.dialect.boolValue(false) as boolean,
        text: name,
        prevent_cleanup: this.#db.dialect.boolValue(false) as boolean,
        workspace_id: this.#workspace as number,
      },
      false,
    )
    this.#hand?.heads.set(nodeId, { id: eventId, name, userId })
    return eventId
  }

  async #insertVersion(
    version: Insertable<CoreTables['content_version']>,
    published: boolean,
  ): Promise<number> {
    const flag = this.#db.dialect.boolValue(published) as boolean
    const held = this.#held
    if (held) {
      const id = await held.nextId('content_version')
      held.insert('content_version', { id, ...version })
      held.insert('document_version', { id, published: flag })
      return id
    }
    const row = await this.#db.q
      .insertInto('content_version')
      .values(version)
      .returning('id')
      .executeTakeFirstOrThrow()
    const id = Number(row.id)
    await this.#db.q.insertInto('document_version').values({ id, published: flag }).execute()
    return id
  }

  /** A version as a page's head reads it (story 411): for a workspace page with none of its own. */
  async #versionHead(versionId: number | null) {
    if (versionId === null) return undefined
    return this.#read('event', 'version-head', versionId, async (ids) => {
      const rows = await this.#db.q
        .selectFrom('content_version as cv')
        .innerJoin('document_version as dv', 'dv.id', 'cv.id')
        .select(['cv.id', 'cv.text', 'cv.version_date'])
        .where('cv.id', 'in', ids)
        .execute()
      return new Map(rows.map((row) => [Number(row.id), row]))
    })
  }

  async #workspaceHead(nodeId: number) {
    const workspace = this.#workspace as number
    if (this.#reads?.pages)
      return this.#read('id', 'workspace-head', nodeId, async (ids) => {
        const rows = await this.#db.q
          .selectFrom('content_version as cv')
          .select(['cv.id', 'cv.text', 'cv.version_date', 'cv.node_id'])
          .where('cv.id', 'in', (eb) =>
            eb
              .selectFrom('content_version as v')
              .innerJoin('document_version as dv', 'dv.id', 'v.id')
              .select((e) => e.fn.max('v.id').as('id'))
              .where('v.node_id', 'in', ids)
              .where('v.workspace_id', '=', workspace)
              .groupBy('v.node_id'),
          )
          .execute()
        this.#reads?.pages?.expect(
          'event',
          rows.map((row) => Number(row.id)),
        )
        return new Map(rows.map((row) => [Number(row.node_id), row]))
      })
    const rows = await this.#db.q
      .selectFrom('content_version as cv')
      .innerJoin('document_version as dv', 'dv.id', 'cv.id')
      .select(['cv.id', 'cv.text', 'cv.version_date'])
      .where('cv.node_id', '=', nodeId)
      .where('cv.workspace_id', '=', workspace)
      .orderBy('cv.id', 'desc')
      .limit(1)
      .execute()
    return rows[0]
  }

  /**
   * The page as the workspace sees it: Main's values as of the event it
   * started from, newest per key, with the workspace's own laid over them. The
   * workspace's row wins whatever its id, since an upgrade can append a Main
   * twin under an old event after the workspace wrote.
   */
  async #workspaceView(
    nodeId: number,
    /** Only the workspace's own rows up to this event: what it published (story 379). */
    upTo?: number,
  ): Promise<ValueRow[]> {
    await this.#asHere()
    const rows =
      (await this.#read('id', 'workspace-values', nodeId, async (ids) =>
        grouped(
          await this.#db.q
            .selectFrom('property_value as pv')
            .leftJoin('workspace_document as wd', (join) =>
              join
                .onRef('wd.node_id', '=', 'pv.node_id')
                .on('wd.workspace_id', '=', this.#workspace as number),
            )
            .select([
              'pv.node_id',
              'pv.id',
              'pv.event_id',
              'pv.property_type_id',
              'pv.language_id',
              'pv.segment',
              'pv.environment',
              'pv.int_value',
              'pv.decimal_value',
              'pv.date_value',
              'pv.varchar_value',
              'pv.text_value',
              'pv.workspace_id',
            ])
            .where('pv.node_id', 'in', ids)
            .where((eb) =>
              eb.or([
                eb.and([
                  eb('pv.workspace_id', 'is', null),
                  // One it has yet to write, read ahead with the others, will start from them all.
                  eb.or([
                    eb('wd.node_id', 'is', null),
                    eb('pv.event_id', '<=', eb.ref('wd.base_event_id')),
                  ]),
                ]),
                eb('pv.workspace_id', '=', this.#workspace as number),
              ]),
            )
            .orderBy('pv.id')
            .execute(),
          (row) => Number(row.node_id),
        ),
      )) ?? []
    const shared = new Map<string, ValueRow>()
    const mine = new Map<string, ValueRow>()
    const setting = (v: ValueRow) => `${propertyOf(v)}|${v.languageId === null}`
    /** Each property the workspace wrote a value in, as every language's or as one's. */
    const wroteIn = new Set<string>()
    for (const row of rows) {
      const value = this.#toValueRow(row)
      if (upTo !== undefined && row.workspace_id !== null && value.eventId > upTo) continue
      if (row.workspace_id !== null && holdsValue(value)) wroteIn.add(setting(value))
      const key = keyOf(value.propertyTypeId, value.languageId, value.segment, value.environment)
      ;(row.workspace_id === null ? shared : mine).set(key, value)
    }
    /** By property, whether the latest of these is every language's. */
    const wholeIn = (values: Iterable<ValueRow>) => {
      const latest = new Map<string, ValueRow>()
      for (const value of values)
        if (value.id > (latest.get(propertyOf(value))?.id ?? 0))
          latest.set(propertyOf(value), value)
      return new Map([...latest].map(([of, value]) => [of, value.languageId === null]))
    }
    // Before 0.116.0 a save also emptied what Main keeps from when the property varied otherwise:
    // no value of the workspace's was there, so it says nothing of the property.
    const inMain = wholeIn(shared.values())
    for (const [key, value] of mine)
      if (
        !holdsValue(value) &&
        !wroteIn.has(setting(value)) &&
        (inMain.get(propertyOf(value)) ?? value.languageId === null) !== (value.languageId === null)
      )
        mine.delete(key)
    // Main's written otherwise than the workspace's own latest wait.
    const whole = wholeIn(mine.values())
    for (const [key, value] of shared)
      if (
        (whole.get(propertyOf(value)) ?? value.languageId === null) !==
        (value.languageId === null)
      )
        shared.delete(key)
    return [...new Map([...shared, ...mine]).values()]
  }

  /** A page the workspace has touched, as an editor in it sees it. */
  async #loadInWorkspace(
    node: NodeRow,
    wd: WorkspaceDocumentRow,
  ): Promise<DocumentAggregate | undefined> {
    const workspace = this.#workspace as number
    const row = await this.#read('id', 'type-row', node.id, async (ids) => {
      const rows = await this.#db.q
        .selectFrom('content as c')
        .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
        .innerJoin('node as ctn', 'ctn.id', 'ct.node_id')
        .select([
          'c.node_id',
          'c.content_type_id',
          'ct.alias as content_type_alias',
          'ct.icon as content_type_icon',
          'ct.list_view as content_type_collection',
          'ctn.unique_id as content_type_key',
          'ct.origin_key as content_type_origin_key',
        ])
        .where('c.node_id', 'in', ids)
        .execute()
      return new Map(rows.map((each) => [Number(each.node_id), each]))
    })
    // Unpublished there and not saved there, it has no version of its own: Main's it began from.
    const head =
      (await this.#workspaceHead(node.id)) ?? (await this.#versionHead(wd.baseEventId ?? null))
    if (!row || !head) return undefined
    const propertyTypes = await this.#propertyTypes(Number(row.content_type_id))
    const languages = await this.#languages()
    const values = await this.#gridsWithinSettled(
      propertyTypes,
      this.#valuesFromRows(await this.#workspaceView(node.id), propertyTypes, languages),
    )
    const createDate = node.createDate ?? new Date()
    const updateDate = DbDate.fromDb(head.version_date) ?? createDate
    const cultureRows =
      (await this.#read('id', 'workspace-cultures', node.id, async (ids) =>
        grouped(
          await this.#db.q
            .selectFrom('workspace_document_culture as wdc')
            .innerJoin('language as l', 'l.id', 'wdc.language_id')
            .select([
              'wdc.node_id',
              'wdc.name',
              'wdc.published',
              'wdc.edited',
              'wdc.available',
              'l.iso_code',
            ])
            .where('wdc.workspace_id', '=', workspace)
            .where('wdc.node_id', 'in', ids)
            .orderBy('l.is_default', 'desc')
            .orderBy('l.id')
            .execute(),
          (each) => Number(each.node_id),
        ),
      )) ?? []
    const variants: DocumentVariant[] =
      cultureRows.length === 0
        ? [
            {
              culture: null,
              segment: null,
              name: String(head.text ?? node.text ?? ''),
              state: stateFor(wd.published, wd.edited, node.trashed),
              createDate,
              updateDate,
              publishDate: null,
            },
          ]
        : cultureRows.map((culture) => ({
            culture: String(culture.iso_code),
            segment: null,
            name: String(culture.name ?? ''),
            state: stateFor(
              fromDbBool(culture.published),
              fromDbBool(culture.edited),
              node.trashed,
              fromDbBool(culture.available),
            ),
            createDate,
            updateDate,
            publishDate: null,
          }))
    const parent = node.parentId > 0 ? await this.#nodes.byId(node.parentId) : undefined
    const seen = await this.#mediaVariants(node.id, variants)
    return {
      key: node.key,
      // A type made in the workspace is stored under a key of its own (story 376).
      contentTypeKey: normaliseUuid(String(row.content_type_origin_key ?? row.content_type_key)),
      contentTypeAlias: String(row.content_type_alias),
      contentTypeIcon: String(row.content_type_icon ?? 'icon-document'),
      contentTypeCollectionKey: row.content_type_collection
        ? normaliseUuid(String(row.content_type_collection))
        : null,
      parentKey: parent && parent.id !== SystemNodes.Root ? parent.key : null,
      sortOrder: node.sortOrder,
      isTrashed: node.trashed,
      published: wd.published,
      edited: wd.edited,
      values,
      variants: seen,
      ...(await this.#mediaLanguages(node.id, { variants: seen, values })),
      revision: await this.#revision(node.id),
    }
  }

  /** Names and languages a workspace save gives a page, kept apart from Main's. */
  async #writeWorkspaceCultures(
    nodeId: number,
    eventId: number,
    variants: ReadonlyArray<{ culture: string | null; name: string }>,
  ): Promise<void> {
    const workspace = this.#workspace as number
    const cultured = variants.filter((variant) => variant.culture !== null)
    if (cultured.length === 0) {
      this.#held?.names.set(eventId, [])
      return
    }
    const names = await this.#namesByLanguage(cultured)
    await this.#writeVersionNames(eventId, names)
    if (this.#held) {
      await this.#holdLanguageNames(nodeId, names)
      return
    }
    if (names.size === 0) return
    const t = this.#db.dialect.boolValue(true) as boolean
    await this.#db.q
      .insertInto('workspace_document_culture')
      .values(
        [...names].map(([language_id, name]) => ({
          workspace_id: workspace,
          node_id: nodeId,
          language_id,
          name,
          available: t,
          published: this.#db.dialect.boolValue(false) as boolean,
          edited: t,
          published_event_id: null,
          published_name: null,
        })),
      )
      .onConflict((conflict) =>
        conflict.columns(['workspace_id', 'node_id', 'language_id']).doUpdateSet((eb) => ({
          name: eb.ref('excluded.name'),
          available: eb.ref('excluded.available'),
          edited: eb.ref('excluded.edited'),
        })),
      )
      .execute()
    this.#written(nodeId, 'page-languages')
  }

  /** The names a save gives a page, by the language of each; the first for a language named twice. */
  async #namesByLanguage(
    variants: ReadonlyArray<{ culture: string | null; name: string }>,
  ): Promise<Map<number, string>> {
    const idByIso = new Map((await this.#languages()).map((l) => [l.isoCode.toLowerCase(), l.id]))
    const names = new Map<number, string>()
    for (const variant of variants) {
      const id = idByIso.get(String(variant.culture).toLowerCase())
      if (id && !names.has(id)) names.set(id, variant.name)
    }
    return names
  }

  async #writeVersionNames(eventId: number, names: ReadonlyMap<number, string>): Promise<void> {
    const date = DbDate.toDb(new Date())
    const rows = [...names].map(([language_id, name]) => ({
      version_id: eventId,
      language_id,
      name,
      date,
    }))
    const held = this.#held
    if (held) {
      for (const row of rows) held.insert('content_version_culture_variation', row)
      held.names.set(eventId, rows)
    } else if (rows.length > 0)
      await this.#db.q.insertInto('content_version_culture_variation').values(rows).execute()
  }

  /** A page's row for each of its languages: the workspace's of it, or Main's. */
  async #pageLanguages(nodeId: number): Promise<PageLanguageRow[]> {
    const columns = [
      'node_id',
      'language_id',
      'name',
      'available',
      'published',
      'edited',
      'published_event_id',
      'published_name',
    ] as const
    const workspace = this.#workspace
    return (
      (await this.#read('id', 'page-languages', nodeId, async (ids) =>
        grouped(
          workspace === undefined
            ? await this.#db.q
                .selectFrom('document_culture_variation')
                .select(columns)
                .where('node_id', 'in', ids)
                .execute()
            : await this.#db.q
                .selectFrom('workspace_document_culture')
                .select(columns)
                .where('workspace_id', '=', workspace)
                .where('node_id', 'in', ids)
                .execute(),
          (row) => Number(row.node_id),
        ),
      )) ?? []
    ).map((row) => ({ ...row, node_id: nodeId, language_id: Number(row.language_id) }))
  }

  /** Holds a change to a page's row for a language, or the row where it has none. */
  async #holdLanguage(
    nodeId: number,
    languageId: number,
    change: (row: PageLanguageRow | undefined) => Partial<PageLanguageRow>,
  ): Promise<void> {
    const held = this.#held as HeldWrites
    const workspace = this.#workspace
    const rows = await this.#pageLanguages(nodeId)
    const at = rows.findIndex((row) => row.language_id === languageId)
    const set = change(rows[at])
    if (at < 0) {
      const row = { ...set, node_id: nodeId, language_id: languageId } as PageLanguageRow
      rows.push(row)
      if (workspace === undefined) held.insert('document_culture_variation', row)
      else held.insert('workspace_document_culture', { ...row, workspace_id: workspace })
    } else {
      rows[at] = { ...(rows[at] as PageLanguageRow), ...set }
      const key = { node_id: nodeId, language_id: languageId }
      if (workspace === undefined) held.change('document_culture_variation', key, set)
      else held.change('workspace_document_culture', { ...key, workspace_id: workspace }, set)
    }
    this.#holds(nodeId, 'page-languages', rows)
  }

  async #holdLanguageNames(nodeId: number, names: ReadonlyMap<number, string>): Promise<void> {
    const t = this.#db.dialect.boolValue(true) as boolean
    for (const [languageId, name] of names)
      await this.#holdLanguage(nodeId, languageId, (row) => ({
        name,
        available: t,
        edited: t,
        ...(row
          ? {}
          : {
              published: this.#db.dialect.boolValue(false) as boolean,
              published_event_id: null,
              published_name: null,
            }),
      }))
  }

  /** Which of a page's languages are `which`, where its writes are held. */
  async #heldLanguages(nodeId: number, which: 'available' | 'published'): Promise<string[]> {
    const isoById = new Map((await this.#languages()).map((l) => [l.id, l.isoCode]))
    return (await this.#pageLanguages(nodeId)).flatMap((row) =>
      fromDbBool(row[which]) ? (isoById.get(row.language_id) ?? []) : [],
    )
  }

  /** The languages of a page in the workspace: those it has, or those published there. */
  async #workspaceCultures(nodeId: number, which: 'available' | 'published'): Promise<string[]> {
    if (this.#held) return this.#heldLanguages(nodeId, which)
    const rows = await this.#db.q
      .selectFrom('workspace_document_culture as wdc')
      .innerJoin('language as l', 'l.id', 'wdc.language_id')
      .select('l.iso_code')
      .where('wdc.workspace_id', '=', this.#workspace as number)
      .where('wdc.node_id', '=', nodeId)
      .where(`wdc.${which}`, '=', this.#db.dialect.boolValue(true) as boolean)
      .execute()
    return rows.map((row) => String(row.iso_code))
  }

  /** A page's languages that are `which`, as this repository sees them, writing nothing. */
  async #culturesAsSeen(nodeId: number, which: 'available' | 'published'): Promise<string[]> {
    if (this.#workspace !== undefined) {
      if (await this.#workspaceDocument(nodeId)) return this.#workspaceCultures(nodeId, which)
      // Not yet written here, so its languages are still Main's.
      if (this.#held) return this.inWorkspace(undefined).#culturesAsSeen(nodeId, which)
    }
    return which === 'available' ? this.#availableCultures(nodeId) : this.#publishedCultures(nodeId)
  }

  /** Whether every page above is published as the workspace sees it: a Library folder never is. */
  async #ancestorsPublishedInWorkspace(
    node: NodeRow,
    alsoPublishing: ReadonlySet<number> = new Set(),
  ): Promise<boolean> {
    const { ids } = await this.placeOf(node)
    for (const id of ids) {
      if (id === node.id || alsoPublishing.has(id)) continue
      const mine = await this.#workspaceDocument(id)
      if (!mine && !(await this.#documentRow(id))) continue
      if (!(await this.#publishedHere(id))) return false
    }
    return true
  }

  /**
   * Publishes a page in the workspace only (story 375): Main's published
   * page, its flags and the published cache are untouched, and the usual rules
   * are checked against what the workspace sees.
   */
  async #publishInWorkspace(
    node: NodeRow,
    cultures: readonly string[] | null,
    answer = true,
    beneathUnpublished = false,
  ): Promise<DocumentAggregate | undefined> {
    if ((await this.placeOf(node)).binned)
      throw new PublishBlockedError('The document is in the recycle bin.')
    if (!beneathUnpublished && !(await this.#ancestorsPublishedInWorkspace(node)))
      throw new PublishBlockedError('An ancestor is not published.')
    const mine = await this.#touch(node)
    const variant = await this.#variesByCulture(node.id)
    const available = variant ? await this.#workspaceCultures(node.id, 'available') : []
    const targets = variant ? (cultures && cultures.length > 0 ? [...cultures] : available) : null
    if (targets) {
      const missing = targets.filter(
        (c) => !available.some((a) => a.toLowerCase() === c.toLowerCase()),
      )
      if (missing.length > 0)
        throw new PublishBlockedError(
          `The document has no ${missing.join(', ')} variant to publish.`,
        )
      const published = await this.#workspaceCultures(node.id, 'published')
      const settled = new Set([...targets, ...published].map((c) => c.toLowerCase()))
      const mandatory = (await this.#languages()).filter(
        (l) => l.isMandatory && !settled.has(l.isoCode.toLowerCase()),
      )
      if (mandatory.length > 0)
        throw new PublishBlockedError(
          `The mandatory ${mandatory.map((l) => l.isoCode).join(', ')} must be published too.`,
        )
    }
    await this.#assertMandatoryFilled(node, targets)
    const written = this.#hand?.heads.get(node.id)?.name
    const head = written === undefined ? await this.#workspaceHead(node.id) : { text: written }
    // Named as in the version it began from, whatever Main has called it since (story 1051).
    const began = head ? undefined : await this.#versionHead(mine.baseEventId)
    const eventId = await this.#insertWorkspaceEvent(
      node.id,
      'publish',
      String(head?.text ?? began?.text ?? node.text ?? ''),
      undefined,
    )
    await this.#setWorkspaceDocument(node.id, {
      published: true,
      publishedEventId: eventId,
      edited: false,
    })
    const languageIds = await this.#languageIds(targets ?? [])
    if (this.#held) await this.#holdPublished(node.id, languageIds, eventId)
    else if (languageIds.length > 0) {
      await this.#db.q
        .updateTable('workspace_document_culture')
        .set((eb) => ({
          published: this.#db.dialect.boolValue(true) as boolean,
          edited: this.#db.dialect.boolValue(false) as boolean,
          published_event_id: eventId,
          published_name: eb.ref('name'),
        }))
        .where('workspace_id', '=', this.#workspace as number)
        .where('node_id', '=', node.id)
        .where('language_id', 'in', languageIds)
        .execute()
      this.#written(node.id, 'page-languages')
    }
    return answer ? this.#load(node) : undefined
  }

  async #languageIds(cultures: readonly string[]): Promise<number[]> {
    const idByIso = new Map((await this.#languages()).map((l) => [l.isoCode.toLowerCase(), l.id]))
    return [...new Set(cultures.flatMap((iso) => idByIso.get(iso.toLowerCase()) ?? []))]
  }

  async #holdPublished(nodeId: number, languageIds: readonly number[], eventId: number) {
    const there = new Set((await this.#pageLanguages(nodeId)).map((row) => row.language_id))
    for (const languageId of languageIds)
      if (there.has(languageId))
        await this.#holdLanguage(nodeId, languageId, (row) => ({
          published: this.#db.dialect.boolValue(true) as boolean,
          edited: this.#db.dialect.boolValue(false) as boolean,
          published_event_id: eventId,
          published_name: row?.name ?? null,
        }))
  }

  /**
   * Story 793: a page taken down, in the workspace or in Main, live again with the workspace,
   * whole or in these languages. One taken down only there is as it was before.
   */
  async bringBack(
    key: string,
    cultures: readonly string[] | null,
    options: { beneathUnpublished?: boolean } = {},
  ): Promise<DocumentAggregate | undefined> {
    return this.#withTree(async () =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        await this.#assertMayWrite(tx)
        const node = await repo.nodes.byKey(key)
        const workspace = this.#workspace
        if (workspace === undefined || !node || !repo.sees(node)) return undefined
        const mine = await repo.#touch(node)
        const stands = await repo.workspaceLiveness(key)
        if (!stands) return undefined
        const wanted = cultures?.map((c) => c.toLowerCase())
        const down = stands.cultures.filter(
          (c) => !c.live && (!wanted?.length || wanted.includes(c.culture.toLowerCase())),
        )
        if (stands.cultures.length === 0 ? stands.live : down.length === 0) return repo.#load(node)
        const t = tx.dialect.boolValue(true) as boolean
        const edited = (await repo.#workspaceHead(node.id)) !== undefined
        // Story 1055: one Main has taken down since is not as it was, so it is to go live anew.
        const main = repo.inWorkspace(undefined)
        const still = fromDbBool((await main.#documentRow(node.id))?.published)
        const inMain = new Set(
          (await main.#pageCulturesLive(node.id)).flatMap((c) =>
            c.live ? [c.culture.toLowerCase()] : [],
          ),
        )
        const asItWas = (c: (typeof down)[number]) =>
          c.was && still && inMain.has(c.culture.toLowerCase())
        const undone = down.filter(asItWas).map((c) => c.culture)
        const whole = stands.cultures.length === 0
        if (stands.was && still && !mine.published && (whole || undone.length > 0)) {
          await repo.#setWorkspaceDocument(node.id, {
            published: true,
            publishedEventId: (await main.#publishedEventId(node.id)) ?? null,
            edited,
          })
        }
        if (undone.length > 0) {
          await tx.q
            .updateTable('workspace_document_culture')
            .set((eb) => ({
              published: t,
              edited: tx.dialect.boolValue(edited) as boolean,
              published_event_id: eb.ref('base_published_event_id'),
            }))
            .where('workspace_id', '=', workspace)
            .where('node_id', '=', node.id)
            .where('language_id', 'in', await repo.#languageIds(undone))
            .execute()
          repo.#written(node.id, 'page-languages')
        }
        const others = down.filter((c) => !asItWas(c)).map((c) => c.culture)
        if (whole ? !(stands.was && still) : others.length > 0)
          return repo.#publishInWorkspace(
            node,
            whole ? null : others,
            true,
            options.beneathUnpublished,
          )
        return repo.#load(node)
      }),
    )
  }

  /**
   * Story 793: a page made in the workspace that was not live where it came from, whole or in
   * these languages: it stays down at the merge until it is brought back.
   */
  async arrivesDown(key: string, cultures: readonly string[] | null = null): Promise<void> {
    const workspace = this.#workspace
    const node = await this.#nodes.byKey(key)
    if (workspace === undefined || !node || !this.sees(node)) return
    const no = this.#db.dialect.boolValue(false) as boolean
    if (cultures === null)
      await this.#db.q
        .updateTable('workspace_document')
        .set({ base_published: no })
        .where('workspace_id', '=', workspace)
        .where('node_id', '=', node.id)
        .execute()
    const languageIds = cultures === null ? null : await this.#languageIds(cultures)
    if (languageIds?.length === 0) return
    await this.#db.q
      .updateTable('workspace_document_culture')
      .set({ base_published: no })
      .where('workspace_id', '=', workspace)
      .where('node_id', '=', node.id)
      .$if(languageIds !== null, (q) => q.where('language_id', 'in', languageIds as number[]))
      .execute()
    this.#written(node.id, 'page-languages')
  }

  /** Story 834: a page made in the workspace that was to stay down, whole or in these, goes live. */
  async arrivesLive(key: string, cultures: readonly string[] | null = null): Promise<void> {
    const workspace = this.#workspace
    const node = await this.#nodes.byKey(key)
    if (workspace === undefined || !node || node.workspaceId !== workspace) return
    await this.#db.q
      .updateTable('workspace_document')
      .set({ base_published: null })
      .where('workspace_id', '=', workspace)
      .where('node_id', '=', node.id)
      .execute()
    const languageIds = cultures === null ? null : await this.#languageIds(cultures)
    if (languageIds?.length === 0) return
    await this.#db.q
      .updateTable('workspace_document_culture')
      .set({ base_published: null })
      .where('workspace_id', '=', workspace)
      .where('node_id', '=', node.id)
      .$if(languageIds !== null, (q) => q.where('language_id', 'in', languageIds as number[]))
      .execute()
    this.#written(node.id, 'page-languages')
  }

  /** Unpublishes a page in the workspace only, or the languages named. */
  async #unpublishInWorkspace(
    node: NodeRow,
    cultures: readonly string[] | null,
  ): Promise<DocumentAggregate | undefined> {
    await this.#touch(node)
    const languages = await this.#languages()
    const mandatory = new Set(
      languages.filter((l) => l.isMandatory).map((l) => l.isoCode.toLowerCase()),
    )
    const everything =
      !cultures || cultures.length === 0 || cultures.some((c) => mandatory.has(c.toLowerCase()))
    const isoCodes = everything ? await this.#workspaceCultures(node.id, 'available') : cultures
    for (const iso of isoCodes) {
      const languageId = languages.find((l) => l.isoCode.toLowerCase() === iso.toLowerCase())?.id
      if (!languageId) continue
      await this.#db.q
        .updateTable('workspace_document_culture')
        .set({
          published: this.#db.dialect.boolValue(false) as boolean,
          edited: this.#db.dialect.boolValue(true) as boolean,
        })
        .where('workspace_id', '=', this.#workspace as number)
        .where('node_id', '=', node.id)
        .where('language_id', '=', languageId)
        .execute()
    }
    if (everything || (await this.#workspaceCultures(node.id, 'published')).length === 0)
      await this.#setWorkspaceDocument(node.id, { published: false, edited: true })
    return this.#load(node)
  }

  // ---------------------------------------------------------------- in the way (story 789)

  /**
   * An item's values as Main served them at these events, by the field a merge knows each by:
   * what every language shares at `event`, and each language's at its own.
   */
  async servedFields(
    nodeId: number,
    event: number,
    cultures: ReadonlyArray<{ languageId: number; eventId: number }> = [],
  ): Promise<Map<string, unknown>> {
    const typeId = await this.#contentTypeNodeId(nodeId)
    if (typeId === undefined) return new Map()
    const varies = await this.#variesByCulture(nodeId)
    const languages = await this.#languages()
    const values = await this.#readPublishedValues(
      nodeId,
      await this.#propertyTypes(typeId),
      languages,
      event,
      varies ? cultures : languages.map((l) => ({ languageId: l.id, eventId: event })),
    )
    return new Map(
      values.map((v) => [
        `${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}${v.environment ? `|${v.environment}` : ''}`,
        v.value,
      ]),
    )
  }

  // ---------------------------------------------------------------- merging (story 380)

  /** Each page the workspace changed or made, with every field as begun, in it, and in Main now. */
  async workspaceMergePages(
    /** Only these, by their nodes. */
    only?: readonly number[],
  ): Promise<WorkspacePageMerge[]> {
    const workspace = this.#workspace
    if (workspace === undefined || only?.length === 0) return []
    const rows = await this.#db.q
      .selectFrom('workspace_document as wd')
      .innerJoin('node as n', 'n.id', 'wd.node_id')
      .select(['wd.node_id', 'n.level'])
      .where('wd.workspace_id', '=', workspace)
      .$if(only !== undefined, (q) => q.where('wd.node_id', 'in', [...(only ?? [])]))
      // This kind's only: pages, media or Library items (story 390).
      .where('n.node_object_type', 'in', [
        this.objectType,
        KINDS[this.kind].workspaceObjectType ?? this.objectType,
      ])
      .orderBy('n.level')
      .orderBy('n.id')
      .execute()
    const pages = new ReadAhead()
    pages.expect(
      'id',
      rows.map((row) => Number(row.node_id)),
    )
    const reader = this.reading({ pages })
    const nodes: NodeRow[] = []
    for (const row of rows) {
      const node = await reader.nodes.byId(Number(row.node_id))
      if (node) nodes.push(node)
    }
    pages.expect(
      'key',
      nodes.map((node) => normaliseUuid(node.key)),
    )
    const out: WorkspacePageMerge[] = []
    for (const node of nodes) {
      const wd = await reader.#workspaceDocument(node.id)
      if (wd) out.push(await reader.#mergePage(node, wd))
    }
    return out
  }

  async #mergePage(node: NodeRow, wd: WorkspaceDocumentRow): Promise<WorkspacePageMerge> {
    const workspace = this.#workspace as number
    // Story 436: Main's copy under the key this workspace made its own of, if Main has one.
    const inMain = wd.created
      ? (
          await this.#read('key', 'twin', normaliseUuid(node.key), async (keys) => {
            const rows = await this.#db.q
              .selectFrom('node')
              .select(['id', 'unique_id', 'node_object_type'])
              .where('unique_id', 'in', keys)
              .where('workspace_id', 'is', null)
              .execute()
            return grouped(
              rows.map((row) => ({
                id: Number(row.id),
                objectType: normaliseUuid(String(row.node_object_type)),
                key: normaliseUuid(String(row.unique_id)),
              })),
              (row) => row.key,
            )
          })
        )?.find((row) => row.id !== node.id)
      : undefined
    // Of another kind it is no copy of this item, which can't go in under its key (story 1007).
    const idInUse = inMain !== undefined && inMain.objectType !== this.objectType
    const twinId = idInUse ? undefined : inMain?.id
    // Made here and nowhere else: every field the workspace's. With a twin, three ways from blank.
    const fresh = wd.created && twinId === undefined
    const theirsId = twinId ?? node.id
    const contentTypeNodeId = (await this.#contentTypeNodeId(node.id)) as number
    // A value on a property its type has since retired is read too: the merge names it.
    // Story 909: one Main removed may be gone from the workspace's types altogether.
    const view = await this.#workspaceView(node.id)
    const { types, beside, live, properties } = await this.#mergedProperties(
      contentTypeNodeId,
      view.map((row) => row.propertyTypeId),
    )
    const languages = await this.#languages()
    const isoById = new Map(languages.map((l) => [l.id, l.isoCode]))
    type Held = {
      value: unknown
      alias: string
      culture: string | null
      segment: string | null
      environment?: string | null
    }
    type Read = Map<string, Held & { property?: MergeProperty }>
    const asValues = (rows: readonly ValueRow[]): Read => {
      const map: Read = new Map()
      // A field's id names its environment only when it has one: shared ids are as before.
      const read = (on: readonly PropertyTypeRow[], apart?: MergeProperty) => {
        // One the workspace reads empty is what Main has, so a newer one of Main's is seen as newer.
        for (const v of this.#valuesFromRows(rows, on, languages, { unread: true })) {
          const property = apart ?? properties.get(v.alias)
          const environment = apart
            ? `|${v.environment ?? ''}|${apart.id}`
            : v.environment
              ? `|${v.environment}`
              : ''
          map.set(`${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}${environment}`, {
            value: v.value,
            alias: v.alias,
            culture: v.culture,
            segment: v.segment,
            ...(v.environment ? { environment: v.environment } : {}),
            ...(property ? { property } : {}),
          })
        }
      }
      read(types)
      for (const { type, property } of beside) read([type], property)
      return map
    }
    const base: Read =
      wd.baseEventId === null
        ? new Map()
        : asValues(await this.#valueRowsAsOf(node.id, { eventId: wd.baseEventId }))
    const mine = asValues(view)
    const theirs: Read = fresh ? new Map() : asValues(await this.#currentValueRows(theirsId))
    const fields: MergeField[] = []
    for (const field of new Set([...base.keys(), ...mine.keys(), ...theirs.keys()])) {
      const known = mine.get(field) ?? theirs.get(field) ?? base.get(field)
      const property = known?.property
      // A retired property's value only where the workspace changed it, and Main has the property.
      if (
        known &&
        (property?.beside !== undefined || !live.has(known.alias)) &&
        (!property ||
          JSON.stringify(mine.get(field)?.value ?? null) ===
            JSON.stringify(base.get(field)?.value ?? null))
      )
        continue
      fields.push({
        field,
        base: fresh ? undefined : twinId !== undefined ? null : (base.get(field)?.value ?? null),
        mine: mine.get(field)?.value ?? null,
        theirs: fresh ? undefined : (theirs.get(field)?.value ?? null),
        ...(known
          ? {
              value: {
                alias: known.alias,
                culture: known.culture,
                segment: known.segment,
                ...(known.environment ? { environment: known.environment } : {}),
              },
            }
          : {}),
        ...(property ? { property } : {}),
      })
    }

    // Names and the template: as begun, in the workspace, and in Main now.
    const eventFacts = async (eventId: number | null | undefined) => {
      if (eventId === null || eventId === undefined) return undefined
      const found = await this.#versionHead(eventId)
      const cultureNames =
        (await this.#read('event', 'culture-names', eventId, async (ids) =>
          grouped(
            await this.#db.q
              .selectFrom('content_version_culture_variation')
              .select(['version_id', 'language_id', 'name'])
              .where('version_id', 'in', ids)
              .execute(),
            (row) => Number(row.version_id),
          ),
        )) ?? []
      return {
        name: String(found?.text ?? ''),
        template: null,
        cultures: new Map(
          cultureNames.map((c) => [isoById.get(Number(c.language_id)) ?? '', String(c.name ?? '')]),
        ),
      }
    }
    const head = await this.#workspaceHead(node.id)
    const baseFacts = await eventFacts(wd.baseEventId)
    // Story 460: one it only set who may see has no event of its own: as begun.
    const mineFacts = head ? await eventFacts(Number(head.id)) : baseFacts
    const sharedHead = fresh ? undefined : await this.#headEvent(theirsId)
    const theirsFacts = await eventFacts(sharedHead?.id)
    fields.push(
      {
        field: '@name',
        base: twinId !== undefined ? null : baseFacts?.name,
        mine: mineFacts?.name,
        theirs: theirsFacts?.name,
      },
      {
        field: '@template',
        base: twinId !== undefined ? null : baseFacts?.template,
        mine: mineFacts?.template ?? null,
        theirs: theirsFacts?.template,
      },
    )

    // Story 460: who may see it. A rule the workspace never touched is Main's, shown through.
    const held = await this.#workspaceRow(node.id)
    const own = storedAccess(held?.access)
    if (!fresh || own !== undefined) {
      const theirsRule = fresh
        ? undefined
        : ((await this.#read('id', 'rule', theirsId, (ids) =>
            new PublicAccessRepository(this.#db).rulesOfNodes(ids),
          )) ?? null)
      fields.push({
        field: '@access',
        base: fresh
          ? undefined
          : twinId !== undefined
            ? null
            : own === undefined
              ? theirsRule
              : (storedAccess(held?.base_access) ?? null),
        mine: own === undefined ? (twinId !== undefined ? null : (theirsRule ?? null)) : own,
        theirs: theirsRule,
      })
    }

    // Per language: names and published state.
    const mineCultures =
      (await this.#read('id', 'merge-cultures', node.id, async (ids) =>
        grouped(
          await this.#db.q
            .selectFrom('workspace_document_culture as wdc')
            .innerJoin('language as l', 'l.id', 'wdc.language_id')
            .select([
              'wdc.node_id',
              'l.iso_code',
              'wdc.name',
              'wdc.published',
              'wdc.published_event_id',
              'wdc.base_published',
            ])
            .where('wdc.workspace_id', '=', workspace)
            .where('wdc.node_id', 'in', ids)
            .orderBy('l.id')
            .execute(),
          (row) => Number(row.node_id),
        ),
      )) ?? []
    const theirsCultures = new Map(
      (await this.#cultureRows(theirsId)).map((c) => [String(c.iso_code), c]),
    )
    const ownEvent = async (id: number | null) =>
      id !== null &&
      (await this.#read('event', 'own-event', Number(id), async (ids) => {
        const rows = await this.#db.q
          .selectFrom('content_version')
          .select('id')
          .where('id', 'in', ids)
          .where('workspace_id', '=', workspace)
          .execute()
        return new Map(rows.map((row) => [Number(row.id), true]))
      })) === true
    // Story 899: a language the version it began from does not name kept the name it had.
    const unnamed =
      baseFacts && baseFacts.cultures.size > 0 && twinId === undefined
        ? mineCultures.flatMap((c) => {
            const row = theirsCultures.get(String(c.iso_code))
            return row && row.name !== null && !baseFacts.cultures.has(String(c.iso_code))
              ? [Number(row.language_id)]
              : []
          })
        : []
    const kept =
      sharedHead?.id === wd.baseEventId
        ? undefined
        : await this.#namesBefore(node.id, Number(wd.baseEventId), unnamed)
    const baseName = (iso: string) => {
      const row = theirsCultures.get(iso)
      if (!row || !unnamed.includes(Number(row.language_id)))
        return baseFacts?.cultures.get(iso) ?? null
      return (kept ? kept.get(Number(row.language_id)) : String(row.name)) ?? null
    }
    const cultures: WorkspacePageMerge['cultures'] = []
    for (const c of mineCultures) {
      const iso = String(c.iso_code)
      const theirsCulture = theirsCultures.get(iso)
      fields.push({
        field: `@name:${iso}`,
        base: fresh ? undefined : twinId !== undefined ? null : baseName(iso),
        mine: String(c.name ?? ''),
        theirs: fresh ? undefined : theirsCulture ? String(theirsCulture.name ?? '') : null,
      })
      cultures.push({
        iso,
        base: c.base_published === null ? null : fromDbBool(c.base_published),
        mine: fromDbBool(c.published),
        theirs: fromDbBool(theirsCulture?.published),
        here: fromDbBool(c.published) && (await ownEvent(c.published_event_id)),
        ...(fresh || theirsCulture === undefined
          ? { sharedEdited: false }
          : await this.#pendingIn(theirsId, theirsCulture)),
      })
    }
    const liveElsewhere: NonNullable<WorkspacePageMerge['liveElsewhere']> = []
    if (cultures.length > 0)
      for (const [iso, row] of theirsCultures)
        if (fromDbBool(row.published) && !cultures.some((c) => c.iso === iso))
          liveElsewhere.push({ iso, ...(await this.#pendingIn(theirsId, row)) })
    // Story 470: a page in languages has a name in each, and its own name is only the default
    // language's; compared too, one rename was two conflicts, which could be answered apart.
    if (cultures.length > 0) {
      const own = fields.findIndex((f) => f.field === '@name')
      if (own >= 0) fields.splice(own, 1)
    }
    // Story 907: one left unanswered when another was is compared with what it was then.
    // Who may see it is kept in `base_access`.
    const keptBefore = wd.keptBases
      ? keptFor(
          keptBasesOf(wd.keptBases),
          new Set(fields.map((f) => f.field)),
          new Map(types.map((p) => [p.id, p.alias])),
          languages.find((l) => l.isDefault)?.isoCode ?? '',
        )
      : undefined
    for (const field of fields)
      if (keptBefore?.has(field.field) && field.field !== '@access')
        field.base = keptBefore.get(field.field)
    // Story 439: a field a staged change brought, which this site had changed since, is
    // read from what the change found, so the merge asks rather than overwrites.
    if (!fresh) {
      const bases =
        (
          await this.#settled('staged-bases', () =>
            new WorkspaceRepository(this.#db).allStagedBases(workspace),
          )
        ).get(normaliseUuid(node.key)) ?? {}
      for (const field of fields) if (field.field in bases) field.base = bases[field.field]
    }
    const ruleCopied = fresh ? storedAccess(held?.base_access) : undefined
    const document = await this.#documentRow(theirsId)
    const publishedHere = wd.published && (await ownEvent(wd.publishedEventId))
    const parent = node.parentId > 0 ? await this.#nodes.byId(node.parentId) : undefined
    const typeKey = await this.#settled(`type-key:${contentTypeNodeId}`, async () =>
      normaliseUuid(
        String(
          (
            await this.#db.q
              .selectFrom('node')
              .select('unique_id')
              .where('id', '=', contentTypeNodeId)
              .executeTakeFirst()
          )?.unique_id,
        ),
      ),
    )
    return {
      kind: this.kind,
      key: node.key,
      nodeId: node.id,
      made: fresh,
      ...(twinId !== undefined ? { twinNodeId: twinId } : {}),
      ...(idInUse ? { idInUse } : {}),
      ...(ruleCopied ? { ruleCopied } : {}),
      level: node.level,
      contentTypeKey: typeKey,
      parentKey: parent && parent.id !== SystemNodes.Root ? parent.key : null,
      sharedHead: sharedHead?.id ?? null,
      baseEvent: wd.baseEventId,
      ...(keptBefore ? { kept: [...keptBefore.keys()] } : {}),
      fields,
      published: {
        base:
          held === undefined || held.base_published === null
            ? null
            : fromDbBool(held.base_published),
        mine: wd.published,
        theirs: fresh ? false : fromDbBool(document?.published),
        here: publishedHere,
        sharedEdited: fresh ? false : fromDbBool(document?.edited),
      },
      cultures,
      ...(liveElsewhere.length > 0 ? { liveElsewhere } : {}),
      above: node.path
        .split(',')
        .map(Number)
        .filter((id) => id > 0 && id !== node.id)
        .reverse(),
      trashed: node.trashed,
      ...(node.trashed && !wd.created && (await this.#madeBeforeMain(node.id))
        ? { madeInBoth: true }
        : {}),
    }
  }

  /** Whether the workspace has a version from before Main's first: it made the item, and then Main did. */
  async #madeBeforeMain(nodeId: number): Promise<boolean> {
    const first = (workspace: number | null) =>
      this.#db.q
        .selectFrom('content_version')
        .select((eb) => eb.fn.min('id').as('id'))
        .where('node_id', '=', nodeId)
        .where('workspace_id', workspace === null ? 'is' : '=', workspace)
        .executeTakeFirst()
    const [own, main] = [await first(this.#workspace as number), await first(null)]
    return own?.id != null && main?.id != null && Number(own.id) < Number(main.id)
  }

  /** Story 460: who may see a page as this workspace set it: undefined where it set nothing. */
  async workspaceAccess(key: string): Promise<PageAccess | null | undefined> {
    const workspace = this.#workspace
    if (workspace === undefined) return undefined
    const node = await this.#nodes.byKey(key)
    if (!node || !this.sees(node)) return undefined
    const row = (
      await this.#db.q
        .selectFrom('workspace_document')
        .select('access')
        .where('workspace_id', '=', workspace)
        .where('node_id', '=', node.id)
        .execute()
    )[0]
    return storedAccess(row?.access)
  }

  /** Story 1010: the rule a page made in this workspace was copied with, if any. */
  async ruleCopied(key: string): Promise<PageAccess | null> {
    const node = await this.#nodes.byKey(key)
    if (this.#workspace === undefined || node?.workspaceId !== this.#workspace) return null
    const row = await this.#db.q
      .selectFrom('workspace_document')
      .select('base_access')
      .where('workspace_id', '=', this.#workspace)
      .where('node_id', '=', node.id)
      .executeTakeFirst()
    return storedAccess(row?.base_access) ?? null
  }

  /** Who may see and change a media item, by its own setting. False for one it cannot see. */
  async setMediaAccess(
    key: string,
    policies: Pick<MediaItemAccess, 'readPolicy' | 'writePolicy'>,
  ): Promise<boolean> {
    return new MediaAccessRepository(this.#db, { workspace: this.#workspace }).setItemAccess(
      key,
      policies,
    )
  }

  /**
   * Story 460: who may see a page, set in this workspace, or `null` to remove Main's. The
   * first time, Main's rule then is kept as its merge base; for one made there as a copy, the rule
   * it was `copied` with (story 1010). False for a page it cannot see.
   */
  async setWorkspaceAccess(
    key: string,
    access: PageAccess | null,
    { copied = false }: { copied?: boolean } = {},
  ): Promise<boolean> {
    const workspace = this.#workspace
    if (workspace === undefined) throw new WorkspaceRefusedError('Only a workspace holds a rule.')
    const node = await this.#nodes.byKey(key)
    if (!node || !this.sees(node)) return false
    await this.#touch(node)
    const row = (
      await this.#db.q
        .selectFrom('workspace_document')
        .select('access')
        .where('workspace_id', '=', workspace)
        .where('node_id', '=', node.id)
        .execute()
    )[0]
    const base =
      row?.access === null || row?.access === undefined
        ? {
            base_access: JSON.stringify(
              copied ? access : await new PublicAccessRepository(this.#db).ruleOfNode(node.id),
            ),
          }
        : {}
    this.#written(node.id, 'workspace-row')
    await this.#db.q
      .updateTable('workspace_document')
      .set({ access: JSON.stringify(access), ...base })
      .where('workspace_id', '=', workspace)
      .where('node_id', '=', node.id)
      .execute()
    await workedIn(this.#db, workspace)
    return true
  }

  /**
   * Story 926: what fields of a page this workspace has are compared with at the publish, in place
   * of the version it began from: for one copied here from a workspace that began before.
   */
  async compareWith(key: string, fields: readonly MergeField[]): Promise<void> {
    const node = await this.#nodes.byKey(key)
    if (this.#workspace === undefined || !node || fields.length === 0) return
    const types = new Map(
      (await this.#propertyTypes((await this.#contentTypeNodeId(node.id)) as number)).map((p) => [
        p.alias,
        p.id,
      ]),
    )
    const kept: KeptBases = Object.fromEntries(
      fields.map(({ field, base, value }) => [
        field,
        { base: base ?? null, property: value && types.get(value.alias) },
      ]),
    )
    this.#written(node.id, 'workspace-row')
    await this.#db.q
      .updateTable('workspace_document')
      .set({ kept_bases: JSON.stringify(kept) })
      .where('workspace_id', '=', this.#workspace)
      .where('node_id', '=', node.id)
      .execute()
  }

  /**
   * Story 1131: the values a publish of a workspace saves in an item of Main's, where the two keep a
   * field by different editors: those of `taken` as Main's editor keeps them, and the rest as Main
   * has them, not as the workspace read them. Throws `NotKeptInMain` for one Main's can't hold.
   */
  async asMainKeeps(
    { key, values }: Pick<SaveDocumentInput, 'key' | 'values'>,
    workspace: number,
    taken: ReadonlySet<string>,
    convert?: ConvertValue,
  ): Promise<DocumentValue[]> {
    const kept = await this.#settled(`kept-in-main:${workspace}`, () =>
      keptInMain(this.#db, workspace, convert),
    )
    const node = kept && (await this.nodes.byKey(key))
    const contentTypeNodeId = node && (await this.#contentTypeNodeId(node.id))
    if (!kept || !contentTypeNodeId) return [...values]
    const types = new Map(
      (await this.#propertyTypes(contentTypeNodeId, { retired: true })).flatMap((p) => {
        const field = { id: p.id, editor: p.editorAlias }
        return kept.touches(field) ? [[p.alias, { ...field, name: p.name, row: p }] as const] : []
      }),
    )
    if (types.size === 0) return [...values]
    const fieldOf = (v: DocumentValue) =>
      `${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}${v.environment ? `|${v.environment}` : ''}`
    const out = values.flatMap((v) => {
      const field = types.get(v.alias)
      if (!field) return [v]
      if (!taken.has(fieldOf(v))) return []
      const at = { documentKey: normaliseUuid(key), culture: v.culture, segment: v.segment }
      try {
        return [{ ...v, value: kept.value(field, v.value, at) }]
      } catch (error) {
        const why = error instanceof Error ? error.message : String(error)
        throw new NotKeptInMain(why, field.name)
      }
    })
    const now = this.#valuesFromRows(
      await this.#currentValueRows(node.id),
      [...types.values()].map(({ row }) => row),
      await this.#languages(),
    )
    return [...out, ...now.filter((v) => !taken.has(fieldOf(v)))]
  }

  /** Main's latest event for a page, which a pending change is checked against (story 380). */
  async sharedHeadEvent(nodeId: number): Promise<number | null> {
    return (await this.#headEvent(nodeId))?.id ?? null
  }

  /**
   * Answers some or all of a page's conflicts in the workspace (story 380): it begins again
   * from Main's latest, keeping its own value where the answer is `mine` and taking Main's
   * where it is `theirs`. One not answered keeps what it was compared with (story 907).
   */
  async rebaseWorkspacePage(
    key: string,
    asked: Readonly<Record<string, 'mine' | 'theirs'>>,
    /** What each was shown with (`shownAs`), where whoever answers says: another now is refused. */
    against: Readonly<Record<string, unknown>> = {},
  ): Promise<boolean> {
    const workspace = this.#workspace
    if (workspace === undefined) throw new WorkspaceRefusedError('Only a workspace rebases a page.')
    return this.#withTree(() =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        const node = await repo.nodes.byKey(key)
        const wd = node ? await repo.#workspaceDocument(node.id) : undefined
        if (!node || !wd || wd.created) return false
        const merge = await repo.#mergePage(node, wd)
        const outdated = Object.keys(asked).filter((name) => {
          const now = merge.fields.find((f) => f.field === name)
          return against[name] !== undefined && against[name] !== shownAs(now?.mine, now?.theirs)
        })
        if (outdated.length > 0) throw new AnswerOutdatedError(outdated)
        // Story 463: what Main changed and the workspace did not is Main's, as the merge
        // would take it, before the base moves past it; the person's answers decide the rest.
        const answers: Record<string, 'mine' | 'theirs'> = {}
        for (const field of merge.fields)
          if (
            field.base !== undefined &&
            sameValue(field.mine, field.base) &&
            !sameValue(field.theirs, field.base)
          )
            answers[field.field] = 'theirs'
        Object.assign(answers, asked)
        const open = merge.fields.filter(
          (f) =>
            !answers[f.field] &&
            f.base !== undefined &&
            threeWay(f.mine, f.theirs, { value: f.base }) === 'ask',
        )
        const head = await repo.#headEvent(node.id)
        // Story 439: answered, what a staged change found is the base no longer.
        await new WorkspaceRepository(tx).clearStagedBases(workspace, node.key)
        const types = new Map(
          (await repo.#propertyTypes((await repo.#contentTypeNodeId(node.id)) as number)).map(
            (p) => [p.alias, p],
          ),
        )
        const kept: KeptBases = Object.fromEntries(
          open.map(({ field, base, value }) => [
            field,
            { base: base ?? null, property: value && types.get(value.alias)?.id },
          ]),
        )
        await tx.q
          .updateTable('workspace_document')
          .set({
            base_event_id: head?.id ?? null,
            kept_bases: open.length > 0 ? JSON.stringify(kept) : null,
          })
          .where('workspace_id', '=', workspace)
          .where('node_id', '=', node.id)
          .execute()
        const languages = await repo.#languages()
        for (const field of merge.fields) {
          const value = field.value
          if (answers[field.field] !== 'theirs' || !value) continue
          // Taking Main's: the workspace's own rows for the field go, so it reads Main's.
          const type = field.property ?? types.get(value.alias)
          if (!type) continue
          const languageId = value.culture
            ? (languages.find((l) => l.isoCode.toLowerCase() === value.culture?.toLowerCase())
                ?.id ?? null)
            : null
          await tx.q
            .deleteFrom('property_value')
            .where('workspace_id', '=', workspace)
            .where('node_id', '=', node.id)
            .where('property_type_id', '=', type.id)
            .where('language_id', languageId === null ? 'is' : '=', languageId)
            .where('segment', value.segment === null ? 'is' : '=', value.segment)
            .where(
              'environment',
              value.environment ? '=' : 'is',
              (value.environment ?? null) as string,
            )
            .execute()
        }
        // A language's name taken from Main is the workspace's for that language now.
        for (const field of merge.fields) {
          if (!field.field.startsWith('@name:') || answers[field.field] !== 'theirs') continue
          const language = languages.find(
            (l) => l.isoCode.toLowerCase() === field.field.slice(6).toLowerCase(),
          )
          if (!language) continue
          await tx.q
            .updateTable('workspace_document_culture')
            .set({ name: String(field.theirs ?? '') })
            .where('workspace_id', '=', workspace)
            .where('node_id', '=', node.id)
            .where('language_id', '=', language.id)
            .execute()
        }
        // Story 460: Main's rule taken is the workspace's no more; its own kept is based on Main's now.
        const held = (
          await tx.q
            .selectFrom('workspace_document')
            .select('access')
            .where('workspace_id', '=', workspace)
            .where('node_id', '=', node.id)
            .execute()
        )[0]
        if (held?.access !== null && held?.access !== undefined) {
          const theirs = answers['@access'] === 'theirs'
          const asking = open.find((f) => f.field === '@access')
          await tx.q
            .updateTable('workspace_document')
            .set(
              theirs
                ? { access: null, base_access: null }
                : {
                    base_access: JSON.stringify(
                      asking
                        ? (asking.base ?? null)
                        : await new PublicAccessRepository(tx).ruleOfNode(node.id),
                    ),
                  },
            )
            .where('workspace_id', '=', workspace)
            .where('node_id', '=', node.id)
            .execute()
        }
        if (answers['@name'] === 'theirs' && head)
          await repo.#insertWorkspaceEvent(node.id, 'save', head.name, undefined)
        return true
      }),
    )
  }

  /**
   * A page made in a workspace becomes Main's (story 380): its node is a
   * document of the site's again, and the workspace's own rows for it go, the
   * merge writing it as a Main save next. Called inside the merge.
   */
  /** Whether a page is of a type only its workspace has (story 376). */
  async madeOfWorkspaceType(nodeId: number): Promise<boolean> {
    return (await this.ofWorkspaceTypes([nodeId])).size > 0
  }

  /** Those of these pages of a type only a workspace has. */
  async ofWorkspaceTypes(nodeIds: readonly number[]): Promise<Set<number>> {
    const out = new Set<number>()
    for (const some of inChunks(nodeIds))
      for (const row of await this.#db.q
        .selectFrom('content as c')
        .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
        .select('c.node_id')
        .where('c.node_id', 'in', some)
        .where('ct.workspace_id', 'is not', null)
        .execute())
        out.add(Number(row.node_id))
    return out
  }

  async #typeOfAlias(alias: string): Promise<{ id: number } | undefined> {
    const row = await this.#db.q
      .selectFrom('content_type')
      .select('node_id as id')
      .where('alias', '=', alias)
      .where('workspace_id', 'is', null)
      .where('retired_at', 'is', null)
      .executeTakeFirst()
    return row && { id: Number(row.id) }
  }

  async adoptWorkspacePages(nodeIds: readonly number[]): Promise<void> {
    await intoMains(this.#db, nodeIds)
    await placeMade(this.#db, nodeIds)
    for (const ids of inChunks(nodeIds)) await this.#adopt(ids)
  }

  async #adopt(nodeIds: number[]): Promise<void> {
    // A page of a type made in the workspace takes Main's type of that key, which
    // the merge's files have just made (story 376).
    const types = await this.#db.q
      .selectFrom('content as c')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .select(['ct.node_id', 'ct.origin_key', 'ct.alias'])
      .distinct()
      .where('c.node_id', 'in', nodeIds)
      .where('ct.workspace_id', 'is not', null)
      .execute()
    for (const type of types) {
      // Or of its alias: one made again is the type Main had, which keeps its key (story 903).
      const shared =
        (type.origin_key ? await this.#nodes.byKey(String(type.origin_key)) : undefined) ??
        (await this.#typeOfAlias(String(type.alias)))
      if (shared)
        await this.#db.q
          .updateTable('content')
          .set({ content_type_id: shared.id })
          .where('node_id', 'in', nodeIds)
          .where('content_type_id', '=', type.node_id)
          .execute()
    }
    const versions = () =>
      this.#db.q
        .selectFrom('content_version')
        .select('id')
        .where('node_id', 'in', nodeIds)
        .where('workspace_id', 'is not', null)
    await this.#db.q
      .deleteFrom('property_value')
      .where('node_id', 'in', nodeIds)
      .where('workspace_id', 'is not', null)
      .execute()
    await this.#db.q
      .deleteFrom('content_version_culture_variation')
      .where('version_id', 'in', versions())
      .execute()
    await this.#db.q.deleteFrom('document_version').where('id', 'in', versions()).execute()
    await this.#db.q
      .deleteFrom('content_version')
      .where('node_id', 'in', nodeIds)
      .where('workspace_id', 'is not', null)
      .execute()
    for (const table of ['workspace_document_culture', 'workspace_document'] as const)
      await this.#db.q.deleteFrom(table).where('node_id', 'in', nodeIds).execute()
    await this.#db.q
      .updateTable('node')
      .set({ node_object_type: this.objectType, workspace_id: null })
      .where('id', 'in', nodeIds)
      .execute()
  }

  /**
   * Records a move, reorder or delete of a Main page, to be done at merge, with
   * where the page stood then, so the merge can tell what Main did since (story
   * 380). The latest of a kind stands for the page, and one moved after it was binned is moved.
   */
  async #recordPending(
    node: NodeRow,
    kind: 'move' | 'sort' | 'trash' | 'delete',
    change: { targetParentId?: number | null; sortOrder?: number | null; userId?: number } = {},
  ): Promise<void> {
    const workspace = this.#workspace as number
    await this.#db.q
      .deleteFrom('workspace_pending')
      .where('workspace_id', '=', workspace)
      .where('node_id', '=', node.id)
      .where('kind', 'in', kind === 'move' ? ['move', 'trash'] : [kind])
      .execute()
    await this.#db.q
      .insertInto('workspace_pending')
      .values({
        workspace_id: workspace,
        node_id: node.id,
        kind,
        target_parent_id: change.targetParentId ?? null,
        sort_order: change.sortOrder ?? null,
        user_id: change.userId ?? null,
        recorded_at: DbDate.toDb(new Date()),
        // Story 935: one in the bin, however deep, stood in the bin.
        base_parent_id: node.trashed ? binOf(node) : node.parentId,
        base_sort_order: node.sortOrder,
        // Main has no version of a page made here to have moved on from.
        base_event_id:
          node.workspaceId === workspace ? null : ((await this.#headEvent(node.id))?.id ?? null),
        name: node.text,
      })
      .execute()
  }

  /** The same for many pages put in another order. */
  async #recordSorts(sorts: ReadonlyArray<{ node: NodeRow; sortOrder: number }>): Promise<void> {
    const workspace = this.#workspace as number
    const pages = new ReadAhead()
    pages.expect(
      'id',
      sorts.map(({ node }) => node.id),
    )
    const reader = this.reading({ pages })
    for (const some of inChunks(sorts)) {
      await this.#db.q
        .deleteFrom('workspace_pending')
        .where('workspace_id', '=', workspace)
        .where(
          'node_id',
          'in',
          some.map(({ node }) => node.id),
        )
        .where('kind', '=', 'sort')
        .execute()
      const rows = []
      for (const { node, sortOrder } of some)
        rows.push({
          workspace_id: workspace,
          node_id: node.id,
          kind: 'sort',
          target_parent_id: null,
          sort_order: sortOrder,
          user_id: null,
          recorded_at: DbDate.toDb(new Date()),
          base_parent_id: node.parentId,
          base_sort_order: node.sortOrder,
          base_event_id: (await reader.#headEvent(node.id))?.id ?? null,
          name: node.text,
        })
      await this.#db.q.insertInto('workspace_pending').values(rows).execute()
    }
  }

  // ---------------------------------------------------------------- reads

  async byKey(key: string): Promise<DocumentAggregate | undefined> {
    const node = await this.#nodes.byKey(key)
    if (!node || !this.sees(node)) return undefined
    return this.#load(node)
  }

  /**
   * An item as the back office edits it: its blocks say which languages they show in,
   * where what is stored leaves it unsaid (story 597).
   */
  async forEditor(item: DocumentAggregate): Promise<DocumentAggregate> {
    const held = item.values.flatMap((v) =>
      v.editorAlias && BLOCK_EDITORS.has(v.editorAlias)
        ? [{ alias: v.alias, editorAlias: v.editorAlias }]
        : [],
    )
    if (held.length === 0) return item
    const elementType = await this.#elementTypesFor(held, item.values)
    const languages = item.variants.some((v) => v.culture)
      ? (await this.#languages()).map((l) => l.isoCode)
      : [null]
    return {
      ...item,
      values: item.values.map((v) =>
        v.editorAlias && BLOCK_EDITORS.has(v.editorAlias)
          ? {
              ...v,
              value: withBlocksExposed(
                v.value,
                v.culture ? [v.culture] : languages,
                (key) => elementType(key)?.variesByCulture === true,
              ),
            }
          : v,
      ),
    }
  }

  async load(node: NodeRow): Promise<DocumentAggregate | undefined> {
    return this.#load(node)
  }

  /** A page of children, leaving out `excludeKeys` from the page and the total alike. */
  async children(
    parentKey: string | null,
    skip: number,
    take: number,
    excludeKeys: readonly string[] = [],
  ): Promise<Page<NodeRow>> {
    const parentId = parentKey ? (await this.#nodes.byKey(parentKey))?.id : SystemNodes.Root
    if (parentId === undefined) return { total: 0, items: [] }
    return this.#nodes.children(
      parentId,
      this.objectType,
      skip,
      take,
      false,
      excludeKeys,
      this.#workspace,
    )
  }

  /** All that is directly below a parent, in order, however many; `inBin`: also where that is in the bin. */
  async everyChild(parentKey: string | null, { inBin = false } = {}): Promise<NodeRow[]> {
    const every = Number.MAX_SAFE_INTEGER
    const parent = inBin && parentKey ? await this.#nodes.byKey(parentKey) : undefined
    if (!parent?.trashed) return (await this.children(parentKey, 0, every)).items
    const { items } = await this.trashed(parentKey, 0, every)
    if (this.#workspace === undefined || (await this.placeOf(parent)).binned) return items
    // The workspace has it out of the bin: with what it made there, without what stays binned.
    const all = [...items, ...(await this.children(parentKey, 0, every)).items]
    const places = await this.placesOf(all)
    return all
      .filter((row) => !places.get(row.id)?.binned)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
  }

  /** The order of a parent's children, by key, as a change records it (story 1215). */
  async childOrder(parentKey: string | null, where?: { inBin?: boolean }): Promise<string[]> {
    return (await this.everyChild(parentKey, where)).map(({ key }) => normaliseUuid(key))
  }

  /** All of a parent's children, each with the number it has: in a workspace, as its publish leaves them. */
  async placedChildren(parentKey: string | null, where?: { inBin?: boolean }): Promise<NodeRow[]> {
    const items = await this.everyChild(parentKey, where)
    const parentId = parentKey ? (await this.#nodes.byKey(parentKey))?.id : SystemNodes.Root
    if (this.#workspace === undefined || parentId === undefined) return items
    return asPlaced(this.#db, this.#workspace, parentId, this.objectType, items)
  }

  async #movedInto(parentId: number): Promise<Set<number>> {
    return this.#workspace === undefined
      ? new Set()
      : movedInto(this.#db, this.#workspace, parentId, this.objectType)
  }

  /** What the workspace moves below a parent, or brings back there from the recycle bin. */
  async movedIn(parentKey: string | null): Promise<NodeRow[]> {
    const parentId = parentKey ? (await this.#nodes.byKey(parentKey))?.id : SystemNodes.Root
    return parentId === undefined ? [] : this.#nodes.byIds([...(await this.#movedInto(parentId))])
  }

  /** All that will be below a parent once the workspace is published, in that order, with what places each. */
  async leftBelow(parentKey: string | null): Promise<LeftBelow[]> {
    if (this.#workspace === undefined) throw new Error('Only a workspace leaves an order.')
    const parent = parentKey ? await this.#nodes.byKey(parentKey) : undefined
    const parentId = parentKey ? parent?.id : SystemNodes.Root
    if (parentId === undefined) return []
    const comesOut = parent?.trashed === true && !(await this.placeOf(parent)).binned
    const items = await this.everyChild(parentKey, { inBin: comesOut })
    return leftBelow(this.#db, this.#workspace, parentId, this.objectType, items)
  }

  /** The recycle bin's tree: trashed documents, top level being what was trashed directly. */
  async trashed(parentKey: string | null, skip: number, take: number): Promise<Page<NodeRow>> {
    const parentId = parentKey ? (await this.#nodes.byKey(parentKey))?.id : this.#recycleBin
    if (parentId === undefined) return { total: 0, items: [] }
    return this.#nodes.children(parentId, this.objectType, skip, take, true, [], this.#workspace)
  }

  siblings(key: string, before: number, after: number) {
    return this.#nodes.siblings(key, this.objectType, before, after)
  }

  async search(
    query: string,
    options: {
      trashed?: boolean
      parentKey?: string | null
      typeKeys?: readonly string[]
      skip: number
      take: number
    },
  ): Promise<Page<NodeRow>> {
    const parentId = options.parentKey
      ? (await this.#nodes.byKey(options.parentKey))?.id
      : undefined
    if (options.parentKey && parentId === undefined) return { total: 0, items: [] }
    return this.#nodes.search(this.objectType, query, {
      ...options,
      parentId,
      fullText: this.kind === 'document' || this.kind === 'media',
    })
  }

  /**
   * Story 592: a page's history as the History tab and `content history` read it: each
   * version with the properties it changed in each language (`@name` for a name) and the
   * languages it published or brought back; what each language serves; and the saves
   * cleanup removed, as it recorded them. Oldest first.
   */
  async history(key: string): Promise<PageHistory | undefined> {
    const node = await this.#nodes.byKey(key)
    if (!node) return undefined
    const languages = await this.#languages()
    const iso = (id: unknown) =>
      id === null || id === undefined
        ? null
        : (languages.find((l) => l.id === Number(id))?.isoCode ?? null)
    const versions = await this.versionsHere(key)
    const ids = versions.map((v) => Number(v.id))
    const own = new Set(versions.filter((v) => v.workspace).map((v) => Number(v.id)))
    const workspace = this.#workspace
    const changes = new Map<number, Array<{ alias: string; culture: string | null }>>()
    const add = (eventId: number, alias: string, culture: string | null) => {
      const list = changes.get(eventId) ?? []
      if (!list.some((c) => c.alias === alias && c.culture === culture))
        list.push({ alias, culture })
      changes.set(eventId, list)
    }
    const writtenShared = new Map<string, boolean>()
    for (const row of await this.#db.q
      .selectFrom('property_value as pv')
      .innerJoin('property_type as p', 'p.id', 'pv.property_type_id')
      .select(['pv.event_id', 'p.alias', 'pv.language_id'])
      .where('pv.node_id', '=', node.id)
      .where((eb) =>
        workspace === undefined
          ? eb('pv.workspace_id', 'is', null)
          : eb.or([eb('pv.workspace_id', 'is', null), eb('pv.workspace_id', '=', workspace)]),
      )
      .where('pv.segment', 'is', null)
      .orderBy('pv.event_id')
      .orderBy('pv.id')
      .execute()) {
      // Story 599: as it was written. What a change of language setting wrote again at the
      // same version, and what a save cleared of the old setting, is not what it changed.
      const eventId = Number(row.event_id)
      const id = `${eventId}|${String(row.alias)}`
      const shared = row.language_id === null
      if (!writtenShared.has(id)) writtenShared.set(id, shared)
      if (writtenShared.get(id) === shared) add(eventId, String(row.alias), iso(row.language_id))
    }
    const names =
      ids.length === 0
        ? []
        : await this.#db.q
            .selectFrom('content_version_culture_variation')
            .select(['version_id', 'language_id', 'name'])
            .where('version_id', 'in', ids)
            .orderBy('version_id')
            .execute()
    const texts =
      ids.length === 0
        ? []
        : await this.#db.q
            .selectFrom('content_version')
            .select(['id', 'text'])
            .where('id', 'in', ids)
            .orderBy('id')
            .execute()
    // Story 691: a workspace's own versions follow on from its own, Main's from Main's.
    const mainNames = new Map<number | null, string | null>()
    const ownNames = new Map<number | null, string | null>()
    const ascending = [...ids].sort((a, b) => a - b)
    for (const id of ascending) {
      if (own.has(id) && ownNames.size === 0) for (const [k, v] of mainNames) ownNames.set(k, v)
      const lastName = own.has(id) ? ownNames : mainNames
      const text = texts.find((t) => Number(t.id) === id)?.text ?? null
      if (
        lastName.has(null) &&
        lastName.get(null) !== text &&
        !names.some((n) => Number(n.version_id) === id)
      )
        add(id, '@name', null)
      lastName.set(null, text)
      for (const n of names.filter((n) => Number(n.version_id) === id)) {
        const language = Number(n.language_id)
        if (lastName.has(language) && lastName.get(language) !== n.name)
          add(id, '@name', iso(language))
        lastName.set(language, n.name as string | null)
      }
    }
    const covered = new Map<number, string[]>()
    if (ids.length > 0)
      for (const row of await this.#db.q
        .selectFrom('content_version_language')
        .select(['version_id', 'language_id'])
        .where('version_id', 'in', ids)
        .execute()) {
        const culture = iso(row.language_id)
        if (culture)
          covered.set(Number(row.version_id), [
            ...(covered.get(Number(row.version_id)) ?? []),
            culture,
          ])
      }
    const live: Record<string, string> = {}
    for (const row of await this.#db.q
      .selectFrom('document_culture_variation')
      .select(['language_id', 'published_event_id'])
      .where('node_id', '=', node.id)
      .where('published', '=', this.#db.dialect.boolValue(true) as boolean)
      .execute()) {
      const culture = iso(row.language_id)
      if (culture && row.published_event_id !== null) live[culture] = String(row.published_event_id)
    }
    const published = versions.find((v) => v.isCurrentPublished)
    const records = await this.#db.q
      .selectFrom('content_version_record as r')
      .leftJoin('user_account as u', 'u.id', 'r.user_id')
      .select(['r.id', 'r.version_id', 'r.kind', 'r.version_date', 'u.key as user_key'])
      .where('r.node_id', '=', node.id)
      .orderBy('r.version_id')
      .execute()
    const recordChanges =
      records.length === 0
        ? []
        : await this.#db.q
            .selectFrom('content_version_record_change as c')
            .leftJoin('property_type as p', 'p.id', 'c.property_type_id')
            .select(['c.record_id', 'p.alias', 'c.language_id'])
            .where(
              'c.record_id',
              'in',
              records.map((r) => Number(r.id)),
            )
            .execute()
    return {
      key: node.key,
      name: node.text ?? node.key,
      varies: languages.length > 1 && (await this.#nodeVaries(node.id)),
      live: { page: published?.id ?? null, cultures: live },
      versions: [...versions].reverse().map((v) => ({
        ...v,
        changes: changes.get(Number(v.id)) ?? [],
        cultures: covered.get(Number(v.id)) ?? [],
      })),
      records: records.map((r) => ({
        versionId: String(r.version_id),
        kind: (r.kind as EventKind | null) ?? 'save',
        versionDate: DbDate.fromDb(r.version_date) ?? new Date(0),
        userKey: r.user_key ? normaliseUuid(String(r.user_key)) : null,
        changes: recordChanges
          .filter((c) => Number(c.record_id) === Number(r.id))
          .map((c) => ({ alias: String(c.alias ?? '@name'), culture: iso(c.language_id) })),
      })),
    }
  }

  /** Whether it varies by language: by its rows, else, as one made in a workspace has none, by its type. */
  async #nodeVaries(nodeId: number): Promise<boolean> {
    const rows = await this.#db.q
      .selectFrom('document_culture_variation')
      .select('id')
      .where('node_id', '=', nodeId)
      .limit(1)
      .execute()
    return rows.length > 0 || (await this.#variesByCulture(nodeId))
  }

  /** Story 592: each language's name at a version of media, as it copied them. */
  async namesAt(versionId: string): Promise<Record<string, string>> {
    const languages = await this.#languages()
    const out: Record<string, string> = {}
    for (const row of await this.#db.q
      .selectFrom('content_version_culture_variation')
      .select(['language_id', 'name'])
      .where('version_id', '=', Number(versionId))
      .execute()) {
      const culture = languages.find((l) => l.id === Number(row.language_id))?.isoCode
      if (culture) out[culture] = String(row.name ?? '')
    }
    return out
  }

  async versions(key: string): Promise<DocumentVersionSummary[]> {
    const node = await this.#nodes.byKey(key)
    if (!node || !this.sees(node)) return []
    const rows =
      (await this.#read('id', 'versions', node.id, async (ids) =>
        grouped(
          await this.#db.q
            .selectFrom('content_version as cv')
            .innerJoin('document_version as dv', 'dv.id', 'cv.id')
            .leftJoin('user_account as u', 'u.id', 'cv.user_id')
            .select([
              'cv.node_id',
              'cv.id',
              'cv.kind',
              'cv.version_date',
              'cv.current',
              'cv.prevent_cleanup',
              'cv.rolled_back_to',
              'dv.published',
              'u.key as user_key',
            ])
            .where('cv.node_id', 'in', ids)
            .where('cv.workspace_id', 'is', null)
            .orderBy('cv.id', 'desc')
            .execute(),
          (row) => Number(row.node_id),
        ),
      )) ?? []
    return rows.map((row) => this.#versionSummary(node.key, row))
  }

  #versionSummary(documentKey: string, row: Record<string, unknown>): DocumentVersionSummary {
    const rolledBackTo = DbDate.fromDb(row.rolled_back_to as string | Date | null)
    return {
      id: String(row.id),
      documentKey,
      versionDate: DbDate.fromDb(row.version_date as string | Date) ?? new Date(0),
      isCurrentDraft: fromDbBool(row.current as boolean),
      isCurrentPublished: fromDbBool(row.published as boolean),
      preventCleanup: fromDbBool(row.prevent_cleanup as boolean),
      userKey: row.user_key ? normaliseUuid(String(row.user_key)) : null,
      culture: null,
      kind: String(row.kind) as EventKind,
      ...(rolledBackTo ? { rolledBackTo } : {}),
    }
  }

  /**
   * Story 691: the versions as this scope has them, newest first: Main's, and in a workspace
   * its own besides, marked `workspace`, its newest the draft where it has one.
   */
  async versionsHere(key: string): Promise<DocumentVersionSummary[]> {
    const main = await this.versions(key)
    const workspace = this.#workspace
    if (workspace === undefined) return main
    const node = await this.#nodes.byKey(key)
    if (!node) return []
    const own = (
      await this.#db.q
        .selectFrom('content_version as cv')
        .innerJoin('document_version as dv', 'dv.id', 'cv.id')
        .leftJoin('user_account as u', 'u.id', 'cv.user_id')
        .select([
          'cv.id',
          'cv.kind',
          'cv.version_date',
          'cv.current',
          'cv.prevent_cleanup',
          'cv.rolled_back_to',
          'dv.published',
          'u.key as user_key',
        ])
        .where('cv.node_id', '=', node.id)
        .where('cv.workspace_id', '=', workspace)
        .orderBy('cv.id', 'desc')
        .execute()
    ).map((row) => ({
      ...this.#versionSummary(node.key, row),
      isCurrentDraft: false,
      isCurrentPublished: false,
      workspace: true,
    }))
    const [head] = own
    if (head) head.isCurrentDraft = true
    return [...own, ...main.map((v) => (head ? { ...v, isCurrentDraft: false } : v))].sort(
      (a, b) => Number(b.id) - Number(a.id),
    )
  }

  /** The version of Main's this workspace's copy of an item stands on; null where it has none. */
  async workspaceBase(key: string): Promise<string | null> {
    const node = await this.#nodes.byKey(key)
    const base = node && (await this.#workspaceDocument(node.id))?.baseEventId
    return base ? String(base) : null
  }

  /**
   * Story 691: the fields Main changed between a version, Main's or a workspace's, and now:
   * Main's value now differs from what it held then. `@name` is the name.
   */
  async changedInMainSince(
    versionId: string,
  ): Promise<Array<{ alias: string; culture: string | null }>> {
    const target = await this.#db.q
      .selectFrom('content_version')
      .select(['node_id'])
      .where('id', '=', Number(versionId))
      .executeTakeFirst()
    if (!target) return []
    const nodeId = Number(target.node_id)
    const contentTypeNodeId = await this.#contentTypeNodeId(nodeId)
    if (!contentTypeNodeId) return []
    const aliases = new Map(
      (await this.#propertyTypes(contentTypeNodeId)).map((p) => [p.id, p.alias]),
    )
    const languages = await this.#languages()
    const iso = (id: number | null) =>
      id === null ? null : (languages.find((l) => l.id === id)?.isoCode ?? null)
    const plain = (row: ValueRow) => row.segment === null && row.environment === null
    const then = (await this.#valueRowsAsOf(nodeId, { eventId: Number(versionId) })).filter(plain)
    const now = (await this.#currentValueRows(nodeId)).filter(plain)
    const out = new Map<string, { alias: string; culture: string | null }>()
    const mark = (propertyTypeId: number, languageId: number | null) => {
      const alias = aliases.get(propertyTypeId)
      if (alias) out.set(`${alias}\u0000${languageId ?? ''}`, { alias, culture: iso(languageId) })
    }
    for (const row of now) {
      const was = then.find((t) => sameKey(t, row))
      if (!was || !sameStored(was, row)) mark(row.propertyTypeId, row.languageId)
    }
    for (const row of then)
      if (!now.some((n) => sameKey(n, row))) mark(row.propertyTypeId, row.languageId)
    const mainEvent = async (upTo?: number) =>
      this.#db.q
        .selectFrom('content_version')
        .select(['id', 'text'])
        .where('node_id', '=', nodeId)
        .where('workspace_id', 'is', null)
        .$if(upTo !== undefined, (q) => q.where('id', '<=', upTo as number))
        .orderBy('id', 'desc')
        .limit(1)
        .executeTakeFirst()
    const [was, is] = [await mainEvent(Number(versionId)), await mainEvent()]
    if (was && is && was.id !== is.id) {
      const names = async (id: unknown) =>
        new Map(
          (
            await this.#db.q
              .selectFrom('content_version_culture_variation')
              .select(['language_id', 'name'])
              .where('version_id', '=', Number(id))
              .execute()
          ).map((r) => [Number(r.language_id), String(r.name ?? '')]),
        )
      const [before, after] = [await names(was.id), await names(is.id)]
      if (after.size === 0 && (was.text ?? '') !== (is.text ?? ''))
        out.set('@name\u0000', { alias: '@name', culture: null })
      for (const [id, name] of after)
        if (before.get(id) !== name)
          out.set(`@name\u0000${id}`, { alias: '@name', culture: iso(id) })
    }
    return [...out.values()]
  }

  /**
   * Every published document with the values of its published version, for the
   * published cache. A node reads as-of its own schema state, so a conversion
   * appended by a newer deployment is invisible to it.
   */
  /** Every published node of this kind, for the published cache. Elements too. */
  async loadPublished(asOfSchemaStateId?: number): Promise<PublishedNodeRow[]> {
    if (this.#workspace !== undefined) return this.#workspacePublished(asOfSchemaStateId)
    const t = this.#db.dialect.boolValue(true) as boolean
    const f = this.#db.dialect.boolValue(false) as boolean
    const rows = await this.#db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .innerJoin('document as d', 'd.node_id', 'n.id')
      .innerJoin('content_version as cv', 'cv.node_id', 'n.id')
      .innerJoin('document_version as dv', (join) =>
        join.onRef('dv.id', '=', 'cv.id').on('dv.published', '=', t),
      )
      .select([
        'n.id',
        'n.unique_id',
        'n.parent_id',
        'n.level',
        'n.path',
        'n.sort_order',
        'n.create_date',
        'cv.id as event_id',
        'cv.text as name',
        'cv.version_date',
        'ct.alias as content_type_alias',
        'c.content_type_id',
      ])
      .where('d.published', '=', t)
      .where('n.trashed', '=', f)
      .where('n.node_object_type', '=', this.objectType)
      .orderBy('n.level')
      .orderBy('n.sort_order')
      .orderBy('n.id')
      .execute()
    const languages = await this.#languages()
    // Read in slices rather than per node: a large site is tens of thousands
    // of nodes, and a query each is most of a rebuild's time.
    const typesById = new Map<number, PropertyTypeRow[]>()
    const culturesById = new Map<number, PublishedCulture[]>()
    const historyById = new Map<number, ValueRow[]>()
    for (const slice of slices(rows.map((row) => Number(row.id)))) {
      // SQLite reads without giving the thread up: let waiting requests in.
      await giveWay()
      for (const [id, cultures] of await this.#publishedCultureEventsFor(slice))
        culturesById.set(id, cultures)
      for (const [id, history] of await this.#valueHistoryFor(slice, asOfSchemaStateId))
        historyById.set(id, history)
    }
    const published: PublishedNodeRow[] = []
    for (const [index, row] of rows.entries()) {
      if (index % 250 === 0) await giveWay()
      const typeId = Number(row.content_type_id)
      if (!typesById.has(typeId))
        // A pending property is never rendered, even if a template asks for it.
        typesById.set(
          typeId,
          (await this.#propertyTypes(typeId)).filter((p) => !p.pending),
        )
      const propertyTypes = typesById.get(typeId) as PropertyTypeRow[]
      const cultures = culturesById.get(Number(row.id)) ?? []
      const latest = Math.max(Number(row.event_id), ...cultures.map((c) => c.eventId))
      const history = (historyById.get(Number(row.id)) ?? []).filter((v) => v.eventId <= latest)
      const values = this.#valuesFromRows(
        publishedValueRows(history, Number(row.event_id), cultures),
        propertyTypes,
        languages,
      )
      published.push({
        id: Number(row.id),
        key: normaliseUuid(String(row.unique_id)),
        parentId: Number(row.parent_id),
        level: Number(row.level),
        path: String(row.path),
        sortOrder: Number(row.sort_order),
        name: String(row.name ?? ''),
        contentTypeAlias: String(row.content_type_alias),
        createDate: DbDate.fromDb(row.create_date) ?? new Date(),
        updateDate: DbDate.fromDb(row.version_date) ?? new Date(),
        cultures: cultures.map((c) => c.isoCode),
        names: Object.fromEntries(cultures.map((c) => [c.isoCode, c.name])),
        values,
      })
    }
    return published
  }

  /**
   * The site as a workspace has it (stories 379, 793): Main's published pages,
   * with each page the workspace changed as it left it, and each it made, since
   * they go live with it. One it took down, or that was not published when it
   * began and is not brought back, is not there. Its moves and deletes wait for
   * the merge.
   */
  async #workspacePublished(asOfSchemaStateId?: number): Promise<PublishedNodeRow[]> {
    const workspace = this.#workspace as number
    const shared = await this.inWorkspace(undefined).loadPublished(asOfSchemaStateId)
    const byId = new Map(shared.map((row) => [row.id, row]))
    const touched = await this.#db.q
      .selectFrom('workspace_document')
      .select('node_id')
      .where('workspace_id', '=', workspace)
      .execute()
    const own = new Set<string>()
    for (const { node_id } of touched) {
      const node = await this.#nodes.byId(Number(node_id))
      const wd = node ? await this.#workspaceDocument(node.id) : undefined
      if (!node || !wd || node.trashed) continue
      if (node.workspaceId === workspace) own.add(normaliseUuid(node.key))
      const row = (await this.#liveHere(node.id, wd))
        ? await this.#workspacePublishedRow(node, wd)
        : undefined
      if (row) byId.set(node.id, row)
      else byId.delete(node.id)
    }
    // Story 436: a key the workspace made its own of is its own, never Main's beside it.
    for (const row of shared)
      if (own.has(normaliseUuid(row.key)) && byId.get(row.id) === row) byId.delete(row.id)
    return [...byId.values()].sort(
      (a, b) => a.level - b.level || a.sortOrder - b.sortOrder || a.id - b.id,
    )
  }

  /** One page as it goes live with the workspace: its own version, or Main's as it began. */
  async #workspacePublishedRow(
    node: NodeRow,
    wd: WorkspaceDocumentRow,
  ): Promise<PublishedNodeRow | undefined> {
    const workspace = this.#workspace as number
    const head = await this.#workspaceHead(node.id)
    const eventId = head ? Number(head.id) : wd.publishedEventId
    if (eventId === null) return undefined
    const event = await this.#read('event', 'published-version', eventId, async (ids) => {
      const found = await this.#db.q
        .selectFrom('content_version as cv')
        .innerJoin('document_version as dv', 'dv.id', 'cv.id')
        .select(['cv.id', 'cv.text', 'cv.version_date', 'cv.workspace_id'])
        .where('cv.id', 'in', ids)
        .execute()
      return new Map(found.map((row) => [Number(row.id), row]))
    })
    if (!event) return undefined
    const own = event.workspace_id !== null && Number(event.workspace_id) === workspace
    const contentTypeNodeId = (await this.#contentTypeNodeId(node.id)) as number
    const propertyTypes = (await this.#propertyTypes(contentTypeNodeId)).filter((p) => !p.pending)
    const languages = await this.#languages()
    const rows = own
      ? await this.#workspaceView(node.id, eventId)
      : await this.#valueRowsAsOf(node.id, { eventId })
    const readAlias = async () => {
      const typeRows = await this.#db.q
        .selectFrom('content_type')
        .select('alias')
        .where('node_id', '=', await this.#readTypeNodeId(contentTypeNodeId))
        .execute()
      return String(typeRows[0]?.alias ?? '')
    }
    const contentTypeAlias = await (this.#reads?.pages?.once(
      `type-alias:${workspace}:${contentTypeNodeId}`,
      readAlias,
    ) ?? readAlias())
    const cultures =
      (await this.#read('id', 'languages-going-live', node.id, async (ids) =>
        grouped(
          await this.#db.q
            .selectFrom('workspace_document_culture as wdc')
            .innerJoin('language as l', 'l.id', 'wdc.language_id')
            .select([
              'wdc.node_id',
              'l.iso_code',
              'wdc.name',
              'wdc.published',
              'wdc.base_published',
            ])
            .where('wdc.workspace_id', '=', workspace)
            .where('wdc.node_id', 'in', ids)
            .execute(),
          (row) => Number(row.node_id),
        ),
      )) ?? []
    const live = cultures.filter((c) => fromDbBool(c.published) || c.base_published === null)
    return {
      id: node.id,
      key: node.key,
      parentId: node.parentId,
      level: node.level,
      path: node.path,
      sortOrder: node.sortOrder,
      name: String(event.text ?? node.text ?? ''),
      contentTypeAlias,
      createDate: node.createDate ?? new Date(),
      updateDate: DbDate.fromDb(event.version_date) ?? new Date(),
      cultures: live.map((c) => String(c.iso_code)),
      names: Object.fromEntries(live.map((c) => [String(c.iso_code), String(c.name ?? '')])),
      values: this.#valuesFromRows(rows, propertyTypes, languages),
    }
  }

  /**
   * The nodes of this kind not in the bin, with the values an editor sees now:
   * what media is read as, having no publish. Without a filter every one, read
   * in slices like `loadPublished`; with one, only the nodes it names — by key,
   * id or (media) file address — through indexed lookups, in the order asked.
   */
  async loadCurrent(filter?: CurrentFilter): Promise<CurrentNodeRow[]> {
    const t = this.#db.dialect.boolValue(true) as boolean
    const select = this.#db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .innerJoin('content_version as head', (join) =>
        join.onRef('head.node_id', '=', 'n.id').on('head.current', '=', t),
      )
      .select([
        'n.id',
        'n.unique_id',
        'n.text',
        'n.parent_id',
        'n.path',
        'n.sort_order',
        'n.create_date',
        'head.text as draft_name',
        'head.version_date',
        'ct.alias as content_type_alias',
        'ct.variations',
        'ct.leave_out_where_missing',
        'c.content_type_id',
        'c.read_policy',
        'c.write_policy',
        'c.creator_member_key',
      ])
      .where('n.node_object_type', '=', this.objectType)
      .where('n.trashed', '=', this.#db.dialect.boolValue(false) as boolean)
    let rows: Awaited<ReturnType<typeof select.execute>>
    if (filter?.urls !== undefined) {
      const urls = [...new Set(filter.urls)]
      const ids = new Map<number, number>()
      for (const [url, id] of await fileOwners(this.#db, urls)) ids.set(id, urls.indexOf(url))
      rows = []
      for (const slice of slices([...ids.keys()]))
        rows.push(...(await select.where('n.id', 'in', slice).execute()))
      const at = (row: { id: unknown }) => ids.get(Number(row.id)) ?? 0
      rows.sort((a, b) => at(a) - at(b) || Number(a.id) - Number(b.id))
    } else if (!filter)
      rows = await select.orderBy('n.level').orderBy('n.sort_order').orderBy('n.id').execute()
    else {
      const [column, wanted] =
        filter.keys !== undefined
          ? ['n.unique_id', [...new Set(filter.keys.map(normaliseUuid))]]
          : ['n.id', [...new Set(filter.ids ?? [])]]
      rows = []
      for (const slice of slices<string | number>(wanted))
        rows.push(...(await select.where(sql.ref(column), 'in', slice).execute()))
      const order = new Map(wanted.map((value, index) => [String(value), index]))
      const at = (row: (typeof rows)[number]) =>
        order.get(
          column === 'n.unique_id' ? normaliseUuid(String(row.unique_id)) : String(Number(row.id)),
        ) ?? 0
      rows.sort((a, b) => at(a) - at(b) || Number(a.id) - Number(b.id))
    }
    const languages = await this.#languages()
    const typesById = new Map<number, PropertyTypeRow[]>()
    const rowsById = await this.#currentValueRowsFor(rows.map((row) => Number(row.id)))
    const varying = rows.filter((row) => flagVariesByCulture(Number(row.variations ?? 0)))
    const names = await this.#languageNames(
      'document_culture_variation',
      varying.map((row) => Number(row.id)),
    )
    const main = languages.find((l) => l.isDefault)?.isoCode ?? null
    const out: CurrentNodeRow[] = []
    for (const row of rows) {
      const typeId = Number(row.content_type_id)
      if (!typesById.has(typeId)) typesById.set(typeId, await this.#propertyTypes(typeId))
      const propertyTypes = typesById.get(typeId) as PropertyTypeRow[]
      const name = String(row.draft_name ?? row.text ?? '')
      const values =
        propertyTypes.length === 0
          ? []
          : this.#valuesFromRows(rowsById.get(Number(row.id)) ?? [], propertyTypes, languages)
      out.push({
        id: Number(row.id),
        key: normaliseUuid(String(row.unique_id)),
        name,
        contentTypeAlias: String(row.content_type_alias),
        parentId: Number(row.parent_id),
        path: String(row.path),
        sortOrder: Number(row.sort_order),
        createDate: DbDate.fromDb(row.create_date) ?? new Date(0),
        updateDate:
          DbDate.fromDb(row.version_date) ?? DbDate.fromDb(row.create_date) ?? new Date(0),
        access: {
          readPolicy: parseMediaPolicy(row.read_policy),
          writePolicy: parseMediaPolicy(row.write_policy),
          creatorMemberKey: row.creator_member_key
            ? normaliseUuid(String(row.creator_member_key))
            : null,
        },
        values,
        ...(varying.includes(row)
          ? {
              languages: mediaLanguagesOf(
                {
                  name,
                  names: (names.get(Number(row.id)) ?? []).map((n) => [n.culture ?? '', n.name]),
                  values,
                },
                { default: main, leftOut: fromDbBool(row.leave_out_where_missing) },
              ),
            }
          : {}),
      })
    }
    return out
  }

  /**
   * An item's variants as media has them: one for all languages where its type does not vary,
   * and otherwise one for each language it has a name in, the default where it has none at all.
   */
  async #mediaVariants(nodeId: number, variants: DocumentVariant[]): Promise<DocumentVariant[]> {
    if (this.kind !== 'media') return variants
    const varies = await this.#variesByCulture(nodeId)
    const plain = variants.length === 1 && variants[0]?.culture === null
    if (plain !== varies) return varies ? variants.filter((v) => isNamed(v.name)) : variants
    const main = (await this.#languages()).find((l) => l.isDefault)?.isoCode
    const own =
      variants.find((v) => v.culture?.toLowerCase() === main?.toLowerCase()) ?? variants[0]
    if (!own || (varies && !main)) return variants
    return [
      {
        ...own,
        culture: varies ? (main as string) : null,
        name: varies ? own.name : ((await this.#draftHead(nodeId))?.name ?? own.name),
      },
    ]
  }

  /** Its languages, where its type varies by language. */
  async #mediaLanguages(
    nodeId: number,
    item: Pick<DocumentAggregate, 'variants' | 'values'>,
  ): Promise<{ languages?: MediaLanguages }> {
    if (this.kind !== 'media' || !(await this.#variesByCulture(nodeId))) return {}
    const type = await this.#db.q
      .selectFrom('content_type')
      .select('leave_out_where_missing')
      .where(
        'node_id',
        '=',
        await this.#readTypeNodeId((await this.#contentTypeNodeId(nodeId)) as number),
      )
      .executeTakeFirst()
    return {
      languages: mediaLanguagesOf(
        {
          name: '',
          names: item.variants.flatMap((v) => (v.culture ? [[v.culture, v.name] as const] : [])),
          values: item.values,
        },
        {
          default: (await this.#languages()).find((l) => l.isDefault)?.isoCode ?? null,
          leftOut: fromDbBool(type?.leave_out_where_missing),
        },
      ),
    }
  }

  /**
   * The values an editor sees now, per node: the current ones, or, on a node
   * reading an older schema state, the latest at or before it. Read in slices.
   */
  async #currentValueRowsFor(ids: number[]): Promise<Map<number, ValueRow[]>> {
    await this.#asHere()
    const t = this.#db.dialect.boolValue(true) as boolean
    const stateId = await visibleStateIdFor(this.#db, this.#nodeState)
    const rowsById = new Map<number, ValueRow[]>()
    for (const slice of slices(ids)) {
      if (stateId === undefined) {
        const current = await this.#db.q
          .selectFrom('property_value')
          .select([
            'id',
            'node_id',
            'event_id',
            'property_type_id',
            'language_id',
            'segment',
            'environment',
            'int_value',
            'decimal_value',
            'date_value',
            'varchar_value',
            'text_value',
          ])
          .where('node_id', 'in', slice)
          .where('is_current', '=', t)
          .execute()
        for (const row of current) {
          const id = Number(row.node_id)
          rowsById.set(id, [...(rowsById.get(id) ?? []), this.#toValueRow(row)])
        }
      } else {
        // As of the state this node reads: the latest value per key at or before it.
        for (const [id, history] of await this.#valueHistoryFor(slice, stateId)) {
          const latest = new Map<string, ValueRow>()
          for (const row of history)
            latest.set(keyOf(row.propertyTypeId, row.languageId, row.segment, row.environment), row)
          rowsById.set(id, [...latest.values()])
        }
      }
    }
    return rowsById
  }

  /**
   * Every document not in the bin as an editor last saved it, published or not,
   * in the published cache's shape: the draft cache behind previewing in an app
   * (story 053). A culture is there once it has a name.
   */
  async loadDrafts(): Promise<PublishedNodeRow[]> {
    const t = this.#db.dialect.boolValue(true) as boolean
    const rows = await this.#db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .innerJoin('content_version as head', (join) =>
        join.onRef('head.node_id', '=', 'n.id').on('head.current', '=', t),
      )
      .innerJoin('document_version as hv', 'hv.id', 'head.id')
      .select([
        'n.id',
        'n.unique_id',
        'n.parent_id',
        'n.level',
        'n.path',
        'n.sort_order',
        'n.create_date',
        'n.text',
        'head.text as draft_name',
        'head.version_date',
        'ct.alias as content_type_alias',
        'c.content_type_id',
      ])
      .where('n.node_object_type', '=', this.objectType)
      .where('n.trashed', '=', this.#db.dialect.boolValue(false) as boolean)
      .orderBy('n.level')
      .orderBy('n.sort_order')
      .orderBy('n.id')
      .execute()
    const ids = rows.map((row) => Number(row.id))
    const languages = await this.#languages()
    const valuesById = await this.#currentValueRowsFor(ids)
    const culturesById = new Map<number, Array<{ isoCode: string; name: string }>>()
    for (const slice of slices(ids)) {
      const cultureRows = await this.#db.q
        .selectFrom('document_culture_variation as dcv')
        .innerJoin('language as l', 'l.id', 'dcv.language_id')
        .select(['dcv.node_id', 'dcv.name', 'l.iso_code'])
        .where('dcv.node_id', 'in', slice)
        .where('dcv.available', '=', t)
        .execute()
      for (const row of cultureRows) {
        const id = Number(row.node_id)
        culturesById.set(id, [
          ...(culturesById.get(id) ?? []),
          { isoCode: String(row.iso_code), name: String(row.name ?? '') },
        ])
      }
    }
    const typesById = new Map<number, PropertyTypeRow[]>()
    const drafts: PublishedNodeRow[] = []
    for (const row of rows) {
      const typeId = Number(row.content_type_id)
      if (!typesById.has(typeId))
        // A pending property is never rendered, in a preview no more than on the site.
        typesById.set(
          typeId,
          (await this.#propertyTypes(typeId)).filter((p) => !p.pending),
        )
      const cultures = culturesById.get(Number(row.id)) ?? []
      drafts.push({
        id: Number(row.id),
        key: normaliseUuid(String(row.unique_id)),
        parentId: Number(row.parent_id),
        level: Number(row.level),
        path: String(row.path),
        sortOrder: Number(row.sort_order),
        name: String(row.draft_name ?? row.text ?? ''),
        contentTypeAlias: String(row.content_type_alias),
        createDate: DbDate.fromDb(row.create_date) ?? new Date(),
        updateDate: DbDate.fromDb(row.version_date) ?? DbDate.fromDb(row.create_date) ?? new Date(),
        cultures: cultures.map((c) => c.isoCode),
        names: Object.fromEntries(cultures.map((c) => [c.isoCode, c.name])),
        values: this.#valuesFromRows(
          valuesById.get(Number(row.id)) ?? [],
          typesById.get(typeId) as PropertyTypeRow[],
          languages,
        ),
      })
    }
    return drafts
  }

  // --------------------------------------------------------------- writes

  /** Creates a document with its first save event. Under the content-tree lock so sibling sort orders cannot race. */
  async create(input: SaveDocumentInput): Promise<DocumentAggregate> {
    if (this.#workspace !== undefined && !this.#held)
      await refuseIdInUse(this.#db, input.key, { workspace: this.#workspace })
    const made = await this.#create(input, true)
    if (!made) throw new Error('Document could not be read back after creation.')
    return made
  }

  /** The same, without reading it back. */
  async make(input: SaveDocumentInput): Promise<void> {
    await this.#create(input, false)
  }

  #create(sent: SaveDocumentInput, answer: boolean): Promise<DocumentAggregate | undefined> {
    return withBeforehand(() => this.#createOnce(sent, answer))
  }

  async #createOnce(
    sent: SaveDocumentInput,
    answer: boolean,
  ): Promise<DocumentAggregate | undefined> {
    return this.#withTree(async () =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        const state = await this.#assertMayWrite(tx)
        const contentTypeNode = await repo.#settled(
          `type-made:${normaliseUuid(sent.contentTypeKey)}`,
          async () =>
            (await repo.nodes.byKey(sent.contentTypeKey)) ??
            (await repo.#workspaceTypeNode(sent.contentTypeKey)),
        )
        if (!contentTypeNode) throw new Error(`Unknown content type '${sent.contentTypeKey}'.`)
        const input = await repo.#inLanguagesHere(contentTypeNode.id, sent)

        const parent = input.parentKey ? await repo.#parentFor(input.parentKey) : undefined
        const workspace = this.#workspace
        if (workspace !== undefined && !KINDS[this.kind].workspaceObjectType)
          throw new WorkspaceRefusedError('This is made in Main only.')
        const parentId = parent?.id ?? SystemNodes.Root
        const variants = input.keepNames
          ? input.variants
          : await repo.#namedAt(normaliseUuid(input.key), parentId, input.variants)
        const name = (await repo.#treeName(variants)) ?? ''
        const node = await repo.nodes.create({
          key: input.key ?? keyMade(),
          parentId,
          // A page made in a workspace is its own until it is merged (story 375).
          objectType:
            workspace === undefined
              ? this.objectType
              : (KINDS[this.kind].workspaceObjectType as string),
          ...(workspace === undefined ? {} : { workspaceId: workspace }),
          text: name,
          userId: input.userId,
          // A media folder comes before the files beside it in the tree (story 246).
          treeGroup:
            this.objectType === ObjectTypes.Media &&
            normaliseUuid(input.contentTypeKey) === SYSTEM_MEDIA_TYPE_KEYS.Folder
              ? TREE_GROUP_FOLDER
              : TREE_GROUP_ITEM,
        })

        const held = repo.#held
        const content = { node_id: node.id, content_type_id: contentTypeNode.id }
        const document = {
          node_id: node.id,
          published: tx.dialect.boolValue(false) as boolean,
          edited: tx.dialect.boolValue(true) as boolean,
        }
        if (held) {
          held.insert('content', content)
          held.insert('document', document)
          repo.#holds(node.id, 'document', document)
        } else {
          await tx.q.insertInto('content').values(content).execute()
          await tx.q.insertInto('document').values(document).execute()
        }

        if (workspace !== undefined) {
          const f = tx.dialect.boolValue(false) as boolean
          const begun = {
            workspace_id: workspace,
            node_id: node.id,
            base_event_id: null,
            created: tx.dialect.boolValue(true) as boolean,
            published: f,
            published_event_id: null,
            edited: tx.dialect.boolValue(true) as boolean,
          }
          held?.insert('workspace_document', begun)
          const row = held
            ? { ...begun, access: null, base_access: null, base_published: null, kept_bases: null }
            : await tx.q
                .insertInto('workspace_document')
                .values(begun)
                .returningAll()
                .executeTakeFirstOrThrow()
          // What was just written is not read back by a publish that follows (`onPage`).
          const start = repo.#hand?.start
          start?.hold('key', `node:${workspace}`, node.key, node)
          start?.hold('id', `type:${workspace}`, node.id, contentTypeNode.id)
          start?.hold('id', `workspace-row:${workspace}`, node.id, row)
          if (held) repo.#holds(node.id, 'page-languages', [])
          const eventId = await repo.#insertWorkspaceEvent(node.id, 'save', name, input.userId)
          await repo.#appendValues(
            node.id,
            eventId,
            state,
            contentTypeNode.id,
            input.values,
            node.key,
            { made: true },
          )
          await repo.#writeWorkspaceCultures(node.id, eventId, variants)
          await repo.#keepRuleOf(input.copyOf, node)
          return answer ? repo.#load({ ...node, text: name }) : undefined
        }
        const eventId = await repo.#insertEvent(node.id, 'save', name, input.userId, false)
        await repo.#appendValues(
          node.id,
          eventId,
          state,
          contentTypeNode.id,
          input.values,
          node.key,
          { made: true },
        )
        await repo.#writeCultureVariations(node.id, eventId, variants)
        await repo.#keepRuleOf(input.copyOf, node)

        const created = await repo.#load({ ...node, text: name })
        if (!created) throw new Error('Document could not be read back after creation.')
        await recordFiles(tx, this.kind, node.id, created)
        // An import settles all it brings together, once it is written.
        if (!this.#mainOnly) await settleTwins(tx, this.inWorkspace(undefined), [node.key])
        return created
      }),
    )
  }

  /** Story 1010: puts on a new item the rule it needs to be for those who may see its original. */
  async #keepRuleOf(copyOf: string | undefined, to: NodeRow): Promise<void> {
    if (copyOf === undefined || this.kind === 'element' || this.kind === 'member') return
    const from = await this.nodes.byKey(copyOf)
    if (!from) throw new InvalidParentError('What it is a copy of could not be found.')
    if (this.kind === 'media') {
      const limits = await mediaLimitsOfCopy(this.#db, { from, to })
      if (limits) await putOwnMediaLimits(this.#db, to.key, limits)
      return
    }
    const rule = await pageRuleOfCopy(this.#db, { from, to, workspace: this.#workspace })
    if (!rule) return
    if (this.#workspace !== undefined) {
      await this.setWorkspaceAccess(to.key, rule, { copied: true })
      return
    }
    if (!(await new PublicAccessRepository(this.#db).put(to.key, rule)))
      throw new InvalidParentError('A page that who may see it names could not be found.')
    await this.#publicAccessChanged(this.#db)
  }

  /** Documents of these types (by content type node id), trashed ones excluded. */
  async documentsOfTypes(contentTypeNodeIds: readonly number[]): Promise<
    Array<{
      key: string
      nodeId: number
      name: string
      contentTypeNodeId: number
      published: boolean
    }>
  > {
    if (contentTypeNodeIds.length === 0) return []
    const rows = await this.#db.q
      .selectFrom('content as c')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .innerJoin('document as d', 'd.node_id', 'n.id')
      .select(['n.id', 'n.unique_id', 'n.text', 'c.content_type_id', 'd.published'])
      .where('c.content_type_id', 'in', contentTypeNodeIds)
      .where('n.trashed', '=', this.#db.dialect.boolValue(false) as boolean)
      .orderBy('n.path')
      .execute()
    return rows.map((row) => ({
      key: normaliseUuid(String(row.unique_id)),
      nodeId: Number(row.id),
      name: String(row.text ?? ''),
      contentTypeNodeId: Number(row.content_type_id),
      published: fromDbBool(row.published),
    }))
  }

  /** The languages each of these has, by its node; one in none is left out. Main's. */
  async languagesOfNodes(nodeIds: readonly number[]): Promise<Map<number, string[]>> {
    const out = new Map<number, string[]>()
    for (const some of inChunks(nodeIds))
      for (const row of await this.#db.q
        .selectFrom('document_culture_variation as dcv')
        .innerJoin('language as l', 'l.id', 'dcv.language_id')
        .select(['dcv.node_id', 'l.iso_code'])
        .where('dcv.node_id', 'in', some)
        .where('dcv.available', '=', this.#db.dialect.boolValue(true) as boolean)
        .orderBy('l.id')
        .execute())
        out.set(Number(row.node_id), [
          ...(out.get(Number(row.node_id)) ?? []),
          String(row.iso_code),
        ])
    return out
  }

  /** A type's pages (by its node id), the most recently edited first: Main's, trashed ones excluded. */
  async recentDocumentsOfType(
    contentTypeNodeId: number,
    limit: number,
  ): Promise<Array<{ key: string; name: string }>> {
    const rows = await this.#db.q
      .selectFrom('content as c')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .innerJoin('document as d', 'd.node_id', 'n.id')
      .innerJoin('content_version as cv', 'cv.node_id', 'n.id')
      .select(({ fn }) => ['n.unique_id', 'n.text', fn.max('cv.id').as('latest')])
      .where('c.content_type_id', '=', contentTypeNodeId)
      .where('n.trashed', '=', this.#db.dialect.boolValue(false) as boolean)
      .where('cv.workspace_id', 'is', null)
      .groupBy(['n.id', 'n.unique_id', 'n.text'])
      .orderBy('latest', 'desc')
      .limit(limit)
      .execute()
    return rows.map((row) => ({
      key: normaliseUuid(String(row.unique_id)),
      name: String(row.text ?? ''),
    }))
  }

  /**
   * Current values of the named properties, retired ones included: the check
   * and the fix read what the editor no longer shows. Each carries the state
   * that wrote it and the event it belongs to.
   */
  async currentValuesByAlias(nodeId: number, aliases: readonly string[]): Promise<CurrentValue[]> {
    if (aliases.length === 0) return []
    const languages = await this.#languages()
    const isoById = new Map(languages.map((l) => [l.id, l.isoCode]))
    const rows = await this.#db.q
      .selectFrom('property_value as pv')
      .innerJoin('property_type as p', 'p.id', 'pv.property_type_id')
      .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
      .select([
        'pv.id',
        'pv.event_id',
        'pv.schema_state_id',
        'pv.language_id',
        'pv.segment',
        'pv.environment',
        'pv.int_value',
        'pv.decimal_value',
        'pv.date_value',
        'pv.varchar_value',
        'pv.text_value',
        'p.alias',
        'd.db_type',
      ])
      .where('pv.node_id', '=', nodeId)
      .where('pv.is_current', '=', this.#db.dialect.boolValue(true) as boolean)
      .where('p.alias', 'in', aliases)
      .execute()
    const out: CurrentValue[] = []
    for (const row of rows) {
      const storage = String(row.db_type) as ValueStorageTypeName
      const value = this.#fromStorage(
        (row as Record<string, unknown>)[STORAGE_COLUMN[storage]],
        storage,
      )
      out.push({
        rowId: Number(row.id),
        eventId: Number(row.event_id),
        schemaStateId: Number(row.schema_state_id),
        alias: String(row.alias),
        culture: row.language_id === null ? null : (isoById.get(Number(row.language_id)) ?? null),
        segment: (row.segment as string | null) ?? null,
        environment: (row.environment as string | null) ?? null,
        value,
      })
    }
    return out
  }

  /**
   * Converts what a property held before its current values, under the events that wrote
   * them, so an old version and a live one behind the draft read as converted (story 599).
   * Written before the current values' own twins, each key in the order it was written: the
   * latest row of a key is the one a version shows. `convert` answers a value for each
   * property written, or throws, and then an editor's old value is kept as it was.
   */
  async convertHistory(
    key: string,
    alias: string,
    convert: (
      value: unknown,
      at: { culture: string | null; segment: string | null },
    ) => Iterable<[alias: string, value: unknown]>,
    /** `storage` is an editor's new one; `targets` the properties a migration writes. */
    options: { schemaStateId: number; storage?: ValueStorageTypeName; targets?: string[] },
  ): Promise<void> {
    return this.#withTree(() =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        const node = await repo.nodes.byKey(key)
        const contentTypeNodeId = node && (await repo.#contentTypeNodeId(node.id))
        if (!node || !contentTypeNodeId) return
        const byAlias = new Map(
          (await repo.#propertyTypes(contentTypeNodeId, { retired: true })).map((p) => [
            p.alias,
            p,
          ]),
        )
        const source = byAlias.get(alias)
        if (!source) return
        const iso = new Map((await repo.#languages()).map((l) => [l.id, l.isoCode]))
        const rows = (
          await tx.q
            .selectFrom('property_value')
            .selectAll()
            .where('node_id', '=', node.id)
            .where('property_type_id', '=', source.id)
            .where('workspace_id', 'is', null)
            .orderBy('id')
            .execute()
        ).map((row) => ({
          ...repo.#toValueRow(row as unknown as Record<string, unknown>),
          stateId: Number(row.schema_state_id),
          isCurrent: fromDbBool(row.is_current),
        }))
        const keyed = (r: ValueRow) =>
          keyOf(r.propertyTypeId, r.languageId, r.segment, r.environment)
        // A second run converts only what was written since the first.
        const done = new Map<string, number>()
        if (options.storage)
          for (const row of rows)
            if (row.stateId >= options.schemaStateId) done.set(keyed(row), row.id)
        const targetIds = (options.targets ?? []).flatMap((t) => byAlias.get(t)?.id ?? [])
        const moved =
          targetIds.length === 0
            ? 0
            : Number(
                (
                  await tx.q
                    .selectFrom('property_value')
                    .select((eb) => eb.fn.max('id').as('id'))
                    .where('node_id', '=', node.id)
                    .where('property_type_id', 'in', targetIds)
                    .where('schema_state_id', '>=', options.schemaStateId)
                    .executeTakeFirst()
                )?.id ?? 0,
              )
        const pending = rows.filter((row) => row.id > (done.get(keyed(row)) ?? moved))
        const earlier = new Set<string>()
        for (const key of new Set(pending.map(keyed)))
          if (pending.filter((row) => keyed(row) === key).length > 1 || done.has(key) || moved > 0)
            earlier.add(key)
        const held = new Set<string>()
        for (const row of pending) {
          if (!earlier.has(keyed(row))) continue
          const value = repo.#fromStorage(
            (row.raw as Record<string, unknown>)[STORAGE_COLUMN[source.storage]],
            source.storage,
          )
          const empty = value === null || value === undefined
          let outputs: Iterable<[string, unknown]> | undefined
          try {
            outputs = empty
              ? [...held].map((target) => [target, null] as [string, unknown])
              : convert(value, {
                  culture: row.languageId === null ? null : (iso.get(row.languageId) ?? null),
                  segment: row.segment,
                })
          } catch {
            outputs = undefined
          }
          // Its own twin, the current one, is written after this.
          if (row.isCurrent && outputs && !empty) continue
          const columns: Array<[PropertyTypeRow, Record<string, unknown>]> = []
          if (outputs)
            for (const [target, converted] of outputs) {
              const to = byAlias.get(target)
              if (!to) continue
              held.add(target)
              const storage = options.storage ?? to.storage
              columns.push([
                to,
                {
                  [STORAGE_COLUMN[storage]]: repo.#toStorage(converted, storage),
                  sortable_value: typeof converted === 'string' ? converted.slice(0, 512) : null,
                },
              ])
            }
          else if (options.storage) {
            const raw = row.raw as Record<string, unknown>
            columns.push([
              source,
              {
                int_value: raw.int_value,
                decimal_value: raw.decimal_value,
                date_value: raw.date_value === null ? null : storedDate(raw.date_value),
                varchar_value: raw.varchar_value,
                text_value: raw.text_value,
                sortable_value: raw.sortable_value,
              },
            ])
          }
          for (const [to, written] of columns)
            await tx.q
              .insertInto('property_value')
              .values({
                node_id: node.id,
                property_type_id: to.id,
                language_id: row.languageId,
                segment: row.segment,
                environment: row.environment,
                event_id: row.eventId,
                schema_state_id: options.schemaStateId,
                is_current: tx.dialect.boolValue(false) as boolean,
                workspace_id: null,
                ...written,
              } as Insertable<CoreTables['property_value']>)
              .execute()
        }
      }),
    )
  }

  /**
   * Appends values under an explicit schema state — the upgrade tool's write.
   * Each value joins the event of the row it converts (so a published version
   * keeps reading as one), or the document's published event, or its head.
   * Not gated: the tool runs from the newer artifact by definition.
   */
  async appendUnderState(
    key: string,
    values: readonly MigratedValue[],
    options: { schemaStateId: number; userId?: number },
  ): Promise<boolean> {
    return this.#withTree(() => this.#appendUnderState(key, values, options))
  }

  async #appendUnderState(
    key: string,
    values: readonly MigratedValue[],
    options: { schemaStateId: number; userId?: number },
  ): Promise<boolean> {
    return this.#db.transaction(async (tx) => {
      const repo = this.#child(tx)
      const node = await repo.nodes.byKey(key)
      if (!node) return false
      const contentTypeNodeId = await repo.#contentTypeNodeId(node.id)
      if (!contentTypeNodeId) return false
      const propertyTypes = await repo.#propertyTypes(contentTypeNodeId)
      const byAlias = new Map(propertyTypes.map((p) => [p.alias, p]))
      const languages = await repo.#languages()
      const idByIso = new Map(languages.map((l) => [l.isoCode.toLowerCase(), l.id]))
      const current = new Map(
        (await repo.#currentValueRows(node.id)).map((row) => [
          keyOf(row.propertyTypeId, row.languageId, row.segment, row.environment),
          row,
        ]),
      )
      const head = await repo.#headEvent(node.id)
      const published = await tx.q
        .selectFrom('content_version as cv')
        .innerJoin('document_version as dv', (join) =>
          join
            .onRef('dv.id', '=', 'cv.id')
            .on('dv.published', '=', tx.dialect.boolValue(true) as boolean),
        )
        .select('cv.id')
        .where('cv.node_id', '=', node.id)
        .orderBy('cv.id', 'desc')
        .limit(1)
        .execute()
      const fallbackEvent = Number(published[0]?.id ?? head?.id ?? 0)
      let written = false
      for (const value of values) {
        const propertyType = byAlias.get(value.alias)
        if (!propertyType) continue
        const culture = propertyType.variesByCulture ? value.culture : null
        const languageId = culture ? (idByIso.get(culture.toLowerCase()) ?? null) : null
        const existing = current.get(
          keyOf(propertyType.id, languageId, value.segment ?? null, value.environment ?? null),
        )
        const eventId = value.eventId ?? existing?.eventId ?? fallbackEvent
        await repo.#insertValues(node.id, eventId, options.schemaStateId, [
          {
            propertyType: value.storage
              ? { ...propertyType, storage: value.storage }
              : propertyType,
            languageId,
            segment: value.segment ?? null,
            environment: value.environment ?? null,
            value: value.value,
            supersedes: existing?.id,
          },
        ])
        written = true
      }
      if (written) {
        await repo.#changedDraft(node.id)
        await queueForSearch(tx, [node.id])
      }
      return written
    })
  }

  /** Saves the draft: one save event, and a new value version for each value that changed. */
  async update(
    input: SaveDocumentInput,
    options: WriteAnswer = {},
  ): Promise<DocumentAggregate | undefined> {
    return withBeforehand(() => this.#withTree(() => this.#update(input, options.answer)))
  }

  async #update(sent: SaveDocumentInput, answer = true): Promise<DocumentAggregate | undefined> {
    return this.#db.transaction(async (tx) => {
      const repo = this.#child(tx)
      const state = await this.#assertMayWrite(tx)
      const node = await repo.nodes.byKey(sent.key)
      if (!node || !repo.sees(node)) return undefined
      await repo.#assertRevision(node.id, sent.expectedRevision)
      const contentTypeNodeId = await repo.#contentTypeNodeId(node.id)
      if (!contentTypeNodeId) return undefined
      const input = await repo.#inLanguagesHere(contentTypeNodeId, sent)

      const variants = input.keepNames
        ? input.variants
        : await repo.#renamedTo(node, input.variants)
      const name = (await repo.#treeName(variants, node)) ?? node.text ?? ''
      if (repo.#workspace !== undefined) {
        // Main's node, its tree name and its files are untouched until a merge.
        await repo.#touch(node)
        const eventId = await repo.#insertWorkspaceEvent(node.id, 'save', name, input.userId)
        await repo.#appendValues(
          node.id,
          eventId,
          state,
          contentTypeNodeId,
          input.values,
          node.key,
          {
            keeps: input.keeps,
          },
        )
        await repo.#writeWorkspaceCultures(node.id, eventId, variants)
        await repo.#setWorkspaceDocument(node.id, { edited: true })
        return answer ? repo.#load(node) : undefined
      }
      if (!repo.#held) await repo.nodes.rename(node.id, name)
      else if (node.text !== name) repo.#held.change('node', { id: node.id }, { text: name })
      const eventId = await repo.#insertEvent(node.id, 'save', name, input.userId, false)

      await repo.#appendValues(node.id, eventId, state, contentTypeNodeId, input.values, node.key, {
        keepRetired: input.keepRetired,
        keptOn: input.keptOn,
        kept: input.kept,
        keeps: input.keeps,
      })
      await repo.#writeCultureVariations(node.id, eventId, variants)
      await repo.#changedDraft(node.id)
      if (repo.#hand) {
        const files = repo.#hand.files.get(this.kind) ?? new Set()
        repo.#hand.files.set(this.kind, files.add(node.id))
        if (!answer) return undefined
      }
      const saved = await repo.#load({ ...node, text: name })
      if (saved && !repo.#hand) await recordFiles(tx, this.kind, node.id, saved)
      return saved
    })
  }

  /**
   * Publish is an event and a pointer; nothing is copied. For a document that
   * varies by culture, each culture published points at this event, and the
   * others keep pointing at the event they were last published with, so their
   * newer drafts stay unpublished. Every mandatory language must end up
   * published, as Umbraco requires.
   */
  async publish(
    key: string,
    cultures: readonly string[] | null,
    /**
     * `expectedHead` is the event an approval was given for: a publish of
     * anything later is refused, while an upgrade's value rewrite is not.
     */
    options: {
      expectedRevision?: string
      expectedHead?: number
      /** Story 793: published though one above it is not: reached once that one is live. */
      beneathUnpublished?: boolean
    } & WriteAnswer = {},
  ): Promise<DocumentAggregate | undefined> {
    return this.#withTree(async () =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        await this.#assertMayWrite(tx)
        const node = await repo.nodes.byKey(key)
        if (!node || !repo.sees(node)) return undefined
        await repo.#assertRevision(node.id, options.expectedRevision)
        if (repo.#workspace !== undefined)
          return repo.#publishInWorkspace(
            node,
            cultures,
            options.answer,
            options.beneathUnpublished,
          )
        if (options.expectedHead !== undefined) {
          const head = (await repo.#headEvent(node.id))?.id
          if (head !== options.expectedHead)
            throw new StaleRevisionError(String(options.expectedHead), String(head))
        }
        // The bin is not a document, so the ancestor check below passes for a
        // node trashed directly; Umbraco refuses it as FailedPublishIsTrashed.
        if (node.trashed) throw new PublishBlockedError('The document is in the recycle bin.')
        // An unpublished ancestor makes a published descendant unreachable, so
        // Umbraco refuses the publish rather than creating a dead route.
        if (!options.beneathUnpublished && !(await repo.#ancestorsPublished(node)))
          throw new PublishBlockedError('An ancestor is not published.')

        const variant = await repo.#variesByCulture(node.id)
        const available = variant ? await repo.#availableCultures(node.id) : []
        const targets = variant
          ? cultures && cultures.length > 0
            ? [...cultures]
            : available
          : null
        if (targets) {
          const missing = targets.filter(
            (c) => !available.some((a) => a.toLowerCase() === c.toLowerCase()),
          )
          if (missing.length > 0)
            throw new PublishBlockedError(
              `The document has no ${missing.join(', ')} variant to publish.`,
            )
          const published = await repo.#publishedCultures(node.id)
          const settled = new Set([...targets, ...published].map((c) => c.toLowerCase()))
          const mandatory = (await repo.#languages()).filter(
            (l) => l.isMandatory && !settled.has(l.isoCode.toLowerCase()),
          )
          if (mandatory.length > 0)
            throw new PublishBlockedError(
              `The mandatory ${mandatory.map((l) => l.isoCode).join(', ')} must be published too.`,
            )
        }
        await repo.#assertMandatoryFilled(node, targets)

        const head = await repo.#headEvent(node.id)
        const t = tx.dialect.boolValue(true) as boolean
        const f = tx.dialect.boolValue(false) as boolean
        const held = repo.#held
        const noneServed = async (nodeIds: readonly number[], db = tx) => {
          await db.q
            .updateTable('document_version')
            .set({ published: f })
            .where('id', 'in', (eb) =>
              eb
                .selectFrom('content_version')
                .select('id')
                .where('node_id', 'in', nodeIds)
                .where('workspace_id', 'is', null),
            )
            .execute()
        }
        if (held) await held.first('served', node.id, noneServed)
        else await noneServed([node.id])
        const eventId = await repo.#insertEvent(
          node.id,
          'publish',
          head?.name ?? node.text ?? '',
          head?.userId,
          true,
        )
        // Story 470: its names in each language, as the version it publishes has them.
        if (head) await repo.#copyCultureVariations(head.id, eventId)
        const languageIds = await repo.#languageIds(targets ?? [])
        // Story 592: the languages it published, which it writes no values to say.
        const said = languageIds.map((language_id) => ({ version_id: eventId, language_id }))
        repo.#written(node.id, 'published-event')
        if (held) {
          const document = await repo.#documentRow(node.id)
          held.change('document', { node_id: node.id }, { published: t })
          repo.#holds(node.id, 'document', { ...document, published: t })
          await repo.#holdPublished(node.id, languageIds, eventId)
          for (const row of said) held.insert('content_version_language', row)
        } else {
          await tx.q
            .updateTable('document')
            .set({ published: t })
            .where('node_id', '=', node.id)
            .execute()
          repo.#written(node.id, 'document')
          if (languageIds.length > 0) {
            await tx.q
              .updateTable('document_culture_variation')
              .set((eb) => ({
                published: t,
                edited: f,
                published_event_id: eventId,
                published_name: eb.ref('name'),
              }))
              .where('node_id', '=', node.id)
              .where('language_id', 'in', languageIds)
              .execute()
            repo.#written(node.id, 'page-languages')
            await tx.q.insertInto('content_version_language').values(said).execute()
          }
        }
        await repo.#changedDraft(node.id)
        await repo.#instructContent(node.key)
        return options.answer === false ? undefined : repo.#load(node)
      }),
    )
  }

  /**
   * What publishing these pages could do to their addresses (story 945): in `moves`, those live
   * at one it could change; `arrives`, whether any goes live where it is not. Asked on the
   * publish's own transaction, before it writes, so nothing is saved in between.
   */
  async addressChanges(
    pages: readonly PublishingPage[],
    cultures: readonly string[] | null,
  ): Promise<{ moves: string[]; arrives: boolean }> {
    const moves: string[] = []
    let arrives = false
    const sent = new Map(pages.map((page) => [normaliseUuid(page.key), page.saving]))
    const targets = cultures?.length ? new Set(cultures.map((c) => c.toLowerCase())) : undefined
    const goes = (culture: string) => targets?.has(culture.toLowerCase()) ?? true
    for await (const page of this.#livePages([...sent.keys()])) {
      if (!page.served) {
        arrives = true
        continue
      }
      const saving = sent.get(page.key)
      const { served, draft } = page
      const varies = served.names.size > 0
      const languages = [
        ...draft.names.keys(),
        ...(saving?.variants ?? []).flatMap((v) => (v.culture ? [v.culture.toLowerCase()] : [])),
      ]
      if (varies && languages.some((c) => goes(c) && !served.names.has(c))) arrives = true
      // Live as it was before its type began, or stopped, varying by language (story 628).
      let changes = varies !== page.varies
      if (varies) {
        for (const [culture, name] of served.names)
          if (goes(culture) && draft.names.get(culture) !== name) changes = true
      } else if (served.name !== draft.name) changes = true
      const inPlay = (value: DocumentValue) => !value.culture || goes(value.culture)
      const now = served.values.filter(inPlay)
      if (!sameAddressValues(now, draft.values.filter(inPlay))) changes = true
      if (saving) {
        for (const { culture, name } of saving.variants) {
          if (!culture !== !varies) changes = true
          else if (!culture) changes ||= name !== served.name
          else if (goes(culture)) {
            const live = served.names.get(culture.toLowerCase())
            changes ||= live !== undefined && live !== name
          }
        }
        const given = saving.values.filter(
          (value) =>
            page.aliases.has(value.alias) &&
            (!value.culture ||
              (goes(value.culture) && served.names.has(value.culture.toLowerCase()))),
        )
        if (!sameAddressValues(now, given)) changes = true
      }
      if (changes) moves.push(page.key)
    }
    return { moves, arrives }
  }

  /**
   * Of the pages live in Main, those this workspace's publish could give another address (story
   * 945), whether it reorders the top level, which decides the home page, and whether it `opens`
   * or closes any: a page or a language it makes live, takes down or deletes.
   */
  async workspaceAddresses(): Promise<{ moves: string[]; topLevel: boolean; opens: boolean }> {
    const workspace = this.#workspace
    if (workspace === undefined) return { moves: [], topLevel: false, opens: false }
    const moves = new Set<string>()
    let topLevel = false
    const pending = await this.#db.q
      .selectFrom('workspace_pending as p')
      .innerJoin('node as n', 'n.id', 'p.node_id')
      .select(['n.unique_id', 'n.parent_id', 'p.kind'])
      .where('p.workspace_id', '=', workspace)
      .where('n.node_object_type', '=', this.objectType)
      .execute()
    let opens = false
    for (const row of pending)
      if (row.kind === 'move') moves.add(normaliseUuid(String(row.unique_id)))
      else if (row.kind !== 'sort') opens = true
      else if (Number(row.parent_id) === SystemNodes.Root) topLevel = true
    const touched = (
      await this.#db.q
        .selectFrom('workspace_document as w')
        .innerJoin('node as n', 'n.id', 'w.node_id')
        .select(['n.id', 'n.unique_id'])
        .where('w.workspace_id', '=', workspace)
        .where('n.node_object_type', '=', this.objectType)
        .execute()
    ).map((row) => ({ id: Number(row.id), key: normaliseUuid(String(row.unique_id)) }))
    const main = this.inWorkspace(undefined)
    // A publish saves the page in Main with what it changed, so Main's own draft goes live with it.
    for (const key of (
      await main.addressChanges(
        touched.map(({ key }) => ({ key })),
        null,
      )
    ).moves)
      moves.add(key)
    for (const slice of inChunks(touched)) {
      const pages = new ReadAhead()
      pages.expect(
        'id',
        slice.map(({ id }) => id),
      )
      const reader = this.reading({ pages })
      for await (const { key, node, served, aliases } of main.#livePages(
        slice.map(({ key }) => key),
      )) {
        const wd = await reader.#workspaceDocument(node.id)
        if (moves.has(key) || !wd) continue
        const live = served && (await reader.#liveHere(node.id, wd))
        const row = live ? await reader.#workspacePublishedRow(node, wd) : null
        if (!served || !row) {
          opens = true
          continue
        }
        const names = new Map(row.cultures.map((c) => [c.toLowerCase(), row.names[c]]))
        opens ||= [...names.keys()].some((c) => !served.names.has(c))
        const stays = (value: DocumentValue) =>
          !value.culture || names.has(value.culture.toLowerCase())
        const same =
          served.names.size > 0 === names.size > 0 &&
          (names.size > 0
            ? [...served.names].every(([c, name]) => !names.has(c) || names.get(c) === name)
            : row.name === served.name) &&
          sameAddressValues(
            served.values.filter(stays),
            row.values.filter(
              (value) =>
                aliases.has(value.alias) &&
                (!value.culture || served.names.has(value.culture.toLowerCase())),
            ),
          )
        if (!same) moves.add(key)
      }
    }
    return { moves: [...moves], topLevel, opens }
  }

  /**
   * What gives each of these pages of Main its part of an address: as it is live, or undefined
   * for one that is not, and as a publish now would make it.
   */
  async *#livePages(keys: readonly string[]): AsyncGenerator<{
    key: string
    node: NodeRow
    varies: boolean
    /** The properties an address is made of. */
    aliases: ReadonlySet<string>
    served: AddressParts | undefined
    draft: AddressParts
  }> {
    const languages = await this.#languages()
    for (const chunk of inChunks(keys)) {
      const nodes = await this.#nodes.byKeys(chunk)
      if (nodes.length === 0) continue
      const pages = new ReadAhead()
      const ids = nodes.map((node) => node.id)
      pages.expect('id', ids)
      const reader = this.reading({ pages })
      const typesOf = new Map<number, PropertyTypeRow[]>()
      for (const { id } of nodes) {
        const type = await reader.#contentTypeNodeId(id)
        typesOf.set(
          id,
          type === undefined
            ? []
            : (await reader.#propertyTypes(type)).filter((p) => !p.pending && givesAddress(p)),
        )
      }
      const propertyIds = new Set(
        [...typesOf.values()].flatMap((types) => types.flatMap((p) => [p.id, p.standsFor ?? p.id])),
      )
      const history =
        propertyIds.size > 0
          ? await this.#valueHistoryFor(ids, undefined, [...propertyIds])
          : new Map<number, ValueRow[]>()
      const names = new Map<number, string>()
      const events = new Map<number, number>()
      for (const { id } of nodes) {
        const event = await reader.#publishedEventId(id)
        if (event !== undefined) events.set(id, event)
      }
      if (events.size > 0)
        for (const row of await this.#db.q
          .selectFrom('content_version')
          .select(['node_id', 'text'])
          .where('id', 'in', [...events.values()])
          .execute())
          names.set(Number(row.node_id), String(row.text ?? ''))
      for (const node of nodes) {
        const types = typesOf.get(node.id) ?? []
        const rows = (await reader.#cultureRows(node.id)).filter((row) => row.name !== null)
        const live = rows.filter((row) => fromDbBool(row.published))
        const event = events.get(node.id)
        const values = (shared: number, cultures: ReadonlyArray<readonly [unknown, number]>) =>
          this.#valuesFromRows(
            publishedValueRows(
              history.get(node.id) ?? [],
              shared,
              cultures.map(([id, eventId]) => ({ languageId: Number(id), eventId })),
            ),
            types,
            languages,
          )
        const iso = (row: (typeof rows)[number]) => String(row.iso_code).toLowerCase()
        const text = names.get(node.id) ?? ''
        const published = fromDbBool((await reader.#documentRow(node.id))?.published)
        yield {
          key: normaliseUuid(node.key),
          node,
          varies: await reader.#variesByCulture(node.id),
          aliases: new Set(types.map((p) => p.alias)),
          served:
            published && event !== undefined
              ? {
                  name: text,
                  names: new Map(
                    live.map((row) => [iso(row), String(row.published_name ?? row.name ?? '')]),
                  ),
                  values: values(
                    event,
                    live.map((row) => [row.language_id, Number(row.published_event_id ?? 0)]),
                  ),
                }
              : undefined,
          draft: {
            name: (await reader.#headEvent(node.id))?.name ?? node.text ?? '',
            names: new Map(rows.map((row) => [iso(row), String(row.name)])),
            values: values(
              Number.POSITIVE_INFINITY,
              live.map((row) => [row.language_id, Number.POSITIVE_INFINITY]),
            ),
          },
        }
      }
    }
  }

  /**
   * Why publishing this document would be refused, without publishing it.
   *
   * `publish` throws on the first of these, which is right for one node and
   * wrong for a branch: a caller publishing a selection asks this first, so the
   * whole thing is refused rather than half of it landing. The checks and their
   * order are `publish`'s own.
   */
  async publishBlockers(
    key: string,
    cultures: readonly string[] | null,
    /**
     * Node ids this caller is publishing in the same run, parents first.
     * Without it, publishing a branch reports every child as blocked by the
     * root that the same command is about to publish.
     */
    alsoPublishing: ReadonlySet<number> = new Set(),
  ): Promise<string[]> {
    const node = await this.#nodes.byKey(key)
    if (!node || !this.sees(node)) return ['there is no such document here']
    const inWorkspace = this.#workspace !== undefined
    if ((await this.placeOf(node)).binned) return ['it is in the recycle bin']
    const reasons: string[] = []
    const ancestorsPublished = inWorkspace
      ? await this.#ancestorsPublishedInWorkspace(node, alsoPublishing)
      : await this.#ancestorsPublished(node, alsoPublishing)
    if (!ancestorsPublished) reasons.push('an ancestor is not published')

    const variant = await this.#variesByCulture(node.id)
    const available = variant ? await this.#culturesAsSeen(node.id, 'available') : []
    const targets = variant ? (cultures && cultures.length > 0 ? [...cultures] : available) : null
    if (targets) {
      const missing = targets.filter(
        (c) => !available.some((a) => a.toLowerCase() === c.toLowerCase()),
      )
      if (missing.length > 0) reasons.push(`there is no ${missing.join(', ')} variant to publish`)
      const published = await this.#culturesAsSeen(node.id, 'published')
      const settled = new Set([...targets, ...published].map((c) => c.toLowerCase()))
      const mandatory = (await this.#languages()).filter(
        (l) => l.isMandatory && !settled.has(l.isoCode.toLowerCase()),
      )
      if (mandatory.length > 0)
        reasons.push(
          `the mandatory ${mandatory.map((l) => l.isoCode).join(', ')} must be published too`,
        )
    }
    try {
      await this.#assertMandatoryFilled(node, targets)
    } catch (error) {
      reasons.push((error as Error).message)
    }
    return reasons
  }

  /**
   * Unpublishes the document, or only the cultures named. Taking a mandatory
   * culture offline takes the whole document offline, as in Umbraco.
   */
  async unpublish(
    key: string,
    cultures: readonly string[] | null,
  ): Promise<DocumentAggregate | undefined> {
    return this.#withTree(() => this.#unpublish(key, cultures))
  }

  async #unpublish(
    key: string,
    cultures: readonly string[] | null,
  ): Promise<DocumentAggregate | undefined> {
    return this.#db.transaction(async (tx) => {
      const repo = this.#child(tx)
      await this.#assertMayWrite(tx)
      const node = await repo.nodes.byKey(key)
      if (!node || !repo.sees(node)) return undefined
      if (repo.#workspace !== undefined) return repo.#unpublishInWorkspace(node, cultures)
      repo.#written(node.id, 'document', 'published-event', 'page-languages')
      // `edited` is against what is published until now.
      if (repo.#hand?.edited.delete(node.id)) await repo.#recomputeEdited([node.id])

      const mandatory = new Set(
        (await repo.#languages()).filter((l) => l.isMandatory).map((l) => l.isoCode.toLowerCase()),
      )
      const everything =
        !cultures || cultures.length === 0 || cultures.some((c) => mandatory.has(c.toLowerCase()))
      const isoCodes = everything ? await repo.#availableCultures(node.id) : cultures
      for (const iso of isoCodes) await repo.#setCulturePublished(node.id, iso, null)
      if (everything || !(await repo.#anyCulturePublished(node.id))) {
        // Events survive an unpublish; only the flags change.
        await tx.q
          .updateTable('document_version')
          .set({ published: tx.dialect.boolValue(false) as boolean })
          .where('id', 'in', (eb) =>
            eb
              .selectFrom('content_version')
              .select('id')
              .where('node_id', '=', node.id)
              .where('workspace_id', 'is', null),
          )
          .execute()
        // `edited` is left as it was: whether the draft changed since it was last published,
        // which a merge publishing the page again reads (story 564).
        await tx.q
          .updateTable('document')
          .set({ published: tx.dialect.boolValue(false) as boolean })
          .where('node_id', '=', node.id)
          .execute()
      }
      // Site search holds published values only; what this took offline leaves it.
      await repo.#queueForSearch([node.id])
      await repo.#instructContent(node.key)
      return repo.#load(node)
    })
  }

  /**
   * Where a node stands in its own history: its latest event, and the event it
   * is serving. Together these are "the state this node was in", which is what
   * a content import records before touching it so a revert can put it back.
   */
  async eventMarkers(key: string): Promise<PageMarkers | undefined> {
    const node = await this.#nodes.byKey(key)
    if (!node) return undefined
    const published = await this.#publishedEventId(node.id)
    return {
      head: (await this.#headEvent(node.id))?.id,
      published,
      served: await this.#servedLanguages(node.id, published),
    }
  }

  /**
   * Story 1084: what one in the recycle bin served as it went there, which the bin leaves marked
   * and taking it down does not.
   */
  async servedBeforeBin(key: string): Promise<ServedLanguage[]> {
    const node = await this.#nodes.byKey(key)
    if (!node) return []
    const published = await this.#publishedEventId(node.id)
    const rows = (await this.#variesByCulture(node.id))
      ? await this.#db.q
          .selectFrom('document_culture_variation as v')
          .innerJoin('language as l', 'l.id', 'v.language_id')
          .select(['v.language_id', 'v.published_event_id', 'l.iso_code'])
          .where('v.node_id', '=', node.id)
          .execute()
      : []
    if (rows.length === 0) return [{ languageId: null, culture: null, eventId: published ?? null }]
    return rows.map((row) => ({
      languageId: Number(row.language_id),
      culture: String(row.iso_code),
      eventId: row.published_event_id === null ? null : Number(row.published_event_id),
    }))
  }

  /** Everything below an item that is not in the recycle bin, by key. */
  async keysBelow(key: string): Promise<string[]> {
    const node = await this.#nodes.byKey(key)
    if (!node) return []
    return (await this.#nodes.descendants(node, [this.objectType])).map((d) => normaliseUuid(d.key))
  }

  /** What each language of a page serves now (story 594). */
  async #servedLanguages(nodeId: number, published: number | undefined): Promise<ServedLanguage[]> {
    // An older server beside this one bins a page and leaves its languages' flags, so its own decides.
    const page = await this.#documentRow(nodeId)
    const live = page !== undefined && fromDbBool(page.published)
    const rows = (await this.#variesByCulture(nodeId))
      ? ((await this.#read('id', 'served-cultures', nodeId, async (ids) =>
          grouped(
            await this.#db.q
              .selectFrom('document_culture_variation as v')
              .innerJoin('language as l', 'l.id', 'v.language_id')
              .select([
                'v.node_id',
                'v.language_id',
                'v.published',
                'v.published_event_id',
                'l.iso_code',
              ])
              .where('v.node_id', 'in', ids)
              .orderBy('v.language_id')
              .execute(),
            (row) => Number(row.node_id),
          ),
        )) ?? [])
      : []
    if (rows.length === 0)
      return [{ languageId: null, culture: null, eventId: live ? (published ?? null) : null }]
    return rows.map((row) => ({
      languageId: Number(row.language_id),
      culture: String(row.iso_code),
      eventId:
        live && fromDbBool(row.published)
          ? Number(row.published_event_id ?? published ?? 0) || null
          : null,
    }))
  }

  /** Rollback appends the target version's values under a new event. History is never rewritten. */
  async rollback(
    versionId: string,
    options: { expectedRevision?: string; scope?: RollbackScope; userId?: number } = {},
  ): Promise<DocumentAggregate | undefined> {
    return this.#withTree(() =>
      this.#rollback(versionId, options.expectedRevision, options.scope ?? {}, options.userId),
    )
  }

  /**
   * Story 592: what a rollback would write, without writing it: the languages whose values
   * or names it changes, and whether it changes anything shared by every language.
   */
  async rollbackPlan(
    versionId: string,
    scope: RollbackScope = {},
  ): Promise<RollbackPlan | undefined> {
    const target = await this.#versionRow(Number(versionId))
    if (!target || !this.#mayReadEvent(target.workspace_id)) return undefined
    const node = await this.#nodes.byId(Number(target.node_id))
    if (!node || this.#madeElsewhere(node)) return undefined
    if (this.#workspace !== undefined && !this.sees(node)) return undefined
    const plan = await this.#rollbackRows(node.id, Number(versionId), scope, target.workspace_id)
    const languages = await this.#languages()
    const iso = (id: number) => languages.find((l) => l.id === id)?.isoCode ?? String(id)
    return {
      key: node.key,
      cultures: [...plan.touched].filter((id): id is number => id !== null).map(iso),
      shared: plan.touched.has(null),
      ...plan.notes,
      refused: await this.#refusedBlocks(node.id, plan.target, plan.current),
    }
  }

  /** What of an item differs between two of its versions: a name, or anything else it says (story 1302). */
  async changedBetween(one: number, other: number): Promise<{ name: boolean; text: boolean }> {
    const target = await this.#versionRow(one)
    if (!target || !this.#mayReadEvent(target.workspace_id)) return { name: false, text: true }
    const plan = await this.#rollbackRows(
      Number(target.node_id),
      one,
      { exact: true, against: other },
      target.workspace_id,
    )
    return {
      name: plan.invariantName || plan.names.size > 0 || plan.dropped.size > 0,
      text: plan.valuesDiffer,
    }
  }

  /** The values a rollback replaces, and those it leaves in their place, in scope (story 991). */
  async rollbackValues(
    versionId: string,
    scope: RollbackScope = {},
  ): Promise<{ before: DocumentValue[]; after: DocumentValue[] }> {
    const target = await this.#versionRow(Number(versionId))
    if (!target || !this.#mayReadEvent(target.workspace_id)) return { before: [], after: [] }
    const nodeId = Number(target.node_id)
    const plan = await this.#rollbackRows(nodeId, Number(versionId), scope, target.workspace_id)
    const typeId = await this.#contentTypeNodeId(nodeId)
    const types = typeId ? await this.#propertyTypes(typeId, { retired: scope.exact === true }) : []
    const languages = await this.#languages()
    const valuesOf = (rows: readonly ValueRow[]) => this.#valuesFromRows(rows, types, languages)
    return { before: valuesOf(plan.current), after: valuesOf(plan.target) }
  }

  /** The languages whose names a whole rollback changes: each other keeps the name it has. */
  async namesRestored(versionId: string): Promise<Set<string>> {
    const target = await this.#versionRow(Number(versionId))
    if (!target || !this.#mayReadEvent(target.workspace_id)) return new Set()
    const plan = await this.#rollbackRows(
      Number(target.node_id),
      Number(versionId),
      {},
      target.workspace_id,
    )
    const changed = new Set([...plan.names, ...plan.dropped])
    return new Set((await this.#languages()).filter((l) => changed.has(l.id)).map((l) => l.isoCode))
  }

  #versionRow(versionId: number) {
    return this.#db.q
      .selectFrom('content_version')
      .select(['node_id', 'workspace_id'])
      .where('id', '=', versionId)
      .executeTakeFirst()
  }

  /** Blocks among the values a restore changes that the types as they are would refuse. */
  async #refusedBlocks(
    nodeId: number,
    target: readonly ValueRow[],
    current: readonly ValueRow[],
  ): Promise<RestoreNotes['refused']> {
    const typeId = await this.#contentTypeNodeId(nodeId)
    if (!typeId) return []
    const propertyTypes = (await this.#propertyTypes(typeId)).filter((p) =>
      BLOCK_EDITORS.has(p.editorAlias),
    )
    const languages = await this.#languages()
    const changed = target.filter(
      (row) =>
        propertyTypes.some((p) => p.id === row.propertyTypeId) &&
        !current.some((now) => sameKey(now, row) && sameStored(now, row)),
    )
    if (changed.length === 0) return []
    const values = this.#valuesFromRows(changed, propertyTypes, languages)
    const errors = validateValues(
      propertyTypes,
      values,
      languages.map((l) => l.isoCode),
      await this.#elementTypesFor(propertyTypes, values),
      'blocks',
    )
    const out = new Map<string, RestoreNotes['refused'][number]>()
    for (const error of errors) {
      const id = `${error.alias}|${error.culture ?? ''}`
      const held = out.get(id) ?? {
        alias: error.alias,
        name: propertyTypes.find((p) => p.alias === error.alias)?.name ?? error.alias,
        culture: error.culture,
        problems: [],
      }
      held.problems = [...new Set([...held.problems, ...error.messages])]
      out.set(id, held)
    }
    return [...out.values()]
  }

  /**
   * Which of these properties were not on the page at a version, though nothing it holds says
   * so. One made since is dated. One of a composition may be older than its place on the type,
   * and one from before they were dated is not known: those were there if any page of the type
   * held one by then.
   */
  async #addedSince(
    contentTypeNodeId: number,
    propertyTypeIds: readonly number[],
    versionId: number,
  ): Promise<Set<number>> {
    const added = new Set<number>()
    if (propertyTypeIds.length === 0) return added
    for (const row of await this.#db.q
      .selectFrom('property_type')
      .select(['id', 'content_type_id', 'after_version_id'])
      .where('id', 'in', [...new Set(propertyTypeIds)])
      .execute()) {
      const after = row.after_version_id === null ? undefined : Number(row.after_version_id)
      if (after !== undefined && after >= versionId) {
        added.add(Number(row.id))
        continue
      }
      if (after !== undefined && Number(row.content_type_id) === contentTypeNodeId) continue
      const held = await this.#db.q
        .selectFrom('property_value as pv')
        .innerJoin('content as c', 'c.node_id', 'pv.node_id')
        .select('pv.id')
        .where('pv.property_type_id', '=', Number(row.id))
        .where('c.content_type_id', '=', contentTypeNodeId)
        .where('pv.event_id', '<=', versionId)
        .where('pv.workspace_id', 'is', null)
        .limit(1)
        .executeTakeFirst()
      if (!held) added.add(Number(row.id))
    }
    return added
  }

  /**
   * The rows a rollback writes, in scope: the version's values as their properties are now
   * (story 599), and the values now they replace or empty; the languages whose names it
   * restores; each language it changes, null for what every language shares; and what it
   * leaves, empties or cannot bring back.
   */
  async #rollbackRows(
    nodeId: number,
    targetId: number,
    scope: RollbackScope,
    targetWorkspace: unknown = null,
  ) {
    const languages = await this.#languages()
    const idOf = (culture: string | null) =>
      culture === null
        ? null
        : (languages.find((l) => l.isoCode.toLowerCase() === culture.toLowerCase())?.id ?? -1)
    const isoOf = (id: number | null) =>
      id === null ? null : (languages.find((l) => l.id === id)?.isoCode ?? String(id))
    const cultures = scope.cultures ? new Set(scope.cultures.map((c) => idOf(c))) : undefined
    const contentTypeNodeId = (await this.#contentTypeNodeId(nodeId)) as number
    const properties = new Map(
      (await this.#propertyTypes(contentTypeNodeId, { retired: scope.exact === true })).map((p) => [
        p.id,
        p,
      ]),
    )
    const picked = scope.properties
      ? new Set(scope.properties.map((p) => `${p.alias}\u0000${idOf(p.culture) ?? ''}`))
      : undefined
    const inScope = (row: Pick<ValueRow, 'propertyTypeId' | 'languageId'>) => {
      if (picked)
        return picked.has(
          `${properties.get(row.propertyTypeId)?.alias}\u0000${row.languageId ?? ''}`,
        )
      if (cultures) return row.languageId !== null && cultures.has(row.languageId)
      return true
    }
    const notes: Omit<RestoreNotes, 'refused'> = {
      kept: [],
      emptied: [],
      replaced: [],
      notRestored: [],
    }
    const note = (row: Pick<ValueRow, 'propertyTypeId' | 'languageId'>): RestoreNote => ({
      alias: properties.get(row.propertyTypeId)?.alias ?? '',
      name: properties.get(row.propertyTypeId)?.name ?? '',
      culture: isoOf(row.languageId),
    })
    const plain = (row: ValueRow) => row.segment === null && row.environment === null
    const onType = (row: ValueRow) => properties.has(row.propertyTypeId)
    const nowLanguages = await this.#namedLanguages(nodeId, targetId)
    const read = rowsAsTypesAre(
      (await this.#rowsAtVersion(nodeId, targetId, targetWorkspace)).filter(onType),
      (id) => properties.get(id)?.variesByCulture,
      { ...languageOptions(languages), languageIds: nowLanguages, defaultOnly: true },
    )
    const allCurrent = (
      scope.against === undefined
        ? await this.#rowsNow(nodeId)
        : await this.#rowsAtVersion(nodeId, scope.against, null)
    ).filter(onType)
    const currentOf = (row: ValueRow) => allCurrent.find((now) => sameKey(now, row))
    /** Values now that stay, whatever the version holds. */
    const left = new Set<string>()
    const keyOfRow = (r: ValueRow) =>
      keyOf(r.propertyTypeId, r.languageId, r.segment, r.environment)
    const aliasOf = (row: ValueRow) => properties.get(row.propertyTypeId)?.alias ?? ''
    const fileGoneIn = new Set(
      (scope.gone?.length ? read.rows : [])
        .filter((row) => {
          const raw = row.raw as { varchar_value?: unknown; text_value?: unknown }
          const src =
            aliasOf(row) === 'umbracoFile' && fileAddress(raw.varchar_value ?? raw.text_value)
          return src && scope.gone?.includes(src)
        })
        .map((row) => row.languageId),
    )
    const ofGoneFile = (row: ValueRow) =>
      fileGoneIn.has(row.languageId) && MEDIA_FILE_PROPERTIES.has(aliasOf(row))
    for (const row of allCurrent) if (ofGoneFile(row)) left.add(keyOfRow(row))
    const allTarget: ValueRow[] = []
    for (const row of read.rows) {
      if (ofGoneFile(row)) {
        left.add(keyOfRow(row))
        if (inScope(row) && plain(row) && aliasOf(row) === 'umbracoFile')
          notes.notRestored.push({ ...note(row), reason: 'file-gone' })
        continue
      }
      const storage = properties.get(row.propertyTypeId)?.storage
      const held = storage && (row.raw as Record<string, unknown>)[STORAGE_COLUMN[storage]]
      if (!holdsValue(row) || (held !== null && held !== undefined)) {
        allTarget.push(row)
        continue
      }
      left.add(keyOfRow(row))
      if (inScope(row) && plain(row))
        notes.notRestored.push({ ...note(row), reason: 'stored-differently' })
    }
    for (const { propertyTypeId, written, chosen } of read.reread) {
      const first = written[0] as ValueRow
      if (!properties.get(propertyTypeId)?.variesByCulture) {
        const shared = { ...first, languageId: null }
        if (!chosen) left.add(keyOfRow(shared))
        const restored = chosen && inScope(shared) ? chosen : undefined
        const now = currentOf(shared)
        for (const row of written)
          if (
            plain(row) &&
            holdsValue(row) &&
            row !== restored &&
            (inScope(shared) || (cultures?.has(row.languageId) ?? false)) &&
            !(restored && sameStored(row, restored)) &&
            !(!restored && now && sameStored(row, now))
          )
            notes.notRestored.push({ ...note(row), reason: 'shared-now' })
        continue
      }
      for (const languageId of nowLanguages) {
        const row = { ...first, languageId }
        const now = currentOf(row)
        if (
          plain(row) &&
          inScope(row) &&
          !left.has(keyOfRow(row)) &&
          now &&
          holdsValue(now) &&
          !sameStored(now, row)
        )
          notes.replaced.push(note(row))
      }
    }
    const target = allTarget.filter(inScope)
    let current = allCurrent.filter((row) => inScope(row) && !left.has(keyOfRow(row)))
    const inVersion = new Set(read.rows.map((r) => r.propertyTypeId))
    for (const { propertyTypeId } of read.reread) inVersion.add(propertyTypeId)
    if (!scope.exact && !picked) {
      const added = await this.#addedSince(
        contentTypeNodeId,
        current
          .filter((row) => !inVersion.has(row.propertyTypeId) && holdsValue(row))
          .map((row) => row.propertyTypeId),
        targetId,
      )
      notes.kept = current
        .filter((row) => added.has(row.propertyTypeId) && holdsValue(row) && plain(row))
        .map(note)
      current = current.filter((row) => !added.has(row.propertyTypeId))
    }
    for (const row of current) {
      if (!plain(row) || !holdsValue(row) || this.#otherWay(row, properties)) continue
      const then = target.find((t) => sameKey(t, row))
      if (!then || !holdsValue(then)) notes.emptied.push(note(row))
    }
    // A shared block list whose blocks vary by language: one language's part of it.
    if (cultures && !picked)
      for (const now of allCurrent) {
        if (now.languageId !== null || !plain(now)) continue
        const raw = now.raw as Record<string, unknown>
        const column = typeof raw.text_value === 'string' ? 'text_value' : 'varchar_value'
        if (!blocksVaryByLanguage(raw[column])) continue
        const then = allTarget.find(
          (t) => t.propertyTypeId === now.propertyTypeId && t.languageId === null && plain(t),
        )
        let value: unknown = raw[column]
        for (const id of cultures) {
          const iso = languages.find((l) => l.id === id)?.isoCode
          if (iso && then)
            value = restoreBlockLanguage(value, (then.raw as Record<string, unknown>)[column], iso)
        }
        if (value === raw[column]) continue
        target.push({ ...now, raw: { ...raw, [column]: value } })
        current.push(now)
      }
    const touched = new Set<number | null>()
    const currentByKey = new Map(
      current.map((r) => [keyOf(r.propertyTypeId, r.languageId, r.segment, r.environment), r]),
    )
    const seen = new Set<string>()
    for (const row of target) {
      const key = keyOf(row.propertyTypeId, row.languageId, row.segment, row.environment)
      seen.add(key)
      const now = currentByKey.get(key)
      if (!now || !sameStored(now, row)) touched.add(row.languageId)
    }
    // One written before its property varied as it does now shows nowhere, so clearing it is no change.
    for (const [key, row] of currentByKey)
      if (!seen.has(key) && !this.#otherWay(row, properties)) touched.add(row.languageId)
    const valuesDiffer = touched.size > 0
    // Names: each language's, and the page's own name, as the scope takes them.
    const textAt = async (eventId: number) =>
      String(
        (
          await this.#db.q
            .selectFrom('content_version')
            .select('text')
            .where('id', '=', eventId)
            .executeTakeFirst()
        )?.text ?? '',
      )
    const head =
      scope.against === undefined
        ? await this.#draftHead(nodeId)
        : { id: scope.against, name: await textAt(scope.against) }
    const namesAt = async (eventId: number | undefined) =>
      eventId === undefined ? new Map<number, string | null>() : this.#namesAtVersion(eventId)
    const thenNames = await namesAt(targetId)
    const nowNames = await namesAt(head?.id)
    if (scope.against === undefined && this.kind !== 'media')
      for (const row of await this.#pageLanguages(nodeId))
        if (!nowNames.has(row.language_id)) nowNames.set(row.language_id, row.name)
    const names = new Set<number>()
    for (const [id, name] of thenNames) {
      const wanted = picked ? picked.has(`@name\u0000${id}`) : cultures ? cultures.has(id) : true
      if (wanted && nowNames.get(id) !== name) {
        names.add(id)
        touched.add(id)
      }
    }
    // Story 581: media is in a language by its name there, so one added since goes.
    const dropped = new Set<number>()
    if (this.kind === 'media' && !picked && !cultures && thenNames.size > 0)
      for (const [id, name] of nowNames)
        if (isNamed(name) && !isNamed(thenNames.get(id))) {
          dropped.add(id)
          touched.add(id)
        }
    const thenName = await textAt(targetId)
    const invariantName =
      (picked ? picked.has('@name\u0000') : !cultures) && thenName !== (head?.name ?? '')
    if (invariantName) touched.add(null)
    return {
      target,
      current,
      names,
      thenNames,
      dropped,
      invariantName,
      thenName,
      touched,
      valuesDiffer,
      notes,
    }
  }

  /** Whether a row was written while its property varied by language otherwise. */
  #otherWay(row: ValueRow, properties: ReadonlyMap<number, PropertyTypeRow>): boolean {
    const varies = properties.get(row.propertyTypeId)?.variesByCulture
    return varies !== undefined && varies === (row.languageId === null)
  }

  /** The languages a page has now, or had at a version; every language when it names none. */
  async #namedLanguages(nodeId: number, versionId: number): Promise<number[]> {
    const ids = new Set<number>()
    for (const row of await this.#db.q
      .selectFrom('document_culture_variation')
      .select('language_id')
      .where('node_id', '=', nodeId)
      .execute())
      ids.add(Number(row.language_id))
    for (const row of await this.#db.q
      .selectFrom('content_version_culture_variation')
      .select('language_id')
      .where('version_id', '=', versionId)
      .execute())
      ids.add(Number(row.language_id))
    return ids.size > 0 ? [...ids] : (await this.#languages()).map((l) => l.id)
  }

  /**
   * Which state of the draft a node is in (story 172): its latest event and its
   * latest value row. The second moves when an upgrade rewrites values under the
   * same event, which an editor's copy must not silently undo.
   */
  async revisionOf(key: string): Promise<string | undefined> {
    const node = await this.#nodes.byKey(key)
    return node ? this.#revision(node.id) : undefined
  }

  async #revision(nodeId: number): Promise<string> {
    if (this.#reads?.pages) {
      const own = (await this.#workspaceRow(nodeId)) ? (this.#workspace as number) : null
      const newest = (table: 'content_version' | 'property_value') =>
        this.#read('id', `newest:${table}:${own ?? ''}`, nodeId, async (ids) => {
          const rows = await this.#db.q
            .selectFrom(table)
            .select((eb) => ['node_id', eb.fn.max('id').as('id')])
            .where('node_id', 'in', ids)
            .where('workspace_id', own === null ? 'is' : '=', own)
            .groupBy('node_id')
            .execute()
          return new Map(rows.map((row) => [Number(row.node_id), Number(row.id)]))
        })
      return revisionString(await newest('content_version'), await newest('property_value'))
    }
    if (await this.#workspaceDocument(nodeId)) {
      const workspace = this.#workspace as number
      const mine = await this.#db.q
        .selectNoFrom((eb) => [
          eb
            .selectFrom('content_version')
            .select((e) => e.fn.max('id').as('id'))
            .where('node_id', '=', nodeId)
            .where('workspace_id', '=', workspace)
            .as('head'),
          eb
            .selectFrom('property_value')
            .select((e) => e.fn.max('id').as('id'))
            .where('node_id', '=', nodeId)
            .where('workspace_id', '=', workspace)
            .as('value'),
        ])
        .execute()
      return revisionString(mine[0]?.head, mine[0]?.value)
    }
    const rows = await this.#db.q
      .selectNoFrom((eb) => [
        eb
          .selectFrom('content_version')
          .select((e) => e.fn.max('id').as('id'))
          .where('node_id', '=', nodeId)
          .where('workspace_id', 'is', null)
          .as('head'),
        eb
          .selectFrom('property_value')
          .select((e) => e.fn.max('id').as('id'))
          .where('node_id', '=', nodeId)
          .where('workspace_id', 'is', null)
          .as('value'),
      ])
      .execute()
    return revisionString(rows[0]?.head, rows[0]?.value)
  }

  async #assertRevision(nodeId: number, expected: string | undefined): Promise<void> {
    if (expected === undefined) return
    const actual = await this.#revision(nodeId)
    if (actual === expected) return
    // Published meanwhile, its copy is gone: nobody else changed the page.
    if (this.#workspace !== undefined) await assertOpen(this.#db, [this.#workspace], 'none')
    throw new StaleRevisionError(expected, actual)
  }

  async #rollback(
    versionId: string,
    expectedRevision: string | undefined,
    scope: RollbackScope,
    userId: number | undefined,
  ): Promise<DocumentAggregate | undefined> {
    return this.#db.transaction(async (tx) => {
      const repo = this.#child(tx)
      const state = await this.#assertMayWrite(tx)
      const targetId = Number(versionId)
      const rows = await tx.q
        .selectFrom('content_version')
        .select(['node_id', 'text', 'user_id', 'version_date', 'workspace_id'])
        .where('id', '=', targetId)
        .execute()
      const target = rows[0]
      if (!target || !repo.#mayReadEvent(target.workspace_id)) return undefined
      const node = await repo.nodes.byId(Number(target.node_id))
      if (!node || repo.#madeElsewhere(node)) return undefined
      if (repo.#workspace !== undefined && !repo.sees(node)) return undefined
      await repo.#assertRevision(node.id, expectedRevision)
      const contentTypeNodeId = await repo.#contentTypeNodeId(node.id)
      if (!contentTypeNodeId) return undefined

      const whole = !scope.cultures && !scope.properties
      const plan = await repo.#rollbackRows(node.id, targetId, scope, target.workspace_id)
      const names = scope.exact ? undefined : await repo.#namesNow(node)
      if (repo.#workspace !== undefined)
        return repo.#rollbackInWorkspace(
          node,
          { ...target, id: targetId },
          plan,
          state,
          userId,
          names,
        )
      const head = await repo.#headEvent(node.id)
      const name = plan.invariantName
        ? plan.thenName
        : whole
          ? String(target.text ?? node.text ?? '')
          : String(head?.name ?? node.text ?? '')
      const eventId = await repo.#insertEvent(node.id, 'rollback', name, userId, false)
      await repo.#markRolledBackTo(eventId, target.version_date)

      await repo.#appendRows(node.id, eventId, state, plan.target, plan.current)
      if (whole) {
        // A version from before the page varied names no language: each keeps its name now.
        const named = await tx.q
          .selectFrom('content_version_culture_variation')
          .select('language_id')
          .where('version_id', '=', targetId)
          .limit(1)
          .executeTakeFirst()
        await repo.#copyCultureVariations(named || !head ? targetId : head.id, eventId)
        await repo.#restoreCultureNames(node.id, targetId)
      } else {
        // Each language's name as it is now, but for those the scope restores.
        if (head) await repo.#copyCultureVariations(head.id, eventId)
      }
      for (const languageId of plan.names) {
        const was = plan.thenNames.get(languageId) ?? null
        await tx.q
          .updateTable('content_version_culture_variation')
          .set({ name: was ?? '' })
          .where('version_id', '=', eventId)
          .where('language_id', '=', languageId)
          .execute()
        await tx.q
          .updateTable('document_culture_variation')
          .set({ name: was, edited: tx.dialect.boolValue(true) as boolean })
          .where('node_id', '=', node.id)
          .where('language_id', '=', languageId)
          .execute()
      }
      // Story 592: the languages it brought back, which its values alone may not say.
      for (const languageId of plan.touched)
        if (languageId !== null)
          await tx.q
            .insertInto('content_version_language')
            .values({ version_id: eventId, language_id: languageId })
            .execute()
      const free = names && (await repo.#freeVersionNames(node, eventId, names))
      const text = free ?? name
      await repo.nodes.rename(node.id, text)
      await repo.#changedDraft(node.id)
      const restored = await repo.#load({ ...node, text })
      if (restored) await recordFiles(tx, this.kind, node.id, restored)
      return restored
    })
  }

  /** Story 691: when the version a rollback brought back was made. */
  async #markRolledBackTo(eventId: number, versionDate: unknown): Promise<void> {
    const when = DbDate.fromDb(versionDate as string | Date | null)
    if (!when) return
    await this.#db.q
      .updateTable('content_version')
      .set({ rolled_back_to: DbDate.toDb(when) })
      .where('id', '=', eventId)
      .execute()
  }

  /**
   * Story 691: a rollback in a workspace is its newest version, the one brought back laid over
   * its copy of the page; Main's page, its names and its tree are untouched until a merge.
   */
  async #rollbackInWorkspace(
    node: NodeRow,
    target: { id: number; text: unknown; version_date: unknown },
    plan: {
      target: readonly ValueRow[]
      current: readonly ValueRow[]
      names: ReadonlySet<number>
      thenNames: ReadonlyMap<number, string | null>
      dropped: ReadonlySet<number>
      invariantName: boolean
      thenName: string
      touched: ReadonlySet<number | null>
    },
    state: SchemaStateRow,
    userId: number | undefined,
    /** Its names before it, where one it brings back is to be free (story 739). */
    before: readonly Named[] | undefined,
  ): Promise<DocumentAggregate | undefined> {
    const head = await this.#draftHead(node.id)
    const name = plan.invariantName ? plan.thenName : String(head?.name ?? node.text ?? '')
    await this.#touch(node)
    const eventId = await this.#insertWorkspaceEvent(node.id, 'rollback', name, userId)
    await this.#markRolledBackTo(eventId, target.version_date)
    await this.#appendRows(node.id, eventId, state, plan.target, plan.current)
    const names = new Map<number, string>()
    for (const row of await this.#db.q
      .selectFrom('content_version_culture_variation')
      .select(['language_id', 'name'])
      .where('version_id', '=', head?.id ?? -1)
      .execute())
      names.set(Number(row.language_id), String(row.name ?? ''))
    for (const languageId of plan.names) names.set(languageId, plan.thenNames.get(languageId) ?? '')
    for (const languageId of plan.dropped) names.set(languageId, '')
    const languages = await this.#languages()
    await this.#writeWorkspaceCultures(
      node.id,
      eventId,
      [...names].flatMap(([id, each]) => {
        const culture = languages.find((l) => l.id === id)?.isoCode
        return culture ? [{ culture, name: each }] : []
      }),
    )
    if (before) await this.#freeVersionNames(node, eventId, before)
    for (const languageId of plan.touched)
      if (languageId !== null)
        await this.#db.q
          .insertInto('content_version_language')
          .values({ version_id: eventId, language_id: languageId })
          .execute()
    await this.#setWorkspaceDocument(node.id, { edited: true })
    return this.#load(node)
  }

  async setPreventCleanup(versionId: string, prevent: boolean): Promise<boolean> {
    const rows = await this.#db.q
      .selectFrom('content_version as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .select(['v.id', 'v.workspace_id'])
      .where('v.id', '=', Number(versionId))
      .where((eb) =>
        eb.or([
          eb('n.workspace_id', 'is', null),
          eb('n.workspace_id', '=', this.#workspace ?? null),
        ]),
      )
      .execute()
    if (!rows[0] || !this.#mayReadEvent(rows[0].workspace_id)) return false
    await this.#db.q
      .updateTable('content_version')
      .set({ prevent_cleanup: this.#db.dialect.boolValue(prevent) as boolean })
      .where('id', '=', Number(versionId))
      .execute()
    return true
  }

  /**
   * Re-parents the branch under the bin, as Umbraco does: paths stay true, so a
   * later restore of an ancestor cannot reach into it. The branch root
   * remembers where it came from for the restore.
   */
  async moveToRecycleBin(key: string, options: RemovalOptions = {}): Promise<boolean> {
    const bin = this.#recycleBin
    if (bin === undefined) return false
    if (this.#workspace !== undefined) return this.#removeInWorkspace(key, 'trash', options)
    return this.#withTree(() =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        const node = await repo.nodes.byKey(key)
        if (!node || repo.#madeElsewhere(node)) return false
        if (node.parentId === bin) return true
        if (!options.accessChecked) await repo.#assertAccess('trash', [node])
        // Read before the move, while the branch's paths are still under the node's own.
        const branch = (
          await tx.q
            .selectFrom('node')
            .select('id')
            .where((eb) => eb.or([eb('id', '=', node.id), eb('path', 'like', `${node.path},%`)]))
            .execute()
        ).map((row) => Number(row.id))
        const t = tx.dialect.boolValue(true) as boolean
        const f = tx.dialect.boolValue(false) as boolean
        await tx.q
          .updateTable('document')
          .set({
            original_parent_id: node.parentId === SystemNodes.Root ? null : node.parentId,
            trashed_date: DbDate.toDb(new Date()),
          })
          .where('node_id', '=', node.id)
          .execute()
        // The whole branch goes with it, and stays unpublished while trashed. `edited` is left
        // as it was, as an unpublish leaves it.
        await tx.q
          .updateTable('node')
          .set({ trashed: t })
          .where((eb) => eb.or([eb('id', '=', node.id), eb('path', 'like', `${node.path},%`)]))
          .execute()
        await tx.q
          .updateTable('document')
          .set({ published: f })
          .where('node_id', 'in', (eb) =>
            eb
              .selectFrom('node')
              .select('id')
              .where((w) => w.or([w('id', '=', node.id), w('path', 'like', `${node.path},%`)])),
          )
          .execute()
        await languagesDown(tx, node)
        await repo.nodes.move(node.id, bin)
        await tx.q
          .updateTable('node')
          .set({ sort_order: await repo.#nextPlace(bin, node.id) })
          .where('id', '=', node.id)
          .execute()
        await keepFromBin(tx, node)
        // The branch is no longer published: other nodes drop it, and so does site search.
        await queueForSearch(tx, branch)
        await repo.#instructContent(node.key, node.path)
        return true
      }),
    )
  }

  /** Story 1023: puts an item in the bin back beneath one there that it was in. */
  async backInBin(key: string, parentKey: string): Promise<boolean> {
    this.#refuseInWorkspace('What is in the recycle bin is put in order in Main only.')
    return this.#withTree(() =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        const [node, parent] = [await repo.nodes.byKey(key), await repo.nodes.byKey(parentKey)]
        if (!node?.trashed || !parent?.trashed) return false
        if (parent.path.split(',').includes(String(node.id))) return false
        await repo.nodes.move(node.id, parent.id)
        await tx.q
          .updateTable('document')
          .set({ original_parent_id: null, trashed_date: null })
          .where('node_id', '=', node.id)
          .execute()
        await repo.#instructContent(node.key)
        return true
      }),
    )
  }

  async delete(key: string, options: RemovalOptions = {}): Promise<boolean> {
    if (this.#workspace !== undefined) return this.#removeInWorkspace(key, 'delete', options)
    return this.#withTree(() => this.#delete(key, options))
  }

  /**
   * Story 816: refuses removing pages that others here use as a sign-in or no-access page, or
   * restoring pages whose own are in the recycle bin, all of `keys` going or coming as one.
   * Asked inside `atomically`, no rule can be set between it and the write.
   */
  async assertAccess(act: 'trash' | 'delete' | 'restore', keys: readonly string[]): Promise<void> {
    const nodes: NodeRow[] = []
    for (const some of inChunks(new Set(keys.map(normaliseUuid))))
      nodes.push(...(await this.#nodes.byKeys(some)))
    await this.#assertAccess(act, nodes)
  }

  async #assertAccess(
    act: 'trash' | 'delete' | 'restore',
    nodes: readonly NodeRow[],
  ): Promise<void> {
    if (this.kind !== 'document') return
    const pages = await inTheWay(this.#db, act, nodes, this.#workspace)
    if (pages.length > 0) throw new AccessPageError(act === 'restore' ? act : 'remove', pages)
  }

  /** Story 931: what is below each of these in the recycle bin goes in the change that moved it there. */
  async keepDeleted(keys: readonly string[]): Promise<void> {
    if (this.#workspace !== undefined) return
    for (const some of inChunks(new Set(keys.map(normaliseUuid))))
      for (const node of await this.#nodes.byKeys(some)) await this.#keepDeleted(node)
  }

  async #keepDeleted(node: NodeRow): Promise<void> {
    if (node.trashed && this.#recycleBin !== undefined) await keepBelowInBin(this.#db, this, node)
  }

  /**
   * Story 934: what the recycle bin took down is served again by the versions it was served by,
   * which the bin leaves marked. Answers those that can't be: a version is not as it was.
   */
  async serveAgain<T extends ServedAgain>(items: readonly T[]): Promise<T[]> {
    const { served, not } = await this.#servedAgain(items)
    await this.#queueForSearch(served.map(({ id }) => id))
    for (const { key } of served) await this.#instructContent(key)
    return not
  }

  /** Reads a branch in the recycle bin as it was served before it went there. */
  async readAsServed<R>(
    node: NodeRow,
    items: readonly ServedAgain[],
    read: () => Promise<R>,
  ): Promise<R> {
    // Those beside the branch stay as they are, in the bin (story 1084).
    const inside = new Set(
      (await this.#nodes.byKeys(items.map(({ key }) => key)))
        .filter(({ id, path }) => id === node.id || path.startsWith(`${node.path},`))
        .map(({ key }) => normaliseUuid(key)),
    )
    // Story 1060: one given a newer draft in the bin had the same version live before it.
    const { served } = await this.#servedAgain(
      items.filter(({ key }) => inside.has(normaliseUuid(key))),
      true,
    )
    const trashed = (is: boolean) =>
      this.#db.q
        .updateTable('node')
        .set({ trashed: this.#db.dialect.boolValue(is) as boolean })
        .where((eb) => eb.or([eb('id', '=', node.id), eb('path', 'like', `${node.path},%`)]))
        .execute()
    await trashed(false)
    const out = await read()
    await trashed(true)
    await keepFromBin(this.#db, node)
    for (const some of inChunks(served.map(({ id }) => id)))
      await this.#db.q
        .updateTable('document')
        .set({ published: this.#db.dialect.boolValue(false) as boolean })
        .where('node_id', 'in', some)
        .execute()
    await languagesDown(this.#db, node)
    for (const { id } of served) this.#written(id, 'document', 'page-languages')
    return out
  }

  async #servedAgain<T extends ServedAgain>(
    items: readonly T[],
    draftsSince = false,
  ): Promise<{ served: Array<{ id: number; key: string }>; not: T[] }> {
    const yes = this.#db.dialect.boolValue(true) as boolean
    const served: Array<{ id: number; key: string }> = []
    const not: T[] = []
    for (const some of inChunks(items)) {
      const ids = new Map(
        (await this.#nodes.byKeys(some.map(({ key }) => key))).map((node) => [
          normaliseUuid(node.key),
          node.id,
        ]),
      )
      const there = [...ids.values()]
      if (there.length === 0) continue
      const pages = new ReadAhead()
      pages.expect('id', there)
      const reader = this.reading({ pages })
      const languages = grouped(
        await this.#db.q
          .selectFrom('document_culture_variation')
          .select(['node_id', 'language_id', 'published_event_id'])
          .where('node_id', 'in', there)
          .execute(),
        (row) => Number(row.node_id),
      )
      const again: number[] = []
      const inLanguage = new Map<number, number[]>()
      for (const item of some) {
        const id = ids.get(normaliseUuid(item.key))
        if (id === undefined) continue
        const own = new Map(
          (languages.get(id) ?? []).map((row) => [
            Number(row.language_id),
            Number(row.published_event_id),
          ]),
        )
        // A language removed since has nothing left to serve.
        const live = item.served.filter(
          (each) => each.eventId !== null && (each.languageId === null || own.has(each.languageId)),
        )
        const same =
          (draftsSince || item.head === ((await reader.#headEvent(id))?.id ?? null)) &&
          (live.length === 0 ||
            (item.published === ((await reader.#publishedEventId(id)) ?? null) &&
              live.every((each) =>
                each.languageId === null
                  ? own.size === 0 && each.eventId === item.published
                  : own.get(each.languageId) === each.eventId,
              )))
        if (!same) {
          not.push(item)
          continue
        }
        if (live.length === 0) continue
        again.push(id)
        served.push({ id, key: normaliseUuid(item.key) })
        for (const { languageId } of live)
          if (languageId !== null)
            inLanguage.set(languageId, [...(inLanguage.get(languageId) ?? []), id])
      }
      if (again.length === 0) continue
      await this.#db.q
        .updateTable('document')
        .set({ published: yes })
        .where('node_id', 'in', again)
        .execute()
      for (const [languageId, pages] of inLanguage)
        await this.#db.q
          .updateTable('document_culture_variation')
          .set({ published: yes })
          .where('language_id', '=', languageId)
          .where('node_id', 'in', pages)
          .execute()
      for (const id of again) this.#written(id, 'document', 'page-languages')
      await this.#recomputeEdited(again)
    }
    return { served, not }
  }

  /**
   * Story 816: the rules of the pages in these branches, taken away before they are deleted one
   * by one, as a page's sign-in page may go before it does. Those beneath `staying` keep theirs.
   */
  async dropAccess(keys: readonly string[], staying: readonly string[] = []): Promise<void> {
    if (this.kind !== 'document' || this.#workspace !== undefined || keys.length === 0) return
    const idsOf = async (some: readonly string[]) => {
      const out = new Set<string>()
      for (const part of inChunks(new Set(some.map(normaliseUuid))))
        for (const node of await this.#nodes.byKeys(part)) out.add(String(node.id))
      return out
    }
    const [going, kept] = [await idsOf(keys), await idsOf(staying)]
    const under = (path: string, of: ReadonlySet<string>) =>
      path.split(',').some((id) => of.has(id))
    const rules = (
      await this.#db.q
        .selectFrom('public_access as a')
        .innerJoin('node as n', 'n.id', 'a.node_id')
        .select(['a.id', 'n.path'])
        .execute()
    ).filter(({ path }) => under(String(path), going) && !under(String(path), kept))
    if (rules.length === 0) return
    await dropRules(
      this.#db,
      rules.map(({ id }) => Number(id)),
    )
    await this.#publicAccessChanged(this.#db)
  }

  /** The other servers read a page's rule again. */
  async #publicAccessChanged(tx: Db): Promise<void> {
    await appendCacheInstruction(tx, {
      kind: 'content',
      payload: { publicAccess: true },
      by: this.#nodeId,
    })
  }

  /**
   * A delete in a workspace: a page made there goes, with its branch; a Main
   * page is recorded as going, and goes at merge (story 375).
   */
  async #removeInWorkspace(
    key: string,
    kind: 'trash' | 'delete',
    options: RemovalOptions,
  ): Promise<boolean> {
    return this.#withTree(() =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        const node = await repo.nodes.byKey(key)
        if (!node || !repo.sees(node)) return false
        if (!options.accessChecked) await repo.#assertAccess(kind, [node])
        if (node.workspaceId === this.#workspace) {
          await repo.#refuseLosingMovedIn(node)
          // A Main page waiting to move in beneath it stays where Main has it (story 606).
          await tx.q
            .deleteFrom('workspace_pending')
            .where('workspace_id', '=', node.workspaceId as number)
            .where('kind', '=', 'move')
            .where('target_parent_id', 'in', (eb) =>
              eb
                .selectFrom('node')
                .select('id')
                .where((w) => w.or([w('id', '=', node.id), w('path', 'like', `${node.path},%`)])),
            )
            .execute()
          await deleteNodeRows(tx, { branch: node })
        } else await repo.#recordRemoval(node, kind)
        return true
      }),
    )
  }

  /**
   * One in Main's bin by itself is no change once binned again, but for what the workspace made or
   * moved into it, which goes along (story 1050); binned by itself, it stays so.
   */
  async #recordRemoval(node: NodeRow, kind: 'trash' | 'delete'): Promise<void> {
    const workspace = this.#workspace as number
    const places = await placesIn(this.#db, workspace)
    const own = places.given.get(node.id)?.to
    if (kind === 'trash' && own === 'bin') return
    if (node.trashed || places.lost(node.id))
      await this.#db.q
        .deleteFrom('workspace_pending')
        .where('workspace_id', '=', workspace)
        .where('node_id', '=', node.id)
        .where('kind', 'in', ['move', 'trash'])
        .execute()
    if (
      kind === 'trash' &&
      node.parentId === this.#recycleBin &&
      !(await holdsOwn(this.#db, workspace, node))
    )
      return
    await this.#recordPending(node, kind)
    if (kind === 'trash' && node.trashed) await keepFromBin(this.#db, node)
  }

  /** Main's items moved into one made here go back where Main has them, which may be deleted here. */
  async #refuseLosingMovedIn(node: NodeRow): Promise<void> {
    const places = await placesIn(this.#db, node.workspaceId as number)
    const lost: number[] = []
    for (const [id, { path, to }] of places.given) {
      if (typeof to !== 'number' || !places.of({ path }).ids.includes(node.id)) continue
      const above = path.split(',').slice(0, -1).join(',')
      if (places.of({ path: above }).gone) lost.push(id)
    }
    if (lost.length === 0) return
    const [first] = await this.#nodes.byIds(lost)
    throw new WorkspaceRefusedError(
      `"${first?.text ?? ''}" was moved into it, and what it was in is deleted here. Move "${first?.text ?? ''}" somewhere else first.`,
    )
  }

  /** Where an item is as this repository sees it: with a workspace, as that has it. */
  async placeOf(node: NodeRow): Promise<WorkspacePlace> {
    return (await this.placesOf([node])).get(node.id) as WorkspacePlace
  }

  /** Why the first of these in the bin can't come out of it, for its type (story 1026). */
  async whyStaysInBin(nodes: readonly NodeRow[]): Promise<string | undefined> {
    const places = await this.placesOf(nodes)
    for (const node of nodes) {
      const why =
        places.get(node.id)?.binned && (await whyNotOutOfBin(this.#db, node, this.#workspace))
      if (why) return why
    }
    return undefined
  }

  /** The same for several, by their nodes. */
  async placesOf(nodes: readonly NodeRow[]): Promise<Map<number, WorkspacePlace>> {
    const places =
      this.#workspace === undefined ? undefined : await placesIn(this.#db, this.#workspace)
    return new Map(nodes.map((node) => [node.id, places?.standing(node) ?? placeInMain(node)]))
  }

  /**
   * Story 606: a page moved to the recycle bin by the merge, kept until then with its branch.
   * One made in the workspace goes unpublished with all beneath it, as the bin leaves a branch.
   */
  async binAtMerge(key: string): Promise<boolean> {
    if (this.#recycleBin === undefined) return this.delete(key, { accessChecked: true })
    return this.#withTree(() =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        const node = await repo.nodes.byKey(key)
        if (!node || !repo.sees(node)) return false
        await repo.#recordPending(node, 'trash')
        if (node.workspaceId !== this.#workspace) return true
        const branch = () =>
          tx.q
            .selectFrom('node')
            .select('id')
            .where('workspace_id', '=', this.#workspace as number)
            .where((eb) => eb.or([eb('id', '=', node.id), eb('path', 'like', `${node.path},%`)]))
        const f = tx.dialect.boolValue(false) as boolean
        for (const table of ['workspace_document', 'workspace_document_culture'] as const)
          await tx.q
            .updateTable(table)
            // Story 793: taken out of the bin again, it is down as one in Main is.
            .set({ published: f, base_published: f })
            .where('workspace_id', '=', this.#workspace as number)
            .where('node_id', 'in', branch())
            .execute()
        return true
      }),
    )
  }

  /** Story 606: how many pages a delete in the workspace takes with one made there; null for any other. */
  async madeBeneath(key: string): Promise<number | null> {
    const node = await this.#nodes.byKey(key)
    if (!node || this.#workspace === undefined || node.workspaceId !== this.#workspace) return null
    const row = await this.#db.q
      .selectFrom('node')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('path', 'like', `${node.path},%`)
      .executeTakeFirst()
    return Number(row?.n ?? 0)
  }

  #refuseInWorkspace(reason: string): void {
    if (this.#workspace !== undefined) throw new WorkspaceRefusedError(reason)
  }

  /**
   * Story 691: an event this scope reads: Main's, and in a workspace its own; another's never,
   * from Main included (story 893).
   */
  #mayReadEvent(workspaceId: unknown): boolean {
    return (
      workspaceId === null || workspaceId === undefined || Number(workspaceId) === this.#workspace
    )
  }

  /**
   * A version's values, newest per key: Main's as it wrote them, or, for a workspace's own,
   * the workspace's copy as it stood then, over the Main version it began from (story 691).
   */
  async #rowsAtVersion(nodeId: number, eventId: number, workspaceId: unknown): Promise<ValueRow[]> {
    if (this.#workspace !== undefined && workspaceId !== null && workspaceId !== undefined)
      return this.#workspaceView(nodeId, eventId)
    return this.#writtenRowsAsOf(nodeId, eventId)
  }

  /** The values a page holds now, as this scope sees them: in a workspace, its copy. */
  async #rowsNow(nodeId: number): Promise<ValueRow[]> {
    return this.#workspace === undefined
      ? this.#currentValueRows(nodeId)
      : this.#visibleValueRows(nodeId)
  }

  /** The draft's event, as this scope sees it: in a workspace, its newest, else Main's. */
  async #draftHead(nodeId: number): Promise<{ id: number; name: string } | undefined> {
    if (this.#workspace !== undefined && (await this.#workspaceDocument(nodeId))) {
      const own = await this.#workspaceHead(nodeId)
      if (own) return { id: Number(own.id), name: String(own.text ?? '') }
    }
    return this.#headEvent(nodeId)
  }

  async #delete(key: string, options: RemovalOptions): Promise<boolean> {
    return this.#db.transaction(async (tx) => {
      const node = await new NodeRepository(tx).byKey(key)
      if (!node || this.#madeElsewhere(node)) return false
      if (!options.accessChecked) await this.#child(tx).#assertAccess('delete', [node])
      if (!options.kept) await this.#child(tx).#keepDeleted(node)
      const { rules } = await deleteNodeRows(tx, { branch: node })
      if (rules) await this.#publicAccessChanged(tx)
      // A page deleted from the bin was never served, but an item deleted
      // directly may have been: every node is told (story 174).
      await this.#child(tx).#instructContent(node.key, node.path)
      return true
    })
  }

  /**
   * Deletes these nodes and their rows, and no others (story 246): a large branch
   * is deleted a chunk at a time, deepest first, so no transaction holds it all
   * and a parent always outlasts its children.
   */
  async deleteNodes(ids: readonly number[]): Promise<void> {
    if (ids.length === 0) return
    await this.#withTree(() => this.#db.transaction((tx) => deleteNodeRows(tx, { ids })))
  }

  /**
   * Re-parents a node and its branch under `targetKey` (null: the root), last
   * among its new siblings. Refused when the target is the node or below it.
   */
  /** Which of these have a move waiting for the workspace's merge, or lost their place in it. */
  async waitingToMove(nodeIds: readonly number[]): Promise<Set<number>> {
    if (this.#workspace === undefined || nodeIds.length === 0) return new Set()
    const rows = await this.#db.q
      .selectFrom('workspace_pending')
      .select('node_id')
      .where('workspace_id', '=', this.#workspace)
      .where('node_id', 'in', [...nodeIds])
      .where('kind', 'in', ['move', 'orphaned'])
      .execute()
    return new Set(rows.map((row) => Number(row.node_id)))
  }

  async move(
    key: string,
    targetKey: string | null,
    options: PlacedOptions = {},
  ): Promise<'moved' | 'notFound' | 'invalid'> {
    return this.#withTree(async () =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        await this.#assertMayWrite(tx)
        const node = await repo.nodes.byKey(key)
        if (!node || !repo.sees(node)) return 'notFound'
        const target = targetKey ? await repo.nodes.byKey(targetKey) : undefined
        if (targetKey && (!target || !repo.#isThere(target))) return 'notFound'
        if (target && (await repo.whyNotInto(target, node))) return 'invalid'
        if (!options.typesLater && (await repo.placeOf(node)).binned)
          await assertOutOfBin(tx, node, this.#workspace)
        if (this.#workspace !== undefined) {
          // A page made here moves; a Main page's move waits for the merge.
          if (node.workspaceId === this.#workspace) {
            const into = target?.id ?? SystemNodes.Root
            await repo.nodes.move(node.id, into)
            await tx.q
              .updateTable('node')
              .set({ sort_order: options.sortOrder ?? (await repo.#nextPlace(into, node.id)) })
              .where('id', '=', node.id)
              .execute()
            await markTrashed(tx, node.id, false)
            // Story 606: placed again, it no longer waits for a parent Main deleted.
            await tx.q
              .deleteFrom('workspace_pending')
              .where('workspace_id', '=', node.workspaceId as number)
              .where('node_id', '=', node.id)
              .where('kind', 'in', ['orphaned', 'trash'])
              .execute()
          } else if (!node.trashed && node.parentId === (target?.id ?? SystemNodes.Root)) {
            // Back where Main has it: the move that was waiting is taken away (story 627).
            const taken = await tx.q
              .deleteFrom('workspace_pending')
              .where('workspace_id', '=', this.#workspace)
              .where('node_id', '=', node.id)
              .where('kind', 'in', ['move', 'trash'])
              .executeTakeFirst()
            if (Number(taken.numDeletedRows) > 0) await putBackInOrder(tx, this.#workspace, node.id)
          } else
            await repo.#recordPending(node, 'move', {
              targetParentId: target?.id ?? SystemNodes.Root,
              sortOrder: options.sortOrder ?? null,
            })
          await repo.#nameWhere(node, target?.id ?? SystemNodes.Root, options)
          return 'moved'
        }
        const parentId = target?.id ?? SystemNodes.Root
        // Out of the bin is a restore, as Umbraco's Move treats it.
        if (node.trashed) {
          if (!options.accessChecked) await repo.#assertAccess('restore', [node])
          await repo.#outOfBin(node)
          await tx.q
            .updateTable('node')
            .set({ trashed: tx.dialect.boolValue(false) as boolean })
            .where((eb) => eb.or([eb('id', '=', node.id), eb('path', 'like', `${node.path},%`)]))
            .execute()
          await tx.q
            .updateTable('document')
            .set({ original_parent_id: null, trashed_date: null })
            .where('node_id', '=', node.id)
            .execute()
        }
        await repo.nodes.move(node.id, parentId)
        await tx.q
          .updateTable('node')
          .set({ sort_order: await repo.#nextPlace(parentId, node.id) })
          .where('id', '=', node.id)
          .execute()
        if (node.trashed) await putBackMade(tx, node)
        // A provider outside the database filters on the paths it was given (story 273).
        const placed = searchesOutsideDatabase(tx) ? await repo.nodes.byId(node.id) : undefined
        if (placed) {
          const moved = await tx.q
            .selectFrom('node')
            .select('id')
            .where((eb) =>
              eb.or([eb('id', '=', placed.id), eb('path', 'like', `${placed.path},%`)]),
            )
            .execute()
          await queueForSearch(
            tx,
            moved.map((row) => Number(row.id)),
          )
        }
        await repo.#nameWhere(node, parentId, options)
        await repo.#instructContent(node.key, node.path)
        return 'moved'
      }),
    )
  }

  /**
   * Copies a node's current draft (and, optionally, its branch) under
   * `targetKey`. Copies are unpublished and take a free name among their new
   * siblings (`Home (1)`), as Umbraco names them. `key` is the top copy's.
   */
  async copy(
    key: string,
    targetKey: string | null,
    options: { includeDescendants: boolean; userId?: number; key?: string },
  ): Promise<string | undefined> {
    if (this.kind === 'media')
      this.#refuseInWorkspace('Copying this is done in Main only, for now.')
    const source = await this.byKey(key)
    if (!source) return undefined
    if (targetKey) {
      const target = await this.#nodes.byKey(targetKey)
      if (!target || !this.#isThere(target)) return undefined
      await this.#parentFor(targetKey)
    }
    const copyOne = async (
      from: DocumentAggregate,
      parentKey: string | null,
      key: string = crypto.randomUUID(),
    ): Promise<string> => {
      const siblings = await this.#siblingNames(parentKey)
      const variants = from.variants.map((variant) => ({
        culture: variant.culture,
        segment: variant.segment,
        name:
          variant.culture === null
            ? uniqueName(variant.name, (name) => siblings.has(name.toLowerCase()))
            : variant.name,
      }))
      const created = await this.create({
        key,
        contentTypeKey: from.contentTypeKey,
        parentKey,
        values: from.values,
        variants,
        userId: options.userId,
        copyOf: from.key,
      })
      return created.key
    }
    // Read whole before any is written, so a page copied below itself does not copy its copy.
    const copied = await this.#branchToCopy(source, options.includeDescendants)
    const copyBranch = async (
      branch: BranchToCopy,
      parentKey: string | null,
      key?: string,
    ): Promise<string> => {
      const newKey = await copyOne(branch.page, parentKey, key)
      for (const key of branch.below) {
        const below = copied.get(key)
        if (below) await copyBranch(below, newKey)
      }
      return newKey
    }
    return copyBranch(copied.get(source.key) as BranchToCopy, targetKey, options.key)
  }

  /** What is below a page here, by its parent: what a copy of its branch takes, and is asked about. */
  async #belowHere(top: NodeRow): Promise<Map<number, Array<NodeRow & { place: NodePlace }>>> {
    // Where this place has it: Main may have binned since what a workspace moved.
    const binned = (await nodePlaces(this.#db, [top], this.#workspace)).get(top.id)?.trashed
    const found = (await pagesBelow(this.#db, top.key, this.#workspace, this.objectType)).filter(
      ({ trashed }) => trashed === binned,
    )
    const places = await this.placesOf(found.map(({ node }) => node))
    return childrenByParent(
      top.id,
      found.map(({ node, key: _key, ...place }) => ({
        ...node,
        place,
        ids: (places.get(node.id) as WorkspacePlace).ids,
      })),
    )
  }

  /** The pages below one here, where this place has them, parents before children. */
  async branchHere(key: string): Promise<NodeRow[]> {
    const top = await this.#nodes.byKey(key)
    if (!top) return []
    if (this.#workspace === undefined) return this.#nodes.descendants(top, [this.objectType])
    return [...(await this.#belowHere(top)).values()].flat().map(({ place: _, ...node }) => node)
  }

  /** The pages below one that a copy of its branch takes, each with its place. */
  async placesToCopy(key: string): Promise<Array<NodePlace & { key: string }>> {
    const top = await this.#nodes.byKey(key)
    if (!top) return []
    return [...(await this.#belowHere(top)).values()]
      .flat()
      .map((page) => ({ ...page.place, key: normaliseUuid(page.key) }))
  }

  /**
   * The pages that go with one, each with where Main has it and, in a workspace, where that does.
   * `from` is what is between the two, by key, and itself.
   */
  async placesBelow(key: string): Promise<Array<{ from: string[]; places: NodePlace[] }>> {
    const top = normaliseUuid(key)
    const below = await this.placesToCopy(top)
    const rows =
      this.#workspace === undefined ? [] : await this.#nodes.byKeys(below.map((page) => page.key))
    const ids = new Map(rows.map((row) => [normaliseUuid(row.key), row.id]))
    const main = await nodePlaces(this.#db, rows)
    return below.map(({ key: page, ...here }) => {
      const there = main.get(ids.get(page) ?? 0)
      return {
        from: here.chain.slice(here.chain.indexOf(top) + 1),
        places: there ? [here, there] : [here],
      }
    })
  }

  /** Every page in the recycle bin, with its place; `above` is what it is in there, by key. */
  async placesInBin(): Promise<Array<{ above: string[]; places: NodePlace[] }>> {
    const rows = await this.#nodes.binned([ObjectTypes.Document])
    const places = await nodePlaces(this.#db, rows)
    return rows.flatMap((row) => {
      const place = places.get(row.id)
      return place ? [{ above: place.chain.slice(0, -1), places: [place] }] : []
    })
  }

  /** A page and the pages below it here, by key. */
  async #branchToCopy(
    source: DocumentAggregate,
    includeDescendants: boolean,
  ): Promise<Map<string, BranchToCopy>> {
    const branch = new Map<string, BranchToCopy>()
    const top = includeDescendants ? await this.#nodes.byKey(source.key) : undefined
    const inside = top ? await this.#belowHere(top) : new Map<number, NodeRow[]>()
    const read = async (page: DocumentAggregate, id: number | undefined) => {
      const below: string[] = []
      branch.set(page.key, { page, below })
      const items = id === undefined ? undefined : inside.get(id)
      if (id === undefined || !items) return
      const placed = await this.placedChildren(page.key, { inBin: true })
      for (const child of inPlacedOrder(items, placed, id)) {
        const loaded = await this.#load(child)
        if (!loaded) continue
        below.push(loaded.key)
        await read(loaded, child.id)
      }
    }
    await read(source, top?.id)
    return branch
  }

  /** Whether each of these is below a parent, or in a workspace will be: `into` are those it moves there. */
  async #allBelow(
    parentId: number,
    items: ReadonlyArray<{ key: string }>,
    into: ReadonlySet<number>,
  ): Promise<boolean> {
    const nodes = await this.#nodes.byKeys(items.map(({ key }) => key))
    const byKey = new Map(nodes.map((node) => [node.key, node]))
    const gone = await goneIn(this.#db, this.#workspace)
    return items.every(({ key }) => {
      const node = byKey.get(normaliseUuid(key))
      return (
        node &&
        this.sees(node) &&
        (into.has(node.id) || (node.parentId === parentId && !gone?.has(node)))
      )
    })
  }

  /** Whether `sort` would take these below a parent. */
  async maySort(
    parentKey: string | null,
    sorting: ReadonlyArray<{ key: string }>,
  ): Promise<boolean> {
    const parentId = parentKey ? (await this.#nodes.byKey(parentKey))?.id : SystemNodes.Root
    if (parentId === undefined) return false
    return this.#allBelow(parentId, sorting, await this.#movedInto(parentId))
  }

  /** Sets the sort order of the given children of `parentKey` (null: the root). */
  async sort(
    parentKey: string | null,
    sorting: ReadonlyArray<{ key: string; sortOrder: number }>,
    /** `exact`: these numbers and no others, chosen with what the workspace moves there in mind. */
    { exact = false }: { exact?: boolean } = {},
  ): Promise<'sorted' | 'notFound'> {
    return this.#withTree(async () =>
      this.#db.transaction(async (tx) => {
        await this.#assertMayWrite(tx)
        const parent = parentKey ? await this.#child(tx).nodes.byKey(parentKey) : undefined
        const parentId = parentKey ? parent?.id : SystemNodes.Root
        if (parentId === undefined) return 'notFound'
        if (
          parent &&
          this.#workspace !== undefined &&
          (await this.#child(tx).placeOf(parent)).binned
        )
          throw new InvalidParentError('What is in the recycle bin can’t be put in order here.')
        const into = exact ? new Set<number>() : await this.#child(tx).#movedInto(parentId)
        if (!(await this.#child(tx).#allBelow(parentId, sorting, into))) return 'notFound'
        if (this.#workspace !== undefined)
          sorting = await (into.size > 0 ? placesWithMovedIn : allPlaces)(
            tx,
            this.#workspace,
            parentId,
            this.objectType,
            sorting,
          )
        const nodes = await new NodeRepository(tx).byKeys(sorting.map((s) => s.key))
        const byKey = new Map(nodes.map((n) => [n.key, n]))
        const placed = new HeldWrites(tx)
        const waiting: Array<{ node: NodeRow; sortOrder: number }> = []
        for (const item of sorting) {
          const node = byKey.get(normaliseUuid(item.key)) as NodeRow
          if (into.has(node.id)) {
            // Its number goes with the move.
            await tx.q
              .updateTable('workspace_pending')
              .set({ sort_order: item.sortOrder })
              .where('workspace_id', '=', this.#workspace as number)
              .where('node_id', '=', node.id)
              .where('kind', '=', 'move')
              .execute()
            continue
          }
          if (this.#workspace !== undefined && node.workspaceId !== this.#workspace) {
            // Main's order is kept until the merge.
            waiting.push({ node, sortOrder: item.sortOrder })
            continue
          }
          placed.change('node', { id: node.id }, { sort_order: item.sortOrder })
          if (this.#workspace === undefined) await this.#child(tx).#instructContent(node.key)
        }
        await placed.flush()
        await this.#child(tx).#recordSorts(waiting)
        return 'sorted'
      }),
    )
  }

  /**
   * Re-sorts every child of `parentKey` by name or date, as the "Sort children" dialog asks: by
   * the version in `culture`, the site's default where none is named, letters in its order.
   */
  async sortChildrenBy(
    parentKey: string | null,
    field: 'Name' | 'CreateDate' | 'UpdateDate',
    direction: 'Ascending' | 'Descending',
    culture: string | null = null,
  ): Promise<'sorted' | 'notFound'> {
    const children = await this.children(parentKey, 0, Number.MAX_SAFE_INTEGER)
    if (parentKey && !(await this.#nodes.byKey(parentKey))) return 'notFound'
    const main = (await this.#languages()).find((l) => l.isDefault)?.isoCode ?? null
    const loaded = await Promise.all(
      children.items.map(async (node) => {
        const variants = (await this.#load(node))?.variants ?? []
        const inLanguage = (iso: string | null) =>
          variants.find((v) => v.name.trim() && v.culture?.toLowerCase() === iso?.toLowerCase())
        const shown =
          inLanguage(culture ?? main) ??
          inLanguage(null) ??
          inLanguage(main) ??
          variants.find((v) => v.name.trim())
        const created = node.createDate ?? new Date(0)
        return {
          node,
          name: shown?.name ?? node.text ?? '',
          at: (field === 'UpdateDate' ? (shown?.updateDate ?? created) : created).getTime(),
        }
      }),
    )
    const letters = lettersOf(culture ?? main)
    loaded.sort((a, b) => {
      const order =
        (field === 'Name' ? letters.compare(a.name, b.name) : a.at - b.at) || a.node.id - b.node.id
      return direction === 'Ascending' ? order : -order
    })
    return this.sort(
      parentKey,
      loaded.map((entry, index) => ({ key: entry.node.key, sortOrder: index })),
    )
  }

  /**
   * Takes a branch out of the recycle bin to `targetKey`, or back where it was
   * when no target is given. Restored content is unpublished.
   */
  async restore(
    key: string,
    targetKey: string | null | undefined,
    options: PlacedOptions = {},
  ): Promise<'restored' | 'notFound' | 'invalid'> {
    this.#refuseInWorkspace('The recycle bin is Main’s: restore a page there.')
    return this.#withTree(async () =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        const node = await repo.nodes.byKey(key)
        if (!node || node.objectType !== this.objectType || !node.trashed) return 'notFound'
        let parentKey: string | null
        if (targetKey !== undefined && targetKey !== null) parentKey = targetKey
        else if (targetKey === null) parentKey = null
        else parentKey = (await repo.originalParent(key)) ?? null
        const parent = parentKey ? await repo.nodes.byKey(parentKey) : undefined
        if (parentKey && (!parent || !repo.#isThere(parent) || (await repo.whyNotInto(parent))))
          return 'invalid'
        if (!options.accessChecked) await repo.#assertAccess('restore', [node])
        await this.#assertMayWrite(tx)
        if (!options.typesLater) await assertOutOfBin(tx, node)
        const parentId = parent?.id ?? SystemNodes.Root
        await repo.#outOfBin(node)
        await tx.q
          .updateTable('node')
          .set({ trashed: tx.dialect.boolValue(false) as boolean })
          .where((eb) => eb.or([eb('id', '=', node.id), eb('path', 'like', `${node.path},%`)]))
          .execute()
        await repo.nodes.move(node.id, parentId)
        await tx.q
          .updateTable('node')
          .set({ sort_order: await repo.#nextPlace(parentId, node.id) })
          .where('id', '=', node.id)
          .execute()
        await tx.q
          .updateTable('document')
          .set({ original_parent_id: null, trashed_date: null })
          .where('node_id', '=', node.id)
          .execute()
        await putBackMade(tx, node)
        await repo.#nameWhere(node, parentId, options)
        // Nothing published comes back, but a preview's drafts do.
        await repo.#instructContent(node.key)
        return 'restored' as const
      }),
    )
  }

  /** Story 919: a branch binned by an earlier release kept the languages it was live in. */
  async #outOfBin(node: NodeRow): Promise<void> {
    await languagesDown(this.#db, node)
    for (const { id } of [node, ...(await this.#nodes.below(node, [this.objectType]))])
      this.#written(id, 'page-languages')
  }

  /**
   * Publishes a node, then its descendants shallowest first: those already
   * published, or every one when `includeUnpublished`. A descendant that cannot
   * publish (a missing mandatory value, an unpublished parent) is reported and
   * skipped, and so is its branch below. In a workspace each is published there,
   * those it deletes left out (story 778).
   */
  async publishBranch(
    key: string,
    cultures: readonly string[] | null,
    includeUnpublished: boolean,
  ): Promise<{ published: string[]; failed: Array<{ key: string; reason: string }> } | undefined> {
    return this.#withTree(() => this.#publishBranch(key, cultures, includeUnpublished))
  }

  async #publishBranch(
    key: string,
    cultures: readonly string[] | null,
    includeUnpublished: boolean,
  ): Promise<{ published: string[]; failed: Array<{ key: string; reason: string }> } | undefined> {
    const root = await this.#nodes.byKey(key)
    if (!root || !this.sees(root) || root.trashed) return undefined
    const published: string[] = []
    const failed: Array<{ key: string; reason: string }> = []
    try {
      await this.publish(root.key, cultures)
      published.push(root.key)
    } catch (error) {
      if (!(error instanceof PublishBlockedError)) throw error
      return { published, failed: [{ key: root.key, reason: error.message }] }
    }
    const below = await this.#nodes.descendants(root, [this.objectType], this.#workspace)
    const gone = await this.#deletedHere()
    const skipped: string[] = []
    for (const { id, key: nodeKey, path } of below) {
      if (skipped.some((prefix) => path.startsWith(`${prefix},`))) continue
      if (gone.has(id) || (!includeUnpublished && !(await this.#publishedHere(id)))) {
        skipped.push(path)
        continue
      }
      try {
        await this.publish(nodeKey, cultures)
        published.push(nodeKey)
      } catch (error) {
        if (!(error instanceof PublishBlockedError)) throw error
        failed.push({ key: nodeKey, reason: error.message })
        skipped.push(path)
      }
    }
    return { published, failed }
  }

  /** The pages the workspace deletes at its merge; none in Main. */
  async #deletedHere(): Promise<Set<number>> {
    if (this.#workspace === undefined) return new Set()
    const rows = await this.#db.q
      .selectFrom('workspace_pending')
      .select('node_id')
      .where('workspace_id', '=', this.#workspace)
      .where('kind', 'in', ['trash', 'delete'])
      .execute()
    return new Set(rows.map((row) => Number(row.node_id)))
  }

  /** Whether a page is published in this scope: the workspace's own state, else Main's. */
  async #publishedHere(nodeId: number): Promise<boolean> {
    const mine = await this.#workspaceDocument(nodeId)
    return mine
      ? this.#liveHere(nodeId, mine)
      : fromDbBool((await this.#documentRow(nodeId))?.published)
  }

  /** Story 793: a page is live with its workspace where it is not down, one made there included. */
  async #liveHere(nodeId: number, mine: WorkspaceDocumentRow): Promise<boolean> {
    if (mine.published || !mine.created) return mine.published
    return ((await this.#workspaceRow(nodeId))?.base_published ?? null) === null
  }

  /** Story 793: how a page stands in the workspace, for what its editor offers and says. */
  async workspaceLiveness(key: string): Promise<WorkspaceLiveness | undefined> {
    const workspace = this.#workspace
    const node = await this.#nodes.byKey(key)
    if (workspace === undefined || !node || !this.sees(node)) return undefined
    const mine = await this.#workspaceDocument(node.id)
    if (!mine) {
      const live = fromDbBool((await this.#documentRow(node.id))?.published)
      const cultures = await this.#pageCulturesLive(node.id)
      return { made: false, live, was: live, cultures }
    }
    const base = (await this.#workspaceRow(node.id))?.base_published ?? null
    const rows = await this.#db.q
      .selectFrom('workspace_document_culture as wdc')
      .innerJoin('language as l', 'l.id', 'wdc.language_id')
      .select(['l.iso_code', 'wdc.published', 'wdc.base_published'])
      .where('wdc.workspace_id', '=', workspace)
      .where('wdc.node_id', '=', node.id)
      .orderBy('l.id')
      .execute()
    const live = await this.#liveHere(node.id, mine)
    return {
      made: mine.created && base === null,
      live,
      was: base !== null && fromDbBool(base),
      cultures: rows.map((c) => ({
        culture: String(c.iso_code),
        live: fromDbBool(c.published) || (live && c.base_published === null),
        was: c.base_published !== null && fromDbBool(c.base_published),
        made: c.base_published === null,
      })),
    }
  }

  /** Story 1118: which of these are live in Main, each with its languages where its type has several. */
  async liveInMain(
    nodeIds: readonly number[],
  ): Promise<Map<number, { live: boolean; cultures: Array<{ culture: string; live: boolean }> }>> {
    const out = new Map<
      number,
      { live: boolean; cultures: Array<{ culture: string; live: boolean }> }
    >()
    for (const some of inChunks(nodeIds)) {
      const rows = await this.#db.q
        .selectFrom('document')
        .select(['node_id', 'published'])
        .where('node_id', 'in', some)
        .execute()
      for (const row of rows)
        out.set(Number(row.node_id), { live: fromDbBool(row.published), cultures: [] })
      const languages = await this.#db.q
        .selectFrom('document_culture_variation as dcv')
        .innerJoin('language as l', 'l.id', 'dcv.language_id')
        .select(['dcv.node_id', 'l.iso_code', 'dcv.published'])
        .where('dcv.node_id', 'in', some)
        .orderBy('l.id')
        .execute()
      for (const row of languages)
        if (await this.#variesByCulture(Number(row.node_id)))
          out
            .get(Number(row.node_id))
            ?.cultures.push({ culture: String(row.iso_code), live: fromDbBool(row.published) })
    }
    return out
  }

  async #pageCulturesLive(nodeId: number): Promise<WorkspaceLiveness['cultures']> {
    const rows = await this.#db.q
      .selectFrom('document_culture_variation as dcv')
      .innerJoin('language as l', 'l.id', 'dcv.language_id')
      .select(['l.iso_code', 'dcv.published'])
      .where('dcv.node_id', '=', nodeId)
      .orderBy('l.id')
      .execute()
    return rows.map((c) => {
      const live = fromDbBool(c.published)
      return { culture: String(c.iso_code), live, was: live, made: false }
    })
  }

  /** A document as it stood at one of its versions: that version's name and values. */
  async atVersion(versionId: string): Promise<
    | {
        versionId: string
        document: DocumentAggregate
        removed: Array<DocumentValue & { name: string }>
      }
    | undefined
  > {
    const id = Number(versionId)
    if (!Number.isInteger(id)) return undefined
    const row = await this.#read('event', 'version', id, async (ids) => {
      const rows = await this.#db.q
        .selectFrom('content_version')
        .select(['id', 'node_id', 'text', 'workspace_id'])
        .where('id', 'in', ids)
        .execute()
      this.#reads?.pages?.expect(
        'id',
        rows.map((each) => Number(each.node_id)),
      )
      return new Map(rows.map((each) => [Number(each.id), each]))
    })
    if (!row || !this.#mayReadEvent(row.workspace_id)) return undefined
    const node = await this.#nodes.byId(Number(row.node_id))
    if (!node || !this.sees(node)) return undefined
    const current = await this.#load(node)
    const contentTypeNodeId = await this.#contentTypeNodeId(node.id)
    if (!current || !contentTypeNodeId) return undefined
    const propertyTypes = await this.#propertyTypes(contentTypeNodeId)
    const languages = await this.#languages()
    const held = await this.#rowsAtVersion(node.id, id, row.workspace_id)
    const values = this.#valuesFromRows(held, propertyTypes, languages, { defaultOnly: true })
    // Story 599: what it held of properties no longer on the type.
    const gone = (await this.#propertyTypes(contentTypeNodeId, { retired: true })).filter(
      (p) => !propertyTypes.some((live) => live.id === p.id),
    )
    const removed = this.#valuesFromRows(held, gone, languages).map((v) => ({
      ...v,
      name: gone.find((p) => p.alias === v.alias)?.name ?? v.alias,
    }))
    const name = String(row.text ?? node.text ?? '')
    return {
      versionId: String(id),
      removed,
      document: {
        ...current,
        values,
        variants:
          (await this.#variantsAt(current, id, name)) ??
          current.variants.map((v) => (v.culture === null ? { ...v, name } : v)),
      },
    }
  }

  /**
   * Story 917: the languages an item had at a version, by its names there. One a page's does not
   * say had the name of the version before it; media names all it is in. A version's own name is
   * the default language's.
   */
  async #variantsAt(
    current: Pick<DocumentAggregate, 'variants'>,
    versionId: number,
    own: string,
  ): Promise<DocumentVariant[] | undefined> {
    const first = current.variants[0]
    if (!first?.culture) return undefined
    const said = await this.#namesOfVersion(versionId)
    const names = new Map(said.map((row) => [String(row.iso_code), row.name]))
    if (
      this.kind !== 'media' &&
      current.variants.some((v) => v.culture !== null && !names.has(v.culture))
    )
      for (const row of await this.#namesBeforeVersion(versionId))
        if (!names.has(String(row.iso_code))) names.set(String(row.iso_code), row.name)
    const main = (await this.#languages()).find((l) => l.isDefault)?.isoCode ?? first.culture
    if (![...names.values()].some(isNamed) || (said.length === 0 && names.has(main)))
      names.set(main, own)
    const cultures = current.variants.flatMap((v) => v.culture ?? [])
    return [...new Set([...cultures, ...names.keys()])].flatMap((culture) => {
      const name = names.get(culture)
      if (!isNamed(name)) return []
      const now = current.variants.find((v) => v.culture === culture)
      return [
        {
          ...(now ?? {
            ...first,
            ...(this.kind === 'media' ? {} : { state: 'Draft' as const, publishDate: null }),
          }),
          culture,
          name: String(name),
        },
      ]
    })
  }

  /** The names a version has, by language. */
  async #namesOfVersion(versionId: number) {
    return (
      (await this.#read('event', 'version-names', versionId, async (ids) =>
        grouped(
          await this.#db.q
            .selectFrom('content_version_culture_variation as v')
            .innerJoin('language as l', 'l.id', 'v.language_id')
            .select(['v.version_id', 'l.iso_code', 'v.name'])
            .where('v.version_id', 'in', ids)
            .orderBy('l.is_default', 'desc')
            .orderBy('l.id')
            .execute(),
          (row) => Number(row.version_id),
        ),
      )) ?? []
    )
  }

  /**
   * The newest name each language had before a version: in Main, or for a workspace's own, in the
   * workspace and in Main as it began.
   */
  async #namesBeforeVersion(versionId: number) {
    return (
      (await this.#read('event', 'names-before', versionId, async (ids) => {
        const newest = this.#db.q
          .selectFrom('content_version as e')
          .leftJoin('workspace_document as wd', (join) =>
            join
              .onRef('wd.workspace_id', '=', 'e.workspace_id')
              .onRef('wd.node_id', '=', 'e.node_id'),
          )
          .innerJoin('content_version as v', (join) =>
            join
              .onRef('v.node_id', '=', 'e.node_id')
              .onRef('v.id', '<', 'e.id')
              .on((eb) =>
                eb.or([
                  eb('v.workspace_id', '=', eb.ref('e.workspace_id')),
                  eb.and([
                    eb('v.workspace_id', 'is', null),
                    eb.or([
                      eb('e.workspace_id', 'is', null),
                      eb('v.id', '<=', eb.ref('wd.base_event_id')),
                    ]),
                  ]),
                ]),
              ),
          )
          .innerJoin('content_version_culture_variation as named', 'named.version_id', 'v.id')
          .where('e.id', 'in', ids)
          .groupBy(['e.id', 'named.language_id'])
          .select((eb) => ['e.id', 'named.language_id', eb.fn.max('v.id').as('from_id')])
        return grouped(
          await this.#db.q
            .selectFrom(newest.as('before'))
            .innerJoin('content_version_culture_variation as named', (join) =>
              join
                .onRef('named.version_id', '=', 'before.from_id')
                .onRef('named.language_id', '=', 'before.language_id'),
            )
            .innerJoin('language as l', 'l.id', 'named.language_id')
            .select(['before.id', 'named.language_id', 'l.iso_code', 'named.name'])
            .orderBy('l.is_default', 'desc')
            .orderBy('l.id')
            .execute(),
          (row) => Number(row.id),
        )
      })) ?? []
    )
  }

  /**
   * Prunes old versions under the cleanup policy: the content type's own, else
   * `global`. Kept always: the current draft, the published version, and any
   * version pinned with prevent-cleanup. Kept by age: everything newer than
   * keep-all days, then the latest version of each day for keep-latest days.
   *
   * Values are append-only, so a pruned version's value row may still be what a
   * kept version reads ("latest per key at or before it"). Such a row is
   * re-pointed at the earliest kept version after it rather than deleted, so
   * every kept version still reads exactly what it did.
   */
  async cleanupVersions(
    now: Date,
    global: { keepAllVersionsNewerThanDays: number; keepLatestVersionPerDayForDays: number },
  ): Promise<{ nodes: number; versionsDeleted: number }> {
    const types = await this.#db.q
      .selectFrom('content as c')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .select([
        'c.node_id',
        'ct.prevent_cleanup',
        'ct.keep_all_versions_newer_than_days as keep_all',
        'ct.keep_latest_version_per_day_for_days as keep_latest',
      ])
      .where('n.node_object_type', '=', this.objectType)
      .execute()
    const several = new Set(
      (
        await this.#db.q
          .selectFrom('content_version as v')
          .innerJoin('node as n', 'n.id', 'v.node_id')
          .select('v.node_id')
          .where('n.node_object_type', '=', this.objectType)
          .where('v.workspace_id', 'is', null)
          .groupBy('v.node_id')
          .having((eb) => eb.fn.countAll(), '>', 1)
          .execute()
      ).map((row) => Number(row.node_id)),
    )
    const day = 24 * 60 * 60 * 1000
    let nodes = 0
    let versionsDeleted = 0
    for (const type of types) {
      if (fromDbBool(type.prevent_cleanup) || !several.has(Number(type.node_id))) continue
      const keepAll =
        type.keep_all === null ? global.keepAllVersionsNewerThanDays : Number(type.keep_all)
      const keepLatest =
        type.keep_latest === null ? global.keepLatestVersionPerDayForDays : Number(type.keep_latest)
      const deleted = await this.#withTree(() =>
        this.#db.transaction((tx) =>
          this.#child(tx).#cleanupNode(
            Number(type.node_id),
            now.getTime() - keepAll * day,
            now.getTime() - keepLatest * day,
          ),
        ),
      )
      if (deleted > 0) {
        nodes += 1
        versionsDeleted += deleted
      }
    }
    return { nodes, versionsDeleted }
  }

  /** Main's versions of an item, oldest first, with whether cleanup leaves each. */
  async #mainVersions(nodeId: number): Promise<MainVersion[]> {
    return (
      await this.#db.q
        .selectFrom('content_version as cv')
        .innerJoin('document_version as dv', 'dv.id', 'cv.id')
        .select([
          'cv.id',
          'cv.kind',
          'cv.user_id',
          'cv.version_date',
          'cv.current',
          'cv.prevent_cleanup',
          'dv.published',
        ])
        .where('cv.node_id', '=', nodeId)
        .where('cv.workspace_id', 'is', null)
        .orderBy('cv.id')
        .execute()
    ).map((row) => ({
      id: Number(row.id),
      kind: (row.kind as string | null) ?? null,
      userId: row.user_id === null ? null : Number(row.user_id),
      versionDate: row.version_date,
      date: (DbDate.fromDb(row.version_date) ?? new Date(0)).getTime(),
      shown: fromDbBool(row.current) || fromDbBool(row.published),
      // Story 592: every version that was ever live, in any language, stays.
      pinned:
        fromDbBool(row.current) ||
        fromDbBool(row.published) ||
        fromDbBool(row.prevent_cleanup) ||
        row.kind === 'publish',
    }))
  }

  async #cleanupNode(
    nodeId: number,
    keepAllAfter: number,
    keepLatestAfter: number,
  ): Promise<number> {
    const events = await this.#mainVersions(nodeId)
    // A workspace reads Main as of the event it started from, so that event stays (story 375).
    const bases = new Set(
      (
        await this.#db.q
          .selectFrom('workspace_document')
          .select('base_event_id')
          .where('node_id', '=', nodeId)
          .where('base_event_id', 'is not', null)
          .execute()
      ).map((row) => Number(row.base_event_id)),
    )
    // Story 592: what each language serves, what an approval was given for, and what a
    // change or a transfer recorded stay too, so each can be shown, compared and reverted.
    const nodeKey = (await this.#nodes.byId(nodeId))?.key
    for (const row of await this.#db.q
      .selectFrom('document_culture_variation')
      .select('published_event_id')
      .where('node_id', '=', nodeId)
      .where('published_event_id', 'is not', null)
      .execute())
      bases.add(Number(row.published_event_id))
    if (nodeKey) {
      for (const row of await this.#db.q
        .selectFrom('approval_request')
        .select('event_id')
        .where('node_key', '=', nodeKey)
        .where('event_id', 'is not', null)
        .execute())
        bases.add(Number(row.event_id))
      for (const row of await this.#db.q
        .selectFrom('content_transfer_change')
        .select(['event_id', 'before_event_id', 'before_published_event_id'])
        .where('node_key', '=', nodeKey)
        .execute())
        for (const id of [row.event_id, row.before_event_id, row.before_published_event_id])
          if (id !== null) bases.add(Number(id))
      for (const row of await this.#db.q
        .selectFrom('change_published_before as b')
        .innerJoin('content_transfer_change as c', 'c.id', 'b.change_id')
        .select('b.event_id')
        .where('c.node_key', '=', nodeKey)
        .where('b.event_id', 'is not', null)
        .execute())
        bases.add(Number(row.event_id))
    }
    for (const event of events) if (bases.has(event.id)) event.pinned = true
    const kept = new Set<number>()
    const latestPerDay = new Map<string, number>()
    for (const event of events) {
      if (event.pinned || event.date >= keepAllAfter) kept.add(event.id)
      else if (event.date >= keepLatestAfter) {
        // Ascending ids: the last one seen for a day is that day's latest.
        latestPerDay.set(new Date(event.date).toISOString().slice(0, 10), event.id)
      }
    }
    for (const id of latestPerDay.values()) kept.add(id)
    const prunedSet = new Set(events.filter((e) => !kept.has(e.id)).map((e) => e.id))
    if (prunedSet.size > 0) await this.#pruneVersions(nodeId, events, prunedSet)
    return prunedSet.size
  }

  /** Removes these versions of an item, every other one reading exactly what it did. */
  async #pruneVersions(
    nodeId: number,
    events: readonly MainVersion[],
    prunedSet: ReadonlySet<number>,
  ): Promise<void> {
    const pruned = [...prunedSet]
    const keptAscending = events.map((e) => e.id).filter((id) => !prunedSet.has(id))

    const rows = await this.#db.q
      .selectFrom('property_value')
      .select(['id', 'property_type_id', 'language_id', 'segment', 'environment', 'event_id'])
      .where('node_id', '=', nodeId)
      .where('workspace_id', 'is', null)
      .orderBy('event_id')
      .orderBy('id')
      .execute()
    // Per key, the distinct events that wrote it, ascending.
    const eventsByKey = new Map<string, number[]>()
    for (const row of rows) {
      const key = keyOf(
        Number(row.property_type_id),
        row.language_id === null ? null : Number(row.language_id),
        row.segment,
        row.environment,
      )
      const list = eventsByKey.get(key) ?? []
      if (list.at(-1) !== Number(row.event_id)) list.push(Number(row.event_id))
      eventsByKey.set(key, list)
    }
    // Story 592: each save it removes leaves a record of when, who, and what it changed.
    for (const event of events.filter((e) => prunedSet.has(e.id))) {
      await this.#db.q
        .insertInto('content_version_record')
        .values({
          node_id: nodeId,
          version_id: event.id,
          kind: event.kind,
          version_date: event.versionDate as string,
          user_id: event.userId,
          workspace_id: null,
        })
        .execute()
      const record = Number(
        (
          await this.#db.q
            .selectFrom('content_version_record')
            .select((eb) => eb.fn.max('id').as('id'))
            .where('version_id', '=', event.id)
            .executeTakeFirst()
        )?.id,
      )
      const written = new Set<string>()
      for (const row of rows.filter((r) => Number(r.event_id) === event.id)) {
        const key = `${row.property_type_id}|${row.language_id ?? ''}`
        if (written.has(key)) continue
        written.add(key)
        await this.#db.q
          .insertInto('content_version_record_change')
          .values({
            record_id: record,
            property_type_id: Number(row.property_type_id),
            language_id: row.language_id === null ? null : Number(row.language_id),
          })
          .execute()
      }
    }
    for (const row of rows) {
      const eventId = Number(row.event_id)
      if (!prunedSet.has(eventId)) continue
      const key = keyOf(
        Number(row.property_type_id),
        row.language_id === null ? null : Number(row.language_id),
        row.segment,
        row.environment,
      )
      const written = eventsByKey.get(key) as number[]
      const next = written[written.indexOf(eventId) + 1] ?? Number.POSITIVE_INFINITY
      const reader = keptAscending.find((k) => k >= eventId)
      if (reader !== undefined && reader < next)
        await this.#db.q
          .updateTable('property_value')
          .set({ event_id: reader })
          .where('id', '=', Number(row.id))
          .execute()
      else await this.#db.q.deleteFrom('property_value').where('id', '=', Number(row.id)).execute()
    }
    await this.#db.q
      .deleteFrom('content_version_culture_variation')
      .where('version_id', 'in', pruned)
      .execute()
    await this.#db.q
      .deleteFrom('content_version_language')
      .where('version_id', 'in', pruned)
      .execute()
    await this.#db.q.deleteFrom('document_version').where('id', 'in', pruned).execute()
    await this.#db.q.deleteFrom('content_version').where('id', 'in', pruned).execute()
  }

  /** One of Main's earlier versions deleted for good; every other reads as it did (story 846). */
  async deleteVersion(versionId: string): Promise<VersionDeleted> {
    const id = Number(versionId)
    return this.#withTree(() =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        const row = await tx.q
          .selectFrom('content_version')
          .select('node_id')
          .where('id', '=', id)
          .where('workspace_id', 'is', null)
          .executeTakeFirst()
        const node = row && (await repo.nodes.byId(Number(row.node_id)))
        if (!node || node.objectType !== this.objectType) return { status: 'notFound' as const }
        const events = await repo.#mainVersions(node.id)
        if (events.find((e) => e.id === id)?.shown) return { status: 'current' as const }
        // A workspace reads Main as of the version it started from.
        const held = await tx.q
          .selectFrom('workspace_document as d')
          .innerJoin('workspace as w', 'w.id', 'd.workspace_id')
          .select('w.name')
          .where('d.node_id', '=', node.id)
          .where('d.base_event_id', '=', id)
          .where('w.state', '=', 'open')
          .orderBy('w.name')
          .execute()
        if (held.length > 0)
          return { status: 'held' as const, workspaces: held.map((w) => String(w.name)) }
        await repo.#pruneVersions(node.id, events, new Set([id]))
        return { status: 'deleted' as const, key: node.key }
      }),
    )
  }

  /** The ids of the values that go with a version: those no other version reads. */
  async valuesOnlyIn(versionId: string): Promise<Set<number>> {
    const id = Number(versionId)
    const row = await this.#db.q
      .selectFrom('content_version')
      .select('node_id')
      .where('id', '=', id)
      .executeTakeFirst()
    if (!row) return new Set()
    const events = await this.#mainVersions(Number(row.node_id))
    const reader = events.find((e) => e.id > id)?.id ?? Number.POSITIVE_INFINITY
    const rows = await this.#db.q
      .selectFrom('property_value')
      .select(['id', 'property_type_id', 'language_id', 'segment', 'environment', 'event_id'])
      .where('node_id', '=', Number(row.node_id))
      .where('workspace_id', 'is', null)
      .where('event_id', '>=', id)
      .execute()
    const at = (r: (typeof rows)[number]) =>
      keyOf(
        Number(r.property_type_id),
        r.language_id === null ? null : Number(r.language_id),
        r.segment,
        r.environment,
      )
    const replaced = new Set(rows.filter((r) => Number(r.event_id) === reader).map(at))
    return new Set(
      rows.filter((r) => Number(r.event_id) === id && replaced.has(at(r))).map((r) => Number(r.id)),
    )
  }

  /** Every top-level item in this kind's recycle bin, for emptying it. */
  async trashedRoots(): Promise<NodeRow[]> {
    return (await this.trashed(null, 0, Number.MAX_SAFE_INTEGER)).items
  }

  /** When each item went into the recycle bin; absent for one trashed before that was recorded. */
  async trashedDates(nodeIds: readonly number[]): Promise<Map<number, Date>> {
    if (nodeIds.length === 0) return new Map()
    const rows = await this.#db.q
      .selectFrom('document')
      .select(['node_id', 'trashed_date'])
      .where('trashed_date', 'is not', null)
      .where('node_id', 'in', nodeIds)
      .execute()
    const out = new Map<number, Date>()
    for (const row of rows) {
      const date = DbDate.fromDb(row.trashed_date)
      if (date) out.set(Number(row.node_id), date)
    }
    return out
  }

  #nextPlace(parentId: number, without: number): Promise<number> {
    return this.#nodes.nextPlace(parentId, this.objectType, { workspace: this.#workspace, without })
  }

  async #siblingNames(parentKey: string | null): Promise<Set<string>> {
    const siblings = await this.children(parentKey, 0, Number.MAX_SAFE_INTEGER)
    return new Set(siblings.items.map((node) => (node.text ?? '').toLowerCase()))
  }

  // ------------------------------------------- a page's name beside others (story 739)

  /**
   * The pages directly below these, each with its names: Main's, or as a workspace sees them.
   * With `called`, only those that may have one of these names.
   */
  async pagesBelow(parentIds: readonly number[], called?: readonly string[]): Promise<PageBelow[]> {
    const out: PageBelow[] = []
    for (const ids of inChunks(new Set(parentIds))) {
      const seen = this.#workspace === undefined ? undefined : await this.#seenBelow(ids)
      for (const page of await this.#mainBelow(ids, called))
        if (!seen?.not.has(page.id)) out.push(page)
      if (seen) out.push(...seen.pages)
    }
    return out
  }

  async #mainBelow(
    parentIds: readonly number[],
    called?: readonly string[],
  ): Promise<Array<PageBelow & { id: number }>> {
    const spelled = [...new Set((called ?? []).flatMap((name) => [name, name.toLowerCase()]))]
    const rows = await this.#db.q
      .selectFrom('node')
      .select(['id', 'unique_id', 'parent_id', 'text'])
      .where('parent_id', 'in', parentIds)
      .where('node_object_type', '=', this.objectType)
      .where('workspace_id', 'is', null)
      .where('trashed', '=', this.#db.dialect.boolValue(false) as boolean)
      .$if(called !== undefined, (q) =>
        q.where((eb) =>
          eb.or([
            eb('text', 'in', spelled),
            eb(eb.fn('lower', ['text']), 'in', spelled),
            eb.exists(
              eb
                .selectFrom('document_culture_variation as dcv')
                .select('dcv.node_id')
                .whereRef('dcv.node_id', '=', 'node.id')
                .where((w) =>
                  w.or([
                    w('dcv.name', 'in', spelled),
                    w(w.fn('lower', ['dcv.name']), 'in', spelled),
                  ]),
                ),
            ),
          ]),
        ),
      )
      .orderBy('sort_order')
      .orderBy('id')
      .execute()
    const languages = await this.#languageNames(
      'document_culture_variation',
      rows.map((row) => Number(row.id)),
    )
    return rows.map((row) => ({
      id: Number(row.id),
      key: normaliseUuid(String(row.unique_id)),
      parentId: Number(row.parent_id),
      names: languages.get(Number(row.id)) ?? [{ culture: null, name: String(row.text ?? '') }],
    }))
  }

  /** The names of these pages in each of their languages: Main's, or the workspace's of them. */
  async #languageNames(
    table: 'document_culture_variation' | 'workspace_document_culture',
    nodeIds: readonly number[],
  ): Promise<Map<number, Named[]>> {
    const out = new Map<number, Named[]>()
    if (nodeIds.length === 0) return out
    const isoOf = new Map((await this.#languages()).map((l) => [l.id, l.isoCode]))
    for (const ids of inChunks(nodeIds)) {
      const rows =
        table === 'document_culture_variation'
          ? await this.#db.q
              .selectFrom('document_culture_variation')
              .select(['node_id', 'language_id', 'name'])
              .where('node_id', 'in', ids)
              .where('available', '=', this.#db.dialect.boolValue(true) as boolean)
              .orderBy('language_id')
              .execute()
          : await this.#db.q
              .selectFrom('workspace_document_culture')
              .select(['node_id', 'language_id', 'name'])
              .where('workspace_id', '=', this.#workspace as number)
              .where('node_id', 'in', ids)
              .where('available', '=', this.#db.dialect.boolValue(true) as boolean)
              .orderBy('language_id')
              .execute()
      for (const row of rows) {
        const culture = isoOf.get(Number(row.language_id))
        if (!culture) continue
        const names = out.get(Number(row.node_id)) ?? []
        out.set(Number(row.node_id), [...names, { culture, name: String(row.name ?? '') }])
      }
    }
    return out
  }

  /**
   * What the workspace makes of the pages below these: those it made, changed or moved in, as it
   * has them, and the ids of Main's that it has otherwise, moved away or waits to delete.
   */
  async #seenBelow(
    parentIds: readonly number[],
  ): Promise<{ pages: PageBelow[]; not: Set<number> }> {
    const workspace = this.#workspace as number
    const rows = await this.#db.q
      .selectFrom('node as n')
      .leftJoin('workspace_document as wd', (join) =>
        join.onRef('wd.node_id', '=', 'n.id').on('wd.workspace_id', '=', workspace),
      )
      .leftJoin('workspace_pending as p', (join) =>
        join
          .onRef('p.node_id', '=', 'n.id')
          .on('p.workspace_id', '=', workspace)
          .on('p.kind', 'in', ['move', 'trash', 'delete']),
      )
      .select([
        'n.id',
        'n.unique_id',
        'n.parent_id',
        'n.text',
        'n.trashed',
        'n.workspace_id',
        'p.kind',
        'p.target_parent_id',
      ])
      .where('n.node_object_type', 'in', [
        this.objectType,
        KINDS[this.kind].workspaceObjectType ?? this.objectType,
      ])
      .where((eb) =>
        eb.or([eb('n.parent_id', 'in', parentIds), eb('p.target_parent_id', 'in', parentIds)]),
      )
      .where((eb) => eb.or([eb('wd.node_id', 'is not', null), eb('p.node_id', 'is not', null)]))
      .where((eb) =>
        eb.or([eb('n.workspace_id', 'is', null), eb('n.workspace_id', '=', workspace)]),
      )
      .orderBy('n.id')
      .execute()
    const not = new Set<number>()
    const at = new Map<number, { row: (typeof rows)[number]; parentId: number }>()
    const gone = new Set<number>()
    for (const row of rows) {
      const id = Number(row.id)
      not.add(id)
      if (row.kind === 'trash' || row.kind === 'delete') gone.add(id)
      const moved = row.kind === 'move'
      if (!moved && (at.has(id) || fromDbBool(row.trashed))) continue
      at.set(id, { row, parentId: Number(moved ? row.target_parent_id : row.parent_id) })
    }
    const own = rows.flatMap((row) => (row.workspace_id === null ? [] : [String(row.unique_id)]))
    for (const keys of inChunks(own))
      for (const twin of await this.#db.q
        .selectFrom('node')
        .select('id')
        .where('unique_id', 'in', keys)
        .where('workspace_id', 'is', null)
        .execute())
        not.add(Number(twin.id))
    const wanted = new Set(parentIds)
    const pages = [...at].filter(([id, { parentId }]) => !gone.has(id) && wanted.has(parentId))
    const ids = pages.map(([id]) => id)
    const heads = new Map<number, string>()
    for (const some of inChunks(ids))
      for (const row of await this.#db.q
        .selectFrom('content_version as cv')
        .select(['cv.node_id', 'cv.text'])
        .where('cv.id', 'in', (eb) =>
          eb
            .selectFrom('content_version as v')
            .innerJoin('document_version as dv', 'dv.id', 'v.id')
            .select((e) => e.fn.max('v.id').as('id'))
            .where('v.node_id', 'in', some)
            .where('v.workspace_id', '=', workspace)
            .groupBy('v.node_id'),
        )
        .execute())
        heads.set(Number(row.node_id), String(row.text ?? ''))
    const here = await this.#languageNames('workspace_document_culture', ids)
    const main = await this.#languageNames('document_culture_variation', ids)
    return {
      not,
      pages: pages.map(([id, { row, parentId }]) => ({
        key: normaliseUuid(String(row.unique_id)),
        parentId,
        names: here.get(id) ??
          (heads.has(id) ? undefined : main.get(id)) ?? [
            { culture: null, name: heads.get(id) ?? String(row.text ?? '') },
          ],
      })),
    }
  }

  /** A page's names now, as this repository sees them; none for one it does not. */
  async names(key: string): Promise<Named[]> {
    const node = await this.#nodes.byKey(key)
    return node && this.sees(node) ? this.#namesNow(node) : []
  }

  /** The name a page has in the tree: in the default language where it has one, whatever order they came in. */
  async #treeName(variants: readonly Named[], node?: NodeRow): Promise<string | undefined> {
    const plain = variants.find((v) => !v.culture)
    if (plain || variants.length === 0) return plain?.name
    const main = (await this.#languages()).find((l) => l.isDefault)?.isoCode
    if (!main) return variants[0]?.name
    return (
      nameIn(variants, main) ??
      (node && nameIn(await this.#namesNow(node), main)) ??
      variants[0]?.name
    )
  }

  async #namesNow(node: NodeRow): Promise<Named[]> {
    if (this.kind !== 'document') return []
    const touched = await this.#workspaceDocument(node.id)
    const table = touched ? 'workspace_document_culture' : 'document_culture_variation'
    return (
      (await this.#languageNames(table, [node.id])).get(node.id) ?? [
        { culture: null, name: (await this.#draftHead(node.id))?.name ?? node.text ?? '' },
      ]
    )
  }

  /** `variants` as a page would have them at a place, writing nothing: free where one there has them. */
  async freeNamesAt<N extends Named>(
    key: string,
    parentKey: string | null,
    variants: readonly N[],
  ): Promise<N[]> {
    const parentId = parentKey ? (await this.#nodes.byKey(parentKey))?.id : SystemNodes.Root
    if (parentId === undefined) return [...variants]
    return this.#freeAt(normaliseUuid(key), parentId, variants)
  }

  async #freeAt<N extends Named>(
    key: string,
    parentId: number,
    names: readonly N[],
    gave?: (name: Named) => boolean,
  ): Promise<N[]> {
    const asked = names.filter((each) => gave?.(each) ?? true).map((each) => each.name)
    if (this.kind !== 'document' || asked.length === 0) return [...names]
    const beside = async (called?: readonly string[]) => {
      const pages = await this.pagesBelow([parentId], called)
      return new NamesThere(pages.flatMap((page) => (page.key === key ? [] : [page.names])))
    }
    const there = await beside(asked)
    if (!names.some((each) => (gave?.(each) ?? true) && there.has(each))) return [...names]
    // Taken, so the numbered names there are read too.
    const all = await beside()
    return freeNames(names, (each) => all.has(each), undefined, gave)
  }

  /** The names a page has at a place, one that another there has already noted with its own. */
  async #namedAt<N extends Named>(
    key: string,
    parentId: number,
    names: readonly N[],
    gave?: (name: Named) => boolean,
  ): Promise<N[]> {
    const free = await this.#freeAt(key, parentId, names, gave)
    this.#taken?.push(...namesTaken(key, names, free))
    return free
  }

  /**
   * The names of pages arriving at once, each beside the pages there but those in `without`:
   * those that differ from what was asked, by key, and what each could not have. Writes nothing.
   * Two of `together` that share a name keep it, as they had it where they came from.
   */
  async namesArriving(
    arrivals: readonly Arrival[],
    options: { without?: ReadonlySet<string>; together?: ReadonlySet<string> } = {},
  ): Promise<{ names: Map<string, Named[]>; taken: NameTaken[] }> {
    if (!arrivals.some((a) => a.names.some((name) => a.gave?.(name) ?? true)))
      return { names: new Map(), taken: [] }
    const parents = new Map<number, string | null>()
    const wanted = new Set(arrivals.map((a) => a.parentKey))
    if (wanted.delete(null)) parents.set(SystemNodes.Root, null)
    for (const keys of inChunks(wanted as Set<string>))
      for (const node of await this.#nodes.byKeys(keys)) parents.set(node.id, node.key)
    const arriving = new Set(arrivals.map((a) => a.key))
    const there = new Map<string | null, Named[][]>()
    for (const page of await this.pagesBelow([...parents.keys()])) {
      if (arriving.has(page.key) || options.without?.has(page.key)) continue
      const parentKey = parents.get(page.parentId) ?? null
      const held = there.get(parentKey)
      if (held) held.push(page.names)
      else there.set(parentKey, [page.names])
    }
    const settled = namesOnArrival(arrivals, (key) => there.get(key) ?? [], options.together)
    const taken = arrivals.flatMap((a) => namesTaken(a.key, a.names, settled.get(a.key) ?? a.names))
    const changed = new Set(taken.map((t) => t.key))
    return { names: new Map([...settled].filter(([key]) => changed.has(key))), taken }
  }

  /** What a page is in as this repository sees it; undefined for one in the recycle bin. */
  async #parentOf(node: NodeRow): Promise<number | undefined> {
    const { ids, binned } = await this.placeOf(node)
    return binned ? undefined : (ids.at(-2) ?? SystemNodes.Root)
  }

  /** What a save names a page: a name it changes is a free one, and one it leaves stays. */
  async #renamedTo<N extends Named>(node: NodeRow, variants: readonly N[]): Promise<readonly N[]> {
    if (this.kind !== 'document') return variants
    // Main's page in no language, called what it was: nothing to read.
    if (this.#workspace === undefined && variants.every((v) => !v.culture && v.name === node.text))
      return variants
    const now = await this.#namesNow(node)
    const given = (each: Named) => (nameIn(now, each.culture) ?? nameIn(now, null)) !== each.name
    if (!variants.some(given)) return variants
    const place = await this.#parentOf(node)
    return place === undefined ? variants : this.#namedAt(node.key, place, variants, given)
  }

  /** A page moved or restored beside one of its name takes a free one, in a version of its own. */
  async #nameWhere(node: NodeRow, parentId: number, options: PlacedOptions): Promise<void> {
    if (options.keepNames || this.kind !== 'document') return
    const now = await this.#namesNow(node)
    const free = await this.#namedAt(node.key, parentId, now)
    if (free.some((each, n) => each.name !== now[n]?.name))
      await this.rename(node.key, free, options)
  }

  /**
   * Gives a page these names, all of them, saving nothing else. Where it is live as it stands
   * they are published with it, since it holds nothing else a visitor has not seen.
   */
  async rename(
    key: string,
    names: readonly Named[],
    options: Omit<PlacedOptions, 'keepNames'> = {},
  ): Promise<void> {
    await this.#withTree(() =>
      this.#db.transaction(async (tx) => {
        const repo = this.#child(tx)
        await this.#assertMayWrite(tx)
        const node = await repo.nodes.byKey(key)
        if (!node || !repo.sees(node)) return
        const live = options.publishName === false ? undefined : await repo.#liveAsItStands(node)
        const text = (await repo.#treeName(names, node)) ?? ''
        if (repo.#workspace !== undefined) {
          await repo.#touch(node)
          const eventId = await repo.#insertWorkspaceEvent(node.id, 'save', text, options.userId)
          await repo.#writeWorkspaceCultures(node.id, eventId, names)
          await repo.#setWorkspaceDocument(node.id, { edited: true })
        } else {
          await repo.nodes.rename(node.id, text)
          const eventId = await repo.#insertEvent(node.id, 'save', text, options.userId, false)
          await repo.#writeCultureVariations(node.id, eventId, names)
          await repo.#changedDraft(node.id)
        }
        if (!live) return
        try {
          await repo.publish(node.key, live.cultures, { answer: false })
        } catch (error) {
          // Refused before it wrote anything, as under a page not published: the names are a draft's.
          if (!(error instanceof PublishBlockedError)) throw error
        }
      }),
    )
  }

  /** The languages a page is live in with nothing unpublished, null for one in none; else undefined. */
  async #liveAsItStands(node: NodeRow): Promise<{ cultures: string[] | null } | undefined> {
    const page = await this.#load(node)
    if (!page?.published) return undefined
    if (page.variants.every((v) => v.culture === null))
      return page.edited ? undefined : { cultures: null }
    const cultures = page.variants.flatMap((v) =>
      v.culture !== null && v.state === 'Published' ? [v.culture] : [],
    )
    return cultures.length > 0 ? { cultures } : undefined
  }

  /** The names a rollback brought back, each free where a page beside it has it; its first name. */
  async #freeVersionNames(
    node: NodeRow,
    eventId: number,
    before: readonly Named[],
  ): Promise<string | undefined> {
    const place = await this.#parentOf(node)
    const now = await this.#namesNow(node)
    if (this.kind !== 'document' || place === undefined) return undefined
    const free = await this.#namedAt(
      node.key,
      place,
      now,
      (each) => nameIn(before, each.culture) !== each.name,
    )
    const changed = free.filter((each, n) => each.name !== now[n]?.name)
    if (changed.length === 0) return undefined
    const names = await this.#namesByLanguage(changed.filter((each) => each.culture !== null))
    for (const [languageId, name] of names) {
      await this.#db.q
        .updateTable('content_version_culture_variation')
        .set({ name })
        .where('version_id', '=', eventId)
        .where('language_id', '=', languageId)
        .execute()
      if (this.#workspace === undefined)
        await this.#db.q
          .updateTable('document_culture_variation')
          .set({ name })
          .where('node_id', '=', node.id)
          .where('language_id', '=', languageId)
          .execute()
      else
        await this.#db.q
          .updateTable('workspace_document_culture')
          .set({ name })
          .where('workspace_id', '=', this.#workspace)
          .where('node_id', '=', node.id)
          .where('language_id', '=', languageId)
          .execute()
    }
    const text = (await this.#draftHead(node.id))?.name ?? ''
    const at = now.findIndex((each) => each.name === text)
    const given = at < 0 ? text : (free[at]?.name ?? text)
    if (given !== text)
      await this.#db.q
        .updateTable('content_version')
        .set({ text: given })
        .where('id', '=', eventId)
        .execute()
    return given
  }

  // ------------------------------------------------------------ internals

  async #load(node: NodeRow): Promise<DocumentAggregate | undefined> {
    const touched = await this.#workspaceDocument(node.id)
    if (touched) return this.#loadInWorkspace(node, touched)
    const t = this.#db.dialect.boolValue(true) as boolean
    const row = await this.#read('id', 'item', node.id, async (ids) => {
      const rows = await this.#db.q
        .selectFrom('node as n')
        .innerJoin('content as c', 'c.node_id', 'n.id')
        .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
        .innerJoin('node as ctn', 'ctn.id', 'ct.node_id')
        .innerJoin('document as d', 'd.node_id', 'n.id')
        .innerJoin('content_version as head', (join) =>
          join.onRef('head.node_id', '=', 'n.id').on('head.current', '=', t),
        )
        .innerJoin('document_version as hv', 'hv.id', 'head.id')
        .leftJoin(
          (eb) =>
            eb
              .selectFrom('content_version as pc')
              .innerJoin('document_version as pd', (join) =>
                join.onRef('pd.id', '=', 'pc.id').on('pd.published', '=', t),
              )
              .select(['pc.node_id', 'pc.version_date'])
              // These nodes' alone: unfiltered, a planner can build it from every
              // published version in the site before joining one (story 246).
              .where('pc.node_id', 'in', ids)
              .as('pub'),
          (join) => join.onRef('pub.node_id', '=', 'n.id'),
        )
        .select((eb) => [
          'n.id as node_id',
          'c.content_type_id',
          'ct.alias as content_type_alias',
          'ct.icon as content_type_icon',
          'ct.list_view as content_type_collection',
          'ctn.unique_id as content_type_key',
          'd.published',
          'd.edited',
          'head.text as draft_name',
          'head.version_date as draft_date',
          'pub.version_date as published_date',
          eb
            .selectFrom('content_version as cvm')
            .select((e) => e.fn.max('cvm.id').as('id'))
            .whereRef('cvm.node_id', '=', 'n.id')
            .where('cvm.workspace_id', 'is', null)
            .as('head_id'),
          eb
            .selectFrom('property_value as pvm')
            .select((e) => e.fn.max('pvm.id').as('id'))
            .whereRef('pvm.node_id', '=', 'n.id')
            .where('pvm.workspace_id', 'is', null)
            .as('last_value_id'),
        ])
        .where('n.id', 'in', ids)
        .execute()
      return new Map(rows.map((each) => [Number(each.node_id), each]))
    })
    if (!row) return undefined

    const propertyTypes = await this.#propertyTypes(Number(row.content_type_id))
    const languages = await this.#languages()
    const values = await this.#readValues(node.id, propertyTypes, languages, {})
    const variants = await this.#readVariants(node, row)
    const parent = node.parentId > 0 ? await this.#nodes.byId(node.parentId) : undefined

    return {
      key: node.key,
      contentTypeKey: normaliseUuid(String(row.content_type_key)),
      contentTypeAlias: String(row.content_type_alias),
      contentTypeIcon: String(row.content_type_icon ?? 'icon-document'),
      contentTypeCollectionKey: row.content_type_collection
        ? normaliseUuid(String(row.content_type_collection))
        : null,
      parentKey: parent && parent.id !== SystemNodes.Root ? parent.key : null,
      sortOrder: node.sortOrder,
      isTrashed: node.trashed,
      published: fromDbBool(row.published),
      edited: fromDbBool(row.edited),
      values,
      variants,
      ...(await this.#mediaLanguages(node.id, { variants, values })),
      revision: revisionString(row.head_id as number | null, row.last_value_id as number | null),
    }
  }

  async #contentTypeNodeId(nodeId: number): Promise<number | undefined> {
    return this.#read('id', 'type', nodeId, async (ids) => {
      const rows = await this.#db.q
        .selectFrom('content')
        .select(['node_id', 'content_type_id'])
        .where('node_id', 'in', ids)
        .execute()
      return new Map(rows.map((row) => [Number(row.node_id), Number(row.content_type_id)]))
    })
  }

  #languages(): Promise<LanguageRow[]> {
    return this.#settled('languages', () => this.#readLanguages())
  }

  async #readLanguages(): Promise<LanguageRow[]> {
    const rows = await this.#db.q
      .selectFrom('language')
      .select(['id', 'iso_code', 'culture_name', 'is_default', 'is_mandatory'])
      .orderBy('id')
      .execute()
    return rows.map((row) => ({
      id: Number(row.id),
      name: String(row.culture_name ?? row.iso_code),
      isoCode: String(row.iso_code),
      isDefault: fromDbBool(row.is_default),
      isMandatory: fromDbBool(row.is_mandatory),
    }))
  }

  /** The refusal for a save written in a language that Main lacks, or undefined (story 897). */
  async unknownLanguage(
    of: { key: string } | { typeKey: string },
    sent: Pick<SaveDocumentInput, 'variants' | 'values'>,
  ): Promise<UnknownLanguageError | undefined> {
    const typeNodeId = await this.#typeNodeIdOf(of)
    if (!typeNodeId) return undefined
    return this.#inLanguagesHere(typeNodeId, sent).then(
      () => undefined,
      (error) => {
        if (error instanceof UnknownLanguageError) return error
        throw error
      },
    )
  }

  /**
   * A save without its empty versions in languages that Main lacks, as some clients send them.
   * One with a name or a value throws, as there is nowhere to keep it (story 897).
   */
  async #inLanguagesHere<I extends Pick<SaveDocumentInput, 'variants' | 'values'>>(
    contentTypeNodeId: number,
    sent: I,
  ): Promise<I> {
    const here = new Set((await this.#languages()).map((l) => l.isoCode.toLowerCase()))
    const lacks = (each: { culture?: string | null }) =>
      !!each.culture && !here.has(each.culture.toLowerCase())
    if (![...sent.variants, ...sent.values].some(lacks)) return sent
    const varying = new Map(
      (await this.#propertyTypes(contentTypeNodeId)).flatMap((p) =>
        p.variesByCulture ? [[p.alias, p.editorAlias] as const] : [],
      ),
    )
    // A field that every language shares keeps its value, whichever language it is sent in.
    const lost = (value: DocumentValue) => lacks(value) && varying.has(value.alias)
    const written =
      sent.variants.find((variant) => lacks(variant) && isNamed(variant.name)) ??
      sent.values.find(
        (value) => lost(value) && !isEmptyValue(varying.get(value.alias) ?? '', value.value),
      )
    if (written?.culture) throw await this.#unknownLanguage(written.culture)
    return {
      ...sent,
      variants: sent.variants.filter((variant) => !lacks(variant)),
      values: sent.values.filter((value) => !lost(value)),
    }
  }

  /** Why a publish, an unpublish or a schedule can't name these: the first one Main lacks (story 897). */
  async cultureLacking(
    cultures: ReadonlyArray<string | null>,
  ): Promise<UnknownLanguageError | undefined> {
    const named = cultures.flatMap((culture) => culture || []).filter((c) => c !== NO_LANGUAGE)
    if (named.length === 0) return undefined
    const here = new Set((await this.#languages()).map((l) => l.isoCode.toLowerCase()))
    const lacking = named.find((culture) => !here.has(culture.toLowerCase()))
    return lacking === undefined ? undefined : this.#unknownLanguage(lacking)
  }

  async #unknownLanguage(culture: string): Promise<UnknownLanguageError> {
    if (this.#workspace === undefined) return new UnknownLanguageError(culture, false)
    const file = 'schema/languages.ts'
    const text = (await new WorkspaceFileRepository(this.#db).files(this.#workspace, file)).get(
      file,
    )
    // Only the words of the refusal hang on it, so the file is looked in and not read as code.
    const added = text
      ?.match(/\biso\s*:\s*['"`][^'"`]+/g)
      ?.some((iso) => iso.split(/['"`]/)[1]?.toLowerCase() === culture.toLowerCase())
    return new UnknownLanguageError(culture, added === true)
  }

  /** What a media item's type says of its languages, or undefined where it does not vary (story 581). */
  async mediaTypeLanguages(
    of: { key: string } | { typeKey: string },
  ): Promise<MediaTypeLanguages | undefined> {
    const typeNodeId = await this.#typeNodeIdOf(of)
    if (this.kind !== 'media' || !typeNodeId || !(await this.#typeVaries(typeNodeId)))
      return undefined
    const varying = (await this.#propertyTypes(typeNodeId)).filter((p) => p.variesByCulture)
    return {
      languages: await this.#languages(),
      varying: new Set(varying.map((p) => p.alias)),
    }
  }

  async #typeNodeIdOf(of: { key: string } | { typeKey: string }): Promise<number | undefined> {
    return 'key' in of
      ? this.#nodes.byKey(of.key).then((node) => node && this.#contentTypeNodeId(node.id))
      : ((await this.#nodes.byKey(of.typeKey)) ?? (await this.#workspaceTypeNode(of.typeKey)))?.id
  }

  /** The property aliases a document's type has, compositions included; undefined when there is no document. */
  async propertyAliases(key: string): Promise<string[] | undefined> {
    const node = await this.#nodes.byKey(key)
    if (!node) return undefined
    const contentTypeNodeId = await this.#contentTypeNodeId(node.id)
    if (!contentTypeNodeId) return undefined
    return (await this.#propertyTypes(contentTypeNodeId)).map((p) => p.alias)
  }

  /**
   * A document's property types — alias, key and name — compositions included, as the type
   * it is read by has them (a workspace's copy, where it has one); undefined when there is
   * no document. A copied property answers the key it stands for.
   */
  async propertyTypeKeys(
    key: string,
  ): Promise<Array<{ alias: string; key: string; name: string }> | undefined> {
    const node = await this.#nodes.byKey(key)
    if (!node) return undefined
    const contentTypeNodeId = await this.#contentTypeNodeId(node.id)
    if (!contentTypeNodeId) return undefined
    const rows = await this.#withAncestry(await this.#readTypeNodeId(contentTypeNodeId))
      .selectFrom('property_type as p')
      .select(['p.alias', 'p.unique_id', 'p.origin_key', 'p.name'])
      .where('p.content_type_id', 'in', (eb) => eb.selectFrom('ancestry').select('id'))
      .where('p.retired_at', 'is', null)
      .execute()
    return rows.map((row) => ({
      alias: String(row.alias),
      key: normaliseUuid(String(row.origin_key ?? row.unique_id)),
      name: String(row.name),
    }))
  }

  /**
   * Story 887: the languages an item has and is live in, as this repository sees it, and those
   * the site requires; none of the first two for an item the same in every language.
   */
  async languagesOf(key: string): Promise<ItemLanguages> {
    const mandatory = (await this.#languages()).filter((l) => l.isMandatory).map((l) => l.isoCode)
    const node = await this.#nodes.byKey(key)
    if (!node || !this.sees(node) || !(await this.#variesByCulture(node.id)))
      return { has: [], live: [], mandatory }
    const live =
      this.#workspace === undefined
        ? await this.#publishedCultures(node.id)
        : ((await this.workspaceLiveness(key))?.cultures ?? [])
            .filter((c) => c.live)
            .map((c) => c.culture)
    return { has: await this.#culturesAsSeen(node.id, 'available'), live, mandatory }
  }

  /**
   * Story 887: values by the languages a save writes them for, whatever it calls them: a shared
   * property's name none, and one that varies, sent with none, is each of `cultures`' not named.
   */
  async valuesAsKept(
    of: { key: string } | { typeKey: string },
    values: readonly DocumentValue[],
    cultures: readonly string[],
  ): Promise<DocumentValue[]> {
    const typeNodeId = await this.#typeNodeIdOf(of)
    const types = typeNodeId ? await this.#propertyTypes(typeNodeId) : []
    const varies = new Map(types.map((p) => [p.alias, p.variesByCulture]))
    const everywhere = (v: DocumentValue) =>
      varies.get(v.alias) === true && !v.culture && cultures.length > 0
    const kept = [
      ...values
        .filter((v) => !everywhere(v))
        .map((v) => (v.culture && varies.get(v.alias) === false ? { ...v, culture: null } : v)),
      ...values.filter(everywhere).flatMap((v) => cultures.map((culture) => ({ ...v, culture }))),
    ]
    const seen = new Set<string>()
    return kept.filter((v) => {
      const slot = [v.alias, v.culture?.toLowerCase(), v.segment, v.environment]
      const where = slot.map((part) => part ?? '').join('\u0000')
      return !seen.has(where) && seen.add(where)
    })
  }

  /**
   * Story 887: an item's values in one shape to compare, however stored or sent: blocks as the
   * editor is given them, their shared fields naming no language.
   */
  async valuesCompared(
    of: { key: string } | { typeKey: string },
    values: readonly DocumentValue[],
  ): Promise<DocumentValue[]> {
    const typeNodeId = await this.#typeNodeIdOf(of)
    const types = typeNodeId ? await this.#propertyTypes(typeNodeId) : []
    const editors = new Map(types.map((p) => [p.alias, p.editorAlias]))
    const elementType = await this.#elementTypesFor(types, values)
    const languages = (await this.#languages()).map((l) => l.isoCode)
    const shared = (type: string, alias: string) =>
      elementType(type)?.properties.find((p) => p.alias === alias)?.variesByCulture === false
    return values.map((v) => {
      const editor = editors.get(v.alias)
      const value = toEditorValue(editor, v.value)
      if (!BLOCK_EDITORS.has(editor ?? '')) return { ...v, value }
      const exposed = withBlocksExposed(
        value,
        v.culture ? [v.culture] : languages,
        (key) => elementType(key)?.variesByCulture === true,
      )
      return { ...v, value: withSharedFieldsNamed(exposed, shared) }
    })
  }

  /**
   * Story 558: why a save naming these aliases is refused, for the first its item's type
   * has not, as the request sees the type; `of` is the item, or the type it is made of.
   */
  async unknownProperty(
    of: { key: string } | { typeKey: string },
    aliases: Iterable<string>,
  ): Promise<UnknownPropertyError | undefined> {
    const typeNodeId = await this.#typeNodeIdOf(of)
    if (!typeNodeId) return undefined
    const known = new Set((await this.#propertyTypes(typeNodeId)).map((p) => p.alias))
    for (const alias of aliases)
      if (!known.has(alias)) return this.#unknownProperty(typeNodeId, alias)
    return undefined
  }

  /** Which of these a type has no property for. */
  async unknownProperties(
    of: { key: string } | { typeKey: string },
    aliases: Iterable<string>,
  ): Promise<Set<string>> {
    const typeNodeId = await this.#typeNodeIdOf(of)
    if (!typeNodeId) return new Set()
    const known = new Set((await this.#propertyTypes(typeNodeId)).map((p) => p.alias))
    return new Set([...aliases].filter((alias) => !known.has(alias)))
  }

  /** The refusal for an alias a type lacks: in a workspace, saying so where Main's version has it. */
  async #unknownProperty(contentTypeNodeId: number, alias: string): Promise<UnknownPropertyError> {
    if (
      this.#workspace === undefined ||
      (await this.#readTypeNodeId(contentTypeNodeId)) === contentTypeNodeId
    )
      return new UnknownPropertyError(alias, this.kind)
    const shared = await this.#withAncestry(contentTypeNodeId)
      .selectFrom('property_type as p')
      .select('p.alias')
      .where('p.content_type_id', 'in', (eb) => eb.selectFrom('ancestry').select('id'))
      .where('p.alias', '=', alias)
      .where('p.retired_at', 'is', null)
      .execute()
    return new UnknownPropertyError(alias, this.kind, shared.length > 0)
  }

  /** A content type and every type it composes, transitively, as the CTE `ancestry(id)`. */
  #withAncestry(contentTypeNodeId: number) {
    return this.#db.q.withRecursive('ancestry(id)', (db) =>
      db
        .selectNoFrom((eb) => eb.val(contentTypeNodeId).as('id'))
        .union(
          db
            .selectFrom('content_type_composition as c')
            .innerJoin('ancestry as a', 'a.id', 'c.child_content_type_id')
            .select('c.parent_content_type_id as id'),
        ),
    )
  }

  /** Property types of a content type, including everything it composes; retired ones excluded. */
  /** A type made in this workspace, by the key it stands for (story 376). */
  async #workspaceTypeNode(key: string): Promise<NodeRow | undefined> {
    if (this.#workspace === undefined) return undefined
    const rows = await this.#db.q
      .selectFrom('content_type')
      .select('node_id')
      .where('workspace_id', '=', this.#workspace)
      .where('origin_key', '=', normaliseUuid(key))
      .where('retired_at', 'is', null)
      .execute()
    return rows[0] ? this.#nodes.byId(Number(rows[0].node_id)) : undefined
  }

  /**
   * The type a page is read and written by: in a workspace, its copy of the
   * page's type where it has one (story 376), and the page's own otherwise.
   */
  async #readTypeNodeId(contentTypeNodeId: number): Promise<number> {
    if (this.#workspace === undefined) return contentTypeNodeId
    return this.#settled(`read-type:${contentTypeNodeId}`, () =>
      this.#copiedTypeNodeId(contentTypeNodeId),
    )
  }

  async #copiedTypeNodeId(contentTypeNodeId: number): Promise<number> {
    const workspace = this.#workspace
    if (workspace === undefined) return contentTypeNodeId
    const key = (await this.#nodes.byId(contentTypeNodeId))?.key
    if (!key) return contentTypeNodeId
    const rows = await this.#db.q
      .selectFrom('content_type')
      .select('node_id')
      .where('workspace_id', '=', workspace)
      .where('origin_key', '=', normaliseUuid(key))
      .where('retired_at', 'is', null)
      .execute()
    return rows[0] ? Number(rows[0].node_id) : contentTypeNodeId
  }

  /** `retired`: with each retired property no live one shares the alias of, as a merge keeps their values. */
  #propertyTypes(
    contentTypeNodeId: number,
    options: { retired?: boolean } = {},
  ): Promise<PropertyTypeRow[]> {
    return this.#settled(
      `properties:${contentTypeNodeId}:${options.retired ? 'retired' : 'live'}`,
      () => this.#readPropertyTypes(contentTypeNodeId, options),
    )
  }

  /** Story 909: these properties, with Main's of these ids whose alias none of them has. */
  async #andOf(
    known: readonly PropertyTypeRow[],
    ids: readonly number[],
  ): Promise<PropertyTypeRow[]> {
    const held = new Set(known.map((p) => p.id))
    const others = [...new Set(ids)].filter((id) => !held.has(id))
    if (others.length === 0) return [...known]
    const aliases = new Set(known.map((p) => p.alias))
    const mains = new Set((await this.#mainProperties(others)).map((p) => p.id))
    return [
      ...known,
      ...(await this.#readPropertyTypes(0, { retired: true, ids: others })).filter(
        (p) => mains.has(p.id) && !aliases.has(p.alias),
      ),
    ]
  }

  /**
   * What a page's merge reads its values by: one property for each alias, and beside them those of
   * Main's the workspace wrote to whose alias is another property's now (story 922).
   */
  async #mergedProperties(contentTypeNodeId: number, written: readonly number[]) {
    const known = await this.#propertyTypes(contentTypeNodeId, { retired: true })
    const live = new Set((await this.#propertyTypes(contentTypeNodeId)).map((p) => p.alias))
    const inMain = await this.#propertiesInMain(contentTypeNodeId)
    const ids = new Set(known.map((p) => p.id))
    const aliases = new Set(known.map((p) => p.alias))
    const elsewhere = known.filter((p) => {
      const main = inMain.get(p.alias)
      return main !== undefined && (p.standsFor ?? p.id) !== main
    })
    // Main's own of a name: where the workspace's stands for another, or it has none.
    const mains = new Set([
      ...elsewhere.map((p) => inMain.get(p.alias) as number),
      ...[...inMain].flatMap(([alias, id]) => (aliases.has(alias) ? [] : [id])),
    ])
    const wanted = [...new Set([...written, ...mains])].filter((id) => !ids.has(id))
    const others =
      wanted.length === 0
        ? []
        : await this.#readPropertyTypes(0, { retired: true, ids: wanted, everyOne: true })
    const asked = [...known, ...others].filter(
      (p) => !live.has(p.alias) || !inMain.has(p.alias) || !ids.has(p.id) || elsewhere.includes(p),
    )
    const ofMain = new Map(
      asked.length === 0
        ? []
        : (await this.#mainProperties(asked.map((p) => p.standsFor ?? p.id))).map((p) => [
            p.id,
            p.type,
          ]),
    )
    const stands = (p: PropertyTypeRow) =>
      p.standsFor ?? (ofMain.has(p.id) || !asked.includes(p) ? p.id : undefined)
    const besides = new Set(elsewhere.filter((p) => stands(p) !== undefined))
    const types = known.filter((p) => !besides.has(p))
    const taken = new Map(types.map((p) => [p.alias, p]))
    for (const p of others) {
      if (!ofMain.has(p.id)) continue
      const held = taken.get(p.alias)
      if (inMain.get(p.alias) === p.id ? !held : !held && !inMain.has(p.alias)) {
        types.push(p)
        taken.set(p.alias, p)
        // Main's alone: read and sent as any other, so a save does not clear it.
        if (inMain.get(p.alias) === p.id) live.add(p.alias)
      } else if (!held || stands(held) !== p.id) besides.add(p)
    }
    const nowLive = new Map(
      (await this.#propertyTypes(contentTypeNodeId)).map((p) => [p.alias, stands(p) ?? p.id]),
    )
    const said = (p: PropertyTypeRow, beside: boolean): MergeProperty | undefined => {
      const id = stands(p)
      const type = id === undefined ? undefined : ofMain.get(id)
      if (id === undefined || type === undefined) return undefined
      return {
        id: beside ? p.id : id,
        name: p.name,
        type,
        inMain: !beside && inMain.has(p.alias),
        live: nowLive.get(p.alias) === id,
        ...(beside ? { beside: p.storage } : {}),
      }
    }
    const properties = new Map<string, MergeProperty>()
    for (const p of types) {
      if (nowLive.has(p.alias) && inMain.has(p.alias)) continue
      const property = said(p, false)
      if (property) properties.set(p.alias, property)
    }
    return {
      types,
      live,
      properties,
      beside: [...besides].flatMap((type) => {
        const property = said(type, true)
        return property ? [{ type, property }] : []
      }),
    }
  }

  /** Those of these that are Main's, with the alias of the type each is a property of. */
  async #mainProperties(ids: readonly number[]): Promise<Array<{ id: number; type: string }>> {
    const rows = await this.#db.q
      .selectFrom('property_type as p')
      .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
      .select(['p.id', 'ct.alias'])
      .where('p.id', 'in', [...ids])
      .where('ct.workspace_id', 'is', null)
      .execute()
    return rows.map((row) => ({ id: Number(row.id), type: String(row.alias) }))
  }

  /** The properties a type has in Main by alias, with those of the types it is composed of. */
  #propertiesInMain(contentTypeNodeId: number): Promise<Map<string, number>> {
    return this.#settled(`properties-in-main:${contentTypeNodeId}`, async () => {
      const rows = await this.#withAncestry(contentTypeNodeId)
        .selectFrom('property_type as p')
        .select(['p.id', 'p.alias'])
        .where('p.content_type_id', 'in', (eb) => eb.selectFrom('ancestry').select('id'))
        .where('p.retired_at', 'is', null)
        .execute()
      return new Map(rows.map((row) => [String(row.alias), Number(row.id)]))
    })
  }

  async #readPropertyTypes(
    contentTypeNodeId: number,
    options: { retired?: boolean; ids?: readonly number[]; everyOne?: boolean },
  ): Promise<PropertyTypeRow[]> {
    const query = this.#withAncestry(await this.#readTypeNodeId(contentTypeNodeId))
      .selectFrom('property_type as p')
      .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
      .leftJoin('schema_state as ss', 'ss.id', 'p.since_state_id')
      // A workspace's copy of a property reads and writes Main's values while
      // they are kept the same way, and its own beside Main's converted where not (story 975). One that
      // varies otherwise than Main's is read across (stories 599 and 974).
      .leftJoin('property_type as sp', 'sp.unique_id', 'p.origin_key')
      .leftJoin('data_type as sd', 'sd.node_id', 'sp.data_type_id')
      .select([
        'sp.id as shared_id',
        'sd.db_type as shared_db_type',
        'sd.editor_alias as shared_editor_alias',
        'sp.variations as shared_variations',
        'p.id',
        'p.alias',
        'p.name',
        'p.variations',
        'p.mandatory',
        'p.mandatory_message',
        'p.validation_reg_exp',
        'p.validation_reg_exp_message',
        'd.db_type',
        'd.editor_alias',
        'd.config',
        'p.since_version',
        'ss.version as since_v',
        'ss.revision as since_r',
        'p.retired_at',
      ])
      .where((eb) =>
        options.ids
          ? eb('p.id', 'in', [...options.ids])
          : eb('p.content_type_id', 'in', eb.selectFrom('ancestry').select('id')),
      )
      .orderBy('p.sort_order')
      .orderBy('p.id')
    const all = (
      await (options.retired ? query : query.where('p.retired_at', 'is', null)).execute()
    ).map((row) => (row.retired_at === null ? row : { ...row, alias: propertyAliasOf(row) }))
    const live = new Set(all.filter((row) => row.retired_at === null).map((row) => row.alias))
    const rows = options.everyOne
      ? all
      : all.filter((row) => row.retired_at === null || !live.has(row.alias))
    const shares = (row: (typeof rows)[number]) =>
      row.shared_id !== null &&
      row.shared_id !== undefined &&
      String(row.shared_db_type) === String(row.db_type) &&
      !isRecast(String(row.shared_editor_alias), String(row.editor_alias))
    const apart = await this.#holdingTheirOwn(
      rows
        .filter(
          (row) =>
            shares(row) && withoutCulture(row.shared_variations) !== withoutCulture(row.variations),
        )
        .map((row) => Number(row.id)),
    )
    return rows.map((row) => ({
      id: shares(row) && !apart.has(Number(row.id)) ? Number(row.shared_id) : Number(row.id),
      ...(row.shared_id ? { standsFor: Number(row.shared_id) } : {}),
      alias: String(row.alias),
      name: String(row.name),
      variesByCulture: flagVariesByCulture(Number(row.variations)),
      variesByEnvironment: flagVariesByEnvironment(Number(row.variations)),
      storage: String(row.db_type) as ValueStorageTypeName,
      editorAlias: String(row.editor_alias),
      config: parseConfig(row.config),
      mandatory: fromDbBool(row.mandatory),
      mandatoryMessage: (row.mandatory_message as string | null) ?? null,
      regEx: (row.validation_reg_exp as string | null) ?? null,
      regExMessage: (row.validation_reg_exp_message as string | null) ?? null,
      pending: isPending(
        {
          since: row.since_v
            ? { version: String(row.since_v), revision: String(row.since_r ?? '0') }
            : null,
          sinceVersion: (row.since_version as string | null) ?? null,
        },
        this.#nodeState,
      ),
    }))
  }

  /** Of a workspace's copies that vary otherwise than Main's, those an earlier release gave values of their own. */
  async #holdingTheirOwn(ids: readonly number[]): Promise<ReadonlySet<number>> {
    if (ids.length === 0) return new Set()
    const rows = await this.#db.q
      .selectFrom('property_value')
      .select('property_type_id')
      .distinct()
      .where('property_type_id', 'in', [...ids])
      .execute()
    return new Set(rows.map((row) => Number(row.property_type_id)))
  }

  /**
   * What a read on this node sees: the current rows, unless the database has
   * states newer than the node — then the latest row per key at the node's own
   * state, so an early conversion appended under a prepared state is invisible
   * to the editor on an old node as well as to its renderer.
   */
  async #visibleValueRows(nodeId: number): Promise<ValueRow[]> {
    const touched = await this.#workspaceDocument(nodeId)
    if (touched) return this.#workspaceView(nodeId)
    const stateId = await this.#settled('visible-state', () =>
      visibleStateIdFor(this.#db, this.#nodeState),
    )
    return stateId === undefined
      ? this.#currentValueRows(nodeId)
      : this.#valueRowsAsOf(nodeId, { schemaStateId: stateId })
  }

  async #currentValueRows(nodeId: number): Promise<ValueRow[]> {
    await this.#asHere()
    const rows =
      (await this.#read('id', 'current-values', nodeId, async (ids) =>
        grouped(
          await this.#db.q
            .selectFrom('property_value')
            .select([
              'node_id',
              'id',
              'event_id',
              'property_type_id',
              'language_id',
              'segment',
              'environment',
              'int_value',
              'decimal_value',
              'date_value',
              'varchar_value',
              'text_value',
            ])
            .where('node_id', 'in', ids)
            .where('is_current', '=', this.#db.dialect.boolValue(true) as boolean)
            .execute(),
          (row) => Number(row.node_id),
        ),
      )) ?? []
    return rows.map((row) => this.#toValueRow(row))
  }

  /** Latest value per key at or before an event and/or a schema state. */
  async #valueRowsAsOf(
    nodeId: number,
    asOf: { eventId?: number; schemaStateId?: number },
  ): Promise<ValueRow[]> {
    await this.#asHere()
    const { eventId, schemaStateId } = asOf
    if (this.#reads?.pages && eventId !== undefined && schemaStateId === undefined) {
      const found = await this.#read('event', 'values-at', eventId, (ids) =>
        this.#valueRowsAtEvents(ids),
      )
      // An event cleanup removed still has the values of those after it: read on its own.
      if (found) return found.map((row) => this.#toValueRow(row))
    }
    const rows = await this.#db.q
      .selectFrom('property_value as pv')
      .innerJoin(
        (eb) =>
          eb
            .selectFrom('property_value')
            .select((e) => [
              'property_type_id',
              'language_id',
              'segment',
              'environment',
              e.fn.max('id').as('id'),
            ])
            .where('node_id', '=', nodeId)
            .where('workspace_id', 'is', null)
            .$if(eventId !== undefined, (q) => q.where('event_id', '<=', eventId as number))
            .$if(schemaStateId !== undefined, (q) =>
              q.where('schema_state_id', '<=', schemaStateId as number),
            )
            .groupBy(['property_type_id', 'language_id', 'segment', 'environment'])
            .as('latest'),
        (join) => join.onRef('latest.id', '=', 'pv.id'),
      )
      .select([
        'pv.id',
        'pv.event_id',
        'pv.property_type_id',
        'pv.language_id',
        'pv.segment',
        'pv.environment',
        'pv.int_value',
        'pv.decimal_value',
        'pv.date_value',
        'pv.varchar_value',
        'pv.text_value',
      ])
      .execute()
    return rows.map((row) => this.#toValueRow(row))
  }

  /** Latest value per key of each event's page at or before it, for the events still there. */
  async #valueRowsAtEvents(eventIds: number[]): Promise<Map<number, Record<string, unknown>[]>> {
    const there = await this.#db.q
      .selectFrom('content_version')
      .select('id')
      .where('id', 'in', eventIds)
      .execute()
    const rows = await this.#db.q
      .selectFrom('property_value as pv')
      .innerJoin(
        (eb) =>
          eb
            .selectFrom('content_version as at')
            .innerJoin('property_value as v', 'v.node_id', 'at.node_id')
            .select((e) => ['at.id as at_event', e.fn.max('v.id').as('id')])
            .where('at.id', 'in', eventIds)
            .where('v.workspace_id', 'is', null)
            .whereRef('v.event_id', '<=', 'at.id')
            .groupBy(['at.id', 'v.property_type_id', 'v.language_id', 'v.segment', 'v.environment'])
            .as('latest'),
        (join) => join.onRef('latest.id', '=', 'pv.id'),
      )
      .select([
        'latest.at_event',
        'pv.id',
        'pv.event_id',
        'pv.property_type_id',
        'pv.language_id',
        'pv.segment',
        'pv.environment',
        'pv.int_value',
        'pv.decimal_value',
        'pv.date_value',
        'pv.varchar_value',
        'pv.text_value',
      ])
      .execute()
    const found = grouped(rows, (row) => Number(row.at_event))
    return new Map(there.map(({ id }) => [Number(id), found.get(Number(id)) ?? []]))
  }

  /**
   * Latest value per key at a version, as it was written: without what a later change of a
   * property's language setting wrote again at it (story 599).
   */
  async #writtenRowsAsOf(nodeId: number, eventId: number): Promise<ValueRow[]> {
    const rows = await this.#valueRowsAsOf(nodeId, { eventId })
    const shared = new Set(rows.filter((r) => r.languageId === null).map((r) => r.propertyTypeId))
    const both = [
      ...new Set(
        rows
          .filter((r) => r.languageId !== null && shared.has(r.propertyTypeId))
          .map((r) => r.propertyTypeId),
      ),
    ]
    if (both.length === 0) return rows
    const history = (
      await this.#db.q
        .selectFrom('property_value')
        .selectAll()
        .where('node_id', '=', nodeId)
        .where('workspace_id', 'is', null)
        .where('property_type_id', 'in', both)
        .orderBy('id')
        .execute()
    ).map((row) => this.#toValueRow(row as unknown as Record<string, unknown>))
    const latest = new Map<string, ValueRow>()
    for (const row of writtenRows(history))
      if (row.eventId <= eventId)
        latest.set(keyOf(row.propertyTypeId, row.languageId, row.segment, row.environment), row)
    return [...rows.filter((r) => !both.includes(r.propertyTypeId)), ...latest.values()]
  }

  /** Has the rows read after it as this workspace's fields are, where it gave one another editor. */
  async #asHere(): Promise<void> {
    if (this.#workspace === undefined) return
    const workspace = this.#workspace
    this.#here = await this.#settled('read-in-workspace', () =>
      readInWorkspace(this.#db, workspace),
    )
  }

  #toValueRow(kept: Record<string, unknown>): ValueRow {
    const row = this.#here?.(kept) ?? kept
    return {
      id: Number(row.id),
      propertyTypeId: Number(row.property_type_id),
      languageId:
        row.language_id === null || row.language_id === undefined ? null : Number(row.language_id),
      segment: (row.segment as string | null) ?? null,
      environment: (row.environment as string | null) ?? null,
      eventId: Number(row.event_id),
      raw: row,
    }
  }

  async #readValues(
    nodeId: number,
    propertyTypes: readonly PropertyTypeRow[],
    languages: readonly LanguageRow[],
    asOf: { eventId?: number; schemaStateId?: number },
    options: { defaultOnly?: boolean } = {},
  ): Promise<DocumentValue[]> {
    if (propertyTypes.length === 0) return []
    const rows =
      asOf.eventId === undefined && asOf.schemaStateId === undefined
        ? await this.#visibleValueRows(nodeId)
        : await this.#valueRowsAsOf(nodeId, asOf)
    return this.#gridsWithinSettled(
      propertyTypes,
      this.#valuesFromRows(rows, propertyTypes, languages, options),
    )
  }

  /** The same for a grid that is a field of a block, whose settings its element type has. */
  async #gridsWithinSettled(
    propertyTypes: readonly PropertyTypeRow[],
    values: DocumentValue[],
  ): Promise<DocumentValue[]> {
    const within = values.filter((v) => hasGridWithin(v.editorAlias ?? '', v.value))
    if (within.length === 0) return values
    const elementType = await this.#elementTypesFor(propertyTypes, within)
    return values.map((v) =>
      within.includes(v)
        ? {
            ...v,
            value: withAreasSettled(v.editorAlias ?? '', v.value, v.config ?? {}, (type, alias) =>
              elementType(type)?.properties.find((p) => p.alias === alias),
            ),
          }
        : v,
    )
  }

  #valuesFromRows(
    stored: readonly ValueRow[],
    propertyTypes: readonly PropertyTypeRow[],
    languages: readonly LanguageRow[],
    /** `unread`: with Main's values that this workspace can't read, as Main has them. */
    options: { defaultOnly?: boolean; unread?: boolean } = {},
  ): DocumentValue[] {
    const byId = new Map(propertyTypes.map((p) => [p.id, p]))
    const isoById = new Map(languages.map((l) => [l.id, l.isoCode]))
    const values: DocumentValue[] = []
    // Story 599: rows written before the property varied, or stopped varying, by language.
    const { rows } = rowsAsTypesAre(stored, (id) => byId.get(id)?.variesByCulture, {
      ...languageOptions(languages),
      ...options,
    })
    for (const row of rows) {
      const propertyType = byId.get(row.propertyTypeId)
      if (!propertyType || (row.environment && !propertyType.variesByEnvironment)) continue
      const raw = (row.raw as Record<string, unknown>)[STORAGE_COLUMN[propertyType.storage]]
      const value = this.#fromStorage(raw, propertyType.storage)
      const unread = (row.raw as Record<string, unknown>).unread
      if (value === null && (!options.unread || unread === undefined)) continue
      values.push({
        alias: propertyType.alias,
        culture: row.languageId === null ? null : (isoById.get(row.languageId) ?? null),
        segment: row.segment,
        ...(row.environment ? { environment: row.environment } : {}),
        // Story 973: under the keys its grid's areas have now.
        value:
          value === null
            ? unread
            : withAreasSettled(
                propertyType.editorAlias,
                toEditorValue(propertyType.editorAlias, value),
                propertyType.config,
              ),
        editorAlias: propertyType.editorAlias,
        config: propertyType.config,
      })
    }
    return values
  }

  #fromStorage(raw: unknown, storage: ValueStorageTypeName): unknown {
    return fromStorage(raw, storage)
  }

  #toStorage(value: unknown, storage: ValueStorageTypeName): unknown {
    return toStorage(value, storage)
  }

  /** Whether a stored cell already holds an incoming value, so an unchanged value appends nothing. */
  #storedEquals(raw: unknown, incoming: unknown, storage: ValueStorageTypeName): boolean {
    const a = this.#fromStorage(raw, storage)
    const b = this.#fromStorage(this.#toStorage(incoming, storage), storage)
    if (a === null || b === null) return a === b
    return String(a) === String(b)
  }

  /**
   * Appends a value version for every incoming value that differs from the
   * current one, and a cleared version for every current value that is absent. A value
   * for a property the type has not throws, never dropped (story 558).
   */
  async #appendValues(
    nodeId: number,
    eventId: number,
    state: SchemaStateRow,
    contentTypeNodeId: number,
    incoming: readonly DocumentValue[],
    nodeKey?: string,
    /** `made`: the item was just made, so it has no values yet. */
    {
      keepRetired = false,
      keptOn = [],
      kept: aside = [],
      made = false,
      keeps,
    }: {
      keepRetired?: boolean
      keptOn?: readonly number[]
      kept?: readonly KeptValue[]
      made?: boolean
      keeps?: MediaSaved['keeps']
    } = {},
  ): Promise<void> {
    const propertyTypes = await this.#propertyTypes(contentTypeNodeId)
    // Written to, retired ones too when kept; a value not sent is cleared only on a live one.
    const writable = keepRetired
      ? await this.#andOf(await this.#propertyTypes(contentTypeNodeId, { retired: true }), keptOn)
      : propertyTypes
    const byAlias = new Map(writable.map((p) => [p.alias, p]))
    const unknown = incoming.find((value) => !byAlias.has(value.alias))
    if (unknown) throw await this.#unknownProperty(contentTypeNodeId, unknown.alias)
    const values = this.#intake
      ? await this.#intake(
          incoming,
          writable,
          nodeKey ? { key: nodeKey, version: eventId } : undefined,
        )
      : incoming
    const byId = new Map(propertyTypes.map((p) => [p.id, p]))
    const languages = await this.#languages()
    const idByIso = new Map(languages.map((l) => [l.isoCode.toLowerCase(), l.id]))
    // Equality is judged against what this node sees, so re-saving an unchanged
    // value never overwrites a conversion appended under a newer state; the
    // row superseded is the true current one.
    const current = new Map(
      (made ? [] : await this.#visibleValueRows(nodeId)).map((row) => [
        keyOf(row.propertyTypeId, row.languageId, row.segment, row.environment),
        row,
      ]),
    )
    const trueCurrent = new Map(
      (made || this.#workspace !== undefined
        ? [...current.values()]
        : await this.#currentValueRows(nodeId)
      ).map((row) => [
        keyOf(row.propertyTypeId, row.languageId, row.segment, row.environment),
        row,
      ]),
    )

    const writes: ValueWrite[] = []
    const seen = new Set<string>()
    for (const value of values) {
      const propertyType = byAlias.get(value.alias)
      if (!propertyType) continue
      const culture = propertyType.variesByCulture ? value.culture : null
      const languageId = culture ? (idByIso.get(culture.toLowerCase()) ?? null) : null
      const key = keyOf(
        propertyType.id,
        languageId,
        value.segment ?? null,
        value.environment ?? null,
      )
      if (seen.has(key)) continue
      seen.add(key)
      const existing = current.get(key)
      const raw = existing
        ? (existing.raw as Record<string, unknown>)[STORAGE_COLUMN[propertyType.storage]]
        : null
      if (existing && this.#storedEquals(raw, value.value, propertyType.storage)) continue
      // Story 597: the editor is given where each block shows, though what is stored does not say.
      if (
        existing &&
        BLOCK_EDITORS.has(propertyType.editorAlias) &&
        sameBlocks(toEditorValue(propertyType.editorAlias, raw), value.value, [
          ...(culture ? [culture] : idByIso.keys()),
        ])
      )
        continue
      if (!existing && (value.value === null || value.value === undefined)) continue
      writes.push({
        propertyType,
        languageId,
        segment: value.segment ?? null,
        environment: value.environment ?? null,
        value: value.value,
        supersedes: trueCurrent.get(key)?.id ?? existing?.id,
      })
    }
    // A value that was current but is no longer sent is cleared, as a version. A
    // property's environment values stay unless the save sends some for it: the
    // editor sends only the shared value (story 387).
    const sendsEnvironment = new Set(values.filter((v) => v.environment).map((v) => v.alias))
    const kept = new Set((keeps?.cultures ?? []).map((iso) => idByIso.get(iso.toLowerCase())))
    const asItVaries = (row: ValueRow) =>
      byId.get(row.propertyTypeId)?.variesByCulture === (row.languageId !== null)
    const readAsWritten = new Set([...current.values()].filter(asItVaries).map(propertyOf))
    for (const [key, row] of current) {
      if (seen.has(key)) continue
      // Main's from when the property varied otherwise, which nobody sees.
      if (this.#workspace !== undefined && !asItVaries(row) && readAsWritten.has(propertyOf(row)))
        continue
      if (row.languageId === null ? keeps?.shared : kept.has(row.languageId)) continue
      const propertyType = byId.get(row.propertyTypeId)
      if (!propertyType) continue
      if (row.environment && !sendsEnvironment.has(propertyType.alias)) continue
      const raw = (row.raw as Record<string, unknown>)[STORAGE_COLUMN[propertyType.storage]]
      if (raw === null || raw === undefined) continue
      writes.push({
        propertyType,
        languageId: row.languageId,
        segment: row.segment,
        environment: row.environment,
        value: null,
        supersedes: trueCurrent.get(key)?.id ?? row.id,
      })
    }
    if (aside.length > 0) {
      const on = new Map(
        (
          await this.#readPropertyTypes(0, { retired: true, ids: aside.map((v) => v.property) })
        ).map((p) => [p.id, p]),
      )
      const typed = new Set(
        values.flatMap((v) =>
          v.value === null || v.value === undefined ? [] : [`${v.alias}|${v.culture ?? ''}`],
        ),
      )
      for (const { property, storage, ...value } of aside) {
        const type = on.get(property)
        if (!type) continue
        const languageId = value.culture ? (idByIso.get(value.culture.toLowerCase()) ?? null) : null
        const environment = value.environment ?? null
        const key = keyOf(property, languageId, value.segment ?? null, environment)
        // The property is its type's again: what is typed in it now stands, and this is before it.
        const past = byId.has(property) && typed.has(`${value.alias}|${value.culture ?? ''}`)
        const same = writes.findIndex(
          (w) =>
            keyOf(w.propertyType.id, w.languageId, w.segment ?? null, w.environment ?? null) ===
            key,
        )
        if (!past && same >= 0) writes.splice(same, 1)
        writes.unshift({
          propertyType: { ...type, storage },
          languageId,
          segment: value.segment ?? null,
          environment,
          value: value.value,
          supersedes: past ? undefined : trueCurrent.get(key)?.id,
          past,
        })
      }
    }
    await this.#insertValues(nodeId, eventId, state.id, writes)
  }

  /** Makes `target` the current set: used by rollback. */
  async #appendRows(
    nodeId: number,
    eventId: number,
    state: SchemaStateRow,
    target: readonly ValueRow[],
    current: readonly ValueRow[],
  ): Promise<void> {
    const types = new Map<number, PropertyTypeRow>()
    const named = new Set([...target, ...current].map((row) => row.propertyTypeId))
    for (const ids of inChunks(named)) {
      const found = await this.#db.q
        .selectFrom('property_type as p')
        .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
        .select(['p.id', 'p.alias', 'p.variations', 'd.db_type', 'd.editor_alias'])
        .where('p.id', 'in', ids)
        .execute()
      for (const r of found)
        types.set(Number(r.id), {
          id: Number(r.id),
          alias: String(r.alias),
          name: String(r.alias),
          variesByCulture: flagVariesByCulture(Number(r.variations)),
          variesByEnvironment: true,
          storage: String(r.db_type) as ValueStorageTypeName,
          editorAlias: String(r.editor_alias),
          config: {},
          // Only storage matters here: writes never validate or render.
          mandatory: false,
          mandatoryMessage: null,
          regEx: null,
          regExMessage: null,
          pending: false,
        })
    }
    const currentByKey = new Map(
      current.map((row) => [
        keyOf(row.propertyTypeId, row.languageId, row.segment, row.environment),
        row,
      ]),
    )
    const writes: ValueWrite[] = []
    const seen = new Set<string>()
    for (const row of target) {
      const propertyType = types.get(row.propertyTypeId)
      if (!propertyType) continue
      const key = keyOf(row.propertyTypeId, row.languageId, row.segment, row.environment)
      seen.add(key)
      const column = STORAGE_COLUMN[propertyType.storage]
      const wanted = this.#fromStorage(
        (row.raw as Record<string, unknown>)[column],
        propertyType.storage,
      )
      const existing = currentByKey.get(key)
      if (
        existing &&
        this.#storedEquals(
          (existing.raw as Record<string, unknown>)[column],
          wanted,
          propertyType.storage,
        )
      )
        continue
      writes.push({
        propertyType,
        languageId: row.languageId,
        segment: row.segment,
        environment: row.environment,
        value: wanted,
        supersedes: existing?.id,
      })
    }
    for (const [key, row] of currentByKey) {
      if (seen.has(key)) continue
      const propertyType = types.get(row.propertyTypeId)
      if (!propertyType) continue
      writes.push({
        propertyType,
        languageId: row.languageId,
        segment: row.segment,
        environment: row.environment,
        value: null,
        supersedes: row.id,
      })
    }
    await this.#insertValues(nodeId, eventId, state.id, writes)
  }

  /** Writes a version of each value, those it supersedes no longer current: two statements in all. */
  async #insertValues(
    nodeId: number,
    eventId: number,
    schemaStateId: number,
    writes: readonly ValueWrite[],
  ): Promise<void> {
    if (writes.length === 0) return
    // A workspace's value is never current: Main's stays what everyone reads.
    const inWorkspace = this.#workspace !== undefined
    const superseded = inWorkspace ? [] : writes.flatMap((w) => w.supersedes ?? [])
    const rows = writes.map(({ propertyType, languageId, segment, environment, value, past }) => ({
      node_id: nodeId,
      property_type_id: propertyType.id,
      language_id: languageId,
      segment,
      environment,
      event_id: eventId,
      schema_state_id: schemaStateId,
      is_current: this.#db.dialect.boolValue(!inWorkspace && !past) as boolean,
      workspace_id: this.#workspace ?? null,
      int_value: null,
      decimal_value: null,
      date_value: null,
      varchar_value: null,
      text_value: null,
      [STORAGE_COLUMN[propertyType.storage]]: this.#toStorage(value, propertyType.storage),
      sortable_value: typeof value === 'string' ? value.slice(0, 512) : null,
    }))
    const f = this.#db.dialect.boolValue(false) as boolean
    const held = this.#held
    if (held) {
      const read = inWorkspace ? 'workspace-values' : 'current-values'
      const before =
        (await this.#hand?.start?.peek<Record<string, unknown>[]>(
          'id',
          `${read}:${this.#workspace ?? ''}`,
          nodeId,
        )) ?? []
      const gone = new Set(superseded)
      const made: Record<string, unknown>[] = []
      for (const row of rows) made.push({ id: await held.nextId('property_value'), ...row })
      for (const id of superseded) held.change('property_value', { id }, { is_current: f })
      for (const row of made) held.insert('property_value', row)
      this.#holds(nodeId, read, [
        ...before.filter((row) => !gone.has(Number(row.id))),
        ...made.filter((_, at) => !writes[at]?.past),
      ])
      return
    }
    this.#written(nodeId, 'current-values', 'workspace-values')
    for (const ids of inChunks(superseded))
      await this.#db.q
        .updateTable('property_value')
        .set({ is_current: f })
        .where('id', 'in', ids)
        .execute()
    for (const some of inChunks(rows))
      await this.#db.q
        .insertInto('property_value')
        .values(some as Insertable<CoreTables['property_value']>[])
        .execute()
  }

  /**
   * A mandatory property must have a current value before publishing. Pending
   * properties are exempt: a field created early for the next deploy never
   * blocks a publish on the live site.
   */
  async #assertMandatoryFilled(node: NodeRow, cultures: readonly string[] | null): Promise<void> {
    const contentTypeNodeId = await this.#contentTypeNodeId(node.id)
    if (!contentTypeNodeId) return
    const propertyTypes = await this.#propertyTypes(contentTypeNodeId)
    const languages = await this.#languages()
    const values = await this.#readValues(node.id, propertyTypes, languages, {})
    const blocked = await this.#blockedBy(propertyTypes, values, cultures, languages)
    if (blocked) throw blocked
  }

  /**
   * Story 726: what a publish of these values would be refused for, as `publish` refuses it,
   * without one: the check a scratch write makes in place of the real publish.
   */
  async publishBlocked(
    input: { contentTypeKey: string; values: readonly DocumentValue[] },
    cultures: readonly string[] | null,
  ): Promise<PublishBlockedError | undefined> {
    const contentTypeNodeId = (await this.#nodes.byKey(input.contentTypeKey))?.id
    if (!contentTypeNodeId) return undefined
    const propertyTypes = await this.#propertyTypes(contentTypeNodeId)
    return this.#blockedBy(propertyTypes, input.values, cultures, await this.#languages())
  }

  async #blockedBy(
    propertyTypes: readonly PropertyTypeRow[],
    values: readonly DocumentValue[],
    cultures: readonly string[] | null,
    languages: ReadonlyArray<{ isoCode: string }>,
  ): Promise<PublishBlockedError | undefined> {
    const errors = validateValues(
      propertyTypes,
      values,
      cultures ?? languages.map((l) => l.isoCode),
      await this.#elementTypesFor(propertyTypes, values),
    )
    if (errors.length > 0) {
      const nameOf = (e: DocumentValidationError) =>
        `'${propertyTypes.find((p) => p.alias === e.alias)?.name ?? e.alias}'`
      const required = errors.filter(
        (e) => !e.path && e.messages.every((m) => isMandatoryMessage(propertyTypes, e.alias, m)),
      )
      const names = [...new Set(errors.map(nameOf))]
      return new PublishBlockedError(
        required.length === errors.length
          ? `Required: ${names.join(', ')} must have a value before publishing.`
          : `Not valid: ${names.join(', ')} must be corrected before publishing.`,
        errors,
      )
    }
    return undefined
  }

  /**
   * The element types a set of values' blocks name, at any depth (story 456), as
   * block validation looks them up.
   */
  async #elementTypesFor(
    propertyTypes: ReadonlyArray<Pick<PropertyTypeRow, 'alias' | 'editorAlias'>>,
    values: readonly DocumentValue[],
  ): Promise<(key: string) => ValidatedElementType | undefined> {
    const known = new Map<string, ValidatedElementType | null>()
    const lookup = (key: string) => known.get(key.toLowerCase()) ?? undefined
    for (let round = 0; round < 16; round++) {
      const wanted = new Set<string>()
      for (const value of values) {
        const type = propertyTypes.find((p) => p.alias === value.alias)
        if (!type) continue
        for (const key of blockTypeKeys(type.editorAlias, value.value, lookup))
          if (!known.has(key.toLowerCase())) wanted.add(key.toLowerCase())
      }
      if (wanted.size === 0) break
      for (const key of wanted)
        known.set(key, await this.#settled(`element:${key}`, () => this.#elementType(key)))
    }
    return lookup
  }

  async #elementType(key: string): Promise<ValidatedElementType | null> {
    const node = await this.#nodes.byKey(key)
    return node
      ? {
          key,
          name: node.text ?? key,
          variesByCulture: await this.#typeVaries(node.id),
          properties: await this.#propertyTypes(node.id),
        }
      : null
  }

  /**
   * What the editor is told before a save: mandatory and pattern rules over the
   * values as sent, per culture the document has (or the cultures asked for).
   * Pending properties are exempt, as at publish.
   */
  async validate(
    input: {
      contentTypeKey?: string
      key?: string
      values: readonly DocumentValue[]
      variants: SaveDocumentInput['variants']
    },
    cultures: readonly string[] | null = null,
    scope: ValidationScope = 'all',
  ): Promise<DocumentValidationError[]> {
    let contentTypeNodeId: number | undefined
    if (input.contentTypeKey)
      contentTypeNodeId = await this.#settled(
        `type-node:${normaliseUuid(input.contentTypeKey)}`,
        async () => (await this.#nodes.byKey(input.contentTypeKey as string))?.id,
      )
    else if (input.key) {
      const node = await this.#nodes.byKey(input.key)
      if (node) contentTypeNodeId = await this.#contentTypeNodeId(node.id)
    }
    if (!contentTypeNodeId) return []
    const propertyTypes = await this.#propertyTypes(contentTypeNodeId)
    const variantCultures = input.variants
      .map((v) => v.culture)
      .filter((c): c is string => typeof c === 'string')
    return validateValues(
      propertyTypes,
      input.values,
      cultures ?? variantCultures,
      await this.#elementTypesFor(propertyTypes, input.values),
      scope,
    )
  }

  /**
   * Story 456: the stored items of this kind that hold blocks Umbraco would refuse,
   * so their next save is refused, with each problem. They keep rendering and stay
   * published meanwhile; `crombolo content check` and the health check list them.
   */
  async storedBlockProblems(): Promise<
    Array<{ key: string; name: string; errors: DocumentValidationError[] }>
  > {
    const typesById = new Map<number, PropertyTypeRow[]>()
    for (const row of await this.#db.q.selectFrom('content_type').select('node_id').execute()) {
      const blocks = (await this.#propertyTypes(Number(row.node_id))).filter((p) =>
        BLOCK_EDITORS.has(p.editorAlias),
      )
      if (blocks.length > 0) typesById.set(Number(row.node_id), blocks)
    }
    const out: Array<{ key: string; name: string; errors: DocumentValidationError[] }> = []
    if (typesById.size === 0) return out
    const cultures = (await this.#languages()).map((l) => l.isoCode)
    for await (const slice of nodeSlices(this.#db)) {
      const ids = slice.flatMap(({ id, objectType, trashed }) =>
        !trashed && objectType === this.objectType ? [id] : [],
      )
      if (ids.length === 0) continue
      const rows = (
        await this.#db.q
          .selectFrom('content')
          .select(['node_id as id', 'content_type_id'])
          .where('node_id', 'in', ids)
          .execute()
      ).filter((row) => typesById.has(Number(row.content_type_id)))
      if (rows.length === 0) continue
      const typeOf = new Map(rows.map((r) => [Number(r.id), Number(r.content_type_id)]))
      for (const node of await this.loadCurrent({ ids: [...typeOf.keys()] })) {
        const propertyTypes = typesById.get(typeOf.get(node.id) ?? 0) ?? []
        const errors = validateValues(
          propertyTypes,
          node.values,
          cultures,
          await this.#elementTypesFor(propertyTypes, node.values),
          'blocks',
        )
        if (errors.length > 0) out.push({ key: node.key, name: node.name, errors })
      }
      await giveWay()
    }
    return out
  }

  /** Creates and publishes in one go, or refuses before creating anything. */
  async createAndPublish(
    input: SaveDocumentInput,
    cultures: readonly string[] | null,
  ): Promise<
    { ok: true; document: DocumentAggregate } | { ok: false; errors: DocumentValidationError[] }
  > {
    const errors = await this.validate(input, cultures)
    if (errors.length > 0) return { ok: false, errors }
    if (input.parentKey) {
      const parent = await this.#nodes.byKey(input.parentKey)
      if (parent && !(await this.#ancestorsPublished({ ...parent, path: `${parent.path},0` })))
        throw new PublishBlockedError('An ancestor is not published.')
    }
    const created = await this.create(input)
    const published = await this.publish(created.key, cultures)
    return { ok: true, document: published ?? created }
  }

  async updateAndPublish(
    input: SaveDocumentInput,
    cultures: readonly string[] | null,
  ): Promise<
    | { ok: true; document: DocumentAggregate }
    | { ok: false; errors: DocumentValidationError[] }
    | undefined
  > {
    const errors = await this.validate(input, cultures)
    if (errors.length > 0) return { ok: false, errors }
    const updated = await this.update(input)
    if (!updated) return undefined
    const published = await this.publish(input.key, cultures)
    return { ok: true, document: published ?? updated }
  }

  /** The published version's values, or undefined when nothing is published. */
  async byKeyPublished(key: string): Promise<DocumentAggregate | undefined> {
    const node = await this.#nodes.byKey(key)
    if (!node || !this.sees(node)) return undefined
    const draft = await this.#load(node)
    if (!draft?.published) return undefined
    const published = await this.#db.q
      .selectFrom('content_version as cv')
      .innerJoin('document_version as dv', (join) =>
        join
          .onRef('dv.id', '=', 'cv.id')
          .on('dv.published', '=', this.#db.dialect.boolValue(true) as boolean),
      )
      .select('cv.id')
      .where('cv.node_id', '=', node.id)
      .orderBy('cv.id', 'desc')
      .limit(1)
      .execute()
    const eventId = Number(published[0]?.id)
    const contentTypeNodeId = await this.#contentTypeNodeId(node.id)
    if (!contentTypeNodeId || !eventId) return undefined
    const propertyTypes = await this.#propertyTypes(contentTypeNodeId)
    const values = await this.#readPublishedValues(
      node.id,
      propertyTypes,
      await this.#languages(),
      eventId,
      await this.#publishedCultureEvents(node.id),
    )
    return { ...draft, values }
  }

  /**
   * Story 793: a page as it is live, under the names it is live by, with a language that is not
   * live as last saved. Undefined for one that is not live.
   */
  async byKeyLive(key: string): Promise<DocumentAggregate | undefined> {
    const published = await this.byKeyPublished(key)
    const node = published ? await this.#nodes.byKey(key) : undefined
    const draft = node ? await this.#load(node) : undefined
    if (!published || !node || !draft) return undefined
    const cultures = new Map(
      (await this.#publishedCultureEvents(node.id)).map((c) => [c.isoCode.toLowerCase(), c.name]),
    )
    const event = await this.#publishedEventId(node.id)
    const row =
      event === undefined
        ? undefined
        : await this.#db.q
            .selectFrom('content_version')
            .select('text')
            .where('id', '=', event)
            .executeTakeFirst()
    return {
      ...published,
      variants: draft.variants.map((v) => ({
        ...v,
        name: (v.culture ? cultures.get(v.culture.toLowerCase()) : row?.text) || v.name,
      })),
      values: [
        ...published.values,
        ...draft.values.filter((v) => v.culture && !cultures.has(v.culture.toLowerCase())),
      ],
    }
  }

  /** Story 926: a page as a change keeps it once it is gone: its draft, and what was live where that differs. */
  async versionsKept(key: string): Promise<KeptVersion[]> {
    const out: KeptVersion[] = []
    for (const version of (await this.versions(key)).reverse()) {
      const then = version.isCurrentDraft ? undefined : (await this.atVersion(version.id))?.document
      out.push({
        at: version.versionDate.toISOString(),
        by: version.userKey,
        kind: version.kind ?? 'save',
        keep: version.preventCleanup,
        ...(version.rolledBackTo ? { from: version.rolledBackTo.toISOString() } : {}),
        ...(then ? { values: then.values, variants: then.variants } : {}),
      })
    }
    return out
  }

  /** Gives an item just made as the first of these its others, each as it was: whose, and when. */
  async versionsBack(item: SaveDocumentInput, versions: readonly KeptVersion[]): Promise<void> {
    if (versions.length === 0) return
    await this.atomically(async (tx, db) => {
      for (const { values, variants } of versions.slice(1))
        await tx.update(
          values && variants ? { ...item, values, variants, keepNames: true } : item,
          { answer: false },
        )
      const node = await tx.nodes.byKey(item.key)
      if (!node) return
      await versionsAsTheyWere(db, node.id, 0, versions)
    })
  }

  /** Story 1119: gives an item these versions ahead of the one it is to be saved as next. */
  async earlierVersionsBack(
    item: SaveDocumentInput,
    versions: readonly KeptVersion[],
  ): Promise<void> {
    if (versions.length === 0) return
    await this.atomically(async (tx, db) => {
      const node = await tx.nodes.byKey(item.key)
      if (!node) return
      const last = await db.q
        .selectFrom('content_version')
        .select((eb) => eb.fn.max('id').as('id'))
        .where('node_id', '=', node.id)
        .where('workspace_id', 'is', null)
        .executeTakeFirst()
      for (const { values, variants } of versions)
        await tx.update(
          values && variants ? { ...item, values, variants, keepNames: true } : item,
          { answer: false },
        )
      await versionsAsTheyWere(db, node.id, Number(last?.id ?? 0), versions)
      // It answers for the files they had, which a write among others notes for its last alone.
      const files = versions.flatMap(({ values = [] }) => mediaFiles(values).map(({ src }) => src))
      await answerForFiles(db, node.id, files)
    })
  }

  async asRemoved(key: string): Promise<RemovedItem | undefined> {
    const doc = await this.byKey(key)
    if (!doc || (this.kind !== 'document' && this.kind !== 'element')) return doc
    if (doc.published && !hasNewerDraft(doc)) return doc
    const says = ({ values, variants }: DocumentAggregate) => ({ values, variants })
    const live = doc.published ? await this.byKeyLive(key) : undefined
    const last = doc.published ? undefined : await this.#lastPublished(key)
    const drafts = (await this.#draftsSince(key)).filter((d) => draftOver(d) !== draftOver(doc))
    return {
      ...doc,
      ...(live ? { live } : {}),
      ...(last && draftOver(last) !== draftOver(doc) ? { wasLive: says(last) } : {}),
      ...(drafts.length > 0 ? { drafts: drafts.map(says) } : {}),
    }
  }

  /** The versions that changes found or left of an item since it was last published. */
  async #draftsSince(key: string): Promise<DocumentAggregate[]> {
    const node = await this.#nodes.byKey(key)
    if (!node) return []
    const events = await this.#read('id', 'versions-left', node.id, async (ids) => {
      const nodes = await this.#db.q
        .selectFrom('node')
        .select(['id', 'unique_id'])
        .where('id', 'in', ids)
        .execute()
      const idOf = new Map(nodes.map((n) => [normaliseUuid(String(n.unique_id)), Number(n.id)]))
      return grouped(
        await this.#db.q
          .selectFrom('content_transfer_change')
          .select(['node_key', 'before_event_id', 'event_id'])
          .where('node_key', 'in', [...idOf.keys()])
          .execute(),
        (row) => idOf.get(normaliseUuid(String(row.node_key))) as number,
      )
    })
    const published = (await this.#lastPublish(node.id)) ?? 0
    const left = new Set(
      (events ?? []).flatMap((row) => [row.before_event_id, row.event_id]).map(Number),
    )
    const out: DocumentAggregate[] = []
    for (const event of [...left]
      .filter((e) => e > published)
      .sort((a, b) => a - b)
      .slice(-DRAFTS_NAMED)) {
      const found = await this.atVersion(String(event))
      if (found) out.push(found.document)
    }
    return out
  }

  /** An item as it was last published, whether it is live now or not. */
  async #lastPublished(key: string): Promise<DocumentAggregate | undefined> {
    const node = await this.#nodes.byKey(key)
    const last = node && (await this.#lastPublish(node.id))
    return last ? (await this.atVersion(String(last)))?.document : undefined
  }

  async #lastPublish(nodeId: number): Promise<number | undefined> {
    return this.#read('id', 'last-published', nodeId, async (ids) => {
      const rows = await this.#db.q
        .selectFrom('content_version')
        .select((eb) => ['node_id', eb.fn.max('id').as('id')])
        .where('node_id', 'in', ids)
        .where('workspace_id', 'is', null)
        .where('kind', '=', 'publish')
        .groupBy('node_id')
        .execute()
      return new Map(rows.map((row) => [Number(row.node_id), Number(row.id)]))
    })
  }

  /**
   * Whether each page has public access rules of its own or from a page above
   * it, as Umbraco's `isProtected` means, in one read for them all.
   */
  async protectedKeys(rows: readonly NodeRow[]): Promise<Set<string>> {
    const pathIds = (row: NodeRow) =>
      row.path
        .split(',')
        .map(Number)
        .filter((id) => id > 0)
    const guarded = await this.#protectedIds([...new Set(rows.flatMap(pathIds))])
    return new Set(
      rows.filter((row) => pathIds(row).some((id) => guarded.has(id))).map((row) => row.key),
    )
  }

  async #protectedIds(ids: readonly number[]): Promise<Set<number>> {
    if (ids.length === 0 || this.objectType !== ObjectTypes.Document) return new Set()
    const rows = await this.#db.q
      .selectFrom('public_access')
      .select('node_id')
      .where('node_id', 'in', ids)
      .execute()
    return new Set(rows.map((row) => Number(row.node_id)))
  }

  /**
   * The content tree's view of documents: five queries a page, whatever its
   * size. Only what a tree item shows is read — not the values, nor the
   * schedules the editor needs.
   */
  async treeItems(rows: readonly NodeRow[]): Promise<DocumentTreeItem[]> {
    if (rows.length === 0) return []
    const ids = rows.map((row) => row.id)
    const counts = await this.#nodes.childCounts(ids, this.objectType)
    const facts = await this.#db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .innerJoin('node as ctn', 'ctn.id', 'ct.node_id')
      .innerJoin('document as d', 'd.node_id', 'n.id')
      .innerJoin('content_version as head', (join) =>
        join
          .onRef('head.node_id', '=', 'n.id')
          .on('head.current', '=', this.#db.dialect.boolValue(true) as boolean),
      )
      .select([
        'n.id',
        'ctn.unique_id as content_type_key',
        'ct.icon as content_type_icon',
        'ct.list_view as content_type_collection',
        'ct.variations',
        'd.published',
        'd.edited',
        'head.text as draft_name',
      ])
      .where('n.id', 'in', ids)
      .execute()
    const factsById = new Map(facts.map((row) => [Number(row.id), row]))
    const cultures = await this.#db.q
      .selectFrom('document_culture_variation as dcv')
      .innerJoin('language as l', 'l.id', 'dcv.language_id')
      .select([
        'dcv.node_id',
        'dcv.name',
        'dcv.published',
        'dcv.edited',
        'dcv.available',
        'l.iso_code',
      ])
      .where('dcv.node_id', 'in', ids)
      .execute()
    const culturesById = new Map<number, typeof cultures>()
    // Media is there in a language it has a name in, and in all where its type does not vary.
    const named = new Set<number>()
    if (this.kind === 'media')
      for (const row of facts)
        if (flagVariesByCulture(Number(row.variations))) named.add(Number(row.id))
    const main = named.size
      ? ((await this.#languages()).find((l) => l.isDefault)?.isoCode ?? null)
      : null
    for (const row of cultures)
      if (this.kind !== 'media' || (named.has(Number(row.node_id)) && isNamed(row.name)))
        culturesById.set(Number(row.node_id), [
          ...(culturesById.get(Number(row.node_id)) ?? []),
          row,
        ])
    const extensions = new Map<number, string>()
    if (this.objectType === ObjectTypes.Media)
      // The default language's, where each has a file of its own.
      for (const row of await this.#db.q
        .selectFrom('property_value as pv')
        .innerJoin('property_type as pt', 'pt.id', 'pv.property_type_id')
        .leftJoin('language as l', 'l.id', 'pv.language_id')
        .select(['pv.node_id', 'pv.varchar_value', 'pv.text_value', 'l.is_default'])
        .where('pv.node_id', 'in', ids)
        .where('pt.alias', '=', EXTENSION_ALIAS)
        .where('pv.is_current', '=', this.#db.dialect.boolValue(true) as boolean)
        .where('pv.workspace_id', 'is', null)
        .execute())
        if (!extensions.get(Number(row.node_id)) || fromDbBool(row.is_default))
          extensions.set(Number(row.node_id), String(row.varchar_value ?? row.text_value ?? ''))
    // Every ancestor the page's paths name, parents included, in one read.
    const pathIds = (row: NodeRow) =>
      row.path
        .split(',')
        .map(Number)
        .filter((id) => id > 0 && id !== row.id)
    const above = new Map(
      (await this.#nodes.byIds([...new Set(rows.flatMap(pathIds))])).map((n) => [n.id, n]),
    )
    // Public access on the pages or above them, and their publishes to come, in one read.
    const marks = await this.#db.q
      .selectFrom('public_access')
      .select((eb) => [
        'node_id',
        eb.val('protected').as('mark'),
        sql<string | null>`null`.as('iso_code'),
      ])
      .where(
        'node_id',
        'in',
        this.objectType === ObjectTypes.Document
          ? [...new Set([...ids, ...rows.flatMap(pathIds)])]
          : [-1],
      )
      .execute()
    const guarded = new Set(
      marks.filter((m) => m.mark === 'protected').map((m) => Number(m.node_id)),
    )
    const items: DocumentTreeItem[] = []
    for (const row of rows) {
      // A page the workspace changed or made is named and stated as it is there.
      const touched = await this.#workspaceDocument(row.id)
      const mine = touched ? await this.#loadInWorkspace(row, touched) : undefined
      const fact = factsById.get(row.id)
      if (mine) {
        const parent = row.parentId > 0 ? above.get(row.parentId) : undefined
        items.push({
          workspaceChanged: true,
          key: row.key,
          name: mine.variants[0]?.name ?? row.text ?? '',
          hasChildren: (counts.get(row.id) ?? 0) > 0,
          parentKey: parent ? parent.key : null,
          contentTypeKey: mine.contentTypeKey,
          contentTypeCollectionKey: mine.contentTypeCollectionKey,
          icon: isFileType(mine.contentTypeKey)
            ? fileIconFor(mine.variants[0]?.name ?? row.text ?? '')
            : mine.contentTypeIcon,
          isTrashed: row.trashed,
          extension:
            (mine.values.find((v) => v.alias === EXTENSION_ALIAS)?.value as string | null) || null,
          createDate: row.createDate ?? new Date(),
          ancestorKeys: pathIds(row)
            .map((id) => above.get(id))
            .filter((n): n is NodeRow => n !== undefined && this.sees(n))
            .map((a) => a.key),
          isProtected: guarded.has(row.id) || pathIds(row).some((id) => guarded.has(id)),
          variants: mine.variants.map((v) => ({
            culture: v.culture,
            name: v.name,
            state: v.state,
          })),
        })
        continue
      }
      if (!fact) continue
      const ancestors = pathIds(row)
        .map((id) => above.get(id))
        .filter((n): n is NodeRow => n !== undefined)
      const parent = row.parentId > 0 ? above.get(row.parentId) : undefined
      const own = culturesById.get(row.id) ?? []
      items.push({
        key: row.key,
        name: row.text ?? '',
        hasChildren: (counts.get(row.id) ?? 0) > 0,
        parentKey: parent ? parent.key : null,
        contentTypeKey: normaliseUuid(String(fact.content_type_key)),
        contentTypeCollectionKey: fact.content_type_collection
          ? normaliseUuid(String(fact.content_type_collection))
          : null,
        icon: isFileType(String(fact.content_type_key))
          ? fileIconFor(String(fact.draft_name ?? row.text ?? ''))
          : String(fact.content_type_icon ?? 'icon-document'),
        isTrashed: row.trashed,
        extension: extensions.get(row.id) || null,
        createDate: row.createDate ?? new Date(),
        ancestorKeys: ancestors.filter((a) => a.objectType === this.objectType).map((a) => a.key),
        isProtected: guarded.has(row.id) || pathIds(row).some((id) => guarded.has(id)),
        variants:
          own.length === 0
            ? [
                {
                  culture: named.has(row.id) ? main : null,
                  name: String(fact.draft_name ?? row.text ?? ''),
                  state: stateFor(fromDbBool(fact.published), fromDbBool(fact.edited), row.trashed),
                },
              ]
            : own.map((c) => ({
                culture: String(c.iso_code),
                name: String(c.name ?? ''),
                state: stateFor(
                  fromDbBool(c.published),
                  fromDbBool(c.edited),
                  row.trashed,
                  fromDbBool(c.available),
                ),
              })),
      })
    }
    return items
  }

  /** What an item in the bin was in when it was binned: `binnedFrom`. */
  binnedFrom(key: string): Promise<string | null | undefined> {
    return binnedFrom(this.#db, key)
  }

  /** Where a trashed document was before the bin, when it was not at the root. */
  async originalParent(key: string): Promise<string | null | undefined> {
    const node = await this.#nodes.byKey(key)
    if (!node || !this.sees(node)) return undefined
    const rows = await this.#db.q
      .selectFrom('document')
      .select('original_parent_id')
      .where('node_id', '=', node.id)
      .execute()
    const parentId = rows[0]?.original_parent_id
    if (parentId === null || parentId === undefined) return null
    return (await this.#nodes.byId(Number(parentId)))?.key ?? null
  }

  /**
   * Other nodes drop their published cache when they see this; media, only that item (story 197)
   * and all beneath the path it had, where it went from there.
   */
  async #instructContent(key: string, wentFrom?: string): Promise<void> {
    const payload =
      this.objectType === ObjectTypes.Media
        ? { media: [key], ...(wentFrom ? { moved: [wentFrom] } : {}) }
        : { key }
    if (this.#hand) this.#hand.changed.push(payload)
    else await appendCacheInstruction(this.#db, { kind: 'content', payload, by: this.#nodeId })
  }

  async #insertEvent(
    nodeId: number,
    kind: EventKind,
    name: string,
    userId: number | undefined,
    published: boolean,
  ): Promise<number> {
    const t = this.#db.dialect.boolValue(true) as boolean
    const f = this.#db.dialect.boolValue(false) as boolean
    const noneCurrent = async (nodeIds: readonly number[], db = this.#db) => {
      await db.q
        .updateTable('content_version')
        .set({ current: f })
        .where('node_id', 'in', nodeIds)
        .where('workspace_id', 'is', null)
        .execute()
    }
    const held = this.#held
    const last = this.#hand?.heads.get(nodeId)
    if (held && last) held.change('content_version', { id: last.id }, { current: f })
    else if (held) await held.first('current', nodeId, noneCurrent)
    else await noneCurrent([nodeId])
    const eventId = await this.#insertVersion(
      {
        node_id: nodeId,
        kind,
        version_date: DbDate.toDb(new Date()),
        user_id: userId ?? null,
        current: t,
        text: name,
        prevent_cleanup: f,
      },
      published,
    )
    // Every change to what an item says is an event, so this is where the search index hears of it.
    await this.#queueForSearch([nodeId])
    this.#hand?.heads.set(nodeId, { id: eventId, name, userId })
    return eventId
  }

  async #headEvent(
    nodeId: number,
  ): Promise<{ id: number; name: string; userId: number | undefined } | undefined> {
    const written = this.#reads?.pages ? undefined : this.#hand?.heads.get(nodeId)
    if (written) return written
    const row =
      (this.#reads?.pages ?? this.#hand?.start)
        ? await this.#read('id', 'head-event', nodeId, async (ids) => {
            const rows = await this.#db.q
              .selectFrom('content_version as cv')
              .select(['cv.id', 'cv.text', 'cv.user_id', 'cv.node_id'])
              .where('cv.id', 'in', (eb) =>
                eb
                  .selectFrom('content_version as v')
                  .innerJoin('document_version as dv', 'dv.id', 'v.id')
                  .select((e) => e.fn.max('v.id').as('id'))
                  .where('v.node_id', 'in', ids)
                  .where('v.workspace_id', 'is', null)
                  .groupBy('v.node_id'),
              )
              .execute()
            this.#reads?.pages?.expect(
              'event',
              rows.map((each) => Number(each.id)),
            )
            return new Map(rows.map((each) => [Number(each.node_id), each]))
          })
        : await this.#db.q
            .selectFrom('content_version as cv')
            .innerJoin('document_version as dv', 'dv.id', 'cv.id')
            .select(['cv.id', 'cv.text', 'cv.user_id'])
            .where('cv.node_id', '=', nodeId)
            .where('cv.workspace_id', 'is', null)
            .orderBy('cv.id', 'desc')
            .limit(1)
            .executeTakeFirst()
    if (!row) return undefined
    return {
      id: Number(row.id),
      name: String(row.text ?? ''),
      userId: row.user_id === null || row.user_id === undefined ? undefined : Number(row.user_id),
    }
  }

  async #publishedEventId(nodeId: number): Promise<number | undefined> {
    return this.#read('id', 'published-event', nodeId, async (ids) => {
      const rows = await this.#db.q
        .selectFrom('content_version as cv')
        .innerJoin('document_version as dv', 'dv.id', 'cv.id')
        .select(['cv.node_id', 'cv.id'])
        .where('cv.node_id', 'in', ids)
        .where('dv.published', '=', this.#db.dialect.boolValue(true) as boolean)
        .execute()
      return new Map(rows.map((row) => [Number(row.node_id), Number(row.id)]))
    })
  }

  /** Whether a page is published and edited in Main. */
  async #documentRow(nodeId: number) {
    return this.#read('id', 'document', nodeId, async (ids) => {
      const rows = await this.#db.q
        .selectFrom('document')
        .select(['node_id', 'published', 'edited'])
        .where('node_id', 'in', ids)
        .execute()
      return new Map(rows.map((row) => [Number(row.node_id), row]))
    })
  }

  /** A page's languages in Main: each one's name, and whether it is published and edited. */
  async #cultureRows(nodeId: number) {
    return (
      (await this.#read('id', 'cultures', nodeId, async (ids) =>
        grouped(
          await this.#db.q
            .selectFrom('document_culture_variation as dcv')
            .innerJoin('language as l', 'l.id', 'dcv.language_id')
            .select([
              'dcv.node_id',
              'dcv.name',
              'dcv.published',
              'dcv.edited',
              'dcv.available',
              'dcv.language_id',
              'dcv.published_event_id',
              'dcv.published_name',
              'l.iso_code',
            ])
            .where('dcv.node_id', 'in', ids)
            .orderBy('l.is_default', 'desc')
            .orderBy('l.id')
            .execute(),
          (row) => Number(row.node_id),
        ),
      )) ?? []
    )
  }

  /**
   * Whether a page has a draft in a language of Main's, and whether that language is only behind.
   * One taken down is marked `edited` by that alone, and one live by a shared value published in
   * another, so each is held against what is live.
   */
  async #pendingIn(
    nodeId: number,
    row: Pick<
      Selectable<CoreTables['document_culture_variation']>,
      'language_id' | 'name' | 'published' | 'edited' | 'published_event_id' | 'published_name'
    >,
  ): Promise<{ sharedEdited: boolean; behind: boolean }> {
    const live = fromDbBool(row.published)
    if (row.published_event_id === null || (live && !fromDbBool(row.edited)))
      return { sharedEdited: fromDbBool(row.edited), behind: false }
    const own = Number(row.published_event_id)
    const shared = Math.max(own, (await this.#publishedEventId(nodeId)) ?? 0)
    const newest =
      (await this.#read('id', 'newest-values', nodeId, async (ids) =>
        grouped(
          await this.#db.q
            .selectFrom('property_value')
            .select((eb) => ['node_id', 'language_id', eb.fn.max('event_id').as('event_id')])
            .where('node_id', 'in', ids)
            .where('workspace_id', 'is', null)
            .groupBy(['node_id', 'language_id'])
            .execute(),
          (value) => Number(value.node_id),
        ),
      )) ?? []
    const newer = (languageId: number | null, event: number) =>
      newest.some(
        (value) =>
          (value.language_id === null ? null : Number(value.language_id)) === languageId &&
          Number(value.event_id) > event,
      )
    return {
      sharedEdited:
        (row.name ?? '') !== (row.published_name ?? '') ||
        newer(null, shared) ||
        newer(Number(row.language_id), own),
      behind: live && newer(null, own),
    }
  }

  /** The name each of these languages had in Main before a version that does not name it. */
  async #namesBefore(
    nodeId: number,
    eventId: number,
    languageIds: readonly number[],
  ): Promise<Map<number, string>> {
    const names = new Map<number, string>()
    if (languageIds.length === 0) return names
    const rows = await this.#db.q
      .selectFrom('content_version_culture_variation as named')
      .innerJoin('content_version as v', 'v.id', 'named.version_id')
      .select(['named.language_id', 'named.name'])
      .where('v.node_id', '=', nodeId)
      .where('v.workspace_id', 'is', null)
      .where('v.id', '<', eventId)
      .where('named.language_id', 'in', [...languageIds])
      .orderBy('v.id', 'desc')
      .execute()
    for (const row of rows) {
      const id = Number(row.language_id)
      if (!names.has(id)) names.set(id, String(row.name ?? ''))
    }
    return names
  }

  /**
   * Each language's name at a version. One saved in some languages, in a workspace or by a
   * release before 0.116, names those alone: the others had the name before it (stories 899, 921).
   */
  async #namesAtVersion(eventId: number): Promise<Map<number, string | null>> {
    const rows = await this.#db.q
      .selectFrom('content_version_culture_variation')
      .select(['language_id', 'name'])
      .where('version_id', '=', eventId)
      .execute()
    const names = new Map(rows.map((r) => [Number(r.language_id), r.name as string | null]))
    // Media is in a language by its name there, and a version naming none was the same in each.
    if (this.kind === 'media' || rows.length === 0) return names
    for (const row of await this.#namesBeforeVersion(eventId)) {
      const id = Number(row.language_id)
      if (!names.has(id) && isNamed(row.name)) names.set(id, row.name)
    }
    return names
  }

  /** A draft that changed, or what it is compared with: `edited` is worked out, now or with the others. */
  async #changedDraft(nodeId: number): Promise<void> {
    if (this.#hand) this.#hand.edited.add(nodeId)
    else await this.#recomputeEdited([nodeId])
  }

  /** `edited`: any value newer than the published event, or a changed name. */
  async #recomputeEdited(nodeIds: readonly number[]): Promise<void> {
    for (const ids of inChunks(nodeIds)) {
      const pages = new ReadAhead()
      pages.expect('id', ids)
      const reader = this.reading({ pages })
      const published = new Map<number, number>()
      for (const id of ids) {
        const event = await reader.#publishedEventId(id)
        if (event !== undefined) published.set(id, event)
      }
      const cultures = await this.#publishedCultureRows(ids)
      const newest =
        published.size === 0 && cultures.length === 0
          ? []
          : await this.#db.q
              .selectFrom('property_value')
              .select((eb) => ['node_id', 'language_id', eb.fn.max('event_id').as('event_id')])
              .where('node_id', 'in', ids)
              .where('workspace_id', 'is', null)
              .groupBy(['node_id', 'language_id'])
              .execute()
      const newestOf = grouped(newest, (row) => Number(row.node_id))
      const changedSince = (nodeId: number, eventId: number, languageId?: number) =>
        (newestOf.get(nodeId) ?? []).some(
          (row) =>
            Number(row.event_id) > eventId &&
            (languageId === undefined ||
              row.language_id === null ||
              Number(row.language_id) === languageId),
        )
      const names = new Map(
        published.size === 0
          ? []
          : (
              await this.#db.q
                .selectFrom('content_version')
                .select(['id', 'node_id', 'text'])
                .where((eb) =>
                  eb.or([
                    eb('id', 'in', [...published.values()]),
                    eb(
                      'id',
                      'in',
                      eb
                        .selectFrom('content_version as v')
                        .select((e) => e.fn.max('v.id').as('id'))
                        .where('v.node_id', 'in', [...published.keys()])
                        .where('v.workspace_id', 'is', null)
                        .groupBy('v.node_id'),
                    ),
                  ]),
                )
                .orderBy('id')
                .execute()
            ).map((row) => [Number(row.id), row] as const),
      )
      const headName = new Map([...names.values()].map((row) => [Number(row.node_id), row.text]))
      const edited = (id: number) => {
        const event = published.get(id)
        return (
          event === undefined ||
          changedSince(id, event) ||
          (headName.get(id) ?? '') !== (names.get(event)?.text ?? '')
        )
      }
      for (const value of [true, false]) {
        const some = ids.filter((id) => edited(id) === value)
        if (some.length > 0)
          await this.#db.q
            .updateTable('document')
            .set({ edited: this.#db.dialect.boolValue(value) as boolean })
            .where('node_id', 'in', some)
            .execute()
      }
      // A published culture is edited when its values, the invariant ones, or its name moved on
      const byLanguage = grouped(
        cultures.map((c) => ({
          ...c,
          edited:
            changedSince(c.nodeId, c.eventId, c.languageId) ||
            (c.draftName ?? '') !== (c.publishedName ?? ''),
        })),
        (c) => `${c.languageId}:${c.edited}`,
      )
      for (const some of byLanguage.values()) {
        const first = some[0] as (typeof some)[number]
        await this.#db.q
          .updateTable('document_culture_variation')
          .set({ edited: this.#db.dialect.boolValue(first.edited) as boolean })
          .where(
            'node_id',
            'in',
            some.map((c) => c.nodeId),
          )
          .where('language_id', '=', first.languageId)
          .execute()
      }
    }
  }

  async #readVariants(node: NodeRow, row: Record<string, unknown>): Promise<DocumentVariant[]> {
    const published = fromDbBool(row.published)
    const edited = fromDbBool(row.edited)
    const createDate = node.createDate ?? new Date()
    const updateDate = DbDate.fromDb(row.draft_date) ?? createDate
    const publishDate = DbDate.fromDb(row.published_date) ?? null
    const cultureRows = await this.#cultureRows(node.id)
    if (cultureRows.length === 0) {
      return this.#mediaVariants(node.id, [
        {
          culture: null,
          segment: null,
          name: String(row.draft_name ?? node.text ?? ''),
          state: stateFor(published, edited, node.trashed),
          createDate,
          updateDate,
          publishDate,
        },
      ])
    }
    const variants = cultureRows.map((cultureRow) => ({
      culture: String(cultureRow.iso_code),
      segment: null,
      name: String(cultureRow.name ?? ''),
      state: stateFor(
        fromDbBool(cultureRow.published),
        fromDbBool(cultureRow.edited),
        node.trashed,
        fromDbBool(cultureRow.available),
      ),
      createDate,
      updateDate,
      publishDate,
    }))
    return this.#mediaVariants(node.id, variants)
  }

  async #writeCultureVariations(
    nodeId: number,
    eventId: number,
    variants: ReadonlyArray<{ culture: string | null; name: string }>,
  ): Promise<void> {
    const cultured = variants.filter((variant) => variant.culture !== null)
    if (cultured.length === 0) {
      this.#held?.names.set(eventId, [])
      return
    }
    const names = await this.#namesByLanguage(cultured)
    // Story 899: a language the save leaves out keeps its name, so its version has it too.
    const kept = (await this.#pageLanguages(nodeId)).flatMap((row) =>
      row.name === null || names.has(row.language_id)
        ? []
        : [[row.language_id, row.name] as [number, string]],
    )
    await this.#writeVersionNames(eventId, new Map([...names, ...kept]))
    if (this.#held) {
      await this.#holdLanguageNames(nodeId, names)
      return
    }
    if (names.size === 0) return
    const t = this.#db.dialect.boolValue(true) as boolean
    await this.#db.q
      .insertInto('document_culture_variation')
      .values(
        [...names].map(([language_id, name]) => ({
          node_id: nodeId,
          language_id,
          edited: t,
          available: t,
          published: this.#db.dialect.boolValue(false) as boolean,
          name,
        })),
      )
      .onConflict((conflict) =>
        conflict.columns(['node_id', 'language_id']).doUpdateSet((eb) => ({
          name: eb.ref('excluded.name'),
          available: eb.ref('excluded.available'),
          edited: eb.ref('excluded.edited'),
        })),
      )
      .execute()
    this.#written(nodeId, 'page-languages')
  }

  /** Story 470: each language's name as a version had it, back on the page. */
  async #restoreCultureNames(nodeId: number, fromEventId: number): Promise<void> {
    const names = await this.#db.q
      .selectFrom('content_version_culture_variation')
      .select(['language_id', 'name'])
      .where('version_id', '=', fromEventId)
      .execute()
    const t = this.#db.dialect.boolValue(true) as boolean
    for (const row of names)
      await this.#db.q
        .updateTable('document_culture_variation')
        .set({ name: row.name, edited: t })
        .where('node_id', '=', nodeId)
        .where('language_id', '=', row.language_id)
        .execute()
    // Story 581: media is in a language by its name there, so one added since goes.
    if (this.kind === 'media' && names.length > 0)
      await this.#db.q
        .updateTable('document_culture_variation')
        .set({ name: null, edited: t })
        .where('node_id', '=', nodeId)
        .where(
          'language_id',
          'not in',
          names.map((row) => row.language_id),
        )
        .execute()
  }

  async #copyCultureVariations(fromEventId: number, toEventId: number): Promise<void> {
    const held = this.#held
    const names = held?.names.get(fromEventId)
    if (held && names) {
      const rows = names.map((row) => ({ ...row, version_id: toEventId }))
      for (const row of rows) held.insert('content_version_culture_variation', row)
      held.names.set(toEventId, rows)
      return
    }
    await this.#db.q
      .insertInto('content_version_culture_variation')
      .columns(['version_id', 'language_id', 'name', 'date', 'available_user_id'])
      .expression((eb) =>
        eb
          .selectFrom('content_version_culture_variation')
          .select([
            eb.val(toEventId).as('version_id'),
            'language_id',
            'name',
            'date',
            'available_user_id',
          ])
          .where('version_id', '=', fromEventId),
      )
      .execute()
  }

  async #availableCultures(nodeId: number): Promise<string[]> {
    if (this.#held) return this.#heldLanguages(nodeId, 'available')
    const rows = await this.#db.q
      .selectFrom('document_culture_variation as dcv')
      .innerJoin('language as l', 'l.id', 'dcv.language_id')
      .select('l.iso_code')
      .where('dcv.node_id', '=', nodeId)
      .where('dcv.available', '=', this.#db.dialect.boolValue(true) as boolean)
      .execute()
    return rows.map((row) => String(row.iso_code))
  }

  async #publishedCultures(nodeId: number): Promise<string[]> {
    if (this.#held) return this.#heldLanguages(nodeId, 'published')
    const rows = await this.#db.q
      .selectFrom('document_culture_variation as dcv')
      .innerJoin('language as l', 'l.id', 'dcv.language_id')
      .select('l.iso_code')
      .where('dcv.node_id', '=', nodeId)
      .where('dcv.published', '=', this.#db.dialect.boolValue(true) as boolean)
      .execute()
    return rows.map((row) => String(row.iso_code))
  }

  /** Publishes a culture at `eventId` with its current name, or unpublishes it (`null`). */
  async #setCulturePublished(nodeId: number, iso: string, eventId: number | null): Promise<void> {
    const languages = await this.#languages()
    const languageId = languages.find((l) => l.isoCode.toLowerCase() === iso.toLowerCase())?.id
    if (!languageId) return
    if (eventId === null)
      await this.#db.q
        .updateTable('document_culture_variation')
        .set({
          published: this.#db.dialect.boolValue(false) as boolean,
          edited: this.#db.dialect.boolValue(true) as boolean,
        })
        .where('node_id', '=', nodeId)
        .where('language_id', '=', languageId)
        .execute()
    else
      await this.#db.q
        .updateTable('document_culture_variation')
        .set((eb) => ({
          published: this.#db.dialect.boolValue(true) as boolean,
          edited: this.#db.dialect.boolValue(false) as boolean,
          published_event_id: eventId,
          published_name: eb.ref('name'),
        }))
        .where('node_id', '=', nodeId)
        .where('language_id', '=', languageId)
        .execute()
  }

  /** Each published culture: its language, the event it was published at, and its published name. */
  async #publishedCultureEventsFor(
    ids: readonly number[],
  ): Promise<Map<number, PublishedCulture[]>> {
    const out = new Map<number, PublishedCulture[]>()
    if (ids.length === 0) return out
    const rows = await this.#db.q
      .selectFrom('document_culture_variation as dcv')
      .innerJoin('language as l', 'l.id', 'dcv.language_id')
      .select([
        'dcv.node_id',
        'dcv.language_id',
        'l.iso_code',
        'dcv.published_event_id',
        'dcv.published_name',
        'dcv.name',
      ])
      .where('dcv.node_id', 'in', ids)
      .where('dcv.published', '=', this.#db.dialect.boolValue(true) as boolean)
      .execute()
    for (const row of rows) {
      const id = Number(row.node_id)
      out.set(id, [
        ...(out.get(id) ?? []),
        {
          languageId: Number(row.language_id),
          isoCode: String(row.iso_code),
          eventId: Number(row.published_event_id ?? 0),
          name: String(row.published_name ?? row.name ?? ''),
        },
      ])
    }
    return out
  }

  /** Each node's value history, oldest first. */
  async #valueHistoryFor(
    ids: readonly number[],
    schemaStateId?: number,
    propertyTypeIds?: readonly number[],
  ): Promise<Map<number, ValueRow[]>> {
    await this.#asHere()
    const out = new Map<number, ValueRow[]>()
    if (ids.length === 0) return out
    const rows = await this.#db.q
      .selectFrom('property_value')
      .select([
        'id',
        'node_id',
        'event_id',
        'property_type_id',
        'language_id',
        'segment',
        'environment',
        'int_value',
        'decimal_value',
        'date_value',
        'varchar_value',
        'text_value',
      ])
      .where('node_id', 'in', ids)
      .where('workspace_id', 'is', null)
      .$if(schemaStateId !== undefined, (q) =>
        q.where('schema_state_id', '<=', schemaStateId as number),
      )
      .$if(propertyTypeIds !== undefined, (q) =>
        q.where('property_type_id', 'in', propertyTypeIds as readonly number[]),
      )
      .orderBy('node_id')
      .orderBy('id')
      .execute()
    for (const row of rows) {
      const id = Number(row.node_id)
      const list = out.get(id)
      if (list) list.push(this.#toValueRow(row))
      else out.set(id, [this.#toValueRow(row)])
    }
    return out
  }

  async #publishedCultureEvents(nodeId: number): Promise<PublishedCulture[]> {
    return (await this.#publishedCultureRows([nodeId])).map((row) => ({
      languageId: row.languageId,
      isoCode: row.isoCode,
      eventId: row.eventId,
      name: String(row.publishedName ?? row.draftName ?? ''),
    }))
  }

  async #publishedCultureRows(nodeIds: readonly number[]) {
    const rows = await this.#db.q
      .selectFrom('document_culture_variation as dcv')
      .innerJoin('language as l', 'l.id', 'dcv.language_id')
      .select([
        'dcv.node_id',
        'dcv.language_id',
        'l.iso_code',
        'dcv.published_event_id',
        'dcv.published_name',
        'dcv.name',
      ])
      .where('dcv.node_id', 'in', [...nodeIds])
      .where('dcv.published', '=', this.#db.dialect.boolValue(true) as boolean)
      .execute()
    return rows.map((row) => ({
      nodeId: Number(row.node_id),
      languageId: Number(row.language_id),
      isoCode: String(row.iso_code),
      eventId: Number(row.published_event_id ?? 0),
      publishedName: row.published_name,
      draftName: row.name,
    }))
  }

  async #typeVaries(contentTypeNodeId: number): Promise<boolean> {
    const row = await this.#db.q
      .selectFrom('content_type')
      .select('variations')
      .where('node_id', '=', await this.#readTypeNodeId(contentTypeNodeId))
      .executeTakeFirst()
    return flagVariesByCulture(Number(row?.variations ?? 0))
  }

  async #variesByCulture(nodeId: number): Promise<boolean> {
    if (this.#hand || this.#workspace !== undefined) {
      const type = await this.#contentTypeNodeId(nodeId)
      return type === undefined
        ? false
        : this.#settled(`varies-type:${type}`, () => this.#typeVaries(type))
    }
    const varies = await this.#read('id', 'varies', nodeId, async (ids) => {
      const rows = await this.#db.q
        .selectFrom('content as c')
        .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
        .select(['c.node_id', 'ct.variations'])
        .where('c.node_id', 'in', ids)
        .execute()
      return new Map(
        rows.map((row) => [Number(row.node_id), flagVariesByCulture(Number(row.variations ?? 0))]),
      )
    })
    return varies ?? false
  }

  /**
   * Published values: invariant ones as of the latest publish, each culture's
   * as of its own. A culture that is not published contributes nothing.
   */
  async #readPublishedValues(
    nodeId: number,
    propertyTypes: readonly PropertyTypeRow[],
    languages: readonly LanguageRow[],
    invariantEventId: number,
    cultures: ReadonlyArray<{ languageId: number; eventId: number }>,
    schemaStateId?: number,
  ): Promise<DocumentValue[]> {
    const latest = Math.max(invariantEventId, ...cultures.map((c) => c.eventId))
    const all = (
      await this.#db.q
        .selectFrom('property_value')
        .select([
          'id',
          'event_id',
          'property_type_id',
          'language_id',
          'segment',
          'environment',
          'int_value',
          'decimal_value',
          'date_value',
          'varchar_value',
          'text_value',
        ])
        .where('node_id', '=', nodeId)
        .where('workspace_id', 'is', null)
        .where('event_id', '<=', latest)
        .$if(schemaStateId !== undefined, (q) =>
          q.where('schema_state_id', '<=', schemaStateId as number),
        )
        .orderBy('id')
        .execute()
    ).map((row) => this.#toValueRow(row))
    return this.#valuesFromRows(
      publishedValueRows(all, invariantEventId, cultures),
      propertyTypes,
      languages,
    )
  }

  async #anyCulturePublished(nodeId: number): Promise<boolean> {
    const rows = await this.#db.q
      .selectFrom('document_culture_variation')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('node_id', '=', nodeId)
      .where('published', '=', this.#db.dialect.boolValue(true) as boolean)
      .execute()
    return Number(rows[0]?.n ?? 0) > 0
  }

  async #ancestorsPublished(
    node: NodeRow,
    alsoPublishing: ReadonlySet<number> = new Set(),
  ): Promise<boolean> {
    const ids = node.path
      .split(',')
      .map(Number)
      .filter((id) => id > 0 && id !== node.id && !alsoPublishing.has(id))
    if (ids.length === 0) return true
    if (this.#held) {
      for (const id of ids) {
        const document = await this.#documentRow(id)
        if (document && !fromDbBool(document.published)) return false
      }
      return true
    }
    const rows = await this.#db.q
      .selectFrom('document')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('node_id', 'in', ids)
      .where('published', '=', this.#db.dialect.boolValue(false) as boolean)
      .execute()
    return Number(rows[0]?.n ?? 0) === 0
  }
}

function stateFor(
  published: boolean,
  edited: boolean,
  trashed: boolean,
  available = true,
): VariantState {
  if (trashed) return 'Trashed'
  if (!available) return 'NotCreated'
  if (published) return edited ? 'PublishedPendingChanges' : 'Published'
  return 'Draft'
}

function parseConfig(raw: unknown): Record<string, unknown> {
  if (typeof raw !== 'string' || !raw) return {}
  try {
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch {
    return {}
  }
}

/**
 * The newest version id of anything, which moves on every save: how a node's
 * draft cache knows it is stale when the save happened on another node.
 */
export async function latestContentVersionId(db: Db): Promise<number> {
  const rows = await db.q
    .selectFrom('content_version')
    .select((eb) => eb.fn.max('id').as('n'))
    .where('workspace_id', 'is', null)
    .execute()
  return Number(rows[0]?.n ?? 0)
}

/** The recycle bin a binned item is in, at whatever depth: the second step of its path. */
const binOf = (node: Pick<NodeRow, 'path'>): number => Number(node.path.split(',')[1])

async function dropRules(tx: Db, ids: readonly number[]): Promise<void> {
  for (const some of inChunks(ids)) {
    await tx.q.deleteFrom('public_access_rule').where('public_access_id', 'in', some).execute()
    await tx.q.deleteFrom('public_access').where('id', 'in', some).execute()
  }
}

/**
 * Every row a node owns, then the node, for a branch (`branch`: the node and all
 * below it, by path) or a set of nodes (`ids`), a statement per table over the
 * whole set rather than one per node (story 246). Answers whether a public access rule
 * went with them, which the other nodes are to be told.
 */
export async function deleteNodeRows(
  tx: Db,
  among: { branch: Pick<NodeRow, 'id' | 'path' | 'workspaceId'> } | { ids: readonly number[] },
): Promise<{ rules: boolean }> {
  const nodes = () =>
    tx.q
      .selectFrom('node')
      .select('id')
      .where((eb) =>
        'ids' in among
          ? eb('id', 'in', [...among.ids])
          : eb.or([eb('id', '=', among.branch.id), eb('path', 'like', `${among.branch.path},%`)]),
      )
  // A page made in a workspace beneath a Main page that goes is that workspace's
  // work: it moves to the top, marked for the merge to resolve (story 375). Beneath a page
  // the workspace made, it goes with the branch (story 606).
  if ('ids' in among) await keepFromDelete(tx, among)
  else if (among.branch.workspaceId === null) await keepFromDelete(tx, among.branch)
  const versions = () =>
    tx.q.selectFrom('content_version').select('id').where('node_id', 'in', nodes())
  // A Main page a workspace changed leaves a marker its merge must answer (story 380).
  const gone = await tx.q
    .selectFrom('workspace_document as wd')
    .innerJoin('node as n', 'n.id', 'wd.node_id')
    .select(['wd.workspace_id', 'n.id', 'n.text'])
    .where('n.id', 'in', nodes())
    .where('n.workspace_id', 'is', null)
    .execute()
  // Story 935: so does one it only moved, unless it was deleting it too.
  const moved = await tx.q
    .selectFrom('workspace_pending as p')
    .innerJoin('node as n', 'n.id', 'p.node_id')
    .select(['p.workspace_id', 'n.id', 'n.text'])
    .where('p.kind', '=', 'move')
    .where('n.id', 'in', nodes())
    .where('n.workspace_id', 'is', null)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('workspace_pending as d')
            .select('d.id')
            .whereRef('d.workspace_id', '=', 'p.workspace_id')
            .whereRef('d.node_id', '=', 'p.node_id')
            .where('d.kind', 'in', ['trash', 'delete']),
        ),
      ),
    )
    .execute()
  for (const row of moved)
    if (!gone.some((g) => g.workspace_id === row.workspace_id && g.id === row.id)) gone.push(row)
  for (const table of [
    'workspace_pending',
    'workspace_document_culture',
    'workspace_document',
  ] as const)
    await tx.q.deleteFrom(table).where('node_id', 'in', nodes()).execute()
  for (const row of gone)
    await tx.q
      .insertInto('workspace_pending')
      .values({
        workspace_id: Number(row.workspace_id),
        node_id: Number(row.id),
        kind: 'gone',
        target_parent_id: null,
        sort_order: null,
        user_id: null,
        recorded_at: DbDate.toDb(new Date()),
        name: (row.text as string | null) ?? null,
      })
      .execute()
  // Search providers outside the database lose nothing by cascade, so they are told (story 273).
  await recordSearchRemovals(
    tx,
    (await nodes().execute()).map((row) => Number(row.id)),
  )
  await tx.q.deleteFrom('property_value').where('node_id', 'in', nodes()).execute()
  await tx.q.deleteFrom('content_schedule').where('node_id', 'in', nodes()).execute()
  await tx.q.deleteFrom('workspace_schedule').where('node_id', 'in', nodes()).execute()
  await tx.q.deleteFrom('user_notification').where('node_id', 'in', nodes()).execute()
  const threads = () =>
    tx.q.selectFrom('page_comment_thread').select('id').where('node_id', 'in', nodes())
  await tx.q
    .deleteFrom('page_comment_told')
    .where('comment_id', 'in', (eb) =>
      eb.selectFrom('page_comment').select('id').where('thread_id', 'in', threads()),
    )
    .execute()
  await tx.q.deleteFrom('page_comment').where('thread_id', 'in', threads()).execute()
  await tx.q.deleteFrom('page_comment_thread').where('node_id', 'in', nodes()).execute()
  await tx.q
    .deleteFrom('translation_source')
    .where('item_key', 'in', (eb) =>
      eb
        .selectFrom('node')
        .select('unique_id')
        .where('id', 'in', nodes())
        .where('workspace_id', 'is', null),
    )
    .execute()
  await tx.q.deleteFrom('domain').where('node_id', 'in', nodes()).execute()
  const rules = (
    await tx.q.selectFrom('public_access').select('id').where('node_id', 'in', nodes()).execute()
  ).map((row) => Number(row.id))
  await dropRules(tx, rules)
  await tx.q
    .deleteFrom('media_access_rule')
    .where('media_access_id', 'in', (eb) =>
      eb.selectFrom('media_access').select('id').where('node_id', 'in', nodes()),
    )
    .execute()
  await tx.q.deleteFrom('media_access').where('node_id', 'in', nodes()).execute()
  await tx.q.deleteFrom('node_file').where('node_id', 'in', nodes()).execute()
  await tx.q
    .deleteFrom('content_version_culture_variation')
    .where('version_id', 'in', versions())
    .execute()
  await tx.q.deleteFrom('content_version_language').where('version_id', 'in', versions()).execute()
  await tx.q
    .deleteFrom('content_version_record_change')
    .where('record_id', 'in', (eb) =>
      eb.selectFrom('content_version_record').select('id').where('node_id', 'in', nodes()),
    )
    .execute()
  await tx.q.deleteFrom('content_version_record').where('node_id', 'in', nodes()).execute()
  await tx.q.deleteFrom('document_culture_variation').where('node_id', 'in', nodes()).execute()
  await tx.q.deleteFrom('document_version').where('id', 'in', versions()).execute()
  await tx.q.deleteFrom('content_version').where('node_id', 'in', nodes()).execute()
  await tx.q.deleteFrom('document').where('node_id', 'in', nodes()).execute()
  await tx.q.deleteFrom('content').where('node_id', 'in', nodes()).execute()
  if ('ids' in among)
    await tx.q
      .deleteFrom('node')
      .where('id', 'in', [...among.ids])
      .execute()
  else
    await tx.q
      .deleteFrom('node')
      .where('id', 'in', (eb) =>
        eb
          .selectFrom('node as branch')
          .select('branch.id')
          .where((w) =>
            w.or([
              w('branch.id', '=', among.branch.id),
              w('branch.path', 'like', `${among.branch.path},%`),
            ]),
          ),
      )
      .execute()
  return { rules: rules.length > 0 }
}

/** The order of a language's letters, case aside; the usual one where the language has none known. */
function lettersOf(culture: string | null): Intl.Collator {
  try {
    return new Intl.Collator(culture ?? undefined, { sensitivity: 'accent' })
  } catch {
    return new Intl.Collator(undefined, { sensitivity: 'accent' })
  }
}
