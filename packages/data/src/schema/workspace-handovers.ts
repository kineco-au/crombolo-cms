/**
 * Migration 144 — a workspace given a new owner when its owner's rights were taken away
 * (story 682): one row per workspace handed over, which tells the new owner in their Inbox
 * until they read it. docs/workspaces.md, "A new owner when rights are taken away".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_MERGED_COMMENTS } from './merged-comments.ts'

export const STATE_WORKSPACE_HANDOVERS = '{3a7c5e21-0144-4d8b-b6f2-7e1d9c4a0144}'

export const workspaceHandoversMigration: Migration = {
  from: STATE_MERGED_COMMENTS,
  to: STATE_WORKSPACE_HANDOVERS,
  name: 'AddWorkspaceHandovers',
  kind: 'expand',
  release: '0.106.0',
  async up(db: Db) {
    const t = db.dialect.types
    const raw = (type: string) => sql.raw(type)
    await db.q.schema
      .createTable('workspace_handover')
      .addColumn('id', raw(t.identity))
      .addColumn('workspace_id', raw(t.integer), (c) => c.notNull())
      .addColumn('from_key', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('from_name', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('to_key', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('by_key', raw(t.varchar(64)))
      .addColumn('by_name', raw(t.varchar(255)))
      .addColumn('handed_at', raw(t.timestamp), (c) => c.notNull())
      .addColumn('read_at', raw(t.timestamp))
      .execute()
    await db.q.schema
      .createIndex('ix_workspace_handover_to')
      .on('workspace_handover')
      .columns(['to_key', 'read_at'])
      .execute()
  },
}
