/**
 * Migration 175 — whose picture a person's is (story 868): their own or their sign-in service's,
 * the service's beside it, and replaced files still to be deleted.
 * docs/data-model.md, "A person's picture".
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_REJECTION_THREADS } from './rejection-threads.ts'

export const STATE_PERSON_PICTURES = '{7c3e9a15-0175-4d68-9b2f-41a7e8c60175}'

export const personPicturesMigration: Migration = {
  from: STATE_REJECTION_THREADS,
  to: STATE_PERSON_PICTURES,
  name: 'AddPersonPictures',
  kind: 'expand',
  release: '0.116.0',
  async up(db: Db) {
    const t = db.dialect.types
    const ops = schemaOps(db)
    await ops.addColumn(
      'user_account',
      'own_picture',
      `${t.boolean} NOT NULL DEFAULT ${db.dialect.name === 'postgres' ? 'FALSE' : '0'}`,
    )
    await ops.addColumn('user_account', 'service_picture', t.text)
    await ops.addColumn('user_account', 'service_picture_from', t.varchar(255))
    await ops.addColumn('user_account', 'service_picture_hash', t.varchar(64))
    await ops.addColumn('user_account', 'picture_left', t.text)
  },
}
