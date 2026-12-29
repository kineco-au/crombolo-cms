/**
 * The bundle: content selected out of one environment and reviewable on its way
 * to another. `docs/content-transfer.md`.
 *
 * Everything travels by uuid and alias, never by integer id, because the ids
 * differ between environments and the keys do not. A content type is matched by
 * key first — tooling writes keys into the site's definitions, so they are stable
 * across environments — with the alias as the readable fallback.
 */

import { ObjectTypes } from '@crombolo/core'
import type { BundlePeople, PeopleBlock } from './people.ts'
import type { PublicFile } from './public.ts'
import type { SealParameters } from './seal.ts'
import type { SiteDataBlock, SiteDataTable } from './site-data.ts'

/**
 * Bumped when a change to the shapes below stops an older reader understanding
 * a bundle. Every bundle is written at this version.
 *
 * 4 (0.33.1): `bundle.json` at the package root, with what it carries beside
 * it, and a site's code as a section (stories 192, 193).
 * 5: media listed in `media.json` at the root, each carried file at
 * `media/<key>` with a `bundle://` URI (story 195).
 * 6: a Library folder may travel as a node (story 283).
 * 7: the site's `public/` folder, listed in `public.json` (story 284).
 * 8: `bundleType` says whether it is a site package or an extension, and the
 * hash covers `bundle.json` and the package's identity too (story 306).
 * 9: only a members or users file carries `people/` (stories 477-479); a site
 * package or extension of 8 that carries people is refused, one without is read.
 * 10: a node carries no template: a page is drawn by its type's (stories 498, 505).
 * 11: media in languages (story 581); one carrying none is still written as 10, so a site on
 * an earlier release reads it.
 *
 * An older version is refused rather than read (no older layout is kept up),
 * with a message saying to rebuild it.
 */
export const BUNDLE_FORMAT_VERSION = 11

/** What a bundle is written as where it carries no media in languages. */
export const PLAIN_BUNDLE_FORMAT_VERSION = 10

/** What a remote reading media in languages lists among its capabilities (story 581). */
export const MEDIA_LANGUAGES = 'media-languages'

/** The oldest version this reader reads: the first whose nodes carry no template (story 505). */
export const OLDEST_BUNDLE_FORMAT_VERSION = 10

/**
 * What a bundle is (story 306). A site package is a site, or part of one, made to
 * move it: trusted as the site is, it may carry the site's code and config, and is
 * only ever applied from a file. An extension is installed as a dependency, and
 * never carries the site's code.
 */
export type BundleType = 'site' | 'extension' | 'members' | 'users'

/**
 * A members file holds member groups and members alone (story 477), a users file users and
 * user groups (479); each is read only by its own import.
 */
export const BUNDLE_TYPES: readonly BundleType[] = ['site', 'extension', 'members', 'users']

export const isBundleType = (value: unknown): value is BundleType =>
  value === 'site' || value === 'extension' || value === 'members' || value === 'users'

/**
 * The sections a bundle can carry beyond its content, and the directory each
 * one occupies.
 *
 * Logical names, not the destination's directory names: a site may hold its
 * components anywhere (`componentsDir`), so the artifact names what a file *is*
 * and the importer decides where it goes. A bundle written against one site's
 * layout therefore installs into another's.
 *
 * There is one section for components, not two. Umbraco's split of templates
 * and partial views was a Razor concern (`docs/rendering.md`), and a bundle
 * that carried it would push the distinction back into every site that
 * installed one.
 */
export const BUNDLE_SECTIONS = {
  schema: 'schema',
  components: 'components',
  styles: 'styles',
  scripts: 'scripts',
  dictionary: 'dictionary',
  /**
   * A site's own code (story 192), at its site paths. Carried and hashed like
   * the rest, read as bytes, and never applied by an import: installing it is
   * `installBundleCode`'s, followed by a restart.
   */
  code: 'code',
  /**
   * The site's `public/` folder (story 284), which may be images: read as bytes,
   * listed with their hashes in `public.json` rather than in `carries`.
   */
  public: 'public',
} as const

