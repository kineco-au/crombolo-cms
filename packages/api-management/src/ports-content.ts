/**
 * Ports for content types, data types, templates and documents.
 *
 * Return types come from the generated contract so an implementation that drifts
 * from the wire shape fails to compile.
 */
import type {
  ComponentModel,
  ContentTypeAggregate,
  DataTypeModel,
  DocumentAggregate,
  DocumentTreeItem,
  DocumentValidationError,
  DocumentValue,
  DocumentVersionSummary,
  ElementTreeItem,
  Page,
  RollbackPlan,
  TreeItem,
} from '@crombolo/core'
import type { Principal } from './router.ts'

/** When a culture (null: the invariant variant) goes live and comes down. */
export interface PublishSchedule {
  culture: string | null
  publishTime: Date | null
  unpublishTime: Date | null
  /** The request gave this language no schedule, so it is published now. */
  now?: true
}

/** A failed port call; `status` overrides the handler's default 400 (409 for a write gate). */
export type PortFailure = {
  ok: false
  reason: string
  status?: number
  /** Why, as a word the client may key off, such as `ManagedOutside`. */
  operationStatus?: string
  /** Validation failures, when the reason is the request's values. */
  errors?: DocumentValidationError[]
  /** The site can't be written to now: the same may be asked again later. */
  passing?: true
}

export interface SkipTake {
  skip: number
  take: number
}

/** A settings tree page: folders and items, or folders only. */
export interface TreePage extends SkipTake {
  foldersOnly?: boolean
}

export interface FolderInput {
  key?: string
  name: string
  parentKey: string | null
}

/** Content types and media types share one port shape. */
export type ContentTypeKind = 'document' | 'media' | 'member'

/** Umbraco's TreeItemKind: which of folders and items a search returns. */
export type TreeItemKind = 'All' | 'Item' | 'Folder'

/** The Library section: a tree of folders, with no items in it yet. */
/**
 * The Library section: Umbraco 18's Elements.
 *
 * Publishable, versioned content with no URL and no template — so this is the
 * document port without URLs, templates, schedules or domains, plus the folders
 * elements are gathered in. `folders` and the four tree reads stay as they were,
 * because a folder is a plain node and the generic folder port already carries it.
 */
/** Whom an element version names as its author: a user, by key. */
export type ElementAuthor = { id: string } | null

export interface ElementPort {
  folders: FolderPort
  treeRoot(paging: TreePage): Promise<Page<ElementTreeItem>>
  treeChildren(parentKey: string, paging: TreePage): Promise<Page<ElementTreeItem>>
  ancestors(descendantKey: string): Promise<ElementTreeItem[]>
  items(keys: readonly string[]): Promise<ElementTreeItem[]>
  treeSiblings(
    target: string,
    before: number,
    after: number,
  ): Promise<{ items: ElementTreeItem[]; totalBefore: number; totalAfter: number } | undefined>

