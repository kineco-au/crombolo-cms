/**
 * Migration 185 — a workspace asked to be published by someone who may not (story 1138): what a
 * request asks for and the groups told, and the groups each person leaves out.
 * docs/workspaces.md, "Request to publish".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_MOVED_FROM_MAIN } from './moved-from-main.ts'

export const STATE_PUBLISH_REQUESTS = '{5b2f7d90-0185-4a6c-9e13-d48a1c6f0185}'

export const publishRequestsMigration: Migration = {
  from: STATE_MOVED_FROM_MAIN,
  to: STATE_PUBLISH_REQUESTS,
  name: 'AddPublishRequests',
  kind: 'expand',
  release: '0.118.0',
  async up(db: Db) {
    const t = db.dialect.types
    const ops = schemaOps(db)
    await ops.addColumn('workspace_request', 'asks', t.varchar(16))
    await ops.addColumn('workspace_request', 'told', t.text)
    const raw = (type: string) => sql.raw(type)
    await db.q.schema
      .createTable('publish_request_choice')
      .addColumn('user_id', raw(t.integer), (c) => c.notNull().primaryKey())
      .addColumn('left_out', raw(t.text), (c) => c.notNull())
      .execute()
  },
}
