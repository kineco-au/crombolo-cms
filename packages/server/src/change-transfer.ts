/**
 * A change moved from one site to another (story 383). Exported, it is a change
 * bundle: its identity, the changes it needs, each file and page it touched as
 * they stood before and after, and the media files it added or replaced.
 * Staged, it is a workspace on the target holding it, made for it and edited by
 * nobody, served at the workspace's address. Applied, it is that workspace's
 * merge (story 380): only what the change altered is written, a field the target
 * changed since is a conflict, and a refused apply changes nothing and leaves
 * the workspace for the conflict to be settled in. docs/changes.md.
 */

import type { Principal } from '@crombolo/api-management/domain'
import { planWorkspaceMerge, previewWorkspaceMerge, REMOVED_PAGE_PREFIX } from '@crombolo/content'
import {
  type DocumentAggregate,
  fitMedia,
  heldAsBytes,
  isFileObjectKey,
  isPublicFileKey,
  type MediaItemAccess,
  type MediaTypeHere,
  type MediaVariant,
  mediaLanguagesOf,
  mediaViewOf,
  normaliseUuid,
  ObjectTypes,
  PUBLIC_FILES,
  parseMediaPolicy,
  reached,
  SITE_SETTINGS_FILE,
  SystemNodes,
  sameButVersion,
  validationPath,
  versionSaid,
} from '@crombolo/core'
import {
  ACCESS_PREFIX,
  type AffectedItems,
  type AppliedState,
  type Arrival,
  appliedValueKey,
  appliedWith,
  assertNodeMayWrite,
  BASELINE_NODE_STATE,
  type BroughtItems,
  type ChangeApproval,
  ChangeRepository,
  ChangeSourceRepository,
  type ChangeUndone,
  ContentAppliedRepository,
  type ContentKind,
  changeKeyOf,
  countAffected,
  type Db,
  DbDate,
  DictionaryRepository,
  DocumentRepository,
  type DocumentRepositoryOptions,
  DRAFTS_NAMED,
  draftOver,
  fromDbBool,
  grouped,
  IMPORTED_PREFIX,
  InvalidParentError,
  inChunks,
  isOrdered,
  isStagedInto,
  isWorkspaceMember,
  itemsChangedSince,
  LANGUAGE_ADDED_PREFIX,
  LanguageRepository,
  LEFT_OUT_PREFIX,
  type LinkedState,
  type LiveLanguage,
  Locks,
  liveAt,
  liveEvidenceSince,
  MEDIA_ACCESS_PREFIX,
  MediaAccessRepository,
  type MediaTypesHere,
  mediaTypesHere,
  type Named,
  NamesThere,
  NEWER_DRAFT_BESIDE,
  NodeRepository,
  type NodeRow,
  nameIn,
  namesWorkspace,
  nameTakenWords,
  ORDER_PREFIX,
  orderedUnder,
  orderPlace,
  type PageAccess,
  type PageBelow,
  type PageMarkers,
  type PagePlace,
  PLACE_PREFIX,
  PublicAccessRepository,
  PublishBlockedError,
  pageAccess,
  ReadAhead,
  ReferenceRepository,
  type RemovedItem,
  SETTINGS_MEDIA_ACCESS_FILE,
  type ServedLanguage,
  type SharedReads,
  SIBLINGS_PREFIX,
  SiteFileRepository,
  type StagedChange,
  type StagedDraft,
  StaleRevisionError,
  type StoodThen,
  stayedIn,
  type TransferChange,
  TransferRunRepository,
  UnknownLanguageError,
  UnknownPropertyError,
  valuesNaming,
  type Workspace,
  WorkspaceFileRepository,
  type WorkspacePageMerge,
  WorkspaceRefusedError,
  WorkspaceRepository,
  type WorkspaceScope,
  WriteRejectedError,
  workHappened,
} from '@crombolo/data'
import { parseDefinition, typeKeyFor } from '@crombolo/schema'
import {
  type AnswersGiven,
  asShown,
  BlobChangedError,
  BUNDLE_FOLDERS,
  type BundleNode,
  type ChangeBundle,
  type ChangeBundleFile,
  type ChangeBundlePage,
  type ChangeExtension,
  type ChangeFolder,
  type ChangeOrder,
  type ChangePageState,
  type ChangeRule,
  type ChangeValue,
  CODE_DIR,
  type ContentSet,
  type CoveredPages,
  checkedBlob,
  draftStaysWords,
  draftUnfinished,
  earlierAddressesOf,
  fitSetMedia,
  type ItemAnswers,
  inBinWords,
  inBundleOrder,
  isBundleFolder,
  type LoadedBundle,
  loadedAgain,
  maybeMisplaced,
  misplacedByImport,
  movedHereWords,
  type NodePlan,
  orderSide,
  placedIn,
  placeSide,
  propertyHandle,
  publicFilesOf,
  readAnswers,
  reordered,
  ruleLeftWords,
  rulesLeftBy,
  type Side,
  saysNoRule,
  type Takes,
  timeLeftWords,
  timesOfEntries,
  timesOfNode,
  topLevelWords,
} from '@crombolo/transfer'
import { type ChangedActions, changedActions } from './action-modules.ts'
import { fileClass } from './adapters/change-recording.ts'
import { WORKSPACE_SCHEMA_PREFIX } from './adapters/schema-files.ts'
import {
  readDictionaryLines,
  WORKSPACE_DICTIONARY,
  writeDictionaryLines,
} from './adapters/workspace-dictionary.ts'
import { broughtAlong, withAlong } from './change-brought-along.ts'
import {
  type FoldersMoved,
  foldersInOrder,
  foldersMoved,
  foldersStaged,
  stageFoldersIn,
  stageFoldersMade,
  stageFoldersOut,
  withoutFoldersOut,
} from './change-folders.ts'
import { holdsNothingElse, setInMainAlone, withoutSetInMain } from './change-left-out.ts'
import { openPagesOf } from './changes-api.ts'
import { heldOnceChanged } from './database-files.ts'
import { DefinitionsRefused, isDefinitionKey, isWorkflowKey } from './definition-tree.ts'
import {
  checkVersions,
  extensionsNamed,
  extensionsWithSettings,
  type InstalledExtension,
  itemsCarried,
} from './extension-versions.ts'
import type { TypeInUse } from './file-merge-refused.ts'
import { fillingWorkspaces, openToFill } from './filling-workspaces.ts'
import { GROUPS_NEED_ADMINISTRATOR, mayChangeGroups } from './group-files.ts'
import { mayHoldCode, saidOfCode } from './held-code.ts'
import {
  type DeletesFrom,
  type FilesDeleted,
  type FileToDelete,
  weighDeletes,
} from './import-deletes.ts'
import { isToFinish } from './import-notes.ts'
import { logger } from './logging.ts'
import { atMainsVersion, versionNotTaken } from './mains-version.ts'
import type { MediaFileStore } from './media-files.ts'
import { mediaOncePublished } from './media-library.ts'
import { groupLackingAt, groupsNotLookedUp, openPageSaid } from './members-remote.ts'
import type { WorkspaceMerging } from './node-operations.ts'
import {
  HIDDEN_ITEM,
  HIDDEN_PAGE,
  namesJoined,
  openable,
  problemsTold,
  readableNodes,
  waitsTold,
} from './openable.ts'
import { numbersAround } from './place-restored.ts'
import { hashAhead, type PublicBytesFor, publicLineAt } from './public-bytes.ts'
import { CODE_LEFT_OUT, type CodeLeftOut, sentCodeRefused, siteCodeIn } from './published-code.ts'
import { revertsToFinish } from './revert-progress.ts'
import { mediaGroupsSet, mediaPoliciesIn, withMediaAccessOf } from './settings-files.ts'
import {
  type FilesHeld,
  type FileToHold,
  filesHeld,
  openStaged,
  StagingFiles,
  sweepStaged,
} from './staged-media.ts'
import {
  IMPORT_SOURCE,
  importSnapshot,
  importStaged,
  importsJoined,
  orderShown,
  ordersLeft,
  stageAgain,
} from './staging-again.ts'
import {
  asStagingUnavailable,
  assertMayStage,
  errorKind,
  StagingUnavailable,
} from './staging-unavailable.ts'
import { readUdt, type UdtItem } from './udt.ts'
import { publicTooLarge } from './upload-limit.ts'
import { fileName } from './workspace-marks.ts'
import { changeFileProblem, MEMBER_TYPE_PLACE, WORKFLOW_PLACE } from './workspace-schema.ts'
import { fileRefusals, mergeRefusals } from './workspaces.ts'

/** A content or media type's file, by its alias, at any depth in its folder (stories 509, 527). */
const log = logger('Changes')

const TYPE_FILE = /^components\/(?:content|media)-types\/(?:.+\/)?([^/]+)\.type\.ts$/

/** Story 606: the key the type a file defines has: the one it names, else the one its alias gives. */
function typeKeyIn(path: string, text: string): string | undefined {
  const alias = TYPE_FILE.exec(path)?.[1]
  if (!alias) return undefined
  const kind = path.startsWith('components/media-types/') ? 'media' : 'document'
  try {
    const key = parseDefinition(text).argument.entries.find((e) => e.key === 'key')?.value
    if (key?.kind === 'string') return normaliseUuid(key.value)
  } catch {
    // Not in the form: the build refuses it, naming why.
  }
  return normaliseUuid(typeKeyFor(kind, alias))
}

export type PageKind = ChangeBundlePage['kind']
export const PAGE_KINDS: readonly PageKind[] = ['document', 'media', 'element', 'blueprint']
const PAGE_OBJECT_TYPES: Record<PageKind, string> = {
  document: ObjectTypes.Document,
  media: ObjectTypes.Media,
  element: ObjectTypes.Element,
  blueprint: ObjectTypes.DocumentBlueprint,
}
const FOLDER_TYPES = {
  element: ObjectTypes.ElementContainer,
  blueprint: ObjectTypes.DocumentBlueprintContainer,
} as const
/** What a change keeps among its items beside the files it wrote: of its pages, and of languages. */
const OF_PAGES = [
  LANGUAGE_ADDED_PREFIX,
  LEFT_OUT_PREFIX,
  REMOVED_PAGE_PREFIX,
  ACCESS_PREFIX,
  PLACE_PREFIX,
  SIBLINGS_PREFIX,
  ORDER_PREFIX,
  IMPORTED_PREFIX,
  MEDIA_ACCESS_PREFIX,
]
const isPageKind = (kind: string): kind is PageKind => (PAGE_KINDS as string[]).includes(kind)

type Filed = NonNullable<StagedChange['filed']>[number]
interface Filing {
  lacks(page: ChangeBundlePage): Promise<boolean>
  file(page: ChangeBundlePage, from: string | null): void
}

/** A page, media item, Library item or blueprint as a site bundle carries it (story 399). */
export interface SitePage {
  kind: PageKind
  parentKey: string | null
  contentTypeKey: string
  contentTypeAlias: string
  state: ChangePageState
  /** In the recycle bin (story 984). */
  binned?: true
}

/** A site's items, by key: each file's text, and each page as it stands. */
export interface SiteSnapshot {
  files: Record<string, string>
  pages: Record<string, SitePage>
  /** Story 793: its pages say which of their languages are live; absent before 0.111.0. */
  saysLive?: true
  /** Story 834: the staged change its workspace holds it as; absent before 0.113.0. */
  change?: string
  /** Story 834: whether what it lacked was deleted; absent before 0.113.0. */
  prune?: boolean
  /**
   * Story 834: under each parent it placed pages under, `''` the top level, the order they came
   * in and the order staging left there; absent before 0.113.0. Story 984: `whole`, the order
   * it put what Main has there in.
   */
  orders?: Record<string, { came: string[]; left: string[]; whole?: string[] }>
  /** Story 843: its workspace was opened for it, so held nothing else; absent before 0.114.0. */
  alone?: true
  /** Story 877: an import's: what it changed there, in place of all it carried. */
  staged?: LinkedState
  /** Story 980: what an import brought, remembered once its workspace is published. */
  brought?: BroughtItems
  /** Story 980: what the undo its workspace was opened for has forgotten, once published. */
  undone?: BroughtItems
}

/** Story 710: a bundle's content as opened with its passphrase: its set, and its media files' bytes. */
export interface StagedContent {
  set: ContentSet
  /** A carried media file's bytes as they were exported. */
  openBlob: (key: string, bytes: Uint8Array) => Uint8Array
  /** Its files as the import read them, read again here only if they are not the same. */
  loaded?: LoadedBundle
}

/** The media files a change brings, by URL; a function reads one only as it is held. */
export type CarriedMedia = ReadonlyMap<string, Uint8Array | (() => Promise<Uint8Array>)>

/** A change, and the files that came with it. */
interface Carrying {
  change: ChangeBundle
  media: CarriedMedia
}

/** What staging a site bundle did, or would do with `check`. */
export type SiteStageOutcome =
  | {
      ok: true
      workspace: Workspace | undefined
      skipped: string[]
      conflicts: ChangeConflict[]
      notes?: ChangeConflict[]
      pages: Array<{ key: string; name: string; action: string }>
      files: Array<{ path: string; class: string }>
      /** Story 984: how many parents' children it puts in another order. */
      orders: number
      /** Story 1293: how many folders it makes. */
      folders?: number
      /** Story 980: what an import brought, where it changed nothing here. */
      brought?: BroughtItems
      /** Story 645: the action modules among its files, with their actions: endpoints anyone can post to. */
      actions: ChangedActions[]
      /** What the bundle carries that this does not stage, by its path in the bundle. */
      leftOut: string[]
      /** Why the site's own code is among them. */
      codeLeftOut?: string
      /** Story 981: how many items an import left for a draft of them in Main. */
      draftsLeft: number
      /** Story 680: the member types it carries, by name, which a change never stages. */
      memberTypes: string[]
      /** Story 674: the workflows it carries, by name, which are set in Main and never staged. */
      workflows: string[]
      /** Story 834: whether it opened a workspace, or changed the one that was there. */
      opened?: boolean
      /** Story 843: whether it replaced one nobody had opened. */
      replaced?: boolean
      /** Story 834: nothing was staged, or would be: `conflicts` says why. */
      refused?: boolean
      /** Story 834: the pages and files edited in the workspace, which kept those edits. */
      kept?: KeptEdit[]
      /** Story 877: what the last import brought and this one doesn't, as Main has it again. */
      backToMain?: KeptEdit[]
      /** Story 837: what became of the files an import named to be deleted. */
      deletes?: FilesDeleted
      /** Story 1120: what an import has live that is down here, and stays down. */
      staysDown?: Array<{ key: string; name: string }>
    }
  | { ok: false; status: number; code: string; title: string; detail?: string; items?: string[] }

/** Story 834: a page or a file whose edits in a workspace stayed as its source was staged again. */
export interface KeptEdit {
  kind: 'page' | 'file'
  /** The page's key, or the file's path. */
  key: string
  name: string
}

/** Story 834: a staging that is all or nothing stopped, for its transaction to be undone. */
export class StagingStopped extends Error {
  constructor(readonly conflicts: ChangeConflict[]) {
    super(conflicts.map((c) => c.says).join(' '))
  }
}

/** Story 860: a staging in a transaction was refused, so all it wrote is undone with it. */
class StagedNothing extends Error {
  constructor(readonly outcome: unknown) {
    super('nothing was staged')
  }
}

/** A page's write refused by one of the CMS's own rules, said by the conflict it becomes. */
const isRefusal = (error: unknown) =>
  error instanceof PublishBlockedError ||
  error instanceof InvalidParentError ||
  error instanceof WorkspaceRefusedError ||
  error instanceof UnknownPropertyError ||
  error instanceof UnknownLanguageError ||
  error instanceof StaleRevisionError

/** Story 434: the step staging a page was at, said when it fails. */
type StagingStep =
  | 'read'
  | 'make'
  | 'change'
  | 'publish'
  | 'unpublish'
  | 'move'
  | 'place'
  | 'delete'

const STEP_WORDS: Record<StagingStep, string> = {
  read: 'staged',
  make: 'made',
  change: 'changed',
  publish: 'published',
  unpublish: 'unpublished',
  move: 'moved',
  place: 'put in its place among its siblings',
  delete: 'deleted',
}

/** A bundle's section path as a workspace keeps its files; undefined for one not staged. */
export function siteFileKey(path: string): string | undefined {
  if (
    path.startsWith('schema/') ||
    path.startsWith('components/') ||
    path.startsWith('scripts/') ||
    path.startsWith(PUBLIC_FILES)
  )
    return path
  if (path.startsWith('styles/')) return `stylesheets/${path.slice('styles/'.length)}`
  if (!path.startsWith(`${CODE_DIR}/`)) return undefined
  const own = path.slice(CODE_DIR.length + 1)
  return mayHoldCode(own) ? `site/${own}` : undefined
}

/** Where a whole site's bundle carries its dictionary. */
export const SITE_DICTIONARY = 'dictionary.udt'

/** Story 1309: why a site with templates or code in it isn't staged for somebody. */
export const CODE_IN_SITE_REFUSED =
  'It contains templates or site code. You need the permission "Install code on this site" to bring it in. Ask an administrator.'

/** A bundle's dictionary as a workspace keeps it, an item a line; undefined when it is not one. Pure. */
export function siteDictionaryLines(udt: string): string | undefined {
  const tree = readUdt(udt)
  if (!tree) return undefined
  const flat: Array<{
    key: string
    name: string
    parentKey: string | null
    translations: UdtItem['translations']
  }> = []
  const walk = (item: UdtItem, parentKey: string | null) => {
    flat.push({
      key: normaliseUuid(item.key),
      name: item.name,
      parentKey,
      translations: item.translations,
    })
    for (const child of item.children) walk(child, normaliseUuid(item.key))
  }
  for (const item of tree) walk(item, null)
  return writeDictionaryLines(flat)
}

/**
 * Story 402: a bundle's dictionary as this site would hold it. An item whose key the site
 * has not got is matched to the site's item of the same name, as `dictionary import`
 * matches a file's; a translation for a language the site lacks is dropped, and named in
 * `dropped`. Pure.
 */
export function fitDictionary(
  lines: string,
  site: ReadonlyArray<{ key: string; name: string }>,
  languages: ReadonlySet<string>,
): { lines: string; dropped: string[] } {
  const keys = new Set(site.map((i) => normaliseUuid(i.key)))
  const byName = new Map(site.map((i) => [i.name, normaliseUuid(i.key)]))
  const items = readDictionaryLines(lines)
  const renamed = new Map<string, string>()
  for (const item of items) {
    const key = normaliseUuid(item.key)
    const named = byName.get(item.name)
    renamed.set(key, !keys.has(key) && named ? named : key)
  }
  const dropped: string[] = []
  const fitted = items.map((item) => ({
    key: renamed.get(normaliseUuid(item.key)) as string,
    name: item.name,
    parentKey: item.parentKey
      ? (renamed.get(normaliseUuid(item.parentKey)) ?? normaliseUuid(item.parentKey))
      : null,
    translations: item.translations.filter((t) => {
      if (languages.has(t.isoCode.toLowerCase())) return true
      dropped.push(`dictionary: ${item.name} (${t.isoCode})`)
      return false
    }),
  }))
  return { lines: writeDictionaryLines(fitted), dropped }
}

/**
 * Story 402: the dictionary staged, measured item by item: what the base has and the
 * bundle lacks keeps the base's line, unless `prune`, so nothing is deleted unasked. Pure.
 */
export function stagedDictionary(bundle: string, base: string | null, prune: boolean): string {
  if (prune || base === null) return bundle
  const items = readDictionaryLines(bundle)
  const carried = new Set(items.map((i) => normaliseUuid(i.key)))
  for (const item of readDictionaryLines(base))
    if (!carried.has(normaliseUuid(item.key))) items.push(item)
  return writeDictionaryLines(items)
}

/** A bundle's node as the state a change carries. Pure. */
export function siteStateOf(node: BundleNode): ChangePageState {
  // Story 793: a page live with a newer draft arrives as it is live.
  const { variants, values } = node.live ?? node
  const invariant = variants.find((v) => v.culture === null) ?? variants[0]
  const names: Record<string, string> = {}
  for (const v of variants) if (v.culture) names[v.culture] = v.name
  return {
    name: invariant?.name ?? '',
    values: values.map((v) => ({
      alias: v.property,
      culture: v.culture,
      segment: v.segment,
      ...(v.environment ? { environment: v.environment } : {}),
      value: v.value,
    })),
    ...(Object.keys(names).length > 0 ? { names } : {}),
    ...livenessOf(variants),
    ...(node.access ? { access: pageAccess(node.access) } : {}),
  }
}

/** Whether a page is live, and in which of its languages where that is some of them. Pure. */
function livenessOf(
  variants: ReadonlyArray<{ culture: string | null; published: boolean }>,
): Pick<ChangePageState, 'published' | 'live'> {
  const languages = variants.filter((v) => v.culture !== null)
  const live = languages.flatMap((v) => (v.published ? [v.culture as string] : []))
  return {
    published: variants.some((v) => v.published),
    ...(live.length > 0 && live.length < new Set(languages.map((v) => v.culture)).size
      ? { live: [...new Set(live)] }
      : {}),
  }
}

/** The languages a state has live; none for a page in no language, or down. Pure. */
export const liveIn = (state: ChangePageState | null): Set<string> => {
  if (!state?.published) return new Set()
  return new Set((state.live ?? Object.keys(state.names ?? {})).map((c) => c.toLowerCase()))
}

/** Story 793: a page's state live as it was served at a time, and not as it is now. */
function servedAs(state: ChangePageState, { served }: Pick<PageMarkers, 'served'>): void {
  const live = served.filter((s) => s.eventId !== null)
  state.published = live.length > 0
  const cultures = live.flatMap((s) => s.culture ?? [])
  if (cultures.length > 0 && cultures.length < Object.keys(state.names ?? {}).length)
    state.live = cultures
  else delete state.live
}

/** A language as served, by an event nothing asks after. Pure. */
const servedIn = (culture: LiveLanguage): ServedLanguage => ({
  languageId: null,
  culture,
  eventId: 0,
})

/** What a page served as a change found it; one before story 594 kept no languages. Pure. */
const foundServed = (row: TransferChange): PageMarkers => ({
  head: row.beforeEventId ?? undefined,
  published: row.beforePublishedEventId ?? undefined,
  served: row.servedBefore ?? [
    { languageId: null, culture: null, eventId: row.beforePublishedEventId },
  ],
})

/** Story 1076: what went live between two times, in its languages: another version than before. Pure. */
const wentLive = (before: PageMarkers, after: PageMarkers): ServedLanguage[] => {
  const was = (culture: string | null) =>
    (before.served.find((s) => s.culture === culture) ?? before.served.find((s) => !s.culture))
      ?.eventId ?? null
  return after.served.filter((s) => s.eventId !== null && s.eventId !== was(s.culture))
}

/** Whose order an item is given, as `ordersIn` reads an answer. */
const ORDER_SIDE = { take: 'take-bundle', keep: 'keep-local', unsaid: undefined } as const

/** Whether two page states are the same, field by field, with the same place. Pure. */
const samePage = (a: SitePage, b: SitePage) =>
  a.parentKey === b.parentKey &&
  a.binned === b.binned &&
  a.state.published === b.state.published &&
  [...liveIn(a.state)].sort().join() === [...liveIn(b.state)].sort().join() &&
  JSON.stringify([...fieldsOf(a.state)].sort()) === JSON.stringify([...fieldsOf(b.state)].sort())

/**
 * Story 978: a page as Main has it and as an import's file does, with what the file doesn't mention
 * left as it is here: who may see it, and but for a replace its fields and languages. Pure.
 */
function unsaidAsHere(before: SitePage, now: SitePage, replace: boolean): [SitePage, SitePage] {
  const here = { ...before.state }
  const said = { ...now.state }
  if (!said.access) delete here.access
  if (!replace) {
    const carried = new Set(said.values.map(fieldOf))
    said.values = [...said.values, ...here.values.filter((v) => !carried.has(fieldOf(v)))]
    const missing = Object.keys(here.names ?? {}).filter((c) => said.names?.[c] === undefined)
    if (missing.length > 0) {
      const [up, there] = [liveIn(said), liveIn(here)]
      said.names = { ...here.names, ...said.names }
      said.name = Object.values(said.names)[0] ?? said.name
      const languages = Object.keys(said.names)
      const live = languages.filter((c) => (missing.includes(c) ? there : up).has(c.toLowerCase()))
      delete said.live
      if (said.published && live.length < languages.length) said.live = live
    }
  }
  return [
    { ...before, state: here },
    { ...now, state: said },
  ]
}

/**
 * Story 979: an item as an import's file has it, with what its answers keep as it is here: its
 * fields, its names, and where it is kept but for a part of it everything else. Pure.
 */
export function answeredState(
  file: ChangePageState,
  here: ChangePageState,
  answers: ItemAnswers,
  replace: boolean,
): ChangePageState {
  const keeps = (v: { alias: string; culture: string | null; environment?: string | null }) =>
    answers.field(v.alias, v.culture, v.environment) === 'keep-local'
  const taken = file.values.filter((v) => !keeps(v))
  const carried = new Set(file.values.map(fieldOf))
  // What the file lacks is as it is here already, but for a replace.
  const kept = here.values.filter(
    (v) => keeps(v) && (answers.keepsRest || replace || carried.has(fieldOf(v))),
  )
  const values = [...taken, ...kept]
  const own = here.names ?? {}
  const names: Record<string, string> = answers.keepsRest ? { ...own } : {}
  for (const [culture, name] of Object.entries(file.names ?? {})) {
    if (answers.name(culture) !== 'keep-local') names[culture] = name
    else if (own[culture] !== undefined) names[culture] = own[culture] as string
    else if (taken.some((v) => v.culture === culture)) names[culture] = name
  }
  const inLanguages = Object.keys(names).length > 0
  const name = inLanguages
    ? (Object.values(names)[0] as string)
    : answers.name(null) === 'keep-local'
      ? here.name
      : file.name
  const { names: _, ...rest } = answers.keepsRest ? here : file
  const state = { ...rest, name, values, ...(inLanguages ? { names } : {}) }
  // One kept is live where it was, whatever language is added.
  if (answers.keepsRest && here.published && Object.keys(names).some((c) => own[c] === undefined))
    state.live = here.live ?? Object.keys(own)
  return state
}

/** Story 458: the kind of a change bundle sent back to where a staged change was made. */
export const SENT_BACK = 'send-back'

const TOP_LEVEL = {
  document: 'The top level',
  media: 'The top level of Media',
  element: 'The top level of the Library',
} as const

/** Media and blueprints are neither live nor down. */
const isPublished = (kind: PageKind): boolean => kind === 'document' || kind === 'element'

const isPublishedNode = (node: BundleNode) => node.kind === 'document' || node.kind === 'element'

const NEWER_DRAFT_LEFT = 'has a newer draft where it came from, which is left there.'
/** Story 1077: the pages a change's `rules` names, as they are told of, and which are here. */
type RulesTold = ReadonlyMap<string, { name: string; here: boolean }>
const NEWER_DRAFT_KEPT =
  "was not live as it is here where it came from, so this site's is left as it is."
const STAYS_BINNED = 'is in the recycle bin here, and stays there.'
const NOT_LIVE_KEPT = "is not live where it came from, so this site's is left as it is."

/** The language a field is in, as `fieldOf` names it. */
const cultureOf = (field: string) =>
  field.startsWith('@name:') ? field.slice('@name:'.length) : field.split('|')[1]

/**
 * Story 793: what a change does to whether a page here is live, each language by itself. A
 * page or language it carries that was not live there never changes one that is live here.
 */
export function liveOn(
  page: ChangeBundlePage,
  now: DocumentAggregate,
  /** Stories 1203 and 1207: how one made in the same workspace is to go live with it. */
  made?: Awaited<ReturnType<DocumentRepository['workspaceLiveness']>>,
) {
  const after = page.after as ChangePageState
  const none = {
    kept: false,
    keeps: (_field: string) => false,
    back: undefined as string[] | null | undefined,
    off: undefined as string[] | null | undefined,
    arrives: [] as string[],
  }
  if (!isPublished(page.kind)) return none
  const goes = after.published && !page.draft
  const was = page.before?.published === true
  const here = stateOf(now)
  const isLive = made?.live ?? here.published
  const goesLive = made
    ? new Set(made.cultures.flatMap((c) => (c.live ? [c.culture.toLowerCase()] : [])))
    : liveIn(here)
  if (!goes) {
    // Taken down by the change, it comes down with what the change leaves.
    if (isLive && was && !page.draft) return { ...none, off: null }
    if (!isLive) return none
    // Story 1044: what isn't live in either is the change's; the rest stays as it is here.
    const [there, before, live] = [liveIn(after), liveIn(page.before), goesLive]
    const known = new Set(now.variants.flatMap((v) => v.culture?.toLowerCase() ?? []))
    const languages = Object.keys(after.names ?? {})
    const off = languages.filter((culture) => {
      const c = culture.toLowerCase()
      return page.draft && live.has(c) && before.has(c) && !there.has(c)
    })
    const down = new Set(off.map((culture) => culture.toLowerCase()))
    return {
      ...none,
      kept: true,
      keeps: (field: string) => {
        if (field === ACCESS_FIELD) return false
        const culture = cultureOf(field)?.toLowerCase()
        return !culture || there.has(culture) || (live.has(culture) && !down.has(culture))
      },
      off: off.length > 0 ? off : undefined,
      arrives: languages.filter((c) => !known.has(c.toLowerCase()) && !there.has(c.toLowerCase())),
    }
  }
  const languages = Object.keys(after.names ?? {})
  if (languages.length === 0) return { ...none, back: !here.published && !was ? null : undefined }
  const [liveThere, wasThere, liveHere] = [liveIn(after), liveIn(page.before), liveIn(here)]
  const known = new Set(now.variants.flatMap((v) => v.culture?.toLowerCase() ?? []))
  const back: string[] = []
  const off: string[] = []
  const arrives: string[] = []
  const keep = new Set<string>()
  for (const culture of languages) {
    const c = culture.toLowerCase()
    if (!known.has(c)) {
      if (!liveThere.has(c)) arrives.push(culture)
    } else if (liveThere.has(c)) {
      if (!liveHere.has(c) && !wasThere.has(c)) back.push(culture)
    } else if (goesLive.has(c)) {
      if (wasThere.has(c)) off.push(culture)
      else keep.add(c)
    }
  }
  return {
    kept: keep.size > 0,
    keeps: (field: string) => {
      const culture = cultureOf(field)
      return !!culture && keep.has(culture.toLowerCase())
    },
    back: back.length > 0 ? back : undefined,
    off: off.length > 0 ? off : undefined,
    arrives,
  }
}

/**
 * Story 606: a change's pages with each after its parent, as a page is published only beneath
 * a published one. Deletes keep their places, and pages at one depth their order.
 */
export function parentsFirst(pages: readonly ChangeBundlePage[]): ChangeBundlePage[] {
  const staying = pages.filter((p) => p.action !== 'delete')
  const byKey = new Map(staying.map((p) => [normaliseUuid(p.key), p]))
  const depthOf = (page: ChangeBundlePage): number => {
    let n = 0
    for (let at: ChangeBundlePage | undefined = page; at?.parentKey && n <= byKey.size; n++) {
      at = byKey.get(normaliseUuid(at.parentKey))
      if (!at) break
    }
    return n
  }
  const depths = new Map(staying.map((p) => [p, depthOf(p)]))
  const sorted = [...staying].sort((a, b) => (depths.get(a) ?? 0) - (depths.get(b) ?? 0))
  let next = 0
  return pages.map((p) => (p.action === 'delete' ? p : (sorted[next++] as ChangeBundlePage)))
}

/** A group's definition, whatever its folder's casing on a disk that ignores case (story 657). */
const isGroupFile = (path: string) => path.toLowerCase().startsWith('schema/user-groups/')

/** One thing a change could not do on this site, in the words it is shown in. */
export interface ChangeConflict {
  change: string
  item: string
  says: string
  /** Story 550: a definition problem's file, the path in it, and what is wrong. */
  file?: string
  path?: string
  message?: string
  /** Story 834: the page in conflict, by its key, and the field of it. */
  page?: string
  field?: string
}

