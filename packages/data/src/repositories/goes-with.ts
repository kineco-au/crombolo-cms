/**
 * Story 913: what goes with an item a workspace deletes or moves to the recycle bin: all that is
 * below it once the workspace is published, at every level, its own moves and new items counted in.
 */
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { inChunks } from '../read-ahead.ts'
import type { WorkspacePending } from './workspaces.ts'

/** Items that go, by key, with all that is below them but `stays`. */
export interface Leaving extends ReadonlySet<string> {
  /** Those below one that goes which are moved out of it. */
  readonly stays?: ReadonlySet<string>
  /** Those that go to the recycle bin, and not for good. */
  readonly bins?: ReadonlySet<string>
}

const ITEMS = [
  ObjectTypes.Document,
  ObjectTypes.WorkspaceDocument,
  ObjectTypes.Media,
  ObjectTypes.WorkspaceMedia,
  ObjectTypes.Element,
  ObjectTypes.WorkspaceElement,
]

/** The nodes below each item that goes, by its node. */
export async function goesWith(
  db: Db,
  workspace: number,
  pending: readonly WorkspacePending[],
): Promise<Map<number, number[]>> {
  const going = pending.filter((p) => p.kind === 'trash' || p.kind === 'delete')
  if (going.length === 0) return new Map()
  const movedTo = new Map<number, number>()
  for (const p of pending)
    if (p.kind === 'move' && p.key !== null && p.targetParentId !== null)
      movedTo.set(p.nodeId, p.targetParentId)
  // One binned by itself stays in the bin by itself (story 1021).
  const alone = new Set(pending.flatMap((p) => (p.kind === 'trash' ? [p.nodeId] : [])))
  const movedIn = Map.groupBy(movedTo.keys(), (id) => movedTo.get(id) as number)
  const below = new Map<number, number[]>()
  let next = going.map((p) => p.nodeId)
  while (next.length > 0) {
    const level = new Set(next.filter((id) => !below.has(id)))
    // One the workspace made anew stands beside Main's under the same key: one item.
    const keys = new Set<string>()
    for (const id of level) below.set(id, [...(movedIn.get(id) ?? [])])
    for (const some of inChunks(level))
      for (const row of await db.q
        .selectFrom('node')
        .select(['id', 'parent_id', 'unique_id'])
        .where('parent_id', 'in', some)
        .where('node_object_type', 'in', ITEMS)
        .where((eb) => eb.or([eb('workspace_id', 'is', null), eb('workspace_id', '=', workspace)]))
        .execute()) {
        const id = Number(row.id)
        const key = normaliseUuid(String(row.unique_id))
        if (movedTo.has(id) || alone.has(id) || keys.has(key)) continue
        keys.add(key)
        below.get(Number(row.parent_id))?.push(id)
      }
    next = [...level].flatMap((id) => below.get(id) ?? [])
  }
  return new Map(
    going.map(({ nodeId }) => {
      const all = new Set<number>()
      const left = [...(below.get(nodeId) ?? [])]
      for (let id = left.pop(); id !== undefined; id = left.pop()) {
        if (id === nodeId || all.has(id)) continue
        all.add(id)
        left.push(...(below.get(id) ?? []))
      }
      return [nodeId, [...all]]
    }),
  )
}

/** The items a workspace's publish deletes or moves to the bin, each move of its own counted. */
export async function leavingIn(
  db: Db,
  workspace: number,
  pending: readonly WorkspacePending[],
  more: readonly string[] = [],
): Promise<Leaving> {
  const below = await goesWith(db, workspace, pending)
  const goes = new Set([...below.keys(), ...[...below.values()].flat()])
  const keys = (of: (p: WorkspacePending) => boolean) =>
    pending.flatMap((p) => (p.key !== null && of(p) ? [p.key] : []))
  return Object.assign(new Set([...keys(({ nodeId }) => goes.has(nodeId)), ...more]), {
    stays: new Set(keys(({ kind, nodeId }) => kind === 'move' && !goes.has(nodeId))),
    bins: new Set(keys(({ kind }) => kind === 'trash')),
  })
}
