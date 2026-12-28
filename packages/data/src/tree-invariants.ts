/**
 * What must hold of the content trees after any mix of concurrent writes: the
 * check is a pure function over rows, and `loadTreeSnapshot` reads those rows.
 */
import { ObjectTypes, SystemNodes } from '@crombolo/core'
import type { Db } from './database.ts'
import { fromDbBool } from './dialect.ts'

export interface TreeNode {
  id: number
  parentId: number
  level: number
  path: string
  sortOrder: number
  trashed: boolean
  objectType: string
}

export interface TreeDocument {
  nodeId: number
  published: boolean
}

export interface TreeVersion {
  id: number
  nodeId: number
  current: boolean
  published: boolean
}

export interface TreeSnapshot {
  nodes: readonly TreeNode[]
  /** Rows of `document`, which media and members share with documents. */
  documents: readonly TreeDocument[]
  versions: readonly TreeVersion[]
  /** Node ids with a `content` row. */
  contentNodeIds: readonly number[]
}

export type TreeRule =
  | 'orphan'
  | 'wrong-parent'
  | 'path'
  | 'level'
  | 'trashed'
  | 'sort-order'
  | 'current-version'
  | 'published-version'
  | 'published-trashed'
  | 'content-row'

export interface TreeViolation {
  nodeId: number
  rule: TreeRule
  detail: string
}

export const TREE_OBJECT_TYPES: readonly string[] = [ObjectTypes.Document, ObjectTypes.Media]

/** A node as a long read takes it: enough to tell which of a slice to read more of. */
export interface SliceNode {
  id: number
  objectType: string
  trashed: boolean
}

const sliceNodes = async (
  db: Db,
  given: { ids: readonly number[] } | { after: number; size: number },
): Promise<SliceNode[]> => {
  const rows = await db.q
    .selectFrom('node')
    .select(['id', 'node_object_type', 'trashed'])
    .$if('ids' in given, (q) => q.where('id', 'in', 'ids' in given ? [...given.ids] : []))
    .$if('after' in given, (q) =>
      'after' in given ? q.where('id', '>', given.after).orderBy('id').limit(given.size) : q,
    )
    .execute()
  return rows.map((row) => ({
    id: Number(row.id),
    objectType: String(row.node_object_type).toLowerCase(),
    trashed: fromDbBool(row.trashed),
  }))
}

export const nodesByIds = (db: Db, ids: readonly number[]) => sliceNodes(db, { ids })

/**
 * Every node, a slice at a time. Asked for by id and nothing else: with a type or `trashed` beside
 * it SQLite takes that index and sorts the whole tree again for each slice.
 */
export async function* nodeSlices(db: Db, size = 200): AsyncGenerator<SliceNode[]> {
  for (let after = 0; ; ) {
    const slice = await sliceNodes(db, { after, size })
    if (slice.length === 0) return
    yield slice
    after = slice.at(-1)?.id as number
  }
}

/** What may hold each kind, beside the top of its tree and its recycle bin; any other kind is not asked about. */
const HOLDERS: Readonly<Record<string, readonly string[]>> = {
  [ObjectTypes.Document]: [ObjectTypes.Document],
  [ObjectTypes.WorkspaceDocument]: [ObjectTypes.Document, ObjectTypes.WorkspaceDocument],
  [ObjectTypes.Media]: [ObjectTypes.Media],
  [ObjectTypes.WorkspaceMedia]: [ObjectTypes.Media, ObjectTypes.WorkspaceMedia],
  [ObjectTypes.Element]: [ObjectTypes.ElementContainer],
  [ObjectTypes.WorkspaceElement]: [ObjectTypes.ElementContainer],
  [ObjectTypes.ElementContainer]: [ObjectTypes.ElementContainer],
}

/** A Library folder has a place and nothing else, and what a workspace made has its own versions. */
const HOLDS_CONTENT: ReadonlySet<string> = new Set([
  ObjectTypes.Document,
  ObjectTypes.Media,
  ObjectTypes.Element,
])

const RECYCLE_BINS: ReadonlySet<number> = new Set([
  SystemNodes.ContentRecycleBin,
  SystemNodes.MediaRecycleBin,
  SystemNodes.ElementRecycleBin,
])

