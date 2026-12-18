/**
 * Migration 136 — a translation job sent to a service (story 600): which service it went to and
 * the id the service gave it, why it waits, how often it was tried, when next, since when it has
 * been failing, and when it stopped being tried. Also, for any job, whom it is shared with and
 * when its translation last came back to review.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_GROUP_LIBRARY_START } from './group-library-start.ts'

export const STATE_TRANSLATION_SERVICE = '{9a4e2c61-0136-4b8d-8f17-3d5c6e9a0136}'

export const translationServiceMigration: Migration = {
  from: STATE_GROUP_LIBRARY_START,
  to: STATE_TRANSLATION_SERVICE,
  name: 'AddTranslationService',
  kind: 'expand',
  release: '0.104.0',
  async up(db: Db) {
    const t = db.dialect.types
    const add = (column: string, type: string) =>
      db.q.schema.alterTable('translation_job').addColumn(column, sql.raw(type)).execute()
    await add('service', t.varchar(100))
    await add('service_id', t.varchar(255))
    await add('waiting', t.text)
    await db.q.schema
      .alterTable('translation_job')
      .addColumn('tries', sql.raw(t.integer), (c) => c.notNull().defaultTo(0))
      .execute()
    await add('next_try_at', t.timestamp)
    await add('failing_since', t.timestamp)
    await add('stopped_at', t.timestamp)
    await add('shared_with', t.text)
    await add('returned_at', t.timestamp)
  },
}
