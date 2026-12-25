/**
 * Migration 170 — how a back-office session was signed in (story 809): `password`, or
 * `provider:<id>` for an identity provider. Null for one from before, and for anything but a browser's.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_DEVELOPER_REPORTS } from './developer-reports.ts'

export const STATE_SESSION_SIGNED_IN_WITH = '{3e9a6c15-0170-4b7d-8f42-c1d05b8e0170}'

export const sessionSignedInWithMigration: Migration = {
  from: STATE_DEVELOPER_REPORTS,
  to: STATE_SESSION_SIGNED_IN_WITH,
  name: 'AddSessionSignedInWith',
  kind: 'expand',
  release: '0.112.0',
  async up(db: Db) {
    await schemaOps(db).addColumn(
      'user_login_session',
      'signed_in_with',
      db.dialect.types.varchar(255),
    )
  },
}
