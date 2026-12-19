/**
 * Migration 141 — a workspace sent for approval as one request (story 664): a
 * `workspace_request` row per send, and under it one `approval_request` per covering
 * workflow, linked by `workspace_request_id` and naming no page, so a request's page
 * becomes optional. A change records the workflows that approved it (`approvals`).
 * docs/workflows.md, "A workspace sent for approval".
 *
 * SQLite cannot drop a column's NOT NULL, so there `approval_request` is built again
 * with every row and id kept. Statements only, so an upgrade can be planned first.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_AREA_NAMES } from './area-names.ts'

export const STATE_WORKSPACE_REQUESTS = '{2b8f6c13-0141-4e5a-9d27-5c3a8e1f0141}'

/** `approval_request`'s columns before 141, copied as SQLite builds the table again. */
const REQUEST_COLUMNS = [
  'id',
  'key',
  'node_key',
  'cultures',
  'action',
  'event_id',
  'workflow_key',
  'workflow_version',
  'workflow',
  'state',
  'requested_by',
  'requested_at',
  'finished_at',
  'schedule',
] as const

/** On SQLite: `approval_request` again, its page optional, every row and id kept. */
async function pageOptionalOnSqlite(db: Db): Promise<void> {
  const t = db.dialect.types
  const raw = (type: string) => sql.raw(type)
  const next = 'approval_request_next'
  await db.q.schema
    .createTable(next)
    .addColumn('id', raw(t.identity))
    .addColumn('key', raw(t.uuid), (c) => c.notNull())
    .addColumn('node_key', raw(t.uuid))
    .addColumn('cultures', raw(t.text))
    .addColumn('action', raw(t.varchar(16)), (c) => c.notNull())
    .addColumn('event_id', raw(t.bigint))
    .addColumn('workflow_key', raw(t.varchar(64)), (c) => c.notNull())
    .addColumn('workflow_version', raw(t.varchar(32)), (c) => c.notNull())
    .addColumn('workflow', raw(t.json), (c) => c.notNull())
    .addColumn('state', raw(t.varchar(16)), (c) => c.notNull())
    .addColumn('requested_by', raw(t.varchar(64)), (c) => c.notNull())
    .addColumn('requested_at', raw(t.timestamp), (c) => c.notNull())
    .addColumn('finished_at', raw(t.timestamp))
    .addColumn('schedule', raw(t.text))
    .execute()
  await db.q
    .insertInto(next as 'approval_request')
    .columns([...REQUEST_COLUMNS])
    .expression(db.q.selectFrom('approval_request').select([...REQUEST_COLUMNS]))
    .execute()
  await db.q.schema.dropTable('approval_request').execute()
  await db.q.schema.alterTable(next).renameTo('approval_request').execute()
  await db.q.schema
    .createIndex('ux_approval_request_key')
    .unique()
    .on('approval_request')
    .column('key')
    .execute()
  await db.q.schema
    .createIndex('ix_approval_request_node')
    .on('approval_request')
    .columns(['node_key', 'state'])
    .execute()
}

export const workspaceRequestsMigration: Migration = {
  from: STATE_AREA_NAMES,
  to: STATE_WORKSPACE_REQUESTS,
  name: 'AddWorkspaceRequests',
  kind: 'expand',
  release: '0.106.0',
  async up(db: Db) {
    const t = db.dialect.types
    const raw = (type: string) => sql.raw(type)
    await db.q.schema
      .createTable('workspace_request')
      .addColumn('id', raw(t.identity))
      .addColumn('key', raw(t.uuid), (c) => c.notNull())
      .addColumn('workspace_id', raw(t.integer), (c) => c.notNull())
      .addColumn('sent_by', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('note', raw(t.text))
      .addColumn('publish_at', raw(t.timestamp))
      .addColumn('accepted', raw(t.json))
      .addColumn('state', raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('outcome', raw(t.text))
      .addColumn('change_key', raw(t.varchar(64)))
      .addColumn('sent_at', raw(t.timestamp), (c) => c.notNull())
      .addColumn('finished_at', raw(t.timestamp))
      .execute()
    await db.q.schema
      .createIndex('ux_workspace_request_key')
      .unique()
      .on('workspace_request')
      .column('key')
      .execute()
    await db.q.schema
      .createIndex('ix_workspace_request_workspace')
      .on('workspace_request')
      .columns(['workspace_id', 'state'])
      .execute()
    if (db.dialect.name === 'sqlite') await pageOptionalOnSqlite(db)
    else
      await db.q.schema
        .alterTable('approval_request')
        .alterColumn('node_key', (c) => c.dropNotNull())
        .execute()
    await db.q.schema
      .alterTable('approval_request')
      .addColumn('workspace_request_id', raw(t.integer))
      .execute()
    await db.q.schema
      .createIndex('ix_approval_request_workspace')
      .on('approval_request')
      .column('workspace_request_id')
      .execute()
    await db.q.schema
      .alterTable('content_transfer_run')
      .addColumn('approvals', raw(t.json))
      .execute()
  },
}
