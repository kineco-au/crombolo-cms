/**
 * Migration 188 — `public_blob`: the bytes of public files kept for workspaces, changes and undos,
 * by the hash of the line that names them (story 1221). docs/data-model.md.
 *
 * The line isn't in `file_blob`, so a server of 0.117 finds its text lost and refuses to publish it.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_SERVER_PLACE } from './server-place.ts'

export const STATE_PUBLIC_BLOBS = '{41f7c8d2-0188-4b9e-8a35-c6d90e2f0188}'

export const publicBlobsMigration: Migration = {
  from: STATE_SERVER_PLACE,
  to: STATE_PUBLIC_BLOBS,
  name: 'AddPublicBlobs',
  kind: 'expand',
  release: '0.118.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('public_blob')
      .addColumn('hash', sql.raw(t.varchar(64)), (c) => c.primaryKey())
      .addColumn('sha256', sql.raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('size', sql.raw(t.bigint), (c) => c.notNull())
      // Its key in the media store; null where only its line is known, as of a file another site replaced.
      .addColumn('stored_as', sql.raw(t.varchar(255)))
      .addColumn('stored_at', sql.raw(t.timestamp), (c) => c.notNull())
      .execute()
  },
}
