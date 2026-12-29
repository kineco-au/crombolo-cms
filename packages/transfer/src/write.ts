/**
 * Model → canonical JSON.
 *
 * Our own writer, for a fixed vocabulary, for the same reason the schema package
 * has one: a bundle is reviewed in a diff and committed, so the same content must
 * serialise the same way every time. Keys are emitted in a declared order rather
 * than sorted generically, and a property's `value` is passed through untouched —
 * it is an editor's own payload, often JSON in a string, and reordering inside it
 * would rewrite somebody else's data to no purpose.
 *
 * `read(write(x))` must equal `x` — the tests hold it to that.
 */

import { readFileSync } from 'node:fs'
import {
  BUNDLE_FORMAT_VERSION,
  BUNDLE_SECTIONS,
  type BundleBlob,
  type BundleContentMode,
  type BundleManifest,
  type BundleNode,
  type BundleSection,
  type BundleType,
  type BundleValue,
  type BundleVariant,
  type ContentSet,
  isInLanguages,
  PLAIN_BUNDLE_FORMAT_VERSION,
} from './model.ts'
import { type BundlePeople, sealPeople } from './people.ts'
import { hashFileInto, PUBLIC_MANIFEST, type PublicSource, writePublicManifest } from './public.ts'
import { type Seal, sealBytes } from './seal.ts'
import { type SiteDataTable, sealSiteData } from './site-data.ts'

/** One file of a written bundle, ready to be put on disk or into a store. */
export interface BundleFile {
  /** Relative to the bundle root, `/`-separated. */
  path: string
  text?: string
  /** A media file's bytes; `text` and `bytes` are never both set. */
  bytes?: Uint8Array
  /** A file copied from disk in place of `text` or `bytes`. A public file is never in the bundle's hash. */
  source?: string
  /** A media file's `source`, which the bundle's hash covers: its own SHA-256. */
  sha256?: string
}

/** A media file left on disk: hashed from there, and copied by whoever writes the bundle. */
export interface MediaOnDisk {
  source: string
  size: number
  sha256: string
}

/** One file of a bundle as its hash takes it, or how to feed it in. */
export type HashedFile =
  | (Pick<BundleFile, 'path'> & { feed: (hasher: Bun.CryptoHasher) => void })
  | BundleFile

