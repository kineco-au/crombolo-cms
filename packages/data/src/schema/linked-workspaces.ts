/**
 * Migration 157 — a workspace linked to its copy on another site (story 730): one row an
 * end, by its own workspace's key, with the other site, the workspace's key and name there,
 * what the two sides last agreed, what came in unsettled, and how many changes the other
 * side had that this one lacked at the last push or pull. A row outlives its workspace,
 * marked `ended`, until the other end is told.
 * docs/workspaces.md, "Linked to its copy on another site".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_SCRATCH_RECORD_PEOPLE } from './scratch-record-people.ts'

export const STATE_LINKED_WORKSPACES = '{2c7f9b14-0157-4e6a-8d35-5b1e8f4a0157}'

export const linkedWorkspacesMigration: Migration = {
  from: STATE_SCRATCH_RECORD_PEOPLE,
  to: STATE_LINKED_WORKSPACES,
  name: 'AddLinkedWorkspaces',
  kind: 'expand',
  release: '0.108.0',
  async up(db: Db) {
    const t = db.dialect.types
    const raw = (type: string) => sql.raw(type)
    await db.q.schema
      .createTable('linked_workspace')
      .addColumn('workspace_key', raw(t.varchar(64)), (c) => c.primaryKey())
      .addColumn('workspace_id', raw(t.integer))
      .addColumn('site_name', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('site_address', raw(t.varchar(512)))
      .addColumn('site_environment', raw(t.varchar(64)))
      .addColumn('other_key', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('other_name', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('revision', raw(t.integer), (c) => c.notNull())
      .addColumn('agreed', raw(t.text), (c) => c.notNull())
      .addColumn('conflicts', raw(t.text))
      .addColumn('to_bring', raw(t.integer), (c) => c.notNull())
      .addColumn('linked_at', raw(t.timestamp), (c) => c.notNull())
      .addColumn('agreed_at', raw(t.timestamp), (c) => c.notNull())
      .addColumn('ended', raw(t.varchar(16)))
      .addColumn('ended_name', raw(t.varchar(255)))
      .addColumn('ended_people', raw(t.text))
      .execute()
    await db.q.schema
      .createIndex('ix_linked_workspace_workspace')
      .on('linked_workspace')
      .columns(['workspace_id'])
      .execute()
  },
}
