/**
 * Migration 127 — which version a property came after (story 599): the latest there was when
 * it was made, so a restore tells one added since from one that was there and empty. Null for
 * a property made before this, whose values say instead.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_TRANSLATION_JOBS } from './translation-jobs.ts'

export const STATE_PROPERTY_AFTER_VERSION = '{7b2e94d1-0127-4a86-b3c5-2f8d6e1a0127}'

export const propertyAfterVersionMigration: Migration = {
  from: STATE_TRANSLATION_JOBS,
  to: STATE_PROPERTY_AFTER_VERSION,
  name: 'AddPropertyAfterVersion',
  kind: 'expand',
  release: '0.101.0',
  async up(db: Db) {
    await schemaOps(db).addColumn('property_type', 'after_version_id', db.dialect.types.integer)
  },
}
