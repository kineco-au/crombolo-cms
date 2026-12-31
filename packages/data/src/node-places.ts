/** Where nodes sit in their trees, in Main or as a workspace has moved them. */
import { asOutside, normaliseUuid, ObjectTypes, SystemNodes } from '@crombolo/core'
import type { Db } from './database.ts'
import { inChunks } from './read-ahead.ts'
import { binnedFrom } from './repositories/binned-from.ts'
import { isOfType, NodeRepository, type NodeRow } from './repositories/nodes.ts'
import { placesIn } from './repositories/workspace-places.ts'

/** A node's ancestors' keys then its own, root first, and whether it is in the recycle bin. */
export interface NodePlace {
  chain: string[]
  trashed: boolean
  /** Below a move into what Main has since binned or deleted (story 1247). */
  lost?: true
}

interface Step {
  id: number
  /** Not above it in Main too, so nobody's start there reaches it. */
  outside?: boolean
}

const idsOf = (path: string): number[] =>
  path
    .split(',')
    .map(Number)
    .filter((id) => id > 0)

/**
 * The place of each node, by its id. With a workspace, its waiting moves are followed: of the
 * node, of what is above it, and of what is above where those went. A move into what Main has
 * since binned or deleted leaves it within a start that holds both its places: Main's, and where
 * the workspace had put it (`docs/workspaces.md`). `asMoved` follows such a move like any other.
 */
export async function nodePlaces(
  db: Db,
  rows: readonly NodeRow[],
  workspace?: number,
  { asMoved = false }: { asMoved?: boolean } = {},
): Promise<Map<number, NodePlace>> {
  const nodes = new NodeRepository(db)
  const known = new Map(rows.map((row) => [row.id, row]))
  const read = async (ids: Iterable<number>) => {
    for (const some of inChunks(new Set([...ids].filter((id) => id > 0 && !known.has(id)))))
      for (const row of await nodes.byIds(some)) known.set(row.id, row)
  }
  const moves = new Map<number, number>()
  const asked = new Set<number>()
  const follow = async (from: readonly NodeRow[]) => {
    let next = from.flatMap((row) => idsOf(row.path))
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
  }
  await follow(rows)
  const isGone = (target: number) =>
    target !== SystemNodes.Root && known.get(target)?.trashed !== false
  const lost = new Set<number>()
  const wasIn = new Map<number, number | undefined>()
  if (!asMoved && workspace !== undefined && [...moves.values()].some(isGone)) {
    const places = await placesIn(db, workspace)
    for (const id of moves.keys()) if (places.lost(id)) lost.add(id)
    const binned = () =>
      [...known.values()].flatMap((row) => {
        const [top] = idsOf(row.path)
        return row.trashed && top !== undefined && !wasIn.has(top) ? [top] : []
      })
    for (let tops = lost.size > 0 ? binned() : []; tops.length > 0; tops = binned())
      for (const top of new Set(tops)) {
        await read([top])
        const from = await binnedFrom(db, known.get(top)?.key ?? '')
        const above = from ? await nodes.byKey(from) : undefined
        wasIn.set(top, above?.id)
        if (above) {
          known.set(above.id, above)
          await follow([above])
        }
      }
  }
  /** Where the workspace had it before what it is in was binned. */
  const before = (row: NodeRow, seen: ReadonlySet<number>): number[] => {
    if (seen.has(row.id)) return []
    const ids = idsOf(row.path)
    const at = ids.findLastIndex((id) => moves.has(id) && !seen.has(id))
    const moved = ids[at]
    const above =
      moved === undefined ? row.trashed && wasIn.get(ids[0] as number) : moves.get(moved)
    const target = above ? known.get(above) : undefined
    const next = new Set([...seen, row.id, ...(moved === undefined ? [] : [moved])])
    return [...(target ? before(target, next) : []), ...ids.slice(Math.max(at, 0))]
  }

  const placeOf = (
    row: NodeRow,
    seen: ReadonlySet<number>,
  ): { steps: Step[]; trashed: boolean; lost?: true } => {
    const ids = idsOf(row.path)
    const steps = ids.map((id): Step => ({ id }))
    const at = ids.findLastIndex((id) => moves.has(id))
    const moved = ids[at]
    if (moved === undefined || seen.has(moved)) return { steps, trashed: row.trashed }
    const target = known.get(moves.get(moved) as number)
    if (lost.has(moved)) {
      const inMain = new Set(ids.slice(0, at))
      const above = target ? before(target, new Set([moved])) : []
      return {
        steps: [...above.map((id) => ({ id, outside: !inMain.has(id) })), ...steps.slice(at)],
        trashed: row.trashed,
        lost: true,
      }
    }
    const above = target
      ? placeOf(target, new Set([...seen, moved]))
      : { steps: [], trashed: false }
    return {
      ...above,
      steps: [...above.steps, ...steps.slice(at)],
      trashed: above.trashed || (row.workspaceId === workspace && row.trashed),
    }
  }
  const places = new Map(rows.map((row) => [row.id, placeOf(row, new Set())]))
  await read([...places.values()].flatMap(({ steps }) => steps.map(({ id }) => id)))
  return new Map(
    [...places].map(([id, { steps, trashed, lost }]) => [
      id,
      {
        chain: steps.flatMap((each) => {
          const row = known.get(each.id)
          if (!row) return []
          const key = normaliseUuid(row.key)
          return [each.outside ? asOutside(key) : key]
        }),
        trashed,
        ...(lost ? { lost } : {}),
      },
    ]),
  )
}

/**
 * Every page below one, or item of another tree, with its place: those a workspace moved away are
 * left out, and those it moved in or made there are in, with those whose move is lost, which stand
 * where Main has them.
 */
export async function pagesBelow(
  db: Db,
  key: string,
  workspace?: number,
  objectType: string = ObjectTypes.Document,
): Promise<Array<NodePlace & { key: string; node: NodeRow }>> {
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
    if (node !== top && isOfType(node, objectType, workspace)) found.set(node.id, node)
    for (const row of await nodes.below(node, [objectType], workspace)) found.set(row.id, row)
  }
  found.delete(top.id)
  const rows = [...found.values()]
  const places = await nodePlaces(db, rows, workspace)
  const lost = rows.filter((row) => places.get(row.id)?.lost)
  const inMain = lost.length > 0 ? await nodePlaces(db, lost) : new Map<number, NodePlace>()
  const above = normaliseUuid(key)
  return rows.flatMap((row) => {
    const place = places.get(row.id)
    return place && [place, inMain.get(row.id)].some((at) => at?.chain.includes(above))
      ? [{ ...place, key: normaliseUuid(row.key), node: row }]
      : []
  })
}
