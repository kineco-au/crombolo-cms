/**
 * Migration 114 — a held push's decision keeps its comment (story 240): what the person who
 * approved or declined it said, answered with the job, so the person who pushed sees why.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_TEMPLATE_KEYS } from './template-keys.ts'

export const STATE_PUSH_DECISION_COMMENTS = '{3b7e5c19-0114-4f2a-8d6e-9c1a2b3d0114}'

export const pushDecisionCommentsMigration: Migration = {
  from: STATE_TEMPLATE_KEYS,
  to: STATE_PUSH_DECISION_COMMENTS,
  name: 'AddPushDecisionComments',
  kind: 'expand',
  release: '0.87.0',
  async up(db: Db) {
    await schemaOps(db).addColumn('remote_job', 'decision_comment', db.dialect.types.text)
  },
}
