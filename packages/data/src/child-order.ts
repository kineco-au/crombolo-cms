/**
 * Whose children a change's order is of, for each tree that has an order of its own (story 947), and
 * where what a workspace made stands among them (story 1012).
 */
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import type { Db } from './database.ts'
import { inChunks } from './read-ahead.ts'
import type { ContentKind } from './repositories/documents.ts'
import { NodeRepository, type NodeRow, SHARED_OBJECT_TYPES } from './repositories/nodes.ts'

/** The kinds whose siblings stand in an order somebody gave. Folders and blueprints are listed by name. */
export type OrderedKind = Extract<ContentKind, 'document' | 'media' | 'element'>

export const isOrdered = (kind: string): kind is OrderedKind =>
  kind === 'document' || kind === 'media' || kind === 'element'

/**
 * What names a parent's children in a change: its key, and at the top level the tree's own object
 * type. Pages' top level is null, as it was before the others had one, so an earlier release
 * finds no such parent and leaves the order alone.
 */
export function orderedUnder(kind: string, parentKey: string | null): string | null {
  if (parentKey) return normaliseUuid(parentKey)
  return kind === 'media' ? ObjectTypes.Media : kind === 'element' ? ObjectTypes.Element : null
}

const HOLDS: Record<string, OrderedKind> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.WorkspaceDocument]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.WorkspaceMedia]: 'media',
  [ObjectTypes.ElementContainer]: 'element',
}

/** The tree an item is ordered in; none for a folder, which is listed by name. */
export const orderedKindOf = (node: Pick<NodeRow, 'objectType'>): OrderedKind | undefined =>
  node.objectType === ObjectTypes.Element || node.objectType === ObjectTypes.WorkspaceElement
    ? 'element'
    : node.objectType === ObjectTypes.ElementContainer
      ? undefined
      : HOLDS[node.objectType ?? '']

/** The tree and parent `orderedUnder` named; none where the parent is not there. */
export async function orderPlace(
  db: Db,
  under: string | null,
): Promise<{ kind: OrderedKind; parentKey: string | null } | undefined> {
  if (under === null) return { kind: 'document', parentKey: null }
  const key = normaliseUuid(under)
  for (const kind of ['media', 'element'] as const)
    if (key === orderedUnder(kind, null)) return { kind, parentKey: null }
  const parent = await new NodeRepository(db).byKey(key)
  const kind = parent && HOLDS[parent.objectType ?? '']
  return kind && { kind, parentKey: key }
}

/** The places a workspace gave Main's items below a parent, by their nodes: not those moved there since. */
async function placesGiven(
  db: Db,
  workspace: number,
  parentId: number,
  objectType: string,
): Promise<Map<number, number>> {
  const rows = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('node as n', 'n.id', 'p.node_id')
    .select(['p.node_id', 'p.sort_order'])
    .where('p.workspace_id', '=', workspace)
    .where('p.kind', '=', 'sort')
    .where('p.sort_order', 'is not', null)
    .where('n.parent_id', '=', parentId)
    .where((eb) =>
      eb.or([eb('p.base_parent_id', 'is', null), eb('p.base_parent_id', '=', parentId)]),
    )
    .where('n.node_object_type', '=', objectType)
    .execute()
  return new Map(rows.map((row) => [Number(row.node_id), Number(row.sort_order)]))
}

/** Main's items below a parent that a workspace is to move elsewhere. */
async function movedAway(
  db: Db,
  workspace: number,
  parentId: number,
  objectType: string,
): Promise<Set<number>> {
  const rows = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('node as n', 'n.id', 'p.node_id')
    .select('p.node_id')
    .where('p.workspace_id', '=', workspace)
    .where('p.kind', '=', 'move')
    .where('n.parent_id', '=', parentId)
    .where('n.node_object_type', '=', objectType)
    .execute()
  return new Set(rows.map((row) => Number(row.node_id)))
}

/**
 * What will be below a parent once a workspace is published, each at the place it gives it: `rows`
 * are those there now. One it moves there with no place of its own goes last, and is left out.
 */
export async function asPlaced(
  db: Db,
  workspace: number,
  parentId: number,
  objectType: string,
  rows: readonly NodeRow[],
): Promise<NodeRow[]> {
  const given = await placesGiven(db, workspace, parentId, objectType)
  const away = await movedAway(db, workspace, parentId, objectType)
  const moves = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('node as n', 'n.id', 'p.node_id')
    .select(['p.node_id', 'p.sort_order'])
    .where('p.workspace_id', '=', workspace)
    .where('p.kind', '=', 'move')
    .where('p.target_parent_id', '=', parentId)
    .where('p.sort_order', 'is not', null)
    .where('n.node_object_type', '=', objectType)
    .execute()
  const into = new Map(moves.map((row) => [Number(row.node_id), Number(row.sort_order)]))
  const coming = await new NodeRepository(db).byIds([...into.keys()])
  return [
    ...rows
      .filter((row) => !away.has(row.id))
      .map((row) => ({ ...row, sortOrder: given.get(row.id) ?? row.sortOrder })),
    ...coming.map((row) => ({ ...row, sortOrder: into.get(row.id) ?? row.sortOrder })),
  ]
}

