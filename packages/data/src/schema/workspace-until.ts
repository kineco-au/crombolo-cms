/**
 * Migration 183 — the time a workspace's pages come down again (story 1117): when, whose, what was
 * put up, and the change that takes it down. docs/workspaces.md, "Until a time".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_CHANGES_ONLY } from './changes-only.ts'

export const STATE_WORKSPACE_UNTIL = '{9c4e1a73-0183-4f5b-8d26-c07b3e9a0183}'

export const workspaceUntilMigration: Migration = {
  from: STATE_CHANGES_ONLY,
  to: STATE_WORKSPACE_UNTIL,
  name: 'AddWorkspaceUntil',
  kind: 'expand',
  release: '0.118.0',
  async up(db: Db) {
    const t = db.dialect.types
    const ops = schemaOps(db)
    await ops.addColumn('workspace', 'until_at', t.timestamp)
    await ops.addColumn('workspace', 'until_by', t.varchar(64))
    await ops.addColumn('workspace', 'until_with', t.varchar(64))
    await ops.addColumn('workspace', 'until_pages', t.text)
    await ops.addColumn('workspace', 'until_made', t.varchar(64))
    await ops.addColumn('workspace', 'until_of', t.varchar(64))
  },
}