export type BundleSection = keyof typeof BUNDLE_SECTIONS

/**
 * The kinds that travel. `member` is deliberately absent: members are personal
 * data, and a bundle is a file that gets copied around and committed.
 */
export type BundleKind =
  | 'document'
  | 'media'
  | 'element'
  | 'blueprint'
  | 'element-folder'
  | 'blueprint-folder'

export type BundleFolderKind = 'element-folder' | 'blueprint-folder'

/** What a Library folder names as its type: it has none, only a name and a place. */
export const ELEMENT_FOLDER_TYPE = { key: '', alias: 'elementFolder' } as const

/** The same for a folder of blueprints (story 616). */
export const BLUEPRINT_FOLDER_TYPE = { key: '', alias: 'blueprintFolder' } as const

/** Each kind of folder that travels: what it is here, and what it holds. */
export const BUNDLE_FOLDERS = {
  'element-folder': {
    holds: 'element',
    objectType: ObjectTypes.ElementContainer,
    itemType: ObjectTypes.Element,
    contentType: ELEMENT_FOLDER_TYPE,
    name: 'Library folder',
  },
  'blueprint-folder': {
    holds: 'blueprint',
    objectType: ObjectTypes.DocumentBlueprintContainer,
    itemType: ObjectTypes.DocumentBlueprint,
    contentType: BLUEPRINT_FOLDER_TYPE,
    name: 'blueprint folder',
  },
} as const

export const isBundleFolder = (kind: string | undefined): kind is BundleFolderKind =>
  kind !== undefined && Object.hasOwn(BUNDLE_FOLDERS, kind)

/** Which snapshot of a node's values the bundle carries. */
export type BundleSnapshot = 'published' | 'drafts'

export interface BundleValue {
  property: string
  culture: string | null
  segment: string | null
  /** The environment it is for, over the shared value (story 387); absent for the shared one. */
  environment?: string
  /** The editor that wrote it, so the destination can refuse a property whose editor changed. */
  editor: string
  /** Undefined while the bundle's content is sealed. */
  value: unknown
  /** Node keys this value refers to, extracted at export so the importer need not re-parse. */
  references?: string[]
}

/**
 * One culture (or the invariant `null`) of a node: its name and whether it was
 * published at the source. Shaped to feed the repository's own variant input.
 */
export interface BundleVariant {
  culture: string | null
  segment: string | null
  name: string
  published: boolean
}

/**
 * A protected page: who may see it, by member group name, and where a
 * visitor is sent. The usernames are personal, so they travel with the values.
 */
export interface BundleAccess {
  loginNode: string
  errorNode: string
  memberGroups: string[]
  /** Absent while sealed, or when the bundle carries no content. */
  memberUserNames?: string[]
}

/**
 * Who may read and change a media folder or item (story 196): the rule set on
 * it, its own policies, and the member who created it, by key.
 */
export interface BundleMediaAccess {
  rule?: {
    publicRead: boolean
    groups: Array<{ name: string; read: boolean; write: boolean }>
    members?: Array<{ key: string; read: boolean; write: boolean }>
    newRead: 'public' | 'members' | 'groups' | 'creator' | 'none' | null
    newWrite: 'groups' | 'creator' | 'none' | null
    /** File types members may upload below (story 198); absent is none. */
    memberTypes?: string[]
    memberMaxBytes?: number
  }
  readPolicy?: 'public' | 'members' | 'groups' | 'creator' | 'none'
  writePolicy?: 'public' | 'members' | 'groups' | 'creator' | 'none'
  creator?: string
}

/** A publish or unpublish waiting for its time. */
export interface BundleSchedule {
  culture: string | null
  action: 'publish' | 'unpublish'
  /** ISO 8601, UTC. */
  date: string
}

