/**
 * Migration 140 — every area and permission is named as it is shown (story 663): each group's
 * areas and verbs, and each CI rule's verbs, are rewritten from the names before to the ones
 * that replaced them. A group already holding the new name loses the old row.
 *
 * The names are written out here, not read from `@crombolo/core`, whose table of them goes at
 * 1.0 (story 619). Statements only, never a read, so an upgrade can be planned before it runs.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_REMOTE_TRUST_GROUPS } from './remote-trust-groups.ts'

export const STATE_AREA_NAMES = '{7d4b2e16-0140-4c9a-a5f8-3b6e1d9c0140}'

/** Each area as a group stored it, and as it stores it now. */
export const AREAS_RENAMED_IN_140: ReadonlyArray<readonly [string, string]> = [
  ['content', 'site'],
  ['structure', 'types'],
  ['components', 'code'],
  ['workflow', 'approvals'],
]

/** Each verb as a group or a CI rule stored it, and as it stores it now. */
export const VERBS_RENAMED_IN_140: ReadonlyArray<readonly [string, string]> = [
  ['Crombolo.Remote.ApplyStructure', 'Crombolo.Remote.ApplyTypes'],
  ['Crombolo.CliTokens.Create', 'Crombolo.Tokens.Create'],
]

export const areaNamesMigration: Migration = {
  from: STATE_REMOTE_TRUST_GROUPS,
  to: STATE_AREA_NAMES,
  name: 'RenameAreasAndPermissions',
  kind: 'expand',
  release: '0.105.0',
  async up(db: Db) {
    for (const [before, after] of AREAS_RENAMED_IN_140) {
      await db.q
        .deleteFrom('user_group_section')
        .where('app_alias', '=', before)
        .where('user_group_id', 'in', (eb) =>
          eb
            .selectFrom('user_group_section')
            .select('user_group_id')
            .where('app_alias', '=', after),
        )
        .execute()
      await db.q
        .updateTable('user_group_section')
        .set({ app_alias: after })
        .where('app_alias', '=', before)
        .execute()
    }
    for (const [before, after] of VERBS_RENAMED_IN_140) {
      await db.q
        .deleteFrom('user_group_permission')
        .where('permission', '=', before)
        .where('user_group_key', 'in', (eb) =>
          eb
            .selectFrom('user_group_permission')
            .select('user_group_key')
            .where('permission', '=', after),
        )
        .execute()
      await db.q
        .updateTable('user_group_permission')
        .set({ permission: after })
        .where('permission', '=', before)
        .execute()
      await db.q
        .deleteFrom('user_group_granular_permission as g')
        .where('g.permission', '=', before)
        .where((eb) =>
          eb.exists(
            eb
              .selectFrom('user_group_granular_permission as h')
              .select('h.id')
              .whereRef('h.user_group_key', '=', 'g.user_group_key')
              .whereRef('h.unique_id', '=', 'g.unique_id')
              .whereRef('h.context', '=', 'g.context')
              .where('h.permission', '=', after),
          ),
        )
        .execute()
      await db.q
        .updateTable('user_group_granular_permission')
        .set({ permission: after })
        .where('permission', '=', before)
        .execute()
      // A rule's verbs are a JSON list in text, and a verb is quoted whole in it.
      await db.q
        .updateTable('remote_trust_rule')
        .set({
          permissions: sql<string>`replace(permissions, ${JSON.stringify(before)}, ${JSON.stringify(after)})`,
        })
        .execute()
    }
  },
}