/**
 * Before what a workspace made joins Main's: each goes after all that is below its parent, in the
 * order they have, but for one the workspace put before some of Main's. One an earlier release made
 * has the place of another, or none was chosen: it goes last too.
 */
export async function placeMade(db: Db, nodeIds: readonly number[]): Promise<void> {
  const nodes = new NodeRepository(db)
  const made: NodeRow[] = []
  for (const ids of inChunks(nodeIds)) made.push(...(await nodes.byIds(ids)))
  for (const beside of Map.groupBy(made, (n) => `${n.parentId}:${n.objectType}`).values()) {
    const { parentId, objectType, workspaceId } = beside[0] as NodeRow
    if (!objectType || !workspaceId) continue
    const shared = SHARED_OBJECT_TYPES[objectType] ?? objectType
    const given = new Set((await placesGiven(db, workspaceId, parentId, shared)).values())
    const last = [...given].reduce((a, b) => Math.max(a, b), -1)
    const [stays, goes] = [[], []] as [NodeRow[], NodeRow[]]
    for (const node of beside.sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id))
      (node.sortOrder < last && !given.has(node.sortOrder) ? stays : goes).push(node)
    let next = Math.max(
      await nodes.nextPlace(parentId, shared),
      last + 1,
      (stays.at(-1)?.sortOrder ?? -1) + 1,
    )
    for (const { id, sortOrder } of goes) {
      if (sortOrder < next)
        await db.q.updateTable('node').set({ sort_order: next }).where('id', '=', id).execute()
      next = Math.max(sortOrder, next) + 1
    }
  }
}

/**
 * An order given in a workspace, with all that is below the parent in it: where one it made is put
 * among Main's, those not named are part of the order too.
 */
export async function allPlaces(
  db: Db,
  workspace: number,
  parentId: number,
  objectType: string,
  sorting: ReadonlyArray<{ key: string; sortOrder: number }>,
): Promise<ReadonlyArray<{ key: string; sortOrder: number }>> {
  const nodes = new NodeRepository(db, { workspace })
  const at = new Map(sorting.map(({ key, sortOrder }) => [normaliseUuid(key), sortOrder]))
  const named: NodeRow[] = []
  for (const keys of inChunks(at.keys())) named.push(...(await nodes.byKeys(keys)))
  if (!named.some((node) => node.workspaceId === workspace)) return sorting
  const { items } = await nodes.children(
    parentId,
    objectType,
    0,
    Number.MAX_SAFE_INTEGER,
    false,
    [],
    workspace,
  )
  const here = new Set(items.map((node) => node.key))
  // One it is to move away has its place where it goes.
  const away = await movedAway(db, workspace, parentId, objectType)
  if (items.every((node) => at.has(node.key)) || [...at.keys()].some((key) => !here.has(key)))
    return sorting
  const given = await placesGiven(db, workspace, parentId, objectType)
  const placeOf = (node: NodeRow) => at.get(node.key) ?? given.get(node.id) ?? node.sortOrder
  return items
    .filter((node) => at.has(node.key) || !away.has(node.id))
    .sort((a, b) => placeOf(a) - placeOf(b) || a.id - b.id)
    .map(({ key }, sortOrder) => ({ key, sortOrder }))
}

/**
 * `items` with those going back, `at` their numbers, each at its own among the rest: what has taken
 * that number since comes after it (story 1059). Undefined where nothing has. Pure.
 */
export function givingWay<T extends { key: string; sortOrder: number }>(
  items: readonly T[],
  at: ReadonlyMap<string, number>,
): Array<{ item: T; sortOrder: number }> | undefined {
  const back = (item: T) => at.has(normaliseUuid(item.key))
  const taken = new Set(at.values())
  if (!items.some((item) => !back(item) && taken.has(item.sortOrder))) return undefined
  const place = (item: T) => at.get(normaliseUuid(item.key)) ?? item.sortOrder
  let last = Number.NEGATIVE_INFINITY
  return [...items]
    .sort((a, b) => place(a) - place(b) || Number(back(b)) - Number(back(a)))
    .map((item) => {
      last = Math.max(place(item), last + 1)
      return { item, sortOrder: last }
    })
}
