/**
 * Story 1021: where a workspace has an item: what it moved, binned and deleted, over where Main has
 * things. The one place that says so. docs/workspaces.md, "Where a workspace has an item".
 */
import type { Db } from '../database.ts'

export interface WorkspacePlace {
  /** What it is in, outermost first, then itself. */
  ids: number[]
  /** In a recycle bin, by itself or with what it is in. */
  binned: boolean
  /** The workspace put it there, or what it is in. */
  binnedHere: boolean
  /** The workspace deleted it, or what it is in. */
  gone: boolean
}

export interface WorkspacePlaces {
  of(node: { path: string }): WorkspacePlace
  /** Each item the workspace itself gave a place, by its node, with where Main has it. */
  given: ReadonlyMap<number, { path: string; to: 'bin' | 'gone' | number }>
}

const idsIn = (path: string) => path.split(',').map(Number)
const isBin = (id: number) => id < -1

/** Where Main has an item, from its path alone. */
export const placeInMain = ({ path }: { path: string }): WorkspacePlace => {
  const ids = idsIn(path)
  return {
    ids: ids.filter((id) => id > 0),
    binned: ids.some(isBin),
    binnedHere: false,
    gone: false,
  }
}

type Given = { path: string } & (
  | { to: 'bin' }
  | { to: 'gone'; at: number }
  | { to: number; into: string }
)

/** Whether binning an item changes nothing: in a workspace, only where it is in the bin by itself. */
export const inBinAlready = (place: WorkspacePlace | undefined, workspace: number | undefined) =>
  place?.binned === true && (workspace === undefined || place.ids.length === 1)

/** Why an item can't go back to where Main has it; undefined where it can. */
export function cannotUndo(places: WorkspacePlaces, node: { id: number; path: string }) {
  if (!places.given.has(node.id) || places.of(node).gone) return undefined
  const { gone, ids } = places.of({ path: node.path.split(',').slice(0, -1).join(',') })
  return gone ? 'deleted' : ids.includes(node.id) ? 'inside' : undefined
}

/** Read from what waits for the publish, the last thing done to each, whichever came first. */
export async function placesIn(db: Db, workspace: number): Promise<WorkspacePlaces> {
  const rows = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('node as n', 'n.id', 'p.node_id')
    .leftJoin('node as t', 't.id', 'p.target_parent_id')
    .select(['p.id', 'p.node_id', 'p.kind', 'p.target_parent_id', 'n.path', 't.path as into'])
    .where('p.workspace_id', '=', workspace)
    .where('p.kind', 'in', ['move', 'trash', 'delete'])
    .orderBy('p.id')
    .execute()
  const given = new Map<number, Given>()
  const moves: Array<{ id: number; node: number }> = []
  for (const row of rows) {
    const [id, node, path] = [Number(row.id), Number(row.node_id), String(row.path)]
    if (given.get(node)?.to === 'gone') continue
    if (row.kind === 'delete') given.set(node, { path, to: 'gone', at: id })
    else if (row.kind === 'trash') given.set(node, { path, to: 'bin' })
    else {
      given.set(node, { path, to: Number(row.target_parent_id), into: String(row.into ?? '') })
      moves.push({ id, node })
    }
  }
  const place = (path: string, seen = new Set<number>()): WorkspacePlace & { goneAt?: number } => {
    const ids = idsIn(path)
    for (let n = ids.length - 1; n >= 0; n--) {
      const id = ids[n] as number
      const own = given.get(id)
      if (!own) continue
      const rest = ids.slice(n)
      if (own.to === 'gone')
        return { ids: rest, binned: false, binnedHere: false, gone: true, goneAt: own.at }
      if (own.to === 'bin') return { ids: rest, binned: true, binnedHere: true, gone: false }
      // Main moved one into the other since: as Main has them.
      if (seen.has(id)) return placeInMain({ path })
      const above = place((own as { into: string }).into, seen.add(id))
      return { ...above, ids: [...above.ids, ...rest] }
    }
    return placeInMain({ path })
  }
  // An earlier release let one be moved into what was deleted before: it stays where it was.
  for (const { id, node } of moves) {
    const own = given.get(node)
    if (own === undefined || typeof own.to !== 'number') continue
    const at = place(own.into).goneAt
    if (at !== undefined && at < id) given.delete(node)
  }
  return { of: ({ path }) => place(path), given }
}
