/** Story 903: data types deleted while kept values need them, gone once nothing does. */
import type { Db } from '../database.ts'
import { inChunks } from '../read-ahead.ts'

/** Deletes Main's retired data types no property names, a retired one included; gives their aliases. */
export async function dropUnneededDataTypes(db: Db): Promise<string[]> {
  const rows = await db.q
    .selectFrom('data_type as d')
    .select(['d.node_id', 'd.alias'])
    .where('d.retired_at', 'is not', null)
    .where('d.workspace_id', 'is', null)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('property_type as p')
            .select('p.id')
            .whereRef('p.data_type_id', '=', 'd.node_id'),
        ),
      ),
    )
    .execute()
  for (const ids of inChunks(rows.map((row) => Number(row.node_id)))) {
    await db.q.deleteFrom('data_type').where('node_id', 'in', ids).execute()
    await db.q.deleteFrom('node').where('id', 'in', ids).execute()
  }
  return rows.flatMap((row) => (row.alias ? [String(row.alias)] : []))
}