  byKey(key: string): Promise<DocumentAggregate | undefined>
  /** The item as the editor is given it: its blocks say where they show (story 597). */
  forEditor?(item: DocumentAggregate): Promise<DocumentAggregate>
  /** The published version's values; undefined when nothing is published. */
  byKeyPublished(key: string): Promise<DocumentAggregate | undefined>
  validate(input: SaveDocument, cultures: string[] | null): Promise<DocumentValidationError[]>
  create(
    input: SaveDocument,
    author: ElementAuthor,
  ): Promise<{ ok: true; key: string } | PortFailure>
  update(
    key: string,
    input: SaveDocument,
    author: ElementAuthor,
  ): Promise<{ ok: true } | PortFailure>
  createAndPublish(
    input: SaveDocument,
    cultures: string[] | null,
    author: ElementAuthor,
  ): Promise<{ ok: true; key: string } | PortFailure>
  updateAndPublish(
    key: string,
    input: SaveDocument,
    cultures: string[] | null,
    author: ElementAuthor,
  ): Promise<{ ok: true } | PortFailure>
  /**
   * Publishes now, or sets or clears times: an entry that carries a schedule
   * publishes nothing, unless its publish time has passed, as a document's does.
   */
  publish(
    key: string,
    cultures: string[] | null,
    schedules?: readonly PublishSchedule[],
  ): Promise<{ ok: true; scheduledOnly: boolean } | PortFailure>
  unpublish(key: string, cultures: string[] | null): Promise<{ ok: true } | PortFailure>
  copy(
    key: string,
    targetKey: string | null,
    options: { includeDescendants: boolean; key?: string },
    author: ElementAuthor,
  ): Promise<{ ok: true; key: string } | PortFailure>
  move(key: string, targetKey: string | null): Promise<{ ok: true } | PortFailure>
  moveToRecycleBin(key: string): Promise<boolean>
  remove(key: string): Promise<boolean>
  /** `targetKey` undefined restores to where it was trashed from. */
  restore(key: string, targetKey: string | null | undefined): Promise<{ ok: true } | PortFailure>
  /** Story 440: answers every item it deleted; `only` some of what is at the top of the bin. */
  emptyRecycleBin(only?: readonly string[]): Promise<string[]>
  /** null at the root; undefined when the element, or folder where one is asked for, does not exist. */
  originalParent(key: string, folder: boolean): Promise<string | null | undefined>
  recycleBin(parentKey: string | null, paging: SkipTake): Promise<Page<ElementTreeItem>>
  recycleBinSiblings(
    target: string,
    before: number,
    after: number,
  ): Promise<{ items: ElementTreeItem[]; totalBefore: number; totalAfter: number } | undefined>
  search(
    query: string,
    options: {
      trashed?: boolean
      parentKey?: string | null
      typeKeys?: readonly string[]
    } & SkipTake,
  ): Promise<Page<ElementTreeItem>>
  versions(key: string): Promise<DocumentVersionSummary[]>
  /** The element as it stood at a version. */
  atVersion(
    versionId: string,
  ): Promise<{ versionId: string; document: DocumentAggregate } | undefined>
  rollback(versionId: string): Promise<boolean>
  /** Story 440: an earlier version brought back, answering the element's key. */
  rollbackElement(
    versionId: string,
    scope?: {
      cultures?: readonly string[]
      properties?: ReadonlyArray<{ alias: string; culture: string | null }>
    },
  ): Promise<string | undefined>
  /** Story 592: the languages a rollback would write, without writing it. */
  rollbackPlan(
    versionId: string,
    scope?: {
      cultures?: readonly string[]
      properties?: ReadonlyArray<{ alias: string; culture: string | null }>
    },
  ): Promise<RollbackPlan | undefined>
  setPreventCleanup(versionId: string, prevent: boolean): Promise<boolean>
  /** The author the audit log falls back to, as documents and media do. */
  systemUserKey(): Promise<string | null>
  /**
   * Folders move and trash too, which no other area's folders do — so these are
   * here rather than on the shared `FolderPort`.
   */
  moveFolder(key: string, targetKey: string | null): Promise<{ ok: true } | PortFailure>
  folderToRecycleBin(key: string): Promise<boolean>
  /** The folders alone, for the picker that chooses where a folder goes. */
  folderItems(keys: readonly string[]): Promise<ElementTreeItem[]>
}

/** A folder can't be given that name there, or go there: the message says why (story 1004). */
export class FolderRefused extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message)
  }
}

export interface FolderPort {
  /** Name search over the tree's folders and items. */
  search(query: string, kind: TreeItemKind, paging: SkipTake): Promise<Page<TreeItem>>
  folder(
    key: string,
  ): Promise<
    { key: string; name: string; parentKey: string | null; isTrashed: boolean } | undefined
  >
  createFolder(input: FolderInput): Promise<{ ok: true; key: string } | PortFailure>
  /** Throws `FolderRefused` for a name it can't have. */
  renameFolder(key: string, name: string, by?: string): Promise<boolean>
  /** Throws `FolderRefused` where its files could not be changed. */
  deleteFolder(key: string): Promise<'deleted' | 'not-empty' | 'not-found'>
  /** Throws `FolderRefused` where one of its name is there. */
  moveFolder(
    key: string,
    targetKey: string | null,
    by?: string,
  ): Promise<'moved' | 'not-found' | 'target-not-found' | 'below-itself'>
  siblings(
    target: string,
    before: number,
    after: number,
    foldersOnly?: boolean,
  ): Promise<{ items: TreeItem[]; totalBefore: number; totalAfter: number } | undefined>
}

