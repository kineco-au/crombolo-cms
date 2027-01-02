/**
 * A bundle on disk → `ContentSet`, validated.
 *
 * Reading is strict about shape and about integrity, and says which file was
 * wrong, because everything downstream assumes a bundle is well formed: the
 * check reports on what it would do, and by then a malformed node file would be
 * a crash rather than a finding.
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import {
  formNameRefusedIn,
  formsBeforeIn,
  isMemberTypeBefore,
  isSiteConfig,
  MEMBER_TYPES_NOW,
  OLD_LAYOUT_BUNDLE_MESSAGE,
  oldLayoutFolder,
  routesBeforeIn,
} from '@crombolo/core'
import { mediaOwnershipProblems } from './blob-keys.ts'
import { extensionLeavesOut, withoutLeftOut } from './extension-leaves.ts'
import {
  BUNDLE_FOLDERS,
  BUNDLE_FORMAT_VERSION,
  BUNDLE_SECTIONS,
  type BundleAccess,
  type BundleBlob,
  type BundleKind,
  type BundleManifest,
  type BundleMediaAccess,
  type BundleNode,
  type BundleProblem,
  type BundleRedirect,
  type BundleSchedule,
  type BundleSection,
  type BundleType,
  type BundleValue,
  type BundleVariant,
  type ContentSet,
  isBundleFolder,
  isBundleType,
  OLDEST_BUNDLE_FORMAT_VERSION,
} from './model.ts'
import { isPlainFilePath } from './paths.ts'
import { type BundlePeople, openPeople, type PeopleBlock, parsePeopleBlock } from './people.ts'
import { hashFile, hashFileInto, isPublicPath, PUBLIC_MANIFEST, type PublicFile } from './public.ts'
import { openBytes, parseSealParameters, unlock } from './seal.ts'
import {
  openSiteData,
  parseSiteDataBlock,
  type SiteDataBlock,
  type SiteDataTable,
} from './site-data.ts'
import {
  BUNDLE_TYPE_MISSING,
  blankedManifest,
  bundleIntegrity,
  CHANGES_MANIFEST,
  MANIFEST_FILE,
  MEDIA_DIR,
  MEDIA_MANIFEST,
  mediaPath,
  mediaUri,
  nodePath,
  PACKAGE_FILE,
  packageIdentity,
  type SealedValues,
  sectionOf,
  valuesPath,
} from './write.ts'

export interface LoadedBundle {
  set: ContentSet | undefined
  problems: BundleProblem[]
  /**
   * The carried section files, by their path inside the bundle, as paths on
   * disk — the structure and views an install applies. Empty for a
   * content-only bundle, which is every version 1 bundle.
   */
  files: Map<string, string>
  /** Story 1372: an extension's user groups, languages and workflows, which aren't among `files`. */
  leftOut?: ReadonlyMap<string, string>
  /** The sealed people, when the bundle carries any: opened by `openBundle`. */
  people?: { block: PeopleBlock; files: Map<string, Uint8Array> }
  /** The sealed site data, when the bundle carries any: opened by `openBundle` with the people. */
  siteData?: { block: SiteDataBlock; files: Map<string, Uint8Array> }
  /** Each node's sealed values, by path, when the content is sealed. */
  sealedValues?: Map<string, Uint8Array>
  /**
   * The media files the bundle carries, by store key, as paths on disk.
   *
   * Paths rather than bytes: a bundle of a media library is as large as the
   * library, and nothing here needs it in memory at once.
   */
  blobs: Map<string, string>
  /** Each of those files' SHA-256 as it was checked, which `checkedBlob` holds its bytes to. */
  blobHashes: ReadonlyMap<string, string>
  /** Where it was read from. */
  dir: string
  /** Whether the files on disk are still the ones this was read from: hashed again, not kept. */
  unchanged: () => boolean
}

/** A media file is not the one its bundle was checked with. */
export class BlobChangedError extends Error {}

/** A carried media file's bytes, refused unless they are the ones the bundle was checked with. */
export function checkedBlob(
  loaded: Pick<LoadedBundle, 'blobHashes'>,
  key: string,
  bytes: Uint8Array,
): Uint8Array {
  if (new Bun.CryptoHasher('sha256').update(bytes).digest('hex') !== loaded.blobHashes.get(key))
    throw new BlobChangedError(`${mediaPath(key)} changed after the bundle was checked`)
  return bytes
}

const KINDS: readonly BundleKind[] = [
  'document',
  'media',
  'element',
  'blueprint',
  'element-folder',
  'blueprint-folder',
]

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const nullableStr = (v: unknown): string | null | undefined =>
  v === null ? null : typeof v === 'string' ? v : undefined

function parseVariant(
  raw: unknown,
  file: string,
  problems: BundleProblem[],
): BundleVariant | undefined {
  if (!isRecord(raw)) {
    problems.push({ file, message: 'a variant is not an object' })
    return undefined
  }
  const name = str(raw.name)
  const culture = nullableStr(raw.culture)
  const segment = nullableStr(raw.segment)
  if (name === undefined || culture === undefined || segment === undefined) {
    problems.push({ file, message: 'a variant needs culture, segment and name' })
    return undefined
  }
  return { culture, segment, name, published: raw.published === true }
}

