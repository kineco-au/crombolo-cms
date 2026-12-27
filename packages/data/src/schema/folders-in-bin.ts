/**
 * Migration 179 — a Library folder in the recycle bin says where it was, and since when, as an item
 * does (story 930). One an earlier release moved out is marked as out, with all in it.
 */
import { ObjectTypes, SystemNodes } from '@crombolo/core'
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_RESTORED_AS_DRAFTS } from './restored-as-drafts.ts'

export const STATE_FOLDERS_IN_BIN = '{c41d7e58-0179-4f2a-8b96-e07a5d3c0179}'

export const foldersInBinMigration: Migration = {
  from: STATE_RESTORED_AS_DRAFTS,
  to: STATE_FOLDERS_IN_BIN,
  name: 'AddFoldersInBin',
  kind: 'expand',
  release: '0.116.0',
  async up(db: Db) {
    const { types } = db.dialect
    await schemaOps(db).addColumn('node', 'original_parent_id', types.integer)
    await schemaOps(db).addColumn('node', 'trashed_date', types.timestamp)
    const bin = `${SystemNodes.Root},${SystemNodes.ElementRecycleBin}`
    await db.q
      .updateTable('node')
      .set({ trashed: db.dialect.boolValue(false) as boolean })
      .where('trashed', '=', db.dialect.boolValue(true) as boolean)
      .where('node_object_type', 'in', [ObjectTypes.Element, ObjectTypes.ElementContainer])
      .where('path', 'not like', `${bin},%`)
      .execute()
  },
}
