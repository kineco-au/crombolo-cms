/**
 * Migration 112 — who may see a page, in a workspace (story 460): the rule the workspace
 * set on its copy of a page, and Shared's rule when it first set one, its merge base. Each
 * is JSON: a rule, or `null` for none. `access` empty is a rule the workspace never
 * touched, so Shared's shows through.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_EXTENSION_ITEMS } from './extension-items.ts'

export const STATE_WORKSPACE_ACCESS = '{5c2e9a71-0112-4d3b-8f6e-1a7b4c9d0112}'

export const workspaceAccessMigration: Migration = {
  from: STATE_EXTENSION_ITEMS,
  to: STATE_WORKSPACE_ACCESS,
  name: 'AddWorkspaceAccess',
  kind: 'expand',
  release: '0.86.0',
  async up(db: Db) {
    const t = db.dialect.types
    for (const column of ['access', 'base_access'])
      await db.q.schema
        .alterTable('workspace_document')
        .addColumn(column, sql.raw(t.json))
        .execute()
  },
}