/** Every broken rule in the trees of `objectTypes`; empty when they are consistent. */
export function checkTreeInvariants(
  snapshot: TreeSnapshot,
  objectTypes: readonly string[] = TREE_OBJECT_TYPES,
  /** The nodes to check, where the snapshot also has what is above them. */
  only?: ReadonlySet<number>,
): TreeViolation[] {
  const checked = new Set(objectTypes)
  const byId = new Map(snapshot.nodes.map((node) => [node.id, node]))
  const documents = new Map(snapshot.documents.map((doc) => [doc.nodeId, doc]))
  const content = new Set(snapshot.contentNodeIds)
  const versions = new Map<number, TreeVersion[]>()
  for (const version of snapshot.versions) {
    const list = versions.get(version.nodeId)
    if (list) list.push(version)
    else versions.set(version.nodeId, [version])
  }
  const violations: TreeViolation[] = []
  const fail = (nodeId: number, rule: TreeRule, detail: string) =>
    violations.push({ nodeId, rule, detail })
  const siblings = new Map<string, number>()

  for (const node of snapshot.nodes) {
    if (!checked.has(node.objectType) || (only && !only.has(node.id))) continue
    const parent = byId.get(node.parentId)
    if (!parent) {
      fail(node.id, 'orphan', `parent ${node.parentId} does not exist`)
      continue
    }
    const inBin = RECYCLE_BINS.has(parent.id)
    const holders = HOLDERS[node.objectType]
    if (holders && parent.id > 0 && !holders.includes(parent.objectType))
      fail(node.id, 'wrong-parent', `under ${parent.id}, which holds nothing of its kind`)
    const expected = `${parent.path},${node.id}`
    if (node.path !== expected) fail(node.id, 'path', `path ${node.path}, expected ${expected}`)
    if (node.level !== parent.level + 1)
      fail(node.id, 'level', `level ${node.level}, expected ${parent.level + 1}`)
    if ((inBin || parent.trashed) && !node.trashed)
      fail(node.id, 'trashed', 'under the recycle bin but not trashed')
    if (node.trashed && !inBin && !parent.trashed)
      fail(node.id, 'trashed', 'trashed but its parent is not')

    const slot = `${node.parentId}|${node.objectType}|${node.sortOrder}`
    const holder = siblings.get(slot)
    if (holder !== undefined)
      fail(node.id, 'sort-order', `shares sort order ${node.sortOrder} with ${holder}`)
    else siblings.set(slot, node.id)

    if (!HOLDS_CONTENT.has(node.objectType)) continue
    const doc = documents.get(node.id)
    if (!doc || !content.has(node.id)) {
      fail(node.id, 'content-row', doc ? 'no content row' : 'no document row')
      continue
    }
    const own = versions.get(node.id) ?? []
    const current = own.filter((v) => v.current).length
    if (own.length > 0 && current !== 1)
      fail(node.id, 'current-version', `${current} current versions`)
    if (doc.published) {
      const published = own.filter((v) => v.published).length
      if (published !== 1) fail(node.id, 'published-version', `${published} published versions`)
      if (node.trashed) fail(node.id, 'published-trashed', 'published while trashed')
    }
  }
  return violations
}

/** The rows `checkTreeInvariants` reads, for the trees of `objectTypes`: Main's versions alone. */
export async function loadTreeSnapshot(
  db: Db,
  objectTypes: readonly string[] = TREE_OBJECT_TYPES,
  /** These nodes and what holds each; everything without it. */
  ids?: readonly number[],
): Promise<TreeSnapshot> {
  const scoped = () =>
    db.q
      .selectFrom('node')
      .select('id')
      .where('node_object_type', 'in', [...objectTypes])
  const of =
    <T extends string>(column: T) =>
    // biome-ignore lint/suspicious/noExplicitAny: the builder of whichever query has the column
    (eb: any) =>
      eb(column, 'in', ids ? [...ids] : scoped())
  const above = () =>
    db.q
      .selectFrom('node')
      .select('parent_id')
      .where('id', 'in', [...(ids ?? [])])
  const [nodes, documents, versions, content] = await Promise.all([
    db.q
      .selectFrom('node')
      .select(['id', 'parent_id', 'level', 'path', 'sort_order', 'trashed', 'node_object_type'])
      .$if(ids !== undefined, (q) =>
        q.where((eb) => eb.or([eb('id', 'in', [...(ids ?? [])]), eb('id', 'in', above())])),
      )
      .execute(),
    db.q.selectFrom('document').select(['node_id', 'published']).where(of('node_id')).execute(),
    db.q
      .selectFrom('content_version as cv')
      .leftJoin('document_version as dv', 'dv.id', 'cv.id')
      .select(['cv.id', 'cv.node_id', 'cv.current', 'dv.published'])
      .where(of('cv.node_id'))
      .where('cv.workspace_id', 'is', null)
      .execute(),
    db.q.selectFrom('content').select('node_id').where(of('node_id')).execute(),
  ])
  return {
    nodes: nodes.map((row) => ({
      id: Number(row.id),
      parentId: Number(row.parent_id),
      level: Number(row.level),
      path: String(row.path),
      sortOrder: Number(row.sort_order),
      trashed: fromDbBool(row.trashed),
      objectType: String(row.node_object_type).toLowerCase(),
    })),
    documents: documents.map((row) => ({
      nodeId: Number(row.node_id),
      published: fromDbBool(row.published),
    })),
    versions: versions.map((row) => ({
      id: Number(row.id),
      nodeId: Number(row.node_id),
      current: fromDbBool(row.current),
      published: fromDbBool(row.published),
    })),
    contentNodeIds: content.map((row) => Number(row.node_id)),
  }
}
