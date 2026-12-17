/**
 * Migration 133 — words that mean the same in site search (story 596): a row a group, its
 * words as JSON, in one language or, with none, in all of them.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_SEARCH_QUEUE_OUTSIDE } from './search-queue-outside.ts'

export const STATE_SEARCH_SYNONYMS = '{4f9a2c71-0133-4b6e-8d05-6c1e7a3f0133}'

export const searchSynonymsMigration: Migration = {
  from: STATE_SEARCH_QUEUE_OUTSIDE,
  to: STATE_SEARCH_SYNONYMS,
  name: 'AddSearchSynonyms',
  kind: 'expand',
  release: '0.103.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('search_synonym')
      .addColumn('key', sql.raw(t.varchar(36)), (c) => c.primaryKey())
      .addColumn('culture', sql.raw(t.varchar(35)))
      .addColumn('words', sql.raw(t.text), (c) => c.notNull())
      .execute()
  },
}
