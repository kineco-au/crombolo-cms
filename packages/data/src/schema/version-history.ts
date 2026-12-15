/**
 * Migration 122 — a page's history kept whole (story 592): the languages a publish or a
 * rollback covered, which write no values to say so, and a record of each save cleanup
 * removes, with the properties it changed in each language, so the history has no gaps.
 */

import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_COMMERCE_CUSTOMER_SIGN_INS } from './commerce-customer-sign-ins.ts'

export const STATE_VERSION_HISTORY = '{2a9c4e61-0122-4b7d-8f15-6d3e0b2a0122}'

export const versionHistoryMigration: Migration = {
  from: STATE_COMMERCE_CUSTOMER_SIGN_INS,
  to: STATE_VERSION_HISTORY,
  name: 'AddVersionHistory',
  kind: 'expand',
  release: '0.100.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('content_version_language')
      .addColumn('version_id', sql.raw(t.integer), (c) => c.notNull())
      .addColumn('language_id', sql.raw(t.integer), (c) => c.notNull())
      .addPrimaryKeyConstraint('pk_content_version_language', ['version_id', 'language_id'])
      .execute()
    await db.q.schema
      .createTable('content_version_record')
      .addColumn('id', sql.raw(t.identity))
      .addColumn('node_id', sql.raw(t.integer), (c) => c.notNull())
      .addColumn('version_id', sql.raw(t.integer), (c) => c.notNull())
      .addColumn('kind', sql.raw(t.varchar(16)))
      .addColumn('version_date', sql.raw(t.timestamp), (c) => c.notNull())
      .addColumn('user_id', sql.raw(t.integer))
      .addColumn('workspace_id', sql.raw(t.integer))
      .execute()
    await db.q.schema
      .createIndex('ix_content_version_record_node')
      .on('content_version_record')
      .column('node_id')
      .execute()
    await db.q.schema
      .createTable('content_version_record_change')
      .addColumn('record_id', sql.raw(t.integer), (c) => c.notNull())
      .addColumn('property_type_id', sql.raw(t.integer))
      .addColumn('language_id', sql.raw(t.integer))
      .execute()
    await db.q.schema
      .createIndex('ix_content_version_record_change_record')
      .on('content_version_record_change')
      .column('record_id')
      .execute()
  },
}
