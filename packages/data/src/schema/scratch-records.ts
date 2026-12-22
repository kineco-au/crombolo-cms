/**
 * Migration 155 — the scratch store (story 726): what an action wrapped in `interceptable`
 * wrote off the live site, one row a page or member, kept for the tester's visit and apart from
 * the live tables; `workspace` is the workspace's key, empty for Main's preview. Shared by every
 * node of a site; destroyed an hour after the visit's last request, at Exit preview, and when
 * its workspace is merged or discarded.
 * docs/rendering.md, "Performed only on the live site".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_JOB_PLACES } from './job-places.ts'

export const STATE_SCRATCH_RECORDS = '{6b2d8e41-0155-4c7a-9f3e-8a1d5c2b0155}'

export const scratchRecordsMigration: Migration = {
  from: STATE_JOB_PLACES,
  to: STATE_SCRATCH_RECORDS,
  name: 'AddScratchRecords',
  kind: 'expand',
  release: '0.108.0',
  async up(db: Db) {
    const t = db.dialect.types
    const raw = (type: string) => sql.raw(type)
    await db.q.schema
      .createTable('scratch_record')
      .addColumn('id', raw(t.identity))
      .addColumn('visit', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('workspace', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('kind', raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('record_key', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('email', raw(t.varchar(255)))
      .addColumn('username', raw(t.varchar(255)))
      .addColumn('data', raw(t.text), (c) => c.notNull())
      .addColumn('made_at', raw(t.timestamp), (c) => c.notNull())
      .addColumn('seen_at', raw(t.timestamp), (c) => c.notNull())
      .execute()
    await db.q.schema
      .createIndex('ux_scratch_record')
      .unique()
      .on('scratch_record')
      .columns(['visit', 'workspace', 'kind', 'record_key'])
      .execute()
    await db.q.schema
      .createIndex('ix_scratch_record_seen')
      .on('scratch_record')
      .columns(['seen_at'])
      .execute()
    await db.q.schema
      .createIndex('ix_scratch_record_workspace')
      .on('scratch_record')
      .columns(['workspace'])
      .execute()
  },
}