function feedFile(hasher: Bun.CryptoHasher, file: HashedFile): void {
  if ('feed' in file) {
    file.feed(hasher)
    return
  }
  if (file.source === undefined) {
    hasher.update(file.bytes ?? (file.text as string))
    return
  }
  const own = new Bun.CryptoHasher('sha256')
  hashFileInto(file.source, hasher, own)
  if (own.digest('hex') !== file.sha256)
    throw new Error(`${file.source} changed while the bundle was being built.`)
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`

function variant(v: BundleVariant): Record<string, unknown> {
  return { culture: v.culture, segment: v.segment, name: v.name, published: v.published }
}

function value(v: BundleValue, open: boolean): Record<string, unknown> {
  const out: Record<string, unknown> = {
    property: v.property,
    culture: v.culture,
    segment: v.segment,
    ...(v.environment ? { environment: v.environment } : {}),
    editor: v.editor,
    ...(open ? { value: v.value } : {}),
  }
  // Absent rather than empty: a value that refers to nothing should not carry a key.
  if (v.references && v.references.length > 0) out.references = [...v.references].sort()
  return out
}

const byHandle = (a: BundleValue, b: BundleValue) =>
  a.property.localeCompare(b.property) ||
  (a.culture ?? '').localeCompare(b.culture ?? '') ||
  (a.segment ?? '').localeCompare(b.segment ?? '') ||
  (a.environment ?? '').localeCompare(b.environment ?? '')

/**
 * A node, with its variants and values in a stable order so a diff means
 * something. `sealed` leaves each value's payload and the protected page's
 * usernames out, for `sealedValues` to carry.
 */
export function writeNode(node: BundleNode, sealed = false): string {
  const values = [...node.values].sort(byHandle)
  const variants = [...node.variants].sort(
    (a, b) =>
      (a.culture ?? '').localeCompare(b.culture ?? '') ||
      (a.segment ?? '').localeCompare(b.segment ?? ''),
  )
  return json({
    key: node.key,
    kind: node.kind,
    contentType: { key: node.contentType.key, alias: node.contentType.alias },
    parent: node.parent,
    sortOrder: node.sortOrder,
    ...(node.orderUnsaid ? { orderUnsaid: true } : {}),
    variants: variants.map(variant),
    values: values.map((v) => value(v, !sealed)),
    // Absent when there is none, so an older node's bundle is unchanged.
    ...(node.access
      ? {
          access: {
            loginNode: node.access.loginNode,
            errorNode: node.access.errorNode,
            memberGroups: [...node.access.memberGroups].sort(),
            ...(!sealed && node.access.memberUserNames
              ? { memberUserNames: [...node.access.memberUserNames].sort() }
              : {}),
          },
        }
      : {}),
    ...(node.mediaAccess
      ? {
          mediaAccess: {
            ...node.mediaAccess,
            ...(node.mediaAccess.rule
              ? {
                  rule: {
                    ...node.mediaAccess.rule,
                    groups: [...node.mediaAccess.rule.groups].sort((a, b) =>
                      a.name.localeCompare(b.name),
                    ),
                  },
                }
              : {}),
          },
        }
      : {}),
    ...(node.schedule && node.schedule.length > 0
      ? {
          schedule: [...node.schedule]
            .sort((a, b) => a.date.localeCompare(b.date) || a.action.localeCompare(b.action))
            .map((e) => ({ culture: e.culture, action: e.action, date: e.date })),
        }
      : {}),
    ...(node.redirects && node.redirects.length > 0
      ? {
          redirects: [...node.redirects]
            .sort(
              (a, b) =>
                a.path.localeCompare(b.path) || (a.culture ?? '').localeCompare(b.culture ?? ''),
            )
            .map((r) => ({ path: r.path, root: r.root, culture: r.culture })),
        }
      : {}),
    ...(node.live
      ? {
          live: {
            variants: node.live.variants.map(variant),
            values: [...node.live.values].sort(byHandle).map((v) => value(v, !sealed)),
          },
        }
      : {}),
  })
}

/** What a node's sealed file holds: its values' payloads, and its protected page's usernames. */
export interface SealedValues {
  values: Array<{
    property: string
    culture: string | null
    segment: string | null
    environment?: string
    value: unknown
  }>
  memberUserNames?: string[]
  /** Story 793: those of what is live, where the node says it. */
  live?: SealedValues['values']
}

const payloads = (values: readonly BundleValue[]): SealedValues['values'] =>
  [...values].sort(byHandle).map((v) => ({
    property: v.property,
    culture: v.culture,
    segment: v.segment,
    ...(v.environment ? { environment: v.environment } : {}),
    value: v.value,
  }))

export function sealedValues(node: BundleNode): SealedValues {
  return {
    values: payloads(node.values),
    ...(node.live ? { live: payloads(node.live.values) } : {}),
    ...(node.access?.memberUserNames
      ? { memberUserNames: [...node.access.memberUserNames].sort() }
      : {}),
  }
}

/** Where a node's sealed values sit. */
export const valuesPath = (key: string): string => `values/${key}.json`

export function writeManifest(manifest: BundleManifest): string {
  const d = manifest.dependencies
  return json({
    formatVersion: manifest.formatVersion,
    id: manifest.id,
    ...(manifest.bundleType ? { bundleType: manifest.bundleType } : {}),
    ...(manifest.label ? { label: manifest.label } : {}),
    createdAt: manifest.createdAt,
    createdBy: manifest.createdBy,
    integrity: manifest.integrity,
    snapshot: manifest.snapshot,
    ...(manifest.saysLive ? { saysLive: true } : {}),
    ...(manifest.saysLibraryTimes ? { saysLibraryTimes: true } : {}),
    provenance: {
      siteName: manifest.provenance.siteName,
      schemaVersion: manifest.provenance.schemaVersion,
      schemaRevision: manifest.provenance.schemaRevision,
      schemaHash: manifest.provenance.schemaHash,
      ...(manifest.provenance.cmsVersion ? { cmsVersion: manifest.provenance.cmsVersion } : {}),
      ...(manifest.provenance.schemaFrom ? { schemaFrom: manifest.provenance.schemaFrom } : {}),
    },
    selector: {
      roots: manifest.selector.roots,
      descendants: manifest.selector.descendants,
      asGiven: manifest.selector.asGiven,
    },
    counts: manifest.counts,
    dependencies: {
      carried: [...d.carried].sort(),
      expected: [...d.expected]
        .sort((a, b) => a.key.localeCompare(b.key))
        .map((e) => ({ key: e.key, objectType: e.objectType, name: e.name, why: e.why })),
      schema: {
        contentTypes: [...d.schema.contentTypes]
          .sort((a, b) => a.alias.localeCompare(b.alias))
          .map((t) => ({ key: t.key, alias: t.alias })),
        components: [...d.schema.components].sort(),
        languages: [...d.schema.languages].sort(),
      },
    },
    // The files themselves are listed in `media.json`, which the hash covers;
    // this file, which holds the hash, only says that there is one (story 195).
    ...(manifest.blobs.length > 0 ? { mediaManifest: MEDIA_MANIFEST } : {}),
    ...(manifest.publicManifest ? { publicManifest: manifest.publicManifest } : {}),
    ...(manifest.changesManifest ? { changesManifest: manifest.changesManifest } : {}),
    // Absent on a content-only bundle, so version 1 output is unchanged.
    ...(manifest.carries && Object.keys(manifest.carries).length > 0
      ? { carries: sortedCarries(manifest.carries) }
      : {}),
    ...(manifest.people ? { people: manifest.people } : {}),
    ...(manifest.siteData ? { siteData: manifest.siteData } : {}),
    ...(manifest.seal ? { seal: manifest.seal } : {}),
    ...(manifest.content ? { content: manifest.content } : {}),
    ...(manifest.scope ? { scope: manifest.scope } : {}),
    ...(manifest.media ? { media: manifest.media } : {}),
    ...(manifest.requires && Object.keys(manifest.requires).length > 0
      ? { requires: Object.fromEntries(Object.entries(manifest.requires).sort()) }
      : {}),
  })
}

/** Sections in a declared order, each one's paths sorted, so a diff means something. */
function sortedCarries(
  carries: Partial<Record<BundleSection, string[]>>,
): Partial<Record<BundleSection, string[]>> {
  const out: Partial<Record<BundleSection, string[]>> = {}
  for (const section of Object.keys(BUNDLE_SECTIONS) as BundleSection[]) {
    const paths = carries[section]
    if (paths && paths.length > 0) out[section] = [...paths].sort()
  }
  return out
}

export const nodePath = (key: string): string => `nodes/${key}.json`

/** The section a carried file belongs to, from the directory it sits in. */
export function sectionOf(path: string): BundleSection | undefined {
  if (path === `${BUNDLE_SECTIONS.dictionary}.udt`) return 'dictionary'
  const top = path.split('/')[0]
  for (const [section, dir] of Object.entries(BUNDLE_SECTIONS))
    if (top === dir) return section as BundleSection
  return undefined
}

/** Where a media file's bytes sit when the bundle carries them. */
export const mediaPath = (key: string): string => `${MEDIA_DIR}/${key}`

/** The directory a bundle's media files sit in. */
export const MEDIA_DIR = 'media'

/** The media manifest, at the package root beside `bundle.json` (story 195). */
export const MEDIA_MANIFEST = 'media.json'

/** Story 731: the changes a whole site's site held, at the package root beside `bundle.json`. */
export const CHANGES_MANIFEST = 'changes.json'

/** `changes.json`: the keys of the changes a site holds, sorted. */
export function writeChangesManifest(keys: readonly string[]): string {
  return json({ held: [...new Set(keys)].sort() })
}

/**
 * A carried media file's address: `bundle://<id>/media/<key>`, absolute and
 * naming the bundle, so it means the same wherever the package is copied.
 */
export function mediaUri(bundleId: string, key: string): string {
  const path = key.split('/').map(encodeURIComponent).join('/')
  return `bundle://${encodeURIComponent(bundleId)}/${MEDIA_DIR}/${path}`
}

/**
 * `media.json`: every media file the content names, with a URI for each the
 * bundle carries. A file listed without one is left out or, in a remote's
 * referenced file, fetched from that remote by key.
 */
export function writeMediaManifest(bundleId: string, blobs: readonly BundleBlob[]): string {
  return json({
    files: [...blobs]
      .sort(
        (a, b) => a.key.localeCompare(b.key) || (a.culture ?? '').localeCompare(b.culture ?? ''),
      )
      .map((b) => ({
        key: b.key,
        node: b.node,
        ...(b.culture ? { culture: b.culture } : {}),
        etag: b.etag,
        size: b.size,
        ...(b.included ? { uri: mediaUri(bundleId, b.key) } : {}),
      })),
  })
}

export const MANIFEST_FILE = 'bundle.json'

/** Said wherever a bundle does not say what it is (story 306). */
export const BUNDLE_TYPE_MISSING =
  'this bundle does not say what it is: it needs `bundleType`, `site` or `extension`'

/**
 * A hash over everything the bundle carries, in path order, so a bundle that
 * was copied half-way, or edited, is refused rather than imported as though it
 * were whole. Media files are hashed by their bytes, which is what makes
 * `--with-blobs` a claim the reader can check.
 *
 * After the files come the manifest, with its own hash blanked, and the
 * package's identity (story 306): so `bundleType`, and what the package says it
 * is, cannot change after the build without the hash failing. It has no key, so
 * it catches an edit, not a forger; only a signature does that (story 060).
 */
export function bundleIntegrity(
  files: readonly HashedFile[],
  trailer: { manifest: string; packageIdentity?: string },
): string {
  const hasher = new Bun.CryptoHasher('sha256')
  for (const file of [...files].sort((a, b) => a.path.localeCompare(b.path))) {
    if (file.path === MANIFEST_FILE || file.path === PACKAGE_FILE) continue
    hasher.update(file.path)
    hasher.update('\0')
    feedFile(hasher, file)
    hasher.update('\n')
  }
  updateTrailer(hasher, trailer)
  return `sha256-${hasher.digest('hex')}`
}

/** The manifest and the package's identity, after the files: what `bundleIntegrity` ends with. */
export function updateTrailer(
  hasher: Bun.CryptoHasher,
  trailer: { manifest: string; packageIdentity?: string },
): void {
  hasher.update(`${MANIFEST_FILE}\0`)
  hasher.update(trailer.manifest)
  hasher.update('\n')
  if (trailer.packageIdentity === undefined) return
  hasher.update(`${PACKAGE_FILE}\0`)
  hasher.update(trailer.packageIdentity)
  hasher.update('\n')
}

export const PACKAGE_FILE = 'package.json'

/** `bundle.json` as it was hashed: with its `integrity` value blanked. */
export function blankedManifest(text: string, integrity: string): string {
  return text.replace(`"integrity": ${JSON.stringify(integrity)}`, '"integrity": ""')
}

/** JSON with every object's keys sorted, so the same value always reads the same. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`
  if (value && typeof value === 'object')
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableJson((value as Record<string, unknown>)[key])}`)
      .join(',')}}`
  return JSON.stringify(value)
}

/**
 * What the hash takes of a `package.json`: its name, version and `crombolo`
 * field, keys sorted. Not its bytes, which a registry or a packer may normalise.
 */
export function packageIdentity(pkg: Record<string, unknown>): string {
  return stableJson({ name: pkg.name, version: pkg.version, crombolo: pkg.crombolo })
}

export interface WriteOptions {
  /**
   * How values, media files and protected-page usernames travel: `open`,
   * `sealed` under `seal`, or `omitted`. Sealed when a seal is given, open
   * otherwise.
   */
  content?: 'open' | BundleContentMode
  /** One per export, from `newSeal`; needed for sealed content and for people. */
  seal?: Seal
  /** Members and users: always sealed. */
  people?: BundlePeople
  /** The site's and bundles' own tables: always sealed. */
  siteData?: readonly SiteDataTable[]
  /** The site's `public/` files, which `public.json` lists and the caller's bytes follow. */
  public?: readonly PublicSource[]
  /** What the bundle is (story 306), when the set's manifest does not say already. */
  bundleType?: BundleType
  /** Story 731: a whole site's held changes, by key, which `changes.json` lists. */
  heldChanges?: readonly string[]
}

/** Without values, media files or usernames: what `omitted` writes. Pure. */
function withoutContent(node: BundleNode): BundleNode {
  const { access, live: _live, ...rest } = node
  return {
    ...rest,
    values: [],
    ...(access
      ? {
          access: {
            loginNode: access.loginNode,
            errorNode: access.errorNode,
            memberGroups: access.memberGroups,
          },
        }
      : {}),
  }
}

/**
 * The whole bundle as files. The integrity hash is computed over them and
 * written into the manifest, so the caller passes a manifest whose `integrity`
 * is ignored.
 *
 * `blobs` are the media files to carry, by store key. Whether each one is
 * carried is decided here rather than taken from the manifest: the exporter
 * knows the flag was passed, and only the caller holding the bytes knows
 * whether the file was actually there to read.
 */
export function writeBundle(
  set: ContentSet,
  blobs: ReadonlyMap<string, Uint8Array | MediaOnDisk> = new Map(),
  sections: readonly BundleFile[] = [],
  options: WriteOptions = {},
): BundleFile[] {
  const sizes = new Map(
    [...blobs].map(([key, file]) => [key, 'source' in file ? file.size : file.length]),
  )
  const planned = planBundle(set, sizes, sections, options)
  const carried: BundleFile[] = planned.blobs.map((key) => {
    const path = mediaPath(key)
    const file = blobs.get(key) as Uint8Array | MediaOnDisk
    const seal = planned.sealing ? options.seal : undefined
    if ('source' in file && !seal) return { path, source: file.source, sha256: file.sha256 }
    const bytes = 'source' in file ? readFileSync(file.source) : file
    return { path, bytes: seal ? sealBytes(seal.key, path, bytes) : bytes }
  })
  const manifest = {
    ...planned.manifest,
    integrity: bundleIntegrity([...planned.files, ...carried], {
      manifest: writeManifest({ ...planned.manifest, integrity: '' }),
    }),
  }
  const publicFiles = (options.public ?? []).map(({ path, source }) => ({ path, source }))
  return [
    { path: MANIFEST_FILE, text: writeManifest(manifest) },
    ...planned.files,
    ...carried,
    ...publicFiles,
  ]
}

/**
 * A bundle whose media files the caller streams (story 104): the manifest and
 * every other file, from each carried file's size alone. The caller writes
 * `blobs` at `mediaPath` — sealed with `sealBytes` under the seal when `sealing`
 * — computes `bundleIntegrity` over those and `files` in path order, and writes
 * the manifest with it. `options.public` is the caller's to write too, outside
 * that hash.
 */
export function planStreamedBundle(
  set: ContentSet,
  blobSizes: ReadonlyMap<string, number>,
  sections: readonly BundleFile[] = [],
  options: WriteOptions = {},
): { manifest: BundleManifest; files: BundleFile[]; blobs: string[]; sealing: boolean } {
  return planBundle(set, blobSizes, sections, { ...options, content: options.content ?? 'open' })
}

function planBundle(
  set: ContentSet,
  blobSizes: ReadonlyMap<string, number>,
  sections: readonly BundleFile[],
  options: WriteOptions,
): { manifest: BundleManifest; files: BundleFile[]; blobs: string[]; sealing: boolean } {
  const seal = options.seal
  const content = options.content ?? (seal ? 'sealed' : 'open')
  if ((content === 'sealed' || options.people || options.siteData) && !seal)
    throw new Error('Sealed content, people and site data need a seal: give a passphrase.')
  // Story 478: people travel only in a members or users file.
  const kind = options.bundleType ?? set.manifest.bundleType
  if (options.people && kind !== 'members' && kind !== 'users')
    throw new Error('Only a members or users file carries people; a site package never does.')
  const sealing = content === 'sealed'
  const source = content === 'omitted' ? set.nodes.map(withoutContent) : set.nodes
  const carriedSizes: ReadonlyMap<string, number> = content === 'omitted' ? new Map() : blobSizes

  const sorted = [...source].sort((a, b) => a.key.localeCompare(b.key))
  const nodes: BundleFile[] = sorted.map((node) => ({
    path: nodePath(node.key),
    text: writeNode(node, sealing),
  }))
  const sealedFiles: BundleFile[] =
    sealing && seal
      ? sorted.map((node) => {
          const path = valuesPath(node.key)
          return { path, bytes: sealBytes(seal.key, path, Buffer.from(json(sealedValues(node)))) }
        })
      : []

  // A file in no known section would travel without being declared, so it
  // would not be hashed and a reader would never look for it. Refused here
  // rather than written and silently ignored at the far end.
  const extra = [...sections].sort((a, b) => a.path.localeCompare(b.path))
  const carries: Partial<Record<BundleSection, string[]>> = {}
  for (const [i, file] of extra.entries()) {
    const section = sectionOf(file.path)
    if (!section || section === 'public') throw new Error(`${file.path} is not in a bundle section`)
    // Written once, it would be listed and hashed twice, and no reader would find it whole.
    if (extra[i - 1]?.path === file.path) throw new Error(`${file.path} is carried twice`)
    carries[section] = [...(carries[section] ?? []), file.path]
  }

  const publicFiles = options.public ?? []
  const people = options.people && seal ? sealPeople(options.people, seal) : undefined
  const siteData = options.siteData && seal ? sealSiteData(options.siteData, seal) : undefined
  // A bundle written as a package takes what it is from the package when not
  // given here; one read without a package must say (story 306).
  const bundleType = options.bundleType ?? set.manifest.bundleType
  const manifest: BundleManifest = {
    ...set.manifest,
    bundleType,
    formatVersion: set.nodes.some(isInLanguages)
      ? BUNDLE_FORMAT_VERSION
      : PLAIN_BUNDLE_FORMAT_VERSION,
    // Without values nothing names a media file, so none is expected either.
    publicManifest: publicFiles.length > 0 ? PUBLIC_MANIFEST : undefined,
    blobs: (content === 'omitted' ? [] : set.manifest.blobs).map((blob) => {
      const size = carriedSizes.get(blob.key)
      return size !== undefined ? { ...blob, included: true, size } : { ...blob, included: false }
    }),
    carries: extra.length > 0 ? carries : undefined,
    people: people?.block,
    siteData: siteData?.block,
    seal: seal && (sealing || people || siteData) ? seal.params : undefined,
    content: content === 'open' ? undefined : content,
    changesManifest: options.heldChanges ? CHANGES_MANIFEST : undefined,
    heldChanges: options.heldChanges ? [...new Set(options.heldChanges)].sort() : undefined,
    integrity: '',
  }
  const media: BundleFile[] =
    manifest.blobs.length > 0
      ? [{ path: MEDIA_MANIFEST, text: writeMediaManifest(manifest.id, manifest.blobs) }]
      : []
  return {
    manifest,
    files: [
      ...nodes,
      ...sealedFiles,
      ...extra,
      ...(people?.files ?? []),
      ...(siteData?.files ?? []),
      ...media,
      ...(options.heldChanges
        ? [{ path: CHANGES_MANIFEST, text: writeChangesManifest(options.heldChanges) }]
        : []),
      ...(publicFiles.length > 0
        ? [{ path: PUBLIC_MANIFEST, text: writePublicManifest(publicFiles) }]
        : []),
    ],
    blobs: [...carriedSizes.keys()].sort((a, b) => a.localeCompare(b)),
    sealing,
  }
}