/** A route the page used to answer on, which redirects to it. */
export interface BundleRedirect {
  path: string
  /** The hostname root it was under, by key; null for none. */
  root: string | null
  culture: string | null
}

export interface BundleNode {
  key: string
  kind: BundleKind
  contentType: { key: string; alias: string }
  /** The parent's key, or null for a node at the tree root. */
  parent: string | null
  sortOrder: number
  /** A content file that gives no `order`: `sortOrder` is only its name's place (story 984). */
  orderUnsaid?: true
  variants: BundleVariant[]
  values: BundleValue[]
  access?: BundleAccess
  mediaAccess?: BundleMediaAccess
  schedule?: BundleSchedule[]
  redirects?: BundleRedirect[]
  /**
   * Story 793: in a bundle of drafts, what a page that is live with a newer draft serves.
   * Absent when the two are the same.
   */
  live?: BundleLive
}

export interface BundleLive {
  variants: BundleVariant[]
  values: BundleValue[]
}

/** Something the bundle refers to but does not carry: it must already exist at the destination. */
export interface BundleDependency {
  key: string
  objectType: string
  name: string
  /** Why it is needed, in words, so a blocking finding can explain itself. */
  why: string
}

/** A media file the bundle's media nodes name. Blobs travel only when asked for. */
export interface BundleBlob {
  /** The media store key, as the value names it. */
  key: string
  etag: string | null
  size: number | null
  included: boolean
  /** The media node that names it. */
  node: string
  /** The language it is the file for (story 581); absent, the item's only file. */
  culture?: string
}

export interface BundleDependencies {
  /** Keys carried in the bundle. */
  carried: string[]
  /** Keys that must already exist at the destination. */
  expected: BundleDependency[]
  /** What the destination's schema and views must provide. */
  schema: {
    contentTypes: Array<{ key: string; alias: string }>
    components: string[]
    languages: string[]
  }
}

/**
 * Where a bundle came from. Recorded and printed, never gated on: development
 * runs at revision 0 by design, so refusing a bundle whose revision is higher
 * than the destination's would refuse every transfer out of production. What
 * the destination actually has to satisfy is checked element by element.
 */
export interface BundleProvenance {
  schemaVersion: string
  schemaRevision: string
  schemaHash: string | null
  siteName: string
  /** The CMS version that wrote the bundle (story 104). Absent on bundles written before it. */
  cmsVersion?: string
  /** Its schema was written out of the database, the site having no schema files (story 427). */
  schemaFrom?: 'database'
}

export interface BundleSelector {
  /** The resolved subtree roots. */
  roots: string[]
  descendants: boolean
  /** What was typed on the command line, for readability when a path was given. */
  asGiven: string[]
}

/** What a bundle made from content files says made it. */
export const MADE_BY_APPLY = 'crombolo site apply'
export const MADE_BY_BUILD = 'crombolo site build'
export const isFromContentFiles = ({ createdBy }: Pick<BundleManifest, 'createdBy'>): boolean =>
  createdBy === MADE_BY_APPLY || createdBy === MADE_BY_BUILD

