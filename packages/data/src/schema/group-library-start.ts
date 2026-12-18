/**
 * Migration 135 — a group's Library folder limits it (story 635). Before, nothing checked it, so a
 * group with the Library and no folder reached all of it; it keeps that.
 */
import type { Db } from '../database.ts'
import type { Migration } from '../migrations.ts'
import { STATE_GROUP_SHARED_FIELDS } from './group-shared-fields.ts'

export const STATE_GROUP_LIBRARY_START = '{3c7e1a90-0135-4f2b-9d68-5b0e2c7a0135}'

const ROOT_ID = -1

export const groupLibraryStartMigration: Migration = {
  from: STATE_GROUP_SHARED_FIELDS,
  to: STATE_GROUP_LIBRARY_START,
  name: 'GiveLibraryGroupsTheirLibrary',
  kind: 'expand',
  release: '0.104.0',
  async up(db: Db) {
    await db.q
      .updateTable('user_group')
      .set({ start_element_id: ROOT_ID })
      .where('start_element_id', 'is', null)
      .where('start_element_key', 'is', null)
      .where((eb) =>
        eb(
          'id',
          'in',
          eb
            .selectFrom('user_group_section')
            .select('user_group_id')
            .where('app_alias', '=', 'library'),
        ),
      )
      .execute()
  },
}
