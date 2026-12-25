/**
 * Migration 169 — developer reports (story 799): what drew a page, one row a report, kept a few
 * minutes for the person who asked for it and shared by every node of a site.
 * docs/rendering.md, "What drew a page".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_WORKSPACE_RELEASES } from './workspace-releases.ts'

export const STATE_DEVELOPER_REPORTS = '{8c4e1b70-0169-4d2a-9b6f-5e3a7d1c0169}'

export const developerReportsMigration: Migration = {
  from: STATE_WORKSPACE_RELEASES,
  to: STATE_DEVELOPER_REPORTS,
  name: 'AddDeveloperReports',
  kind: 'expand',
  release: '0.112.0',
  async up(db: Db) {
    const t = db.dialect.types
    const raw = (type: string) => sql.raw(type)
    await db.q.schema
      .createTable('developer_report')
      .addColumn('id', raw(t.identity))
      .addColumn('report_key', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('person', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('data', raw(t.text), (c) => c.notNull())
      .addColumn('made_at', raw(t.timestamp), (c) => c.notNull())
      .execute()
    await db.q.schema
      .createIndex('ux_developer_report_key')
      .unique()
      .on('developer_report')
      .column('report_key')
      .execute()
    await db.q.schema
      .createIndex('ix_developer_report_person')
      .on('developer_report')
      .columns(['person', 'made_at'])
      .execute()
    await db.q.schema
      .createIndex('ix_developer_report_made')
      .on('developer_report')
      .column('made_at')
      .execute()
  },
}
