/**
 * Migration 124 — comments on a page (story 583): threads on the page or one of its
 * properties, held by the workspace they were written in (null for Shared), their comments,
 * who was told of each and when they read it, and who asked for an e-mail of theirs.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_CHANGE_PUBLISHED_BEFORE } from './change-published-before.ts'

export const STATE_PAGE_COMMENTS = '{e3b5a7d4-0124-4c62-8f0b-95d1c7a40124}'

export const pageCommentsMigration: Migration = {
  from: STATE_CHANGE_PUBLISHED_BEFORE,
  to: STATE_PAGE_COMMENTS,
  name: 'AddPageComments',
  kind: 'expand',
  release: '0.100.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('page_comment_thread')
      .addColumn('id', sql.raw(t.varchar(36)), (c) => c.primaryKey())
      .addColumn('node_id', sql.raw(t.integer), (c) => c.notNull())
      .addColumn('workspace_id', sql.raw(t.integer))
      .addColumn('property_alias', sql.raw(t.varchar(255)))
      .addColumn('language_id', sql.raw(t.integer))
      .addColumn('created_at', sql.raw(t.timestamp), (c) => c.notNull())
      .addColumn('resolved_at', sql.raw(t.timestamp))
      .addColumn('resolved_by', sql.raw(t.varchar(36)))
      .execute()
    await db.q.schema
      .createIndex('ix_page_comment_thread_node')
      .on('page_comment_thread')
      .columns(['node_id', 'workspace_id'])
      .execute()
    await db.q.schema
      .createIndex('ix_page_comment_thread_workspace')
      .on('page_comment_thread')
      .column('workspace_id')
      .execute()
    await db.q.schema
      .createTable('page_comment')
      .addColumn('id', sql.raw(t.varchar(36)), (c) => c.primaryKey())
      .addColumn('thread_id', sql.raw(t.varchar(36)), (c) => c.notNull())
      .addColumn('author_key', sql.raw(t.varchar(36)), (c) => c.notNull())
      .addColumn('author_name', sql.raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('text', sql.raw(t.text), (c) => c.notNull())
      .addColumn('created_at', sql.raw(t.timestamp), (c) => c.notNull())
      .addColumn('edited_at', sql.raw(t.timestamp))
      .execute()
    await db.q.schema
      .createIndex('ix_page_comment_thread_id')
      .on('page_comment')
      .column('thread_id')
      .execute()
    await db.q.schema
      .createTable('page_comment_told')
      .addColumn('comment_id', sql.raw(t.varchar(36)), (c) => c.notNull())
      .addColumn('user_key', sql.raw(t.varchar(36)), (c) => c.notNull())
      .addColumn('reason', sql.raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('read_at', sql.raw(t.timestamp))
      .addPrimaryKeyConstraint('pk_page_comment_told', ['comment_id', 'user_key'])
      .execute()
    await db.q.schema
      .createIndex('ix_page_comment_told_user')
      .on('page_comment_told')
      .columns(['user_key', 'read_at'])
      .execute()
    await db.q.schema
      .createTable('page_comment_email')
      .addColumn('user_key', sql.raw(t.varchar(36)), (c) => c.primaryKey())
      .execute()
  },
}
