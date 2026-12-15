/**
 * Migration 125 — site search by tag and date (story 588): when each page was last
 * published in a culture, and its tags by property, folded as filters compare them.
 * Every page is queued, which is the backfill.
 */
import { ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { now, sql } from '../query.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_PAGE_COMMENTS } from './page-comments.ts'

export const STATE_SITE_SEARCH_FILTERS = '{b7d24c19-0125-4e8a-a3f6-2c90e5d10125}'

export const siteSearchFiltersMigration: Migration = {
  from: STATE_PAGE_COMMENTS,
  to: STATE_SITE_SEARCH_FILTERS,
  name: 'AddSiteSearchFilters',
  kind: 'expand',
  release: '0.101.0',
  async up(db: Db) {
    const t = db.dialect.types
    await schemaOps(db).addColumn('site_search_document', 'published_at', t.timestamp)
    await db.q.schema
      .createTable('site_search_tag')
      .addColumn('document_id', sql.raw(t.integer), (c) =>
        c.notNull().references('site_search_document.id').onDelete('cascade'),
      )
      .addColumn('property', sql.raw(t.varcharExact(255)), (c) => c.notNull())
      .addColumn('tag', sql.raw(t.varcharExact(255)), (c) => c.notNull())
      .addPrimaryKeyConstraint('pk_site_search_tag', ['document_id', 'property', 'tag'])
      .execute()
    await db.q.schema
      .createIndex('ix_site_search_tag')
      .on('site_search_tag')
      .columns(['property', 'tag'])
      .execute()
    await db.q
      .insertInto('search_index_queue')
      .columns(['node_id', 'generation', 'queued_at'])
      .expression(
        db.q
          .selectFrom('node')
          .select((eb) => ['id', eb.lit(1).as('generation'), now(db).as('queued_at')])
          .where('node_object_type', '=', ObjectTypes.Document),
      )
      .onConflict((oc) =>
        oc.column('node_id').doUpdateSet((eb) => ({
          generation: eb('search_index_queue.generation', '+', 1),
        })),
      )
      .execute()
  },
}