function parseValue(
  raw: unknown,
  file: string,
  problems: BundleProblem[],
): BundleValue | undefined {
  if (!isRecord(raw)) {
    problems.push({ file, message: 'a value is not an object' })
    return undefined
  }
  const property = str(raw.property)
  const editor = str(raw.editor)
  const culture = nullableStr(raw.culture)
  const segment = nullableStr(raw.segment)
  if (
    property === undefined ||
    editor === undefined ||
    culture === undefined ||
    segment === undefined
  ) {
    problems.push({ file, message: 'a value needs property, editor, culture and segment' })
    return undefined
  }
  const references = Array.isArray(raw.references)
    ? raw.references.flatMap((r) => (typeof r === 'string' ? [r] : []))
    : undefined
  const environment = typeof raw.environment === 'string' ? raw.environment : undefined
  return {
    property,
    culture,
    segment,
    ...(environment ? { environment } : {}),
    editor,
    value: raw.value,
    references,
  }
}

export function parseNode(
  text: string,
  file: string,
  problems: BundleProblem[],
): BundleNode | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    problems.push({ file, message: `not JSON: ${(error as Error).message}` })
    return undefined
  }
  if (!isRecord(raw)) {
    problems.push({ file, message: 'not an object' })
    return undefined
  }
  const key = str(raw.key)
  const kind = str(raw.kind) as BundleKind | undefined
  const contentType = isRecord(raw.contentType) ? raw.contentType : undefined
  const folder = isBundleFolder(kind) ? BUNDLE_FOLDERS[kind] : undefined
  const typeKey = folder ? folder.contentType.key : str(contentType?.key)
  const typeAlias = folder ? folder.contentType.alias : str(contentType?.alias)
  if (!key) problems.push({ file, message: 'no key' })
  if (!kind || !KINDS.includes(kind))
    problems.push({ file, message: `kind must be one of ${KINDS.join(', ')}` })
  if (!typeAlias) problems.push({ file, message: 'no contentType.alias' })
  const parent = nullableStr(raw.parent)
  if (parent === undefined) problems.push({ file, message: 'parent must be a key or null' })
  if (!key || !kind || !KINDS.includes(kind) || !typeAlias || parent === undefined) return undefined

  const parsed = <T>(from: unknown, parse: (v: unknown) => T | undefined): T[] =>
    Array.isArray(from) ? from.flatMap((v) => parse(v) ?? []) : []
  const variantsIn = (from: unknown) => parsed(from, (v) => parseVariant(v, file, problems))
  const valuesIn = (from: unknown) => parsed(from, (v) => parseValue(v, file, problems))
  const variants = variantsIn(raw.variants)
  const values = valuesIn(raw.values)
  const live = isRecord(raw.live)
    ? { variants: variantsIn(raw.live.variants), values: valuesIn(raw.live.values) }
    : undefined
  if (variants.length === 0) problems.push({ file, message: 'no variants: a node needs a name' })
  if (folder && values.length > 0)
    problems.push({ file, message: `a ${folder.name} holds no values` })

  const access = parseAccess(raw.access)
  const mediaAccess = kind === 'media' ? parseMediaAccess(raw.mediaAccess) : undefined
  const schedule = Array.isArray(raw.schedule)
    ? raw.schedule.flatMap((e): BundleSchedule[] =>
        isRecord(e) &&
        (e.action === 'publish' || e.action === 'unpublish') &&
        typeof e.date === 'string' &&
        !Number.isNaN(Date.parse(e.date))
          ? [{ culture: nullableStr(e.culture) ?? null, action: e.action, date: e.date }]
          : [],
      )
    : []
  const redirects = Array.isArray(raw.redirects)
    ? raw.redirects.flatMap((r): BundleRedirect[] =>
        isRecord(r) && typeof r.path === 'string' && r.path.startsWith('/')
          ? [
              {
                path: r.path,
                root: nullableStr(r.root) ?? null,
                culture: nullableStr(r.culture) ?? null,
              },
            ]
          : [],
      )
    : []

  return {
    key,
    kind,
    contentType: { key: typeKey ?? '', alias: typeAlias },
    parent,
    sortOrder: typeof raw.sortOrder === 'number' ? raw.sortOrder : 0,
    ...(raw.orderUnsaid === true ? { orderUnsaid: true as const } : {}),
    variants,
    values,
    ...(access ? { access } : {}),
    ...(mediaAccess ? { mediaAccess } : {}),
    ...(schedule.length > 0 ? { schedule } : {}),
    ...(redirects.length > 0 ? { redirects } : {}),
    ...(live && live.variants.length > 0 ? { live } : {}),
  }
}

const names = (v: unknown): string[] =>
  Array.isArray(v) ? v.flatMap((n) => (typeof n === 'string' ? [n] : [])) : []

function parseAccess(raw: unknown): BundleAccess | undefined {
  if (!isRecord(raw)) return undefined
  const loginNode = str(raw.loginNode)
  const errorNode = str(raw.errorNode)
  if (!loginNode || !errorNode) return undefined
  return {
    loginNode,
    errorNode,
    memberGroups: names(raw.memberGroups),
    ...(Array.isArray(raw.memberUserNames) ? { memberUserNames: names(raw.memberUserNames) } : {}),
  }
}

const ITEM_POLICIES = ['public', 'members', 'groups', 'creator', 'none'] as const
const NEW_READ = ['public', 'none', 'members', 'groups', 'creator'] as const
const NEW_WRITE = ['groups', 'creator', 'none'] as const
const oneOf = <T extends string>(values: readonly T[], v: unknown): T | undefined =>
  values.includes(v as T) ? (v as T) : undefined

