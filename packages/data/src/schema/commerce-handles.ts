/**
 * Migration 120 — the shop's handles (story 570): each product's and collection's id
 * and handle, the addresses a Product catalogue answers and the sitemap lists, kept
 * so a renamed handle can be redirected after the shop has forgotten the old one.
 * Ids and handles only: titles, prices and stock stay in each node's product cache.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_FORMS_PLACE_RETIRED } from './forms-place-retired.ts'

export const STATE_COMMERCE_HANDLES = '{8e3a5c17-0120-4d9b-b2f6-4a1c7e9d0120}'

export const commerceHandlesMigration: Migration = {
  from: STATE_FORMS_PLACE_RETIRED,
  to: STATE_COMMERCE_HANDLES,
  name: 'AddCommerceHandles',
  kind: 'expand',
  release: '0.99.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('commerce_handle')
      .addColumn('kind', sql.raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('id', sql.raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('handle', sql.raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('seen_at', sql.raw(t.timestamp), (c) => c.notNull())
      .addPrimaryKeyConstraint('pk_commerce_handle', ['kind', 'id'])
      .execute()
    await db.q.schema
      .createIndex('ix_commerce_handle_handle')
      .on('commerce_handle')
      .columns(['kind', 'handle'])
      .execute()
  },
}