export interface TreePort {
  root(paging: SkipTake): Promise<Page<TreeItem>>
  children(parentKey: string, paging: SkipTake): Promise<Page<TreeItem>>
  ancestors(descendantKey: string): Promise<TreeItem[]>
  items(keys: readonly string[]): Promise<TreeItem[]>
}

/**
 * Story 523: where a new type was asked for, sent by the back office beside Umbraco's own
 * create: the kind chosen for a content type, and the folder on disk it was made from.
 */
export interface NewTypePlace {
  kind?: 'page' | 'block' | 'composition'
  folder?: string
}

/** The place a create body says, or undefined for one that says none. */
export function newTypePlace(body: Record<string, unknown>): NewTypePlace | undefined {
  const said = body.crombolo
  if (!said || typeof said !== 'object') return undefined
  const { kind, folder } = said as Record<string, unknown>
  const place: NewTypePlace = {}
  if (kind === 'page' || kind === 'block' || kind === 'composition') place.kind = kind
  if (typeof folder === 'string' && folder.trim()) place.folder = folder.trim()
  return place.kind || place.folder ? place : undefined
}

export interface ContentTypePort extends TreePort {
  byKey(key: string): Promise<ContentTypeAggregate | undefined>
  create(
    aggregate: ContentTypeAggregate,
    principal: Principal,
    place?: NewTypePlace,
    /** `key`: the one it has, a deleted type's where it is made again by that one's alias. */
  ): Promise<{ ok: true; key?: string } | PortFailure>
  update(
    key: string,
    aggregate: ContentTypeAggregate,
    principal: Principal,
  ): Promise<{ ok: true } | PortFailure>
  /**
   * 'in-workspace' when an open workspace has changed it (story 376): refused,
   * unless `force`, which only an administrator may ask. `inUse` while anything uses it,
   * in Main, a workspace or the recycle bin, saying what as `person` may be told it: refused
   * always (story 972). A failure where its file cannot be changed, as where the site's
   * code is locked (story 527).
   */
  remove(
    key: string,
    options: { force?: boolean; person: Principal },
  ): Promise<boolean | 'in-workspace' | { inUse: string } | PortFailure>
  /** The type as Umbraco's `.udt` XML, or undefined when it is not there. */
  exportUdt(key: string): Promise<string | undefined>
  /**
   * Creates from a `.udt` document, or updates `targetKey` from one. `mismatch`
   * means the file describes a different kind or a different type.
   */
  importUdt(
    xml: string,
    principal: Principal,
    targetKey?: string,
  ): Promise<
    | { status: 'ok'; key: string; leftOut?: string[] }
    | { status: 'not-found' | 'invalid' | 'mismatch' | 'refused'; reason?: string; code?: number }
  >
  /** The type's values as a JSON Schema, or undefined when it is not there. */
  jsonSchema(key: string): Promise<Record<string, unknown> | undefined>
  allowedAtRoot(paging: SkipTake): Promise<Page<ContentTypeAggregate>>
  allowedInLibrary(paging: SkipTake): Promise<Page<ContentTypeAggregate>>
  allowedChildren(key: string, paging: SkipTake): Promise<Page<ContentTypeAggregate>>
  byKeys(keys: readonly string[]): Promise<ContentTypeAggregate[]>
  search(
    query: string,
    options: { isElement?: boolean } & SkipTake,
  ): Promise<Page<ContentTypeAggregate>>
  compositionReferences(key: string): Promise<ContentTypeAggregate[]>
  allowedParents(key: string): Promise<string[]>
  availableCompositions(request: {
    key: string | null
    isElement: boolean
    currentPropertyAliases: string[]
    currentCompositeKeys: string[]
    /** What the type is as it is edited, where the request says; otherwise as it was saved. */
    variesByCulture?: boolean
    isForm?: boolean
  }): Promise<Array<{ type: ContentTypeAggregate; folderPath: string[]; isCompatible: boolean }>>
  /** A failure where its files could not be moved with it (story 1008). */
  /** `by`: who asks, whose change it is. */
  move(key: string, parentKey: string | null, by?: string): Promise<boolean | PortFailure>
  copy(
    key: string,
    parentKey: string | null,
    principal: Principal,
  ): Promise<ContentTypeAggregate | PortFailure | undefined>
  /** Whether a page type has a template: the file of its name (story 498). */
  hasTemplate?(alias: string): boolean
  /** Writes the type's template, as the "Create template" toggle does. Content types only. */
  createTemplate(
    key: string,
    template: { alias: string; name: string; isDefault: boolean },
    principal: Principal,
  ): Promise<{ ok: true; key: string } | PortFailure>
  folders: FolderPort
  /** Tree pages that may include folders. */
  treeRoot(paging: TreePage): Promise<Page<TreeItem>>
  treeChildren(parentKey: string, paging: TreePage): Promise<Page<TreeItem>>
}

