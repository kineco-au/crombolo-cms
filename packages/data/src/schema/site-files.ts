/**
 * Migration 116 — the site's files are listed by hash, as a workspace's are (story 493).
 * `site_file` is each file Shared holds now, by its path and the hash its text is kept
 * under in `file_blob`; `site_file_state` says the list has been taken, and which tree it
 * is. A tree is the whole list, kept once under a hash of its lines (`file_tree`,
 * `file_tree_entry`), and each change names the tree it left (`tree_hash`).
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_PUBLISH_VERSION_NAMES } from './publish-version-names.ts'

export const STATE_SITE_FILES = '{6d3b9f82-0116-4c4e-8a57-8e2f1b3d0116}'

/** The tables the migration adds, dependants first, for a rewind to drop. */
export const SITE_FILE_TABLES = [
  'file_tree_entry',
  'file_tree',
  'site_file_state',
  'site_file',
] as const

export const siteFilesMigration: Migration = {
  from: STATE_PUBLISH_VERSION_NAMES,
  to: STATE_SITE_FILES,
  name: 'AddSiteFiles',
  kind: 'expand',
  release: '0.92.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('site_file')
      .addColumn('path', sql.raw(t.varchar(512)), (c) => c.primaryKey())
      .addColumn('hash', sql.raw(t.varchar(64)), (c) => c.notNull())
      .execute()
    await db.q.schema
      .createTable('site_file_state')
      .addColumn('id', sql.raw(t.integer), (c) => c.primaryKey())
      .addColumn('tree_hash', sql.raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('taken_at', sql.raw(t.timestamp), (c) => c.notNull())
      .execute()
    await db.q.schema
      .createTable('file_tree')
      .addColumn('hash', sql.raw(t.varchar(64)), (c) => c.primaryKey())
      .addColumn('files', sql.raw(t.integer), (c) => c.notNull())
      .execute()
    await db.q.schema
      .createTable('file_tree_entry')
      .addColumn('tree_hash', sql.raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('path', sql.raw(t.varchar(512)), (c) => c.notNull())
      .addColumn('hash', sql.raw(t.varchar(64)), (c) => c.notNull())
      .addPrimaryKeyConstraint('pk_file_tree_entry', ['tree_hash', 'path'])
      .execute()
    await db.q.schema
      .alterTable('content_transfer_run')
      .addColumn('tree_hash', sql.raw(t.varchar(64)))
      .execute()
  },
}
