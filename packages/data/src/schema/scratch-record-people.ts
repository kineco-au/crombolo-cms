/**
 * Migration 156 — whose a scratch record is (story 734): the back-office person whose post
 * kept it, by their user key, so a workspace's page lists a person's own temporary records
 * and nobody else's. A link's holder is nobody's: their records are on no page.
 * docs/rendering.md, "Performed only on the live site".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_SCRATCH_RECORDS } from './scratch-records.ts'

export const STATE_SCRATCH_RECORD_PEOPLE = '{8e4a1c37-0156-4b2d-a6f9-3d7c0b5e0156}'

export const scratchRecordPeopleMigration: Migration = {
  from: STATE_SCRATCH_RECORDS,
  to: STATE_SCRATCH_RECORD_PEOPLE,
  name: 'AddScratchRecordPeople',
  kind: 'expand',
  release: '0.108.0',
  async up(db: Db) {
    await schemaOps(db).addColumn('scratch_record', 'person', db.dialect.types.varchar(64))
  },
}
