/**
 * Whose children a change's order is of, for each tree that has an order of its own (story 947), and
 * where what a workspace made stands among them (story 1012).
 */
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import type { Db } from './database.ts'
import { DbDate } from './dialect.ts'
import { orderWithMovedIn } from './order-with-moved-in.ts'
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

/** Of Main's items, those a workspace moves below a parent, or brings back there from the recycle bin. */
export async function movedInto(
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
    .where('p.target_parent_id', '=', parentId)
    .where('n.node_object_type', '=', objectType)
    .execute()
  return new Set(rows.map((row) => Number(row.node_id)))
}

/** An order given in a workspace where it moves something there: all that will be below the parent. */
export async function placesWithMovedIn(
  db: Db,
  workspace: number,
  parentId: number,
  objectType: string,
  sorting: ReadonlyArray<{ key: string; sortOrder: number }>,
): Promise<ReadonlyArray<{ key: string; sortOrder: number }>> {
  const nodes = new NodeRepository(db, { workspace })
  const { items } = await nodes.children(
    parentId,
    objectType,
    0,
    Number.MAX_SAFE_INTEGER,
    false,
    [],
    workspace,
  )
  const below = await leftBelow(db, workspace, parentId, objectType, items)
  return orderWithMovedIn(
    below.map(({ node, as, at }) => ({ key: node.key, moved: as === 'moved', at })),
    new Map(sorting.map(({ key, sortOrder }) => [normaliseUuid(key), sortOrder])),
  )
}

/**
 * `items` with those going back, `at` their numbers, each at its own among the rest: what has taken
 * that number since comes after it (story 1059), and of two going back to one number, the later as
 * they are listed (story 1301). Undefined where nothing has. Pure.
 */
export function givingWay<T extends { key: string; sortOrder: number }>(
  items: readonly T[],
  at: ReadonlyMap<string, number>,
): Array<{ item: T; sortOrder: number }> | undefined {
  const back = (item: T) => at.has(normaliseUuid(item.key))
  const place = (item: T) => at.get(normaliseUuid(item.key)) ?? item.sortOrder
  const returning = items.filter(back).map(place)
  const taken = new Set(at.values())
  if (
    new Set(returning).size === returning.length &&
    !items.some((item) => !back(item) && taken.has(item.sortOrder))
  )
    return undefined
  let last = Number.NEGATIVE_INFINITY
  return [...items]
    .sort((a, b) => place(a) - place(b) || Number(back(b)) - Number(back(a)))
    .map((item) => {
      last = Math.max(place(item), last + 1)
      return { item, sortOrder: last }
    })
}

/** One below a parent: where a workspace orders, moves or made it, or where Main has it. */
export interface Placed {
  node: NodeRow
  as: 'main' | 'ordered' | 'moved' | 'made'
  at: number
}
const isMains = ({ as }: Placed) => as === 'main' || as === 'ordered'

/** What goes after all the rest at a publish, as `placeMade` has it. */
function goesLast(items: readonly Placed[]): (item: Placed) => boolean {
  const given = new Set(items.flatMap(({ as, at }) => (as === 'ordered' ? [at] : [])))
  const last = [...given].reduce((a, b) => Math.max(a, b), -1)
  return ({ as, at }) => as === 'made' && (at >= last || given.has(at))
}

/** What will be below a parent, `rows` those there now, each with who places it. */
async function standingBelow(
  db: Db,
  workspace: number,
  parentId: number,
  objectType: string,
  rows: readonly NodeRow[],
): Promise<Placed[]> {
  const own = new Map(rows.map((row) => [row.id, row]))
  const given = await placesGiven(db, workspace, parentId, objectType)
  const away = await movedAway(db, workspace, parentId, objectType)
  return (await asPlaced(db, workspace, parentId, objectType, rows)).map((row): Placed => {
    const as =
      row.workspaceId === workspace
        ? 'made'
        : row.parentId !== parentId || away.has(row.id)
          ? 'moved'
          : given.has(row.id)
            ? 'ordered'
            : 'main'
    return { node: own.get(row.id) ?? row, as, at: row.sortOrder }
  })
}