function parseMediaAccess(raw: unknown): BundleMediaAccess | undefined {
  if (!isRecord(raw)) return undefined
  const rule = isRecord(raw.rule)
    ? {
        publicRead: raw.rule.publicRead === true,
        groups: Array.isArray(raw.rule.groups)
          ? raw.rule.groups.flatMap((g) =>
              isRecord(g) && typeof g.name === 'string' && g.name
                ? [{ name: g.name, read: g.read === true, write: g.write === true }]
                : [],
            )
          : [],
        newRead: oneOf(NEW_READ, raw.rule.newRead) ?? null,
        ...(Array.isArray(raw.rule.members)
          ? {
              members: raw.rule.members.flatMap((m) =>
                isRecord(m) &&
                typeof m.key === 'string' &&
                /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(m.key)
                  ? [{ key: m.key.toLowerCase(), read: m.read === true, write: m.write === true }]
                  : [],
              ),
            }
          : {}),
        newWrite: oneOf(NEW_WRITE, raw.rule.newWrite) ?? null,
        ...(Array.isArray(raw.rule.memberTypes)
          ? {
              memberTypes: raw.rule.memberTypes.filter(
                (t): t is string => typeof t === 'string' && t !== '',
              ),
            }
          : {}),
        ...(typeof raw.rule.memberMaxBytes === 'number' && raw.rule.memberMaxBytes > 0
          ? { memberMaxBytes: raw.rule.memberMaxBytes }
          : {}),
      }
    : undefined
  const readPolicy = oneOf(ITEM_POLICIES, raw.readPolicy)
  const writePolicy = oneOf(ITEM_POLICIES, raw.writePolicy)
  const creator = str(raw.creator)
  const parsed: BundleMediaAccess = {
    ...(rule ? { rule } : {}),
    ...(readPolicy ? { readPolicy } : {}),
    ...(writePolicy ? { writePolicy } : {}),
    ...(creator ? { creator } : {}),
  }
  return Object.keys(parsed).length > 0 ? parsed : undefined
}

function parseManifest(text: string, problems: BundleProblem[]): BundleManifest | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch (error) {
    problems.push({ file: MANIFEST_FILE, message: `not JSON: ${(error as Error).message}` })
    return undefined
  }
  if (!isRecord(raw)) {
    problems.push({ file: MANIFEST_FILE, message: 'not an object' })
    return undefined
  }
  const formatVersion = typeof raw.formatVersion === 'number' ? raw.formatVersion : undefined
  if (formatVersion === undefined) {
    problems.push({ file: MANIFEST_FILE, message: 'no formatVersion' })
    return undefined
  }
  if (formatVersion > BUNDLE_FORMAT_VERSION) {
    problems.push({
      file: MANIFEST_FILE,
      message: `format ${formatVersion} is newer than this version understands (${BUNDLE_FORMAT_VERSION}) — upgrade crombolo to import it`,
    })
    return undefined
  }
  if (formatVersion < OLDEST_BUNDLE_FORMAT_VERSION) {
    problems.push({
      file: MANIFEST_FILE,
      message: formatVersion >= 8 ? TEMPLATES_CARRIED : OLD_LAYOUT,
    })
    return undefined
  }
  if (!isBundleType(raw.bundleType)) {
    problems.push({ file: MANIFEST_FILE, message: BUNDLE_TYPE_MISSING })
    return undefined
  }
  const provenance = isRecord(raw.provenance) ? raw.provenance : {}
  const selector = isRecord(raw.selector) ? raw.selector : {}
  const dependencies = isRecord(raw.dependencies) ? raw.dependencies : {}
  const schema = isRecord(dependencies.schema) ? dependencies.schema : {}
  const keys = (v: unknown): string[] =>
    Array.isArray(v) ? v.flatMap((k) => (typeof k === 'string' ? [k] : [])) : []

  return {
    formatVersion,
    id: str(raw.id) ?? '',
    bundleType: raw.bundleType as BundleType,
    ...(str(raw.label) ? { label: str(raw.label) as string } : {}),
    createdAt: str(raw.createdAt) ?? '',
    createdBy: str(raw.createdBy) ?? '',
    integrity: str(raw.integrity) ?? '',
    snapshot: raw.snapshot === 'drafts' ? 'drafts' : 'published',
    ...(raw.saysLive === true ? { saysLive: true as const } : {}),
    ...(raw.saysLibraryTimes === true ? { saysLibraryTimes: true as const } : {}),
    provenance: {
      siteName: str(provenance.siteName) ?? '',
      schemaVersion: str(provenance.schemaVersion) ?? '',
      schemaRevision: str(provenance.schemaRevision) ?? '',
      schemaHash: nullableStr(provenance.schemaHash) ?? null,
      ...(provenance.schemaFrom === 'database' ? { schemaFrom: 'database' as const } : {}),
      ...(str(provenance.cmsVersion) ? { cmsVersion: str(provenance.cmsVersion) as string } : {}),
    },
    selector: {
      roots: keys(selector.roots),
      descendants: selector.descendants !== false,
      asGiven: keys(selector.asGiven),
    },
    counts: isRecord(raw.counts) ? (raw.counts as BundleManifest['counts']) : {},
    dependencies: {
      carried: keys(dependencies.carried),
      expected: Array.isArray(dependencies.expected)
        ? dependencies.expected.flatMap((e) =>
            isRecord(e) && typeof e.key === 'string'
              ? [
                  {
                    key: e.key,
                    objectType: str(e.objectType) ?? '',
                    name: str(e.name) ?? '',
                    why: str(e.why) ?? '',
                  },
                ]
              : [],
          )
        : [],
      schema: {
        contentTypes: Array.isArray(schema.contentTypes)
          ? schema.contentTypes.flatMap((t) =>
              isRecord(t) && typeof t.alias === 'string'
                ? [{ key: str(t.key) ?? '', alias: t.alias }]
                : [],
            )
          : [],
        components: keys(schema.components),
        languages: keys(schema.languages),
      },
    },
    // Filled from `media.json` by the loader, which the hash covers (story 195).
    blobs: [],
    ...(raw.mediaManifest === MEDIA_MANIFEST ? { mediaManifest: MEDIA_MANIFEST } : {}),
    ...(raw.publicManifest === PUBLIC_MANIFEST ? { publicManifest: PUBLIC_MANIFEST } : {}),
    ...(raw.changesManifest === CHANGES_MANIFEST ? { changesManifest: CHANGES_MANIFEST } : {}),
    ...(isRecord(raw.carries) ? { carries: parseCarries(raw.carries, problems) } : {}),
    ...(raw.people !== undefined && parsePeopleBlock(raw.people)
      ? { people: parsePeopleBlock(raw.people) as PeopleBlock }
      : {}),
    ...(raw.siteData !== undefined && parseSiteDataBlock(raw.siteData)
      ? { siteData: parseSiteDataBlock(raw.siteData) as SiteDataBlock }
      : {}),
    ...(parseSealParameters(raw.seal) ? { seal: parseSealParameters(raw.seal) } : {}),
    ...(raw.content === 'sealed' || raw.content === 'omitted' ? { content: raw.content } : {}),
    ...(raw.scope === 'site' ? { scope: 'site' as const } : {}),
    ...(raw.media === 'omitted' || raw.media === 'referenced' ? { media: raw.media } : {}),
    ...(isRecord(raw.requires) ? { requires: parseRequires(raw.requires) } : {}),
  }
}

