/**
 * Migration 184 — a workspace opened at the upgrade for what someone had saved in Main and not
 * published (story 1121). docs/workspaces.md, "Drafts moved at the upgrade".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_WORKSPACE_UNTIL } from './workspace-until.ts'

export const STATE_MOVED_FROM_MAIN = '{9c4e1a73-0184-4f5b-8d26-c07b3e9a0184}'

export const movedFromMainMigration: Migration = {
  from: STATE_WORKSPACE_UNTIL,
  to: STATE_MOVED_FROM_MAIN,
  name: 'AddMovedFromMain',
  kind: 'expand',
  release: '0.118.0',
  async up(db: Db) {
    await schemaOps(db).addColumn('workspace', 'moved_from_main', db.dialect.types.text)
  },
}
