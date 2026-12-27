/**
 * Migration 180 — the order of a type's compositions is kept (story 936). SQLite read them in the
 * order they were saved, which stands; elsewhere it is unknown until the next sync or save.
 */
import { sql } from 'kysely'
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_FOLDERS_IN_BIN } from './folders-in-bin.ts'

export const STATE_COMPOSITION_ORDER = '{c41d7e58-0180-4f2a-8b96-e07a5d3c0180}'

export const compositionOrderMigration: Migration = {
  from: STATE_FOLDERS_IN_BIN,
  to: STATE_COMPOSITION_ORDER,
  name: 'AddCompositionOrder',
  kind: 'expand',
  release: '0.116.0',
  async up(db: Db) {
    const { types, name } = db.dialect
    await schemaOps(db).addColumn(
      'content_type_composition',
      'sort_order',
      `${types.integer} NOT NULL DEFAULT 0`,
    )
    if (name !== 'sqlite') return
    await db.q
      .updateTable('content_type_composition')
      .set((eb) => ({
        sort_order: eb
          .selectFrom('content_type_composition as earlier')
          .select((e) => sql<number>`${e.fn.countAll()}`.as('n'))
          .whereRef(
            'earlier.child_content_type_id',
            '=',
            'content_type_composition.child_content_type_id',
          )
          .where(sql<boolean>`earlier.rowid < content_type_composition.rowid`),
      }))
      .execute()
  },
}
