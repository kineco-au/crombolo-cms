/**
 * Migration 186 — work that writes the database and files, noted until its last step is done
 * (story 1097). docs/architecture.md, "Work that writes the database and files".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_PUBLISH_REQUESTS } from './publish-requests.ts'

export const STATE_UNFINISHED_WORK = '{d3a96e14-0186-4f52-8b7c-61f0c2e90186}'

export const unfinishedWorkMigration: Migration = {
  from: STATE_PUBLISH_REQUESTS,
  to: STATE_UNFINISHED_WORK,
  name: 'AddUnfinishedWork',
  kind: 'expand',
  release: '0.118.0',
  async up(db: Db) {
    const t = db.dialect.types
    const raw = (type: string) => sql.raw(type)
    await db.q.schema
      .createTable('unfinished_work')
      .addColumn('id', raw(t.identity))
      .addColumn('kind', raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('payload', raw(t.text), (c) => c.notNull())
      .addColumn('made', raw(t.boolean), (c) => c.notNull())
      .addColumn('steps_done', raw(t.text), (c) => c.notNull())
      .addColumn('work_mark', raw(t.text))
      .addColumn('place', raw(t.varchar(36)))
      .addColumn('problem', raw(t.text))
      .addColumn('noted_at', raw(t.timestamp), (c) => c.notNull())
      .addColumn('touched_at', raw(t.timestamp), (c) => c.notNull())
      .execute()
  },
}