/** Package names to versions, keeping only string pairs. */
function parseRequires(raw: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [name, version] of Object.entries(raw))
    if (typeof version === 'string') out[name] = version
  return out
}

/**
 * The declared sections, dropping any name this version does not know. A path not
 * written as one place (story 483) is a problem: a manifest is a file that travelled, and
 * a path read one way and written another is how code passes for data.
 */
function parseCarries(
  raw: Record<string, unknown>,
  problems: BundleProblem[],
): Partial<Record<BundleSection, string[]>> {
  const out: Partial<Record<BundleSection, string[]>> = {}
  for (const section of Object.keys(BUNDLE_SECTIONS) as BundleSection[]) {
    // Only ever from `public.json`, whose list is what the hash covers.
    if (section === 'public') continue
    const paths = raw[section]
    if (!Array.isArray(paths)) continue
    const safe: string[] = []
    for (const path of paths) {
      if (!isPlainFilePath(path))
        problems.push({
          file: MANIFEST_FILE,
          message: `lists ${JSON.stringify(path)} under ${section}, which is not written as one place in the bundle`,
        })
      else if (sectionOf(path) === section) safe.push(path)
    }
    if (safe.length > 0) out[section] = safe.sort()
  }
  return out
}

/** Why a bundle in the layout before format 4 is refused, and what to do about it. */
/** Story 505: formats 8 and 9, whose pages carry a template, which 0.92 was the last to read. */
export const TEMPLATES_CARRIED =
  "this bundle was written by crombolo 0.92 or earlier, whose pages carry a template; apply it on a site running 0.92, or build it again with the command that made it: site build, site export, or the Bundle Editor's download"

export const OLD_LAYOUT =
  "this bundle was written by an older crombolo, in a layout no longer read; build it again with the command that made it: site build, site export, or the Bundle Editor's download"

/**
 * `media.json`, read and checked: each entry's URI must be this bundle's own
 * `bundle://<id>/media/<key>`, because nothing outside the package is fetched
 * yet (story 195). Undefined when there is none; a problem when `bundle.json`
 * says there is one and it is missing or malformed.
 */
function readMediaManifest(
  dir: string,
  manifest: BundleManifest,
  problems: BundleProblem[],
): { blobs: BundleBlob[]; text: string } | undefined {
  const file = join(dir, MEDIA_MANIFEST)
  if (!manifest.mediaManifest) {
    if (existsSync(file))
      problems.push({ file: MEDIA_MANIFEST, message: 'bundle.json does not declare this file' })
    return undefined
  }
  if (!existsSync(file)) {
    problems.push({ file: MEDIA_MANIFEST, message: 'bundle.json declares it, and it is missing' })
    return undefined
  }
  const text = readFileSync(file, 'utf8')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    problems.push({ file: MEDIA_MANIFEST, message: 'not valid JSON' })
    return undefined
  }
  const files = isRecord(raw) && Array.isArray(raw.files) ? raw.files : undefined
  if (!files) {
    problems.push({ file: MEDIA_MANIFEST, message: 'has no list of files' })
    return undefined
  }
  const blobs: BundleBlob[] = []
  for (const entry of files) {
    if (!isRecord(entry) || typeof entry.key !== 'string' || !isSafeKey(entry.key)) {
      problems.push({ file: MEDIA_MANIFEST, message: 'lists a file with no usable key' })
      continue
    }
    const uri = str(entry.uri)
    if (uri !== undefined && uri !== mediaUri(manifest.id, entry.key)) {
      problems.push({
        file: MEDIA_MANIFEST,
        message: `${entry.key} points at ${uri}, which is not this bundle's own copy; only files inside the bundle are read`,
      })
      continue
    }
    blobs.push({
      key: entry.key,
      node: str(entry.node) ?? '',
      ...(str(entry.culture) ? { culture: str(entry.culture) as string } : {}),
      etag: nullableStr(entry.etag) ?? null,
      size: typeof entry.size === 'number' ? entry.size : null,
      included: uri !== undefined,
    })
  }
  return { blobs, text }
}

/**
 * `public.json`, read and checked: undefined when the bundle has none, and a
 * problem when `bundle.json` says it has and it is missing or malformed.
 */