export interface DataTypePort extends TreePort {
  /** The value a data type stores, as a JSON Schema; undefined when missing. */
  valueSchema(
    key: string,
  ): Promise<{ valueTypeName: string; jsonSchema: Record<string, unknown> } | undefined>
  byKey(key: string): Promise<DataTypeModel | undefined>
  byKeys(keys: readonly string[]): Promise<DataTypeModel[]>
  /** The key a new one takes: a deleted one's of that name, where kept values need it. */
  keyFor?(key: string, name: string): Promise<string>
  /** A failure when the save would leave the schema files invalid (story 344). */
  save(
    model: DataTypeModel,
    principal: Principal,
    /** Story 525: a new data type's folder on disk, as its create asked. */
    place?: NewTypePlace,
    /** `isNew` refuses an id something else has (story 1007). */
    how?: { isNew?: boolean },
  ): Promise<PortFailure | undefined>
  /** 'in-use' when a property type still uses it; 'in-workspace' as for a type (story 376); a failure as for a type. */
  remove(
    key: string,
    options?: { force?: boolean; by?: string },
  ): Promise<boolean | 'in-use' | 'in-workspace' | PortFailure>
  filter(
    criteria: { name?: string; editorAlias?: string; editorUiAlias?: string },
    paging: SkipTake,
  ): Promise<Page<DataTypeModel>>
  search(query: string, paging: SkipTake): Promise<Page<DataTypeModel>>
  /** Whether any current value is saved through it; undefined when it does not exist. */
  isUsed?(key: string): Promise<boolean | undefined>
  /** Whether any current value is saved for a property; undefined when there is no such property. */
  propertyIsUsed?(contentTypeKey: string, alias: string): Promise<boolean | undefined>
  /** The names of the types that keep it from being deleted. */
  typesUsing(key: string): Promise<string[]>
  referencedBy(key: string): Promise<
    Array<{
      propertyKey: string
      alias: string
      name: string
      contentType: { key: string; alias: string; name: string; icon: string }
    }>
  >
  /** A failure where its files could not be moved with it (story 1008). */
  /** `by`: who asks, whose change it is. */
  move(key: string, parentKey: string | null, by?: string): Promise<boolean | PortFailure>
  copy(
    key: string,
    parentKey: string | null,
    principal: Principal,
  ): Promise<DataTypeModel | PortFailure | undefined>
  folders: FolderPort
  treeRoot(paging: TreePage): Promise<Page<TreeItem>>
  treeChildren(parentKey: string, paging: TreePage): Promise<Page<TreeItem>>
}

export interface TemplatePort extends TreePort {
  /** Crombolo: the site keeps template files read-only in the back office (story 337). */
  readOnly?: boolean
  byKey(key: string): Promise<ComponentModel | undefined>
  /**
   * Writes the template of the page type it names (story 498), answering it as
   * saved; `refused` when no page type has that name or the file was not written.
   */
  save(model: ComponentModel, principal: Principal): Promise<ComponentModel | { refused: string }>
  remove(key: string, principal: Principal): Promise<boolean>
  /** A starter view for a new template, as Umbraco scaffolds one. */
  scaffold(name: string, alias: string): string
  search(query: string, paging: SkipTake): Promise<Page<ComponentModel>>
  siblings(
    target: string,
    before: number,
    after: number,
  ): Promise<{ items: TreeItem[]; totalBefore: number; totalAfter: number } | undefined>
}

