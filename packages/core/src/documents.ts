/**
 * The document aggregate.
 *
 * Values are a flat list keyed by (alias, culture, segment), matching the wire
 * format, because that is also how they are stored: one `property_data` row per
 * combination.
 */
import { type MediaLanguages, mediaViewOf } from './media-languages.ts'

export interface DocumentValue {
  alias: string
  culture: string | null
  segment: string | null
  /** The environment this value is for, over the shared value; absent for the shared one (story 387). */
  environment?: string | null
  value: unknown
  /** Present on responses so the editor knows which editor rendered the value. */
  editorAlias?: string
  /** The data type's configuration, on reads; converters that depend on it use it. */
  config?: Record<string, unknown>
}

/**
 * Per-culture state. `NotCreated` means the culture has no name yet;
 * `PublishedPendingChanges` means the draft differs from what is published.
 */
export type VariantState =
  | 'NotCreated'
  | 'Draft'
  | 'Published'
  | 'PublishedPendingChanges'
  | 'Trashed'

export interface DocumentVariant {
  culture: string | null
  segment: string | null
  name: string
  state: VariantState
  createDate: Date
  updateDate: Date
  publishDate: Date | null
  /** When a scheduled publish of this variant will run. */
  scheduledPublishDate?: Date | null
  scheduledUnpublishDate?: Date | null
}

export interface DocumentAggregate {
  key: string
  contentTypeKey: string
  contentTypeAlias: string
  contentTypeIcon: string
  /** The list view the type shows its children in, if any. */
  contentTypeCollectionKey?: string | null
  parentKey: string | null
  sortOrder: number
  isTrashed: boolean
  /** True when any culture is published. */
  published: boolean
  /** True when the draft differs from the published version. */
  edited: boolean
  values: DocumentValue[]
  variants: DocumentVariant[]
  /** A media item's languages, where its type varies by language (story 581). */
  languages?: MediaLanguages
  /**
   * Which state of the draft this is (story 172): changes whenever a save,
   * publish, rollback or value upgrade changes what an editor would see. Opaque.
   */
  revision?: string
}

/** One property that failed validation, in the terms the editor highlights. */
export interface DocumentValidationError {
  alias: string
  culture: string | null
  segment: string | null
  messages: string[]
  /**
   * Story 456: where inside the value, as Umbraco 14+ says it, for a problem in a
   * block (`.contentData[0].values[?(…)].value`); absent for the value itself.
   */
  path?: string
}

/** A value a restore says something of, named as the page has it now (story 599). */
export interface RestoreNote {
  alias: string
  name: string
  culture: string | null
}

/** What a restore would do beyond bringing values back (story 599). */
export interface RestoreNotes {
  /** Added to the type since the version: left as they are. */
  kept: RestoreNote[]
  /** Empty in the version, and holding something now. */
  emptied: RestoreNote[]
  /** One language's own text, replaced by what every language shared then. */
  replaced: RestoreNote[]
  /**
   * Held by the version and not brought back: `stored-differently`, its editor having
   * changed; `shared-now`, one language's text where all share one; `file-gone`, a file the
   * site no longer holds.
   */
  notRestored: Array<RestoreNote & { reason: 'stored-differently' | 'shared-now' | 'file-gone' }>
  /** Blocks the types as they are would refuse at the next save, with what they say. */
  refused: Array<RestoreNote & { problems: string[] }>
}

export interface RollbackPlan extends RestoreNotes {
  key: string
  /** The languages whose values or names it changes. */
  cultures: string[]
  /** Whether it changes anything every language shares. */
  shared: boolean
}

/** What the content tree shows for a document, beyond the generic tree item. */
export interface DocumentTreeItem {
  key: string
  name: string
  hasChildren: boolean
  parentKey: string | null
  contentTypeKey: string
  contentTypeCollectionKey?: string | null
  icon: string
  isTrashed: boolean
  createDate: Date
  ancestorKeys: string[]
  /** Public access rules apply: its own, or a page's above it. */
  isProtected?: boolean
  /** Read in a workspace: it changed, made, moved or deleted this one (story 384). */
  workspaceChanged?: boolean
  /** A media file's, without its dot. */
  extension?: string | null
  variants: Array<{
    culture: string | null
    name: string
    state: VariantState
    /** A publish is scheduled for this variant and has not run yet. */
    scheduledForPublish?: boolean
  }>
}

/**
 * A row in the Library tree, which mixes folders and elements: a folder carries
 * the name and nothing else, so `documentType` is reported as null and its single
 * variant as `NotCreated` — the contract's own way of saying there is no content
 * here.
 */
export interface ElementTreeItem extends DocumentTreeItem {
  isFolder: boolean
}

export interface DocumentVersionSummary {
  id: string
  documentKey: string
  versionDate: Date
  /** The draft that is currently being edited. */
  isCurrentDraft: boolean
  isCurrentPublished: boolean
  preventCleanup: boolean
  userKey: string | null
  culture: string | null
  /** What made this version: a save, publish, rollback or schema migration. */
  kind?: 'save' | 'publish' | 'rollback' | 'migrate'
  /** Story 691: a workspace's own version, read in that workspace; Main's otherwise. */
  workspace?: boolean
  /** Story 691: for a rollback, when the version it brought back was made. */
  rolledBackTo?: Date
}

/** A value keyed for lookup, so variance handling stays explicit. */
export function valueKey(alias: string, culture: string | null, segment: string | null): string {
  return `${alias}|${culture ?? ''}|${segment ?? ''}`
}

/**
 * The culture a value belongs to, honouring the effective variance: a value sent
 * with a culture for an invariant property is stored invariant, which is what
 * keeps a type change from orphaning data.
 */
export function normaliseValueCulture(
  culture: string | null,
  propertyVariesByCulture: boolean,
): string | null {
  return propertyVariesByCulture ? culture : null
}

/**
 * The file path a media item's `umbracoFile` holds, whether an upload or a cropper value: the
 * default language's where it has one for each.
 */
export function mediaFileOf(
  media: Pick<DocumentAggregate, 'values'> & { languages?: MediaLanguages },
): string | null {
  const values = media.languages ? mediaViewOf({ ...media, name: '' }).values : media.values
  const value = values.find((v) => v.alias === 'umbracoFile')?.value
  if (typeof value === 'string') return value || null
  const src = (value as { src?: unknown } | null | undefined)?.src
  return typeof src === 'string' && src ? src : null
}

/**
 * The values an environment shows (story 387): each shared value, unless this
 * environment has its own for the same property, language and segment; the other
 * environments' values left out. Pure.
 */
export function forEnvironment<
  V extends {
    alias: string
    culture: string | null
    segment: string | null
    environment?: string | null
  },
>(values: readonly V[], environment: string | undefined): V[] {
  const slot = (v: V) => `${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}`
  const own = new Map<string, V>()
  for (const v of values) if (v.environment && v.environment === environment) own.set(slot(v), v)
  const out: V[] = []
  for (const v of values) {
    if (v.environment) {
      if (v.environment === environment) out.push(v)
      continue
    }
    if (!own.has(slot(v))) out.push(v)
  }
  return out
}
