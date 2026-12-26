/**
 * Migration 176 — the handle a person is mentioned by (story 869), given to everyone who signs
 * in, and in a mention the one it was written with. docs/data-model.md, "A person's handle".
 */
import type { Db } from '../database.ts'
import { giveHandles } from '../handles.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_PERSON_PICTURES } from './person-pictures.ts'

export const STATE_USER_HANDLES = '{2b8d61f4-0176-4c3a-8e57-9d04c6a10176}'

export const userHandlesMigration: Migration = {
  from: STATE_PERSON_PICTURES,
  to: STATE_USER_HANDLES,
  name: 'AddUserHandles',
  kind: 'expand',
  release: '0.116.0',
  async up(db: Db) {
    const ops = schemaOps(db)
    const handle = db.dialect.types.varchar(30)
    await ops.addColumn('user_account', 'handle', handle)
    await ops.addColumn('page_comment_told', 'handle', handle)
    await ops.addIndex('ux_user_account_handle', 'user_account', ['handle'], true)
    await giveHandles(db)
  },
}