/** One below a parent as a workspace leaves it: with no number where it is moved there to go last. */
export type LeftBelow = Omit<Placed, 'at'> & { at: number | null }

/** All that will be below a parent once a workspace is published, in that order; `rows` are those there now. */
export async function leftBelow(
  db: Db,
  workspace: number,
  parentId: number,
  objectType: string,
  rows: readonly NodeRow[],
): Promise<LeftBelow[]> {
  const placed = oncePublished(await standingBelow(db, workspace, parentId, objectType, rows))
  const last = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('node as n', 'n.id', 'p.node_id')
    .select('p.node_id')
    .where('p.workspace_id', '=', workspace)
    .where('p.kind', '=', 'move')
    .where('p.target_parent_id', '=', parentId)
    .where('p.sort_order', 'is', null)
    .where('n.node_object_type', '=', objectType)
    .orderBy('p.id')
    .execute()
  const ids = last.map((row) => Number(row.node_id))
  const byId = new Map((await new NodeRepository(db).byIds(ids)).map((node) => [node.id, node]))
  return [
    ...placed,
    ...ids.flatMap((id): LeftBelow[] => {
      const node = byId.get(id)
      return node ? [{ node, as: 'moved', at: null }] : []
    }),
  ].sort((a, b) => a.node.treeGroup - b.node.treeGroup)
}

/** The order a publish leaves these in: `placeMade`, then `givingWay`. */
function oncePublished(items: readonly Placed[]): Placed[] {
  const last = goesLast(items)
  return [...items].sort(
    (a, b) =>
      a.node.treeGroup - b.node.treeGroup ||
      Number(last(a)) - Number(last(b)) ||
      a.at - b.at ||
      Number(a.as === 'main') - Number(b.as === 'main') ||
      a.node.id - b.node.id,
  )
}

/**
 * All below a parent with one of Main's back among them, which a workspace no longer places: as many
 * of Main's come before it as do in Main (`mains`, in order), and the rest stay in the workspace's
 * order. Each is given a number only where it needs one. Pure.
 */
export function backAmong(
  node: NodeRow,
  others: readonly Placed[],
  mains: readonly number[],
): Placed[] {
  const place = mains.indexOf(node.id)
  const before = new Set(mains.slice(0, place))
  const rest = oncePublished(others)
  const last = goesLast(others)
  // Media folders are listed before the files beside them.
  const beside = ({ node: each }: Placed) => each.treeGroup === node.treeGroup
  let left = rest.filter((i) => isMains(i) && beside(i) && before.has(i.node.id)).length
  let index = rest.filter((item) => item.node.treeGroup < node.treeGroup).length
  for (; left > 0; index++) if (isMains(rest[index] as Placed)) left--
  // What the workspace put first there stays first.
  for (let next = rest[index]; next && beside(next) && !isMains(next); next = rest[++index])
    if (last(next) || next.at > place) break
  const back: Placed = { node, as: 'main', at: node.sortOrder }
  const order = rest.toSpliced(index, 0, back)

  const numbered = (items: readonly Placed[], from: number, all = false) => {
    let next = from
    return items.map((item): Placed => {
      if (item.as === 'main' && !all) return item
      return { ...item, as: item.as === 'main' ? 'ordered' : item.as, at: next++ }
    })
  }
  const [ahead, behind] = [order.slice(0, index), order.slice(index + 1)]
  const hasRoom = ahead.filter(({ as }) => as !== 'main').length <= node.sortOrder
  const ways: Placed[][] = [
    order.map((item) =>
      isMains(item) ? { ...item, as: 'main', at: item.node.sortOrder } : { ...item },
    ),
    ...(hasRoom ? [[...numbered(ahead, 0), back, ...numbered(behind, node.sortOrder + 1)]] : []),
    numbered([...ahead, { ...back, as: 'ordered' }, ...behind], 0),
  ]
  return madeAfter(
    ways.find((way) => oncePublished(way).every((item, n) => item.node === order[n]?.node)) ??
      numbered(order, 0, true),
  )
}

