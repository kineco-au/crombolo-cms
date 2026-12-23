/**
 * Migration 161 — which work an entry's answers were handed to (story 764): a job says the piece
 * of work that queued it, and `entry_work` the entries that work was about, so that deleting one
 * deletes what holds its answers. Null for a job no visitor's answers were near.
 * docs/forms.md, "Deleting an entry".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_HANDLER_RUNS_EMPTIED } from './handler-runs-emptied.ts'

export const STATE_ENTRY_WORK = '{b2e94d16-0161-4f7c-9a38-5c1f7e6d0161}'

export const entryWorkMigration: Migration = {
  from: STATE_HANDLER_RUNS_EMPTIED,
  to: STATE_ENTRY_WORK,
  name: 'AddEntryWork',
  kind: 'expand',
  release: '0.109.0',
  async up(db: Db) {
    const id = db.dialect.types.varchar(64)
    const ops = schemaOps(db)
    await ops.addColumn('job', 'work', id)
    await ops.addIndex('ix_job_work', 'job', ['work'])
    await db.q.schema
      .createTable('entry_work')
      .addColumn('entry_id', sql.raw(id), (c) => c.notNull())
      .addColumn('work', sql.raw(id), (c) => c.notNull())
      .addPrimaryKeyConstraint('pk_entry_work', ['entry_id', 'work'])
      .execute()
    await ops.addIndex('ix_entry_work_work', 'entry_work', ['work'])
  },
}
