/**
 * Story 1026: an item in the recycle bin whose type is deleted waits there for it, and comes out by
 * no way until the type is back. docs/workspaces.md, "Types and data types".
 */
import { SystemNodes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'
import { WorkspaceRefusedError } from './documents.ts'
import { placesIn } from './workspace-places.ts'

/** Why an item, or a folder, can't come out of the bin: its type, or one's below it, is deleted. */
export async function whyNotOutOfBin(
  db: Db,
  node: { id: number; path: string; text: string | null },
  /** Whose types are asked, where it comes out in a workspace. */
  workspace?: number,
): Promise<string | undefined> {
  const rows = await db.q
    .selectFrom('content as c')
    .innerJoin('node as n', 'n.id', 'c.node_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .innerJoin('node as t', 't.id', 'ct.node_id')
    .leftJoin('content_type as own', (join) =>
      join
        .onRef('own.origin_key', '=', 't.unique_id')
        .on('own.workspace_id', '=', workspace ?? null),
    )
    .select(['n.id', 'n.text', 't.text as type'])
    .where((eb) => eb.or([eb('n.id', '=', node.id), eb('n.path', 'like', `${node.path},%`)]))
    .where((eb) =>
      eb.or([
        eb('own.retired_at', 'is not', null),
        eb.and([eb('own.node_id', 'is', null), eb('ct.retired_at', 'is not', null)]),
      ]),
    )
    .orderBy('n.level')
    .orderBy('n.id')
    .limit(1)
    .execute()
  const [found] = rows
  if (!found) return undefined
  const [name, type] = [`"${node.text ?? ''}"`, `"${found.type ?? ''}"`]
  const why =
    Number(found.id) === node.id
      ? `its type ${type} has been deleted`
      : `"${found.text ?? ''}" in it is of the type ${type}, which has been deleted`
  return `${name} can’t be restored, because ${why}. Bring the type back first: undo the change that deleted it, or make a type of that name again.`
}

/** Refuses what `whyNotOutOfBin` says of an item, before anything is written. */
export async function assertOutOfBin(
  db: Db,
  node: { id: number; path: string; text: string | null },
  workspace?: number,
): Promise<void> {
  const why = await whyNotOutOfBin(db, node, workspace)
  if (why) throw new WorkspaceRefusedError(why)
}

/** Whether an item is in the bin, and no open workspace takes it out. */
export async function waitingInBin(
  db: Db,
): Promise<(node: { path: string; trashed: unknown }) => boolean> {
  const moved = await db.q
    .selectFrom('workspace_pending as p')
    .innerJoin('workspace as w', 'w.id', 'p.workspace_id')
    .select('p.workspace_id')
    .distinct()
    .where('w.state', '=', 'open')
    .where('p.kind', '=', 'move')
    .where('p.base_parent_id', '<', SystemNodes.Root)
    .execute()
  const places = await Promise.all(moved.map((row) => placesIn(db, Number(row.workspace_id))))
  return ({ path, trashed }) =>
    fromDbBool(trashed) &&
    places.every((one) => {
      const at = one.of({ path })
      return at.binned || at.gone
    })
}