function readPublicManifest(
  dir: string,
  manifest: BundleManifest,
  problems: BundleProblem[],
): { files: PublicFile[]; text: string } | undefined {
  const file = join(dir, PUBLIC_MANIFEST)
  if (!manifest.publicManifest) {
    if (existsSync(file))
      problems.push({ file: PUBLIC_MANIFEST, message: 'bundle.json does not declare this file' })
    return undefined
  }
  if (!existsSync(file)) {
    problems.push({ file: PUBLIC_MANIFEST, message: 'bundle.json declares it, and it is missing' })
    return undefined
  }
  const text = readFileSync(file, 'utf8')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    problems.push({ file: PUBLIC_MANIFEST, message: 'not valid JSON' })
    return undefined
  }
  const entries = isRecord(raw) && Array.isArray(raw.files) ? raw.files : undefined
  if (!entries) {
    problems.push({ file: PUBLIC_MANIFEST, message: 'has no list of files' })
    return undefined
  }
  const files = entries.flatMap((entry): PublicFile[] => {
    if (
      isRecord(entry) &&
      typeof entry.path === 'string' &&
      isPublicPath(entry.path) &&
      typeof entry.size === 'number' &&
      typeof entry.sha256 === 'string'
    )
      return [{ path: entry.path, size: entry.size, sha256: entry.sha256 }]
    problems.push({ file: PUBLIC_MANIFEST, message: 'lists a file with no usable path or hash' })
    return []
  })
  return { files, text }
}

/**
 * `changes.json` (story 731), read and checked: undefined when the bundle has none, and a
 * problem when `bundle.json` says it has and it is missing or malformed.
 */
function readChangesManifest(
  dir: string,
  manifest: BundleManifest,
  problems: BundleProblem[],
): { held: string[]; text: string } | undefined {
  const file = join(dir, CHANGES_MANIFEST)
  if (!manifest.changesManifest) {
    if (existsSync(file))
      problems.push({ file: CHANGES_MANIFEST, message: 'bundle.json does not declare this file' })
    return undefined
  }
  if (!existsSync(file)) {
    problems.push({ file: CHANGES_MANIFEST, message: 'bundle.json declares it, and it is missing' })
    return undefined
  }
  const text = readFileSync(file, 'utf8')
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    problems.push({ file: CHANGES_MANIFEST, message: 'not valid JSON' })
    return undefined
  }
  const held = isRecord(raw) && Array.isArray(raw.held) ? raw.held : undefined
  if (!held || held.some((key) => typeof key !== 'string' || key.length === 0)) {
    problems.push({ file: CHANGES_MANIFEST, message: 'has no list of change keys' })
    return undefined
  }
  return { held: held as string[], text }
}

/** A media key that stays inside `media/`. */
const isSafeKey = (key: string): boolean => isPlainFilePath(key)

/** Reads a bundle directory. `set` is undefined when it cannot be trusted at all. */
/** The package's `package.json`, when the bundle has one; a broken one is a problem. */
function readPackage(dir: string, problems: BundleProblem[]): Record<string, unknown> | undefined {
  const file = join(dir, PACKAGE_FILE)
  if (!existsSync(file)) return undefined
  try {
    const parsed = JSON.parse(readFileSync(file, 'utf8')) as unknown
    if (isRecord(parsed)) return parsed
  } catch {}
  problems.push({ file: PACKAGE_FILE, message: 'is not a JSON object' })
  return undefined
}

/** A definition an extension carries as data under components/: a type, a form or a workflow. */
const EXTENSION_DEFINITION = /(\.type\.ts|\.form\.ts|^components\/workflows\/.+\.ts)$/

/** A file the bundle's hash covers, and how it is read: text, bytes, or a piece at a time. */
interface Covered {
  path: string
  as: 'text' | 'bytes' | 'pieces'
}

const feedFrom = (dir: string, { path, as }: Covered, hasher: Bun.CryptoHasher): void => {
  const file = join(dir, path)
  if (as === 'pieces') hashFileInto(file, hasher)
  else hasher.update(as === 'text' ? readFileSync(file, 'utf8') : readFileSync(file))
}

/** The files under one of the bundle's folders that its list does not name. */
function unlisted(
  dir: string,
  folder: string,
  listed: ReadonlySet<string>,
  list: string,
): BundleProblem[] {
  const root = join(dir, folder)
  if (!existsSync(root)) return []
  return readdirSync(root, { recursive: true, withFileTypes: true }).flatMap((entry) => {
    if (!entry.isFile()) return []
    const path = relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/')
    return listed.has(path) ? [] : [{ file: path, message: `this file is not listed in ${list}` }]
  })
}

