/**
 * Migration 111 — what an extension owns (story 459): its root page, the pages and the
 * content, media and data types its package ships, by key. A type its removal left waits
 * here, marked removed, until the recycle bin holds no content of it.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_SENT_BACK_CHANGES } from './sent-back-changes.ts'

export const STATE_EXTENSION_ITEMS = '{3b7d2e94-0111-4c58-9a1f-6e2d8c4b0111}'

export const extensionItemsMigration: Migration = {
  from: STATE_SENT_BACK_CHANGES,
  to: STATE_EXTENSION_ITEMS,
  name: 'AddExtensionItems',
  kind: 'expand',
  release: '0.86.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('extension_item')
      .addColumn('extension_id', sql.raw(t.varchar(100)), (c) => c.notNull())
      .addColumn('kind', sql.raw(t.varchar(20)), (c) => c.notNull())
      .addColumn('item_key', sql.raw(t.varchar(36)), (c) => c.notNull())
      .addColumn('extension_name', sql.raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('package_name', sql.raw(t.varchar(214)), (c) => c.notNull())
      .addColumn('alias', sql.raw(t.varchar(255)))
      .addColumn('path', sql.raw(t.varchar(600)))
      .addColumn('recorded_at', sql.raw(t.timestamp), (c) => c.notNull())
      .addColumn('removed_at', sql.raw(t.timestamp))
      .addPrimaryKeyConstraint('pk_extension_item', ['extension_id', 'kind', 'item_key'])
      .execute()
    await db.q.schema
      .createIndex('ix_extension_item_key')
      .on('extension_item')
      .column('item_key')
      .execute()
  },
}