/** What goes last has a number past those before it, so the workspace lists it where its publish puts it. Pure. */
function madeAfter(order: readonly Placed[]): Placed[] {
  const goes = goesLast(order)
  let last = -1
  return order.map((item) => {
    const at = goes(item) ? Math.max(item.at, last + 1) : item.at
    last = Math.max(last, at)
    return at === item.at ? item : { ...item, at }
  })
}

/**
 * Story 1159: once a workspace no longer places one of Main's items, which is undone there or
 * written over by a copy, puts it among what the workspace has in an order of its own.
 * docs/workspaces.md, "Putting one change back".
 */
export async function putBackInOrder(db: Db, workspace: number, nodeId: number): Promise<void> {
  const nodes = new NodeRepository(db)
  const node = await nodes.byId(nodeId)
  if (!node?.objectType || node.trashed || node.workspaceId !== null) return
  const { parentId, objectType } = node
  const given = await placesGiven(db, workspace, parentId, objectType)
  if (given.size === 0 || given.has(nodeId)) return
  const below = async (repo: NodeRepository, of?: number) =>
    (await repo.children(parentId, objectType, 0, Number.MAX_SAFE_INTEGER, false, [], of)).items
  const mains = (await below(nodes)).sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)
  const rows = (await below(new NodeRepository(db, { workspace }), workspace)).filter(
    (row) => row.id !== nodeId,
  )
  const others = await standingBelow(db, workspace, parentId, objectType, rows)
  const order = backAmong(
    node,
    others,
    mains.map((row) => row.id),
  )

  const waiting = (kind: 'sort' | 'move', id: number) =>
    db.q
      .updateTable('workspace_pending')
      .where('workspace_id', '=', workspace)
      .where('kind', '=', kind)
      .where('node_id', '=', id)
  if (!order.some(({ as }) => as === 'ordered'))
    for (const some of inChunks(given.keys()))
      await db.q
        .deleteFrom('workspace_pending')
        .where('workspace_id', '=', workspace)
        .where('kind', '=', 'sort')
        .where('node_id', 'in', some)
        .execute()
  const was = new Map(others.map((item) => [item.node.id, item]))
  for (const { node: item, as, at } of order) {
    const { as: wasAs, at: wasAt } = was.get(item.id) ?? { as: 'main', at: item.sortOrder }
    if (as === 'main' || (as === wasAs && at === wasAt)) continue
    if (as === 'made')
      await db.q.updateTable('node').set({ sort_order: at }).where('id', '=', item.id).execute()
    else if (as === 'moved') await waiting('move', item.id).set({ sort_order: at }).execute()
    else if (wasAs === 'ordered') await waiting('sort', item.id).set({ sort_order: at }).execute()
    else
      await db.q
        .insertInto('workspace_pending')
        .values({
          workspace_id: workspace,
          node_id: item.id,
          kind: 'sort',
          target_parent_id: null,
          sort_order: at,
          user_id: null,
          recorded_at: DbDate.toDb(new Date()),
          base_parent_id: parentId,
          base_sort_order: item.sortOrder,
          base_event_id: (await headOf(db, item.id)) ?? null,
          name: item.text,
        })
        .execute()
  }
}

/** The latest version Main has of an item. */
async function headOf(db: Db, nodeId: number): Promise<number | undefined> {
  const row = await db.q
    .selectFrom('content_version as v')
    .innerJoin('document_version as dv', 'dv.id', 'v.id')
    .select('v.id')
    .where('v.node_id', '=', nodeId)
    .where('v.workspace_id', 'is', null)
    .orderBy('v.id', 'desc')
    .limit(1)
    .executeTakeFirst()
  return row && Number(row.id)
}