export function loadBundle(dir: string): LoadedBundle {
  const problems: BundleProblem[] = []
  const blobs = new Map<string, string>()
  const blobHashes = new Map<string, string>()
  const files = new Map<string, string>()
  const unread = { dir, set: undefined, problems, blobs, blobHashes, files, unchanged: () => false }
  const manifestFile = join(dir, MANIFEST_FILE)
  if (!existsSync(manifestFile)) {
    problems.push({ file: MANIFEST_FILE, message: `no bundle at ${dir}` })
    return unread
  }
  const manifestText = readFileSync(manifestFile, 'utf8')
  const manifest = parseManifest(manifestText, problems)
  if (!manifest) return unread
  if (manifest.bundleType === 'extension' && (manifest.carries?.code?.length ?? 0) > 0)
    problems.push({
      file: MANIFEST_FILE,
      message:
        "it is an extension, which never carries the site's code, and it lists files under code/",
    })
  // Story 521: one made before 0.94 keeps its definitions where nothing reads them now.
  const oldLayout = Object.values(manifest.carries ?? {})
    .flat()
    .filter((path) => oldLayoutFolder(path) !== undefined)
  if (oldLayout.length > 0)
    problems.push({
      file: MANIFEST_FILE,
      message: `${OLD_LAYOUT_BUNDLE_MESSAGE}: ${oldLayout.join(', ')}`,
    })
  const formsBefore = formsBeforeIn(Object.values(manifest.carries ?? {}).flat())
  if (formsBefore) problems.push({ file: MANIFEST_FILE, message: formsBefore })
  // Story 780: nor does one start with a form of a name no form may have.
  for (const path of (manifest.carries?.components ?? []).filter((one) =>
    existsSync(join(dir, one)),
  )) {
    const named = formNameRefusedIn(path, readFileSync(join(dir, path), 'utf8'))
    if (named) problems.push({ file: MANIFEST_FILE, message: named })
  }
  // Story 768: a site's config that lists routes is one no site of this release starts with.
  for (const path of (manifest.carries?.code ?? []).filter(isSiteConfig)) {
    const routes = existsSync(join(dir, path))
      ? routesBeforeIn(path, readFileSync(join(dir, path), 'utf8'))
      : undefined
    if (routes) problems.push({ file: MANIFEST_FILE, message: routes })
  }
  // An extension's types, forms and workflows are files under components/ (stories 509, 527);
  // its views are its package's.
  if (
    manifest.bundleType === 'extension' &&
    (manifest.carries?.components ?? []).some(
      (path) => !EXTENSION_DEFINITION.test(path) && !extensionLeavesOut(path),
    )
  )
    problems.push({
      file: MANIFEST_FILE,
      message:
        'it is an extension, whose components live in its package and render in its own process, and it lists files under components/ that are not definitions',
    })
  // Story 540: member types are a site's settings, never an extension's.
  if (
    manifest.bundleType === 'extension' &&
    [...(manifest.carries?.components ?? []), ...(manifest.carries?.schema ?? [])].some(
      (path) => isMemberTypeBefore(path) || path.toLowerCase().startsWith(`${MEMBER_TYPES_NOW}/`),
    )
  )
    problems.push({
      file: MANIFEST_FILE,
      message: "it is an extension, and it carries member types, which are a site's own settings",
    })
  if (
    manifest.bundleType === 'extension' &&
    (manifest.carries?.schema ?? []).some((file) =>
      /(^|\/)migrations\/[^/]+\.[cm]?[jt]sx?$/i.test(file),
    )
  )
    problems.push({
      file: MANIFEST_FILE,
      message:
        "it is an extension, and it carries value migrations under schema/migrations/, which are code: an extension's code runs only in its own process",
    })
  const pkg = readPackage(dir, problems)
  const packageType = (pkg?.crombolo as { bundleType?: unknown } | undefined)?.bundleType
  if (pkg && packageType !== manifest.bundleType)
    problems.push({
      file: PACKAGE_FILE,
      message: `says it is ${isBundleType(packageType) ? `a ${packageType} bundle` : 'nothing'}, and bundle.json that it is a ${manifest.bundleType} bundle`,
    })

  const nodesDir = join(dir, 'nodes')
  const listNodes = () =>
    existsSync(nodesDir)
      ? readdirSync(nodesDir)
          .filter((name) => name.endsWith('.json'))
          .sort()
      : []
  const nodeFiles = listNodes()
  // Read as they are hashed, below, and each let go of then.
  const covered: Covered[] = nodeFiles.map((name) => ({ path: `nodes/${name}`, as: 'text' }))
  /** What is hashed as it was read here, rather than read again. */
  const held = new Map<string, string | Uint8Array>()
  const cover = (path: string, content: string | Uint8Array) => {
    held.set(path, content)
    covered.push({ path, as: typeof content === 'string' ? 'text' : 'bytes' })
  }

  // The media files are listed in `media.json`, read here and hashed with the
  // rest, so the list is as much a checked claim as the files it names.
  const listed = readMediaManifest(dir, manifest, problems)
  if (listed) {
    manifest.blobs = listed.blobs
    cover(MEDIA_MANIFEST, listed.text)
  }

  const changes = readChangesManifest(dir, manifest, problems)
  if (changes) {
    manifest.heldChanges = changes.held
    cover(CHANGES_MANIFEST, changes.text)
  }

  // A blob the manifest says it carries has to be here, and has to be the file
  // the hash was taken over: `included` is a claim, and this is what checks it.
  for (const blob of manifest.blobs) {
    if (!blob.included) continue
    const path = mediaPath(blob.key)
    const file = join(dir, path)
    if (!existsSync(file)) {
      problems.push({
        file: path,
        message: 'the manifest says this file is carried, and it is not',
      })
      continue
    }
    blobs.set(blob.key, file)
    covered.push({ path, as: 'pieces' })
  }

  // A file under `media/` that nothing lists would travel unhashed and unread;
  // refused, so adding a file is caught as surely as editing one.
  const listedMedia = new Set(manifest.blobs.filter((b) => b.included).map((b) => mediaPath(b.key)))
  problems.push(...unlisted(dir, MEDIA_DIR, listedMedia, MEDIA_MANIFEST))

  // Every file the manifest says it carries has to be here, and has to be the
  // file the hash was taken over — the same rule as a blob's `included`.
  for (const [, paths] of Object.entries(manifest.carries ?? {})) {
    for (const path of paths as string[]) {
      const file = join(dir, path)
      if (!existsSync(file)) {
        problems.push({
          file: path,
          message: 'the manifest says this file is carried, and it is not',
        })
        continue
      }
      files.set(path, file)
      // Code is a site's source, which is not only text.
      covered.push({ path, as: path.startsWith(`${BUNDLE_SECTIONS.code}/`) ? 'pieces' : 'text' })
    }
  }

  // Public files are checked one at a time against `public.json`, which the
  // bundle's hash covers, so none has to be held in memory.
  const publicList = readPublicManifest(dir, manifest, problems)
  if (publicList) {
    cover(PUBLIC_MANIFEST, publicList.text)
    manifest.publicFiles = publicList.files
    manifest.carries = { ...manifest.carries, public: publicList.files.map((f) => f.path).sort() }
    for (const { path, size, sha256 } of publicList.files) {
      const file = join(dir, path)
      if (!existsSync(file)) {
        problems.push({
          file: path,
          message: 'the manifest says this file is carried, and it is not',
        })
        continue
      }
      if (statSync(file).size !== size || hashFile(file) !== sha256)
        problems.push({ file: path, message: 'is not the file public.json lists' })
      files.set(path, file)
    }
  }
  const listedPublic = new Set(publicList?.files.map((f) => f.path))
  problems.push(...unlisted(dir, BUNDLE_SECTIONS.public, listedPublic, PUBLIC_MANIFEST))

  // People are sealed bytes, opened only with the passphrase at install; here
  // they are only read, and counted in the hash like everything else.
  const people = new Map<string, Uint8Array>()
  for (const path of manifest.people?.paths ?? []) {
    const file = join(dir, path)
    if (!existsSync(file)) {
      problems.push({
        file: path,
        message: 'the manifest says this file is carried, and it is not',
      })
      continue
    }
    const bytes = new Uint8Array(readFileSync(file))
    people.set(path, bytes)
    cover(path, bytes)
  }

  const siteData = new Map<string, Uint8Array>()
  for (const path of manifest.siteData?.paths ?? []) {
    const file = join(dir, path)
    if (!existsSync(file)) {
      problems.push({
        file: path,
        message: 'the manifest says this file is carried, and it is not',
      })
      continue
    }
    const bytes = new Uint8Array(readFileSync(file))
    siteData.set(path, bytes)
    cover(path, bytes)
  }

  if ((manifest.content === 'sealed' || manifest.people || manifest.siteData) && !manifest.seal)
    problems.push({
      file: MANIFEST_FILE,
      message: 'the bundle says it is sealed but carries no seal to open it with',
    })

  // A sealed bundle carries one sealed file per node, read as bytes here and
  // opened only with the passphrase.
  const sealed = new Map<string, Uint8Array>()
  if (manifest.content === 'sealed')
    for (const name of nodeFiles) {
      const path = valuesPath(name.slice(0, -'.json'.length))
      const file = join(dir, path)
      if (!existsSync(file)) {
        problems.push({
          file: path,
          message: 'a sealed bundle carries the values of every node, and this one is missing',
        })
        continue
      }
      const bytes = new Uint8Array(readFileSync(file))
      sealed.set(path, bytes)
      cover(path, bytes)
    }

  const parsed = new Map<string, { node: BundleNode | undefined; problems: BundleProblem[] }>()
  // Only `nodes/` holds nodes: a carried section is a TypeScript file that has no business
  // being parsed as one.
  const takeNode = (path: string, text: string) => {
    const found: BundleProblem[] = []
    const node = parseNode(text, path, found)
    if (node && nodePath(node.key) !== path)
      found.push({
        file: path,
        message: `holds node ${node.key}, so it should be named after it`,
      })
    parsed.set(path, { node, problems: found })
  }
  const blobKeys = new Map([...blobs.keys()].map((key) => [mediaPath(key), key]))

  // The manifest and the package's identity are hashed too (story 306).
  const integrity = bundleIntegrity(
    covered.map((one) => ({
      path: one.path,
      feed: (hasher: Bun.CryptoHasher) => {
        const { path } = one
        const kept = held.get(path)
        const blob = blobKeys.get(path)
        if (kept !== undefined) hasher.update(kept)
        else if (blob !== undefined) {
          const own = new Bun.CryptoHasher('sha256')
          hashFileInto(join(dir, path), hasher, own)
          blobHashes.set(blob, own.digest('hex'))
        } else if (path.startsWith('nodes/')) {
          const text = readFileSync(join(dir, path), 'utf8')
          hasher.update(text)
          takeNode(path, text)
        } else feedFrom(dir, one, hasher)
      },
    })),
    {
      manifest: blankedManifest(manifestText, manifest.integrity),
      ...(pkg ? { packageIdentity: packageIdentity(pkg) } : {}),
    },
  )
  // Said before what is wrong in a node: a truncated copy produces confusing field errors.
  if (!manifest.integrity)
    problems.push({
      file: MANIFEST_FILE,
      message: 'has no integrity hash, so nothing says it is whole',
    })
  else if (manifest.integrity !== integrity)
    problems.push({
      file: MANIFEST_FILE,
      message: `integrity does not match the files (${manifest.integrity} vs ${integrity}) — the bundle is incomplete or was edited`,
    })

  const nodes = nodeFiles.flatMap((name) => {
    const read = parsed.get(`nodes/${name}`)
    problems.push(...(read?.problems ?? []))
    return read?.node ?? []
  })
  parsed.clear()
  held.clear()

  const seen = new Set<string>()
  for (const node of nodes) {
    if (seen.has(node.key)) problems.push({ file: nodePath(node.key), message: 'appears twice' })
    seen.add(node.key)
  }

  // Once the whole is hashed and checked: nothing reads them from here on.
  const leftOut = new Map<string, string>()
  if (manifest.bundleType === 'extension') {
    for (const [path, file] of files)
      if (extensionLeavesOut(path)) {
        files.delete(path)
        leftOut.set(path, file)
      }
    if (leftOut.size > 0) manifest.carries = withoutLeftOut(manifest.carries ?? {})
  }

  const isSealed =
    manifest.content === 'sealed' ||
    manifest.people !== undefined ||
    manifest.siteData !== undefined
  const set: ContentSet = { manifest, nodes, ...(isSealed ? { sealed: true } : {}) }
  problems.push(...mediaOwnershipProblems(set))

  const publicFiles = publicList?.files ?? []
  const unchanged = () => {
    try {
      const pkgNow = pkg ? readPackage(dir, []) : undefined
      return (
        Boolean(pkg) === existsSync(join(dir, PACKAGE_FILE)) &&
        listNodes().length === nodeFiles.length &&
        bundleIntegrity(
          covered.map((one) => ({
            path: one.path,
            feed: (hasher: Bun.CryptoHasher) => feedFrom(dir, one, hasher),
          })),
          {
            manifest: blankedManifest(readFileSync(manifestFile, 'utf8'), manifest.integrity),
            ...(pkgNow ? { packageIdentity: packageIdentity(pkgNow) } : {}),
          },
        ) === integrity &&
        publicFiles.every(({ path, sha256 }) => hashFile(join(dir, path)) === sha256) &&
        unlisted(dir, MEDIA_DIR, listedMedia, MEDIA_MANIFEST).length === 0 &&
        unlisted(dir, BUNDLE_SECTIONS.public, listedPublic, PUBLIC_MANIFEST).length === 0
      )
    } catch {
      return false
    }
  }
  return {
    dir,
    set,
    problems,
    blobs,
    blobHashes,
    files,
    unchanged,
    ...(leftOut.size > 0 ? { leftOut } : {}),
    ...(manifest.people ? { people: { block: manifest.people, files: people } } : {}),
    ...(manifest.siteData ? { siteData: { block: manifest.siteData, files: siteData } } : {}),
    ...(manifest.content === 'sealed' ? { sealedValues: sealed } : {}),
  }
}

