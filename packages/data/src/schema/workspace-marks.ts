/**
 * Migration 142 — each item of a workspace sent for approval marked accepted or rejected
 * (story 666): one mark per item per stage of a workflow, the latest standing, kept against
 * the workspace with the version of the item it was made on, so it carries to the next round.
 * docs/workflows.md, "In the backoffice".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_WORKSPACE_REQUESTS } from './workspace-requests.ts'

export const STATE_WORKSPACE_MARKS = '{5c1e0a7d-0142-4b6f-8e3a-2d9f6b1c0142}'

export const workspaceMarksMigration: Migration = {
  from: STATE_WORKSPACE_REQUESTS,
  to: STATE_WORKSPACE_MARKS,
  name: 'AddWorkspaceMarks',
  kind: 'expand',
  release: '0.106.0',
  async up(db: Db) {
    const t = db.dialect.types
    const raw = (type: string) => sql.raw(type)
    await db.q.schema
      .createTable('workspace_mark')
      .addColumn('id', raw(t.identity))
      .addColumn('workspace_id', raw(t.integer), (c) => c.notNull())
      .addColumn('workflow', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('stage', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('item_kind', raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('item_key', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('item_name', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('mark', raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('note', raw(t.text))
      .addColumn('version', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('request_id', raw(t.integer))
      .addColumn('marked_by', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('marked_at', raw(t.timestamp), (c) => c.notNull())
      .execute()
    await db.q.schema
      .createIndex('ux_workspace_mark_item')
      .unique()
      .on('workspace_mark')
      .columns(['workspace_id', 'workflow', 'stage', 'item_kind', 'item_key'])
      .execute()
  },
}
