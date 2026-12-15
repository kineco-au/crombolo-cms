/**
 * Migration 126 — pages sent for translation (story 585): what each text of a language was
 * translated from, the jobs, and each job's pages and dictionary items with their texts.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_SITE_SEARCH_FILTERS } from './site-search-filters.ts'

export const STATE_TRANSLATION_JOBS = '{4f0c8b7e-0126-4d53-9e1a-71b6ad3c0126}'

export const translationJobsMigration: Migration = {
  from: STATE_SITE_SEARCH_FILTERS,
  to: STATE_TRANSLATION_JOBS,
  name: 'AddTranslationJobs',
  kind: 'expand',
  release: '0.101.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('translation_source')
      .addColumn('item_key', sql.raw(t.uuid), (c) => c.notNull())
      .addColumn('language', sql.raw(t.varcharExact(35)), (c) => c.notNull())
      .addColumn('source_language', sql.raw(t.varcharExact(35)), (c) => c.notNull())
      .addColumn('units', sql.raw(t.text), (c) => c.notNull())
      .addColumn('updated_at', sql.raw(t.timestamp), (c) => c.notNull())
      .addPrimaryKeyConstraint('pk_translation_source', ['item_key', 'language'])
      .execute()
    await db.q.schema
      .createTable('translation_job')
      .addColumn('id', sql.raw(t.varchar(36)), (c) => c.primaryKey())
      .addColumn('name', sql.raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('source_language', sql.raw(t.varcharExact(35)), (c) => c.notNull())
      .addColumn('language', sql.raw(t.varcharExact(35)), (c) => c.notNull())
      .addColumn('state', sql.raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('sent_by', sql.raw(t.varchar(36)), (c) => c.notNull())
      .addColumn('sent_by_name', sql.raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('sent_at', sql.raw(t.timestamp), (c) => c.notNull())
      .addColumn('workspace_id', sql.raw(t.integer))
      .addColumn('closed_at', sql.raw(t.timestamp))
      .execute()
    await db.q.schema
      .createIndex('ix_translation_job_workspace')
      .on('translation_job')
      .column('workspace_id')
      .execute()
    await db.q.schema
      .createTable('translation_job_item')
      .addColumn('job_id', sql.raw(t.varchar(36)), (c) => c.notNull())
      .addColumn('position', sql.raw(t.integer), (c) => c.notNull())
      .addColumn('kind', sql.raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('item_key', sql.raw(t.uuid), (c) => c.notNull())
      .addColumn('name', sql.raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('units', sql.raw(t.text), (c) => c.notNull())
      .addColumn('returned', sql.raw(t.text))
      .addColumn('problems', sql.raw(t.text))
      .addPrimaryKeyConstraint('pk_translation_job_item', ['job_id', 'position'])
      .execute()
    await db.q.schema
      .createIndex('ix_translation_job_item_key')
      .on('translation_job_item')
      .column('item_key')
      .execute()
  },
}
