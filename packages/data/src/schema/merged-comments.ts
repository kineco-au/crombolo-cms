/**
 * Migration 143 — a merged workspace's comments kept (story 675): each thread names the change
 * its workspace's merge made, so it stays with the page, read only, listed with that change on
 * the page's Info tab. docs/comments.md, "Where a thread lives".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_WORKSPACE_MARKS } from './workspace-marks.ts'

export const STATE_MERGED_COMMENTS = '{8d2f4b19-0143-4e7a-9c56-1a3e7f0b0143}'

export const mergedCommentsMigration: Migration = {
  from: STATE_WORKSPACE_MARKS,
  to: STATE_MERGED_COMMENTS,
  name: 'AddMergedComments',
  kind: 'expand',
  release: '0.106.0',
  async up(db: Db) {
    await db.q.schema
      .alterTable('page_comment_thread')
      .addColumn('change_id', sql.raw(db.dialect.types.varchar(36)))
      .execute()
    await db.q.schema
      .createIndex('ix_page_comment_thread_change')
      .on('page_comment_thread')
      .columns(['node_id', 'change_id'])
      .execute()
  },
}
