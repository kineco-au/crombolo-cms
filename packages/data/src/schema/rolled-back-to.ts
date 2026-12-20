/**
 * Migration 148 — when the version a rollback brought back was made (story 691), so a
 * history says "rolled back to <when>" though that version may be cleaned up since. Null
 * for any other version, and for a rollback made before this.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_OWN_WORKSPACES_NAMED } from './own-workspaces-named.ts'

export const STATE_ROLLED_BACK_TO = '{5d2c8a41-0148-4e7b-9a3f-6c1e8b2d0148}'

export const rolledBackToMigration: Migration = {
  from: STATE_OWN_WORKSPACES_NAMED,
  to: STATE_ROLLED_BACK_TO,
  name: 'AddRolledBackTo',
  kind: 'expand',
  release: '0.106.0',
  async up(db: Db) {
    await schemaOps(db).addColumn('content_version', 'rolled_back_to', db.dialect.types.timestamp)
  },
}