export interface DocumentPort extends TreePort {
  /** Whether a page type has a template: the file of its name (story 498). */
  hasTemplate?(typeAlias: string): boolean
  byKey(key: string): Promise<DocumentAggregate | undefined>
  /** The item as the editor is given it: its blocks say where they show (story 597). */
  forEditor?(item: DocumentAggregate): Promise<DocumentAggregate>
  /** Every property alias its type has, compositions included. */
  propertyAliases?(key: string): Promise<string[] | undefined>
  /** The published version's values; undefined when nothing is published. */
  byKeyPublished(key: string): Promise<DocumentAggregate | undefined>
  /** What the editor asks before a save: the rules the server would enforce. */
  validate(input: SaveDocument, cultures: string[] | null): Promise<DocumentValidationError[]>
  /** The content tree's own items, richer than the generic tree item. */
  treeRoot(paging: SkipTake): Promise<Page<DocumentTreeItem>>
  treeChildren(parentKey: string, paging: SkipTake): Promise<Page<DocumentTreeItem>>
  treeAncestors(descendantKey: string): Promise<DocumentTreeItem[]>
  /** Documents by key, in the order asked, skipping unknown keys. */
  documentItems(keys: readonly string[]): Promise<DocumentTreeItem[]>
  treeSiblings(
    target: string,
    before: number,
    after: number,
  ): Promise<{ items: DocumentTreeItem[]; totalBefore: number; totalAfter: number } | undefined>
  search(
    query: string,
    options: {
      trashed?: boolean
      parentKey?: string | null
      typeKeys?: readonly string[]
    } & SkipTake,
  ): Promise<Page<DocumentTreeItem>>
  recycleBin(parentKey: string | null, paging: SkipTake): Promise<Page<DocumentTreeItem>>
  recycleBinSiblings(
    target: string,
    before: number,
    after: number,
  ): Promise<{ items: DocumentTreeItem[]; totalBefore: number; totalAfter: number } | undefined>
  /** null at the root; undefined when the document does not exist. */
  originalParent(key: string): Promise<string | null | undefined>
  /** Replaces the scheduled publish/unpublish of each culture given. */
  schedule(
    key: string,
    entries: ReadonlyArray<{
      culture: string | null
      publishTime: Date | null
      unpublishTime: Date | null
    }>,
  ): Promise<boolean>
  domains(key: string): Promise<DocumentDomains | undefined>
  /** Every action the user may subscribe to on the document, and whether they have. */
  notifications(
    key: string,
    principal: Principal,
  ): Promise<Array<{ actionId: string; alias: string; subscribed: boolean }> | undefined>
  /**
   * Replaces the user's subscriptions. `unavailable` refuses a new one on a
   * site that cannot send e-mail; clearing them is always allowed.
   */
  setNotifications(
    key: string,
    principal: Principal,
    actionIds: string[],
  ): Promise<'saved' | 'notFound' | 'unavailable'>
  /** The document as it stood at a version. */
  atVersion(
    versionId: string,
  ): Promise<{ versionId: string; document: DocumentAggregate } | undefined>
  versions(key: string): Promise<DocumentVersionSummary[]>
  /** Who a version with no recorded author is attributed to: the first administrator. */
  systemUserKey(): Promise<string | null>
  setPreventCleanup(versionId: string, prevent: boolean): Promise<boolean>
  /** Published URLs per culture, for the editor's info panel. */
  urls(key: string): Promise<Array<{ culture: string | null; url: string }>>
  /** A page of a document's children, without `excludeKeys` in the page or the total. */
  collection(
    parentKey: string | null,
    options: DocumentCollectionQuery,
    excludeKeys?: readonly string[],
  ): Promise<Page<DocumentCollectionItem>>
}

/** What a list view asks for: a page, searched by name and sorted by a column. */
export interface DocumentCollectionQuery extends SkipTake {
  filter?: string
  /** A column's alias; one the list cannot sort by keeps the sort order. */
  orderBy?: string
  orderDirection?: 'Ascending' | 'Descending'
  /** The culture whose names are searched and sorted. */
  orderCulture?: string
}

/** A row of a list view: the document, and what the list shows beside it. */
export type DocumentCollectionItem = DocumentAggregate & {
  isProtected: boolean
  hasChildren: boolean
  creator: string | null
  updater: string | null
}

export interface SaveDocument {
  key: string
  contentTypeKey: string
  /** Taken and not kept (story 498). */
  componentKey?: string | null
  parentKey: string | null
  values: DocumentValue[]
  variants: Array<{ culture: string | null; segment: string | null; name: string }>
  /** The blueprint a new page starts from (story 1010). */
  copyOf?: string
}

export interface DocumentDomains {
  defaultIsoCode: string | null
  domains: Array<{ domainName: string; isoCode: string }>
}

