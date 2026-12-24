/**
 * Migration 167 — scheduled workspaces checked against each other (story 789): Main as a workspace
 * was scheduled, what was settled with another scheduled one, and the workspace a reason is about.
 * docs/workspaces.md, "Scheduled".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_WORKSPACE_GO_LIVE } from './workspace-go-live.ts'

export const STATE_SCHEDULED_CLASHES = '{7c1e4f86-0167-4b2d-9a35-5e8d1f7c0167}'

export const scheduledClashesMigration: Migration = {
  from: STATE_WORKSPACE_GO_LIVE,
  to: STATE_SCHEDULED_CLASHES,
  name: 'AddScheduledClashes',
  kind: 'expand',
  release: '0.111.0',
  async up(db: Db) {
    const t = db.dialect.types
    const ops = schemaOps(db)
    await ops.addColumn('workspace', 'go_live_main', t.text)
    await ops.addColumn('workspace', 'go_live_answers', t.text)
    await ops.addColumn('workspace', 'go_live_about', t.text)
  },
}
