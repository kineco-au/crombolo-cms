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
  })
}

/**
 * Story 1026: what waits for a publish, with each item it moves to the bin whose type it deletes
 * deleted for good instead, once all else is done: the bin keeps nothing of a type that is gone.
 */
export async function goneWithTypes(
  db: Db,
  workspace: number,
  pending: readonly WorkspacePending[],
): Promise<WorkspacePending[]> {
  const retired = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as n', (join) =>
      join.on((eb) =>
        eb.or([
          eb('n.id', '=', eb.ref('ct.node_id')),
          eb('n.unique_id', '=', eb.ref('ct.origin_key')),
        ]),
      ),
    )
    .select('n.id')
    .where('ct.workspace_id', '=', workspace)
    .where('ct.retired_at', 'is not', null)
    .execute()
  if (retired.length === 0) return [...pending]
  const below = await goesWith(db, workspace, pending)
  const found = new Map<number, { key: string; name: string; path: string }>()
  for (const some of inChunks(new Set([...below.keys(), ...[...below.values()].flat()])))
    for (const row of await db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .select(['n.id', 'n.unique_id', 'n.text', 'n.path'])
      .where('n.id', 'in', some)
      .where(
        'c.content_type_id',
        'in',
        retired.map(({ id }) => Number(id)),
      )
      .execute())
      found.set(Number(row.id), {
        key: normaliseUuid(String(row.unique_id)),
        name: String(row.text ?? ''),
        path: String(row.path),
      })
  const deleted = new Set(pending.flatMap((p) => (p.kind === 'delete' ? [p.nodeId] : [])))
  const gone: WorkspacePending[] = []
  for (const [nodeId, { key, name, path }] of found) {
    const asked = pending.find((p) => p.nodeId === nodeId && p.kind === 'trash')
    const above = path.split(',').map(Number)
    if (deleted.has(nodeId)) continue
    // One below another of them goes with it.
    if (!asked && above.some((id) => id !== nodeId && (found.has(id) || deleted.has(id)))) continue
    gone.push({
      key,
      nodeId,
      name,
      targetParentId: null,
      sortOrder: null,
      baseParentId: null,
      baseSortOrder: null,
      baseEventId: null,
      ...asked,
      kind: 'delete',
      typeGone: true,
    })
  }
  const instead = new Set(gone.map(({ nodeId }) => nodeId))
  return [...pending.filter((p) => p.kind !== 'trash' || !instead.has(p.nodeId)), ...gone]
}
