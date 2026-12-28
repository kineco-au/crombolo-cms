/** Whether something else has the id a new item is given (story 1007). docs/data-model.md. */
import { IdInUse, normaliseUuid } from '@crombolo/core'
import type { Db } from './database.ts'
import type { NodeRow } from './repositories/nodes.ts'

/** The columns and indexes that keep each id apart, as SQLite and Postgres name them. */
const KEPT_APART =
  /UNIQUE constraint failed: (?:node\.unique_id|bundle\.id|user_account\.key)\b|\b(?:ux_node_key_(?:shared|workspace)|node_unique_id_key|created_package_pkey|bundle_pkey|user_account_key_key)\b/

/** Runs an insert, and says an id is in use where that is what stopped it. */
export async function refusingIdInUse<T>(insert: () => Promise<T>): Promise<T> {
  try {
    return await insert()
  } catch (error) {
    const { message, constraint } = (error ?? {}) as { message?: unknown; constraint?: unknown }
    if (KEPT_APART.test(`${message} ${constraint}`)) throw new IdInUse()
    throw error
  }
}

/**
 * Refuses a new item's id that Main, or the workspace it is made in, has for something: what no
 * insert would, as a workspace's copies are kept under ids of their own and a save writes over what
 * is there. A deleted definition of one of the object types `revives` is no bar: it comes back.
 */
export async function refuseIdInUse(
  db: Db,
  id: string,
  { workspace, revives = [] }: { workspace?: number; revives?: readonly string[] } = {},
): Promise<void> {
  const key = normaliseUuid(id)
  const nodes = await db.q
    .selectFrom('node as n')
    .leftJoin('content_type as ct', 'ct.node_id', 'n.id')
    .leftJoin('data_type as dt', 'dt.node_id', 'n.id')
    .select([
      'n.node_object_type',
      'ct.retired_at as type_retired',
      'dt.retired_at as data_retired',
    ])
    .where('n.unique_id', '=', key)
    .where((eb) =>
      workspace === undefined
        ? eb('n.workspace_id', 'is', null)
        : eb.or([eb('n.workspace_id', 'is', null), eb('n.workspace_id', '=', workspace)]),
    )
    .execute()
  const copies: Array<{ node_object_type: unknown; retired_at: unknown }> = []
  if (workspace !== undefined) {
    copies.push(
      ...(await db.q
        .selectFrom('content_type as t')
        .innerJoin('node as n', 'n.id', 't.node_id')
        .select(['n.node_object_type', 't.retired_at'])
        .where('t.workspace_id', '=', workspace)
        .where('t.origin_key', '=', key)
        .execute()),
      ...(await db.q
        .selectFrom('data_type as t')
        .innerJoin('node as n', 'n.id', 't.node_id')
        .select(['n.node_object_type', 't.retired_at'])
        .where('t.workspace_id', '=', workspace)
        .where('t.origin_key', '=', key)
        .execute()),
    )
  }
  const ours = (row: { node_object_type: unknown }) =>
    revives.includes(normaliseUuid(String(row.node_object_type)))
  // One the workspace deleted is Main's still.
  const copy = copies.find(ours)
  const held =
    copies.some((row) => !ours(row) || row.retired_at === null) ||
    nodes.some(
      (row) => !ours(row) || (!copy && row.type_retired === null && row.data_retired === null),
    )
  if (held) throw new IdInUse()
}

/** The node a definition's save writes over: its own, and never another item's under its id. */
export function ownNode(
  node: NodeRow | undefined,
  objectTypes: readonly string[],
): NodeRow | undefined {
  if (!node || (node.objectType && objectTypes.includes(node.objectType))) return node
  // A workspace's own item: the id is free in Main.
  if (node.workspaceId != null) return undefined
  throw new IdInUse()
}
