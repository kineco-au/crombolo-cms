/**
 * Migration 134 — two settings a group gains with Umbraco 19's back office (story 277):
 * whether it changes what every language of a page shares, and where its blueprints start.
 * A group keeps what it had: shared fields with every language or the default one, and every
 * blueprint with Structure, where blueprints were.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { schemaOps } from '../schema-ops.ts'
import { STATE_SEARCH_SYNONYMS } from './search-synonyms.ts'

export const STATE_GROUP_SHARED_FIELDS = '{8b2d6f15-0134-4c9a-b7e3-2f5a9d1c0134}'

const ROOT_ID = -1

export const groupSharedFieldsMigration: Migration = {
  from: STATE_SEARCH_SYNONYMS,
  to: STATE_GROUP_SHARED_FIELDS,
  name: 'AddGroupSharedFieldsAndBlueprints',
  kind: 'expand',
  release: '0.103.0',
  async up(db: Db) {
    const ops = schemaOps(db)
    const t = db.dialect.types
    const yes = db.dialect.boolValue(true) as boolean
    await ops.addColumn('user_group', 'changes_shared_fields', t.boolean)
    await ops.addColumn('user_group', 'start_blueprint_id', t.integer)
    await ops.addColumn('user_group', 'start_blueprint_key', t.varchar(36))
    const withDefault = db.q
      .selectFrom('user_group_language as gl')
      .innerJoin('language as l', 'l.id', 'gl.language_id')
      .select('gl.user_group_id')
      .where('l.is_default', '=', yes)
    await db.q
      .updateTable('user_group')
      .set({ changes_shared_fields: db.dialect.boolValue(false) as boolean })
      .execute()
    await db.q
      .updateTable('user_group')
      .set({ changes_shared_fields: yes })
      .where((eb) =>
        eb.or([
          eb('has_access_to_all_languages', '=', yes),
          eb('alias', '=', 'admin'),
          eb('id', 'in', withDefault),
        ]),
      )
      .execute()
    await db.q
      .updateTable('user_group')
      .set({ start_blueprint_id: ROOT_ID })
      .where((eb) =>
        eb.or([
          eb('alias', '=', 'admin'),
          eb(
            'id',
            'in',
            eb
              .selectFrom('user_group_section')
              .select('user_group_id')
              .where('app_alias', '=', 'structure'),
          ),
        ]),
      )
      .execute()
  },
}
