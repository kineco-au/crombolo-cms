/**
 * Migration 176 — a rejection's thread (story 849): a thread may be on any item of a workspace
 * sent for approval, one an item, with `node_id` 0 where the item is no page; a mark names the
 * comment its note is. Each note made before starts its item's thread.
 * docs/comments.md, "A rejection's thread".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { threadNotes } from '../rejection-notes.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_TABLE_NAMES } from './table-names.ts'

export const STATE_REJECTION_THREADS = '{2f7c4e91-0176-4a3d-b8e5-90c16d5a0176}'

export const rejectionThreadsMigration: Migration = {
  from: STATE_TABLE_NAMES,
  to: STATE_REJECTION_THREADS,
  name: 'AddRejectionThreads',
  kind: 'expand',
  release: '0.114.0',
  async up(db: Db) {
    const t = db.dialect.types
    const ops = schemaOps(db)
    await ops.addColumn('page_comment_thread', 'item_kind', t.varchar(16))
    await ops.addColumn('page_comment_thread', 'item_key', t.varchar(255))
    await ops.addColumn('page_comment_thread', 'item_name', t.varchar(255))
    await ops.addColumn('workspace_mark', 'comment_id', t.varchar(36))
    await db.q.schema
      .createIndex('ux_page_comment_thread_item')
      .unique()
      .on('page_comment_thread')
      .columns(['workspace_id', 'item_kind', 'item_key'])
      .execute()
    await threadNotes(db)
  },
}
