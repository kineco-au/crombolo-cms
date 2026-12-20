/**
 * Migration 146 — an administrator's publish without approval told to the approvers it
 * passed over (story 672): one row per person told, which stays in their Inbox until they
 * read it. docs/workflows.md, "Publishing without approval".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_WORKFLOWS_IN_MAIN } from './workflows-in-main.ts'

export const STATE_APPROVAL_NOTICES = '{7c4e2a91-0146-4b3d-8e5f-2a9d6c1b0146}'

export const approvalNoticesMigration: Migration = {
  from: STATE_WORKFLOWS_IN_MAIN,
  to: STATE_APPROVAL_NOTICES,
  name: 'AddApprovalNotices',
  kind: 'expand',
  release: '0.106.0',
  async up(db: Db) {
    const t = db.dialect.types
    const raw = (type: string) => sql.raw(type)
    await db.q.schema
      .createTable('approval_notice')
      .addColumn('id', raw(t.identity))
      .addColumn('to_key', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('subject_kind', raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('subject_key', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('subject_name', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('workflows', raw(t.text), (c) => c.notNull())
      .addColumn('reason', raw(t.text), (c) => c.notNull())
      .addColumn('by_key', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('by_name', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('noticed_at', raw(t.timestamp), (c) => c.notNull())
      .addColumn('read_at', raw(t.timestamp))
      .execute()
    await db.q.schema
      .createIndex('ix_approval_notice_to')
      .on('approval_notice')
      .columns(['to_key', 'read_at'])
      .execute()
  },
}
