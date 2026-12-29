/**
 * Database → bundle.
 *
 * Reads the selected subtrees through `DocumentRepository`'s own public reads,
 * so the values a bundle carries are exactly the values the site would serve or
 * show, converters and culture handling included.
 *
 * The snapshot rule: a published node carries its **published** values, because
 * a bundle should hold what the source site actually serves; an unpublished one
 * carries its draft and says so, as does a language that is not live on a page
 * that is. `--drafts` takes the current draft throughout, for the case where
 * the point is to move work in progress, and says beside it what is live.
 */

import type { DocumentAggregate, DocumentValue, MediaItemAccess } from '@crombolo/core'
import { FILE_BODY_EDITOR_ALIAS, isSystemContentType, ObjectTypes } from '@crombolo/core'
import {
  type ContentKind,
  currentSchemaState,
  type Db,
  DocumentRepository,
  inChunks,
  type MediaAccessEntry,
  MediaAccessRepository,
  type NodeRow,
  PublicAccessRepository,
  RedirectRepository,
} from '@crombolo/data'
import { blobsNamed } from './blob-keys.ts'
import {
  BUNDLE_FOLDERS,
  BUNDLE_FORMAT_VERSION,
  type BundleBlob,
  type BundleDependency,
  type BundleFolderKind,
  type BundleKind,
  type BundleLive,
  type BundleMediaAccess,
  type BundleNode,
  type BundleSnapshot,
  type BundleValue,
  type ContentSet,
  isBundleFolder,
} from './model.ts'
import { referenceCandidates } from './references.ts'

/** The kinds a bundle carries, and the repository kind each reads through. */
const KINDS: Record<BundleKind, { objectType: string; contentKind: ContentKind }> = {
  document: { objectType: ObjectTypes.Document, contentKind: 'document' },
  media: { objectType: ObjectTypes.Media, contentKind: 'media' },
  element: { objectType: ObjectTypes.Element, contentKind: 'element' },
  blueprint: { objectType: ObjectTypes.DocumentBlueprint, contentKind: 'blueprint' },
  'element-folder': { objectType: ObjectTypes.ElementContainer, contentKind: 'element' },
  'blueprint-folder': {
    objectType: ObjectTypes.DocumentBlueprintContainer,
    contentKind: 'blueprint',
  },
}

/** Editors that hold a file rather than a reference to one. */

export interface ExportOptions {
  /** Resolved subtree roots, by key. */
  roots: readonly NodeRow[]
  /** What was typed, kept for the manifest. */
  asGiven: readonly string[]
  descendants: boolean
  snapshot: BundleSnapshot
  /** Include blueprints reached from the selection. */
  blueprints: boolean
  /**
   * Whether the bundle is to carry its media files.
   *
   * The bytes are not read here: where media lives is the store's business, and
   * this package knows nothing about it. The keys come back in `blobKeys`
   * whatever this says, and the writer decides `included` from the bytes the
   * caller actually managed to read.
   */
  withBlobs: boolean
  siteName: string
  nodeId: string
}

export interface ExportResult {
  set: ContentSet
  /** Media store keys the caller should copy when `withBlobs` is set. */
  blobKeys: string[]
}

const blobsOf = (values: readonly DocumentValue[]) =>
  blobsNamed(values.map((v) => ({ editor: v.editorAlias, culture: v.culture, value: v.value })))

function toBundleValue(value: DocumentValue, references: readonly string[]): BundleValue {
  return {
    property: value.alias,
    culture: value.culture,
    segment: value.segment,
    ...(value.environment ? { environment: value.environment } : {}),
    editor: value.editorAlias ?? '',
    value: value.value,
    references: references.length > 0 ? [...references] : undefined,
  }
}

/** What a media node carries of its permissions; undefined when it sets none. Pure. */
export function mediaAccessOf(
  rule: MediaAccessEntry | undefined,
  item: MediaItemAccess | undefined,
): BundleMediaAccess | undefined {
  const carried: BundleMediaAccess = {
    ...(rule
      ? {
          rule: {
            publicRead: rule.publicRead,
            groups: rule.groups.map((g) => ({ name: g.name, read: g.read, write: g.write })),
            ...(rule.members?.length ? { members: [...rule.members] } : {}),
            newRead: rule.newRead,
            newWrite: rule.newWrite,
            ...(rule.memberTypes.length > 0 ? { memberTypes: [...rule.memberTypes] } : {}),
            ...(rule.memberMaxBytes ? { memberMaxBytes: rule.memberMaxBytes } : {}),
          },
        }
      : {}),
    ...(item && item.readPolicy !== 'inherit' ? { readPolicy: item.readPolicy } : {}),
    ...(item && item.writePolicy !== 'inherit' ? { writePolicy: item.writePolicy } : {}),
    ...(item?.creatorMemberKey ? { creator: item.creatorMemberKey } : {}),
  }
  return Object.keys(carried).length > 0 ? carried : undefined
}

