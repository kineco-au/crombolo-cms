/**
 * Story 1021: what a workspace made in something Main then bins or deletes. It goes to the top of
 * the tree, marked `orphaned`, where it can be moved, deleted or, back in its place, published.
 * docs/workspaces.md, "Where a workspace has an item".
 */
import { keyInChain, normaliseUuid, SystemNodes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { nodePlaces } from '../node-places.ts'
import { inChunks } from '../read-ahead.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { placeInMain, placesIn, type WorkspacePlaces } from './workspace-places.ts'

type Branch = Pick<NodeRow, 'id' | 'path'>

interface Made {
  id: number
  parentId: number
  path: string
  sortOrder: number
  workspace: number
}

const madeFrom = (row: Record<string, unknown>): Made => ({
  id: Number(row.id),
  parentId: Number(row.parent_id),
  path: String(row.path),
  sortOrder: Number(row.sort_order),
  workspace: Number(row.workspace_id),
})

/** The topmost items any workspace, or this one, made below a branch of Main's, or directly in some of its items. */
async function madeIn(
  db: Db,
  among: Pick<Branch, 'path'> | { ids: readonly number[] },
  workspace?: number,
): Promise<Made[]> {
  // One query for them all, as each of a delete's is: emptying a bin asks at every chunk (story 246).
  const rows = await db.q
    .selectFrom('node')
    .select(['id', 'parent_id', 'path', 'sort_order', 'workspace_id'])
    .where((eb) =>
      workspace === undefined
        ? eb('workspace_id', 'is not', null)
        : eb('workspace_id', '=', workspace),
    )
    .where((eb) =>
      'ids' in among
        ? eb('parent_id', 'in', [...among.ids])
        : eb('path', 'like', `${among.path},%`),
    )
    .orderBy('level')
    .orderBy('id')
    .execute()
  const own = new Set('ids' in among ? among.ids : [])
  const all = new Set(rows.map((row) => Number(row.id)))
  return rows.flatMap((row) => {
    const made = madeFrom(row)
    return own.has(made.id) || all.has(made.parentId) ? [] : [made]
  })
}

/** Main's items that workspaces, or this one, move into a branch, each with whose move it is. */
async function movedInto(db: Db, { id, path }: Branch, workspace?: number) {
  const rows = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('node as n', 'n.id', 'p.node_id')
    .innerJoin('node as t', 't.id', 'p.target_parent_id')
    .select(['p.workspace_id', 'n.id', 'n.path'])
    .where('p.kind', '=', 'move')
    .$if(workspace !== undefined, (q) => q.where('p.workspace_id', '=', workspace as number))
    .where((eb) => eb.or([eb('t.id', '=', id), eb('t.path', 'like', `${path},%`)]))
    .execute()
  return rows.map((row) => ({
    id: Number(row.id),
    path: String(row.path),
    workspace: Number(row.workspace_id),
  }))
}

/** What was made in a branch, and in what each workspace moves into it, however deep (story 1050). */
async function madeThrough(db: Db, branch: Branch): Promise<Made[]> {
  const out = new Map((await madeIn(db, branch)).map((made) => [made.id, made]))
  const seen = new Set<string>()
  const left = await movedInto(db, branch)
  for (let moved = left.pop(); moved; moved = left.pop()) {
    const asked = `${moved.workspace}|${moved.id}`
    if (seen.has(asked)) continue
    seen.add(asked)
    for (const made of await madeIn(db, moved, moved.workspace)) out.set(made.id, made)
    left.push(...(await movedInto(db, moved, moved.workspace)))
  }
  return [...out.values()]
}

/** Whether a workspace made something in a branch, or moves something into it. */
export const holdsOwn = async (db: Db, workspace: number, branch: Branch): Promise<boolean> =>
  (await madeIn(db, branch, workspace)).length > 0 ||
  (await movedInto(db, branch, workspace)).length > 0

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
  const keys = was === null ? await keysAbove(db, made.workspace, [made.id]) : undefined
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
      target_keys: keys?.get(made.id) ?? null,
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
 * Once a branch is in Main's bin, or a workspace has put it back there: what a workspace made in it
 * goes to the top, and remembers what it was in, unless it has that elsewhere or binned it itself.
 */
export async function keepFromBin(db: Db, branch: Pick<NodeRow, 'id'>): Promise<void> {
  const now = await new NodeRepository(db).byId(branch.id)
  if (!now) return
  const places = placesOf(db)
  for (const made of await madeThrough(db, now)) {
    const { binned, binnedHere, gone } = (await places(made.workspace)).of(made)
    if (gone) continue
    const inMainsBin = placeInMain(made).binned
    if (binned && !binnedHere && inMainsBin) await toTheTop(db, made, made.parentId)
    // What the workspace bins itself takes along what it made there, and is listed where it is.
    else await markTrashed(db, made.id, binnedHere && inMainsBin)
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
    .orderBy('p.id')
    .execute()
  const places = placesOf(db)
  for (const row of lost) {
    const path = String(row.path)
    const at = (await places(Number(row.workspace_id))).of({ path })
    // Below it in Main, or by what the workspace moved (story 1050).
    if (!at.ids.includes(now.id) && !`${path},`.startsWith(`${now.path},`)) continue
    // What the workspace moved it into is in Main's bin still.
    if (at.binned && !at.binnedHere) continue
    if (at.gone || at.binned) {
      // The workspace has done away with it meanwhile: it is not to go with it.
      const node = Number(row.node_id)
      const keys = await keysAbove(db, Number(row.workspace_id), [node])
      await db.q
        .updateTable('workspace_pending')
        .set({ target_parent_id: SystemNodes.Root, target_keys: keys.get(node) ?? null })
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

/** What each of these is in for permissions, as `target_keys` holds it, outermost first. */
async function keysAbove(
  db: Db,
  workspace: number,
  ids: readonly number[],
): Promise<Map<number, string>> {
  const nodes: NodeRow[] = []
  for (const some of inChunks(new Set(ids)))
    nodes.push(...(await new NodeRepository(db).byIds(some)))
  const places = await nodePlaces(db, nodes, workspace)
  return new Map(
    nodes.flatMap((node) => {
      const keys = placeAbove(places.get(node.id)?.chain ?? [], node.key)
      return keys.length > 0 ? [[node.id, keys.join(',')] as const] : []
    }),
  )
}

/**
 * Before Main deletes a branch, or some items: what a workspace moved into one, or made in it, keeps
 * where that was, so that the permissions there hold until it is moved again (story 1272).
 */
async function keepPlaces(db: Db, among: Branch | { ids: readonly number[] }): Promise<void> {
  const rows = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('node as t', 't.id', 'p.target_parent_id')
    .select(['p.id', 'p.workspace_id', 'p.node_id'])
    .where('p.kind', 'in', ['move', 'orphaned'])
    .where('p.target_keys', 'is', null)
    .where((eb) =>
      'ids' in among
        ? eb('t.id', 'in', [...among.ids])
        : eb.or([eb('t.id', '=', among.id), eb('t.path', 'like', `${among.path},%`)]),
    )
    .execute()
  for (const [workspace, moves] of Map.groupBy(rows, (row) => Number(row.workspace_id))) {
    const kept = await keysAbove(
      db,
      workspace,
      moves.map((row) => Number(row.node_id)),
    )
    for (const row of moves) {
      const keys = kept.get(Number(row.node_id))
      if (keys)
        await db.q
          .updateTable('workspace_pending')
          .set({ target_keys: keys })
          .where('id', '=', Number(row.id))
          .execute()
    }
  }
}

/** The keys above an item in its chain, outermost first. */
export function placeAbove(chain: readonly string[], key: string): string[] {
  const keys = chain.map(keyInChain)
  return keys.slice(0, Math.max(keys.lastIndexOf(normaliseUuid(key)), 0))
}

/** Before Main deletes a branch, or some items: what a workspace made in it goes to the top. */
export async function keepFromDelete(
  db: Db,
  among: Branch | { ids: readonly number[] },
): Promise<void> {
  await keepPlaces(db, among)
  for (const made of await madeIn(db, among)) await toTheTop(db, made, null)
  await db.q
    .updateTable('workspace_pending')
    .set({ target_parent_id: null })
    .where('kind', '=', 'orphaned')
    .where('target_parent_id', 'in', (eb) =>
      eb
        .selectFrom('node')
        .select('id')
        .where((w) =>
          'ids' in among
            ? w('id', 'in', [...among.ids])
            : w.or([w('id', '=', among.id), w('path', 'like', `${among.path},%`)]),
        ),
    )
    .execute()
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
  return place.gone || (!place.binnedHere && place.binned === fromDbBool(row.trashed))
}