/** Document blueprints: documents that are never published, used to prefill new ones. */
export interface BlueprintPort {
  byKey(key: string): Promise<DocumentAggregate | undefined>
  /** The item as the editor is given it: its blocks say where they show (story 597). */
  forEditor?(item: DocumentAggregate): Promise<DocumentAggregate>
  create(input: SaveDocument, principal: Principal): Promise<{ ok: true } | PortFailure>
  update(
    key: string,
    input: SaveDocument,
    principal: Principal,
  ): Promise<{ ok: true } | PortFailure>
  /** A blueprint from a document's current draft, under `name`. */
  fromDocument(
    documentKey: string,
    init: { key: string; name: string; parentKey: string | null },
    principal: Principal,
  ): Promise<{ ok: true; key: string } | PortFailure>
  /** `principal`: who removed it, for the change it is recorded as (story 392). */
  remove(key: string, principal?: Principal): Promise<boolean>
  move(key: string, targetKey: string | null): Promise<{ ok: true } | PortFailure>
  versions(key: string): Promise<DocumentVersionSummary[]>
  systemUserKey(): Promise<string | null>
  /** Blueprints of one content type, by name. */
  forContentType(
    contentTypeKey: string,
    paging: SkipTake,
  ): Promise<Page<{ key: string; name: string }>>
  treeRoot(paging: TreePage): Promise<Page<TreeItem>>
  treeChildren(parentKey: string, paging: TreePage): Promise<Page<TreeItem>>
  treeAncestors(descendantKey: string): Promise<TreeItem[]>
  treeSiblings(
    target: string,
    before: number,
    after: number,
    foldersOnly?: boolean,
  ): Promise<{ items: TreeItem[]; totalBefore: number; totalAfter: number } | undefined>
  items(
    keys: readonly string[],
  ): Promise<Array<{ key: string; name: string; contentTypeKey: string; icon: string }>>
  folders: FolderPort
}

/** Media: documents that never publish, whose file is served at its `umbracoFile` path. */
export interface MediaPort {
  byKey(key: string): Promise<DocumentAggregate | undefined>
  /** The item as the editor is given it: its blocks say where they show (story 597). */
  forEditor?(item: DocumentAggregate): Promise<DocumentAggregate>
  validate(input: SaveDocument): Promise<DocumentValidationError[]>
  originalParent(key: string): Promise<string | null | undefined>
  versions(key: string): Promise<DocumentVersionSummary[]>
  systemUserKey(): Promise<string | null>
  treeRoot(paging: SkipTake): Promise<Page<DocumentTreeItem>>
  treeChildren(parentKey: string, paging: SkipTake): Promise<Page<DocumentTreeItem>>
  treeAncestors(descendantKey: string): Promise<DocumentTreeItem[]>
  treeSiblings(
    target: string,
    before: number,
    after: number,
  ): Promise<{ items: DocumentTreeItem[]; totalBefore: number; totalAfter: number } | undefined>
  recycleBin(parentKey: string | null, paging: SkipTake): Promise<Page<DocumentTreeItem>>
  items(keys: readonly string[]): Promise<DocumentTreeItem[]>
  search(
    query: string,
    options: {
      trashed?: boolean
      parentKey?: string | null
      typeKeys?: readonly string[]
    } & SkipTake,
  ): Promise<Page<DocumentTreeItem>>
  /** A folder's children for the media collection view, with their values. */
  collection(
    parentKey: string | null,
    options: {
      filter?: string
      orderBy: string
      orderDirection: 'Ascending' | 'Descending'
      /** The language names are filtered and sorted in; the default when absent (story 581). */
      culture?: string | null
    } & SkipTake,
  ): Promise<
    Page<DocumentAggregate & { sortOrder: number; creator: string | null; hasChildren: boolean }>
  >
  /** The URL of each item's file, if it has one; and of each language's, where it varies by language. */
  urls(
    keys: readonly string[],
  ): Promise<
    Array<{ key: string; url: string | null; byCulture?: Array<{ culture: string; url: string }> }>
  >
  /** Media types an upload of this extension can become, as Umbraco matches them. */
  typesForExtension(
    extension: string,
  ): Promise<Array<{ key: string; name: string; icon: string; matched: boolean }>>
  /** Media types that act as folders: no file, and something allowed inside. */
  folderTypes(): Promise<Array<{ key: string; name: string; icon: string }>>
}