function toBundleNode(
  node: NodeRow,
  kind: BundleKind,
  aggregate: DocumentAggregate,
  parentKeyByNodeId: (id: number) => string | null,
  candidates: Map<DocumentValue, string[]>,
  live?: DocumentAggregate,
): BundleNode {
  return {
    key: node.key,
    kind,
    contentType: { key: aggregate.contentTypeKey, alias: aggregate.contentTypeAlias },
    parent: parentKeyByNodeId(node.parentId),
    sortOrder: node.sortOrder,
    ...contentOf(aggregate, candidates),
    ...(live ? { live: contentOf(live, candidates) } : {}),
  }
}

const contentOf = (
  aggregate: DocumentAggregate,
  candidates: ReadonlyMap<DocumentValue, string[]>,
): BundleLive => ({
  variants: aggregate.variants.map((v) => ({
    culture: v.culture,
    segment: v.segment,
    name: v.name,
    published: v.state === 'Published' || v.state === 'PublishedPendingChanges',
  })),
  values: aggregate.values.map((v) => toBundleValue(v, candidates.get(v) ?? [])),
})

/** Whether two readings of a page hold the same names and values, in any order. Pure. */
const sameContent = (a: DocumentAggregate, b: DocumentAggregate) => {
  const said = (page: DocumentAggregate) =>
    JSON.stringify([
      page.variants.map((v) => [v.culture, v.segment, v.name].join('|')).sort(),
      page.values
        .map((v) => JSON.stringify([v.alias, v.culture, v.segment, v.environment ?? null, v.value]))
        .sort(),
    ])
  return said(a) === said(b)
}

/** A folder: a name and a place, with no type, values or versions. */
function toFolderNode(node: NodeRow, kind: BundleFolderKind, parent: string | null): BundleNode {
  return {
    key: node.key,
    kind,
    contentType: { ...BUNDLE_FOLDERS[kind].contentType },
    parent,
    sortOrder: node.sortOrder,
    variants: [{ culture: null, segment: null, name: node.text ?? '', published: false }],
    values: [],
  }
}

/** The blueprints that start a page of a type among these pages. */
async function blueprintsOf(
  db: Db,
  chosen: ReadonlyArray<{ node: NodeRow; kind: BundleKind }>,
): Promise<NodeRow[]> {
  const pages = chosen.filter((c) => c.kind === 'document').map((c) => c.node.id)
  const types = new Set<number>()
  for (const ids of inChunks(pages))
    for (const row of await db.q
      .selectFrom('content')
      .select('content_type_id')
      .distinct()
      .where('node_id', 'in', ids)
      .execute())
      types.add(Number(row.content_type_id))
  if (types.size === 0) return []
  const rows = await db.q
    .selectFrom('content as c')
    .innerJoin('node as n', 'n.id', 'c.node_id')
    .select('n.unique_id')
    .where('c.content_type_id', 'in', [...types])
    .where('n.node_object_type', '=', ObjectTypes.DocumentBlueprint)
    .where('n.trashed', '=', db.dialect.boolValue(false) as boolean)
    .execute()
  return new DocumentRepository(db).nodes.byKeys(rows.map((row) => String(row.unique_id)))
}

/** Every node of the selection, roots first and parents before children. */
async function selected(
  db: Db,
  options: ExportOptions,
): Promise<Array<{ node: NodeRow; kind: BundleKind }>> {
  const byKind = new Map<string, BundleKind>(
    Object.entries(KINDS).map(([kind, v]) => [v.objectType, kind as BundleKind]),
  )
  const wanted: string[] = [
    ObjectTypes.Document,
    ObjectTypes.Media,
    ObjectTypes.Element,
    ObjectTypes.ElementContainer,
  ]
  if (options.blueprints)
    wanted.push(ObjectTypes.DocumentBlueprint, ObjectTypes.DocumentBlueprintContainer)

  const found = new Map<number, { node: NodeRow; kind: BundleKind }>()
  const nodes = new DocumentRepository(db).nodes
  for (const root of options.roots) {
    const kind = byKind.get(root.objectType ?? '')
    if (kind) found.set(root.id, { node: root, kind })
    if (!options.descendants) continue
    for (const descendant of await nodes.descendants(root, wanted)) {
      const k = byKind.get(descendant.objectType ?? '')
      if (k) found.set(descendant.id, { node: descendant, kind: k })
    }
  }
  // Blueprints are in a tree of their own, so those of the pages' types are asked for by type.
  if (options.blueprints)
    for (const node of await blueprintsOf(db, [...found.values()]))
      found.set(node.id, { node, kind: 'blueprint' })
  // The folders above a Library item or a blueprint come with it, so it has somewhere to land.
  for (const { node, kind } of [...found.values()]) {
    if (!/^(element|blueprint)/.test(kind)) continue
    for (const ancestor of await nodes.ancestors(node.key)) {
      const above = byKind.get(ancestor.objectType ?? '')
      if (isBundleFolder(above)) found.set(ancestor.id, { node: ancestor, kind: above })
    }
  }
  return [...found.values()].sort((a, b) => a.node.level - b.node.level || a.node.id - b.node.id)
}