/** A bundle's files, read once: as `before` read them while they are the same, or else anew. */
export function loadedAgain(dir: string, before?: LoadedBundle): LoadedBundle {
  return before?.dir === dir && before.unchanged() ? before : loadBundle(dir)
}

/** A bundle opened with its passphrase: values filled in, people read, media files openable. */
export interface OpenedBundle {
  set: ContentSet
  people: BundlePeople | undefined
  /** The site's and bundles' own tables; left sealed, as the people are, by `withoutPeople`. */
  siteData: SiteDataTable[] | undefined
  /** A carried media file's bytes as they were exported, once they are found to be those checked. */
  openBlob: (key: string, bytes: Uint8Array) => Uint8Array
}

/**
 * Opens what a bundle sealed. Throws `WrongPassphraseError` for the wrong
 * passphrase and `SealedFileError` for a file altered or moved; a bundle with
 * nothing sealed opens without one.
 */
export function openBundle(
  loaded: LoadedBundle,
  passphrase: string | undefined,
  options: { withoutPeople?: boolean } = {},
): OpenedBundle {
  const set = loaded.set
  if (!set) throw new Error('The bundle could not be read, so there is nothing to open.')
  const params = set.manifest.seal
  const checked = (key: string, bytes: Uint8Array) => checkedBlob(loaded, key, bytes)
  if (!set.sealed || !params)
    return { set, people: undefined, siteData: undefined, openBlob: checked }
  // People left behind need no passphrase when nothing else is sealed.
  if (options.withoutPeople && set.manifest.content !== 'sealed') {
    const { sealed: _sealed, ...open } = set
    return { set: open, people: undefined, siteData: undefined, openBlob: checked }
  }
  const key = unlock(passphrase ?? '', params)
  const nodes = set.nodes.map((node) => {
    const path = valuesPath(node.key)
    const bytes = loaded.sealedValues?.get(path)
    if (!bytes) return node
    const opened = JSON.parse(openBytes(key, path, bytes).toString('utf8')) as SealedValues
    const at = (v: {
      property: string
      culture: string | null
      segment: string | null
      environment?: string
    }) => `${v.property}|${v.culture ?? ''}|${v.segment ?? ''}|${v.environment ?? ''}`
    const filled = (values: BundleNode['values'], from: SealedValues['values']) => {
      const payload = new Map(from.map((v) => [at(v), v.value]))
      return values.map((v) => ({ ...v, value: payload.get(at(v)) }))
    }
    return {
      ...node,
      values: filled(node.values, opened.values),
      ...(node.live
        ? { live: { ...node.live, values: filled(node.live.values, opened.live ?? []) } }
        : {}),
      ...(node.access && opened.memberUserNames
        ? { access: { ...node.access, memberUserNames: opened.memberUserNames } }
        : {}),
    }
  })
  const people =
    loaded.people && !options.withoutPeople
      ? openPeople(loaded.people.block, loaded.people.files, key)
      : undefined
  const siteData =
    loaded.siteData && !options.withoutPeople
      ? openSiteData(loaded.siteData.block, loaded.siteData.files, key)
      : undefined
  const sealedBlobs = set.manifest.content === 'sealed'
  const { sealed: _sealed, ...rest } = set
  return {
    set: { ...rest, nodes, ...(people ? { people } : {}), ...(siteData ? { siteData } : {}) },
    people,
    siteData,
    openBlob: (blob, bytes) =>
      sealedBlobs ? openBytes(key, mediaPath(blob), checked(blob, bytes)) : checked(blob, bytes),
  }
}
