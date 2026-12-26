/** Story 903: data types deleted while something needs them, which a purge takes once nothing does. */
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'

/**
 * Deletes Main's retired data types that no property names and no type lists by, a retired one
 * included: the one given, or those retired before a time. Gives their aliases.
 */
export async function dropUnneededDataTypes(
  db: Db,
  which: { nodeId: number } | { olderThan: Date },
): Promise<string[]> {
  const rows = await db.q
    .selectFrom('data_type as d')
    .innerJoin('node as n', 'n.id', 'd.node_id')
    .select(['d.node_id', 'd.alias', 'n.text'])
    .where('d.retired_at', 'is not', null)
    .where('d.workspace_id', 'is', null)
    .where((eb) =>
      'nodeId' in which
        ? eb('d.node_id', '=', which.nodeId)
        : eb('d.retired_at', '<', DbDate.toDb(which.olderThan)),
    )
    .where((eb) =>
      eb.not(
        eb.or([
          eb.exists(
            eb
              .selectFrom('property_type as p')
              .select('p.id')
              .whereRef('p.data_type_id', '=', 'd.node_id'),
          ),
          eb.exists(
            eb
              .selectFrom('content_type as ct')
              .select('ct.node_id')
              .whereRef('ct.list_view', '=', 'n.unique_id'),
          ),
        ]),
      ),
    )
    .execute()
  for (const ids of inChunks(rows.map((row) => Number(row.node_id)))) {
    await db.q.deleteFrom('data_type').where('node_id', 'in', ids).execute()
    await db.q.deleteFrom('node').where('id', 'in', ids).execute()
  }
  return rows.map((row) => String(row.alias ?? row.text))
}