export interface StageOutcome {
  workspace: Workspace | undefined
  /** Changes this site already holds, which were skipped. */
  skipped: string[]
  conflicts: ChangeConflict[]
  /** Story 403: refused before anything was staged; `conflicts` names what it needs. */
  refused?: boolean
  /** Story 460: what is staged as it comes but should be known, such as a group this site lacks. */
  notes?: ChangeConflict[]
  /** Story 1077: the pages a change deletes and also changes the rule of, and which are for everyone since. */
  rules?: Array<{ key: string; name: string; open: boolean }>
  /** Story 462: staged, it waits for this site to run the extension version a change names. */
  waiting?: ChangeConflict[]
  /** Story 593: the merge's findings the changes answer themselves, by id. */
  accept?: string[]
  /** Story 729: refused because an open workspace here has the name it would open under. */
  nameTaken?: string
}

/** Story 1119: a change that is here and was undone here is not applied again, and this says why. */
export const undoneHereSaid = ({ key, name, undoneBy }: ChangeUndone): string => {
  const undo = undoneBy.name ?? undoneBy.id
  return `"${name ?? key}" is here already, and "${undo}" reverted it. To have it back, revert "${undo}".`
}

/** Story 729: the name a workspace opened for staged changes has: a change's own, or how many. */
export const stagedName = (changes: ReadonlyArray<Pick<ChangeBundle, 'key' | 'name'>>): string =>
  changes.length === 1 ? (changes[0]?.name ?? changes[0]?.key ?? '') : `${changes.length} changes`

export type ApplyOutcome =
  | {
      ok: true
      skipped: string[]
      changeId: string | null
      /** What it applied as it came but should be known. */
      notes?: ChangeConflict[]
      /** Story 782: the merge changed nothing here. */
      nothingToDo?: true
      /**
       * Story 695: a workflow covers it here, so it was staged and sent for approval rather
       * than merged: the workspace it waits in, and the request.
       */
      workspace?: string
      request?: { key: string; workflows: string[] } | null
      notSent?: { message: string; items: string[] }
    }
  | {
      ok: false
      skipped: string[]
      conflicts: ChangeConflict[]
      /** Where the change waits, for the conflict to be settled and merged. */
      workspace: string | null
    }

/** Puts changes into a workspace, as `createChangeTransfer`'s `stage` does. */
export interface Stages {
  stage(
    bundles: ReadonlyArray<{ change: ChangeBundle; media: CarriedMedia }>,
    principal: Principal,
    into?: Workspace,
    quiet?: boolean,
    refuseWaiting?: boolean,
    refuseTakenName?: boolean,
    linking?: boolean | 'again' | 'anew',
    keepsOpen?: boolean,
  ): Promise<StageOutcome>
}

export interface ChangeTransferOptions {
  db: Db
  /** Story 860: `db` is the transaction all of a staging is in, which lets go of these files. */
  within?: FilesHeld
  repository: DocumentRepositoryOptions
  /** The largest public file staged from a site bundle, and all of its together (story 1221). */
  maxUploadBytes?: number
  /** What this site calls itself, written into what it exports. */
  siteName: () => string
  media: MediaFileStore
  schema: () =>
    | {
        /** In the transaction `handle` is, when given. */
        snapshot(workspaceId: number, handle?: Db): Promise<void>
        build(workspace: WorkspaceScope, handle?: Db, deleting?: readonly string[]): Promise<void>
        /** Story 399: a file as Main has it now, and every file it has. */
        textNow?(key: string): Promise<string | null>
        copiedNow?(): Promise<Map<string, string>>
        /** Story 1221: Main's public files, and where the bytes of any are kept. */
        publicKeys?(): Promise<string[]>
        publicBytes?: PublicBytesFor
        /** Story 834: a file changed on two sides, both kept; undefined where they clash. */
        merged?(
          key: string,
          base: string | null,
          mine: string | null,
          theirs: string | null,
        ): Promise<{ text: string | null } | undefined>
        /** Story 493: brings the list of the site's files to the disk before it is read. */
        reconcile?(how?: { asItIs?: boolean }): Promise<boolean>
        /** Story 458: the files a workspace's merge finds in conflict, with each one's base. */
        throughLink?(key: string): boolean
        startUpCode?(): Map<string, string>
        plan?(workspaceId: number): Promise<{
          conflicts: ReadonlyArray<{ path: string; definition: boolean; base: string | null }>
          /** Story 544: what the merge finds, settings a locked site would see replaced among them. */
          items?: ReadonlyArray<{ kind: string; subject: string }>
          /** Story 655: each file the merge writes, asked of the person applying it. */
          writes?: Record<string, unknown>
          /** Story 1041: what stays in the recycle bin of the types it removes. */
          waiting?: TypeInUse[]
        }>
      }
    | undefined
  merge: () => WorkspaceMerging | undefined
  /** Story 425: whether the site takes its content only by a change, so nobody reorders here. */
  locked?: () => boolean
  /** Story 405: whether user groups are defined outside the site, so a change carrying one is refused. */
  groupsManaged?: () => boolean
  /** Story 1220: whether the host delivers the site's own code, so no change holds any. */
  codeFromHost?: () => boolean
  /** Why an import leaves the site's own code out, or undefined where it takes it. */
  codeLeftOut?: () => Promise<CodeLeftOut | undefined>
  /** Story 460: the member groups a rule here may name; by default the site's own. */
  memberGroups?: () => Promise<readonly string[]>
  /** Story 494: the site that holds the members, where another does. */
  membersHeldAt?: () => string | undefined
  /**
   * Story 598: which of these pages a workflow here decides the publishing, or unpublishing,
   * of, each with that workflow's name (story 676).
   */
  covers?: (
    keys: readonly string[],
    action: 'publish' | 'unpublish',
  ) => Promise<ReadonlyMap<string, string>>
  /** Story 462: the extensions installed here, by id; none when not given. */
  installed?: () => ReadonlyMap<string, InstalledExtension>
  /**
   * Sends a change applied as it came for approval where a workflow covers it here, or leaves it
   * for its owner to publish; undefined where it is merged as it is, on a locked site or where
   * nothing covers it and whoever applies it `publishes` it.
   */
  sendStaged?: (
    workspace: Workspace,
    principal: Principal,
    publishes?: boolean,
  ) => Promise<
    { request: { key: string; workflows: string[] } | null; notSent?: ApplyNotSent } | undefined
  >
}

type ApplyNotSent = { message: string; items: string[] }

