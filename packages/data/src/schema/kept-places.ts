/**
 * Migration 190 — `workspace_pending.target_keys`: where a workspace had moved an item, outermost
 * first, kept once Main deletes that for good (story 1272). docs/workspaces.md, "Where a workspace has an item".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_PUBLIC_BLOBS } from './public-blobs.ts'

export const STATE_KEPT_PLACES = '{9e27c4b3-0190-4f6d-8b15-a3d07e5c0190}'

export const keptPlacesMigration: Migration = {
  from: STATE_PUBLIC_BLOBS,
  to: STATE_KEPT_PLACES,
  name: 'AddKeptPlaces',
  kind: 'expand',
  release: '0.118.0',
  async up(db: Db) {
    await schemaOps(db).addColumn('workspace_pending', 'target_keys', db.dialect.types.text)
  },
}
