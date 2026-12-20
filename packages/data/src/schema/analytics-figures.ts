/**
 * Migration 149 — an analytics tool's figures kept (story 602): the answer to each question asked
 * of it, by a hash of the setup and the question, and when it was asked. Kept so several servers
 * and people share one answer for a while, and the last answer can be shown when the tool is down.
 */

import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_ROLLED_BACK_TO } from './rolled-back-to.ts'

export const STATE_ANALYTICS_FIGURES = '{3e9c71a2-0149-4f6d-b8a5-2c7e4d1f0149}'

export const analyticsFiguresMigration: Migration = {
  from: STATE_ROLLED_BACK_TO,
  to: STATE_ANALYTICS_FIGURES,
  name: 'AddAnalyticsFigures',
  kind: 'expand',
  release: '0.106.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('analytics_figure')
      .addColumn('question', sql.raw(t.varchar(64)), (c) => c.primaryKey())
      .addColumn('answer', sql.raw(t.text), (c) => c.notNull())
      .addColumn('asked_at', sql.raw(t.timestamp), (c) => c.notNull())
      .execute()
  },
}