export const fieldOf = (v: {
  alias: string
  culture: string | null
  segment: string | null
  environment?: string | null
}) => `${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}|${v.environment ?? ''}`
/** A field as a staged change names it, as a workspace's merge does: no empty environment. */
export const mergeFieldOf = (field: string) =>
  field.startsWith('@') ? field : field.replace(/\|$/, '')
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
const MEDIA_URL = /\/media\/[^"'\s?#\\]+/g
const UUID = /[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/gi

export function stateOf(doc: DocumentAggregate): ChangePageState {
  const invariant = doc.variants.find((v) => v.culture === null) ?? doc.variants[0]
  const names: Record<string, string> = {}
  for (const v of doc.variants) if (v.culture) names[v.culture] = v.name
  return {
    name: invariant?.name ?? '',
    values: doc.values.map((v) => ({
      alias: v.alias,
      culture: v.culture,
      segment: v.segment,
      ...(v.environment ? { environment: v.environment } : {}),
      value: v.value,
    })),
    ...(Object.keys(names).length > 0 ? { names } : {}),
    ...livenessOf(
      doc.variants.map((v) => ({
        culture: v.culture,
        published: v.state === 'Published' || v.state === 'PublishedPendingChanges',
      })),
    ),
    published: doc.published,
  }
}

/** Story 907: a field left unanswered when another was began as it was then, not as Main has it now. */
function keptOn(before: ChangePageState, page: WorkspacePageMerge) {
  for (const field of page.fields) {
    if (!page.kept?.includes(field.field)) continue
    const name = String(field.base ?? '')
    if (field.field === '@name') before.name = name
    else if (field.field.startsWith('@name:'))
      before.names = { ...before.names, [field.field.slice('@name:'.length)]: name }
    const { value } = field
    if (!value) continue
    const others = before.values.filter(
      (v) =>
        v.alias !== value.alias ||
        v.culture !== value.culture ||
        v.segment !== value.segment ||
        (v.environment ?? null) !== (value.environment ?? null),
    )
    before.values = field.base === null ? others : [...others, { ...value, value: field.base }]
  }
}

/**
 * Story 411: a page's place as its change recorded it, over the states read back, which
 * name where the page is now: whether it was published, and where it was moved from.
 */
function placeOn(page: ChangeBundlePage, place: { before: PagePlace; after: PagePlace }) {
  // Story 1045: deleted by itself, it left what it was in the bin with.
  if (place.before.trashed && place.after.trashed) {
    Object.assign(page, { action: 'delete', after: null, binned: true })
    return
  }
  // Story 1279: the undo of a page's restore puts it in the bin by a move there.
  if (place.after.trashed) {
    Object.assign(page, { action: 'delete', after: null })
    return
  }
  for (const [state, published] of [
    [page.before, place.before.published],
    [page.after, place.after.published],
  ] as const)
    if (state && state.published !== published) {
      state.published = published
      delete state.live
    }
  if (place.before.parentKey !== place.after.parentKey || place.before.trashed) {
    page.parentKey = place.after.parentKey
    page.beforeParentKey = place.before.parentKey
  }
  if (place.before.trashed) page.restored = true
}

/** A change of everything touched since a time. */
const EDITS_SINCE = 'edits'

/** Story 986: says where a page stood at a time, and whether that was elsewhere or otherwise live. */
function wasElsewhere(page: ChangeBundlePage, stood: StoodThen): boolean {
  if (stood.trashed) {
    page.restored = true
    page.beforeParentKey = stood.parentKey ?? null
    if (page.before) {
      page.before.published = false
      delete page.before.live
    }
    return true
  }
  const moved = stood.parentKey !== undefined && stood.parentKey !== page.parentKey
  if (moved) page.beforeParentKey = stood.parentKey
  const down = stood.published === true && page.after?.published === false
  if (down && page.before) {
    page.before.published = true
    delete page.before.live
  }
  return moved || down
}

/** Story 1048: a change's pages, each called what it is in this language, where it has a name in it. */
const calledIn = (pages: readonly ChangeBundlePage[], language?: string): ChangeBundlePage[] => {
  const called = <S extends ChangePageState | null>(state: S): S => {
    const own = Object.entries(state?.names ?? {}).find(
      ([culture]) => culture.toLowerCase() === language?.toLowerCase(),
    )
    return state && own ? { ...state, name: own[1] } : state
  }
  return pages.map((page) => ({ ...page, before: called(page.before), after: called(page.after) }))
}

const namedByLanguage = (state: ChangePageState | null | undefined) =>
  Object.keys(state?.names ?? {}).length > 0

/**
 * Every field of a page's state, values and names alike, by one key. One named in languages has no
 * single name (story 1048): which of them that is, is each site's own.
 */
export function fieldsOf(state: ChangePageState | null): Map<string, unknown> {
  const out = new Map<string, unknown>()
  if (!state) return out
  if (!namedByLanguage(state)) out.set('@name', state.name)
  for (const [culture, name] of Object.entries(state.names ?? {})) out.set(`@name:${culture}`, name)
  for (const v of state.values) out.set(fieldOf(v), v.value)
  // Story 460: who may see it, where the change touched it.
  if (state.access !== undefined)
    out.set(ACCESS_FIELD, state.access === null ? null : pageAccess(state.access))
  // Story 498: a page is drawn by its type's template; one a change carries is not read.
  return out
}

const fieldsSorted = (state: ChangePageState | null) => [...fieldsOf(state)].sort()

/** A page's content as a publish takes it: who may see it is live as it is set. */
const contentOf = (state: ChangePageState | null) =>
  JSON.stringify([...fieldsOf(state)].filter(([f]) => f !== ACCESS_FIELD).sort())
/** Whether a change left a page live as it found it, in each language it had. */
const sameLiveness = (page: ChangeBundlePage) => {
  if (!isPublished(page.kind)) return true
  const [before, after] = [liveIn(page.before), liveIn(page.after)]
  return (
    !page.draft &&
    page.before?.published === true &&
    page.after?.published === true &&
    !page.before.live &&
    !page.after.live &&
    [...before].every((c) => after.has(c))
  )
}
/** Whether a change left a page's content as it found it. */
const sameContent = (page: ChangeBundlePage) => contentOf(page.before) === contentOf(page.after)

/** What two stagings of one change each found of the fields this site changed since. Pure. */
const basesJoined = (
  before: NonNullable<StagedChange['bases']> = {},
  now: NonNullable<StagedChange['bases']>,
) => {
  const out = { ...before }
  for (const [key, fields] of Object.entries(now)) out[key] = { ...out[key], ...fields }
  return out
}

const variantsOf = (state: ChangePageState) =>
  state.names && Object.keys(state.names).length > 0
    ? Object.entries(state.names).map(([culture, name]) => ({ culture, segment: null, name }))
    : [{ culture: null, segment: null, name: state.name }]

/** A media item's state as a type here holds it, or what would be lost. Pure. */
function fitState(
  type: MediaTypeHere,
  state: ChangePageState,
): ChangePageState | { refused: string } {
  const fitted = fitMedia(
    type,
    { variants: variantsOf(state) as MediaVariant[], values: state.values },
    (v) => v.alias,
  )
  if ('refused' in fitted) return fitted
  const { names: _, live: __, ...rest } = state
  const named = fitted.variants.flatMap((v) => (v.culture ? [[v.culture, v.name] as const] : []))
  return {
    ...rest,
    name:
      fitted.variants.find((v) => v.culture === type.default)?.name ??
      fitted.variants[0]?.name ??
      state.name,
    values: fitted.values,
    ...(named.length > 0 ? { names: Object.fromEntries(named) } : {}),
  }
}

/** What a change found, where its type held more there than it can here: the default language's. Pure. */
function fitFound(type: MediaTypeHere, state: ChangePageState): ChangePageState {
  const fitted = fitState(type, state)
  if (!('refused' in fitted)) return fitted
  const shown = mediaViewOf({
    name: state.name,
    values: state.values,
    languages: mediaLanguagesOf(
      { name: state.name, names: Object.entries(state.names ?? {}), values: state.values },
      { default: type.default, leftOut: false },
    ),
  })
  const one = {
    ...state,
    name: shown.name,
    names: undefined,
    values: shown.values.map((v) => ({ ...v, culture: null })),
  }
  const again = fitState(type, one)
  return 'refused' in again ? one : again
}

/** An item held once for every language, as it is read where its type now varies by language. Pure. */
export function inItsLanguages(found: ChangePageState, now: ChangePageState): ChangePageState {
  const cultures = [...new Set(now.values.flatMap((v) => v.culture ?? []))]
  return {
    ...found,
    values: found.values.flatMap((v) =>
      v.culture === null && cultures.length > 0
        ? cultures.map((culture) => ({ ...v, culture }))
        : [v],
    ),
  }
}

/** Story 581: a change's media as the types here hold it, and each item that would lose a language. */
async function fitPages(pages: readonly ChangeBundlePage[], typeOf: MediaTypesHere) {
  const refused: Array<{ item: string; says: string }> = []
  const out: ChangeBundlePage[] = []
  for (const page of pages) {
    const type =
      page.kind === 'media'
        ? await typeOf({ key: page.contentTypeKey, alias: page.contentTypeAlias })
        : undefined
    if (!type) {
      out.push(page)
      continue
    }
    const after = page.after && fitState(type, page.after)
    if (after && 'refused' in after) {
      const label = `"${page.after?.name ?? page.key}"`
      refused.push({ item: label, says: `${label} ${after.refused}.` })
      continue
    }
    out.push({
      ...page,
      before: page.before && fitFound(type, page.before),
      after,
      // One that goes is not put in the type's languages first, so it may still be as it was.
      ...(page.action === 'delete' && page.before
        ? { foundAs: [...(page.foundAs ?? []), page.before] }
        : {}),
    })
  }
  return { pages: out, refused }
}

/** Story 460: who may see a page, as a field of its state. */
export const ACCESS_FIELD = '@access'

/** A field as a conflict names it to a person. */
const fieldSaid = (field: string) =>
  field === ACCESS_FIELD ? 'who may see it' : (field.split('|')[0] as string)

/** A media item's own setting. */
type MediaSetting = Pick<MediaItemAccess, 'readPolicy' | 'writePolicy'>

/** Media with no setting of its own: as the folder it is in. */
const FOLLOWS: MediaSetting = { readPolicy: 'inherit', writePolicy: 'inherit' }

/** A File's upload (story 450), carried beside the media files under its own key. */
const FILE_OBJECT = /files\/[0-9a-f-]{36}\/\d+\/[^"'\s?#\\]+/g
/** The media files and File uploads a page's state names, which its change carries. Pure. */
export const carriedFilesIn = (state: Pick<ChangePageState, 'values'> | null) => {
  const text = JSON.stringify(state?.values ?? [])
  return new Set([...(text.match(MEDIA_URL) ?? []), ...(text.match(FILE_OBJECT) ?? [])])
}
/** Story 659: the files a change's own items name, the only ones of its media it brings. Pure. */
export const namedByChange = (change: Pick<ChangeBundle, 'pages'>) => {
  const named = new Set(
    change.pages.flatMap((page) => [
      ...carriedFilesIn(page.after),
      ...carriedFilesIn(page.draftAfter ?? null),
    ]),
  )
  // A File's upload travels under media/ beside the media files, as its own key.
  return { has: (url: string) => named.has(url) || named.has(url.replace(/^\/media\//, '')) }
}
/** The store key a carried file is kept under: a media URL's, or a File upload's own. */
export const carriedKey = (media: MediaFileStore, url: string) =>
  isFileObjectKey(url) ? url : media.key(url)

/** Why a change cannot be exported, as the remote says it. */
export class ChangeExportRefused extends Error {
  constructor(
    readonly code: 'bundle-before-files' | 'undo-not-finished' | 'import-not-finished',
    readonly title: string,
    readonly detail: string,
  ) {
    super(title)
  }
}

/** How many pages are staged in one transaction, which keeps other editors' saves waiting. */
const PAGES_TOGETHER = 100

/** What staging says of the pages of one change. */
interface StagingSays {
  conflict(item: string, says: string): void
  moved(item: string): boolean
  differs(pageKey: string, field: string, base: unknown): void
  excused(page: ChangeBundlePage): Promise<boolean>
  accept(finding: string): void
  /** Whether the change needs another this site has not, which is what `moved` answers. */
  waits: boolean
  /** Story 834: all or nothing: a page that cannot be staged stops it, its transaction spoilt. */
  whole: boolean
  /** The change's key, for the log. */
  change: string
}

export function createChangeTransfer(options: ChangeTransferOptions) {
  const { db } = options
  const installed = () => options.installed?.() ?? new Map<string, InstalledExtension>()
  /** Story 462: the extensions owning what a change carries, at the version it was made with. */
  const namedFor = (change: Pick<ChangeBundle, 'pages' | 'files'>, at?: Date) =>
    extensionsNamed(
      db,
      installed(),
      itemsCarried(change).keys(),
      at,
      extensionsWithSettings(change),
    )
  const repo = (kind: PageKind, workspace?: number, reads?: SharedReads) =>
    new DocumentRepository(db, {
      ...options.repository,
      ...(workspace === undefined ? {} : { workspace }),
      ...(reads ? { reads } : {}),
    }).ofKind(kind as ContentKind)

  /** What a job is about to read of many pages, so each is read with the rest (story 607). */
  const expecting = (
    keys: Iterable<string>,
    events: Iterable<number | null> = [],
  ): SharedReads & { pages: ReadAhead } => {
    const pages = new ReadAhead()
    pages.expect('key', [...keys].map(normaliseUuid))
    pages.expect('event', events)
    return { pages }
  }

  async function stateAt(kind: PageKind, eventId: number | null, reads?: SharedReads) {
    if (eventId === null) return null
    const found = await repo(kind, undefined, reads).atVersion(String(eventId))
    if (!found) return null
    return found.document
  }

  /**
   * Story 1045: which of a change's items were in the bin once it was done: as they are now,
   * or as the first thing since to take each one, or what it is in, into the bin or out found it.
   */
  async function binnedAfter(
    change: { startedAt: Date; finishedAt: Date | null },
    keys: readonly string[],
  ): Promise<Set<string>> {
    const { nodes } = repo('document')
    const items = await nodes.byKeys([...keys])
    const above = new Map<string, string[]>()
    const ids = new Set(items.flatMap((node) => node.path.split(',').map(Number)))
    const keyOf = new Map<number, string>()
    for (const some of inChunks(ids))
      for (const node of await nodes.byIds(some)) keyOf.set(node.id, normaliseUuid(node.key))
    for (const node of items)
      above.set(
        normaliseUuid(node.key),
        node.path
          .split(',')
          .flatMap((id) => (Number(id) === node.id ? [] : (keyOf.get(Number(id)) ?? []))),
      )
    const first = new Map<string, { at: Date; was: boolean }>()
    const found = (key: string, at: Date, was: boolean) => {
      const known = first.get(key)
      if (!known || at < known.at) first.set(key, { at, was })
    }
    const changes = new ChangeRepository(db)
    const started = DbDate.toDb(change.startedAt) as never
    for (const some of inChunks(new Set([...above.keys(), ...[...above.values()].flat()]))) {
      for (const row of await db.q
        .selectFrom('content_transfer_change as c')
        .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
        .select(['c.node_key', 'c.action', 'r.started_at'])
        .where('c.node_key', 'in', some)
        .where('c.action', 'in', ['recycle', 'unrecycle'])
        .where('r.started_at', '>', started)
        .execute())
        found(
          normaliseUuid(String(row.node_key)),
          DbDate.fromDb(row.started_at as never) as Date,
          row.action === 'unrecycle',
        )
      const moved = await db.q
        .selectFrom('change_item as i')
        .innerJoin('content_transfer_run as r', 'r.id', 'i.run_id')
        .select(['i.path', 'i.run_id', 'r.started_at'])
        .where(
          'i.path',
          'in',
          some.map((key) => `${PLACE_PREFIX}${key}`),
        )
        .where('r.started_at', '>', started)
        .execute()
      for (const row of moved)
        for (const item of await changes.versions(String(row.path))) {
          if (item.changeId !== String(row.run_id) || !item.before || !item.after) continue
          const [before, after] = [item.before, item.after].map((t) => JSON.parse(t) as PagePlace)
          const was = before?.trashed === true
          if (was !== (after?.trashed === true))
            found(
              normaliseUuid(item.path.slice(PLACE_PREFIX.length)),
              DbDate.fromDb(row.started_at as never) as Date,
              was,
            )
        }
      for (const row of await db.q
        .selectFrom('audit_entry')
        .select(['entity_key', 'action', 'occurred_at'])
        .where('entity_key', 'in', some)
        .where('action', 'in', ['Trash', 'Restore'])
        .where('occurred_at', '>', DbDate.toDb(change.finishedAt ?? change.startedAt) as never)
        .where((eb) =>
          eb.or([eb('detail', 'is', null), eb('detail', 'not like', 'In the workspace "%')]),
        )
        .execute())
        found(
          normaliseUuid(String(row.entity_key)),
          DbDate.fromDb(row.occurred_at as never) as Date,
          row.action === 'Restore',
        )
    }
    return new Set(
      items.flatMap((node) => {
        const key = normaliseUuid(node.key)
        const [since] = (above.get(key) ?? [])
          .flatMap((each) => first.get(each) ?? [])
          .sort((a, b) => a.at.getTime() - b.at.getTime())
        return ((first.get(key) ?? since)?.was ?? node.trashed) ? [key] : []
      }),
    )
  }

  /** The change that left a page as this one found it: the one whose event it started from. */
  async function lastChangeOfNode(
    nodeKey: string,
    from: number | null,
    self: string,
    pages: ReadAhead,
  ): Promise<string | null> {
    if (from === null) return null
    const rows = await pages.one('key', 'changes', normaliseUuid(nodeKey), async (keys) =>
      grouped(
        await db.q
          .selectFrom('content_transfer_change as c')
          .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
          .select(['r.change_key', 'c.event_id', 'c.node_key'])
          .where('c.node_key', 'in', keys)
          .where('r.status', '=', 'applied')
          .where('c.event_id', 'is not', null)
          .orderBy('c.event_id', 'desc')
          .execute(),
        (row) => normaliseUuid(String(row.node_key)),
      ),
    )
    const earlier = rows?.find((r) => Number(r.event_id) <= from && String(r.change_key) !== self)
    return earlier?.change_key ? String(earlier.change_key) : null
  }

  /** Story 782: which of these events published their page, with the languages each published. */
  async function publishedAt(events: readonly number[]) {
    const out = new Map<number, NonNullable<ChangeBundlePage['publishes']>>()
    for (const some of inChunks(new Set(events))) {
      const rows = await db.q
        .selectFrom('content_version as v')
        .leftJoin('content_version_language as vl', 'vl.version_id', 'v.id')
        .leftJoin('language as l', 'l.id', 'vl.language_id')
        .select(['v.id', 'l.iso_code'])
        .where('v.id', 'in', some)
        .where('v.kind', '=', 'publish')
        .orderBy('l.id')
        .execute()
      for (const row of rows) {
        const cultures = out.get(Number(row.id))?.cultures ?? []
        if (row.iso_code) cultures.push(String(row.iso_code))
        out.set(Number(row.id), { cultures: cultures.length > 0 ? cultures : null })
      }
    }
    return out
  }

  /**
   * Story 1076: a page as it was live beside its draft: what every language shares as it was last
   * published, and each language at the version it served. One not live is as in the draft.
   */
  async function liveBeside(
    kind: PageKind,
    draft: ChangePageState,
    { published, served }: PageMarkers,
    reads: SharedReads,
  ): Promise<ChangePageState> {
    const at = async (event: number) => {
      const doc = await stateAt(kind, event, reads)
      return doc && stateOf(doc)
    }
    const whole = published === undefined ? null : await at(published)
    if (!whole) return draft
    if (!namedByLanguage(draft)) return { ...draft, name: whole.name, values: whole.values }
    const names = { ...draft.names }
    let values = [
      ...whole.values.filter((v) => !v.culture),
      ...draft.values.filter((v) => v.culture),
    ]
    for (const { culture, eventId } of served) {
      if (!culture || eventId === null) continue
      const own = await at(eventId)
      if (!own) continue
      names[culture] = own.names?.[culture] ?? names[culture] ?? own.name
      values = [
        ...values.filter((v) => v.culture !== culture),
        ...own.values.filter((v) => v.culture === culture),
      ]
    }
    return { ...draft, names, values }
  }

  /** Story 1075: another way a page may be where this change is taken, if it is one. */
  const foundToo = (page: ChangeBundlePage, state: ChangePageState) => {
    if (![page.before, ...(page.foundAs ?? [])].some((s) => contentOf(s) === contentOf(state)))
      page.foundAs = [...(page.foundAs ?? []), state]
  }

  /**
   * Story 1075: how each language of an item stood live at one of its versions, read from what was
   * published up to it. One taken down by then is among them, as no version says so. All are read
   * at once, when the first is asked for.
   */
  function standings(keys: readonly string[]) {
    const read = async () => {
      const out = new Map<
        string,
        Array<{ event: number; served: Omit<ServedLanguage, 'eventId'> }>
      >()
      for (const some of inChunks(new Set(keys.map(normaliseUuid)))) {
        const rows = await db.q
          .selectFrom('content_version as v')
          .innerJoin('node as n', 'n.id', 'v.node_id')
          .leftJoin('content_version_language as vl', 'vl.version_id', 'v.id')
          .leftJoin('language as l', 'l.id', 'vl.language_id')
          .select(['v.id', 'n.unique_id', 'l.id as language', 'l.iso_code'])
          .where('n.unique_id', 'in', some)
          .where('v.workspace_id', 'is', null)
          .where('v.kind', '=', 'publish')
          .orderBy('v.id')
          .execute()
        for (const row of rows) {
          const key = normaliseUuid(String(row.unique_id))
          const culture = row.iso_code === null ? null : String(row.iso_code)
          const languageId = row.language === null ? null : Number(row.language)
          const own = out.get(key) ?? []
          own.push({ event: Number(row.id), served: { languageId, culture } })
          out.set(key, own)
        }
      }
      return out
    }
    let all: ReturnType<typeof read> | undefined
    return async (key: string, version: number): Promise<PageMarkers> => {
      all ??= read()
      const served = new Map<string | null, ServedLanguage>()
      let published: number | undefined
      for (const each of (await all).get(normaliseUuid(key)) ?? []) {
        if (each.event > version) break
        published = each.event
        served.set(each.served.culture, { ...each.served, eventId: each.event })
      }
      return { head: version, published, served: [...served.values()] }
    }
  }

  /**
   * Story 1075: the drafts another site may have been left with: each that a change found or left
   * here since the item was last published, as a copy of the site may have been made at any.
   */
  function draftsLeft(keys: readonly string[], standingAt: StandingAt) {
    let all: Promise<Map<string, number[]>> | undefined
    return async (
      page: ChangeBundlePage,
      version: number | null,
      reads: SharedReads,
    ): Promise<void> => {
      if (!page.foundAs || version === null) return
      all ??= new TransferRunRepository(db).versionsLeft(keys)
      const { published = 0 } = await standingAt(page.key, version)
      const since = ((await all).get(page.key) ?? []).filter((v) => v > published && v < version)
      for (const each of since.slice(-DRAFTS_NAMED)) {
        const draft = await stateAt(page.kind, each, reads)
        if (draft) foundToo(page, stateOf(draft))
      }
    }
  }
  type StandingAt = ReturnType<typeof standings>

  /**
   * Story 1075: how a site that was never sent this item's draft has it: as it was live beside the
   * draft or, for one that is down, as it was last published before that.
   */
  async function leftBeside(
    page: ChangeBundlePage,
    draft: ChangePageState,
    stands: PageMarkers,
    standingAt: StandingAt,
    reads: SharedReads,
  ): Promise<void> {
    const down = stands.published === undefined && stands.head !== undefined
    const served = down ? await standingAt(page.key, stands.head as number) : stands
    foundToo(page, await liveBeside(page.kind, draft, served, reads))
  }

  /**
   * Story 1076: what a change did to what is live, on a page read back at its two versions. Where
   * something went live, the page goes as it was live before and after, whatever draft there was.
   */
  async function liveOf(
    page: ChangeBundlePage,
    row: TransferChange,
    kind: PageKind,
    then: PageMarkers | undefined,
    {
      undoes,
      isPublish,
      standingAt,
    }: {
      undoes: boolean
      isPublish: (event: number) => boolean
      standingAt: StandingAt
    },
    reads: SharedReads,
  ): Promise<void> {
    const now = then ?? (await repo(kind, undefined, reads).eventMarkers(row.nodeKey))
    if (!page.after || !now) return
    const found = foundServed(row)
    const went = wentLive(found, now)
    const isLive = now.served.some((s) => s.eventId !== null)
    const published =
      row.eventId !== null && row.eventId !== row.beforeEventId && isPublish(row.eventId)
    // Published by it and down now, by nothing recorded: that is no doing of this change.
    if (!isLive && !then && published) return
    if (page.before) servedAs(page.before, found)
    servedAs(page.after, now)
    if (!isLive) return
    if (went.length === 0) {
      if (now.published !== undefined && now.published < Number(row.eventId)) page.draft = true
      return
    }
    const cultures = went.flatMap((s) => s.culture ?? [])
    page.publishes = { cultures: cultures.length > 0 ? cultures : null }
    if (page.before?.published) {
      const drafted = page.before
      page.before = await liveBeside(kind, drafted, found, reads)
      foundToo(page, drafted)
    } else if (page.before) await leftBeside(page, page.before, found, standingAt, reads)
    const draft = page.after
    page.after = await liveBeside(kind, draft, now, reads)
    if (contentOf(draft) === contentOf(page.after)) return
    page.newerDraft = true
    if (undoes) page.draftAfter = draft
  }

  /** The changes that made the pages and media a state refers to. */
  async function madeBy(states: ReadonlyArray<ChangePageState | null>, self: string) {
    const keys = new Set<string>()
    for (const state of states)
      for (const m of JSON.stringify(state?.values ?? []).match(UUID) ?? [])
        keys.add(normaliseUuid(m))
    const out = new Set<string>()
    for (const some of inChunks(keys))
      for (const row of await db.q
        .selectFrom('content_transfer_change as c')
        .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
        .select('r.change_key')
        .distinct()
        .where('c.node_key', 'in', some)
        .where('c.action', '=', 'create')
        .where('r.status', '=', 'applied')
        .execute())
        out.add(String(row.change_key ?? ''))
    return [...out].filter((k) => k && k !== self)
  }

  async function mediaBytes(
    urls: Iterable<string>,
    workspaceKey?: string,
  ): Promise<Map<string, Uint8Array>> {
    const out = new Map<string, Uint8Array>()
    for (const url of urls) {
      const key = carriedKey(options.media, url)
      // A file a staged change brought waits with its workspace until the merge (story 659).
      const file = key
        ? ((workspaceKey ? await openStaged(options.media.store, workspaceKey, key) : undefined) ??
          (await options.media.store.get(key)))
        : undefined
      if (file) out.set(url, new Uint8Array(await file.bytes()))
    }
    return out
  }

  /** Story 616: the folders above what a change makes or changes, outermost first. */
  async function foldersAbove(
    pages: readonly ChangeBundlePage[],
    restored: readonly ChangeFolder[] = [],
  ): Promise<ChangeFolder[]> {
    const out = new Map<string, ChangeFolder>()
    const { nodes } = repo('document')
    for (const kind of ['element', 'blueprint'] as const) {
      const parents = new Set([
        ...pages.flatMap((p) =>
          p.kind === kind && p.action !== 'delete' && p.parentKey
            ? [normaliseUuid(p.parentKey)]
            : [],
        ),
        ...restored.flatMap((folder) => (folder.kind === kind ? [folder.key] : [])),
      ])
      for (const key of parents) {
        if (out.has(key)) continue
        const parent = await nodes.byKey(key)
        if (!parent) continue
        const chain = [...(await nodes.ancestors(key)), parent]
        for (const [n, node] of chain.entries()) {
          if (node.objectType !== FOLDER_TYPES[kind]) continue
          out.set(normaliseUuid(node.key), {
            key: normaliseUuid(node.key),
            kind,
            name: node.text ?? '',
            parentKey: n > 0 ? normaliseUuid((chain[n - 1] as NodeRow).key) : null,
          })
        }
      }
    }
    return [...out.values()]
  }

  /**
   * Story 1083: the folders above what an open workspace makes or changes, those its publish will
   * make among them, with each item in the one it will be put in: nothing on the site has them yet.
   */
  async function foldersFiled(
    workspace: Workspace,
    pages: readonly ChangeBundlePage[],
  ): Promise<ChangeFolder[]> {
    const { nodes } = repo('document')
    const made = new Map<string, ChangeFolder>()
    for (const item of (workspace.stagedChanges ?? []).flatMap((c) => c.filed ?? [])) {
      const page = pages.find((p) => p.key === normaliseUuid(item.key))
      if (!page?.after || !same(page.parentKey, item.from)) continue
      let into: string | null = null
      for (const folder of item.folders) {
        const key = normaliseUuid(folder.key)
        const here = await nodes.byKey(key)
        if (folder.here && (!here || here.trashed)) continue
        if (here?.trashed) break
        if (!here && !made.has(key))
          made.set(key, { key, kind: item.kind, name: folder.name, parentKey: into })
        into = key
      }
      if (into !== null) page.parentKey = into
    }
    const above = await foldersAbove([
      ...pages,
      ...[...made.values()].map(
        ({ kind, parentKey }) => ({ kind, parentKey, action: 'update' }) as ChangeBundlePage,
      ),
    ])
    return [...above, ...made.values()]
  }

  function bundleOf(input: {
    key: string
    name: string | null
    kind: string
    covered?: CoveredPages
    approvals?: ChangeApproval[]
    madeBy: string | null
    createdAt: Date
    depends: Iterable<string>
    files: ChangeBundleFile[]
    pages: ChangeBundlePage[]
    orders?: ChangeOrder[]
    includes?: readonly string[]
    /** Story 462: absent only for a site bundle, which names none. */
    extensions?: ChangeExtension[]
    leftOut?: readonly string[]
    places?: true
    openPages?: ReadonlyArray<{ key: string; name: string }>
    folders?: ChangeFolder[]
    foldersMoved?: FoldersMoved
    rules?: ChangeRule[]
  }): ChangeBundle {
    const added = new Set<string>()
    for (const page of input.pages) {
      // Story 1015: one out of the bin is made again where it was deleted, so its files go with it.
      const before = page.restored ? new Set<string>() : carriedFilesIn(page.before)
      for (const url of carriedFilesIn(page.after)) if (!before.has(url)) added.add(url)
      // Story 1076: a draft here may never have been sent, whatever `before` names.
      for (const url of carriedFilesIn(page.draftAfter ?? null)) added.add(url)
    }
    return withoutSetInMain({
      key: normaliseUuid(input.key),
      name: input.name,
      kind: input.kind,
      ...(input.covered ? { covered: input.covered } : {}),
      ...(input.approvals ? { approvals: input.approvals } : {}),
      madeBy: input.madeBy,
      createdAt: input.createdAt.toISOString(),
      source: options.siteName(),
      depends: [...new Set(input.depends)].filter((k) => k !== input.key).sort(),
      ...(input.includes && input.includes.length > 0
        ? { includes: [...new Set(input.includes)].sort() }
        : {}),
      ...(input.extensions ? { extensions: input.extensions } : {}),
      ...(input.leftOut && input.leftOut.length > 0 ? { leftOut: [...input.leftOut] } : {}),
      ...(input.places ? { places: input.places } : {}),
      ...(input.openPages && input.openPages.length > 0 ? { openPages: [...input.openPages] } : {}),
      ...(input.folders && input.folders.length > 0 ? { folders: input.folders } : {}),
      ...(input.foldersMoved?.foldersBinned.length
        ? { foldersBinned: input.foldersMoved.foldersBinned }
        : {}),
      ...(input.foldersMoved?.foldersRestored.length
        ? { foldersRestored: input.foldersMoved.foldersRestored }
        : {}),
      ...(input.foldersMoved?.foldersMade?.length
        ? { foldersMade: input.foldersMoved.foldersMade }
        : {}),
      files: input.files,
      pages: input.pages,
      media: [...added].sort(),
      ...(input.orders && input.orders.length > 0 ? { orders: input.orders } : {}),
      ...(input.rules && input.rules.length > 0 ? { rules: input.rules } : {}),
    })
  }

  /** Story 1077: the rules a change set on pages it doesn't leave standing. */
  const rulesOfGone = (
    pages: readonly ChangeBundlePage[],
    rules: Iterable<ChangeRule>,
  ): ChangeRule[] => {
    const left = new Set(pages.flatMap((p) => (p.after ? [normaliseUuid(p.key)] : [])))
    return [...rules].filter((r) => !left.has(r.page) && !same(r.before, r.after))
  }

  /**
   * Story 1077: who may see each page a change doesn't say it of, for a site that has to make it: as
   * it is now, or as `recorded` has it. One it made or restored has it as its own, as a copy is given
   * its rule unrecorded; not in a linked workspace, which compares what each end changed.
   */
  async function rulesFrom(
    pages: readonly ChangeBundlePage[],
    recorded: () => Promise<ReadonlyMap<string, string | null>>,
    linked = false,
  ): Promise<void> {
    const unsaid = pages.filter(
      (page) =>
        (page.kind === 'document' || page.kind === 'blueprint') &&
        page.after?.access === undefined &&
        page.after,
    )
    if (unsaid.length === 0) return
    const now = await new PublicAccessRepository(db).rulesOf(unsaid.map((page) => page.key))
    const since = await recorded()
    for (const page of unsaid) {
      const found = since.get(page.key)
      const rule =
        found === undefined ? now.get(page.key) : (JSON.parse(found ?? 'null') as PageAccess | null)
      page.rule = rule ?? null
      if (rule && page.after && !linked && (page.action === 'create' || page.restored))
        page.after.access = rule
    }
  }

  /** Who may see and change each media item a change leaves, as `settings` has it. */
  async function mediaAccessFrom(
    pages: readonly ChangeBundlePage[],
    settings: (keys: readonly string[]) => Promise<ReadonlyMap<string, MediaSetting>>,
  ): Promise<void> {
    const media = pages.filter((page) => page.kind === 'media' && page.after)
    if (media.length === 0) return
    const found = await settings(media.map((page) => page.key))
    for (const page of media) {
      const setting = found.get(page.key)
      if (!setting) continue
      page.mediaAccess = { readPolicy: setting.readPolicy, writePolicy: setting.writePolicy }
    }
  }

  /** The settings of Main's media, by key. */
  async function mediaSettings(keys: readonly string[]): Promise<Map<string, MediaSetting>> {
    const nodes = await repo('media').nodes.byKeys(keys)
    const held = await new MediaAccessRepository(db).itemsAccess(nodes.map((node) => node.id))
    return new Map(
      nodes.flatMap((node) => {
        const setting = held.get(node.id)
        return setting ? [[normaliseUuid(node.key), setting] as const] : []
      }),
    )
  }

  /** The same as a change left them: as the first change to one since then found it. */
  async function mediaSettingsAfter(change: string, keys: readonly string[]) {
    const out = await mediaSettings(keys)
    const since = await new ChangeRepository(db).fileSince(SETTINGS_MEDIA_ACCESS_FILE, change)
    const settled = new Set<string>()
    for (const { before, after } of since) {
      const [was, is] = [mediaPoliciesIn(before), mediaPoliciesIn(after)]
      for (const key of out.keys()) {
        const [a, b] = [was.get(key) ?? FOLLOWS, is.get(key) ?? FOLLOWS]
        if (settled.has(key) || same(a, b)) continue
        out.set(key, a)
        settled.add(key)
      }
    }
    return out
  }

  const pageOf = (
    key: string,
    kind: PageKind,
    action: ChangeBundlePage['action'],
    shape: DocumentAggregate,
    before: DocumentAggregate | null,
    after: DocumentAggregate | null,
    lastChange: string | null,
  ): ChangeBundlePage => {
    return {
      key: normaliseUuid(key),
      kind,
      action,
      parentKey: shape.parentKey,
      ...(before && after && before.parentKey !== after.parentKey
        ? { beforeParentKey: before.parentKey }
        : {}),
      contentTypeKey: shape.contentTypeKey,
      contentTypeAlias: shape.contentTypeAlias,
      before: before ? stateOf(before) : null,
      after: after ? stateOf(after) : null,
      lastChange,
      ...(after?.isTrashed ? { binned: true as const } : {}),
    }
  }

  /**
   * Story 598: which of a change's pages a workflow covers here, by what it covers. Story 676:
   * for a change workflows let through, only the pages those workflows cover.
   */
  async function coveredIn(
    pages: readonly ChangeBundlePage[],
    approvals?: readonly ChangeApproval[],
  ): Promise<CoveredPages> {
    const keys = pages.filter((p) => p.kind === 'document').map((p) => normaliseUuid(p.key))
    const through = approvals?.length ? new Set(approvals.map((a) => a.workflow)) : undefined
    const of = async (action: 'publish' | 'unpublish') => {
      const covered = await options.covers?.(keys, action)
      if (!covered) return []
      return keys.filter((key) => {
        const workflow = covered.get(key)
        return workflow !== undefined && (!through || through.has(workflow))
      })
    }
    return { publish: await of('publish'), unpublish: await of('unpublish') }
  }

  /** A change made here, as a bundle with the media it carries. */
  async function exportChange(id: string) {
    await options.schema()?.reconcile?.({ asItIs: true })
    const changes = new ChangeRepository(db)
    const change = await changes.byId(id)
    if (!change) return undefined
    // Story 1082: its files are filed under it last.
    if ((await revertsToFinish(db)).some(({ run }) => run === change.id))
      throw new ChangeExportRefused(
        'undo-not-finished',
        'This revert is still being finished, so it cannot be moved yet',
        'Its content is back, but some files are still missing. Try again in a minute.',
      )
    const unlisted =
      (change.kind === 'bundle' || change.kind === 'replace') &&
      !(await new SiteFileRepository(db).treeOf(change.id))
    if (unlisted && (await isToFinish(db, change.id)))
      throw new ChangeExportRefused(
        'import-not-finished',
        'This import is still being finished, so it cannot be moved yet',
        'Its content is in, but some files are still missing. Try again in a minute.',
      )
    // Story 492: a bundle applied before the site's files were listed recorded none of its own.
    if (unlisted)
      throw new ChangeExportRefused(
        'bundle-before-files',
        'This change was applied from a site file before the files it wrote were recorded, so it cannot be moved as a change',
        'Its pages are recorded and its templates, definitions and stylesheets are not. Move the site file it came from instead, or stage the whole site as a change (`crombolo changes stage`).',
      )
    const files: ChangeBundleFile[] = []
    const items = await changes.itemsOf(change.id, { pages: true })
    const removed = new Map(
      items
        .filter((i) => i.path.startsWith(REMOVED_PAGE_PREFIX) && i.before)
        .map((i) => [
          normaliseUuid(i.path.slice(REMOVED_PAGE_PREFIX.length)),
          JSON.parse(i.before as string),
        ]),
    ) as Map<string, RemovedItem>
    // Story 460: who may see each page, before and after the change.
    const rules = new Map(
      items
        .filter((i) => i.path.startsWith(ACCESS_PREFIX))
        .map((i) => [
          normaliseUuid(i.path.slice(ACCESS_PREFIX.length)),
          {
            before: JSON.parse(i.before ?? 'null') as PageAccess | null,
            after: JSON.parse(i.after ?? 'null') as PageAccess | null,
          },
        ]),
    )
    // Story 411: where each page stood before and after, and the orders it set.
    const places = new Map<string, { before: PagePlace; after: PagePlace }>()
    for (const i of items) {
      if (!i.path.startsWith(PLACE_PREFIX) || !i.before || !i.after) continue
      const key = normaliseUuid(i.path.slice(PLACE_PREFIX.length))
      const before = JSON.parse(i.before) as PagePlace
      // Story 1043: before 0.117.0, one taken down and moved was kept twice, first as it came down.
      const down = places.get(key)?.before.published === true
      places.set(key, {
        before: down ? { ...before, published: true } : before,
        after: JSON.parse(i.after) as PagePlace,
      })
    }
    // Story 425: the order each parent's children stood in when it made or moved a page there.
    const siblings = new Map(
      items
        .filter((i) => i.path.startsWith(SIBLINGS_PREFIX) && i.after)
        .map((i) => [
          i.path.slice(SIBLINGS_PREFIX.length),
          JSON.parse(i.after as string) as string[],
        ]),
    )
    const orders: ChangeOrder[] = items
      .filter((i) => i.path.startsWith(ORDER_PREFIX) && i.before && i.after)
      .map((i) => {
        const parent = i.path.slice(ORDER_PREFIX.length)
        return {
          parentKey: parent === 'root' ? null : parent,
          keys: JSON.parse(i.after as string) as string[],
          before: JSON.parse(i.before as string) as string[],
        }
      })
    const leftOut = items
      .filter((i) => i.path.startsWith(LEFT_OUT_PREFIX) && stayedIn(i) === undefined)
      .map((i) => i.path.slice(LEFT_OUT_PREFIX.length))
      .sort()
    const ofFiles = items.filter((i) => !OF_PAGES.some((prefix) => i.path.startsWith(prefix)))
    const earlier = await changes.changeBefore(
      ofFiles.map((i) => i.path),
      change.id,
    )
    for (const item of ofFiles)
      files.push({
        path: item.path,
        kind: item.kind,
        class: item.class,
        before: item.before,
        after: item.after,
        lastChange: earlier.get(item.path) ?? null,
      })
    const pages: ChangeBundlePage[] = []
    const depends: string[] = []
    const recorded = await new TransferRunRepository(db).changes(change.id)
    const came = broughtAlong(recorded, places)
    const versions = await changes.newestVersions(
      came.map((one) => one.key),
      change.finishedAt,
    )
    const rows = withAlong(recorded, came, versions)
    const along = new Set(came.map((one) => one.key))
    const reads = expecting(
      rows.map((row) => row.nodeKey),
      rows.flatMap((row) => [row.beforeEventId, row.beforePublishedEventId, row.eventId]),
    )
    const standingAt = standings(rows.map((row) => row.nodeKey))
    const published = await publishedAt(rows.flatMap((row) => row.eventId ?? []))
    const draftLeft = draftsLeft(
      rows.map((row) => row.nodeKey),
      standingAt,
    )
    const how = {
      undoes: change.revertsId !== null,
      isPublish: (event: number) => published.has(event),
      standingAt,
    }
    const after = await new TransferRunRepository(db).standingAfter(recorded)
    const binnedAt = await new TransferRunRepository(db).binnedAt(
      rows.map((row) => ({ key: row.nodeKey, event: row.beforeEventId ?? row.eventId ?? 0 })),
    )
    const reverts =
      change.revertsId !== null ||
      (await new ChangeSourceRepository(db).undos([change])).get(change.id)?.undoes !== undefined
    const inBin = await binnedAfter(
      change,
      rows.flatMap((row) =>
        row.action === 'update' || (row.action === 'create' && reverts) ? [row.nodeKey] : [],
      ),
    )
    for (const row of rows) {
      if (!isPageKind(row.kind)) continue
      const before =
        (await stateAt(row.kind, row.beforeEventId, reads)) ??
        removed.get(normaliseUuid(row.nodeKey)) ??
        null
      const left = row.action === 'recycle' ? null : await stateAt(row.kind, row.eventId, reads)
      const shape = left ?? before
      if (!shape) {
        leftOut.push(await unreadable(row.nodeKey))
        continue
      }
      const action =
        row.action === 'create' ? 'create' : row.action === 'recycle' ? 'delete' : 'update'
      const page = pageOf(
        row.nodeKey,
        row.kind,
        action,
        shape,
        before,
        left,
        await lastChangeOfNode(row.nodeKey, row.beforeEventId, change.key, reads.pages),
      )
      page.binned = inBin.has(page.key) || undefined
      if (page.before && (page.binned || row.action === 'unrecycle')) {
        const stood = binnedAt.get(row.nodeKey)
        const binned = stood && (await stateAt(row.kind, stood.head ?? null, reads))
        if (binned)
          for (const state of [
            stateOf(binned),
            await liveBeside(row.kind, stateOf(binned), stood, reads),
          ])
            foundToo(page, state)
      }
      if (page.before && row.action === 'recycle' && isPublished(row.kind)) {
        const gone = removed.get(normaliseUuid(row.nodeKey))
        const kept = gone?.live ?? (gone?.wasLive && { ...gone, ...gone.wasLive })
        if (kept) foundToo(page, stateOf(kept))
        else await leftBeside(page, page.before, foundServed(row), standingAt, reads)
        for (const draft of gone?.drafts ?? [])
          foundToo(page, stateOf({ ...gone, ...draft } as RemovedItem))
      }
      if (along.has(page.key)) {
        for (const state of [page.before, page.after]) if (state) servedAs(state, { served: [] })
      } else if (isPublished(row.kind)) {
        await liveOf(page, row, row.kind, after.get(row.id), how, reads)
        await draftLeft(page, row.beforeEventId, reads)
      }
      const rule = rules.get(normaliseUuid(row.nodeKey))
      if (rule) {
        if (page.before) page.before.access = rule.before
        if (page.after) page.after.access = rule.after
      }
      const place = places.get(normaliseUuid(row.nodeKey))
      if (place) {
        placeOn(page, place)
        // A workspace that publishes a page too records its place once that is live.
        if (page.before && row.servedBefore) servedAs(page.before, foundServed(row))
      }
      if (row.action === 'unrecycle') page.restored = true
      if (isOrdered(page.kind) && (action === 'create' || page.beforeParentKey !== undefined)) {
        const among = siblings.get(orderedUnder(page.kind, page.parentKey) ?? 'root')
        if (among) page.siblings = among
      }
      pages.push(page)
      if (page.lastChange && page.action !== 'create') depends.push(page.lastChange)
    }
    await rulesFrom(pages, () => changes.rulesRecorded({ change: change.id }))
    await mediaAccessFrom(pages, (keys) => mediaSettingsAfter(change.id, keys))
    depends.push(
      ...(await madeBy(
        pages.flatMap((page) => [page.after, page.draftAfter ?? null]),
        change.key,
      )),
    )
    for (const f of files) if (f.lastChange && !setInMainAlone(f.path)) depends.push(f.lastChange)
    const moved = await foldersMoved(db, rows, removed, places)
    const bundle = bundleOf({
      key: change.key,
      name: change.name,
      kind: change.kind,
      covered: await coveredIn(pages, change.approvals),
      ...(change.approvals?.length ? { approvals: change.approvals } : {}),
      madeBy: change.madeBy,
      createdAt: change.startedAt,
      depends: await changes.asNeeded(depends),
      files,
      pages,
      orders,
      // Story 458: the changes its run applied besides itself, which it carries.
      includes: await changes.includedIn(change.id, change.key),
      extensions: await namedFor({ pages, files }, change.startedAt),
      leftOut,
      openPages: await openPagesOf(db, change),
      folders: await foldersAbove(pages, moved.foldersRestored),
      foldersMoved: moved,
      rules: rulesOfGone(
        pages,
        [...rules].map(([page, rule]) => ({ page, ...rule })),
      ),
    })
    return { change: bundle, media: await mediaBytes(bundle.media) }
  }

  /** Story 927: a `schema.ts` read at Main's version, here and in every bundle that comes. */
  const atVersion = () => atMainsVersion(options.schema()?.textNow)

  /**
   * Story 793: what a workspace publishes over a draft Main has goes from what is live, which another
   * site has. Story 1075: in the languages it publishes, and with the draft as `foundAs`.
   */
  async function fromLive(
    page: ChangeBundlePage,
    began: number | null,
    cultures: readonly string[] | null,
    standingAt: StandingAt,
    reads: SharedReads,
  ): Promise<void> {
    const stands = await repo(page.kind, undefined, reads).eventMarkers(page.key)
    const draft = page.before
    if (!draft || !stands || began === null) return
    if (!stands.published)
      return leftBeside(page, draft, { ...stands, head: began }, standingAt, reads)
    if (stands.published > began) return
    if (stands.served.some((s) => (s.eventId ?? 0) > began)) return
    const goes = (culture: string | null) => !culture || !cultures || cultures.includes(culture)
    const live = await liveBeside(page.kind, draft, stands, reads)
    page.before = {
      ...draft,
      name: live.name,
      ...(draft.names
        ? {
            names: Object.fromEntries(
              Object.entries(draft.names).map(([culture, name]) => [
                culture,
                goes(culture) ? (live.names?.[culture] ?? name) : name,
              ]),
            ),
          }
        : {}),
      values: [
        ...live.values.filter((v) => goes(v.culture)),
        ...draft.values.filter((v) => !goes(v.culture)),
      ],
    }
    foundToo(page, draft)
  }

  /** An item whose state can't be read, as it is named among what a change leaves out (story 1279). */
  const unreadable = async (key: string): Promise<string> =>
    JSON.stringify((await repo('document').nodes.byKey(key))?.text ?? key)

  /** An open workspace, as the change its merge will be: it keeps the workspace's key. */
  async function exportWorkspace(workspace: Workspace, linked = false, withMedia = true) {
    const held = (await new WorkspaceFileRepository(db).changes(workspace.id)).filter(
      (c) => !isWorkflowKey(c.path),
    )
    const files: ChangeBundleFile[] = (await atVersion()).files(
      held.map((c) => ({
        path: c.path,
        kind: c.path.startsWith('schema/') ? 'definition' : 'file',
        class: c.class ?? 'none',
        before: c.base,
        after: c.now,
        lastChange: null,
      })),
    )
    const leftOut: string[] = []
    const pages: ChangeBundlePage[] = []
    const made = (
      await Promise.all(PAGE_KINDS.map((kind) => repo(kind, workspace.id).workspaceMergePages()))
    ).flat()
    const pendings = await new WorkspaceRepository(db).pending(workspace.id)
    const goesLive = new Map(
      planWorkspaceMerge(made, pendings, new Map()).pages.flatMap((p) =>
        p.publish ? [[p.page.key, p.publish] as const] : [],
      ),
    )
    // Story 606: a branch made here and waiting for the bin goes nowhere else.
    const binned: string[] = []
    const reads = expecting(
      [...made.map((page) => page.key), ...pendings.flatMap((p) => p.key ?? [])],
      made.map((page) => page.baseEvent),
    )
    const keys = [...made.map((page) => page.key), ...pendings.flatMap((p) => p.key ?? [])]
    const standingAt = standings(keys)
    const draftLeft = draftsLeft(keys, standingAt)
    reads.pages.expect(
      'id',
      [...made, ...pendings].map((each) => each.nodeId),
    )
    for (const p of pendings)
      if (p.kind === 'trash') {
        const node = await repo('document', undefined, reads).nodes.byId(p.nodeId)
        if (node?.workspaceId === workspace.id) binned.push(node.path)
      }
    const going = new Set(
      pendings.flatMap((p) =>
        (p.kind === 'trash' || p.kind === 'delete') && p.key ? [p.key] : [],
      ),
    )
    const rules: ChangeRule[] = []
    for (const page of made) {
      if (!isPageKind(page.kind)) continue
      const rule = page.fields.find((f) => f.field === ACCESS_FIELD)
      const goes = () => {
        if (rule && !page.made)
          rules.push({
            page: normaliseUuid(page.key),
            before: (rule.base ?? null) as PageAccess | null,
            after: (rule.mine ?? null) as PageAccess | null,
          })
      }
      // Story 1040: edited, then deleted, it goes as a deletion alone, `before` what Main has.
      if (going.has(page.key) && !page.made) {
        goes()
        continue
      }
      if (binned.length > 0) {
        const path = (await repo(page.kind, undefined, reads).nodes.byId(page.nodeId))?.path
        if (path && binned.some((top) => `${path},`.startsWith(`${top},`))) continue
      }
      const after = await repo(page.kind, workspace.id, reads).byKey(page.key)
      // Deleted with what it is in, which goes by itself.
      if (!after && !page.made) {
        goes()
        continue
      }
      const before = page.made ? null : await stateAt(page.kind, page.baseEvent, reads)
      const shape = after ?? before
      if (!shape) {
        leftOut.push(await unreadable(page.key))
        continue
      }
      const out = pageOf(
        page.key,
        page.kind,
        page.made ? 'create' : 'update',
        shape,
        before,
        after ?? null,
        null,
      )
      if (out.before) keptOn(out.before, page)
      // Story 460: who may see it, where the workspace changed it.
      if (rule && out.after && !same(rule.mine, rule.base) && !(page.made && rule.mine === null)) {
        out.after.access = (rule.mine ?? null) as PageAccess | null
        if (out.before) out.before.access = (rule.base ?? null) as PageAccess | null
      }
      // Story 793: live or not as its merge would leave it.
      const publish = goesLive.get(page.key)
      // Story 1083: one it made, which nothing serves yet, as its publish leaves it.
      if (out.after && page.made && publish) {
        out.after.published = true
        const live = publish.cultures
        if (live && live.length < Object.keys(out.after.names ?? {}).length) out.after.live = live
        else delete out.after.live
      }
      if (out.after?.published && publish) out.publishes = publish
      if (!linked && out.before && publish && !page.made) {
        await fromLive(out, page.baseEvent, publish.cultures, standingAt, reads)
        await draftLeft(out, page.baseEvent, reads)
      }
      pages.push(out)
    }
    // Story 730: where it moved a page Main holds, to a place either site knows by its key.
    for (const pending of pendings) {
      if (pending.kind !== 'move' || !pending.key || going.has(pending.key)) continue
      const { nodes } = repo('document', undefined, reads)
      const node = await nodes.byId(pending.nodeId)
      const kind = PAGE_KINDS.find((k) => PAGE_OBJECT_TYPES[k] === node?.objectType)
      const doc = kind ? await repo(kind, undefined, reads).byKey(pending.key) : undefined
      if (!kind || !doc) continue
      const parent =
        pending.targetParentId !== null && pending.targetParentId > 0
          ? await nodes.byId(pending.targetParentId)
          : undefined
      let page = pages.find((p) => p.key === pending.key)
      if (!page) {
        page = pageOf(pending.key, kind, 'update', doc, doc, doc, null)
        pages.push(page)
      }
      page.beforeParentKey = doc.parentKey
      page.parentKey = parent ? normaliseUuid(parent.key) : null
      // Story 986: out of Main's recycle bin.
      if (node?.trashed) page.restored = true
    }
    for (const pending of pendings) {
      if (pending.kind !== 'delete' && pending.kind !== 'trash') continue
      if (!pending.key) continue
      const node = await repo('document', undefined, reads).nodes.byId(pending.nodeId)
      const kind = PAGE_KINDS.find((k) => PAGE_OBJECT_TYPES[k] === node?.objectType)
      if (!kind) continue
      const before = (await repo(kind, undefined, reads).byKey(pending.key)) ?? null
      if (!before) continue
      const page = pageOf(pending.key, kind, 'delete', before, before, null, null)
      const stands = await repo(kind, undefined, reads).eventMarkers(pending.key)
      // Story 1075: a draft of Main's that the other site wasn't sent is not in its way.
      if (!linked && page.before && stands && isPublished(kind)) {
        await leftBeside(page, page.before, stands, standingAt, reads)
        await draftLeft(page, stands.head ?? null, reads)
      }
      pages.push(page)
    }
    await rulesFrom(
      pages,
      async () =>
        new Map(
          made
            .filter((page) => page.made)
            .map(({ key, fields }) => [
              normaliseUuid(key),
              JSON.stringify(fields.find((f) => f.field === ACCESS_FIELD)?.mine ?? null),
            ]),
        ),
      linked,
    )
    await mediaAccessFrom(pages, async (keys) => {
      const nodes = await repo('media', workspace.id).nodes.byKeys(keys)
      const out = new Map<string, MediaSetting>()
      for (const node of nodes) {
        const found = await mediaOncePublished(db, workspace.id, node.id)
        if (found) out.set(normaliseUuid(node.key), found.access)
      }
      return out
    })
    const folders = await foldersFiled(workspace, pages)
    const bundle = bundleOf({
      key: workspace.key,
      name: workspace.name,
      kind: 'workspace',
      madeBy: workspace.ownerKey,
      createdAt: new Date(),
      depends: [],
      files,
      pages,
      extensions: await namedFor({ pages, files }),
      openPages: (workspace.stagedChanges ?? []).flatMap((c) => c.openPages ?? []),
      folders,
      foldersMoved: await foldersStaged(db, workspace, pendings),
      rules: rulesOfGone(pages, rules),
      leftOut,
    })
    return {
      change: bundle,
      media: await mediaBytes(withMedia ? bundle.media : [], workspace.key),
    }
  }

  /** What was edited, moved, deleted or restored since a point, by key, with the access rules recorded since. */
  async function touchedSince(at: Date) {
    await options.schema()?.reconcile?.({ asItIs: true })
    const rows = await db.q
      .selectFrom('content_version as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .select(['n.unique_id as key', 'n.node_object_type as type'])
      .where('v.workspace_id', 'is', null)
      .where('n.workspace_id', 'is', null)
      .where('v.version_date', '>', DbDate.toDb(at) as never)
      .groupBy(['n.unique_id', 'n.node_object_type'])
      .execute()
    // Story 604: a rule set since is the page's change too, though it makes no version of it.
    const recorded = await new ChangeRepository(db).rulesRecorded({ at })
    const since = await itemsChangedSince(db, at)
    const edited = new Set([
      ...rows.map((row) => normaliseUuid(String(row.key))),
      ...recorded.keys(),
    ])
    const live = await stoodLive(at)
    const keys = new Set([...edited, ...since.stood.keys(), ...live.keys()])
    return { at, keys, edited, recorded, since, live }
  }

  /** Story 1216: the items something took down since, or brought back, by key: what each had live. */
  async function stoodLive(at: Date): Promise<Map<string, LiveLanguage[] | 'unsure'>> {
    const evidence = await liveEvidenceSince(db, at)
    const reads = expecting([...evidence.keys()])
    const out = new Map<string, LiveLanguage[] | 'unsure'>()
    for (const [key, said] of evidence)
      for (const kind of ['document', 'element'] as const) {
        const stands = await repo(kind, undefined, reads).eventMarkers(key)
        if (!stands) continue
        const live = stands.served.flatMap((s) => (s.eventId === null ? [] : [s.culture]))
        const then = liveAt(at, { ...said, live })
        if (then === 'unsure' || (then && [...then].sort().join() !== [...live].sort().join()))
          out.set(key, then)
        break
      }
    return out
  }

  /** Everything touched since a point, as one change: each as it stood then, and now. */
  async function exportSince(
    { at, keys: touched, edited, recorded, since, live }: Awaited<ReturnType<typeof touchedSince>>,
    /** Whether one gone for good is named, though nothing says who might open it. */
    namesGone = true,
  ) {
    const pages: ChangeBundlePage[] = []
    const rules = await new PublicAccessRepository(db).rulesOf([...touched])
    const reads = expecting(touched)
    const standingAt = standings([...touched])
    const draftLeft = draftsLeft([...touched], standingAt)
    const leftOut: string[] = []
    for (const key of touched) {
      let found = false
      const stood = since.stood.get(key)
      for (const kind of PAGE_KINDS) {
        const r = repo(kind, undefined, reads)
        const head = await r.byKey(key)
        if (!head) continue
        found = true
        const stands = await r.eventMarkers(key)
        // Story 793: with a newer draft, what is live is what goes.
        const newer =
          head.published && stands?.published !== undefined && stands.published !== stands.head
            ? await r.byKeyLive(key)
            : undefined
        const now = newer ?? head
        const versions = await r.versions(key)
        const then = versions
          .filter((v) => new Date(v.versionDate) <= at)
          .sort((a, b) => new Date(b.versionDate).getTime() - new Date(a.versionDate).getTime())[0]
        const before = then ? await stateAt(kind, Number(then.id), reads) : null
        // Story 986: in the bin now. One made since, there already, or gone with what it was under
        // has nothing to say.
        if (head.isTrashed) {
          if (before && stood && !stood.trashed)
            pages.push(pageOf(key, kind, 'delete', before, before, null, null))
          break
        }
        const page = pageOf(key, kind, before ? 'update' : 'create', now, before, now, null)
        const placed = before !== null && stood !== undefined && wasElsewhere(page, stood)
        if (before && stood && !stood.trashed && stood.parentKey === undefined)
          if (since.logged.get(key)?.moved)
            leftOut.push(`the move of ${JSON.stringify(head.variants[0]?.name ?? key)}`)
        const wasLive = live.get(key)
        if (before && wasLive === 'unsure')
          leftOut.push(
            `the unpublishing of some languages of ${JSON.stringify(head.variants[0]?.name ?? key)}`,
          )
        const turned = Array.isArray(wasLive)
        if (before && !placed && !edited.has(key) && !turned) break
        // Nothing of it was edited, so it differs in what is live alone.
        if (turned && !edited.has(key) && page.after) page.before = structuredClone(page.after)
        if (isOrdered(kind) && (!before || page.beforeParentKey !== undefined)) {
          const among = since.siblings.get(orderedUnder(kind, page.parentKey) ?? 'root')
          if (among) page.siblings = among
        }
        // Story 782: published since, and nothing saved after it.
        if (newer) page.newerDraft = true
        if (then && stands?.published !== undefined && stands.published === stands.head) {
          const live = stands.served.filter((s) => (s.eventId ?? 0) > Number(then.id))
          if (live.length > 0)
            page.publishes = {
              cultures: live[0]?.culture ? live.flatMap((s) => s.culture ?? []) : null,
            }
        }
        if (page.publishes && page.before && then) {
          const stood = await standingAt(key, Number(then.id))
          if (stood.published === undefined) page.before.published = false
          else if (stands && wentLive(stood, stands).length > 0) {
            const drafted = page.before
            page.before = await liveBeside(kind, drafted, stood, reads)
            foundToo(page, drafted)
            await draftLeft(page, Number(then.id), reads)
          }
        }
        if (turned && page.before) servedAs(page.before, { served: wasLive.map(servedIn) })
        if (page.after && kind === 'document' && (!before || recorded.has(key))) {
          const rule = rules.get(normaliseUuid(key)) ?? null
          if (before || rule) page.after.access = rule
          if (page.before)
            page.before.access = JSON.parse(recorded.get(key) ?? 'null') as PageAccess | null
        }
        pages.push(page)
        break
      }
      if (found) continue
      // A folder of the Library: no change carries what was done to one.
      const folder = await repo('document', undefined, reads).nodes.byKey(key)
      const known = folder || namesGone ? since.logged.get(key)?.name : undefined
      const name = JSON.stringify(known ?? key)
      if (folder) {
        if (folder.trashed ? !stood?.trashed : stood?.trashed || since.logged.get(key)?.moved)
          leftOut.push(`the ${folder.trashed ? 'deletion' : 'move'} of ${name}`)
        continue
      }
      const was = since.deleted.get(key)
      const gone = !stood?.trashed && !since.logged.get(key)?.made
      if (gone && was?.kind && isPageKind(was.kind))
        pages.push(pageOf(key, was.kind, 'delete', was, was, null, null))
      else if (gone) leftOut.push(`the deletion of ${name}`)
    }
    await rulesFrom(pages, async () => new Map())
    await mediaAccessFrom(pages, mediaSettings)
    const gone = pages.filter((page) => page.action === 'delete' && recorded.has(page.key))
    const bundle = bundleOf({
      key: crypto.randomUUID(),
      name: `Page edits since ${at.toISOString()}`,
      kind: EDITS_SINCE,
      places: true,
      leftOut,
      orders: [...since.orders].map(([parent, { before, after }]) => ({
        parentKey: parent === 'root' ? null : parent,
        keys: after,
        before,
      })),
      madeBy: null,
      createdAt: new Date(),
      depends: [],
      files: [],
      pages,
      extensions: await namedFor({ pages, files: [] }),
      folders: await foldersAbove(pages),
      rules: rulesOfGone(
        pages,
        gone.map(({ key }) => ({
          page: key,
          before: JSON.parse(recorded.get(key) ?? 'null') as PageAccess | null,
          after: rules.get(key) ?? null,
        })),
      ),
    })
    return { change: bundle, media: await mediaBytes(bundle.media) }
  }

  /**
   * Puts changes into a workspace on this site: each file with the change's
   * before as its base, so the merge goes three ways against this site's now;
   * each page with only the fields the change altered, a field this site
   * changed since being a conflict. Into a workspace that was there before, it is all in one
   * transaction, so that one refused part way leaves that workspace as it was (story 860).
   */
  async function stage(...asked: Parameters<Stages['stage']>): Promise<StageOutcome> {
    const [bundles, , into, , , , linking] = asked
    if (into) namesWorkspace(into.id)
    if (into && !options.within && linking !== 'again')
      return wholly((transfer) => transfer.stage(...asked), {
        into,
        bundles: await notHeldYet(bundles, into, linking === true),
      })
    await assertWritable()
    const made: { undo?: () => Promise<void> } = {}
    try {
      return await stageInto(made, ...asked)
    } catch (error) {
      const refused = asStagingUnavailable(error)
      if (refused instanceof StagingUnavailable) {
        log.warning('Staging {changes} stopped part way and was undone: {code}', {
          changes: bundles.map((b) => b.change.key).join(', '),
          code: refused.code,
        })
        await made.undo?.()
      }
      throw refused
    }
  }

  /** Refuses a staging where this server may not write now, before anything is made. */
  async function assertWritable(): Promise<void> {
    await assertMayStage(db, options.repository.nodeState).catch((error: unknown) => {
      if (error instanceof StagingUnavailable)
        log.warning('A staging was refused: {code}', { code: error.code })
      throw error
    })
  }

  /** Runs a staging in one transaction, under the locks a publish takes: refused, it writes nothing. */
  async function wholly<T extends { refused?: boolean }>(
    run: (transfer: Stages, tx: Db) => Promise<T>,
    /** What it is to stage, and into which workspace where not one it opens. */
    { bundles, into }: { bundles: readonly Carrying[]; into?: Workspace },
  ): Promise<T> {
    const store = options.media.store
    const held = new StagingFiles(store, 'before')
    const stageHeld = async () => {
      await held.before(filesNamed(bundles, into?.key ?? held.opens))
      const done = await new DocumentRepository(db, options.repository).atomically(
        async (_all, tx) => {
          held.begun()
          const staged = await run(createChangeTransfer({ ...options, db: tx, within: held }), tx)
          if (staged.refused) throw new StagedNothing(staged)
          await reached('staging:files-held')
          const filled = (staged as { workspace?: Workspace }).workspace
          if (filled) await workHappened(tx, { workspace: filled.key })
          return staged
        },
      )
      await held.stands()
      return done
    }
    let outcome: T
    try {
      outcome = await db.locks.withLock(Locks.Schema, () =>
        db.locks.withLock(Locks.MediaTree, () =>
          stageHeld().catch(async (error: unknown) => {
            await held.letGo()
            throw error
          }),
        ),
      )
    } catch (error) {
      if (error instanceof StagedNothing) return error.outcome as T
      throw error
    }
    await sweepStaged(db, store)
    return outcome
  }

  /** The files these changes name, as a workspace would hold them. */
  function filesNamed(bundles: readonly Carrying[], workspaceKey: string): FileToHold[] {
    return bundles.flatMap(({ change, media }) => {
      const named = namedByChange(change)
      return [...media].flatMap(([url, file]) => {
        const key = named.has(url) ? carriedKey(options.media, url) : undefined
        return key ? [{ workspaceKey, key, file }] : []
      })
    })
  }

  /** Those that neither this site nor the workspace has: of the others a staging takes nothing. */
  async function notHeldYet(
    bundles: readonly Carrying[],
    into: Workspace,
    linked: boolean,
  ): Promise<readonly Carrying[]> {
    if (linked) return bundles
    const held = new Set([
      ...(await new ChangeRepository(db).held(bundles.map((b) => b.change.key))),
      ...(into.stagedChanges ?? []).map((s) => normaliseUuid(s.key)),
    ])
    return bundles.filter((b) => !held.has(normaliseUuid(b.change.key)))
  }

  /** Inside a transaction, undoes what `run` wrote where it fails, and nothing else. */
  async function undoingAlone<T>(run: () => Promise<T>): Promise<T> {
    if (!options.within) return run()
    await db.exec('SAVEPOINT staging')
    try {
      const done = await run()
      await db.exec('RELEASE SAVEPOINT staging')
      return done
    } catch (error) {
      await db.exec('ROLLBACK TO SAVEPOINT staging')
      await db.exec('RELEASE SAVEPOINT staging')
      throw error
    }
  }

  /** What of these changes is held outside this site, so that it takes none that carries it. */
  function heldElsewhere(changes: readonly ChangeBundle[]): ChangeConflict[] {
    return changes.flatMap((change) => {
      const name = change.name ?? change.key
      const keys = change.files.map((f) => f.path)
      // Story 405: a group's definition is the directory's, never a change's.
      const groups = options.groupsManaged?.() === true && keys.some(isGroupFile)
      const code = options.codeFromHost?.() ? sentCodeRefused(name, keys) : undefined
      return [
        ...(groups
          ? [
              {
                change: change.key,
                item: 'user groups',
                says: `"${name}": this site's user groups are defined outside it, so the change cannot carry one.`,
              },
            ]
          : []),
        ...(code ? [{ change: change.key, item: siteCodeIn(keys).join(', '), says: code }] : []),
      ]
    })
  }

  async function stageInto(
    made: { undo?: () => Promise<void> },
    bundles: ReadonlyArray<{ change: ChangeBundle; media: CarriedMedia }>,
    principal: Principal,
    into?: Workspace,
    /** Story 400: staged only to see what it would do, so the workspace raises nothing. */
    quiet = false,
    /** Story 462: applied at once, so a change that would wait for an upgrade is refused. */
    refuseWaiting = false,
    /** Story 729: a new workspace's name another open workspace has is refused. */
    refuseTakenName = false,
    /**
     * Story 730: brought by the link between two workspaces, so never skipped as held; `into`
     * takes it however it stands, and keeps being locked or open to work in. Story 834: `again`,
     * the same for a source staged again, all or nothing in the transaction it is called in.
     * Story 843: `anew`, all or nothing too, into a workspace it opens in that transaction.
     */
    linking: boolean | 'again' | 'anew' = false,
    /** Story 1120: into a workspace people work in, which stays one. */
    keepsOpen = false,
  ): Promise<StageOutcome> {
    const whole = linking === 'again' || linking === 'anew'
    const linked = linking === true || linking === 'again'
    const changes = new ChangeRepository(db)
    const keys = bundles.map((b) => b.change.key)
    // Story 421: a change staged into this workspace already counts as here, as one held does.
    const stagedHere = new Set((into?.stagedChanges ?? []).map((s) => normaliseUuid(s.key)))
    const held = linked
      ? new Set<string>()
      : new Set([...(await changes.held(keys)), ...stagedHere])
    const skipped = keys.filter((k) => held.has(normaliseUuid(k)))
    const versioned = await atVersion()
    const versionNotes: ChangeConflict[] = []
    const main = (await new LanguageRepository(db).all()).find((l) => l.isDefault)?.isoCode
    const todo = bundles
      .filter((b) => !held.has(normaliseUuid(b.change.key)))
      .map((b) => {
        const settings = b.change.files.find((f) => f.path === SITE_SETTINGS_FILE)
        // Its own site may have been ahead already: only one the change itself set is said.
        const set = settings && versionSaid(settings.after) !== versionSaid(settings.before)
        const says = set ? versionNotTaken(settings.after, versioned.main) : undefined
        if (says) versionNotes.push({ change: b.change.key, item: SITE_SETTINGS_FILE, says })
        const files = versioned.files(b.change.files)
        return { ...b, change: { ...b.change, files, pages: calledIn(b.change.pages, main) } }
      })
    const conflicts: ChangeConflict[] = []
    const accept: string[] = []
    const undoneNotes = (await new ChangeSourceRepository(db).undoneHere(skipped)).map((one) => ({
      change: one.key,
      item: 'undone',
      says: undoneHereSaid(one),
    }))
    if (todo.length === 0)
      return {
        workspace: into,
        skipped,
        conflicts,
        ...(undoneNotes.length > 0 ? { notes: undoneNotes } : {}),
      }

    const elsewhere = heldElsewhere(todo.map(({ change }) => change))
    if (elsewhere.length > 0)
      return { workspace: undefined, skipped, refused: true, conflicts: elsewhere }
    // Story 674: workflows are set in Main, so no change brings one into a workspace.
    const workflowFiles = todo.flatMap((b) =>
      b.change.files
        .filter((f) => isWorkflowKey(f.path))
        .map((f) => ({
          change: b.change.key,
          item: f.path,
          says: `"${b.change.name ?? b.change.key}": its file "${f.path}" ${WORKFLOW_PLACE}.`,
        })),
    )
    if (workflowFiles.length > 0)
      return { workspace: undefined, skipped, refused: true, conflicts: workflowFiles }
    // Story 482: a group's rights arrive only from an administrator, signed in.
    if (!mayChangeGroups(principal)) {
      const carrying: ChangeConflict[] = []
      for (const b of todo)
        for (const f of b.change.files) {
          if (!isGroupFile(f.path) || f.after === null) continue
          if (((await options.schema()?.textNow?.(f.path)) ?? null) === f.after) continue
          carrying.push({
            change: b.change.key,
            item: f.path,
            says: `"${b.change.name ?? b.change.key}" carries the user group ${f.path}, new here or not as it is here. ${GROUPS_NEED_ADMINISTRATOR.title}: never CI, an API client or a tool acting for a person.`,
          })
        }
      if (carrying.length > 0)
        return { workspace: undefined, skipped, refused: true, conflicts: carrying }
    }
    // Story 458: a change sent back is worked in where it arrives, in a workspace of its own.
    if (into && todo.some((b) => b.change.kind === SENT_BACK))
      return {
        workspace: undefined,
        skipped,
        refused: true,
        conflicts: todo
          .filter((b) => b.change.kind === SENT_BACK)
          .map((b) => ({
            change: b.change.key,
            item: 'workspace',
            says: `"${b.change.name ?? b.change.key}" was sent back, so it is staged into a workspace of its own to be worked in, never into another.`,
          })),
      }
    const toldOf = await rulesTold(todo, principal)
    // Story 403: what a page needs that neither this site, the workspace nor the change has.
    const lacking = await lackingIn(todo, into, toldOf)
    // Story 462: an extension it names newer here or missing, or an item only this site's owns.
    const waiting: ChangeConflict[] = []
    for (const { change } of todo) {
      const versions = await checkVersions(db, installed, change)
      for (const r of versions.refused)
        lacking.push({
          change: change.key,
          item: r.item,
          says: `"${change.name ?? change.key}": ${r.says}`,
        })
      for (const w of versions.waiting)
        waiting.push({ change: change.key, item: w.extension.name, says: w.says })
    }
    if (lacking.length > 0)
      return { workspace: undefined, skipped, conflicts: lacking, refused: true }
    if (refuseWaiting && waiting.length > 0)
      return { workspace: undefined, skipped, conflicts: waiting, refused: true }

    const coming = new Set(todo.map((b) => normaliseUuid(b.change.key)))
    const known = new Set([
      ...(await changes.held(todo.flatMap((b) => b.change.depends))),
      ...stagedHere,
    ])
    const workspaces = new WorkspaceRepository(db)
    let workspace = into
    if (!workspace) {
      const name = stagedName(todo.map((b) => b.change))
      const taken = refuseTakenName ? await workspaces.openNamed(name) : undefined
      if (taken)
        return {
          workspace: undefined,
          skipped,
          refused: true,
          nameTaken: taken.name,
          conflicts: todo.map((b) => ({
            change: b.change.key,
            item: 'workspace',
            says: `An open workspace here is called "${taken.name}" already, so nothing was staged.`,
          })),
        }
      workspace = await openToFill(
        db,
        (on) => on.open({ name, ownerKey: principal.id, quiet, key: options.within?.opens }),
        {
          quiet,
        },
      )
      await options
        .schema()
        ?.snapshot(workspace.id, ...(options.within || linking === 'anew' ? [db] : []))
    }
    const store = new WorkspaceFileRepository(db)
    const heldFiles = options.within ?? filesHeld(options.media.store)
    /** Story 550: a refused staging leaves nothing behind; one `into` a workspace is a transaction's. */
    const undo = async () => {
      if (options.within) return
      await heldFiles.letGo()
      if (into) return
      await store.discard(workspace.id)
      await workspaces.discard(workspace.id, principal.id, { quiet: true })
    }
    made.undo = undo
    // Story 458: what the changes staged here carry of this site's own, sent back and settled
    // where they were made. An item this site last changed by one of them is not a conflict.
    const included = new Set(
      [...(workspace.stagedChanges ?? []), ...todo.map((b) => b.change)].flatMap((c) =>
        (c.includes ?? []).map(normaliseUuid),
      ),
    )
    const lastHere = new Map<string, Promise<boolean>>()
    const excused = (item: { page: string } | { file: string }): Promise<boolean> => {
      if (included.size === 0) return Promise.resolve(false)
      const id = 'page' in item ? `page:${normaliseUuid(item.page)}` : `file:${item.file}`
      let found = lastHere.get(id)
      if (!found) {
        found = changes.touching(item).then((touched) => {
          const last = touched[0]?.key
          return last !== undefined && included.has(normaliseUuid(last))
        })
        lastHere.set(id, found)
      }
      return found
    }
    /** Story 458: a file this site last changed by a change staged here includes is taken whole. */
    const sharedText = async (path: string) => (await options.schema()?.textNow?.(path)) ?? null
    /** Story 439: each change's bases, for the fields it brought that this site changed since. */
    const basesOf = new Map<string, Record<string, Record<string, unknown>>>()
    const madeHere = new Set<string>()
    const liveNotes: ChangeConflict[] = []
    /** Story 1043: those that did nothing of what they hold. */
    const notApplied = new Set<string>()
    const filedOf = new Map<string, Filed[]>()
    const foldersOf = new Map<string, NonNullable<StagedChange['foldersBinned']>>()
    const madeOf = new Map<string, NonNullable<StagedChange['foldersMade']>>()
    const draftsOf = new Map<string, StagedDraft[]>()
    for (const each of todo) {
      const { media } = each
      let { change } = each
      const bases: Record<string, Record<string, unknown>> = {}
      basesOf.set(change.key, bases)
      const filing = filingOf(change)
      filedOf.set(change.key, filing.filed)
      const drafts: StagedDraft[] = []
      draftsOf.set(change.key, drafts)
      const differs = (pageKey: string, field: string, base: unknown) => {
        const key = normaliseUuid(pageKey)
        bases[key] = { ...bases[key], [field]: base ?? null }
      }
      const missing = change.depends.filter(
        (d) => !known.has(normaliseUuid(d)) && !coming.has(normaliseUuid(d)),
      )
      const named = change.name ?? change.key
      const conflict = (item: string, says: string) =>
        conflicts.push({ change: change.key, item, says: `"${named}": ${says}` })
      /** Says so, and answers true, when an item is not as the change found it for want of another change. */
      const moved = (item: string): boolean => {
        if (missing.length === 0) return false
        conflict(
          item,
          `${item} is not as the change found it, and it needs ${missing.map((m) => `"${m}"`).join(', ')}, which this site does not have.`,
        )
        return true
      }

      let typesChanged = false
      for (const file of change.files) {
        const now = versioned.text(
          file.path,
          (await store.files(workspace.id, file.path)).get(file.path) ??
            (heldOnceChanged(file.path) ? await sharedText(file.path) : null),
        )
        // Story 459: here already as the change leaves it, it is held, whatever the change found.
        if (now === file.after) continue
        const taken = options.schema()?.textNow && (await excused({ file: file.path }))
        if (now !== file.before && missing.length > 0 && !taken) moved(file.path)
        // Staged over a change before it here that left the file as this one found it, the
        // file keeps the base that one gave it (this site's own), so the merge brings both;
        // otherwise this change's before is the base, and the merge goes three ways.
        const earlier =
          now === file.before
            ? (await store.changes(workspace.id, file.path)).find((c) => c.path === file.path)
            : undefined
        await store.rebase(
          workspace.id,
          file.path,
          taken ? await sharedText(file.path) : earlier ? earlier.base : file.before,
          file.after,
        )
        if (isDefinitionKey(file.path)) typesChanged = true
      }
      // Story 434: the types a change makes are there before its pages, which may be of them.
      if (typesChanged)
        try {
          await options.schema()?.build(
            { id: workspace.id, key: workspace.key },
            db,
            change.pages.filter((p) => p.action === 'delete').map((p) => p.key),
          )
        } catch (error) {
          if (!(error instanceof DefinitionsRefused)) throw error
          // One behind its database may not read the definitions either.
          await assertNodeMayWrite(db, options.repository.nodeState ?? BASELINE_NODE_STATE)
          // Story 550: definitions that do not hold together here are refused, naming why.
          log.warning('The change {change} was refused: {problems}', {
            change: change.key,
            problems: error.message,
          })
          const problems = await problemsTold(db, principal, error, workspace.id)
          await undo()
          return {
            workspace: undefined,
            skipped,
            refused: true,
            conflicts: problems.map((p) => ({
              change: change.key,
              item: p.file,
              says: p.path ? `${p.path}: ${p.message}` : p.message,
              file: p.file,
              path: p.path,
              message: p.message,
            })),
          }
        }
      // Story 581: media as this site's types hold it, those the change brings among them.
      const fitted = await fitPages(change.pages, mediaTypesHere(db, workspace))
      if (fitted.refused.length > 0) {
        await undo()
        return {
          workspace: undefined,
          skipped,
          refused: true,
          conflicts: fitted.refused.map(({ item, says }) => ({
            change: change.key,
            item,
            says: `"${named}": ${says}`,
          })),
        }
      }
      change = { ...change, pages: fitted.pages }
      each.change = change
      // Story 659: held under the workspace's own key; nothing live changes until the merge,
      // and a change staged only to see what it would do holds none.
      if (!options.within && !whole) await sweepStaged(db, options.media.store)
      const carried = namedByChange(change)
      if (!quiet)
        for (const [url, file] of media) {
          if (!carried.has(url)) continue
          const key = carriedKey(options.media, url)
          if (!key) continue
          try {
            await heldFiles.hold(workspace.key, key, file)
          } catch (error) {
            await undo()
            throw error
          }
        }
      // Story 430: a branch is binned whole, so a page it deletes goes before those below it.
      const deleted = new Map(
        change.pages.filter((p) => p.action === 'delete').map((p) => [normaliseUuid(p.key), p]),
      )
      const depth = (page: ChangeBundlePage): number => {
        let n = 0
        for (let at = page; n <= deleted.size; n++) {
          const above = at.parentKey ? deleted.get(normaliseUuid(at.parentKey)) : undefined
          if (!above) break
          at = above
        }
        return n
      }
      const noteOf = (item: string, says: string) =>
        void liveNotes.push({ change: change.key, item, says: `"${named}": ${says}` })
      const binnedBefore = [
        ...(workspace.stagedChanges ?? []).flatMap((c) => c.foldersBinned ?? []),
        ...[...foldersOf.values()].flat(),
      ]
      await stageFoldersOut(db, workspace, change, binnedBefore, { conflict, note: noteOf })
      const job = stagingJob(workspace, change, madeHere, principal, linked)
      const ordered =
        change.kind === 'site'
          ? [
              // Story 709: a site file lists its pages in its own order, a parent maybe after them.
              ...parentsFirst(change.pages.filter((p) => p.action !== 'delete')),
              ...[...deleted.values()].sort((a, b) => depth(a) - depth(b)),
            ]
          : parentsFirst(change.pages)
      const says: StagingSays = {
        conflict,
        moved,
        differs,
        excused: (page) => excused({ page: page.key }),
        accept: (id) => accept.push(id),
        waits: missing.length > 0,
        whole,
        change: change.key,
      }
      for (let at = 0; at < ordered.length; at++) {
        at += await stageTogether(workspace, await job.together(ordered, at, filing), job, says)
        await reached('staging:part-written')
        const page = ordered[at]
        if (!page) break
        const step: { at: StagingStep } = { at: 'read' }
        let failed = false
        try {
          await undoingAlone(() =>
            stagePage(
              workspace,
              page,
              job,
              conflict,
              moved,
              step,
              differs,
              () => excused({ page: page.key }),
              (id) => accept.push(id),
              filing,
            ),
          )
        } catch (error) {
          // Story 860: nothing is wrong with the page where nothing may be written.
          if (error instanceof WriteRejectedError) throw error
          failed = true
          if (!isRefusal(error))
            log.error(
              '{page} of the change {change} could not be staged, at {step}: {kind} {where}',
              {
                page: normaliseUuid(page.key),
                change: change.key,
                step: step.at,
                ...errorKind(error),
              },
            )
          // Story 421: a page that cannot be staged is a conflict naming it, never a 500.
          // Story 434: saying which step failed, "here already" only for making it.
          const label = `"${page.after?.name ?? page.before?.name ?? page.key}"`
          conflict(
            label,
            step.at === 'make' && /unique|duplicate/i.test(String(error))
              ? `${label} is here already under its key, so it could not be made again.`
              : `${label} could not be ${STEP_WORDS[step.at]} here.`,
          )
          if (whole) throw new StagingStopped(conflicts)
        }
        const draft = failed ? undefined : await draftBeside(workspace, page)
        if (draft) {
          drafts.push(draft)
          job.leave(page, NEWER_DRAFT_BESIDE)
        }
        await job.staged(page, failed)
      }
      for (const rule of change.rules ?? []) {
        const { name } = toldOf.get(rule.page) ?? { name: rule.page }
        const says = await stageRule(
          workspace,
          change,
          rule,
          JSON.stringify(name),
          conflict,
          (id) => accept.push(id),
        )
        if (says)
          liveNotes.push({ change: change.key, item: rule.page, says: `"${named}": ${says}` })
      }
      for (const order of change.orders ?? []) await stageOrder(workspace, order, conflict)
      foldersOf.set(
        change.key,
        await stageFoldersIn(db, workspace, change, { note: noteOf, filed: filing.filed }),
      )
      madeOf.set(change.key, await stageFoldersMade(db, change, noteOf))
      if (job.notLive.size > 0)
        liveNotes.push({
          change: change.key,
          item: 'not live',
          says: `${job.notLive.size === 1 ? '1 arrives' : `${job.notLive.size} arrive`} not live: ${[...job.notLive.values()].join(', ')}`,
        })
      liveNotes.push(...job.left)
      if (job.keptBack.size > 0 && !linked && (await didNothing(workspace, change))) {
        notApplied.add(change.key)
        liveNotes.push({
          change: change.key,
          item: 'not applied',
          says: `"${named}" changes nothing here, so it is not counted as applied.`,
        })
      }
      // Story 456: a page the change leaves holding blocks a save would refuse is a conflict.
      const left = { ...expecting(change.pages.map((p) => p.key)), settled: job.settled }
      for (const page of ordered) {
        if (page.action === 'delete') continue
        const here = repo(page.kind, workspace.id, left)
        const staged = await here.byKey(page.key)
        if (!staged) continue
        const label = `"${page.after?.name ?? page.key}"`
        for (const error of await here.validate(
          { key: page.key, values: staged.values, variants: staged.variants },
          null,
          'blocks',
        ))
          conflict(
            label,
            `${label} holds what a save refuses, at ${validationPath(error)}: ${error.messages.join(' ')}`,
          )
      }
    }
    // Story 1041: what stays in the recycle bin of a type it removes.
    const taking = todo.filter(({ change }) =>
      change.files.some((file) => isDefinitionKey(file.path) && file.after === null),
    )
    const last = taking.at(-1)?.change
    if (last) {
      const plan = await options.schema()?.plan?.(workspace.id)
      for (const { type, says } of await waitsTold(
        db,
        principal,
        plan?.waiting ?? [],
        workspace.id,
      ))
        liveNotes.push({ change: last.key, item: type, says })
    }
    // Story 739: seen once all are staged, as one may rename, move or bin what another met.
    const names = await namesMet(
      workspace,
      todo.map((b) => b.change),
      madeHere,
    )
    conflicts.push(...names.conflicts)
    let staged = [...(workspace.stagedChanges ?? [])]
    for (const { change } of todo) {
      if (notApplied.has(change.key)) continue
      staged = withoutFoldersOut(staged, change.foldersRestored ?? [])
      const bases = basesOf.get(change.key) ?? {}
      const named = names.of.get(change.key)
      const already = staged.findIndex((s) => normaliseUuid(s.key) === normaliseUuid(change.key))
      // Story 730: what the other end's workspace brought before, with what it brings now.
      const {
        foldersBinned: _,
        foldersMade: __,
        ...before
      } = ((linked && staged[already]) || {}) as Partial<StagedChange>
      if (already < 0 || linked)
        staged.splice(already < 0 ? staged.length : already, already < 0 ? 0 : 1, {
          ...before,
          key: change.key,
          name: change.name,
          ...(linking === true ? { linked: true as const } : {}),
          ...(change.covered ? { covered: change.covered } : {}),
          ...(change.approvals?.length ? { approvals: change.approvals } : {}),
          ...(draftsOf.get(change.key)?.length ? { drafts: draftsOf.get(change.key) } : {}),
          ...(Object.keys(bases).length > 0 ? { bases: basesJoined(before?.bases, bases) } : {}),
          ...(filedOf.get(change.key)?.length
            ? { filed: [...(before?.filed ?? []), ...(filedOf.get(change.key) ?? [])] }
            : {}),
          ...(foldersOf.get(change.key)?.length
            ? { foldersBinned: foldersOf.get(change.key) }
            : {}),
          ...(madeOf.get(change.key)?.length ? { foldersMade: madeOf.get(change.key) } : {}),
          ...(named?.beside.length ? { beside: [...(before?.beside ?? []), ...named.beside] } : {}),
          ...(named?.together.length
            ? { together: [...(before?.together ?? []), ...named.together] }
            : {}),
          ...(change.openPages && change.openPages.length > 0
            ? { openPages: change.openPages }
            : {}),
          ...(change.includes && change.includes.length > 0 ? { includes: change.includes } : {}),
          ...(change.extensions && change.extensions.length > 0
            ? { extensions: change.extensions }
            : {}),
        })
    }
    // Story 458: what a change staged here before left in conflict with this site's own
    // change, which one staged since includes, is taken as the changes staged here leave it.
    if (included.size > 0) {
      for (const [at, entry] of staged.entries()) {
        if (!entry.bases) continue
        const bases = { ...entry.bases }
        for (const key of Object.keys(bases)) if (await excused({ page: key })) delete bases[key]
        const { bases: _, ...rest } = entry
        staged[at] = Object.keys(bases).length > 0 ? { ...rest, bases } : rest
      }
      if (options.schema()?.textNow)
        for (const file of await store.changes(workspace.id))
          if (await excused({ file: file.path }))
            await store.rebase(workspace.id, file.path, await sharedText(file.path), file.now)
    }
    // Story 860: one with no page left to write was never told so by a write.
    await assertNodeMayWrite(db, options.repository.nodeState ?? BASELINE_NODE_STATE)
    // Story 458: sent back to where a change staged here was made, it is worked in here.
    await workspaces.setStaged(
      workspace.id,
      staged,
      (linked || keepsOpen) && into
        ? into.stagedAsCame
        : !todo.some((b) => b.change.kind === SENT_BACK),
    )
    const notes = [
      ...undoneNotes,
      ...versionNotes,
      ...liveNotes,
      ...(await groupsLacking(todo, toldOf, madeHere, principal)),
      ...todo.flatMap(({ change }) =>
        (change.openPages ?? []).map((page) => ({
          change: change.key,
          item: page.key,
          says: `"${change.name ?? change.key}": ${openPageSaid(page.name)}`,
        })),
      ),
      // Story 1122: a page has no time of its own, so one from an earlier release is left out.
      ...todo.flatMap(({ change }) =>
        change.pages.flatMap((page) =>
          timesOfEntries(page.after?.name ?? page.key, page.after?.schedule ?? []).map((time) => ({
            change: change.key,
            item: page.key,
            says: timeLeftWords(time, 'change'),
          })),
        ),
      ),
      // Story 659: a file in its media that nothing it carries names is left out.
      ...todo.flatMap(({ change, media }) => {
        const named = namedByChange(change)
        return [...media.keys()]
          .filter((url) => !named.has(url))
          .map((url) => ({
            change: change.key,
            item: url,
            says: `"${change.name ?? change.key}": ${url} is named by nothing it carries, and was left out.`,
          }))
      }),
      // Story 492: what a site file wrote that its change does not carry.
      ...todo.flatMap(({ change }) =>
        (change.leftOut ?? []).map((item) => ({
          change: change.key,
          item,
          says: setInMainAlone(item)
            ? `"${change.name ?? change.key}": its file "${item}" ${setInMainAlone(item)}.`
            : change.kind === EDITS_SINCE
              ? `"${change.name ?? change.key}": ${item} is not part of it. Do the same here by hand.`
              : item.startsWith('"')
                ? `${item} isn’t in "${change.name ?? change.key}": it couldn’t be read on the site the change came from.`
                : `"${change.name ?? change.key}": ${item} was written where this change was made and is not part of it. Move it with the site's files.`,
        })),
      ),
      // Story 986: an earlier release left them out and said nothing.
      ...todo.flatMap(({ change }) =>
        change.kind === EDITS_SINCE && !change.places
          ? [
              {
                change: change.key,
                item: 'places',
                says: `"${change.name ?? change.key}" comes from an earlier release, so what was moved or deleted there since is not part of it. Do the same here by hand.`,
              },
            ]
          : [],
      ),
    ]
    return {
      workspace: (await workspaces.byKey(workspace.key)) ?? workspace,
      skipped,
      conflicts,
      ...(toldOf.size > 0
        ? {
            rules: todo.flatMap(({ change }) =>
              (change.rules ?? []).map(({ page, after }) => ({
                key: page,
                name: toldOf.get(page)?.name ?? page,
                open: after === null,
              })),
            ),
          }
        : {}),
      ...(notes.length > 0 ? { notes } : {}),
      ...(waiting.length > 0 ? { waiting } : {}),
      ...(accept.length > 0 ? { accept } : {}),
    }
  }

  /** Story 1043: whether a workspace holds nothing of a change just staged in it. */
  async function didNothing(workspace: Workspace, change: ChangeBundle): Promise<boolean> {
    if (change.files.length > 0 || change.orders?.length || change.foldersMade?.length) return false
    const its = new Set(change.pages.map((page) => normaliseUuid(page.key)))
    const made = await Promise.all(
      PAGE_KINDS.map((kind) => repo(kind, workspace.id).workspaceMergePages()),
    )
    const pending = await new WorkspaceRepository(db).pending(workspace.id)
    return ![...made.flat(), ...pending].some(({ key }) => key && its.has(normaliseUuid(key)))
  }

  /**
   * Story 403: each type and block element type a change's new pages use that this site does
   * not have, the workspace does not hold, and the change does not carry.
   */
  async function lackingIn(
    todo: ReadonlyArray<{ change: ChangeBundle }>,
    into: Workspace | undefined,
    toldOf: RulesTold,
  ): Promise<ChangeConflict[]> {
    const out: ChangeConflict[] = []
    const typeRows = await db.q
      .selectFrom('content_type as t')
      .innerJoin('node as n', 'n.id', 't.node_id')
      // A workspace's type is marked on its type row; its node row is Main's (story 434).
      .select(['n.unique_id', 't.origin_key', 't.alias', 't.workspace_id'])
      .execute()
    const here = typeRows.filter(
      (r) => r.workspace_id === null || (into !== undefined && Number(r.workspace_id) === into.id),
    )
    // Story 606: a type staged in the workspace is known by the key its copy stands for.
    const typeKeys = new Set(here.map((r) => normaliseUuid(String(r.origin_key ?? r.unique_id))))
    const typeAliases = new Set(here.map((r) => String(r.alias).toLowerCase()))
    const reads = expecting(todo.flatMap((b) => b.change.pages.map((p) => p.key)))
    for (const { change } of todo) {
      const named = change.name ?? change.key
      // A type's file is named by its alias (story 509).
      const carried = new Set(
        change.files.flatMap((f) => {
          const alias = f.after ? TYPE_FILE.exec(f.path)?.[1] : undefined
          return alias ? [alias.toLowerCase()] : []
        }),
      )
      const carriedKeys = new Set(
        change.files.flatMap((f) => (f.after ? (typeKeyIn(f.path, f.after) ?? []) : [])),
      )
      const lacks = (key: string, name: string | undefined, what: string) =>
        out.push({
          change: change.key,
          item: key,
          says: `"${named}": "${name ?? key}" needs ${what}, which this site does not have.`,
        })
      const needs = (page: ChangeBundlePage, what: string) =>
        lacks(page.key, page.after?.name, what)
      const namesPages = async (
        rule: Pick<PageAccess, 'loginNode' | 'errorNode'>,
        of: string,
        name: string | undefined,
      ) => {
        for (const [key, what] of [
          [rule.loginNode, 'sign-in'],
          [rule.errorNode, 'error'],
        ] as const)
          if (!(await pageIsHere(key, todo, into)))
            lacks(of, name, `its ${what} page (${normaliseUuid(key)}), which who may see it names`)
      }
      // Story 460: the sign-in and error pages a rule names, here, in the workspace or coming.
      for (const page of change.pages) {
        if (page.action === 'delete') continue
        const has = (at?: number) => repo('document', at, reads).nodes.byKey(page.key)
        const rule =
          page.after?.access === undefined
            ? page.rule && !((await has()) ?? (into && (await has(into.id)))) && page.rule
            : page.after.access
        if (rule) await namesPages(rule, page.key, page.after?.name)
      }
      for (const { page, after } of change.rules ?? []) {
        const told = toldOf.get(page)
        if (after && told?.here) await namesPages(after, page, told.name)
      }
      for (const page of change.pages) {
        if (page.action === 'delete' || !page.after) continue
        if (await repo(page.kind, undefined, reads).byKey(page.key)) continue
        const alias = page.contentTypeAlias.toLowerCase()
        if (
          !typeKeys.has(normaliseUuid(page.contentTypeKey)) &&
          !typeAliases.has(alias) &&
          !carried.has(alias)
        )
          needs(
            page,
            `the ${page.kind === 'media' ? 'media' : 'document'} type "${page.contentTypeAlias}"`,
          )
        const blocks = new Set(
          [
            ...JSON.stringify(page.after.values).matchAll(
              /contentTypeKey\\?"\s*:\s*\\?"([0-9a-f-]{36})/gi,
            ),
          ].map((m) => normaliseUuid(m[1] as string)),
        )
        for (const key of blocks)
          if (!typeKeys.has(key) && !carriedKeys.has(key))
            needs(page, `a block's element type (${key})`)
      }
    }
    return out
  }

  /** Story 460: whether a page a rule names is here, in the workspace, or made by a change coming. */
  async function pageIsHere(
    key: string,
    todo: ReadonlyArray<{ change: ChangeBundle }>,
    into: Workspace | undefined,
  ): Promise<boolean> {
    const wanted = normaliseUuid(key)
    if (
      todo.some((b) =>
        b.change.pages.some(
          (p) => p.kind === 'document' && p.action !== 'delete' && normaliseUuid(p.key) === wanted,
        ),
      )
    )
      return true
    if (await repo('document').byKey(wanted)) return true
    return into !== undefined && (await repo('document', into.id).byKey(wanted)) !== undefined
  }

  /** Story 460: each group a carried rule names that this site has not got: staged, and said. */
  async function groupsLacking(
    todo: ReadonlyArray<{ change: ChangeBundle }>,
    toldOf: RulesTold,
    madeHere: ReadonlySet<string>,
    person: Principal,
  ): Promise<ChangeConflict[]> {
    const ofPages = todo.flatMap(({ change }) => [
      ...change.pages.flatMap(({ key, action, after, rule: whenMade }) => {
        const rule = after?.access ?? (madeHere.has(normaliseUuid(key)) ? whenMade : undefined)
        return action !== 'delete' && after && rule
          ? [{ change, page: { key, name: after.name }, groups: rule.memberGroups }]
          : []
      }),
      ...(change.rules ?? []).flatMap(({ page, after }) => {
        const told = toldOf.get(page)
        return after && told?.here
          ? [{ change, page: { key: page, name: told.name }, groups: after.memberGroups }]
          : []
      }),
    ])
    const named = [...ofPages, ...(await mediaGroupsNamed(todo, person))]
    if (!named.some((n) => n.groups.length > 0)) return []
    // Members another site holds may not answer: the rule is staged all the same.
    const heldAt = options.membersHeldAt?.()
    const known = await memberGroupNames().catch(() => undefined)
    // Story 494: the site holding the members did not answer: said once, for every such page.
    if (!known) {
      const asked = named.filter((n) => n.groups.length > 0)
      const first = asked[0]
      return heldAt && first
        ? [
            {
              change: first.change.key,
              item: first.page.key,
              says: groupsNotLookedUp(
                heldAt,
                asked.map((n) => n.page.name),
              ),
            },
          ]
        : []
    }
    const here = new Set(known)
    return named.flatMap(({ change, page, groups }) =>
      groups
        .filter((g) => !here.has(g))
        .map((group) => ({
          change: change.key,
          item: page.key,
          says: heldAt
            ? `"${change.name ?? change.key}": ${groupLackingAt(heldAt, page.name, group)}`
            : `"${change.name ?? change.key}": "${page.name}" is for members of "${group}", a group this site does not have: nobody here is in it until someone is.`,
        })),
    )
  }

  /** The media folders and items whose groups a change sets, with those it names of each. */
  async function mediaGroupsNamed(
    todo: ReadonlyArray<{ change: ChangeBundle }>,
    person: Principal,
  ) {
    const set = todo.flatMap(({ change }) =>
      change.files
        .filter((file) => file.path === SETTINGS_MEDIA_ACCESS_FILE)
        .flatMap(({ before, after }) => mediaGroupsSet(before, after))
        .map((rule) => ({ change, ...rule })),
    )
    if (set.length === 0) return []
    const nodes = await repo('media').nodes.byKeys(set.map(({ key }) => key))
    const theirs = await readableNodes(db, person, nodes)
    const here = new Map(
      nodes.map((n) => [normaliseUuid(n.key), theirs.has(n.id) ? (n.text ?? n.key) : HIDDEN_ITEM]),
    )
    return set.flatMap(({ change, key, groups }) => {
      const coming = change.pages.find((page) => normaliseUuid(page.key) === key)?.after?.name
      const name = coming ?? here.get(key)
      return name === undefined ? [] : [{ change, page: { key, name }, groups }]
    })
  }

  /** The member groups a rule here may name. */
  async function memberGroupNames(): Promise<readonly string[]> {
    if (options.memberGroups) return options.memberGroups()
    const rows = await db.q
      .selectFrom('node')
      .select('text')
      .where('node_object_type', '=', ObjectTypes.MemberGroup)
      .execute()
    return rows.map((r) => String(r.text ?? ''))
  }

  /** Story 403: the page's type as this site keys it: by its key, or else by its alias. */
  async function typeKeyHere(
    page: ChangeBundlePage,
    workspace: Workspace,
  ): Promise<string | undefined> {
    const rows = await db.q
      .selectFrom('content_type as t')
      .innerJoin('node as n', 'n.id', 't.node_id')
      // A workspace's type is marked on its type row; its node row is Main's (story 434).
      .select(['n.unique_id', 't.alias', 't.workspace_id'])
      .where((eb) =>
        eb.or([
          eb('n.unique_id', '=', normaliseUuid(page.contentTypeKey)),
          eb('t.alias', '=', page.contentTypeAlias),
        ]),
      )
      .execute()
    const usable = rows.filter(
      (r) => r.workspace_id === null || Number(r.workspace_id) === workspace.id,
    )
    const byKey = usable.find(
      (r) => normaliseUuid(String(r.unique_id)) === normaliseUuid(page.contentTypeKey),
    )
    const found = byKey ?? usable.find((r) => String(r.alias) === page.contentTypeAlias)
    // Story 434: never another workspace's, whose discard it would then stand in the way of.
    return found ? String(found.unique_id) : undefined
  }

  /** Gives media a workspace makes the setting its change says it has, where `here` writes it. */
  async function setMediaAccess(here: DocumentRepository, page: ChangeBundlePage): Promise<void> {
    const setting = page.mediaAccess
    if (page.kind !== 'media' || !setting) return
    const set = await here.setMediaAccess(page.key, {
      readPolicy: parseMediaPolicy(setting.readPolicy),
      writePolicy: parseMediaPolicy(setting.writePolicy),
    })
    if (!set) throw new Error(`Media ${page.key} is not in the workspace that makes it.`)
  }

  /** Story 460: who may see a page in a workspace: as it set it, else as Main has it. */
  async function accessHere(here: DocumentRepository, key: string): Promise<PageAccess | null> {
    const own = await here.workspaceAccess(key)
    return own !== undefined ? own : new PublicAccessRepository(db).ruleOf(key)
  }

  /**
   * What staging a change's pages reads of them all, once (story 607). A page is read ahead as
   * it was before the change reached it; one the job has written is read again.
   */
  function stagingJob(
    workspace: Workspace,
    change: ChangeBundle,
    madeHere: Set<string>,
    person: Principal,
    /** What it takes was weighed against this workspace, so nothing of it is left behind. */
    linked: boolean,
  ) {
    const settled = new ReadAhead()
    const reads = { ...expecting(change.pages.map((p) => p.key)), settled }
    reads.pages.expect(
      'key',
      change.pages.map((p) => p.parentKey),
    )
    reads.pages.expect(
      'value',
      change.pages.flatMap((p) => (p.action === 'delete' ? [] : (p.after?.name ?? []))),
    )
    const orders = new Map<string, string[]>()
    const slot = (page: Pick<ChangeBundlePage, 'kind' | 'parentKey'>) =>
      orderedUnder(page.kind, page.parentKey) ?? ''
    /** The pages it made whose children it has all placed, so none needs reading. */
    const childless = new Set<string>()
    /** Whether the workspace waits to bin a page, or Main has. */
    const isHere = async (page: ChangeBundlePage) => {
      const has = (here?: number) => repo(page.kind, here, reads).nodes.byKey(page.key)
      return Boolean((await has()) ?? (await has(workspace.id)))
    }
    const inBin = async (page: ChangeBundlePage) => {
      for (const here of [false, true]) {
        const node = await repo(page.kind, here ? workspace.id : undefined, reads).nodes.byKey(
          page.key,
        )
        if (node && (node.trashed || (await job.waitsForBin(node.id)))) return true
      }
      return false
    }
    let binned: Promise<Set<number>> | undefined
    /** Story 793: the pages staged that stay down, by key, and those left as they are here. */
    const notLive = new Map<string, string>()
    const left: ChangeConflict[] = []
    /** Story 1043: the pages with something of the change's not taken here. */
    const keptBack = new Set<string>()
    const going = new Set(
      change.pages.flatMap((p) => (p.action === 'delete' ? [normaliseUuid(p.key)] : [])),
    )
    const job = {
      person,
      linked,
      /** Whether the change deletes it, so that it stands in the way of no other. */
      deletes: (key: string) => going.has(normaliseUuid(key)),
      settled,
      keptBack,
      notLive,
      left,
      down(page: ChangeBundlePage) {
        notLive.set(normaliseUuid(page.key), page.after?.name ?? page.key)
      },
      /** What was live there is not all of what it carries, so what is live here stays. */
      leave(page: ChangeBundlePage, says: string) {
        const name = `"${page.after?.name ?? page.key}"`
        left.push({
          change: change.key,
          item: name,
          says: `"${change.name ?? change.key}": ${name} ${says}`,
        })
      },
      /**
       * The pages from `at` that can be staged in one transaction (story 615): of one kind,
       * made or edited where they are, and nothing else asked of them.
       */
      async together(
        ordered: readonly ChangeBundlePage[],
        at: number,
        filing: Filing,
      ): Promise<ChangeBundlePage[]> {
        const run: ChangeBundlePage[] = []
        for (const page of ordered.slice(at, at + PAGES_TOGETHER)) {
          if (
            page.kind !== ordered[at]?.kind ||
            page.action === 'delete' ||
            page.restored ||
            page.draftAfter ||
            page.beforeParentKey !== undefined ||
            page.before?.access !== undefined ||
            page.after?.access !== undefined ||
            (page.rule && !(await isHere(page))) ||
            (page.action === 'update' && !sameLiveness(page)) ||
            (await filing.lacks(page)) ||
            (await inBin(page))
          )
            break
          run.push(page)
        }
        return run.length > 1 ? run : []
      },
      /** What it knows of the pages' order now, and the way back to it if a set is undone. */
      mark(): () => void {
        const then = [...orders].map(([parent, keys]) => [parent, [...keys]] as [string, string[]])
        const without = [...childless]
        const down = [...notLive]
        const said = left.length
        return () => {
          notLive.clear()
          for (const [key, name] of down) notLive.set(key, name)
          left.length = said
          orders.clear()
          for (const [parent, keys] of then) orders.set(parent, keys)
          childless.clear()
          for (const key of without) childless.add(key)
        }
      },
      /** A page was made, with no children yet. */
      made(page: ChangeBundlePage) {
        childless.add(normaliseUuid(page.key))
        madeHere.add(normaliseUuid(page.key))
      },
      /** A page as it stood before the job wrote it. */
      read: (kind: PageKind, here = false) => repo(kind, here ? workspace.id : undefined, reads),
      pages: reads.pages,
      /** A page was dealt with: what was read of it, and of those beneath it, is let go. */
      async staged(page: ChangeBundlePage, failed: boolean) {
        // Made and not placed, or not placed at all: its parent's order is read again.
        if (failed || !page.siblings) {
          orders.delete(slot(page))
          childless.delete(slot(page))
        }
        const places =
          page.action === 'delete' || page.restored || page.beforeParentKey !== undefined
        if (places) {
          orders.clear()
          childless.clear()
          binned = undefined
          const node = await repo(page.kind, workspace.id).nodes.byKey(page.key)
          if (node)
            for (const row of await db.q
              .selectFrom('node')
              .select(['id', 'unique_id'])
              .where('path', 'like', `${node.path},%`)
              .execute()) {
              reads.pages.forget('id', Number(row.id))
              reads.pages.forget('key', normaliseUuid(String(row.unique_id)))
            }
        }
        const held = await reads.pages.peek<NodeRow>('key', `node:${workspace.id}`, page.key)
        if (held) reads.pages.forget('id', held.id)
        reads.pages.forget('key', normaliseUuid(page.key))
      },
      /** A parent's children in order, with the page just made beneath it. */
      async among(here: DocumentRepository, page: ChangeBundlePage): Promise<string[]> {
        if (childless.delete(slot(page))) orders.set(slot(page), [])
        const held = orders.get(slot(page))
        if (held && !page.restored && page.beforeParentKey === undefined) {
          const key = normaliseUuid(page.key)
          if (!held.includes(key)) held.push(key)
          return held
        }
        const found = await inTheirOrder(here, page.parentKey)
        orders.set(slot(page), found)
        return found
      },
      sorted: (page: ChangeBundlePage, order: string[]) => orders.set(slot(page), order),
      /** The order beneath its parent changed otherwise, as did what waits for the bin. */
      reordered(page: ChangeBundlePage) {
        orders.delete(slot(page))
        binned = undefined
      },
      /** Whether a page waits for the recycle bin in the workspace. */
      async waitsForBin(nodeId: number): Promise<boolean> {
        binned ??= new WorkspaceRepository(db)
          .pending(workspace.id)
          .then(
            (pending) => new Set(pending.filter((p) => p.kind === 'trash').map((p) => p.nodeId)),
          )
        return (await binned).has(nodeId)
      },
    }
    return job
  }

  /**
   * Stages the first of `run` in one transaction, as many as can be, and answers how many. One
   * that cannot be undoes the rest with it, so those before it are staged again without it, and
   * it is left for `stagePage` to say what is wrong.
   */
  async function stageTogether(
    workspace: Workspace,
    run: readonly ChangeBundlePage[],
    job: ReturnType<typeof stagingJob>,
    says: StagingSays,
  ): Promise<number> {
    let count = run.length
    while (count > 1) {
      const set = run.slice(0, count)
      const said: Array<() => void> = []
      const sorted = new Map<string | null, string[]>()
      const step: { at: StagingStep } = { at: 'read' }
      let done = 0
      const undo = job.mark()
      const together = repo((set[0] as ChangeBundlePage).kind, workspace.id, {
        settled: job.settled,
      })
      try {
        await undoingAlone(() =>
          together.onPages(
            set.flatMap((p) => [p.key, ...(p.parentKey ? [p.parentKey] : [])]).map(normaliseUuid),
            async (pages) => {
              for (const page of set) {
                await stagePage(
                  workspace,
                  page,
                  job,
                  (item, text) => said.push(() => says.conflict(item, text)),
                  (item) => {
                    said.push(() => says.moved(item))
                    return says.waits
                  },
                  step,
                  (key, field, base) => said.push(() => says.differs(key, field, base)),
                  () => says.excused(page),
                  (finding) => said.push(() => says.accept(finding)),
                  undefined,
                  { pages, sorted },
                )
                done++
              }
              for (const [parentKey, keys] of sorted) await inThisOrder(pages, parentKey, keys)
            },
          ),
        )
      } catch (error) {
        if (error instanceof WriteRejectedError) throw error
        undo()
        const page = set[Math.min(done, count - 1)] as ChangeBundlePage
        if (!isRefusal(error)) {
          const facts = {
            page: normaliseUuid(page.key),
            change: says.change,
            step: step.at,
            ...errorKind(error),
          }
          if (says.whole)
            log.error(
              '{page} of the change {change} could not be staged, at {step}: {kind} {where}',
              facts,
            )
          else
            log.warning(
              'Pages of the change {change} are staged again apart: {page} failed among them, at {step}: {kind} {where}',
              facts,
            )
        }
        if (says.whole) {
          const label = `"${page.after?.name ?? page.key}"`
          throw new StagingStopped([
            {
              change: '',
              item: label,
              says: `${label} could not be staged here.`,
              page: normaliseUuid(page.key),
            },
          ])
        }
        // Refused once all were written, any of them may be the one.
        count = done < count ? done : count >> 1
        continue
      }
      for (const say of said) say()
      for (const page of set) await job.staged(page, false)
      return count
    }
    return 0
  }

  /** Story 616: what a change puts in folders Main lacks, kept for the merge to make them. */
  function filingOf(change: ChangeBundle) {
    const carried = new Map((change.folders ?? []).map((f) => [normaliseUuid(f.key), f]))
    const here = new Map<string, Promise<boolean>>()
    const filed: Filed[] = []
    const isHere = (key: string) => {
      const asked = here.get(key) ?? repo('document').nodes.byKey(key).then(Boolean)
      here.set(key, asked)
      return asked
    }
    return {
      filed,
      async lacks(page: ChangeBundlePage): Promise<boolean> {
        const key = page.parentKey ? normaliseUuid(page.parentKey) : undefined
        return key !== undefined && carried.has(key) && !(await isHere(key))
      },
      /** `from` is where staging leaves it until the merge. */
      async file(page: ChangeBundlePage, from: string | null) {
        const folders: Filed['folders'] = []
        let at = page.parentKey ? carried.get(normaliseUuid(page.parentKey)) : undefined
        while (at && !folders.some((f) => f.key === at?.key)) {
          folders.unshift({ key: at.key, name: at.name })
          const above: string | undefined = at.parentKey ? normaliseUuid(at.parentKey) : undefined
          at = above ? carried.get(above) : undefined
          // Story 984: the first of them goes in the folder here that it was brought into.
          const here = above && !at ? await repo('document').nodes.byKey(above) : undefined
          if (here && !here.trashed)
            folders.unshift({ key: here.key, name: here.text ?? '', here: true })
        }
        filed.push({
          key: normaliseUuid(page.key),
          kind: page.kind as Filed['kind'],
          from,
          folders,
        })
      },
    }
  }

  async function stagePage(
    workspace: Workspace,
    page: ChangeBundlePage,
    job: ReturnType<typeof stagingJob>,
    conflict: (item: string, says: string) => void,
    moved: (item: string) => boolean,
    step: { at: StagingStep } = { at: 'read' },
    /** Story 439: a field this site changed since, brought anyway, with what the change found. */
    differs: (pageKey: string, field: string, base: unknown) => void = () => {},
    /** Story 458: whether this site last changed the page by a change one staged here includes. */
    excused: () => Promise<boolean> = async () => false,
    /** Story 593: a finding of the merge the change answers, accepted for it. */
    accept: (finding: string) => void = () => {},
    /** Story 616: where its folder is not here, so the merge makes it and files the item. */
    filing?: Filing,
    /** Story 615: the set it is staged in, and the order its parents' children are to have. */
    together?: { pages: DocumentRepository; sorted: Map<string | null, string[]> },
  ) {
    const doing = <T>(at: StagingStep, run: () => Promise<T>): Promise<T> => {
      step.at = at
      return run()
    }
    const shared = job.read(page.kind)
    const here = together?.pages ?? repo(page.kind, workspace.id, { settled: job.settled })
    const onPage = (write: (page: DocumentRepository) => Promise<void>) =>
      together ? write(here) : here.onPage(write)
    // Story 421: the workspace first, which holds what changes staged before this one made.
    const held = job.read(page.kind, true)
    const target = (await held.byKey(page.key)) ?? (await shared.byKey(page.key))
    const label = `"${page.after?.name ?? page.before?.name ?? page.key}"`

    const node = await shared.nodes.byKey(page.key)
    const move = (into: string | null) =>
      doing('move', async () => {
        if ((await here.move(page.key, into, { keepNames: true })) !== 'moved')
          throw new InvalidParentError(
            'What it was moved into is not here, is in the recycle bin, or is below it.',
          )
      })
    if (page.action === 'delete') {
      // Story 430: in this site's bin already, there it stays.
      if (!target) return
      if (node?.trashed && !(await comingOut(workspace, node))) {
        const above = await shared.nodes.byId(node.parentId)
        if (page.binned && above?.trashed && above.id > 0) await here.binAtMerge(page.key)
        return
      }
      const now = stateOf(target)
      const nowFields = fieldsOf(now)
      if (page.before?.access !== undefined)
        nowFields.set(ACCESS_FIELD, await accessHere(here, page.key))
      const foundAs = page.foundAs?.flatMap((found) => [found, inItsLanguages(found, now)])
      if (
        !asFound({ ...page, ...(foundAs ? { foundAs } : {}) }, nowFields) &&
        !(await excused()) &&
        !(await leftBehind(page, nowFields, await shared.eventMarkers(page.key)))
      ) {
        moved(label)
        conflict(label, `${label} was changed here since, so it is not deleted.`)
        return
      }
      const users = await usersOf(page, workspace, job.person)
      if (users) {
        conflict(label, `${label} is still used here by ${users}, so it is not deleted.`)
        return
      }
      // Story 430: a change destroys nothing; a blueprint has no bin.
      step.at = 'delete'
      // Story 606: kept until the merge, as a change staged later may bring it back.
      if (page.kind === 'blueprint') await here.delete(page.key)
      else await here.binAtMerge(page.key)
      return
    }

    const after = page.after as ChangePageState
    // One an earlier change made here is as this one leaves it.
    if (target && page.mediaAccess && !node) await doing('change', () => setMediaAccess(here, page))
    if (!target) {
      // Changed by the change, and never made here: the change that made it is missing.
      // Story 411: one restored from the bin, deleted here for good, is made again.
      if (page.action === 'update' && page.before && !page.restored && moved(label)) return
      const rule = after.access === undefined ? page.rule : after.access
      if ((page.kind === 'document' || page.kind === 'blueprint') && rule === undefined) {
        conflict(
          label,
          `${label} isn’t here, and the change doesn’t say who may see it, so it isn’t made. Upgrade the site it comes from, then take the change again.`,
        )
        return
      }
      const waits = await filing?.lacks(page)
      // Story 739: a page's is seen once all of them are staged (`namesMet`).
      const clash =
        waits || page.kind === 'document' ? undefined : await sameAddress(page, after.name, job)
      if (clash) {
        conflict(label, `${label} was made here too, as "${clash}", at the same address.`)
        return
      }
      const contentTypeKey = await job.settled.once(
        `type-here:${page.contentTypeKey}:${page.contentTypeAlias}`,
        () => typeKeyHere(page, workspace),
      )
      if (!contentTypeKey) {
        conflict(
          label,
          `${label} needs the content type ${page.contentTypeAlias ?? page.contentTypeKey}, which this site does not have: stage the change that makes it first.`,
        )
        return
      }
      step.at = 'make'
      await onPage(async (made) => {
        await made.make({
          key: page.key,
          contentTypeKey,
          parentKey: waits ? null : page.parentKey,
          values: after.values,
          variants: variantsOf(after),
          keepNames: true,
        })
        // Story 793: it goes live with the workspace, unless it was not live where it came from.
        const down = !isPublished(page.kind)
          ? undefined
          : !after.published || page.draft
            ? null
            : after.live &&
              Object.keys(after.names ?? {}).filter((c) => !liveIn(after).has(c.toLowerCase()))
        if (down !== undefined) await doing('publish', () => made.arrivesDown(page.key, down))
        if (down === null) job.down(page)
      })
      if (page.newerDraft && !page.draftAfter) job.leave(page, NEWER_DRAFT_LEFT)
      job.made(page)
      if (waits) await filing?.file(page, null)
      await doing('place', () => placeAmong(here, page, job, together?.sorted))
      // Media the change says no setting of is published as one uploaded where it goes.
      if (page.mediaAccess) await doing('change', () => setMediaAccess(here, page))
      // Story 460: who may see it, as the change left it.
      if (rule) await doing('change', () => here.setWorkspaceAccess(page.key, pageAccess(rule)))
      return
    }

    // Story 430: an earlier change staged here that bins it is undone by one that brings it back.
    const own = await held.nodes.byKey(page.key)
    const comesOut = page.restored === true || !page.binned
    let takenOut = false
    if (comesOut)
      for (const id of new Set([node, own].flatMap((each) => each?.id ?? [])))
        if (await job.waitsForBin(id)) {
          await new WorkspaceRepository(db).takeOut(workspace.id, id, ['trash'])
          takenOut = true
        }
    if (takenOut) {
      job.reordered(page)
      // Story 1164: and is where that change has it among the rest.
      const at = await here.byKey(page.key)
      if (at && (at.parentKey ?? null) === (page.parentKey ?? null))
        await doing('place', () => placeAmong(here, page, job))
    }
    // Story 411: restored from the bin there, and in this site's bin, it comes out here too.
    const inBin = node?.trashed === true && !(await comingOut(workspace, node))
    const binned = inBin && comesOut
    // Story 1045: in the bin where it was changed too, it stays in this one.
    const stays = inBin && !comesOut
    if (node && binned) {
      const parent = page.parentKey ? await shared.nodes.byKey(page.parentKey) : undefined
      if (parent?.trashed && !(await comingOut(workspace, parent))) {
        conflict(label, `${label} is in the recycle bin here, and so is the page it belongs under.`)
        return
      }
      const waits = await filing?.lacks(page)
      await move(waits ? null : page.parentKey)
      if (waits) await filing?.file(page, null)
      const mains = node.workspaceId === null
      await doing('place', () => placeAmong(here, page, job, undefined, mains && !waits))
      // Story 986: what the change did to it besides comes too.
      const goes = after.published && !page.draft
      if (page.restored && !goes && same(fieldsSorted(page.before), fieldsSorted(after))) return
    }
    const now = binned ? ((await here.byKey(page.key)) ?? target) : target
    const nowFields = fieldsOf(stateOf(now))
    // Story 460: who may see it here: as staged before this, else as this site has it.
    if (after.access !== undefined || page.before?.access !== undefined)
      nowFields.set(ACCESS_FIELD, await accessHere(here, page.key))
    const beforeFields = fieldsOf(page.before)
    // Story 1077: taken out of the bin, it is for whom it is here, but never for anyone unasked.
    if (page.restored && page.before?.access === undefined && nowFields.get(ACCESS_FIELD))
      beforeFields.set(ACCESS_FIELD, after.access)
    const afterFields = fieldsOf(after)
    // Named in languages by the change, its single name from before or here says nothing.
    if (namedByLanguage(after))
      for (const fields of [nowFields, beforeFields]) fields.delete('@name')
    const drafted = fieldsOf(page.draftAfter ?? null)
    const taken = new Map<string, unknown>()
    const madeHere = own?.workspaceId === workspace.id
    const live = liveOn(
      page,
      now,
      madeHere && !job.linked && isPublished(page.kind)
        ? await here.workspaceLiveness(page.key)
        : undefined,
    )
    let kept = 0
    const goesUp = after.published && !page.draft
    const published = page.publishes?.cultures
    const others = (page.foundAs ?? []).map(fieldsOf)
    const isOther = (field: string, value: unknown) =>
      field !== ACCESS_FIELD &&
      !(field === '@name' && namedByLanguage(after)) &&
      others.some((state) => same(value, state.get(field)))
    /** Story 1075: left as it was here by a change before this one, which makes it live. */
    const behind = (field: string) => {
      const culture = cultureOf(field)
      const comes = stays || (goesUp && (!culture || !published || published.includes(culture)))
      return comes && isOther(field, nowFields.get(field))
    }
    for (const field of new Set([
      ...beforeFields.keys(),
      ...afterFields.keys(),
      ...others.flatMap((state) => [...state.keys()]),
    ])) {
      const b = beforeFields.get(field)
      const a = afterFields.get(field)
      if (same(a, b) && !behind(field)) continue
      if (live.keeps(field)) {
        kept += 1
        continue
      }
      const n = nowFields.get(field)
      if (same(n, a)) continue
      const known =
        same(n, b) ||
        isOther(field, n) ||
        (page.draftAfter !== undefined && same(n, drafted.get(field)))
      if (known || (await excused())) taken.set(field, a)
      else {
        // Story 439: brought in, its base what the change found, so the merge asks which.
        // A change this site lacks is named too, as the likely reason it differs.
        moved(label)
        taken.set(field, a)
        differs(page.key, mergeFieldOf(field), b)
        conflict(
          label,
          `${label}: ${fieldSaid(field)} was changed here since. Choose which to keep in the workspace's conflicts.`,
        )
      }
    }
    if (page.newerDraft) {
      if (!page.draftAfter) job.leave(page, NEWER_DRAFT_LEFT)
    } else if (live.kept && (kept > 0 || taken.size === 0)) {
      job.leave(page, page.draft ? NEWER_DRAFT_KEPT : NOT_LIVE_KEPT)
      if (kept > 0) job.keptBack.add(normaliseUuid(page.key))
    }
    // Story 460: the rule goes on the staged copy as it is, beside the page's content.
    const rule = taken.get(ACCESS_FIELD) as PageAccess | null | undefined
    const ruleTaken = taken.delete(ACCESS_FIELD)
    const save = async (to: DocumentRepository) => {
      if (ruleTaken) await doing('change', () => to.setWorkspaceAccess(page.key, rule ?? null))
      if (taken.size === 0) return
      const values: ChangeValue[] = now.values.map((v) =>
        taken.has(fieldOf(v)) ? { ...v, value: taken.get(fieldOf(v)) } : v,
      )
      for (const v of after.values)
        if (taken.has(fieldOf(v)) && !values.some((x) => fieldOf(x) === fieldOf(v))) values.push(v)
      const variants = now.variants.map((v) => ({
        culture: v.culture,
        segment: v.segment,
        name: String(
          taken.get(v.culture ? `@name:${v.culture}` : '@name') ??
            (v.culture === null ? taken.get('@name') : undefined) ??
            // Story 581: a language of media taken away there goes here too.
            (page.kind === 'media' && taken.has(`@name:${v.culture}`) ? '' : v.name),
        ),
      }))
      for (const [culture, name] of Object.entries(after.names ?? {}))
        if (taken.has(`@name:${culture}`) && !variants.some((v) => v.culture === culture))
          variants.push({ culture, segment: null, name })
      step.at = 'change'
      await to.update(
        {
          key: page.key,
          contentTypeKey: now.contentTypeKey,
          parentKey: now.parentKey,
          values: values as never,
          variants,
          keepNames: true,
        },
        { answer: false },
      )
    }
    const placed = !inBin && page.beforeParentKey !== undefined && now.parentKey !== page.parentKey
    await save(here)
    if (stays) {
      job.leave(page, STAYS_BINNED)
      accept(`in-recycle-bin:${page.key}`)
      return
    }
    if (placed) {
      // Story 606: taken out of the bin there, a page made here still stands where it was made.
      const outOfBin = page.restored === true && own?.workspaceId === workspace.id
      if (now.parentKey === page.beforeParentKey || outOfBin || (await excused())) {
        if (await filing?.lacks(page)) await filing?.file(page, now.parentKey)
        else {
          await move(page.parentKey)
          await doing('place', () => placeAmong(here, page, job))
        }
      } else {
        moved(label)
        conflict(label, `${label} was moved here since.`)
      }
    }
    if (!isPublished(page.kind)) return
    // Story 593: published by the change and nothing else, as an approval publishes: what
    // is here is published, when it is what the change published.
    const goes = after.published && !page.draft
    const alike = contentOf(stateOf(now)) === contentOf(after)
    let back = live.back === undefined && binned && goes ? null : live.back
    if (page.before && goes && taken.size === 0) {
      const cultures = page.publishes?.cultures ?? null
      const waits = now.published
        ? (page.publishes !== undefined || !page.before.published) &&
          (cultures
            ? now.variants.some(
                (v) => v.culture && cultures.includes(v.culture) && v.state !== 'Published',
              )
            : now.edited)
        : live.back !== undefined
      if (waits && alike) {
        if (now.published)
          await doing('publish', () =>
            here.publish(page.key, cultures, { answer: false, beneathUnpublished: true }),
          )
        accept(`publishes-shared-draft:${page.key}`)
      } else if (waits && (!page.before.published || sameContent(page))) {
        back = undefined
        moved(label)
        conflict(label, `${label} was changed here since, so it is not published.`)
      }
    }
    // Story 793: made live there, it is brought back here; it stays down here otherwise.
    if (back !== undefined)
      await doing('publish', () =>
        here.bringBack(page.key, back ?? null, { beneathUnpublished: true }),
      )
    // Story 411: unpublished by the change, and published here, it is unpublished here too.
    if (live.off !== undefined)
      await doing('unpublish', async () => {
        // Brought back by a change before this one, it is published in the workspace too.
        if (!madeHere || now.published) await here.unpublish(page.key, live.off ?? null)
        if (madeHere) await here.arrivesDown(page.key, live.off)
      })
    if (live.arrives.length > 0) await here.arrivesDown(page.key, live.arrives)
    if (!now.published && (await here.workspaceLiveness(page.key))?.live === false) job.down(page)
  }

  /** Whether an item is as a change found it, or each field as another site may have it (story 1075). */
  const asFound = (page: ChangeBundlePage, now: ReadonlyMap<string, unknown>): boolean =>
    notAsFound(page, now).length === 0

  const notAsFound = (page: ChangeBundlePage, now: ReadonlyMap<string, unknown>): string[] => {
    const found = fieldsOf(page.before)
    const others = (page.foundAs ?? []).map(fieldsOf)
    return [...new Set([...now.keys(), ...found.keys()])].filter(
      (field) =>
        !same(now.get(field), found.get(field)) &&
        (field === ACCESS_FIELD || !others.some((state) => same(now.get(field), state.get(field)))),
    )
  }

  /**
   * Story 1076: the draft a change leaves beside what it makes live, over this site's own item:
   * only what differs there between the two is the draft's.
   */
  async function draftBeside(
    workspace: Workspace,
    page: ChangeBundlePage,
  ): Promise<StagedDraft | undefined> {
    if (!page.draftAfter || !page.after) return undefined
    const here = repo(page.kind, workspace.id)
    const now = await here.byKey(page.key)
    if (!now || !(await here.workspaceLiveness(page.key))?.live) return undefined
    const [live, draft] = [fieldsOf(page.after), fieldsOf(page.draftAfter)]
    const differs = (field: string) => !same(live.get(field), draft.get(field))
    return {
      key: normaliseUuid(page.key),
      kind: page.kind,
      over: draftOver(now),
      values: [
        ...now.values.filter((v) => !differs(fieldOf(v))),
        ...page.draftAfter.values.filter((v) => differs(fieldOf(v))),
      ] as StagedDraft['values'],
      variants: now.variants.map(({ culture, segment, name }) => {
        const field = culture ? `@name:${culture}` : '@name'
        return { culture, segment, name: String((differs(field) && draft.get(field)) || name) }
      }),
    }
  }

  /**
   * Story 1077: who may see a page its change also takes away, so that it is for the same people
   * once it is out of this site's recycle bin; not of one that isn't deleted here, by whatever
   * change (story 1375). Answers what whoever takes it is to know.
   */
  async function stageRule(
    workspace: Workspace,
    change: ChangeBundle,
    { page: key, before, after }: ChangeRule,
    label: string,
    conflict: (item: string, says: string) => void,
    accept: (finding: string) => void,
  ): Promise<string | undefined> {
    const node = await repo('document').nodes.byKey(key)
    if (!node) return
    const here = repo('document', workspace.id)
    const now = await accessHere(here, key)
    if (same(now, after)) return
    const deletes = new Set(
      change.pages.flatMap((p) => (p.action === 'delete' ? [normaliseUuid(p.key)] : [])),
    )
    if (!(await goesHere(workspace, node))) {
      const above = await repo('document').nodes.byIds(node.path.split(',').map(Number))
      // Its deletion, or that of what it is in, is a conflict that was said.
      if (![node, ...above].some((each) => deletes.has(normaliseUuid(each.key))))
        conflict(label, `${label} isn’t deleted here, so who may see it stays as it is.`)
      return
    }
    if (!same(now, before)) {
      conflict(
        label,
        node.trashed || deletes.size === 0
          ? `${label}: who may see it was changed here since, so it stays as it is.`
          : `${label}: who may see it was changed here since, so it is not deleted.`,
      )
      return
    }
    await here.setWorkspaceAccess(key, after && pageAccess(after))
    if (node.trashed) accept(`in-recycle-bin:${key}`)
    return after
      ? `Who may see ${label} was changed before it was deleted, and holds once it is out of the recycle bin.`
      : `${label} is for everyone once it is out of the recycle bin.`
  }

  /** Whether a page of Main is in the recycle bin and stays there, or a workspace puts it there. */
  async function goesHere(workspace: Workspace, node: NodeRow): Promise<boolean> {
    if (node.trashed) return !(await comingOut(workspace, node))
    const branch = new Set(node.path.split(',').map(Number)).add(node.id)
    return (await new WorkspaceRepository(db).pending(workspace.id)).some(
      (p) => (p.kind === 'trash' || p.kind === 'delete') && branch.has(p.nodeId),
    )
  }

  /** Story 1077: the pages `rules` names, as the change names them or as this person may be told. */
  async function rulesTold(
    todo: ReadonlyArray<{ change: ChangeBundle }>,
    person: Principal,
  ): Promise<RulesTold> {
    const keys = todo.flatMap(({ change }) => (change.rules ?? []).map((rule) => rule.page))
    if (keys.length === 0) return new Map()
    const nodes = await repo('document').nodes.byKeys(keys)
    const theirs = await readableNodes(db, person, nodes)
    const here = new Map(
      nodes.map((n) => [normaliseUuid(n.key), theirs.has(n.id) ? (n.text ?? n.key) : HIDDEN_PAGE]),
    )
    const carried = new Map(
      todo.flatMap(({ change }) =>
        change.pages.map((p) => [normaliseUuid(p.key), p.after?.name ?? p.before?.name] as const),
      ),
    )
    return new Map(
      keys.map((key) => [
        key,
        {
          name: carried.get(normaliseUuid(key)) ?? here.get(normaliseUuid(key)) ?? key,
          here: here.has(normaliseUuid(key)),
        },
      ]),
    )
  }

  /** A parent's children as what was staged before leaves them, by key, in order (stories 1164, 1298). */
  const inTheirOrder = async (here: DocumentRepository, parentKey: string | null) =>
    (await here.leftBelow(parentKey)).map(({ node }) => normaliseUuid(node.key))

  /** Gives a parent's children numbers in the workspace: one it moves there has its own with the move. */
  async function numbered(
    here: DocumentRepository,
    parentKey: string | null,
    numbers: ReadonlyArray<{ key: string; at: number }>,
  ) {
    const left = await here.leftBelow(parentKey)
    const moved = new Set(
      left.flatMap(({ node, as }) => (as === 'moved' ? [normaliseUuid(node.key)] : [])),
    )
    for (const { key, at } of numbers)
      if (moved.has(key)) await here.move(key, parentKey, { keepNames: true, sortOrder: at })
    const places = numbers.filter(({ key }) => !moved.has(key))
    // The number of one it made is part of an order of them all (`allPlaces`).
    const makes = left.some(
      ({ node, as }) => as === 'made' && places.some(({ key }) => key === normaliseUuid(node.key)),
    )
    if (makes) {
      const named = new Set(places.map(({ key }) => key))
      for (const { node, as, at } of left) {
        const key = normaliseUuid(node.key)
        if (as !== 'moved' && at !== null && !named.has(key)) places.push({ key, at })
      }
      // One it moves away is named too, after the rest, or they would all be numbered afresh.
      const listed = new Set(left.map(({ node }) => node.id))
      let after = Math.max(...places.map(({ at }) => at))
      for (const node of await here.everyChild(parentKey))
        if (!listed.has(node.id)) places.push({ key: normaliseUuid(node.key), at: ++after })
    }
    if (places.length > 0)
      await here.sort(
        parentKey,
        places.map(({ key, at }) => ({ key, sortOrder: at })),
        { exact: true },
      )
  }
  const inThisOrder = (
    here: DocumentRepository,
    parentKey: string | null,
    keys: readonly string[],
  ) =>
    numbered(
      here,
      parentKey,
      keys.map((key, at) => ({ key, at })),
    )

  /**
   * Story 425: a page a change made or moved, put where it stood among its parent's
   * children there: after the nearest one before it that this site has, else before the
   * nearest after it. The others keep their order, and it is never a conflict.
   */
  async function placeAmong(
    here: DocumentRepository,
    page: ChangeBundlePage,
    job: ReturnType<typeof stagingJob>,
    /** Where the order is kept, to be set once for them all. */
    sorted?: Map<string | null, string[]>,
    /** Main's, on its way out of the recycle bin: its place goes with the move. */
    leavesBin = false,
  ) {
    if (!page.siblings || !isOrdered(page.kind)) return
    const key = normaliseUuid(page.key)
    const now = await job.among(here, page)
    const wanted = page.siblings.map(normaliseUuid)
    const at = wanted.indexOf(key)
    if (at < 0 || !(leavesBin || now.includes(key))) return
    const next = placedIn(now, key, wanted)
    if (!next) return
    if (leavesBin) {
      const left = new Map(
        (await here.leftBelow(page.parentKey)).map((one) => [normaliseUuid(one.node.key), one]),
      )
      const group = left.get(key)?.node.treeGroup
      const standing = next.flatMap((k) => {
        const one = left.get(k)
        return one
          ? [{ key: k, given: one.as !== 'main', at: one.at, group: one.node.treeGroup }]
          : []
      })
      const apart = standing.filter((one) => one.group !== group && one.given)
      await numbered(
        here,
        page.parentKey,
        numbersAround(
          standing.filter((one) => one.group === group),
          key,
          new Set(apart.flatMap((one) => one.at ?? [])),
        ),
      )
      return job.sorted(page, next)
    }
    if (next.join() === now.join()) return
    if (sorted) sorted.set(page.parentKey, next)
    else await inThisOrder(here, page.parentKey, next)
    job.sorted(page, next)
  }

  /**
   * Story 411: a parent's children put in the order a change set, those this site has in
   * that order and the rest after; a parent reordered here since the change began is a
   * conflict, as a moved page is. Story 425: not where content is locked, where nobody
   * reorders and another order is only pages having arrived in another.
   */
  async function stageOrder(
    workspace: Workspace,
    order: ChangeOrder,
    conflict: (item: string, says: string) => void,
  ) {
    const place = await orderPlace(db, order.parentKey)
    if (!place) return
    const { kind, parentKey } = place
    const here = repo(kind, workspace.id)
    const parent = parentKey ? await here.nodes.byKey(parentKey) : undefined
    if (parent?.workspaceId && parent.workspaceId !== workspace.id) return
    const left = await here.leftBelow(parentKey)
    const now = left.map(({ node }) => normaliseUuid(node.key))
    const wanted = order.keys.map(normaliseUuid)
    const found = new Set(order.before.map(normaliseUuid))
    const both = now.filter((k) => found.has(k))
    // One the workspace brings there without a place has no order here yet: it is no reorder of this site's.
    const placed = new Set(
      left.flatMap(({ node, at }) => (at === null ? [] : [normaliseUuid(node.key)])),
    )
    const seq = (keys: readonly string[], of: readonly string[]) => {
      const among = new Set(of)
      return keys.filter((k) => among.has(k)).join()
    }
    if (seq(now, both) === seq(wanted, both)) return
    const ordered = both.filter((k) => placed.has(k))
    if (
      // Nobody puts the Library in order: where it stands otherwise, its items came in another.
      kind !== 'element' &&
      !options.locked?.() &&
      seq(now, ordered) !== seq(order.before.map(normaliseUuid), ordered)
    ) {
      const above = kind === 'document' && parentKey ? await here.byKey(parentKey) : undefined
      const name =
        (above?.variants.find((v) => v.culture === null) ?? above?.variants[0])?.name ??
        parent?.text ??
        parentKey
      const named = parentKey ? `"${name}"` : TOP_LEVEL[kind]
      const what = kind === 'document' ? 'pages' : 'items'
      conflict(named, `${named}'s ${what} were put in another order here since.`)
      return
    }
    const present = new Set(now)
    const next = [
      ...wanted.filter((k) => present.has(k)),
      ...now.filter((k) => !wanted.includes(k)),
    ]
    await inThisOrder(here, parentKey, next)
  }

  /** Whether the workspace takes the page, or one above it, out of the bin. */
  async function comingOut(workspace: Workspace, node: { id: number; path: string }) {
    const branch = new Set(node.path.split(',').map(Number)).add(node.id)
    return (await new WorkspaceRepository(db).pending(workspace.id)).some(
      (p) => p.kind === 'move' && branch.has(p.nodeId),
    )
  }

  /**
   * Story 1044: whether a page differs from what a change found only by what an earlier release
   * left out: this site holds the change before it, and nothing that wrote the page since it was made
   * was written here, under what was taken since (story 1129).
   */
  async function leftBehind(
    page: ChangeBundlePage,
    now: ReadonlyMap<string, unknown>,
    stands: { head?: number | null } | undefined,
  ): Promise<boolean> {
    if (!page.lastChange || !stands?.head) return false
    const rows = await db.q
      .selectFrom('content_transfer_change as c')
      .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
      .select(['r.change_key', 'c.action', 'c.event_id', 'c.before_event_id'])
      .where('c.node_key', '=', normaliseUuid(page.key))
      .where('r.status', '=', 'applied')
      // One that only took it down, or moved it, found the text there.
      .where((eb) =>
        eb.or([
          eb('c.before_event_id', 'is', null),
          eb('c.before_event_id', '<>', eb.ref('c.event_id')),
        ]),
      )
      .orderBy('c.id', 'desc')
      .execute()
    const wrote = new Map(rows.toReversed().map((row) => [Number(row.event_id), row] as const))
    const since: string[] = []
    let at = wrote.get(stands.head)
    while (at && at.action !== 'create') {
      if (!at.change_key || !at.before_event_id) return false
      since.push(normaliseUuid(String(at.change_key)))
      const before = Number(at.before_event_id)
      if (before >= Number(at.event_id)) return false
      at = wrote.get(before)
      // No change holds it, as an edit of media in Main: it may be how the item was made.
      if (!at && !(await stillAsMade(page, notAsFound(page, now), before))) return false
    }
    if (since.length === 0) return false
    const changes = new ChangeRepository(db)
    const taken = await changes.takenFromElsewhere(since)
    return (
      since.every((key) => taken.has(key)) &&
      (await changes.held([page.lastChange])).has(normaliseUuid(page.lastChange))
    )
  }

  /** Whether these fields of an item were, at a version, as they were in its first. */
  async function stillAsMade(
    page: ChangeBundlePage,
    fields: readonly string[],
    version: number,
  ): Promise<boolean> {
    const node = await repo(page.kind).nodes.byKey(page.key)
    if (!node || fields.includes(ACCESS_FIELD)) return false
    const first = await db.q
      .selectFrom('content_version')
      .select((eb) => eb.fn.min('id').as('id'))
      .where('node_id', '=', node.id)
      .where('workspace_id', 'is', null)
      .executeTakeFirst()
    // What a cleanup deleted is still listed here, so the first version left need not be the first.
    const cleaned = await db.q
      .selectFrom('content_version_record')
      .select((eb) => eb.fn.min('version_id').as('id'))
      .where('node_id', '=', node.id)
      .where('workspace_id', 'is', null)
      .executeTakeFirst()
    if (!first?.id || (cleaned?.id && Number(cleaned.id) < Number(first.id))) return false
    const [made, then] = [
      await stateAt(page.kind, Number(first.id)),
      await stateAt(page.kind, version),
    ]
    if (!made || !then) return false
    const [was, stood] = [fieldsOf(stateOf(made)), fieldsOf(stateOf(then))]
    return fields.every((field) => same(was.get(field), stood.get(field)))
  }

  /**
   * What names the page in a value in use outside it and its branch, draft or published, or in
   * another open workspace, named where they may open it; undefined for nothing. Not what is in
   * the recycle bin (story 1041).
   */
  async function usersOf(
    page: ChangeBundlePage,
    workspace: Workspace,
    person: Principal,
  ): Promise<string | undefined> {
    const users = new Map<number, string>()
    const going = await repo(page.kind).nodes.byKey(page.key)
    const inside = (path: string) => going && `${path},`.startsWith(`${going.path},`)
    const rows = await valuesNaming(db, page.key)
      .select([
        'pv.id',
        'pv.node_id',
        'pv.property_type_id',
        'pv.language_id',
        'pv.segment',
        'pv.environment',
        'pv.event_id',
        'pv.is_current',
        'n.unique_id',
        'n.path',
        'n.text',
      ])
      .where('pv.workspace_id', 'is', null)
      .where('n.trashed', '=', db.dialect.boolValue(false) as boolean)
      .execute()
    for (const row of rows) {
      if (inside(String(row.path))) continue
      const id = Number(row.node_id)
      if (users.has(id)) continue
      const name = JSON.stringify(row.text ?? String(row.unique_id))
      if (fromDbBool(row.is_current)) {
        users.set(id, name)
        continue
      }
      const published = (await repo('document').eventMarkers(String(row.unique_id)))?.published
      if (published === undefined || Number(row.event_id) > published) continue
      // The published value is the latest at or before the published event.
      const later = await db.q
        .selectFrom('property_value')
        .select('id')
        .where('workspace_id', 'is', null)
        .where('node_id', '=', row.node_id)
        .where('property_type_id', '=', row.property_type_id)
        .where('language_id', row.language_id === null ? 'is' : '=', row.language_id)
        .where('segment', row.segment === null ? 'is' : '=', row.segment)
        .where('environment', row.environment === null ? 'is' : '=', row.environment)
        .where('event_id', '<=', published)
        .where('id', '>', row.id)
        .executeTakeFirst()
      if (!later) users.set(id, name)
    }
    const theirs = await valuesNaming(db, page.key)
      .innerJoin('workspace as w', 'w.id', 'pv.workspace_id')
      .select('w.id')
      .distinct()
      .where('w.state', '=', 'open')
      .where('w.id', '<>', workspace.id)
      .execute()
    for (const other of theirs) {
      const scope = { workspace: Number(other.id) }
      const nodes = new NodeRepository(db, scope)
      for (const user of (await new ReferenceRepository(db, scope).referencedBy(page.key, 0, 50))
        .items) {
        const own = await nodes.byKey(user.key)
        if (!own || own.trashed || inside(own.path) || users.has(own.id)) continue
        users.set(own.id, `${JSON.stringify(user.name ?? user.key)} in another workspace`)
      }
    }
    if (users.size === 0) return undefined
    const all = [...users].map(([id, name]) => ({ id, name }))
    const open = await openable(db, person, all)
    const few = open.slice(0, 5).map(({ name }) => name)
    const more = open.length - few.length
    return namesJoined([...few, ...(more > 0 ? [`${more} more`] : [])], all.length - open.length)
  }

  /** The name of another item already at the address a new one would take. */
  async function sameAddress(
    page: ChangeBundlePage,
    name: string,
    job: ReturnType<typeof stagingJob>,
  ): Promise<string | undefined> {
    const shared = job.read(page.kind)
    const parent = page.parentKey ? await shared.nodes.byKey(page.parentKey) : undefined
    const siblings =
      (await job.pages.one('value', `named:${page.kind}`, name, async (names) =>
        grouped(
          await db.q
            .selectFrom('node')
            .select(['unique_id', 'text', 'parent_id'])
            .where('workspace_id', 'is', null)
            .where('text', 'in', names)
            // Story 593: an item beside its own kind, not beside the type it shares a name with.
            .where('node_object_type', '=', PAGE_OBJECT_TYPES[page.kind])
            .execute(),
          (row) => String(row.text),
        ),
      )) ?? []
    // Story 436: Main's, as the siblings it is compared with are.
    const folder = parent?.objectType === (FOLDER_TYPES as Record<string, string>)[page.kind]
    const parentId = parent && (folder || shared.sees(parent)) ? parent.id : -1
    const clash = siblings.find(
      (s) =>
        Number(s.parent_id) === Number(parentId) &&
        normaliseUuid(String(s.unique_id)) !== page.key &&
        !job.deletes(String(s.unique_id)),
    )
    return clash ? String(clash.text) : undefined
  }

  /**
   * Story 739: the pages these changes made, renamed or moved beside another of the same name,
   * as the workspace has them all now. One beside a page the changes did not bring is a conflict
   * and keeps its name until either has another, as where it came from it has that name. Two the
   * changes brought together were so where they came from, and stay so.
   */
  async function namesMet(
    workspace: Workspace,
    changes: readonly ChangeBundle[],
    made: ReadonlySet<string>,
  ) {
    const conflicts: ChangeConflict[] = []
    const of = new Map<string, { beside: string[]; together: string[] }>()
    /** Each page brought, by which change, and the languages it was named in; all when undefined. */
    const brought = new Map<string, { change: ChangeBundle; named?: Set<string | null> }>()
    for (const change of changes)
      for (const page of change.pages) {
        const key = normaliseUuid(page.key)
        if (page.kind !== 'document' || !page.after || (brought.has(key) && made.has(key))) continue
        if (made.has(key) || page.beforeParentKey !== undefined) {
          brought.set(key, { change })
          continue
        }
        const before = page.before ? variantsOf(page.before) : []
        const earlier = brought.get(key)
        const named = new Set(
          variantsOf(page.after)
            .filter((v) => nameIn(before, v.culture) !== v.name)
            .map((v) => v.culture),
        )
        if (named.size === 0 || (earlier && !earlier.named)) continue
        brought.set(key, { change, named: named.union(earlier?.named ?? new Set()) })
      }
    if (brought.size === 0) return { conflicts, of }
    const here = repo('document', workspace.id)
    const parents = new Set(
      (await new WorkspaceRepository(db).pending(workspace.id)).flatMap((p) =>
        p.kind === 'move' && p.targetParentId !== null ? [p.targetParentId] : [],
      ),
    )
    for (const keys of inChunks(brought.keys()))
      for (const node of await here.nodes.byKeys(keys)) parents.add(node.parentId)
    const below = grouped(await here.pagesBelow([...parents]), (page) => page.parentId)
    for (const pages of below.values()) {
      const others = new NamesThere(pages.flatMap((p) => (brought.has(p.key) ? [] : [p.names])))
      const fellows = pages.filter((p) => brought.has(p.key))
      const sharing = new Set<string>()
      for (const some of [fellows, [...fellows].reverse()]) {
        const before = new NamesThere()
        for (const page of some) {
          if (page.names.some((n) => before.has(n))) sharing.add(page.key)
          before.add(page.names)
        }
      }
      for (const page of fellows) {
        const { change, named } = brought.get(page.key) as {
          change: ChangeBundle
          named?: Set<string | null>
        }
        const gave = page.names.filter((n) => !named || named.has(n.culture))
        const met = gave.find((n) => others.has(n))
        const entry = of.get(change.key) ?? { beside: [], together: [] }
        of.set(change.key, entry)
        if (met && !(await alreadySo(page))) {
          entry.beside.push(page.key)
          conflicts.push({
            change: change.key,
            item: `"${met.name}"`,
            says: `"${change.name ?? change.key}": ${
              made.has(page.key)
                ? `"${met.name}" was made here too, as "${met.name}", at the same address.`
                : `"${met.name}" is at the address of another page here.`
            }`,
          })
        }
        if (sharing.has(page.key)) entry.together.push(page.key)
      }
    }
    return { conflicts, of }
  }

  /** Whether Main has a page where the workspace has it, and called as it is there. */
  async function alreadySo(page: PageBelow): Promise<boolean> {
    const main = repo('document')
    const node = await main.nodes.byKey(page.key)
    if (!node || !main.sees(node) || node.parentId !== page.parentId) return false
    const names = await main.names(page.key)
    return page.names.every((n) => nameIn(names, n.culture) === n.name)
  }

  /**
   * Applies changes: staged, then merged. Anything refused leaves the workspace
   * holding them, open to edit, and changes nothing here.
   */
  async function apply(
    bundles: ReadonlyArray<{ change: ChangeBundle; media: CarriedMedia }>,
    principal: Principal,
    run: { userId?: number; accepted?: readonly string[]; publishes?: boolean },
  ): Promise<ApplyOutcome> {
    const staged = await stage(bundles, principal, undefined, false, true)
    if (staged.refused)
      return { ok: false, skipped: staged.skipped, conflicts: staged.conflicts, workspace: null }
    const workspace = staged.workspace
    if (!workspace)
      return {
        ok: true,
        skipped: staged.skipped,
        changeId: null,
        ...(staged.notes ? { notes: staged.notes } : {}),
      }
    if (staged.accept) run = { ...run, accepted: [...(run.accepted ?? []), ...staged.accept] }
    // Story 457: left locked, to be rejected, sent back, or opened to work in.
    if (staged.conflicts.length > 0)
      return {
        ok: false,
        skipped: staged.skipped,
        conflicts: staged.conflicts,
        workspace: workspace.key,
      }
    /** Story 860: published at once, it is refused whole where nothing may be written since. */
    const orNothing = async <T>(work: () => Promise<T>): Promise<T> => {
      try {
        return await work()
      } catch (error) {
        const refused = asStagingUnavailable(error)
        if (refused instanceof StagingUnavailable) {
          await new WorkspaceFileRepository(db).discard(workspace.id)
          await new WorkspaceRepository(db).discard(workspace.id, principal.id, { quiet: true })
          await sweepStaged(db, options.media.store)
        }
        throw refused
      }
    }
    // Story 695: what a workflow covers here goes through it, rather than being refused.
    // With nothing in it to publish or approve, it is only recorded (story 1204).
    const nothing = bundles.every(({ change }) => holdsNothingElse(change))
    const sent = nothing
      ? undefined
      : await orNothing(async () => options.sendStaged?.(workspace, principal, run.publishes))
    if (sent)
      return {
        ok: true,
        skipped: staged.skipped,
        changeId: null,
        workspace: workspace.key,
        request: sent.request,
        ...(sent.notSent ? { notSent: sent.notSent } : {}),
        ...(staged.notes ? { notes: staged.notes } : {}),
      }
    const merged = await orNothing(() => mergeStaged(workspace, principal, run, staged.skipped))
    return merged.ok && staged.notes
      ? { ...merged, notes: [...staged.notes, ...(merged.notes ?? [])] }
      : merged
  }

  /** A staged workspace's merge, recording each change it applies. */
  async function mergeStaged(
    workspace: Workspace,
    principal: Principal,
    run: { userId?: number; accepted?: readonly string[] },
    skipped: string[] = [],
  ): Promise<ApplyOutcome> {
    const merging = options.merge()
    if (!merging) throw new Error('Workspaces are not turned on for this site.')
    const staged = workspace.stagedChanges ?? []
    // Story 655: what merging it asks, of everyone applying it, before anything is written.
    const refusals = [
      ...(await mergeRefusals(db, principal, await merging.preview(workspace), workspace)),
      ...fileRefusals(
        principal,
        (await options.schema()?.plan?.(workspace.id))?.writes ?? {},
        true,
      ),
    ]
    if (refusals.length > 0)
      return {
        ok: false,
        skipped,
        conflicts: refusals.map((says) => ({ change: workspace.key, item: '', says })),
        workspace: workspace.key,
      }
    const outcome = await merging.run(workspace, principal, {
      ...(run.userId === undefined ? {} : { userId: run.userId }),
      ...(run.accepted ? { accepted: run.accepted } : {}),
      changeKey: changeKeyOf(workspace),
      appliedChanges: appliedWith(staged),
    })
    if (!outcome.ok)
      return {
        ok: false,
        skipped,
        conflicts: outcome.blockers.map((says) => ({ change: workspace.key, item: '', says })),
        workspace: workspace.key,
      }
    // Story 739: what a page it brought is called here, where one of its name was.
    const named = (outcome.named ?? []).map((n) => ({
      change: workspace.key,
      item: n.key,
      says: nameTakenWords(n),
    }))
    return {
      ok: true,
      skipped,
      changeId: outcome.changeId ?? null,
      ...(outcome.nothingToDo ? { nothingToDo: true as const } : {}),
      ...(named.length > 0 ? { notes: named } : {}),
    }
  }

  /**
   * Story 458: the items a staged workspace's merge finds in conflict: each page with what
   * the staged changes found of the fields in conflict, and each file with its base.
   */
  async function conflictsIn(workspace: Workspace) {
    const pages = new Map<string, { name: string; found: Map<string, unknown> }>()
    const plan = await options.merge()?.preview(workspace)
    for (const c of plan?.conflicts ?? []) {
      const key = normaliseUuid(c.key)
      const page = pages.get(key) ?? { name: c.name, found: new Map() }
      page.found.set(c.field, c.base)
      pages.set(key, page)
    }
    for (const p of plan?.pending ?? [])
      if (p.conflict && p.pending.key && !pages.has(normaliseUuid(p.pending.key)))
        pages.set(normaliseUuid(p.pending.key), { name: p.pending.name, found: new Map() })
    const files = new Map<string, { name: string; base: string | null }>()
    for (const c of (await options.schema()?.plan?.(workspace.id))?.conflicts ?? [])
      files.set(c.definition ? `${WORKSPACE_SCHEMA_PREFIX}${c.path}` : c.path, {
        name: c.path,
        base: c.base,
      })
    return { pages, files }
  }

  /** Story 458: the change here that last changed each item a staged workspace has in conflict. */
  async function lastChanges(workspace: Workspace) {
    const changes = new ChangeRepository(db)
    const { pages, files } = await conflictsIn(workspace)
    const last = async (item: { page: string } | { file: string }) => {
      const found = (await changes.touching(item))[0]
      return found ? { key: found.key, name: found.name } : null
    }
    const pageChanges = new Map<string, { key: string; name: string | null } | null>()
    for (const key of pages.keys()) pageChanges.set(key, await last({ page: key }))
    const fileChanges = new Map<string, { key: string; name: string | null } | null>()
    for (const [path, file] of files) fileChanges.set(file.name, await last({ file: path }))
    return { pages: pageChanges, files: fileChanges }
  }

  /**
   * Story 458: this site's changes behind a staged workspace's conflicts, as one change to
   * send back to where the staged changes were made. For each item in conflict, the changes
   * here that touched it, newest first, back to the one that found it as the staged changes
   * did, stopping at one the other site holds: one taken from another site, or sent back
   * before. None left is a refusal naming what the other site holds.
   */
  async function sendBack(
    workspace: Workspace,
    principal: Principal,
  ): Promise<
    | { ok: true; change: ChangeBundle; media: Map<string, Uint8Array>; sent: string[] }
    | { ok: false; says: string; holders: string[] }
  > {
    const changes = new ChangeRepository(db)
    const { pages, files } = await conflictsIn(workspace)
    const behind = new Map<string, { id: string; key: string; name: string | null }>()
    const holders = new Map<string, string>()
    const walk = async (
      item: { page: string } | { file: string },
      foundAt: (c: {
        id: string
        beforeEventId: number | null
        before: string | null
      }) => Promise<boolean>,
    ) => {
      const touched = await changes.touching(item)
      const taken = await changes.takenFromElsewhere(touched.map((t) => t.key))
      const sent = await changes.sentBackIn(touched.map((t) => t.key))
      for (const c of touched) {
        const key = normaliseUuid(c.key)
        const named = `"${c.name ?? c.key}"`
        if (taken.has(key)) {
          holders.set(key, `${named} (${c.key}), which came from there`)
          return
        }
        const before = sent.get(key)
        if (before) {
          holders.set(
            key,
            `${named} (${c.key}), sent back in "${before.name ?? before.key}" (${before.key})`,
          )
          return
        }
        behind.set(key, { id: c.id, key: c.key, name: c.name })
        if (await foundAt(c)) return
      }
    }
    for (const [key, page] of pages)
      await walk({ page: key }, async (c) => {
        if (c.beforeEventId === null || page.found.size === 0) return true
        let doc: DocumentAggregate | null = null
        for (const kind of PAGE_KINDS) {
          const at = await stateAt(kind, c.beforeEventId)
          if (at && normaliseUuid(at.key) === key) {
            doc = at
            break
          }
        }
        if (!doc) return true
        const then = new Map([...fieldsOf(stateOf(doc))].map(([f, v]) => [mergeFieldOf(f), v]))
        // Story 460: who may see it, as the change found it where it changed it; else as found.
        if (page.found.has(ACCESS_FIELD)) {
          const item = (await changes.itemsOf(c.id, { pages: true })).find(
            (i) => i.path === `${ACCESS_PREFIX}${key}`,
          )
          then.set(
            ACCESS_FIELD,
            item ? JSON.parse(item.before ?? 'null') : page.found.get(ACCESS_FIELD),
          )
        }
        return [...page.found].every(([field, value]) => same(then.get(field), value))
      })
    for (const [path, file] of files)
      await walk({ file: path }, async (c) => c.before === null || c.before === file.base)
    // Story 544: settings a locked site holds differently go back as it holds them, from
    // what the staged changes leave, as no change here may have made them.
    const settings: ChangeBundleFile[] = []
    for (const item of (await options.schema()?.plan?.(workspace.id))?.items ?? []) {
      if (item.kind !== 'settings-overwritten') continue
      const path = item.subject
      const staged =
        (await new WorkspaceFileRepository(db).files(workspace.id, path)).get(path) ?? null
      const here = (await options.schema()?.textNow?.(path)) ?? null
      if (here !== staged)
        settings.push({
          path,
          kind: 'file-changed',
          class: 'none',
          before: staged,
          after: here,
          lastChange: null,
        })
    }
    if (behind.size === 0 && settings.length === 0) {
      const named = [...holders.values()]
      return {
        ok: false,
        holders: [...holders.keys()],
        says:
          named.length > 0
            ? `Where its changes were made holds every change behind its conflicts already: ${named.join('; ')}. What it sends next should settle them; this workspace can still be opened to work in here.`
            : 'No change made here is behind its conflicts, so there is nothing to send back. This workspace can still be opened to work in here.',
      }
    }
    const dated = []
    for (const c of behind.values())
      dated.push({ c, at: (await changes.byId(c.id))?.startedAt.getTime() ?? 0 })
    dated.sort((a, b) => a.at - b.at)
    const parts: ChangeBundle[] = []
    const media = new Map<string, Uint8Array>()
    for (const { c } of dated) {
      await changes.closeIfOpen(c.id)
      const out = await exportChange(c.id)
      if (!out) continue
      parts.push(out.change)
      for (const [url, bytes] of out.media) media.set(url, bytes)
    }
    const names = (workspace.stagedChanges ?? []).map((c) => `"${c.name ?? c.key}"`).join(', ')
    const change = combined(parts, {
      key: crypto.randomUUID(),
      name: `Sent back over ${names || `"${workspace.name}"`}`,
      madeBy: principal.id,
    })
    if (settings.length > 0)
      change.files = [
        ...change.files.filter((f) => !settings.some((s) => s.path === f.path)),
        ...settings,
      ]
    const sent = parts.map((p) => p.key)
    await changes.sentBack({ key: change.key, name: change.name }, sent)
    return {
      ok: true,
      change,
      media: new Map([...media].filter(([url]) => change.media.includes(url))),
      sent,
    }
  }

  /**
   * Story 458: changes taken as one, oldest first: each item as the first of them found it
   * and the last of them left it, naming them all as `includes`.
   */
  function combined(
    parts: readonly ChangeBundle[],
    input: { key: string; name: string; madeBy: string | null },
  ): ChangeBundle {
    const files = new Map<string, ChangeBundleFile>()
    const pages = new Map<string, ChangeBundlePage>()
    const orders = new Map<string, ChangeOrder>()
    const rules = new Map<string, ChangeRule>()
    for (const part of parts) {
      for (const rule of part.rules ?? [])
        rules.set(rule.page, { ...rule, before: (rules.get(rule.page) ?? rule).before })
      for (const file of part.files) {
        const first = files.get(file.path)
        files.set(
          file.path,
          first
            ? { ...first, after: file.after, class: fileClass(file.path, first.before, file.after) }
            : { ...file },
        )
      }
      for (const page of part.pages) {
        const key = normaliseUuid(page.key)
        const first = pages.get(key)
        if (!first) {
          pages.set(key, { ...page })
          continue
        }
        const from = first.beforeParentKey !== undefined ? first.beforeParentKey : first.parentKey
        const { beforeParentKey: _moved, siblings: _among, restored: _out, ...rest } = page
        const siblings = page.siblings ?? first.siblings
        pages.set(key, {
          ...rest,
          action: first.action === 'create' ? 'create' : page.action,
          foundAs: first.foundAs,
          // Story 460: who may see it as the first that touched it found it, and the last left it.
          before:
            first.before && first.before.access === undefined && page.before?.access !== undefined
              ? { ...first.before, access: page.before.access }
              : first.before,
          after:
            page.after && page.after.access === undefined && first.after?.access !== undefined
              ? { ...page.after, access: first.after.access }
              : page.after,
          lastChange: first.lastChange,
          ...(from !== page.parentKey ? { beforeParentKey: from } : {}),
          ...(first.restored || page.restored ? { restored: true as const } : {}),
          ...(siblings ? { siblings } : {}),
        })
      }
      for (const order of part.orders ?? []) {
        const at = order.parentKey ?? ''
        const first = orders.get(at)
        orders.set(at, first ? { ...first, keys: order.keys } : { ...order })
      }
    }
    // Made and deleted among them, there is nothing of it to send.
    for (const [key, page] of pages)
      if (page.action === 'create' && page.after === null) pages.delete(key)
    const keys = new Set(parts.map((p) => normaliseUuid(p.key)))
    // Story 462: each extension at the version the last of them to name it was made with.
    const extensions = new Map<string, ChangeExtension>()
    for (const part of parts) for (const e of part.extensions ?? []) extensions.set(e.id, e)
    return bundleOf({
      key: input.key,
      name: input.name,
      kind: SENT_BACK,
      madeBy: input.madeBy,
      createdAt: new Date(),
      depends: parts.flatMap((p) => p.depends).filter((d) => !keys.has(normaliseUuid(d))),
      files: [...files.values()].filter((f) => f.before !== f.after),
      pages: [...pages.values()],
      orders: [...orders.values()],
      rules: rulesOfGone([...pages.values()], rules.values()),
      includes: [...keys],
      leftOut: parts.flatMap((p) => p.leftOut ?? []).filter(setInMainAlone),
      extensions: [...extensions.values()].sort((a, b) => a.id.localeCompare(b.id)),
    })
  }

  /** A page as Main has it now, as a site bundle would carry it. */
  async function pageNow(key: string): Promise<SitePage | null> {
    for (const kind of PAGE_KINDS) {
      const doc = await repo(kind).byKey(key)
      if (doc)
        return {
          kind,
          parentKey: doc.parentKey,
          contentTypeKey: doc.contentTypeKey,
          contentTypeAlias: doc.contentTypeAlias,
          state: kind === 'media' ? stateOf(doc) : await withRules(doc, kind),
          ...(doc.isTrashed ? { binned: true as const } : {}),
        }
    }
    return null
  }

  /** Story 604: a page's state in Shared with who may see it. */
  async function withRules(doc: DocumentAggregate, kind: PageKind): Promise<ChangePageState> {
    const access =
      kind === 'document' || kind === 'blueprint'
        ? await new PublicAccessRepository(db).ruleOf(doc.key)
        : undefined
    return {
      ...stateOf(doc),
      ...(access ? { access } : {}),
    }
  }

  /** A page as it stood at `at`: its latest version then, or none when it came later. */
  async function pageAt(key: string, at: Date): Promise<SitePage | null> {
    for (const kind of PAGE_KINDS) {
      const r = repo(kind)
      const now = await r.byKey(key)
      if (!now) continue
      const then = (await r.versions(key))
        .filter((v) => new Date(v.versionDate) <= at)
        .sort((a, b) => new Date(b.versionDate).getTime() - new Date(a.versionDate).getTime())[0]
      const doc = then ? await stateAt(kind, Number(then.id)) : null
      if (!doc) return null
      return {
        kind,
        parentKey: doc.parentKey,
        contentTypeKey: doc.contentTypeKey,
        contentTypeAlias: doc.contentTypeAlias,
        state: stateOf(doc),
      }
    }
    return null
  }

  /** A file as it stood when a change finished at `at`: its text after the last change by then. */
  async function fileAt(key: string, at: Date): Promise<string | null> {
    const changes = new ChangeRepository(db)
    const versions = await changes.versions(key)
    let latest: { after: string | null } | undefined
    let later: { before: string | null } | undefined
    for (const v of versions) {
      const made = await changes.byId(v.changeId)
      const when = made?.finishedAt ?? made?.startedAt
      if (!when) continue
      const item = (await changes.itemsOf(v.changeId)).find((i) => i.path === key)
      if (!item) continue
      if (when <= at) latest = { after: item.after }
      else if (!later) later = { before: item.before }
    }
    if (latest) return latest.after
    if (later) return later.before
    return (await options.schema()?.textNow?.(key)) ?? null
  }

  /** Every page, media item, Library item and blueprint in Main, by key. */
  async function sharedPageKeys(): Promise<string[]> {
    const rows = await db.q
      .selectFrom('node')
      .select('unique_id')
      .where('workspace_id', 'is', null)
      .where('trashed', '=', db.dialect.boolValue(false) as boolean)
      .where('node_object_type', 'in', [
        ObjectTypes.Document,
        ObjectTypes.Media,
        ObjectTypes.Element,
        ObjectTypes.DocumentBlueprint,
      ])
      .execute()
    return rows.map((r) => normaliseUuid(String(r.unique_id)))
  }

  /**
   * Story 739: the pages an import makes, renames or moves beside one here of the same name,
   * which its file does not carry, each with the free name it takes. Two in the file keep theirs.
   */
  async function namesInFile(
    after: SiteSnapshot,
    base: SiteSnapshot,
  ): Promise<Map<string, Named[]>> {
    const arrivals = Object.entries(after.pages).flatMap(([key, page]): Arrival[] => {
      if (page.kind !== 'document') return []
      const here = base.pages[key]
      const was = here && variantsOf(here.state)
      return [
        {
          key,
          parentKey: page.parentKey,
          names: variantsOf(page.state).map(({ culture, name }) => ({ culture, name })),
          ...(was && here.parentKey === page.parentKey
            ? { gave: (n: Named) => nameIn(was, n.culture) !== n.name }
            : {}),
        },
      ]
    })
    return (
      await repo('document').namesArriving(arrivals, {
        together: new Set(arrivals.map((a) => a.key)),
      })
    ).names
  }

  /** A page's names, as its state says them. */
  const called = (names: readonly Named[]): Pick<ChangePageState, 'name' | 'names'> => ({
    name: names[0]?.name ?? '',
    ...(names.some((n) => n.culture !== null)
      ? { names: Object.fromEntries(names.map((n) => [n.culture as string, n.name])) }
      : {}),
  })

  /**
   * Story 399: a site bundle staged into a workspace as a change, measured from a base: the
   * source's last merged staging, the site as a change left it, or the site now. What the
   * base had and the bundle lacks is deleted only with `prune`.
   */
  async function stageSite(
    input: {
      dir: string
      source: string
      into: string
      base?: string
      prune?: boolean
      check?: boolean
      /**
       * Story 695: an import staged, measured from the site now: nothing is remembered of
       * it as a source's base, and no earlier staging from `source` is set aside. Story 877:
       * what it staged is remembered with its workspace, for the next import there.
       */
      asImport?: {
        /** Unpublished where Main has it so, as an import without publishing writes it. */
        publish: boolean
        /** The page its top-level pages go under, as an import's `under` places them. */
        under?: string | null
        /** Story 979: what the import was answered. */
        answers?: AnswersGiven
        /** Story 980: what its check decided of each item, by the comparison one to Main makes. */
        plan?: readonly NodePlan[]
        /** Story 980: what it replaces with nothing remembered, for its workspace to say. */
        replaced?: StagedChange['replaced']
        /** Story 837: the files it deletes. */
        deleteFiles?: readonly FileToDelete[]
      }
      /** Story 710: the bundle's content as an import opened it, read rather than its sealed set. */
      opened?: StagedContent
      /** Story 834: into the open workspace named, keeping what was edited there, or not at all. */
      keepEdits?: boolean
    },
    principal: Principal,
    /** Whether the person may stage this change: one carrying code needs Install code. */
    mayStage: (change: ChangeBundle) => boolean = () => true,
  ): Promise<SiteStageOutcome> {
    const refused = (status: number, code: string, title: string, detail?: string) =>
      ({ ok: false, status, code, title, ...(detail ? { detail } : {}) }) as const
    /** Stages, refusing a media file that is no longer the one checked. */
    const asChecked = async <T extends StageOutcome>(run: () => Promise<T>) => {
      try {
        return await run()
      } catch (error) {
        if (!(error instanceof BlobChangedError)) throw asStagingUnavailable(error)
        return refused(
          400,
          'not-a-site',
          'It is not a site bundle this site can read',
          error.message,
        )
      }
    }
    await assertWritable()
    await options.schema()?.reconcile?.()
    const loaded = loadedAgain(input.dir, input.opened?.loaded)
    if (!loaded.set || loaded.problems.length > 0)
      return refused(
        400,
        'not-a-site',
        'It is not a site bundle this site can read',
        loaded.problems.map((p) => `${p.file}: ${p.message}`).join(' '),
      )
    const set = input.opened?.set ?? loaded.set
    const openBlob =
      input.opened?.openBlob ??
      ((key: string, bytes: Uint8Array) => checkedBlob(loaded, key, bytes))
    if (set.sealed)
      return refused(400, 'sealed', 'Its content is sealed: export it with its content open')

    // Story 793: one of drafts from before 0.111.0 cannot say which are newer than what is live.
    const unknown = set.manifest.snapshot === 'drafts' && !set.manifest.saysLive
    if (
      unknown &&
      input.prune &&
      set.nodes.some((n) => isPublishedNode(n) && n.variants.some((v) => v.published))
    )
      return refused(
        409,
        'drafts-not-live',
        'It carries drafts, not what was live',
        'Export the site again, and stage that.',
      )

    // What the bundle carries, as this site would hold it.
    const leftOut: string[] = []
    const memberTypes = new Set<string>()
    const workflows = new Set<string>()
    const after: SiteSnapshot = { files: {}, pages: {}, saysLive: true }
    const leavesCode = await options.codeLeftOut?.()
    let codeLeft = false
    /** Its files held as bytes, each where the bundle has it (stories 1221, 1259). */
    const publicOnDisk = new Map<string, string>()
    for (const [path, onDisk] of loaded.files) {
      const key = siteFileKey(path)
      if (leavesCode && path.startsWith(`${CODE_DIR}/`)) {
        const own = `site/${path.slice(CODE_DIR.length + 1)}`
        if ((await options.schema()?.textNow?.(own)) !== saidOfCode(onDisk)) {
          leftOut.push(path)
          codeLeft = true
        }
        continue
      }
      // Story 657: held to what any change may carry, or the whole site is refused.
      const problem = key ? changeFileProblem(key) : undefined
      // Story 680: but a site's own member types are left out, as a workspace's change leaves them.
      if (key && problem === MEMBER_TYPE_PLACE) {
        memberTypes.add(fileName(await Bun.file(onDisk).text(), key.replace(/\.type\.ts$/, '')))
        continue
      }
      // Story 674: and its workflows, which are set in Main.
      if (key && problem === WORKFLOW_PLACE) {
        workflows.add(fileName(await Bun.file(onDisk).text(), key.replace(/\.ts$/, '')))
        continue
      }
      if (key && isPublicFileKey(key)) {
        // One the site would never serve is no reason to stop the rest.
        if (problem) {
          leftOut.push(path)
          continue
        }
        await hashAhead([onDisk])
        after.files[key] = publicLineAt(onDisk) as string
        publicOnDisk.set(key, onDisk)
        continue
      }
      if (problem)
        return refused(
          400,
          'bad-path',
          'It carries a file no change may',
          `Its file "${path}" ${problem}.`,
        )
      if (key?.startsWith('site/')) {
        const said = saidOfCode(onDisk)
        after.files[key] = said
        if (heldAsBytes(key, said)) publicOnDisk.set(key, onDisk)
      } else if (key) after.files[key] = await Bun.file(onDisk).text()
      else if (path === SITE_DICTIONARY) {
        const lines = siteDictionaryLines(await Bun.file(onDisk).text())
        if (lines !== undefined) after.files[WORKSPACE_DICTIONARY] = lines
        else leftOut.push(path)
      } else leftOut.push(path)
    }
    // Story 581: measured as the media types here hold it, where the bundle brings no type of it.
    const mediaTypes = mediaTypesHere(db)
    const bringsType = new Set(
      Object.keys(after.files).flatMap((path) =>
        path.startsWith('components/media-types/') ? (TYPE_FILE.exec(path)?.[1] ?? []) : [],
      ),
    )
    const stateHere = async (node: BundleNode): Promise<ChangePageState> => {
      const state = siteStateOf(node)
      // Story 1019: the members a file leaves out stay as they are here.
      if (state.access && !node.access?.memberUserNames)
        state.access = {
          ...state.access,
          memberUserNames:
            (await new PublicAccessRepository(db).ruleOf(node.key))?.memberUserNames ?? [],
        }
      if (node.kind !== 'media' || bringsType.has(node.contentType.alias)) return state
      const type = await mediaTypes(node.contentType)
      const fitted = type && fitState(type, state)
      // One that would lose a language is refused as it is staged.
      return fitted && !('refused' in fitted) ? fitted : state
    }
    const folders = new Map<string, ChangeFolder & { sortOrder: number }>()
    const placing: Array<{
      key: string
      kind: string
      parent: string
      sortOrder: number
      orderUnsaid?: true
    }> = []
    /** Story 984: what is named to whoever reads the import, by the item it is of. */
    const placeNotes: Array<{ name: string; says: string }> = []
    const mainNodes = new NodeRepository(db, { mainOnly: true })
    const goesInto = input.asImport?.under ? normaliseUuid(input.asImport.under) : null
    const holds = goesInto ? (await orderPlace(db, goesInto))?.kind : undefined
    const inFile = new Set(set.nodes.map((node) => normaliseUuid(node.key)))
    const hereNowOf = input.asImport
      ? new Map(
          (
            await mainNodes.byKeys([
              ...new Set(set.nodes.flatMap((n) => (n.parent ? [n.key, n.parent] : [n.key]))),
            ])
          ).map((row) => [normaliseUuid(row.key), row]),
        )
      : new Map<string, NodeRow>()
    const readAnswer = readAnswers(input.asImport?.answers ?? {})
    const answersTo = (key: string) => {
      const row = hereNowOf.get(normaliseUuid(key))
      return readAnswer(key, !row ? 'nowhere' : row.trashed ? 'bin' : 'here')
    }
    const keptOut = (key: string) => input.asImport !== undefined && answersTo(key).skips
    /** What an import's check decided of an item here; a replace takes the file's side of all. */
    const plans = new Map(
      input.prune ? [] : (input.asImport?.plan ?? []).map((p) => [normaliseUuid(p.key), p]),
    )
    /** Whose each field and name is: as answered, or as the check found it. */
    const sidesOf = (key: string): ItemAnswers => {
      const answers = answersTo(key)
      const { keepLocal = [], keepNames = [] } = plans.get(key) ?? {}
      return {
        ...answers,
        field: (alias, culture, environment) =>
          keepLocal.includes(propertyHandle(alias, culture ?? null, environment))
            ? 'keep-local'
            : answers.field(alias, culture, environment),
        name: (culture) =>
          keepNames.includes(culture ?? '') ? 'keep-local' : answers.name(culture),
      }
    }
    /** Nothing is brought of who may see it, its times or its state. */
    const keepsRest = (key: string) => input.asImport !== undefined && answersTo(key).keepsRest
    /** Where an item goes: its parent where that is here or brought, else where the import goes. */
    const parentIn = (node: BundleNode, kind: string): string | null => {
      const parent = node.parent ? normaliseUuid(node.parent) : null
      const under = kind === holds ? goesInto : null
      if (!parent) return under
      if (inFile.has(parent) && !keptOut(parent)) return parent
      if (hereNowOf.get(parent)?.trashed === false || !input.asImport) return parent
      if (under) return under
      if (!inFile.has(parent)) return parent
      const name = node.variants[0]?.name ?? node.key
      if (!hereNowOf.has(normaliseUuid(node.key)))
        placeNotes.push({ name, says: topLevelWords(name) })
      return null
    }
    for (const node of set.nodes) {
      if (keptOut(node.key)) continue
      if (isBundleFolder(node.kind)) {
        folders.set(normaliseUuid(node.key), {
          key: normaliseUuid(node.key),
          kind: BUNDLE_FOLDERS[node.kind].holds,
          name: node.variants[0]?.name ?? '',
          parentKey: parentIn(node, BUNDLE_FOLDERS[node.kind].holds),
          sortOrder: node.sortOrder,
        })
        continue
      }
      // Story 604: what a page's file says that no change carries.
      if (node.redirects?.length && !keepsRest(node.key)) leftOut.push(earlierAddressesOf(node))
      const uploader = node.mediaAccess?.creator
      if (uploader && !keepsRest(node.key)) {
        const here = (await new MediaAccessRepository(db).itemAccess(node.key))?.creatorMemberKey
        if (!here || normaliseUuid(here) !== normaliseUuid(uploader))
          leftOut.push(
            `the member who uploaded the media ${JSON.stringify(node.variants[0]?.name ?? node.key)}`,
          )
      }
      const parentKey = parentIn(node, node.kind)
      if (isOrdered(node.kind))
        placing.push({
          key: normaliseUuid(node.key),
          kind: node.kind,
          parent: orderedUnder(node.kind, parentKey) ?? 'root',
          sortOrder: node.sortOrder,
          ...(node.orderUnsaid ? { orderUnsaid: true } : {}),
        })
      after.pages[normaliseUuid(node.key)] = {
        kind: node.kind,
        parentKey,
        contentTypeKey: node.contentType.key,
        contentTypeAlias: node.contentType.alias,
        state: await stateHere(node),
      }
    }

    // Story 984: an item in the bin here stays in it, with what the file has below it, unless
    // this is a replace: straight to Main, an import that would bring one back is refused.
    if (input.asImport && !input.prune) {
      const binnedAbove = (key: string): string | undefined => {
        for (
          let at: string | null | undefined = key, seen = 0;
          at && seen <= inFile.size;
          at = after.pages[at]?.parentKey ?? folders.get(at)?.parentKey, seen++
        )
          if (hereNowOf.get(at)?.trashed) return at
        return undefined
      }
      const gone = Object.keys(after.pages).flatMap((key) => {
        const above = binnedAbove(key)
        return above ? [{ key, above }] : []
      })
      const named = (key: string) => after.pages[key]?.state.name ?? hereNowOf.get(key)?.text ?? key
      for (const { key, above } of gone)
        placeNotes.push({
          name: named(key),
          says: inBinWords(
            named(key),
            above === key || hereNowOf.get(key)?.trashed ? undefined : named(above),
          ),
        })
      for (const { key } of gone) delete after.pages[key]
    }

    // What it is measured from.
    const sources = new ChangeSourceRepository(db)
    const fileKeys = new Set(Object.keys(after.files))
    const mediaRuled = set.nodes.filter(
      (node) =>
        node.mediaAccess &&
        after.pages[normaliseUuid(node.key)] !== undefined &&
        !keepsRest(node.key),
    )
    if (mediaRuled.length > 0) fileKeys.add(SETTINGS_MEDIA_ACCESS_FILE)
    const pageKeys = new Set(Object.keys(after.pages))
    let base: SiteSnapshot
    const stored = input.asImport ? undefined : await sources.base(input.source)
    if (input.asImport || input.base === 'now' || (input.base && input.base !== 'now')) {
      const at =
        input.asImport || input.base === 'now'
          ? undefined
          : await (async () => {
              const found = await db.q
                .selectFrom('content_transfer_run')
                .select(['finished_at', 'started_at'])
                .where('change_key', '=', normaliseUuid(input.base as string))
                .executeTakeFirst()
              return found
                ? (DbDate.fromDb((found.finished_at ?? found.started_at) as never) as Date)
                : null
            })()
      if (at === null)
        return refused(404, 'no-base', `There is no change ${input.base} here to measure from`)
      if (input.prune) {
        for (const key of (await options.schema()?.copiedNow?.())?.keys() ?? []) {
          // Story 695: a site's own workflows and member types are never a change's to delete.
          const problem = changeFileProblem(key)
          if (input.asImport && (problem === WORKFLOW_PLACE || problem === MEMBER_TYPE_PLACE))
            continue
          fileKeys.add(key)
        }
        for (const key of (await options.schema()?.publicKeys?.()) ?? []) fileKeys.add(key)
        for (const key of await sharedPageKeys()) pageKeys.add(key)
      }
      base = { files: {}, pages: {} }
      for (const key of fileKeys) {
        const text = at ? await fileAt(key, at) : ((await options.schema()?.textNow?.(key)) ?? null)
        if (text !== null) base.files[key] = text
      }
      for (const key of pageKeys) {
        const page = at ? await pageAt(key, at) : await pageNow(key)
        if (page) base.pages[key] = page
      }
    } else if (stored) {
      base = JSON.parse(stored) as SiteSnapshot
      // Story 793: one kept before 0.111.0 cannot say which languages were live.
      if (!base.saysLive)
        for (const [key, { state }] of Object.entries(base.pages)) {
          const live = after.pages[key]?.state.live
          if (state.published && live) state.live = live
        }
    } else
      return refused(
        409,
        'base-required',
        `Nothing has been published from ${input.source} yet: name its base`,
        'Give base=now to measure from the site as it is, or base=<change key> to measure from the site as that change left it.',
      )

    // Never less than it was measured from, or a rule the file doesn't say would be taken away.
    const rulesWere = base.files[SETTINGS_MEDIA_ACCESS_FILE] ?? null
    const rules = withMediaAccessOf(rulesWere, mediaRuled)
    if (rules !== rulesWere) after.files[SETTINGS_MEDIA_ACCESS_FILE] = rules ?? ''
    else if (rules !== null) after.files[SETTINGS_MEDIA_ACCESS_FILE] = rules

    // Story 927: a `schema.ts` says nothing by its version, which is Main's.
    const versioned = await atVersion()
    const versionSays = versionNotTaken(after.files[SITE_SETTINGS_FILE] ?? null, versioned.main)
    versioned.record(after.files)
    // Staged from its source before its code was left out, it would be deleted.
    if (leavesCode)
      for (const own of siteCodeIn(Object.keys(base.files))) delete base.files[`site/${own}`]
    versioned.record(base.files)

    // Story 402: the dictionary as this site holds one, then measured item by item. The
    // source's next base is the bundle as fitted, not what is staged.
    let remembered: SiteSnapshot = after
    const baseDictionary = base.files[WORKSPACE_DICTIONARY] ?? null
    if (after.files[WORKSPACE_DICTIONARY] !== undefined) {
      const fitted = fitDictionary(
        after.files[WORKSPACE_DICTIONARY],
        await new DictionaryRepository(db).all(),
        new Set(
          (await db.q.selectFrom('language').select('iso_code').execute()).map((r) =>
            String(r.iso_code).toLowerCase(),
          ),
        ),
      )
      leftOut.push(...fitted.dropped)
      remembered = { ...after, files: { ...after.files, [WORKSPACE_DICTIONARY]: fitted.lines } }
      after.files[WORKSPACE_DICTIONARY] = stagedDictionary(
        fitted.lines,
        baseDictionary,
        input.prune === true,
      )
    }

    // Story 979: what an answer keeps is as it is here.
    if (input.asImport)
      for (const [key, page] of Object.entries(after.pages)) {
        const here = base.pages[key]
        if (here && !here.binned)
          page.state = answeredState(page.state, here.state, sidesOf(key), input.prune === true)
      }

    // Story 984: a place somebody gave an item since the last import straight to Main is kept.
    const applied =
      input.asImport && !input.prune
        ? await new ContentAppliedRepository(db).byKeys(Object.keys(after.pages))
        : new Map<string, AppliedState>()
    if (input.asImport) {
      const placed = Object.entries(after.pages).flatMap(([key, page]) => {
        const here = base.pages[key]
        return here && !here.binned && here.parentKey !== page.parentKey
          ? [{ key, page, here }]
          : []
      })
      const misplaced = await misplacedByImport(
        db,
        placed.flatMap(({ key, page, here }) =>
          maybeMisplaced(here.parentKey, page.parentKey, applied.get(key)) ? [key] : [],
        ),
      )
      for (const { key, page, here } of placed) {
        // Told where to go, it goes only where it is new, as straight to Main.
        const answered = answersTo(key).place()
        if (input.prune && answered !== 'keep-local') continue
        const plan = plans.get(key)
        if (plan) {
          if (plan.moveTo === undefined) page.parentKey = here.parentKey
          continue
        }
        if (answered !== 'keep-local' && (!goesInto || page.kind === 'blueprint')) {
          if (answered) continue
          const side = placeSide(
            here.parentKey,
            page.parentKey,
            applied.get(key),
            misplaced.has(key),
          )
          if (side !== 'keep') continue
          placeNotes.push({ name: page.state.name, says: movedHereWords(page.state.name) })
        }
        page.parentKey = here.parentKey
      }
    }

    // Story 981: a draft in Main would go live with what the file changes of its page.
    const draftsHere: Array<{ name: string; live: boolean }> = []
    if (input.asImport && !input.prune)
      for (const node of set.nodes) {
        const key = normaliseUuid(node.key)
        if (!isPublishedNode(node) || !after.pages[key]?.state.published || !base.pages[key])
          continue
        if (unknown) continue
        const { publish } = input.asImport
        const answers = answersTo(key)
        if (answers.keepsRest && !answers.takesPart) continue
        const within = repo(node.kind as PageKind)
        const draft = await within.byKey(key)
        if (!draft || draft.isTrashed || (!draft.published && !publish)) continue
        if (draft.variants.every((v) => v.state === 'Published')) continue
        const takes: Takes = (alias, culture, environment) =>
          (alias === undefined
            ? answers.name(culture)
            : answers.field(alias, culture, environment)) === 'take-bundle'
        const plan = plans.get(key)
        const stays = plan
          ? plan.draftStays === true
          : draftUnfinished(node, { draft, live: await within.byKeyLive(key) }, takes)
        if (!stays) continue
        delete after.pages[key]
        draftsHere.push({ name: node.variants[0]?.name ?? key, live: draft.published })
      }

    // Story 793: an import takes a page
    // down only as a replace, and brings one back only as a replace or with `publish`.
    const free =
      input.asImport && !input.prune ? await namesInFile(after, base) : new Map<string, Named[]>()
    if (input.asImport)
      for (const [key, page] of Object.entries(after.pages)) {
        const names = free.get(key)
        after.pages[key] = {
          ...page,
          state: {
            ...page.state,
            ...(names ? called(names) : {}),
          },
        }
      }
    const staysDown =
      input.asImport && !input.prune && !input.asImport.publish
        ? Object.entries(after.pages).flatMap(([key, { kind, state }]) => {
            const here = base.pages[key]
            if (!here || here.binned || (kind !== 'document' && kind !== 'element')) return []
            const live = liveIn(here.state)
            const comes = [...liveIn(state)]
            const down =
              state.published &&
              (comes.length > 0 ? comes.some((c) => !live.has(c)) : !here.state.published)
            return down ? [{ key, name: state.name }] : []
          })
        : []
    const drafts = new Set(
      unknown ? set.nodes.flatMap((n) => (isPublishedNode(n) ? [normaliseUuid(n.key)] : [])) : [],
    )
    const newer = new Set(
      set.nodes.flatMap((n) => (n.live && !keepsRest(n.key) ? [normaliseUuid(n.key)] : [])),
    )

    /** The page here as `liveOn` is to compare it, where an import is no replace. */
    const asImported = (before: ChangePageState, now: ChangePageState): ChangePageState => {
      if (input.prune) return before
      const live = new Set([
        ...(now.published && !input.asImport?.publish ? liveIn(now) : []),
        ...liveIn(before),
      ])
      const takes = liveIn(now)
      const { live: _live, ...rest } = before
      const names = Object.keys(before.names ?? {})
      if (names.length === 0)
        return {
          ...rest,
          published: now.published && (before.published || !input.asImport?.publish),
        }
      const was = names.filter((c) => live.has(c.toLowerCase()) && takes.has(c.toLowerCase()))
      return { ...rest, published: was.length > 0, ...(was.length > 0 ? { live: was } : {}) }
    }

    // Story 837: the files an import names go with it, each weighed against the site as it is.
    const naming = input.asImport?.deleteFiles ?? []
    const weighed =
      naming.length > 0
        ? await weighDeletes(
            naming,
            await deletesFrom(
              after,
              input.into,
              input.keepEdits === true,
              naming.map(({ path }) => path),
            ),
          )
        : undefined
    if (weighed?.refused)
      return {
        ...refused(409, 'files-not-deleted', 'These files cannot be deleted'),
        items: weighed.refused,
      }
    const deleting: ReadonlyMap<string, string> = weighed?.files ?? new Map()
    for (const [key, text] of deleting) base.files[key] = text

    // The change: what differs between the base and the bundle.
    const difference = (after: SiteSnapshot, prune: boolean) => {
      const files: ChangeBundleFile[] = []
      for (const key of new Set([...Object.keys(after.files), ...Object.keys(base.files)])) {
        const before = base.files[key] ?? null
        const now = after.files[key] ?? null
        if (before === now) continue
        if (now === null && !prune && !deleting.has(key)) continue
        files.push({
          path: key,
          kind: key.startsWith('schema/') ? 'definition' : 'file',
          class: fileClass(key, before, now),
          before,
          after: now,
          lastChange: null,
        })
      }
      const pages: ChangeBundlePage[] = []
      for (const key of new Set([...Object.keys(after.pages), ...Object.keys(base.pages)])) {
        let before = base.pages[key] ?? null
        let now = after.pages[key] ?? null
        if (before && now && input.asImport)
          [before, now] = unsaidAsHere(before, now, input.prune === true)
        // Story 604: a rule one side has and the other lacks is said on both.
        if (before && now) {
          if (before.state.access || now.state.access)
            [before, now] = [before, now].map((page) => ({
              ...page,
              state: { ...page.state, access: page.state.access ?? null },
            })) as [SitePage, SitePage]
        }
        if (before && now && input.asImport)
          before = { ...before, state: asImported(before.state, now.state) }
        if (before && now && samePage(before, now)) continue
        if (!now && (!prune || keptOut(key))) continue
        const shape = (now ?? before) as SitePage
        pages.push({
          key,
          kind: shape.kind,
          action: !before ? 'create' : !now ? 'delete' : 'update',
          parentKey: shape.parentKey,
          ...(before && now && before.parentKey !== now.parentKey
            ? { beforeParentKey: before.parentKey }
            : {}),
          contentTypeKey: shape.contentTypeKey,
          contentTypeAlias: shape.contentTypeAlias,
          before: before?.state ?? null,
          after: now?.state ?? null,
          lastChange: null,
          ...(now?.state.published && drafts.has(key) ? { draft: true as const } : {}),
          ...(now?.state.published && newer.has(key) ? { newerDraft: true as const } : {}),
          // Story 1077: a site file leaves the rule out of a page for everyone.
          ...(now &&
          (now.kind === 'document' || now.kind === 'blueprint') &&
          now.state.access === undefined
            ? { rule: null }
            : {}),
        })
      }
      return { files, pages }
    }
    const { files, pages } = difference(after, input.prune === true)
    const large = publicTooLarge(publicFilesOf({ files }), options.maxUploadBytes ?? Infinity)
    if (large) return refused(413, 'too-large', 'It is larger than this site takes', large)
    const orders = input.asImport
      ? await ordersIn(
          placing,
          applied,
          input.prune === true,
          (key) => answersTo(key).place() ?? ORDER_SIDE[plans.get(key)?.order ?? 'unsaid'],
        )
      : []
    // Story 709: a page it makes or moves goes where it stands among its siblings in the file.
    const siblings = new Map<string, string[]>()
    for (const { key, parent } of placing.sort((a, b) => a.sortOrder - b.sortOrder))
      siblings.set(parent, [...(siblings.get(parent) ?? []), key])
    for (const page of pages)
      if (
        isOrdered(page.kind) &&
        (page.action === 'create' || page.beforeParentKey !== undefined)
      ) {
        const among = siblings.get(orderedUnder(page.kind, page.parentKey) ?? 'root')
        if (among) page.siblings = among
      }
    // Story 616: the folders above what it brings.
    const needed = new Set<string>()
    for (const page of pages) {
      if (page.action === 'delete') continue
      for (
        let at = page.parentKey ? folders.get(page.parentKey) : undefined;
        at && !needed.has(at.key);
        at = at.parentKey ? folders.get(at.parentKey) : undefined
      )
        needed.add(at.key)
    }
    const foldersHere = await repo('document').nodes.byKeys([...folders.keys()])
    const standing = new Set(foldersHere.flatMap((n) => (n.trashed ? [] : [normaliseUuid(n.key)])))
    // Story 1293: each this site lacks is made, those with nothing in them too.
    const carriedFolders = foldersInOrder([...folders.values()])
    const change = bundleOf({
      folders: carriedFolders.filter((f) => needed.has(f.key)),
      foldersMoved: {
        foldersBinned: [],
        foldersRestored: [],
        foldersMade: carriedFolders.filter((f) => !standing.has(f.key)),
      },
      key: crypto.randomUUID(),
      name: input.into,
      kind: 'site',
      madeBy: principal.id,
      createdAt: new Date(),
      depends: [],
      files,
      pages,
      ...(orders.length > 0 ? { orders } : {}),
      // Story 731: an import of a whole site holds, once merged, the changes its site held.
      ...(input.asImport && set.manifest.scope === 'site' && set.manifest.heldChanges
        ? { includes: set.manifest.heldChanges.filter((key) => key.length <= 36) }
        : {}),
    })
    if (!mayStage(change))
      return refused(403, 'forbidden', 'You may not stage this site here', CODE_IN_SITE_REFUSED)
    const media = new Map<string, () => Promise<Uint8Array>>()
    for (const url of change.media) {
      const stripped = url.replace(/^\/media\//, '')
      const key = loaded.blobs.has(stripped) ? stripped : url
      const onDisk = loaded.blobs.get(key)
      if (onDisk) media.set(url, async () => openBlob(key, await Bun.file(onDisk).bytes()))
    }
    const brought = input.asImport
      ? await broughtBy(set, { after: after.pages, base: base.pages }, applied, plans)
      : undefined
    const told = {
      pages: change.pages.map((p) => ({
        key: p.key,
        name: p.after?.name ?? p.before?.name ?? p.key,
        action: p.action,
      })),
      files: change.files.map((f) => ({ path: f.path, class: f.class })),
      orders: orders.length,
      folders: carriedFolders.length - foldersHere.length,
      ...(brought ? { brought } : {}),
      actions: changedActions(change.files),
      leftOut,
      ...(leavesCode && codeLeft ? { codeLeftOut: CODE_LEFT_OUT[leavesCode] } : {}),
      draftsLeft: draftsHere.length,
      ...(staysDown.length > 0 ? { staysDown } : {}),
      memberTypes: [...memberTypes].sort(),
      workflows: [...workflows].sort(),
      ...(weighed
        ? { deletes: { deleted: weighed.deleted, kept: weighed.kept, gone: weighed.gone } }
        : {}),
    }
    const rulesLeft =
      input.asImport && input.prune
        ? await rulesLeftBy(
            db,
            saysNoRule(set.nodes.filter((n) => !keptOut(n.key) && !keepsRest(n.key))),
          )
        : []
    const leftAsHere: ChangeConflict[] = [
      ...set.nodes
        .filter((node) => !keptOut(node.key) && !keepsRest(node.key))
        .flatMap((node) =>
          timesOfNode(node).map((time) => ({
            change: change.key,
            item: `"${time.name}"`,
            says: timeLeftWords(time, 'change'),
          })),
        ),
      ...placeNotes.map(({ name, says }) => ({ change: change.key, item: `"${name}"`, says })),
      ...draftsHere.map(({ name, live }) => ({
        change: change.key,
        item: `"${name}"`,
        says: draftStaysWords(name, live),
      })),
      ...rulesLeft.map((left) => ({
        change: change.key,
        item: `"${left.name}"`,
        says: ruleLeftWords(left),
      })),
      ...(versionSays ? [{ change: change.key, item: SITE_SETTINGS_FILE, says: versionSays }] : []),
      ...(memberTypes.size > 0
        ? [
            {
              change: change.key,
              item: 'member types',
              says: `Member types can't be staged, so these were left out: ${told.memberTypes.join(', ')}.`,
            },
          ]
        : []),
      ...(workflows.size > 0
        ? [
            {
              change: change.key,
              item: 'workflows',
              says: `Workflows are set in Main, so these were left out: ${told.workflows.join(', ')}.`,
            },
          ]
        : []),
    ]

    const replaced = input.asImport?.replaced ?? []

    // Kept before anything names them, so that no server needs the bundle again.
    const bytes = input.check ? undefined : await options.schema()?.publicBytes?.()
    if (bytes)
      for (const { path, after } of change.files) {
        const onDisk = after === null ? undefined : publicOnDisk.get(path)
        if (onDisk) await bytes.keep(onDisk)
      }

    const workspaces = new WorkspaceRepository(db)
    const keeping = input.keepEdits
      ? await keepingIn(input.source, input.into, principal, input.asImport !== undefined)
      : undefined
    const discardable = (w: Workspace) =>
      principal.isAdmin || w.ownerKey === normaliseUuid(principal.id)
    const again = keeping?.workspace
    if (keeping && again) {
      const outcome = await asChecked(() =>
        stageAgain(options, {
          workspace: again,
          source: input.source,
          imported: input.asImport !== undefined,
          change: { ...change, name: again.name },
          media,
          came: remembered,
          brought,
          replacing: replaced,
          prune: input.prune === true,
          difference: (snapshot, prune) => {
            const lines = snapshot.files[WORKSPACE_DICTIONARY]
            const files =
              lines === undefined
                ? snapshot.files
                : {
                    ...snapshot.files,
                    [WORKSPACE_DICTIONARY]: stagedDictionary(lines, baseDictionary, prune),
                  }
            return difference({ ...snapshot, files }, prune)
          },
          principal,
          mayReplace: discardable(again),
          check: input.check === true,
        }),
      )
      if ('ok' in outcome) return outcome
      const notes = [
        ...(outcome.notes ?? []),
        ...(outcome.refused ? [] : [...keeping.besides, ...leftAsHere]),
      ]
      return {
        ok: true,
        ...outcome,
        notes: notes.length > 0 ? notes : undefined,
        opened: outcome.replaced,
        ...told,
      }
    }
    if (input.check) {
      const outcome = await stage([{ change, media }], principal, undefined, true)
      if (outcome.workspace)
        await workspaces.discard(outcome.workspace.id, principal.id, { quiet: true })
      const notes = [...(outcome.notes ?? []), ...leftAsHere]
      return {
        ok: true,
        ...outcome,
        workspace: undefined,
        ...(notes.length > 0 ? { notes } : {}),
        ...(keeping ? { opened: true, replaced: false, kept: [] } : {}),
        ...told,
      }
    }

    // Into the workspace named, replacing what this source staged there before.
    // Story 658: into one the person is in; an earlier one of the source's discarded only by
    // its owner or an administrator.
    const yours = (w: Workspace | undefined) =>
      w && isWorkspaceMember(w, principal.id, principal.groupKeys ?? []) ? w : undefined
    const named = /^[0-9a-f-]{36}$/i.test(input.into)
      ? yours(await workspaces.byKey(input.into))
      : (await workspaces.forUser(principal.id, principal.groupKeys)).find(
          (w) => isStagedInto(w) && w.name === input.into,
        )
    const earlier = input.asImport
      ? []
      : (
          await Promise.all(
            (await sources.stagedAllFrom(input.source)).map((id) => workspaces.byId(id)),
          )
        ).filter((w): w is Workspace => w !== undefined)
    let into = named?.state === 'open' ? named : undefined
    // Story 877: read before this one is put in its place.
    const last = into ? await sources.stagedIn(into.id) : undefined
    const broughtBefore = into ? await sources.broughtIn(into.id) : {}
    const besides: ChangeConflict[] = []
    const replacing: Workspace[] = []
    if (keeping) besides.push(...keeping.besides)
    else if (earlier.length > 0 && (!into || earlier.some((w) => w.id === into?.id))) {
      for (const before of earlier)
        if (discardable(before)) replacing.push(before)
        else if (!besides.length)
          besides.push({
            change: change.key,
            item: input.source,
            says: `"${input.source}" was staged before into a workspace that is not yours; this is staged beside it.`,
          })
      into = undefined
    }
    const outcome = await asChecked(() =>
      replacing.length === 0
        ? stage(
            [{ change, media }],
            principal,
            into,
            false,
            false,
            false,
            false,
            input.asImport !== undefined && into?.stagedReadOnly === false,
          )
        : wholly(
            async (transfer, tx) => {
              for (const before of replacing)
                await new WorkspaceRepository(tx).discard(before.id, principal.id)
              return transfer.stage([{ change, media }], principal)
            },
            { bundles: [{ change, media }] },
          ),
    )
    if ('ok' in outcome) return outcome
    if (outcome.workspace) {
      if (!into) await workspaces.rename(outcome.workspace.id, named?.name ?? input.into)
      const orders = await ordersLeft(db, options.repository, outcome.workspace, change)
      let held: SiteSnapshot | undefined = remembered
      let alone = !into
      let left = new Set<string>()
      if (input.asImport) {
        const staged = await importStaged(
          options,
          outcome.workspace,
          change,
          outcome.conflicts.length > 0,
        )
        // Into one nobody has opened, it is added to what the imports before it left there.
        const before =
          last?.source.startsWith(IMPORT_SOURCE) === true
            ? (JSON.parse(last.snapshot) as Partial<SiteSnapshot>)
            : undefined
        held =
          before && !before.staged
            ? undefined
            : {
                ...importSnapshot(before?.staged ? importsJoined(before.staged, staged) : staged),
                orders: before?.orders,
              }
        alone ||= before?.alone === true
        if (outcome.conflicts.length > 0)
          left = new Set(change.pages.flatMap((p) => (p.key in staged.pages ? [] : [p.key])))
        if (replaced.length > 0)
          await workspaces.sayReplaced(outcome.workspace.id, change.key, replaced)
      }
      const remembers = {
        ...broughtBefore,
        ...Object.fromEntries(Object.entries(brought ?? {}).filter(([key]) => !left.has(key))),
      }
      await sources.staged(
        outcome.workspace.id,
        input.source,
        held
          ? JSON.stringify({
              ...held,
              change: change.key,
              prune: input.prune === true,
              orders: { ...held.orders, ...orders },
              ...(alone ? { alone: true as const } : {}),
              ...(Object.keys(remembers).length > 0 ? { brought: remembers } : {}),
            } satisfies SiteSnapshot)
          : '{}',
      )
    }
    const notes = [...(outcome.notes ?? []), ...besides, ...leftAsHere]
    return {
      ok: true,
      ...outcome,
      ...(notes.length > 0 ? { notes } : {}),
      ...(keeping ? { opened: outcome.workspace !== undefined, replaced: false, kept: [] } : {}),
      ...told,
    }
  }

  /** Story 980: what an import brings of each item, for the next to be compared with. */
  async function broughtBy(
    set: ContentSet,
    { after, base }: Record<'after' | 'base', SiteSnapshot['pages']>,
    applied: ReadonlyMap<string, AppliedState>,
    plans: ReadonlyMap<string, NodePlan>,
  ): Promise<BroughtItems> {
    const out: BroughtItems = {}
    for (const node of (await fitSetMedia(db, set)).set.nodes) {
      const key = normaliseUuid(node.key)
      if (isBundleFolder(node.kind) || !after[key]) continue
      const { variants, values } = node.live ?? node
      const last = applied.get(key)
      const kept = plans.get(key)?.order === 'keep' && last !== undefined
      out[key] = {
        state: {
          values: Object.fromEntries(
            values.map((v) => [
              appliedValueKey(v.property, v.culture, v.segment, v.environment),
              v.value,
            ]),
          ),
          byEnvironment: true,
          names: Object.fromEntries(variants.map((v) => [v.culture ?? '', v.name])),
          parent: !base[key] && after[key].parentKey === null ? null : node.parent,
          bundleSortOrder: node.sortOrder,
          sortOrder: kept ? last.sortOrder : 0,
        },
        ...(kept ? {} : { orderHere: true as const }),
      }
    }
    return out
  }

  /**
   * Story 984: under each parent, the file's order of what Main has there already, where that is
   * another. What somebody put in order since the last import straight to Main is left.
   */
  async function ordersIn(
    placing: ReadonlyArray<{
      key: string
      kind: string
      parent: string
      sortOrder: number
      orderUnsaid?: true
    }>,
    applied: ReadonlyMap<string, AppliedState>,
    replace: boolean,
    answered: (key: string) => Side | undefined,
  ): Promise<ChangeOrder[]> {
    const nodes = new NodeRepository(db, { mainOnly: true })
    const rows = new Map(
      (await nodes.byKeys(placing.map((item) => item.key))).map((row) => [
        normaliseUuid(row.key),
        row,
      ]),
    )
    const out: ChangeOrder[] = []
    for (const [parent, group] of Map.groupBy(placing, (item) => item.parent)) {
      const under = parent === 'root' ? null : parent
      const place = await orderPlace(db, under)
      if (!place) continue
      const above = place.parentKey ? (await nodes.byKey(place.parentKey))?.id : SystemNodes.Root
      const sides = new Set<string>()
      const here = group.flatMap((item) => {
        const row = rows.get(item.key)
        if (!row || row.trashed || row.parentId !== above) return []
        const said = answered(item.key)
        if (said === 'keep-local') return []
        const found = orderSide(row.sortOrder, item.sortOrder, applied.get(item.key))
        const side = found === 'keep' && said ? 'take' : found
        if (!replace && side === 'keep') return []
        if (side !== 'unsaid' || !item.orderUnsaid) sides.add(side)
        return [row]
      })
      if (!replace && !sides.has('take') && !sides.has('unsaid')) continue
      const wanted = inBundleOrder(here, group)
      const now = asShown(here)
      if (wanted.every((row, index) => row === now[index])) continue
      const before = await orderShown(db, options.repository, under)
      out.push({
        parentKey: under,
        before,
        keys: reordered(
          before,
          wanted.map((row) => normaliseUuid(row.key)),
        ),
      })
    }
    return out
  }

  /** Story 837: the site as an import deletes files from it, with the workspace it goes into. */
  async function deletesFrom(
    after: SiteSnapshot,
    into: string,
    /** Story 877: only what people changed in the workspace is weighed, the last import's going. */
    keepEdits: boolean,
    naming: readonly string[],
  ): Promise<DeletesFrom> {
    const schema = options.schema()
    const main = new Map((await schema?.copiedNow?.()) ?? [])
    // Of a public file nobody named, only that it is there: reading each would take a while.
    if (naming.some(isPublicFileKey))
      for (const key of (await schema?.publicKeys?.()) ?? [])
        main.set(key, naming.includes(key) ? ((await schema?.textNow?.(key)) ?? '') : '')
    const named = /^[0-9a-f-]{36}$/i.test(into)
      ? await new WorkspaceRepository(db).byKey(into)
      : undefined
    // One nobody opened is replaced.
    const workspace = keepEdits && named?.stagedAsCame ? undefined : named
    const store = new WorkspaceFileRepository(db)
    const changes = new ChangeRepository(db)
    return {
      main,
      ...(workspace
        ? {
            workspace: keepEdits
              ? await peoplesFiles(workspace)
              : {
                  files: await store.files(workspace.id),
                  changes: new Map((await store.changes(workspace.id)).map((c) => [c.path, c])),
                },
          }
        : {}),
      brings: new Map(Object.entries(after.files)),
      siteCode: schema?.startUpCode?.() ?? new Map(),
      reaches: async (path) => ((await schema?.textNow?.(path)) ?? null) !== null,
      throughLink: (path) => schema?.throughLink?.(path) ?? false,
      async asImported(path, text) {
        const [last] = await changes.touching({ file: path })
        const run = last && (await changes.byId(last.id))
        if (!run) return false
        const left = (await changes.itemsOf(run.id)).find((item) => item.path === path)
        if (left?.after !== text) return false
        if (run.kind === 'bundle' || run.kind === 'replace') return true
        // Published from a workspace nobody opened, it is as the import staged it.
        const from =
          run.kind === 'merge' && run.workspaceKey
            ? await new WorkspaceRepository(db).byKey(run.workspaceKey)
            : undefined
        return from?.stagedAsCame === true
      },
      async drawing(types) {
        const counts = await countAffected(
          db,
          types.map((type) => ({ what: 'template' as const, type })),
          workspace?.id,
        )
        const brought = Object.entries(after.pages).filter(([, page]) =>
          types.includes(page.contentTypeAlias),
        )
        const here = new Set(
          (
            await new NodeRepository(db, workspace ? { workspace: workspace.id } : {}).byKeys(
              brought.map(([key]) => key),
            )
          )
            .filter(
              (node) => (node.workspaceId ?? null) === null || node.workspaceId === workspace?.id,
            )
            .map((node) => normaliseUuid(node.key)),
        )
        return new Map(
          types.map((type, at) => {
            const n: AffectedItems = counts[at] ?? {
              pages: 0,
              livePages: 0,
              media: 0,
              members: 0,
              libraryItems: 0,
              liveLibraryItems: 0,
            }
            for (const [key, page] of brought) {
              if (page.contentTypeAlias !== type || here.has(key)) continue
              if (page.kind === 'document') n.pages++
              else if (page.kind === 'element') n.libraryItems++
            }
            return [type, n]
          }),
        )
      },
    }
  }

  /** Story 877: a workspace's files with only what people changed there, not what an import did. */
  async function peoplesFiles(workspace: Workspace) {
    const store = new WorkspaceFileRepository(db)
    const files = await store.files(workspace.id)
    const changes = new Map((await store.changes(workspace.id)).map((c) => [c.path, c]))
    const last = await new ChangeSourceRepository(db).stagedIn(workspace.id)
    const staged = last?.source.startsWith(IMPORT_SOURCE)
      ? ((JSON.parse(last.snapshot) as Partial<SiteSnapshot>).staged?.files ?? {})
      : {}
    const edited = new Set(changes.keys())
    for (const [path, text] of Object.entries(staged))
      if (!sameButVersion(path, files.get(path) ?? null, text)) edited.add(path)
      else {
        edited.delete(path)
        changes.delete(path)
        files.delete(path)
      }
    return { files, changes, edited }
  }

  /**
   * Story 834: the open workspace a source staged again goes into, by its key or its name, one
   * the source was staged into first; and what is said of the others it is staged in.
   */
  async function keepingIn(source: string, into: string, principal: Principal, imported: boolean) {
    const workspaces = new WorkspaceRepository(db)
    const staged = await new ChangeSourceRepository(db).stagedAllFrom(source)
    const yours = (await workspaces.forUser(principal.id, principal.groupKeys)).filter(isStagedInto)
    const byKey = /^[0-9a-f-]{36}$/i.test(into)
    const named = yours.filter((w) => (byKey ? w.key === normaliseUuid(into) : w.name === into))
    const workspace = named.find((w) => staged.includes(w.id)) ?? named[0]
    // Story 877: each import's file may have an id of its own, so its other workspaces say nothing.
    const others = imported ? [] : staged.filter((id) => id !== workspace?.id)
    const known = yours.filter((w) => others.includes(w.id)).map((w) => `"${w.name}"`)
    const where = [
      ...known,
      ...(known.length < others.length ? ['a workspace that is not yours'] : []),
    ].join(', ')
    const besides: ChangeConflict[] =
      others.length > 0
        ? [
            {
              change: source,
              item: source,
              says: `"${source}" was staged before into ${where}, which stays as it is.`,
            },
          ]
        : []
    return { workspace, besides }
  }

  return {
    /** Story 460: who may see a page as a workspace has it. */
    accessIn: (workspace: Workspace, key: string) =>
      accessHere(repo('document', workspace.id), key),
    exportChange,
    exportWorkspace,
    /** Story 730: what a workspace and its copy on another site changed apart, still to settle. */
    linkedConflicts: async (workspace: Workspace) =>
      (await previewWorkspaceMerge(db, options.repository, workspace)).linked ?? [],
    touchedSince,
    exportSince,
    assertWritable,
    heldElsewhere,
    wholly,
    // Each opens a workspace and fills it in several transactions, unless it is in the caller's.
    stage: (...asked: Parameters<typeof stage>) =>
      fillingWorkspaces(db, asked[1].id, () => stage(...asked)),
    stageSite: (...asked: Parameters<typeof stageSite>) =>
      fillingWorkspaces(db, asked[1].id, () => stageSite(...asked)),
    apply: (...asked: Parameters<typeof apply>) =>
      fillingWorkspaces(db, asked[1].id, () => apply(...asked), { leaves: true }),
    mergeStaged,
    sendBack,
    lastChanges,
  }
}

export type ChangeTransfer = ReturnType<typeof createChangeTransfer>
