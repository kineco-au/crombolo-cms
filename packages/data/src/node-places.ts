/** Where nodes sit in their trees, in Main or as a workspace has moved them. */
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import type { Db } from './database.ts'
import { inChunks } from './read-ahead.ts'
import { isOfType, NodeRepository, type NodeRow } from './repositories/nodes.ts'

/** A node's ancestors' keys then its own, root first, and whether it is in the recycle bin. */
export interface NodePlace {
  chain: string[]
  trashed: boolean
}

const idsOf = (path: string): number[] =>
  path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)

/**
 * The place of each node, by its id. With a workspace, its waiting moves are followed: of the
 * node, of what is above it, and of what is above where those went.
 */
export async function nodePlaces(
  db: Db,
  rows: readonly NodeRow[],
  workspace?: number,
): Promise<Map<number, NodePlace>> {
  const nodes = new NodeRepository(db)
  const known = new Map(rows.map((row) => [row.id, row]))
  const read = async (ids: Iterable<number>) => {
    for (const some of inChunks(new Set([...ids].filter((id) => id > 0 && !known.has(id)))))
      for (const row of await nodes.byIds(some)) known.set(row.id, row)
  }
  const moves = new Map<number, number>()
  const asked = new Set<number>()
  let next = rows.flatMap((row) => idsOf(row.path))
  while (workspace !== undefined && next.length > 0) {
    const ids = next.filter((id) => !asked.has(id))
    for (const id of ids) asked.add(id)
    const targets: number[] = []
    for (const some of inChunks(new Set(ids)))
      for (const row of await db.q
        .selectFrom('workspace_pending')
        .select(['node_id', 'target_parent_id'])
        .where('workspace_id', '=', workspace)
        .where('kind', '=', 'move')
        .where('node_id', 'in', some)
        .execute()) {
        const target = Number(row.target_parent_id)
        moves.set(Number(row.node_id), target)
        targets.push(target)
      }
    await read(targets)
    next = targets.flatMap((id) => idsOf(known.get(id)?.path ?? ''))
  }

  const placeOf = (
    row: NodeRow,
    seen: ReadonlySet<number>,
  ): { ids: number[]; trashed: boolean } => {
    const ids = idsOf(row.path)
    const at = ids.findLastIndex((id) => moves.has(id))
    const moved = ids[at]
    if (moved === undefined || seen.has(moved)) return { ids, trashed: row.trashed }
    const target = known.get(moves.get(moved) as number)
    const above = target ? placeOf(target, new Set([...seen, moved])) : { ids: [], trashed: false }
    return {
      ids: [...above.ids, ...ids.slice(at)],
      trashed: above.trashed || (row.workspaceId === workspace && row.trashed),
    }
  }
  const places = new Map(rows.map((row) => [row.id, placeOf(row, new Set())]))
  await read([...places.values()].flatMap(({ ids }) => ids))
  return new Map(
    [...places].map(([id, { ids, trashed }]) => [
      id,
      {
        chain: ids.flatMap((each) => {
          const row = known.get(each)
          return row ? [normaliseUuid(row.key)] : []
        }),
        trashed,
      },
    ]),
  )
}

/**
 * Every page below one, with its place: those a workspace moved away are left out, and those it
 * moved in or made there are in.
 */
export async function pagesBelow(
  db: Db,
  key: string,
  workspace?: number,
): Promise<Array<NodePlace & { key: string }>> {
  const nodes = new NodeRepository(db, { workspace })
  const top = await nodes.byKey(key)
  if (!top) return []
  const under = [top]
  if (workspace !== undefined) {
    const moved = await db.q
      .selectFrom('workspace_pending')
      .select('node_id')
      .where('workspace_id', '=', workspace)
      .where('kind', '=', 'move')
      .execute()
    for (const some of inChunks(new Set(moved.map((row) => Number(row.node_id)))))
      under.push(...(await nodes.byIds(some)))
  }
  const found = new Map<number, NodeRow>()
  for (const node of under) {
    if (node !== top && isOfType(node, ObjectTypes.Document, workspace)) found.set(node.id, node)
    for (const row of await nodes.below(node, [ObjectTypes.Document], workspace))
      found.set(row.id, row)
  }
  found.delete(top.id)
  const rows = [...found.values()]
  const places = await nodePlaces(db, rows, workspace)
  const above = normaliseUuid(key)
  return rows.flatMap((row) => {
    const place = places.get(row.id)
    return place?.chain.includes(above) ? [{ ...place, key: normaliseUuid(row.key) }] : []
  })
}
