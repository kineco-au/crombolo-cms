/**
 * Migration 139 — a CI trust rule acts as user groups (story 655): applying a change asks what
 * merging it asks, so a rule is given the areas, start places and languages of the groups it
 * names. A rule naming none is held to nothing it may change.
 */

import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_AGENT_SIGN_IN } from './agent-sign-in.ts'

export const STATE_REMOTE_TRUST_GROUPS = '{5c2e9a41-0139-4f7d-b8e3-6a1d4c7f0139}'

export const remoteTrustGroupsMigration: Migration = {
  from: STATE_AGENT_SIGN_IN,
  to: STATE_REMOTE_TRUST_GROUPS,
  name: 'AddRemoteTrustRuleGroups',
  kind: 'expand',
  release: '0.105.0',
  async up(db: Db) {
    await db.q.schema
      .alterTable('remote_trust_rule')
      .addColumn('group_keys', sql.raw(db.dialect.types.json))
      .execute()
  },
}
