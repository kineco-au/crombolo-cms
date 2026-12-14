/**
 * Migration 121 — a customer's sign-in through the shop (story 573): the shop's access
 * and refresh tokens for one member's sign-in on one device, each sealed with the site's
 * secret key, so a database dump alone reveals none. The member's ticket names its key.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_COMMERCE_HANDLES } from './commerce-handles.ts'

export const STATE_COMMERCE_CUSTOMER_SIGN_INS = '{5c71e0b2-0121-4f3a-9d84-2b6e0a1c0121}'

export const commerceCustomerSignInsMigration: Migration = {
  from: STATE_COMMERCE_HANDLES,
  to: STATE_COMMERCE_CUSTOMER_SIGN_INS,
  name: 'AddCommerceCustomerSignIns',
  kind: 'expand',
  release: '0.99.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('commerce_customer_sign_in')
      .addColumn('key', sql.raw(t.varchar(36)), (c) => c.primaryKey())
      .addColumn('member_key', sql.raw(t.varchar(36)), (c) => c.notNull())
      .addColumn('access_sealed', sql.raw(t.text), (c) => c.notNull())
      .addColumn('refresh_sealed', sql.raw(t.text))
      .addColumn('expires_at', sql.raw(t.timestamp))
      .addColumn('created_at', sql.raw(t.timestamp), (c) => c.notNull())
      .execute()
    await db.q.schema
      .createIndex('ix_commerce_customer_sign_in_member')
      .on('commerce_customer_sign_in')
      .column('member_key')
      .execute()
  },
}
