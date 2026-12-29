/**
 * Story 1021: what a workspace made in something Main then bins or deletes. It goes to the top of
 * the tree, marked `orphaned`, where it can be moved, deleted or, back in its place, published.
 * docs/workspaces.md, "Where a workspace has an item".
 */
import { SystemNodes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { placesIn, type WorkspacePlaces } from './workspace-places.ts'

type Branch = Pick<NodeRow, 'id' | 'path'>

interface Made {
  id: number
  parentId: number
  path: string
  sortOrder: number
  workspace: number
}

/** The topmost items any workspace made below a branch of Main's, or directly in some of its items. */
async function madeIn(db: Db, among: Branch | { ids: readonly number[] }): Promise<Made[]> {
  const read = (some: readonly number[] | undefined) =>
    db.q
      .selectFrom('node')
      .select(['id', 'parent_id', 'path', 'sort_order', 'workspace_id'])
      .where('workspace_id', 'is not', null)
      .where((eb) =>
        some ? eb('parent_id', 'in', [...some]) : eb('path', 'like', `${(among as Branch).path},%`),
      )
      .orderBy('level')
      .orderBy('id')
      .execute()
  const rows = []
  if ('ids' in among) for (const some of inChunks(among.ids)) rows.push(...(await read(some)))
  else rows.push(...(await read(undefined)))
  const own = new Set('ids' in among ? among.ids : [])
  const all = new Set(rows.map((row) => Number(row.id)))
  return rows.flatMap((row) => {
    const [id, parentId] = [Number(row.id), Number(row.parent_id)]
    if (own.has(id) || all.has(parentId)) return []
    return [
      {
        id,
        parentId,
        path: String(row.path),
        sortOrder: Number(row.sort_order),
        workspace: Number(row.workspace_id),
      },
    ]
  })
}

/** Marks an item, and all below it, as in the recycle bin or out of it. */
export async function markTrashed(db: Db, id: number, is: boolean): Promise<void> {
  const node = await new NodeRepository(db).byId(id)
  if (!node) return
  await db.q
    .updateTable('node')
    .set({ trashed: db.dialect.boolValue(is) as boolean })
    .where((eb) => eb.or([eb('id', '=', node.id), eb('path', 'like', `${node.path},%`)]))
    .execute()
}

async function toTheTop(db: Db, made: Made, was: number | null): Promise<void> {
  await new NodeRepository(db).move(made.id, SystemNodes.Root)
  await markTrashed(db, made.id, false)
  await db.q
    .deleteFrom('workspace_pending')
    .where('workspace_id', '=', made.workspace)
    .where('node_id', '=', made.id)
    .where('kind', '=', 'orphaned')
    .execute()
  await db.q
    .insertInto('workspace_pending')
    .values({
      workspace_id: made.workspace,
      node_id: made.id,
      kind: 'orphaned',
      target_parent_id: was,
      sort_order: made.sortOrder,
      user_id: null,
      recorded_at: DbDate.toDb(new Date()),
    })
    .execute()
}

const placesOf = (db: Db) => {
  const read = new Map<number, Promise<WorkspacePlaces>>()
  return (workspace: number) => {
    const places = read.get(workspace) ?? placesIn(db, workspace)
    read.set(workspace, places)
    return places
  }
}

/**
 * Once Main has binned a branch: what a workspace made in it that it hasn't moved out itself goes
 * to the top, and remembers what it was in.
 */
export async function keepFromBin(db: Db, branch: Pick<NodeRow, 'id'>): Promise<void> {
  const now = await new NodeRepository(db).byId(branch.id)
  if (!now) return
  const places = placesOf(db)
  for (const made of await madeIn(db, now)) {
    const { binned, binnedHere, gone } = (await places(made.workspace)).of(made)
    // What the workspace bins itself takes along what it made there.
    if (gone || binnedHere) continue
    if (binned) await toTheTop(db, made, made.parentId)
    else await markTrashed(db, made.id, false)
  }
}

/** Once Main has taken a branch out of the bin: what was made in it is in it again. */
export async function putBackMade(db: Db, branch: Pick<NodeRow, 'id'>): Promise<void> {
  const nodes = new NodeRepository(db)
  const now = await nodes.byId(branch.id)
  if (!now) return
  const lost = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('node as was', 'was.id', 'p.target_parent_id')
    .select(['p.id', 'p.workspace_id', 'p.node_id', 'p.sort_order', 'was.id as into', 'was.path'])
    .where('p.kind', '=', 'orphaned')
    .where((eb) => eb.or([eb('was.id', '=', now.id), eb('was.path', 'like', `${now.path},%`)]))
    .orderBy('p.id')
    .execute()
  const places = placesOf(db)
  for (const row of lost) {
    const at = (await places(Number(row.workspace_id))).of({ path: String(row.path) })
    if (at.gone || at.binned) {
      // The workspace has done away with it meanwhile: it is not to go with it.
      await db.q
        .updateTable('workspace_pending')
        .set({ target_parent_id: SystemNodes.Root })
        .where('id', '=', Number(row.id))
        .execute()
      continue
    }
    await nodes.move(Number(row.node_id), Number(row.into))
    if (row.sort_order !== null)
      await db.q
        .updateTable('node')
        .set({ sort_order: Number(row.sort_order) })
        .where('id', '=', Number(row.node_id))
        .execute()
    await db.q.deleteFrom('workspace_pending').where('id', '=', Number(row.id)).execute()
  }
}

/** Before Main deletes a branch, or some items: what a workspace made in it goes to the top. */
export async function keepFromDelete(
  db: Db,
  among: Branch | { ids: readonly number[] },
): Promise<void> {
  for (const made of await madeIn(db, among)) await toTheTop(db, made, null)
  const going = (some: readonly number[] | undefined) =>
    db.q
      .updateTable('workspace_pending')
      .set({ target_parent_id: null })
      .where('kind', '=', 'orphaned')
      .where('target_parent_id', 'in', (eb) =>
        eb
          .selectFrom('node')
          .select('id')
          .where((w) =>
            some
              ? w('id', 'in', [...some])
              : w.or([
                  w('id', '=', (among as Branch).id),
                  w('path', 'like', `${(among as Branch).path},%`),
                ]),
          ),
      )
      .execute()
  if ('ids' in among) for (const some of inChunks(among.ids)) await going(some)
  else await going(undefined)
}

/** Whether a mark that differs from where Main has an item is right, as the workspace has it elsewhere. */
export async function markedByWorkspace(db: Db, id: number): Promise<boolean> {
  const row = await db.q
    .selectFrom('node')
    .select(['path', 'trashed', 'workspace_id'])
    .where('id', '=', id)
    .executeTakeFirst()
  if (row?.workspace_id === null || row?.workspace_id === undefined) return false
  const place = (await placesIn(db, Number(row.workspace_id))).of({ path: String(row.path) })
  return place.gone || place.binnedHere || place.binned === fromDbBool(row.trashed)
}
