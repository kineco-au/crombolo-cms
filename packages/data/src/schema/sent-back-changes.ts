/**
 * Migration 110 — the changes a site sent back to where a staged change was made (story
 * 458), each with the send-back that carried it, so a change is sent back once.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_WORKSPACE_COLOUR } from './workspace-colour.ts'

export const STATE_SENT_BACK_CHANGES = '{3b7d2e94-0110-4c58-9a1f-6e2d8c4b0110}'

export const sentBackChangesMigration: Migration = {
  from: STATE_WORKSPACE_COLOUR,
  to: STATE_SENT_BACK_CHANGES,
  name: 'AddSentBackChanges',
  kind: 'expand',
  release: '0.86.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('sent_back_change')
      .addColumn('change_key', sql.raw(t.varchar(36)), (c) => c.notNull())
      .addColumn('sent_in', sql.raw(t.varchar(36)), (c) => c.notNull())
      .addColumn('sent_in_name', sql.raw(t.varchar(255)))
      .addColumn('sent_at', sql.raw(t.timestamp), (c) => c.notNull())
      .addPrimaryKeyConstraint('pk_sent_back_change', ['change_key', 'sent_in'])
      .execute()
  },
}