export interface BundleManifest {
  formatVersion: number
  id: string
  /**
   * What a person calls this bundle — a created package's name, when that is
   * where it came from.
   *
   * It travels with the artifact rather than being supplied at import time, so
   * a downloaded bundle still knows what it is: two files are otherwise
   * distinguishable only by filename, which is the first thing to be lost.
   */
  label?: string
  createdAt: string
  createdBy: string
  /** `sha256-…` over the node files, so a half-copied bundle is refused rather than imported. */
  integrity: string
  snapshot: BundleSnapshot
  /**
   * Story 793: a bundle of drafts whose nodes say, by `live`, what is live where it differs.
   * Absent on one of drafts from before 0.111.0, which cannot say which of its pages are newer
   * than what is live.
   */
  saysLive?: true
  /** Story 836: that it carries when its Library items go live or down: one from before 0.117.0 doesn't say. */
  saysLibraryTimes?: true
  provenance: BundleProvenance
  selector: BundleSelector
  counts: Partial<Record<BundleKind, number>>
  dependencies: BundleDependencies
  blobs: BundleBlob[]
  /**
   * `media.json`, when the bundle names any media file: the list of them, at
   * the package root and inside the hash (story 195). `blobs` is read from it.
   */
  mediaManifest?: string
  /** `public.json`, when the bundle carries the site's `public/` folder (story 284). */
  publicManifest?: string
  /** The public files, read from `public.json`; `carries.public` holds their paths. */
  publicFiles?: PublicFile[]
  /**
   * `changes.json`, on a whole site (story 731): the keys of the changes its site held, at
   * the package root and inside the hash. Absent on a file made before 0.108.0.
   */
  changesManifest?: string
  /** The keys, read from `changes.json`: an import holds them as its site did. */
  heldChanges?: string[]
  /**
   * The files this bundle carries beyond its content and media, by section, in
   * path order — the structure and the views that make a bundle installable
   * into a site that has neither.
   *
   * A claim the reader checks, exactly as `blobs.included` is: every path named
   * here has to be present, and the integrity hash covers it. Absent on a
   * content-only bundle, which is what version 1 always was.
   */
  carries?: Partial<Record<BundleSection, string[]>>
  /**
   * Members and users, sealed (story 071): counts and how to derive the key,
   * never who. Present only on a bundle exported with them — format 3, which an
   * older reader refuses by name rather than half-reading.
   */
  people?: PeopleBlock
  /**
   * The site's and bundles' own tables (story 189), sealed as people are:
   * which tables and how many rows, never what they hold.
   */
  siteData?: SiteDataBlock
  /** How values, media files and people are sealed: the salt and cost, never the key. */
  seal?: SealParameters
  /**
   * `sealed`: values and media files are under `seal`. `omitted`: exported
   * without them, so an import names and places pages and writes no value.
   * Absent: in the open.
   */
  content?: BundleContentMode
  /**
   * `site`: a whole site (story 104) — every node, the whole schema and every
   * file — which an import replaces a site with rather than overlays. Absent: a
   * selection, overlaid as always.
   */
  scope?: 'site'
  /** Whether this is a site package or an extension; every bundle says (story 306). */
  bundleType?: BundleType
  /**
   * `omitted`: a whole-site file written without its media files (`--no-media`).
   * `referenced`: without them because they move one at a time between the
   * stores of a remote and the CLI (story 107): every blob is named, none is in
   * the file, and the file is no use away from its remote.
   */
  media?: 'omitted' | 'referenced'
  /**
   * The server bundles the site wires, by package name, at the versions that
   * wrote it. An import refuses when the destination lacks one or has an older
   * version, naming it.
   */
  requires?: Record<string, string>
}

export type BundleContentMode = 'sealed' | 'omitted'

/**
 * A bundle read into memory: the manifest and its nodes. Named for
 * `SchemaSet` in `@crombolo/schema`, which plays the same part for structure.
 */
export interface ContentSet {
  manifest: BundleManifest
  nodes: BundleNode[]
  /** True while the values are still sealed: `openBundle` with the passphrase first. */
  sealed?: boolean
  /** The people, once opened. */
  people?: BundlePeople
  /** The site's and bundles' own tables, once opened. */
  siteData?: SiteDataTable[]
}

/** A problem with the bundle itself, as opposed to a finding about applying it. */
export interface BundleProblem {
  file: string
  message: string
}

/** Whether an item has a name in any language of its own. */
export const isInLanguages = (node: Pick<BundleNode, 'kind' | 'variants'>): boolean =>
  node.kind === 'media' && node.variants.some((variant) => variant.culture !== null)
