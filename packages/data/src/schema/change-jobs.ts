/**
 * Migration 189 — `remote_job` holds the making, publishing and undoing of a change too (story
 * 1257): what the request would have been answered, the key its client gave it, how often it says
 * that it is alive, and that its work was committed. docs/remote-protocol.md, "Jobs for changes".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_PUBLIC_BLOBS } from './public-blobs.ts'

export const STATE_CHANGE_JOBS = '{d27a9e46-0189-4c5b-b1f3-7e08c4a60189}'

export const changeJobsMigration: Migration = {
  from: STATE_PUBLIC_BLOBS,
  to: STATE_CHANGE_JOBS,
  name: 'AddChangeJobs',
  kind: 'expand',
  release: '0.118.0',
  async up(db: Db) {
    const t = db.dialect.types
    const ops = schemaOps(db)
    await ops.addColumn('remote_job', 'answer', t.text)
    await ops.addColumn('remote_job', 'request_key', t.varchar(64))
    await ops.addColumn('remote_job', 'request', t.varchar(64))
    // Null for one begun by a server that says nothing between two steps.
    await ops.addColumn('remote_job', 'beat_seconds', t.integer)
    await ops.addColumn('remote_job', 'marked_at', t.timestamp)
    await ops.addColumn('remote_job', 'made', t.text)
    await ops.addIndex('ux_remote_job_request', 'remote_job', ['requested_by', 'request_key'], true)
  },
}
