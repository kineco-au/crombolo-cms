/**
 * Migration 132 — set once a search provider outside the database has missed a queued
 * item (story 596): the database's own index has it, and only that provider is owed it, in
 * this order.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_DATA_TYPE_SETTINGS } from './data-type-settings.ts'

export const STATE_SEARCH_QUEUE_OUTSIDE = '{8c1f6d3a-0132-4e7b-9a54-2d7e5b9c0132}'

export const searchQueueOutsideMigration: Migration = {
  from: STATE_DATA_TYPE_SETTINGS,
  to: STATE_SEARCH_QUEUE_OUTSIDE,
  name: 'AddSearchQueueOutside',
  kind: 'expand',
  release: '0.103.0',
  async up(db: Db) {
    await schemaOps(db).addColumn(
      'search_index_queue',
      'outside_failed_at',
      db.dialect.types.timestamp,
    )
  },
}
