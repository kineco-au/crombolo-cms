/**
 * Ports the Management API needs from the rest of the application.
 *
 * Declared here as interfaces so this package depends only on @crombolo/core and
 * @crombolo/contracts; the composition root supplies the implementations. The
 * return types come from the generated contract, so an implementation that
 * drifts from the wire shape fails to compile.
 */

import type { DocumentOperations, ElementOperations, MediaOperations } from '@crombolo/content'
import type { ResponseOf } from '@crombolo/contracts'
import type { SearchKind, StoredSearchDocument, UploadSettings } from '@crombolo/core'
import type {
  ApprovalGatePort,
  BlueprintPort,
  ContentTypePort,
  DataTypePort,
  DocumentPort,
  ElementPort,
  MediaPort,
  RedirectPort,
  ReferencePort,
  RelationPort,
  TemplatePort,
  TemplateQueryPort,
} from './ports-content.ts'
import type { DiagnosticsPort } from './ports-diagnostics.ts'
import type { FileSystemPort, Snippet } from './ports-files.ts'
import type { LogViewerPort } from './ports-logs.ts'
import type { MemberGroupPort, MemberPort, PublicAccessPort } from './ports-members.ts'
import type { ModelsBuilderPort } from './ports-models-builder.ts'
import type { PackagePort } from './ports-packages.ts'
import type { UserDataPort, UserGroupPort, UserPort } from './ports-users.ts'
import type { WebhookPort } from './ports-webhooks.ts'
import type { Principal } from './router.ts'

export interface ServerPort {
  status(): ResponseOf<'GetServerStatus'>
  configuration(): ResponseOf<'GetServerConfiguration'>
  information(): ResponseOf<'GetServerInformation'>
  /** What may be uploaded; Umbraco's defaults when omitted. */
  uploadSettings?(): UploadSettings
}

export type ManifestVisibility = 'all' | 'public' | 'private'

export interface ManifestPort {
  /** Asynchronous: an extension's back-office code is built before it is listed (story 320). */
  list(visibility: ManifestVisibility): Promise<ResponseOf<'GetManifestManifest'>>
}

export interface LanguageInput {
  isoCode: string
  name: string
  isDefault: boolean
  isMandatory: boolean
  fallbackIsoCode: string | null
}

export interface LocalizationPort {
  /** Languages live in the database (and `schema/languages.ts`); cultures are the fixed list. */
  allLanguages(): Promise<LanguageInput[]>
  language(isoCode: string): Promise<LanguageInput | undefined>
  /**
   * `by`: who made the write, for the change it is recorded as (story 392). A
   * `refused` says why it was not saved, as a workspace says of a file it cannot change.
   */
  // biome-ignore lint/suspicious/noConfusingVoidType: a save that is made answers nothing
  saveLanguage(language: LanguageInput, by?: string): Promise<void | { refused: string }>
  /** One in use is refused, saying what uses it. */
  deleteLanguage(
    isoCode: string,
    by?: string,
  ): Promise<'deleted' | 'default' | 'in-use' | 'not-found' | { refused: string }>
  cultures(): ResponseOf<'GetCulture'>['items']
}

export interface CurrentUserPort {
  get(principal: Principal): ResponseOf<'GetUserCurrent'> | Promise<ResponseOf<'GetUserCurrent'>>
}

/** Backoffice users by key, for anything that names who did something. */
export interface UserItemPort {
  items(
    keys: readonly string[],
  ): Promise<Array<{ key: string; name: string; avatarUrls: string[]; kind?: 'Default' | 'Api' }>>
}

/** Uploads waiting to be saved into a value (Umbraco's temporary files). */
export interface TemporaryFilePort {
  save(
    id: string,
    file: File,
  ): Promise<
    | { ok: true; file: { id: string; fileName: string; availableUntil: Date } }
    | { ok: false; reason: string }
  >
  get(id: string): Promise<{ id: string; fileName: string; availableUntil: Date } | undefined>
  /** The upload's name and bytes, for files that are read rather than placed. */
  read(id: string): Promise<{ fileName: string; bytes: Uint8Array } | undefined>
  remove(id: string): Promise<boolean>
}

/** Tags in use, for the tags editor's suggestions. */
export interface TagPort {
  list(filter: {
    query?: string
    group?: string
    culture?: string | null
  }): Promise<Array<{ id: string; text: string; group: string; nodeCount: number }>>
}

