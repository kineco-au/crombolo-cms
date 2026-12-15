/**
 * Migration 123 — what each language of a page served before a change (story 594), so that
 * reverting the change serves it again. A row with no event is a language not live then.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_VERSION_HISTORY } from './version-history.ts'

export const STATE_CHANGE_PUBLISHED_BEFORE = '{7c1f0b92-0123-4e58-9a36-b4d25f8e0123}'

export const changePublishedBeforeMigration: Migration = {
  from: STATE_VERSION_HISTORY,
  to: STATE_CHANGE_PUBLISHED_BEFORE,
  name: 'AddChangePublishedBefore',
  kind: 'expand',
  release: '0.100.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('change_published_before')
      .addColumn('change_id', sql.raw(t.integer), (c) => c.notNull())
      .addColumn('language_id', sql.raw(t.integer))
      .addColumn('event_id', sql.raw(t.integer))
      .execute()
    await db.q.schema
      .createIndex('ix_change_published_before_change')
      .on('change_published_before')
      .column('change_id')
      .execute()
  },
}
