/**
 * Migration 113 — a template has the same key on every site (story 465): each template's
 * key becomes the one derived from its alias, and the key it had is kept in
 * `template_key`, so whatever still names a template by it finds it.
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
      await db.q
        .insertInto('template_key')
        .values({ key: was, template_node_id: Number(row.id) })
        .execute()
      await db.q
        .updateTable('node')
        .set({ unique_id: key })
        .where('id', '=', Number(row.id))
        .execute()
    }
  },
}