/**
 * The published content cache behind the Published Status dashboard.
 *
 * Umbraco distinguishes reloading the in-memory cache from rebuilding the
 * database cache it reads (`cmsContentNu`). There is no such table here — the
 * content tables are the source — so the difference is when the cost is paid:
 * a reload drops the snapshot and lets the next request rebuild it, a rebuild
 * builds it before answering.
 */
export interface PublishedCachePort {
  reload(): void
  rebuild(): Promise<void>
  /** Ours completes within the request, so this is only ever false afterwards. */
  isRebuilding(): boolean
}

export type SearchIndexHealth = 'Healthy' | 'Rebuilding' | 'Empty' | 'Unknown'

/** An index as Settings → Search → Search indexes lists it. */
export interface SearchIndexInfo {
  alias: string
  /** What answers it. */
  provider: string
  documentCount: number
  /** `Rebuilding` while items wait to be indexed; `Unknown` while what answers it does not respond. */
  health: SearchIndexHealth
}

/** An item's entries in the audit log, for its Info tab. docs/audit-log.md. */
export interface AuditHistoryPort {
  /** Those of an item of one of these kinds, as the log names them. */
  forItem(
    key: string,
    kinds: readonly string[],
  ): Promise<
    Array<{ userKey: string | null; occurredAt: Date; action: string; detail: string | null }>
  >
  /** When the log began; an item's versions from before then stand in for its entries. */
  startedAt(): Promise<Date | undefined>
  /** Entries older than this have been aged out, and versions standing in for them are too. */
  retainedSince(): Date | undefined
}

/**
 * The search indexes behind Settings → Search → Search indexes. Each answer holds only what the
 * person may open. docs/search.md.
 */
export interface SearchIndexPort {
  indexes(person: Principal): Promise<SearchIndexInfo[]>
  index(person: Principal, alias: string): Promise<SearchIndexInfo | undefined>
  /** False when there is no index by that name. */
  rebuild(alias: string): Promise<boolean>
  /** Undefined when there is no index by that name. */
  search(
    person: Principal,
    alias: string,
    asked: { query: string; culture?: string; skip: number; take: number },
  ): Promise<
    | {
        total: number
        documents: Array<{
          key: string
          kind: SearchKind
          name: string | null
          icon: string | null
        }>
      }
    | undefined
  >
  /** What an index keeps for an item, by language; undefined when there is no such index or item. */
  stored(person: Principal, alias: string, key: string): Promise<StoredSearchDocument[] | undefined>
}

/** Embed markup for a URL, from its oEmbed provider. */
export interface OEmbedPort {
  markup(
    url: string,
    maxWidth?: number,
    maxHeight?: number,
  ): Promise<
    { ok: true; markup: string } | { ok: false; status: 'unsupported' | 'failed'; reason: string }
  >
}

/** A content picker's start node, found from the document being edited. */
export interface DynamicRootPort {
  resolve(query: {
    currentKey: string | null
    parentKey: string | null
    origin: { alias: string; key: string | null }
    steps: Array<{ alias: string; documentTypeKeys: string[] }>
  }): Promise<string[]>
}

/** Preview mode is a cookie; the server owns its name and attributes. */
/** The provider alias the Preview in app option asks for (stories 053 and 827): in the preview window. */
export const APP_PREVIEW_PROVIDER = 'cromboloAppPreview'
/** The same in a tab of the app's own. */
export const APP_PREVIEW_TAB_PROVIDER = 'cromboloAppPreviewTab'
/** What the preview window's address, and its frame's, say for a page the app draws: `in=app`. */
export const PREVIEW_IN = 'in'
export const PREVIEW_IN_APP = 'app'

export interface PreviewPort {
  /**
   * `Set-Cookie` values that enter preview for the signed-in editor, in the workspace the
   * request works in (story 721).
   */
  enter(principal?: Principal): string[] | Promise<string[]>
  /** `Set-Cookie` values that leave it; story 726: what the request's visit kept goes too. */
  exit(request?: Request): string[] | Promise<string[]>
  /**
   * Where a page previews in the site's app, with a preview token for the
   * editor in it, or why it cannot; absent when the site has no app preview.
   */
  inApp?(
    key: string,
    culture: string | null,
    principal: Principal,
  ): Promise<{ url: string } | { message: string }>
}

