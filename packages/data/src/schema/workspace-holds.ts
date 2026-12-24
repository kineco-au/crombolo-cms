/**
 * Migration 163 — an approved workspace can wait to be merged (story 787): who held a request,
 * when it was approved, and the time it was to go live at when that passed first. A notice says
 * what `kind` it is: null for a publish without approval. docs/workflows.md, "Held once approved".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_FORMS_TABLES_DROPPED } from './forms-tables-dropped.ts'

export const STATE_WORKSPACE_HOLDS = '{8a4e1d72-0163-4f3b-b8c6-51d9e07a0163}'

export const workspaceHoldsMigration: Migration = {
  from: STATE_FORMS_TABLES_DROPPED,
  to: STATE_WORKSPACE_HOLDS,
  name: 'AddWorkspaceHolds',
  kind: 'expand',
  release: '0.111.0',
  async up(db: Db) {
    const t = db.dialect.types
    const ops = schemaOps(db)
    await ops.addColumn('workspace_request', 'held_by', t.varchar(64))
    await ops.addColumn('workspace_request', 'approved_at', t.timestamp)
    await ops.addColumn('workspace_request', 'passed_at', t.timestamp)
    await ops.addColumn('approval_notice', 'kind', t.varchar(16))
  },
}