/**
 * What refers to a document, media item or member — the Info tab's list. What `person` may not
 * open is counted, and stands there without its name.
 */
export interface ReferencePort {
  /** What refers to anything of this kind in the recycle bin, as the empty-bin dialog asks. */
  recycleBinReferencedBy?(
    area: 'Document' | 'Media' | 'Element',
    paging: SkipTake,
    person?: Principal,
  ): Promise<Page<unknown>>
  referencedBy(key: string, paging: SkipTake, person?: Principal): Promise<Page<unknown>>
  referencedDescendants(
    key: string,
    paging: SkipTake,
    person?: Principal,
  ): Promise<Page<{ id: string }>>
  areReferenced(keys: readonly string[], paging: SkipTake): Promise<Page<{ id: string }>>
}

/** A relation type as the wire carries it: `RelationTypeResponseModel`. */
export interface RelationTypeView {
  id: string
  alias: string
  name: string
  parentObject: { id: string; name: string } | null
  childObject: { id: string; name: string } | null
  isBidirectional: boolean
  isDependency: boolean
}

/** Umbraco's relation types, read-only, with relations derived for each (story 046). */
export interface RelationPort {
  types(): readonly RelationTypeView[]
  /** Undefined when there is no such type. What `person` may not open is not named. */
  relations(
    typeKey: string,
    paging: SkipTake,
    person?: Principal,
  ): Promise<Page<unknown> | undefined>
}

/** One redirect as the dashboard and the Info tab read it. */
export interface RedirectListing {
  key: string
  originalUrl: string
  destinationUrl: string
  culture: string | null
  /** The document it points at, when it points at one. */
  documentKey: string | null
  created: Date
  /** A rule the site's configuration owns cannot be deleted through the API. */
  isConfigured: boolean
}

/** The Redirect URL Management dashboard, and the redirects on a page's Info tab. */
export interface RedirectPort {
  list(filter: string | undefined, paging: SkipTake): Promise<Page<RedirectListing>>
  byDocument(key: string, paging: SkipTake): Promise<Page<RedirectListing>>
  /**
   * `'configured'` refuses a rule the site's config owns; `refused`, a hand-made one a locked
   * site takes only in a change (story 544). `by` is who removes it.
   */
  remove(
    key: string,
    by?: string,
  ): Promise<'deleted' | 'notFound' | 'configured' | { refused: { title: string; detail: string } }>
  /** Whether renaming a page records a redirect; from the site's config. */
  isTracking(): boolean
}

/** One filter the template query builder applies, in the contract's vocabulary. */
export interface TemplateQueryFilter {
  propertyAlias: string
  constraintValue: string
  operator: string
}

export interface TemplateQuerySort {
  propertyAlias: string
  direction: string | null
}

/** A query the builder describes, normalised out of the wire model. */
export interface TemplateQueryRequest {
  /** The document the query starts below, or null for the page being rendered. */
  rootKey: string | null
  documentTypeAlias: string | null
  filters: TemplateQueryFilter[]
  sort: TemplateQuerySort | null
  take: number
}

export interface TemplateQueryItem {
  icon: string
  name: string
}

/**
 * Runs what the query builder describes, so the count and the sample it shows
 * are the answer the generated snippet would give.
 */
export interface TemplateQueryPort {
  /** The aliases a query may be narrowed to: the routable content types. */
  documentTypeAliases(): Promise<string[]>
  execute(request: TemplateQueryRequest): Promise<{ items: TemplateQueryItem[]; total: number }>
}

/**
 * Approval before publishing (story 028): asked before a publish or an unpublish in Main, so
 * a page a workflow covers goes through a workspace. Each answer is undefined to go ahead, or
 * what to tell the person.
 */
export interface ApprovalGatePort {
  publishRefusal(
    principal: Principal,
    key: string,
    action: 'publish' | 'unpublish',
  ): Promise<string | undefined>
  /** A branch publish: the root and every page below it. */
  branchRefusal(principal: Principal, key: string): Promise<string | undefined>
  /** A page created and published in one go, by where it will sit and its type. */
  newPageRefusal(
    principal: Principal,
    parentKey: string | null,
    contentTypeKey: string,
  ): Promise<string | undefined>
}