export interface DictionaryItemModel {
  key: string
  name: string
  parentKey: string | null
  translations: Array<{ isoCode: string; translation: string }>
}

export type DictionaryWriteStatus =
  | 'Success'
  | 'DuplicateItemKey'
  | 'DuplicateKey'
  | 'ParentNotFound'
  | 'NotFound'
  | 'InvalidParent'
  | 'InvalidLanguage'

/** Dictionary items and their translations. */
export interface DictionaryPort {
  all(filter?: string): Promise<DictionaryItemModel[]>
  get(key: string): Promise<DictionaryItemModel | undefined>
  items(keys: readonly string[]): Promise<DictionaryItemModel[]>
  children(
    parentKey: string | null,
  ): Promise<Array<{ key: string; name: string; parentKey: string | null; hasChildren: boolean }>>
  /** The item and its ancestors, root first. */
  ancestry(key: string): Promise<DictionaryItemModel[]>
  /** `by`: who made the write, for the change it is recorded as (story 392). */
  create(item: DictionaryItemModel, by?: string): Promise<DictionaryWriteStatus>
  update(
    key: string,
    change: { name: string; translations: DictionaryItemModel['translations'] },
    by?: string,
  ): Promise<DictionaryWriteStatus>
  move(key: string, parentKey: string | null, by?: string): Promise<DictionaryWriteStatus>
  delete(key: string, by?: string): Promise<DictionaryWriteStatus>
  /** The item, with its descendants when asked, as a `.udt` file. */
  export(
    key: string,
    includeChildren: boolean,
  ): Promise<{ fileName: string; content: string } | undefined>
  /** Creates or updates the items in an uploaded `.udt` file, under `parentKey`. */
  import(
    temporaryFileId: string,
    parentKey: string | null,
    by?: string,
  ): Promise<
    | { ok: true; key: string }
    | { ok: false; status: 'NotFound' | 'ParentNotFound' | 'Invalid'; reason: string }
  >
}

export interface AuthPort {
  /** Ends the caller's session. */
  signOut(principal: Principal): Promise<void>
}

export interface ManagementApiDeps {
  server: ServerPort
  /** Health checks, troubleshooting and the upgrade check; needs the database. */
  diagnostics?: DiagnosticsPort
  manifests: ManifestPort
  localization: LocalizationPort
  currentUser: CurrentUserPort
  users?: UserItemPort
  preview?: PreviewPort
  dynamicRoots?: DynamicRootPort
  temporaryFiles?: TemporaryFilePort
  media?: MediaPort
  /** Every media write, with its rules and its events (story 165); required alongside `media`. */
  mediaOperations?: MediaOperations
  tags?: TagPort
  oembed?: OEmbedPort
  blueprints?: BlueprintPort
  contentTypes?: ContentTypePort
  mediaTypes?: ContentTypePort
  memberTypes?: ContentTypePort
  dataTypes?: DataTypePort
  templates?: TemplatePort
  documents?: DocumentPort
  /** Approval workflows: the gate on publishing and saving a page a workflow covers. */
  approvals?: ApprovalGatePort
  /** Every document write, with its rules and its events (story 170); required alongside `documents`. */
  documentOperations?: DocumentOperations
  /** Every Library write, with its rules and its audit entries (story 361); required alongside `elements`. */
  elementOperations?: ElementOperations
  dictionary?: DictionaryPort
  userManagement?: UserPort
  userGroups?: UserGroupPort
  userData?: UserDataPort
  /** The site's `components/` tree: one root, folders and all. */
  components?: FileSystemPort
  componentSnippets?: readonly Snippet[]
  stylesheets?: FileSystemPort
  scripts?: FileSystemPort
  logViewer?: LogViewerPort
  modelsBuilder?: ModelsBuilderPort
  publishedCache?: PublishedCachePort
  searchIndex?: SearchIndexPort
  auditHistory?: AuditHistoryPort
  /** The template editor's query builder. */
  templateQuery?: TemplateQueryPort
  memberGroups?: MemberGroupPort
  members?: MemberPort
  publicAccess?: PublicAccessPort
  elements?: ElementPort
  references?: ReferencePort
  relations?: RelationPort
  webhooks?: WebhookPort
  redirects?: RedirectPort
  packages?: PackagePort
}
