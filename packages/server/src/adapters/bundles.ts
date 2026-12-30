/**
 * Bundles: the definitions, and the npm package a download builds from one.
 * `docs/bundles.md`.
 *
 * Nothing new is serialized here. Schema travels as the definition files
 * `@crombolo/schema` already writes, content and media as the bundle
 * `@crombolo/transfer` already exports, files as themselves, and dictionary
 * items as the `.udt` the dictionary already exports. The build is composition,
 * which is why a bundle can carry everything the builder UI offers.
 */
import {
  type BuiltPackage,
  type FileSystemPort,
  hasSection,
  type PackageDefinition,
  type PackageDefinitionInput,
  type PackagePort,
  type PackageWriteResult,
  type Principal,
  packageFileName,
} from '@crombolo/api-management'
import { ObjectTypes, type Page } from '@crombolo/core'
import {
  type Bundle,
  type BundleDefinitionKind,
  BundleRepository,
  type BundleSchemaPicks,
  type ComponentFileStore,
  type Db,
  NodeRepository,
  type NodeRow,
  resolveNodeRef,
} from '@crombolo/data'
import { loadSchemaDirectory, siteFormsIn } from '@crombolo/schema'
import {
  type BundleBlob,
  type BundleDependency,
  type BundleKind,
  type BundleNode,
  bundleIdFor,
  bundlePeerRange,
  type ContentSet,
  exportBundle,
  isPackageName,
  packageNameFor,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { type CromboloConfig, VERSION } from '../config.ts'
import { createdExtension } from '../created-extension.ts'
import { mediaStoreFor, readBlobs } from '../media-files.ts'
import type { MediaStore } from '../media-store.ts'
import { HIDDEN_ITEM, namesJoined, readableNodes } from '../openable.ts'
import { type CarriedPick, carriedPicks, schemaPickFiles } from '../schema-picks.ts'
import { siteSections } from '../site-sections.ts'
import { signedWithSiteKey } from '../site-trust.ts'
import { writeNpmTarball } from '../tar.ts'
import { createComponentsPort, createFileSystemPort } from './file-system.ts'
import { createTemplateFileStore } from './template-files.ts'

/** The npm package a definition is built as: what was set on it, or what its name gives. */
export function bundlePackageOf(row: Bundle): { name: string; version: string } {
  return {
    name: row.packageName ?? packageNameFor(row.name),
    version: row.packageVersion ?? '1.0.0',
  }
}

/** The content kinds a bundle's picks can name. */
const CONTENT_OBJECT_TYPES = [ObjectTypes.Document, ObjectTypes.Media, ObjectTypes.Element]

export interface PackagePortOptions {
  siteName: string
  /** Seals this site's signing key, which signs a site bundle it builds (story 316). */
  secretKey?: string
  nodeId: string
  marketplaceUrl: string
  /** Reads a template's view, which lives on disk rather than in the row. */
  componentFiles: ComponentFileStore
  /** Where the components are, to find a page type's template in its folder (story 498). */
  componentsDir?: string
  mediaStore: MediaStore
  components?: FileSystemPort
  stylesheets?: FileSystemPort
  scripts?: FileSystemPort
  /** Where the site's forms, workflows and user groups are read from (story 226). */
  schemaDir?: string
}

const definition = (row: Bundle): PackageDefinition => ({
  id: row.id,
  name: row.name,
  contentNodeId: row.contentNodeId,
  contentLoadChildNodes: row.contentLoadChildNodes,
  mediaIds: row.mediaIds,
  mediaLoadChildNodes: row.mediaLoadChildNodes,
  elementIds: row.elementIds,
  contentTypes: row.contentTypes,
  mediaTypes: row.mediaTypes,
  dataTypes: row.dataTypes,
  // The wire format is Umbraco's, and it still has two fields. There is one
  // list on this side, so it answers as `templates` and `partialViews` is
  // always empty — the split is a property of the contract, not of the data.
  templates: row.components,
  partialViews: [],
  stylesheets: row.stylesheets,
  scripts: row.scripts,
  languages: row.languages,
  dictionaryItems: row.dictionaryItems,
})

/**
 * The contract's two lists, stored as the one this side has.
 *
 * `templates` and `partialViews` are both components; which tree the backoffice
 * picked one from is not something worth keeping.
 */
const stored = <T extends PackageDefinitionInput>(input: T) => ({
  ...input,
  components: [...input.templates, ...input.partialViews],
})

/**
 * Several exports as one bundle: the nodes deduped by key, the counts summed,
 * and the dependencies and selector unioned, so the manifest describes what the
 * bundle actually holds rather than what one of the exports held. `writeBundle`
 * recomputes the integrity hash over the files it writes.
 */
function mergeContentSets(sets: readonly ContentSet[]): ContentSet | undefined {
  const [first, ...rest] = sets
  if (!first) return undefined
  if (rest.length === 0) return first

  const nodes = new Map<string, BundleNode>()
  for (const set of sets) for (const node of set.nodes) nodes.set(node.key, node)

  const counts: Partial<Record<BundleKind, number>> = {}
  for (const node of nodes.values()) counts[node.kind] = (counts[node.kind] ?? 0) + 1

  const expected = new Map<string, BundleDependency>()
  const blobs = new Map<string, BundleBlob>()
  const carried = new Set<string>()
  const contentTypes = new Map<string, { key: string; alias: string }>()
  const components = new Set<string>()
  const languages = new Set<string>()
  const roots: string[] = []
  const asGiven: string[] = []
  for (const set of sets) {
    for (const dependency of set.manifest.dependencies.expected)
      expected.set(dependency.key, dependency)
    for (const key of set.manifest.dependencies.carried) carried.add(key)
    for (const type of set.manifest.dependencies.schema.contentTypes)
      contentTypes.set(type.key, type)
    for (const alias of set.manifest.dependencies.schema.components) components.add(alias)
    for (const iso of set.manifest.dependencies.schema.languages) languages.add(iso)
    for (const blob of set.manifest.blobs) blobs.set(blob.key, blob)
    roots.push(...set.manifest.selector.roots)
    asGiven.push(...set.manifest.selector.asGiven)
  }

  return {
    nodes: [...nodes.values()],
    manifest: {
      ...first.manifest,
      counts,
      // True of the merged set: a group that asked for descendants is already
      // expanded into its nodes, so the flag has done its work.
      selector: { roots, asGiven, descendants: sets.some((s) => s.manifest.selector.descendants) },
      dependencies: {
        carried: [...carried],
        expected: [...expected.values()],
        schema: {
          contentTypes: [...contentTypes.values()],
          components: [...components],
          languages: [...languages],
        },
      },
      blobs: [...blobs.values()],
    },
  }
}

/** How many pages and Library items in a set were never published, so go as drafts. */
const neverPublished = (set: ContentSet): number =>
  set.nodes.filter(
    (node) =>
      (node.kind === 'document' || node.kind === 'element') &&
      !node.variants.some((variant) => variant.published),
  ).length

/** Of these keys, those of what the person may not open. */
async function closedKeys(
  db: Db,
  person: Principal,
  keys: readonly string[],
): Promise<ReadonlySet<string>> {
  const rows = await new NodeRepository(db).byKeys(keys)
  const open = await readableNodes(db, person, rows)
  return new Set(rows.flatMap((row) => (open.has(row.id) ? [] : [row.key.toLowerCase()])))
}

/** Why a person may not have what a definition picks, besides its content; undefined when they may. */
const areaWanted = (
  person: Principal,
  from: PackageDefinition,
  carried: readonly CarriedPick[],
  kind: BundleDefinitionKind,
): string[] => {
  const picked = (what: CarriedPick['kind']) =>
    carried.some((pick) => pick.kind === what && !pick.excluded)
  const code =
    [from.templates, from.partialViews, from.stylesheets, from.scripts].some((l) => l.length > 0) ||
    picked('workflow') ||
    (kind === 'site' && picked('form'))
  return [
    ...(code && !hasSection(person, 'code') ? ['code or workflows, which need Code'] : []),
    ...(picked('userGroup') && !hasSection(person, 'users')
      ? ['user groups, which need Users']
      : []),
  ]
}

export function createPackagePort(db: Db, options: PackagePortOptions): PackagePort {
  const bundles = new BundleRepository(db)

  const validate = (input: PackageDefinitionInput): PackageWriteResult | undefined =>
    input.name.length === 0 ? { ok: false, status: 'InvalidName' } : undefined

  /**
   * The content, media and element picks as one transfer bundle, blobs included.
   *
   * Three groups, not one: the contract carries `contentLoadChildNodes` and
   * `mediaLoadChildNodes` as separate booleans, and elements have no such flag
   * at all. `descendants` is per export, so a definition whose two flags
   * disagree needs an export each — otherwise picking a media folder's children
   * would quietly drag a content page's children in too. The sets are merged
   * back into one bundle, which is what the destination reads.
   */
  const contentEntries = async (
    from: PackageDefinition,
    withMedia: boolean,
    person: Principal | undefined,
  ): Promise<{
    set: ContentSet | undefined
    blobs: ReadonlyMap<string, Uint8Array>
    /** How many of its items the person may not open: it is not to be built. */
    closed: number
    /** How many of its pages are for named members the person may not see. */
    membersLeftOut: number
  }> => {
    const groups: Array<{ refs: string[]; descendants: boolean }> = [
      {
        refs: from.contentNodeId ? [from.contentNodeId] : [],
        descendants: from.contentLoadChildNodes,
      },
      { refs: from.mediaIds, descendants: from.mediaLoadChildNodes },
      { refs: from.elementIds ?? [], descendants: false },
    ]

    const sets: ContentSet[] = []
    const blobKeys = new Set<string>()
    for (const group of groups) {
      if (group.refs.length === 0) continue
      const roots: NodeRow[] = []
      for (const ref of group.refs) {
        const resolved = await resolveNodeRef(db, CONTENT_OBJECT_TYPES, ref)
        // A pick that has since been deleted is dropped rather than failing the
        // download: the definition outlives the content it names.
        if (resolved.ok) roots.push(resolved.node)
      }
      if (roots.length === 0) continue
      const exported = await exportBundle(db, {
        roots,
        asGiven: group.refs,
        descendants: group.descendants,
        snapshot: 'published',
        blueprints: false,
        withBlobs: withMedia,
        siteName: options.siteName,
        nodeId: options.nodeId,
      })
      sets.push(exported.set)
      for (const key of exported.blobKeys) blobKeys.add(key)
    }

    const merged = mergeContentSets(sets)
    if (!merged) return { set: undefined, blobs: new Map(), closed: 0, membersLeftOut: 0 }
    let membersLeftOut = 0
    if (person) {
      const keys = merged.nodes.map((node) => node.key)
      const closed = (await closedKeys(db, person, keys)).size
      if (closed > 0) return { set: undefined, blobs: new Map(), closed, membersLeftOut }
      if (!hasSection(person, 'members'))
        merged.nodes = merged.nodes.map((node) => {
          if (!node.access?.memberUserNames?.length) return node
          membersLeftOut += 1
          const { memberUserNames: _, ...access } = node.access
          return { ...node, access }
        })
      const { dependencies } = merged.manifest
      const unnamed = await closedKeys(
        db,
        person,
        dependencies.expected.map((one) => one.key),
      )
      dependencies.expected = dependencies.expected.map((one) =>
        unnamed.has(one.key.toLowerCase()) ? { ...one, name: HIDDEN_ITEM } : one,
      )
    }

    const { bytes } =
      withMedia && blobKeys.size > 0
        ? await readBlobs(options.mediaStore, [...blobKeys])
        : { bytes: new Map<string, Uint8Array>() }
    return { set: merged, blobs: bytes, closed: 0, membersLeftOut }
  }

  return {
    marketplaceUrl: () => options.marketplaceUrl,

    async list(paging): Promise<Page<PackageDefinition>> {
      const result = await bundles.list(paging)
      return { total: result.total, items: result.items.map(definition) }
    },

    async byId(id) {
      const row = await bundles.byId(id)
      return row ? definition(row) : undefined
    },

    async create(input, id) {
      const invalid = validate(input)
      if (invalid) return invalid
      if (await bundles.byName(input.name)) return { ok: false, status: 'DuplicateName' }
      const row = await bundles.create(stored(input), id)
      return { ok: true, id: row.id }
    },

    async update(id, input) {
      const invalid = validate(input)
      if (invalid) return invalid
      if (!(await bundles.byId(id))) return { ok: false, status: 'NotFound' }
      const clash = await bundles.byName(input.name)
      if (clash && clash.id !== id) return { ok: false, status: 'DuplicateName' }
      await bundles.update(id, stored(input))
      return { ok: true, id }
    },

    async remove(id) {
      if (!(await bundles.byId(id))) return 'notFound'
      await bundles.delete(id)
      return 'deleted'
    },

    /**
     * The definition as one bundle, packed as the npm package it is.
     *
     * Everything goes through `writeBundle` so there is a single manifest over
     * the whole payload: it declares the sections, carries the hash that covers
     * them, and names the bundle. The package around it is what gives it a
     * name, a version and the core it was written for, so the download is
     * something `bun add ./file.tgz` and `bun publish` take as it is.
     */
    async build(id, { withMedia = false, person } = {}) {
      const row = await bundles.byId(id)
      if (!row) return undefined
      const from = definition(row)
      const pkg = bundlePackageOf(row)
      const declared = options.schemaDir
        ? loadSchemaDirectory(options.schemaDir, { componentsDir: options.componentsDir })
        : { set: undefined, files: new Map<string, string>() }
      const forms =
        declared.set && options.componentsDir
          ? siteFormsIn(options.componentsDir, declared.set).forms
          : []
      const carried = declared.set
        ? carriedPicks(declared.set, forms, await bundles.schemaPicks(id))
        : []
      const broughtTypes = carried
        .filter((pick) => pick.kind === 'documentType' && !pick.excluded)
        .map((pick) => pick.alias)

      const content = await contentEntries(from, withMedia, person)
      if (person) {
        const wanted = [
          ...(content.closed > 0 ? [namesJoined([], content.closed)] : []),
          ...areaWanted(person, from, carried, row.kind),
        ]
        if (wanted.length > 0)
          return {
            refused: `This was not built: it has ${wanted.join(', and ')}. Take them out, or ask somebody who may have them to download it.`,
          }
      }

      const sections = await siteSections(
        {
          db,
          componentFiles: options.componentFiles,
          componentsDir: options.componentsDir,
          components: options.components,
          stylesheets: options.stylesheets,
          scripts: options.scripts,
          schemaDir: options.schemaDir,
        },
        {
          contentTypes: [...from.contentTypes, ...broughtTypes],
          mediaTypes: from.mediaTypes,
          dataTypes: from.dataTypes,
          languages: from.languages,
          components: [...from.templates, ...from.partialViews],
          stylesheets: from.stylesheets,
          scripts: from.scripts,
          dictionaryItems: from.dictionaryItems,
        },
      )

      // Document types go through the picked-type path above; the rest are the
      // site's own files, which the database does not hold.
      if (options.schemaDir)
        sections.push(
          ...schemaPickFiles(
            declared,
            forms,
            { schemaDir: options.schemaDir, componentsDir: options.componentsDir },
            carried.filter(
              // A form is the site's own code, which only a site bundle moves; its type is data.
              ({ kind }) => kind !== 'documentType' && (kind !== 'form' || row.kind === 'site'),
            ),
          ),
        )

      // A package with nothing picked is still a bundle: an empty selection
      // produces an empty set rather than throwing, which is what gives a
      // schema-only package a manifest of its own.
      const set =
        content.set ??
        (
          await exportBundle(db, {
            roots: [],
            asGiven: [],
            descendants: false,
            snapshot: 'published',
            blueprints: false,
            withBlobs: false,
            siteName: options.siteName,
            nodeId: options.nodeId,
          })
        ).set

      const labelled: ContentSet = { ...set, manifest: { ...set.manifest, label: from.name } }
      const encoder = new TextEncoder()
      const bundleId = bundleIdFor(pkg.name.replace(/^@[^/]+\//, ''))
      const info = {
        name: pkg.name,
        version: pkg.version,
        id: bundleId,
        label: from.name,
        peerRange: bundlePeerRange(VERSION),
      }
      // Story 312: a site bundle moves this site, its components and all, as a
      // site package; an extension's picked components are its code.
      const files =
        row.kind === 'site'
          ? await signedWithSiteKey(
              db,
              { secretKey: options.secretKey, siteName: options.siteName },
              writeBundlePackage(
                writeBundle(labelled, content.blobs, sections, { bundleType: 'site' }),
                { ...info, bundleType: 'site', private: true },
              ),
            )
          : (() => {
              const built = createdExtension(bundleId, sections, labelled)
              return writeBundlePackage(
                writeBundle(built.set, content.blobs, built.payload, { bundleType: 'extension' }),
                { ...info, bundleType: 'extension', ...(built.code ? { code: built.code } : {}) },
              )
            })()
      const entries = files.map((file) => ({
        path: file.path,
        bytes: file.bytes ?? encoder.encode(file.text ?? ''),
      }))
      return {
        fileName: packageFileName(pkg.name, pkg.version),
        contentType: 'application/gzip',
        bytes: writeNpmTarball(entries),
        drafts: neverPublished(set),
        membersLeftOut: content.membersLeftOut,
      }
    },
  }
}

/** A created bundle's npm package as the Created view edits it. */
export interface CreatedBundlePackage {
  name: string
  version: string
  /** What it builds (story 312): an extension for other sites, or a site bundle to move this site. */
  kind: BundleDefinitionKind
  /** Whether each was set, rather than derived from the definition's name. */
  set: { name: boolean; version: boolean }
}

const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/

/** The npm package a definition builds as, or undefined when it is gone. */
export async function readCreatedBundlePackage(
  db: Db,
  id: string,
): Promise<CreatedBundlePackage | undefined> {
  const row = await new BundleRepository(db).byId(id)
  if (!row) return undefined
  return {
    ...bundlePackageOf(row),
    kind: row.kind,
    set: { name: row.packageName !== null, version: row.packageVersion !== null },
  }
}

/**
 * Sets the npm package a definition builds as. An empty value goes back to its
 * default; anything else must be what npm itself would accept.
 */
export async function writeCreatedBundlePackage(
  db: Db,
  id: string,
  input: { name?: unknown; version?: unknown; kind?: unknown },
): Promise<{ ok: true; package: CreatedBundlePackage } | { ok: false; message: string }> {
  const bundles = new BundleRepository(db)
  if (!(await bundles.byId(id))) return { ok: false, message: 'That bundle no longer exists.' }
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '')
  const name = text(input.name)
  const version = text(input.version)
  if (name && !isPackageName(name))
    return {
      ok: false,
      message:
        'A package name is lowercase letters, digits, dots, hyphens and underscores, optionally with an @scope/ in front.',
    }
  if (version && !SEMVER.test(version))
    return { ok: false, message: 'A version is three numbers, like 1.0.0.' }
  if (input.kind !== undefined && input.kind !== 'extension' && input.kind !== 'site')
    return { ok: false, message: 'A bundle is an extension for other sites, or a site bundle.' }
  await bundles.setPackage(id, { name: name || null, version: version || null })
  if (input.kind !== undefined) await bundles.setKind(id, input.kind)
  return { ok: true, package: (await readCreatedBundlePackage(db, id)) as CreatedBundlePackage }
}

/** The forms, workflows and user groups a created bundle can pick: the site's files. */
export interface SchemaPickChoices {
  forms: { alias: string; name: string }[]
  workflows: { alias: string; name: string }[]
  userGroups: { alias: string; name: string }[]
}

function declaredBy(schemaDir: string, componentsDir?: string) {
  const { set, dirs } = loadSchemaDirectory(schemaDir, { componentsDir })
  return { set, forms: siteFormsIn(dirs.componentsDir, set).forms }
}

export function schemaPickChoices(schemaDir: string, componentsDir?: string): SchemaPickChoices {
  const { set, forms } = declaredBy(schemaDir, componentsDir)
  const named = (list: readonly { alias: string; name: string }[] | undefined) =>
    (list ?? []).map(({ alias, name }) => ({ alias, name }))
  return {
    forms: named(forms),
    workflows: named(set.workflows),
    userGroups: named(set.userGroups),
  }
}

const aliases = (value: unknown): string[] =>
  Array.isArray(value)
    ? [...new Set(value.filter((v): v is string => typeof v === 'string' && v.trim() !== ''))]
    : []

/** Picks as a request sends them, keeping only lists of names. */
export function schemaPicksOf(body: Record<string, unknown>): BundleSchemaPicks {
  return {
    forms: aliases(body.forms),
    workflows: aliases(body.workflows),
    userGroups: aliases(body.userGroups),
    excluded: aliases(body.excluded),
  }
}

/** What a set of picks carries, against the site's files as they stand. */
export function carriedSchemaPicks(
  schemaDir: string,
  picks: BundleSchemaPicks,
  componentsDir?: string,
) {
  const { set, forms } = declaredBy(schemaDir, componentsDir)
  return carriedPicks(set, forms, picks)
}

/** A created bundle's forms, workflows and user groups, or undefined when it is gone. */
export async function readSchemaPicks(db: Db, id: string): Promise<BundleSchemaPicks | undefined> {
  const bundles = new BundleRepository(db)
  return (await bundles.byId(id)) ? bundles.schemaPicks(id) : undefined
}

export async function writeSchemaPicks(
  db: Db,
  id: string,
  body: Record<string, unknown>,
): Promise<BundleSchemaPicks | undefined> {
  const picks = schemaPicksOf(body)
  return (await new BundleRepository(db).setSchemaPicks(id, picks)) ? picks : undefined
}

/**
 * A Bundle Editor definition built as the extension package the back office's
 * download gives (story 306), found by its name or its id; undefined when there
 * is no such definition. For `crombolo extension build`.
 */
export async function buildCreatedBundle(
  db: Db,
  config: CromboloConfig,
  nameOrId: string,
  options: { withMedia?: boolean } = {},
): Promise<{ definition: PackageDefinition; built: BuiltPackage } | undefined> {
  const port = createPackagePort(db, {
    siteName: config.siteName,
    secretKey: config.secretKey,
    nodeId: config.nodeId,
    marketplaceUrl: config.marketplaceUrl,
    componentFiles: createTemplateFileStore(config.componentsDir),
    componentsDir: config.componentsDir,
    mediaStore: await mediaStoreFor(config),
    components: createComponentsPort(config.componentsDir),
    stylesheets: createFileSystemPort(config.stylesheetsDir, { extension: '.css' }),
    scripts: createFileSystemPort(config.scriptsDir, { extension: '.js' }),
    schemaDir: config.schemaDir,
  })
  const wanted = nameOrId.trim().toLowerCase()
  const definitions = (await port.list({ skip: 0, take: 10_000 })).items
  const definition = definitions.find(
    (candidate) => candidate.id.toLowerCase() === wanted || candidate.name.toLowerCase() === wanted,
  )
  if (!definition) return undefined
  const built = await port.build(definition.id, options)
  return built && !('refused' in built) ? { definition, built } : undefined
}
