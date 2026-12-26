/**
 * Migration 174 — Data is Custom tables (story 855): each group and CI rule holding a name
 * from before is given the new one beside it, as migration 165 does, and nobody anything they
 * did not have. docs/packaging-and-upgrades.md, "Names renamed while two releases run".
 *
 * The names are written out here, not read from `@crombolo/core`. Statements only, never a
 * read, so an upgrade can be planned before it runs.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { sql } from '../query.ts'
import { STATE_MEDIA_LANGUAGES } from './media-languages.ts'
import { verbsBeside } from './published-names.ts'

export const STATE_TABLE_NAMES = '{5b1f9d36-0174-4e8a-a2c7-6d0e4b8f0174}'

/** Each area as a group stored it, and as it is stored now. */
export const AREAS_RENAMED_IN_174: ReadonlyArray<readonly [string, string]> = [['data', 'tables']]

/** Each verb as a group or a CI rule stored it, and as it is stored now. */
export const VERBS_RENAMED_IN_174: ReadonlyArray<readonly [string, string]> = [
  ['Crombolo.Data.Sensitive', 'Crombolo.Tables.Personal'],
]

export const tableNamesMigration: Migration = {
  from: STATE_MEDIA_LANGUAGES,
  to: STATE_TABLE_NAMES,
  name: 'AddCustomTablesNames',
  kind: 'expand',
  release: '0.114.0',
  async up(db: Db) {
    for (const [was, now] of AREAS_RENAMED_IN_174)
      await db.q
        .insertInto('user_group_section')
        .columns(['user_group_id', 'app_alias'])
        .expression((eb) =>
          eb
            .selectFrom('user_group_section as g')
            .select(['g.user_group_id', sql.lit(now).as('app_alias')])
            .distinct()
            .where('g.app_alias', '=', was)
            .where('g.user_group_id', 'not in', (held) =>
              held
                .selectFrom('user_group_section')
                .select('user_group_id')
                .where('app_alias', '=', now),
            ),
        )
        .execute()
    await verbsBeside(db, VERBS_RENAMED_IN_174)
  },
}
