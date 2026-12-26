/**
 * Story 855: Data is Custom tables, and its *See hidden columns* is *See personal details*. The
 * names before are read wherever one arrives, migration 173 writes the new beside the old, so
 * nobody gains or loses a right while a server on the release before runs beside this one, and
 * a site's definitions keep their version.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import { renamedSectionsIn, withSectionsAsNow } from '@crombolo/backoffice-host'
import {
  areaName,
  currentArea,
  LISTED_PERMISSION_NAMES,
  permissionVerb,
  SECTION_NAMES,
  TablesPermissions,
  toSectionAliases,
} from '@crombolo/core'
import {
  AuditLog,
  type Db,
  mediaLanguagesMigration,
  RemoteTrustRepository,
  seedIdentity,
  tableNamesMigration,
  UserGroupRepository,
} from '@crombolo/data'
import { hashSchemaSet, loadSchemaDirectory, storedByEarlier } from '@crombolo/schema'
import { groupFileAsNow } from '../packages/cli/src/support/upgrade-names.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const BEFORE = 'Crombolo.Data.Sensitive'
const NOW = TablesPermissions.Personal

const dbs: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  while (dbs.length > 0) await dbs.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const GROUP = (
  sections: string,
  permissions: string,
) => `import { userGroup } from '@crombolo/crombolo/schema'

export const packers = userGroup({
  name: 'Packers',
  sections: [${sections}],
  permissions: [${permissions}],
})
`
const OLD_GROUP = GROUP("'site', 'data'", `'Umb.Document.Read', '${BEFORE}'`)
const NEW_GROUP = GROUP("'site', 'tables'", `'Umb.Document.Read', '${NOW}'`)

describe('the names before are read as the ones that replaced them', () => {
  test('an area, a section, a verb and a permission', () => {
    expect(currentArea('data')).toBe('tables')
    expect(toSectionAliases(['data', 'tables'])).toEqual(['Crombolo.Section.Tables'])
    for (const name of ['data', 'tables', 'Crombolo.Section.Data', 'Crombolo.Section.Tables'])
      expect(areaName(name)).toBe('tables')
    for (const name of ['data:sensitive', 'tables:personal', BEFORE, NOW])
      expect(permissionVerb(name)).toEqual({ ok: true, verb: NOW })
    const holds = { isAdmin: false, allowedSections: ['data'] } as unknown as Principal
    expect(hasSection(holds, 'tables')).toBe(true)
    // @ts-expect-error an area's name from before is not one a check may name
    hasSection(holds, 'data')
  })

  test('the lists give the new ones alone', () => {
    const area = SECTION_NAMES.find((section) => section.name === 'tables')
    expect(area?.says).toBe("Rows kept by the site's own code and its extensions, to read only")
    expect(SECTION_NAMES.map((section) => String(section.name))).not.toContain('data')
    const names = LISTED_PERMISSION_NAMES.map((permission) => permission.name)
    expect(names).toContain('tables:personal')
    expect(names).not.toContain('data:sensitive')
  })

  test("an extension's manifest, named by `upgrade check`", () => {
    const manifest = {
      name: 'Acme',
      extensions: [
        {
          type: 'dashboard',
          alias: 'Acme.Data',
          conditions: [{ alias: 'Umb.Condition.SectionAlias', match: 'Crombolo.Section.Data' }],
        },
      ],
    }
    const now = JSON.parse(withSectionsAsNow(JSON.stringify(manifest)))
    expect(now.extensions[0].conditions[0].match).toBe('Crombolo.Section.Tables')
    expect(now.extensions[0].alias).toBe('Acme.Data')
    expect(renamedSectionsIn(manifest)).toEqual(['Crombolo.Section.Data'])
  })

  test('a group file, rewritten name for name, and its definitions as 0.113 hashed them', () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const load = (group: string) => {
      const root = mkdtempSync(join(process.cwd(), 'output', 'table-names-'))
      dirs.push(root)
      writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, 'schema/user-groups/packers.ts': group })
      return loadSchemaDirectory(join(root, 'schema'))
    }
    const old = load(OLD_GROUP)
    expect(old.problems).toEqual([])
    const [group] = old.set.userGroups ?? []
    expect(group).toMatchObject({
      sections: ['site', 'tables'],
      permissions: ['Umb.Document.Read', NOW],
    })
    const was = hashSchemaSet({
      ...old.set,
      userGroups: [
        {
          ...(group as NonNullable<typeof group>),
          sections: ['site', 'data'],
          permissions: ['Umb.Document.Read', BEFORE],
        },
      ],
    })
    expect(hashSchemaSet(old.set)).not.toBe(was)
    for (const loaded of [old, load(NEW_GROUP)]) expect(storedByEarlier(was, loaded)).toBe(true)
    expect(groupFileAsNow(OLD_GROUP)).toBe(NEW_GROUP)
    expect(groupFileAsNow(NEW_GROUP)).toBe(NEW_GROUP)
  })
})

describe(`migration 173 (${dialectUnderTest})`, () => {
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
  /** What a group holds as it is stored, set as the release before stored it. */
  const store = async (db: Db, alias: string, sections: string[], verbs: string[]) => {
    const group = await db.q
      .selectFrom('user_group')
      .select(['id', 'key'])
      .where('alias', '=', alias)
      .executeTakeFirstOrThrow()
    const id = Number(group.id)
    const key = String(group.key)
    await db.q.deleteFrom('user_group_section').where('user_group_id', '=', id).execute()
    for (const app_alias of sections)
      await db.q.insertInto('user_group_section').values({ user_group_id: id, app_alias }).execute()
    await db.q.deleteFrom('user_group_permission').where('user_group_key', '=', key).execute()
    for (const permission of verbs)
      await db.q
        .insertInto('user_group_permission')
        .values({ user_group_key: key, permission })
        .execute()
    return async () => ({
      sections: (
        await db.q
          .selectFrom('user_group_section')
          .select('app_alias')
          .where('user_group_id', '=', id)
          .execute()
      )
        .map((row) => String(row.app_alias))
        .sort(),
      verbs: (
        await db.q
          .selectFrom('user_group_permission')
          .select('permission')
          .where('user_group_key', '=', key)
          .execute()
      )
        .map((row) => String(row.permission))
        .sort(),
    })
  }

  test('writes each new name beside the old, gives nobody else one, and run twice is the same', async () => {
    expect(tableNamesMigration).toMatchObject({
      from: mediaLanguagesMigration.to,
      kind: 'expand',
      release: '0.114.0',
    })
    const db = await seeded()
    const both = await store(db, 'editor', ['site', 'data'], ['Umb.Document.Read', BEFORE])
    const looks = await store(db, 'writer', ['site', 'data'], ['Umb.Document.Read'])
    const neither = await store(db, 'translator', ['site'], ['Umb.Document.Read'])
    const rules = new RemoteTrustRepository(db)
    const rule = await rules.create(
      {
        name: 'Deploys',
        issuer: 'https://token.actions.githubusercontent.com',
        repository: 'acme/site',
        refKind: 'branch',
        refValue: 'main',
        permissions: ['Crombolo.Remote.Push'],
        groups: [],
      },
      null,
    )
    await db.q
      .updateTable('remote_trust_rule')
      .set({ permissions: JSON.stringify(['Crombolo.Remote.Push', BEFORE]) })
      .where('key', '=', rule.key)
      .execute()

    for (let run = 0; run < 2; run += 1) {
      await tableNamesMigration.up(db)
      expect(await both()).toEqual({
        sections: ['data', 'site', 'tables'],
        verbs: [BEFORE, NOW, 'Umb.Document.Read'],
      })
      expect(await looks()).toEqual({
        sections: ['data', 'site', 'tables'],
        verbs: ['Umb.Document.Read'],
      })
      expect(await neither()).toEqual({ sections: ['site'], verbs: ['Umb.Document.Read'] })
    }

    // Read, each is there once and by its name of now.
    const groups = new UserGroupRepository(db)
    const editor = await groups.byAlias('editor')
    expect([...(editor?.sections ?? [])].sort()).toEqual(['site', 'tables'])
    expect([...(editor?.permissions ?? [])].sort()).toEqual([NOW, 'Umb.Document.Read'])
    expect((await groups.byAlias('writer'))?.permissions).toEqual(['Umb.Document.Read'])
    expect((await rules.byKey(rule.key))?.permissions).toEqual(['Crombolo.Remote.Push', NOW])

    // Taken away afterwards, the name before goes with it.
    if (!editor) throw new Error('no editor group')
    await groups.save({ ...editor, sections: ['site'], permissions: ['Umb.Document.Read'] })
    expect(await both()).toEqual({ sections: ['site'], verbs: ['Umb.Document.Read'] })
  })

  test('an audit entry is found by either name of the action', async () => {
    const db = await seeded()
    const log = new AuditLog(db)
    for (const action of ['Hidden columns shown', 'Personal details shown'])
      await log.record({ category: 'system', action, source: 'request' })
    for (const action of ['Hidden columns shown', 'Personal details shown'])
      expect((await log.query({ action }, { skip: 0, take: 10 })).total).toBe(2)
  })
})
