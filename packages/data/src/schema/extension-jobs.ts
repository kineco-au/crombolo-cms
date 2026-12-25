/**
 * Migration 171 — what a site's host is putting in place or taking out (story 824): one row a
 * job, the latest for each extension. `open_id` and `open_name` hold the extension while its job
 * is under way and are null after, so the database lets no second one start.
 * docs/bundles.md, "The Marketplace through the host".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_SESSION_SIGNED_IN_WITH } from './session-signed-in-with.ts'

export const STATE_EXTENSION_JOBS = '{b27d5f04-0171-4e8c-a3d9-6f1e08c40171}'

export const extensionJobsMigration: Migration = {
  from: STATE_SESSION_SIGNED_IN_WITH,
  to: STATE_EXTENSION_JOBS,
  name: 'AddExtensionJobs',
  kind: 'expand',
  release: '0.112.0',
  async up(db: Db) {
    const t = db.dialect.types
    const raw = (type: string) => sql.raw(type)
    await db.q.schema
      .createTable('extension_job')
      .addColumn('id', raw(t.identity))
      .addColumn('job_key', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('kind', raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('extension_id', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('package_name', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('title', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('version', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('from_version', raw(t.varchar(255)))
      .addColumn('open_id', raw(t.varchar(255)))
      .addColumn('open_name', raw(t.varchar(255)))
      .addColumn('agreed', raw(t.text), (c) => c.notNull())
      .addColumn('carried', raw(t.text), (c) => c.notNull())
      .addColumn('asked_by_key', raw(t.varchar(64)))
      .addColumn('asked_by_name', raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('asked_by_email', raw(t.varchar(255)))
      .addColumn('asked_at', raw(t.timestamp), (c) => c.notNull())
      .addColumn('state', raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('message', raw(t.text))
      .addColumn('reasons', raw(t.text), (c) => c.notNull())
      .addColumn('answered_at', raw(t.timestamp), (c) => c.notNull())
      .addColumn('next_at', raw(t.timestamp), (c) => c.notNull())
      .addColumn('claim', raw(t.varchar(64)))
      .addColumn('claimed_until', raw(t.timestamp))
      .addColumn('ended_at', raw(t.timestamp))
      .addColumn('ended_by', raw(t.varchar(255)))
      .execute()
    for (const column of ['job_key', 'open_id', 'open_name'] as const)
      await db.q.schema
        .createIndex(`ux_extension_job_${column}`)
        .unique()
        .on('extension_job')
        .column(column)
        .execute()
  },
}