export async function exportBundle(db: Db, options: ExportOptions): Promise<ExportResult> {
  const chosen = await selected(db, options)

  /**
   * Read at the state the database is at, not at the repository's default.
   *
   * A repository constructed without a `nodeState` runs at the install
   * baseline, and reads are as-of that state — so `visibleStateIdFor` finds no
   * state row at or below it and every value is filtered out. The export then
   * succeeds and carries nothing, which is the worst possible failure. A tool
   * reading content is not a node asserting a deployment; it takes the
   * database's own state.
   */
  const state = await currentSchemaState(db)
  const nodeState = { version: state.version, revision: state.revision }

  const repos = new Map<ContentKind, DocumentRepository>()
  const repoFor = (kind: BundleKind): DocumentRepository => {
    const contentKind = KINDS[kind].contentKind
    const existing = repos.get(contentKind)
    if (existing) return existing
    const repo = new DocumentRepository(db, { kind: contentKind, nodeState })
    repos.set(contentKind, repo)
    return repo
  }

  const nodes = new DocumentRepository(db).nodes
  const keyOfNodeId = new Map<number, string>()
  for (const { node } of chosen) keyOfNodeId.set(node.id, node.key)

  const bundleNodes: BundleNode[] = []
  const blobs: BundleBlob[] = []
  const referenced = new Set<string>()
  const contentTypes = new Map<string, string>()
  const templates = new Set<string>()
  const languages = new Set<string>()
  const counts: Partial<Record<BundleKind, number>> = {}

  for (const { node, kind } of chosen) {
    // The parent travels as a key only when it is in the bundle; otherwise it is
    // an expected dependency, which the destination must already have. The
    // system containers — the tree root and the recycle bins — have real `node`
    // rows with keys of their own, and a node sitting under one has no parent as
    // far as a bundle is concerned.
    const parentKey =
      node.parentId <= 0
        ? null
        : (keyOfNodeId.get(node.parentId) ?? (await nodes.byId(node.parentId))?.key ?? null)
    if (isBundleFolder(kind)) {
      bundleNodes.push(toFolderNode(node, kind, parentKey))
      counts[kind] = (counts[kind] ?? 0) + 1
      continue
    }

    const repo = repoFor(kind)
    // Media is never published, so there is no published snapshot to prefer.
    const published = kind !== 'media' ? await repo.byKeyLive(node.key) : undefined
    const draft =
      published && options.snapshot === 'published' ? undefined : await repo.byKey(node.key)
    const aggregate = draft ?? published
    if (!aggregate) continue
    const live = draft && published && !sameContent(draft, published) ? published : undefined

    const candidates = new Map<DocumentValue, string[]>()
    for (const value of [...aggregate.values, ...(live?.values ?? [])]) {
      const keys = referenceCandidates(value.value)
      if (keys.length > 0) candidates.set(value, keys)
      for (const key of keys) referenced.add(key)
    }

    // A page is drawn by its type's template (stories 498, 505), so it carries none.
    bundleNodes.push(toBundleNode(node, kind, aggregate, () => parentKey, candidates, live))
    counts[kind] = (counts[kind] ?? 0) + 1
    contentTypes.set(aggregate.contentTypeAlias, aggregate.contentTypeKey)
    for (const variant of aggregate.variants) if (variant.culture) languages.add(variant.culture)
    if (kind === 'media' || kind === 'document')
      for (const { key, culture } of blobsOf(
        kind === 'media'
          ? aggregate.values
          : [...aggregate.values, ...(live?.values ?? [])].filter(
              (v) => v.editorAlias === FILE_BODY_EDITOR_ALIAS,
            ),
      ))
        blobs.push({
          key,
          node: node.key,
          ...(culture && kind === 'media' ? { culture } : {}),
          etag: null,
          size: null,
          included: false,
        })
  }

  // The rules each page carries: who may see it, what is scheduled, and the
  // routes it used to answer on.
  const access = new PublicAccessRepository(db)
  const redirects = new RedirectRepository(db)
  const mediaAccess = new MediaAccessRepository(db)
  for (const node of bundleNodes) {
    if (node.kind === 'media') {
      const carried = mediaAccessOf(
        await mediaAccess.byNodeKey(node.key),
        await mediaAccess.itemAccess(node.key),
      )
      if (carried) node.mediaAccess = carried
      continue
    }
    // A blueprint's is kept for the pages made from it (story 1010).
    const entry =
      node.kind === 'document' || node.kind === 'blueprint'
        ? await access.byNodeKey(node.key)
        : undefined
    if (entry)
      node.access = {
        loginNode: entry.loginNodeKey,
        errorNode: entry.errorNodeKey,
        memberGroups: entry.memberGroupNames,
        memberUserNames: entry.memberUserNames,
      }
    if (node.kind !== 'document' && node.kind !== 'element') continue
    const schedule = await repoFor(node.kind).schedules(node.key)
    if (schedule.length > 0)
      node.schedule = schedule.map((s) => ({
        culture: s.culture,
        action: s.action === 'Release' ? ('publish' as const) : ('unpublish' as const),
        date: s.date.toISOString(),
      }))
    if (node.kind !== 'document') continue
    const tracked = (await redirects.byDocument(node.key, { take: 1000 })).items.filter(
      (r) => r.source === 'tracked' && r.matchKind === 'exact',
    )
    if (tracked.length > 0)
      node.redirects = tracked.map((r) => ({
        path: r.pattern,
        root: r.rootKey,
        culture: r.culture,
      }))
  }

  const carried = new Set(bundleNodes.map((n) => n.key))

  // Anything referenced or parented that the bundle does not carry must already
  // exist at the destination. A candidate that resolves to no node here was
  // never a reference — an undashed uuid is indistinguishable from any other 32
  // hex characters — so it is dropped rather than demanded.
  const outside = [...referenced].filter((key) => !carried.has(key))
  const expected: BundleDependency[] = []
  for (const row of await nodes.byKeys(outside)) {
    // A type Crombolo ships — a menu item's, in a menu's blocks — is on every site.
    if (
      (row.objectType === ObjectTypes.DocumentType && isSystemContentType('document', row.key)) ||
      (row.objectType === ObjectTypes.MediaType && isSystemContentType('media', row.key))
    )
      continue
    expected.push({
      key: row.key,
      objectType: row.objectType ?? '',
      name: row.text ?? '',
      why: 'referenced by a value in this bundle',
    })
  }
  for (const node of bundleNodes)
    for (const page of node.access ? [node.access.loginNode, node.access.errorNode] : []) {
      if (carried.has(page) || expected.some((e) => e.key === page)) continue
      const row = await nodes.byKey(page)
      if (row)
        expected.push({
          key: row.key,
          objectType: row.objectType ?? '',
          name: row.text ?? '',
          why: `the sign-in or no-access page of ${node.variants[0]?.name ?? node.key}`,
        })
    }
  for (const node of bundleNodes) {
    if (!node.parent || carried.has(node.parent)) continue
    if (expected.some((e) => e.key === node.parent)) continue
    const row = await nodes.byKey(node.parent)
    if (row)
      expected.push({
        key: row.key,
        objectType: row.objectType ?? '',
        name: row.text ?? '',
        why: `parent of ${node.variants[0]?.name ?? node.key}`,
      })
  }

  return {
    set: {
      manifest: {
        formatVersion: BUNDLE_FORMAT_VERSION,
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        createdBy: options.nodeId,
        // writeBundle recomputes this over the node files it emits.
        integrity: '',
        snapshot: options.snapshot,
        ...(options.snapshot === 'drafts' ? { saysLive: true as const } : {}),
        ...(bundleNodes.some((node) => node.kind === 'element')
          ? { saysLibraryTimes: true as const }
          : {}),
        provenance: {
          siteName: options.siteName,
          schemaVersion: state.version,
          schemaRevision: state.revision,
          schemaHash: state.hash,
        },
        selector: {
          roots: options.roots.map((r) => r.key),
          descendants: options.descendants,
          asGiven: [...options.asGiven],
        },
        counts,
        dependencies: {
          carried: [...carried],
          expected,
          schema: {
            contentTypes: [...contentTypes].map(([alias, key]) => ({ key, alias })),
            components: [...templates],
            languages: [...languages],
          },
        },
        blobs,
      },
      nodes: bundleNodes,
    },
    // Every key, carried or not: a caller that is not carrying them still has
    // to be able to say how many files this bundle expects to find elsewhere.
    blobKeys: [...new Set(blobs.map((b) => b.key))],
  }
}
