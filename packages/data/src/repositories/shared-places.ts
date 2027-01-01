/** Items that stand at one place in the order below what holds them (story 1146). docs/diagnostics.md, "Checking the content". */
import { normaliseUuid, ObjectTypes, SystemNodes } from '@crombolo/core'
import type { Db } from '../database.ts'
import type { SliceNode } from '../tree-invariants.ts'

const ORDERED: ReadonlySet<string> = new Set([
  ObjectTypes.Document,
  ObjectTypes.Media,
  ObjectTypes.Element,
])

/** One item, by its number in the order of a place. */
export interface Standing {
  id: number
  key: string
  name: string
  objectType: string
  parentId: number
  at: number
}

/** What holds the items, whose tree it is, and the workspace whose order it is. */
export interface OrderedPlace {
  parentId: number
  objectType: string
  workspaceId?: number
}

export interface SharedPlace extends OrderedPlace {
  /** Those at each number that more than one has, as they are shown. */
  groups: Standing[][]
}

const asShown = (a: Standing, b: Standing) => a.at - b.at || a.id - b.id

/** Those that share a number with another, a group for each. Pure. */
export const atOnePlace = (items: readonly Standing[]): Standing[][] =>
  [...Map.groupBy([...items].sort(asShown), ({ at }) => at).values()].filter(
    (group) => group.length > 1,
  )

/** Those that change where each is given a number of its own, from 0, as they are shown. Pure. */
export const numberedAfresh = (
  items: readonly Standing[],
): Array<{ item: Standing; sortOrder: number }> =>
  [...items]
    .sort(asShown)
    .flatMap((item, sortOrder) => (item.at === sortOrder ? [] : [{ item, sortOrder }]))

const NAMED = 3
const listed = (all: readonly string[], more: string) => {
  const names = all.length > NAMED ? [...all.slice(0, NAMED), more] : all
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
}

/** Which items share a place, in words. Pure. */
export function sharedPlaceSaid(groups: ReadonlyArray<ReadonlyArray<{ name: string }>>): string {
  const [first = [], ...rest] = groups.map((group) =>
    listed(
      group.map(({ name }) => `"${name}"`),
      `${group.length - NAMED} more`,
    ),
  )
  const also =
    rest.length > NAMED
      ? ` The same goes for ${rest.length} more places.`
      : rest.map((each) => ` The same goes for ${each}.`).join('')
  return `${first} have the same place in the order, so any of them may come first.${also}`
}

/** The places in Main where one of these shares a number with another. */
export async function placesSharedBy(db: Db, slice: readonly SliceNode[]): Promise<OrderedPlace[]> {
  const ids = slice.flatMap(({ id, objectType }) => (ORDERED.has(objectType) ? [id] : []))
  if (ids.length === 0) return []
  const rows = await db.q
    .selectFrom('node as n')
    .select(['n.parent_id', 'n.node_object_type'])
    .distinct()
    .where('n.id', 'in', ids)
    .where('n.workspace_id', 'is', null)
    // The recycle bin's top level has no order anybody gave.
    .where('n.parent_id', '>=', SystemNodes.Root)
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom('node as other')
          .select('other.id')
          .whereRef('other.parent_id', '=', 'n.parent_id')
          .whereRef('other.node_object_type', '=', 'n.node_object_type')
          .whereRef('other.trashed', '=', 'n.trashed')
          .whereRef('other.sort_order', '=', 'n.sort_order')
          .whereRef('other.id', '!=', 'n.id')
          .where('other.workspace_id', 'is', null),
      ),
    )
    .execute()
  return rows.map((row) => ({
    parentId: Number(row.parent_id),
    objectType: normaliseUuid(String(row.node_object_type)),
  }))
}

/** All that stands in Main's order at a place. */
export async function standingAt(
  db: Db,
  { parentId, objectType }: OrderedPlace,
): Promise<Standing[]> {
  const rows = await db.q
    .selectFrom('node')
    .select(['id', 'unique_id', 'text', 'sort_order'])
    .where('parent_id', '=', parentId)
    .where('node_object_type', '=', objectType)
    .where('workspace_id', 'is', null)
    .execute()
  return rows.map((row) => ({
    id: Number(row.id),
    key: normaliseUuid(String(row.unique_id)),
    name: String(row.text ?? ''),
    objectType,
    parentId,
    at: Number(row.sort_order),
  }))
}

/**
 * The places where an open workspace gives two items one number, which its publish would leave so.
 * One of Main's at a number it gives makes way then, and what it made goes last.
 */
export async function placesSharedInWorkspaces(db: Db): Promise<SharedPlace[]> {
  const rows = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('workspace as w', 'w.id', 'p.workspace_id')
    .innerJoin('node as n', 'n.id', 'p.node_id')
    .select(['p.workspace_id', 'p.kind', 'p.sort_order', 'p.target_parent_id', 'p.base_parent_id'])
    .select(['n.id', 'n.unique_id', 'n.text', 'n.parent_id', 'n.node_object_type'])
    .where('w.state', '=', 'open')
    .where('p.kind', 'in', ['sort', 'move', 'trash', 'delete'])
    .where('n.workspace_id', 'is', null)
    // One in the bin is placed only where the workspace brings it back (story 1298).
    .where((eb) =>
      eb.or([
        eb('n.trashed', '=', db.dialect.boolValue(false) as boolean),
        eb('p.kind', '=', 'move'),
      ]),
    )
    .execute()
  const own = (row: (typeof rows)[number]) => `${row.workspace_id}|${row.id}`
  const [moved, removed] = [new Set<string>(), new Set<string>()]
  for (const row of rows)
    if (row.kind === 'move') moved.add(own(row))
    else if (row.kind !== 'sort') removed.add(own(row))
  const given = rows.flatMap((row): Array<Standing & { workspaceId: number }> => {
    const objectType = normaliseUuid(String(row.node_object_type))
    if (row.sort_order === null || removed.has(own(row)) || !ORDERED.has(objectType)) return []
    const from = Number(row.parent_id)
    if (row.kind === 'sort') {
      if (moved.has(own(row))) return []
      if (row.base_parent_id !== null && Number(row.base_parent_id) !== from) return []
    }
    return [
      {
        id: Number(row.id),
        key: normaliseUuid(String(row.unique_id)),
        name: String(row.text ?? ''),
        objectType,
        parentId: row.kind === 'sort' ? from : Number(row.target_parent_id ?? SystemNodes.Root),
        at: Number(row.sort_order),
        workspaceId: Number(row.workspace_id),
      },
    ]
  })
  return [
    ...Map.groupBy(given, (each) =>
      [each.workspaceId, each.parentId, each.objectType].join('|'),
    ).values(),
  ].flatMap((items) => {
    const groups = atOnePlace(items)
    const [{ parentId, objectType, workspaceId }] = items as [(typeof given)[number]]
    return groups.length > 0 ? [{ parentId, objectType, workspaceId, groups }] : []
  })
}
