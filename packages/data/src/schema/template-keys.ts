/**
 * Migration 113 — a template has the same key on every site (story 465): `template_key`,
 * the keys templates had, so whatever still names a template by one finds it.
 * `deriveTemplateKeys` moves each template to its derived key at start: which key that
 * is takes reading the rows, and a migration's step is planned without reading them.
 */
import { normaliseUuid, ObjectTypes, templateKeyFor } from '@crombolo/core'
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_WORKSPACE_ACCESS } from './workspace-access.ts'

export const STATE_TEMPLATE_KEYS = '{8d41b6e2-0113-4c7a-9e5f-2b3c4d5e0113}'

export const templateKeysMigration: Migration = {
  from: STATE_WORKSPACE_ACCESS,
  to: STATE_TEMPLATE_KEYS,
  name: 'DeriveTemplateKeys',
  kind: 'expand',
  release: '0.87.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('template_key')
      .addColumn('key', sql.raw(t.varchar(36)), (c) => c.primaryKey())
      .addColumn('template_node_id', sql.raw(t.integer), (c) => c.notNull())
      .execute()
  },
}

/**
 * Moves each template whose key is not its alias's to that key, keeping the key it had in
 * `template_key` (story 465). Run at every start, after the migrations, so a database
 * migrated by any means is brought to it; one already there is left alone. A key some other
 * node holds is left as it was.
 */
export async function deriveTemplateKeys(db: Db): Promise<number> {
  let moved = 0
  const rows = await db.q
    .selectFrom('template as t')
    .innerJoin('node as n', 'n.id', 't.node_id')
    .select(['n.id', 'n.unique_id', 't.alias'])
    .where('n.node_object_type', '=', ObjectTypes.Template)
    .execute()
  for (const row of rows) {
    const was = normaliseUuid(String(row.unique_id))
    const key = templateKeyFor(String(row.alias))
    if (was === key) continue
    const taken = await db.q
      .selectFrom('node')
      .select('id')
      .where('unique_id', '=', key)
      .executeTakeFirst()
    if (taken) continue
    await db.transaction(async (tx) => {
      await tx.q.deleteFrom('template_key').where('key', '=', was).execute()
      await tx.q
        .insertInto('template_key')
        .values({ key: was, template_node_id: Number(row.id) })
        .execute()
      await tx.q
        .updateTable('node')
        .set({ unique_id: key })
        .where('id', '=', Number(row.id))
        .execute()
    })
    moved += 1
  }
  return moved
}
