/**
 * Migration 177 — what each unanswered conflict of a page is still compared with, once another of
 * its conflicts is answered (story 907). docs/data-model.md, "A conflict left unanswered".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_USER_HANDLES } from './user-handles.ts'

export const STATE_KEPT_BASES = '{5e0a73c9-0177-4b12-9d6e-c83f1b7a0177}'

export const keptBasesMigration: Migration = {
  from: STATE_USER_HANDLES,
  to: STATE_KEPT_BASES,
  name: 'AddKeptBases',
  kind: 'expand',
  release: '0.116.0',
  async up(db: Db) {
    await schemaOps(db).addColumn('workspace_document', 'kept_bases', db.dialect.types.text)
  },
}
