/**
 * Migration 138 — a person's own agent signs in to the site's MCP endpoint (story 643): the
 * agents that registered themselves (RFC 7591), and each sign-in a person is asked to allow,
 * with the PKCE challenge, the address it returns to, what it may do and the code it is given.
 * An allowed agent's session is listed with the person's signed-in devices.
 */

import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_MAIN_WORKSPACE } from './main-workspace.ts'

export const STATE_AGENT_SIGN_IN = '{8d3a6f15-0138-4b2e-a7c9-1f5e3d8b0138}'

export const agentSignInMigration: Migration = {
  from: STATE_MAIN_WORKSPACE,
  to: STATE_AGENT_SIGN_IN,
  name: 'AddAgentSignIn',
  kind: 'expand',
  release: '0.104.0',
  async up(db: Db) {
    const t = db.dialect.types
    await db.q.schema
      .createTable('agent_client')
      .addColumn('client_id', sql.raw(t.varchar(64)), (c) => c.primaryKey())
      .addColumn('client_name', sql.raw(t.varchar(255)), (c) => c.notNull())
      .addColumn('redirect_uris', sql.raw(t.text), (c) => c.notNull())
      .addColumn('create_date', sql.raw(t.timestamp), (c) => c.notNull())
      .execute()
    await db.q.schema
      .createTable('agent_authorization')
      .addColumn('id', sql.raw(t.identity))
      .addColumn('request_id', sql.raw(t.varchar(64)), (c) => c.notNull().unique())
      .addColumn('client_id', sql.raw(t.varchar(64)), (c) => c.notNull())
      .addColumn('redirect_uri', sql.raw(t.text), (c) => c.notNull())
      .addColumn('state', sql.raw(t.text))
      .addColumn('code_challenge', sql.raw(t.varchar(128)), (c) => c.notNull())
      .addColumn('tool_set', sql.raw(t.varchar(16)))
      .addColumn('status', sql.raw(t.varchar(16)), (c) => c.notNull())
      .addColumn('code_hash', sql.raw(t.varchar(64)), (c) => c.unique())
      .addColumn('user_id', sql.raw(t.integer), (c) => c.references('user_account.id'))
      .addColumn('expires_at', sql.raw(t.timestamp), (c) => c.notNull())
      .addColumn('create_date', sql.raw(t.timestamp), (c) => c.notNull())
      .execute()
  },
}
