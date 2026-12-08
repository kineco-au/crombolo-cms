/**
 * Story 385, migration 083: every stored group keeps what it could open once the
 * places under Content are grants of their own. Content brings Pages, Settings
 * brings Structure and Code, and a place held without Content brings Content,
 * with Pages left off.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import {
  contentPlacesMigration,
  type Db,
  formsPlaceRetiredMigration,
  seedIdentity,
  workspacePlacesMigration,
} from '@crombolo/data'
import { dialectUnderTest, migratedDb } from './support/db.ts'

const dbs: Db[] = []
afterEach(async () => {
  while (dbs.length > 0) await dbs.pop()?.close()
})

/** A migrated database with the built-in groups seeded, as a new site has them. */
async function seeded(): Promise<Db> {
  const db = await migratedDb()
  dbs.push(db)
  await seedIdentity(db, {
    admin: { name: 'A', login: 'a@b.c', email: 'a@b.c', password: 'x' },
    hashPassword,
    passwordConfig: passwordConfigJson(),
  })
  return db
}

const sectionsOf = async (db: Db, id: number) =>
  (
    await db.q
      .selectFrom('user_group_section')
      .select('app_alias')
      .where('user_group_id', '=', id)
      .execute()
  )
    .map((row) => String(row.app_alias))
    .sort()

const setSections = async (db: Db, id: number, sections: string[]) => {
  await db.q.deleteFrom('user_group_section').where('user_group_id', '=', id).execute()
  for (const alias of sections)
    await db.q
      .insertInto('user_group_section')
      .values({ user_group_id: id, app_alias: alias })
      .execute()
}

describe(`migration 083, the places under Content (${dialectUnderTest})`, () => {
  test('keeps what every group could open', async () => {
    const db = await seeded()
    // Three seeded groups, given what a group held before the migration.
    await setSections(db, 2, ['content', 'library', 'workflow'])
    await setSections(db, 4, ['settings', 'users'])
    await setSections(db, 5, ['media', 'forms'])
    await contentPlacesMigration.up(db)
    expect(await sectionsOf(db, 2)).toEqual(['content', 'library', 'pages', 'workflow'])
    expect(await sectionsOf(db, 4)).toEqual(['components', 'settings', 'structure', 'users'])
    expect(await sectionsOf(db, 5)).toEqual(['content', 'forms', 'media'])
  })

  test('a new site seeds its groups with the places already', async () => {
    const db = await seeded()
    expect(await sectionsOf(db, 1)).toEqual(
      expect.arrayContaining(['content', 'pages', 'structure', 'components', 'settings']),
    )
    expect(await sectionsOf(db, 2)).toContain('pages')
  })
})

describe(`migration 098: Content is what a workspace holds (${dialectUnderTest}, story 419)`, () => {
  test('Library or Translation without Content gains Content; Structure gains Translation', async () => {
    const db = await seeded()
    await setSections(db, 2, ['library'])
    await setSections(db, 4, ['translation', 'users'])
    await setSections(db, 5, ['content', 'structure'])
    await workspacePlacesMigration.up(db)
    expect(await sectionsOf(db, 2)).toEqual(['content', 'library'])
    expect(await sectionsOf(db, 4)).toEqual(['content', 'translation', 'users'])
    expect(await sectionsOf(db, 5)).toEqual(['content', 'structure', 'translation'])
    // Run again, it adds nothing twice.
    await workspacePlacesMigration.up(db)
    expect(await sectionsOf(db, 5)).toEqual(['content', 'structure', 'translation'])
  })
})

describe(`migration 119: the Forms place is retired (${dialectUnderTest}, story 542)`, () => {
  test('forms leaves every group, and so do the design verbs; the entry verbs stay', async () => {
    const db = await seeded()
    await setSections(db, 5, ['content', 'forms', 'media'])
    const group = await db.q
      .selectFrom('user_group')
      .select('key')
      .where('id', '=', 5)
      .executeTakeFirstOrThrow()
    const key = String(group.key)
    await db.q.deleteFrom('user_group_permission').where('user_group_key', '=', key).execute()
    for (const permission of [
      'Crombolo.Form.Read',
      'Crombolo.Form.Manage',
      'Crombolo.FormEntry.Read',
      'Crombolo.FormEntry.Manage',
      'Crombolo.FormEntry.Sensitive',
    ])
      await db.q
        .insertInto('user_group_permission')
        .values({ user_group_key: key, permission })
        .execute()
    await formsPlaceRetiredMigration.up(db)
    expect(await sectionsOf(db, 5)).toEqual(['content', 'media'])
    const held = await db.q
      .selectFrom('user_group_permission')
      .select('permission')
      .where('user_group_key', '=', key)
      .execute()
    expect(held.map((row) => row.permission).sort()).toEqual([
      'Crombolo.FormEntry.Manage',
      'Crombolo.FormEntry.Read',
      'Crombolo.FormEntry.Sensitive',
    ])
    const anywhere = await db.q
      .selectFrom('user_group_section')
      .select('app_alias')
      .where('app_alias', '=', 'forms')
      .execute()
    expect(anywhere).toEqual([])
  })
})
