/**
 * Migration 128 — the shop's ID token for a customer's sign-in (story 578), sealed as its
 * other tokens are: Shopify ends its own session only when given it back. Null for a
 * sign-in made before this.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_PROPERTY_AFTER_VERSION } from './property-after-version.ts'

export const STATE_COMMERCE_ID_TOKENS = '{3e9a57c4-0128-4d1b-8f62-6a0c9b7d0128}'

export const commerceIdTokensMigration: Migration = {
  from: STATE_PROPERTY_AFTER_VERSION,
  to: STATE_COMMERCE_ID_TOKENS,
  name: 'AddCommerceIdTokens',
  kind: 'expand',
  release: '0.101.2',
  async up(db: Db) {
    await schemaOps(db).addColumn('commerce_customer_sign_in', 'id_sealed', db.dialect.types.text)
  },
}
