/**
 * Story 663: every area and permission has one name. A name from before is read with the
 * meaning it had, wherever it arrives (a group file, an API client, a change, a people file,
 * the command line, an extension's manifest), migration 140 rewrites what a database holds,
 * and nothing but the one table of them writes an old name.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { hasSection, type Principal, sectionRequirements } from '@crombolo/api-management'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import { renamedSectionsIn, withSectionsAsNow } from '@crombolo/backoffice-host'
import {
  areaName,
  currentArea,
  currentPermissionName,
  currentVerb,
  permissionVerb,
  RENAMED_AREAS,
  RENAMED_VERBS,
  SECTION_ALIASES,
  sectionKey,
  toSectionAliases,
} from '@crombolo/core'
import {
  AREAS_RENAMED_IN_140,
  AREAS_RENAMED_IN_173,
  areaNamesMigration,
  currentSchemaState,
  type Db,
  RemoteTrustRepository,
  seedIdentity,
  UserGroupRepository,
  updateSchemaStateHash,
  VERBS_RENAMED_IN_140,
  VERBS_RENAMED_IN_165,
  VERBS_RENAMED_IN_173,
} from '@crombolo/data'
import { hashSchemaSet, loadSchemaDirectory, storedByEarlier } from '@crombolo/schema'
import { bootstrapDatabase, REMOTE_API_PATH, syncSchemaDirectory } from '@crombolo/server'
import type { BundleUserGroup } from '@crombolo/transfer'
import { mayAsNow } from '../packages/cli/src/remote/trust.ts'
import { groupFileAsNow } from '../packages/cli/src/support/upgrade-names.ts'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { cli, type LocalSite, localSite, withSiteDb } from './support/local-site.ts'
import { applyPeopleFile } from './support/people-file.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const OLD_GROUP = `import { userGroup } from '@crombolo/crombolo/schema'

export const modellers = userGroup({
  name: 'Modellers',
  sections: ['content', 'pages', 'structure', 'components', 'workflow'],
  permissions: ['Umb.Document.Read', 'Crombolo.Remote.ApplyStructure', 'Crombolo.CliTokens.Create'],
})
`
const NEW_GROUP = `import { userGroup } from '@crombolo/crombolo/schema'

export const modellers = userGroup({
  name: 'Modellers',
  sections: ['site', 'pages', 'code'],
  permissions: ['Umb.Document.Read', 'Crombolo.Remote.ApplyTypes', 'Crombolo.Tokens.Create'],
})
`
/** What the release before this one took of `OLD_GROUP` beside `SCHEMA_TS`, by running it. */
const HASH_BEFORE = '7f1a936492fe01a6c14ad9935b90504b75d2f1fe293602d773a01274a0bf5d85'
const HASH_NOW = 'e564d8df18323b26c43584c2c6529e3635482146e9f98dfd69e25c6c1eb474f2'

const NOW_SECTIONS = ['site', 'pages', 'code']
const NOW_VERBS = ['Umb.Document.Read', 'Crombolo.Remote.ApplyTypes', 'Crombolo.Tokens.Create']

const dirs: string[] = []
const dbs: Db[] = []
const servers: Harness[] = []
afterEach(async () => {
  while (servers.length > 0)
    await servers
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dbs.length > 0) await dbs.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

function schemaWith(group: string): string {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'area-names-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, 'schema/user-groups/modellers.ts': group })
  return join(root, 'schema')
}

describe('the one table of names from before', () => {
  test('each old area, section alias, verb and permission name is read as the one that replaced it', () => {
    expect(['content', 'structure', 'components', 'workflow'].map(currentArea)).toEqual([
      'site',
      'types',
      'code',
      'approvals',
    ])
    expect(
      [
        'Crombolo.Section.Structure',
        'crombolo.section.components',
        'Crombolo.Section.Workflow',
      ].map(currentArea),
    ).toEqual(['Crombolo.Section.Types', 'Crombolo.Section.Code', 'Crombolo.Section.Approvals'])
    expect(currentVerb('Crombolo.Remote.ApplyStructure')).toBe('Crombolo.Remote.ApplyTypes')
    expect(currentVerb('Crombolo.CliTokens.Create')).toBe('Crombolo.Tokens.Create')
    expect(
      ['content:publish', 'form-entries:view', 'remote:apply-structure'].map(currentPermissionName),
    ).toEqual(['pages:publish', 'form-entries:read', 'remote:apply-types'])
  })

  test('no old name is given a new meaning, and what did not change is left alone', () => {
    const old = [...Object.keys(RENAMED_AREAS)]
    for (const name of old) expect(name in SECTION_ALIASES, name).toBe(false)
    for (const name of ['site', 'pages', 'types', 'code', 'approvals', 'media', 'Acme.Section.X'])
      expect(currentArea(name)).toBe(name)
    expect(currentVerb('Umb.Document.Read')).toBe('Umb.Document.Read')
    expect(currentPermissionName('library:publish')).toBe('library:publish')
    // `Object.prototype` names are not names from before.
    expect(currentArea('constructor')).toBe('constructor')
  })

  test('a section is checked by today’s name whichever name it arrived under', () => {
    expect(sectionKey('components')).toBe('code')
    expect(sectionKey('Crombolo.Section.Components')).toBe('code')
    expect(sectionKey('structure')).toBe('types')
    expect(sectionKey('content')).toBe('site')
    expect(sectionKey('workflow')).toBe('approvals')
    expect(toSectionAliases(['content', 'structure', 'components', 'workflow'])).toEqual([
      SECTION_ALIASES.site,
      SECTION_ALIASES.code,
    ])
    const holds = (allowedSections: string[]) =>
      ({ isAdmin: false, allowedSections }) as unknown as Principal
    expect(hasSection(holds(['components']), 'code')).toBe(true)
    expect(hasSection(holds(['structure']), 'code')).toBe(false)
    // @ts-expect-error an area's name from before is not one a check may name
    hasSection(holds([]), 'components')
    // @ts-expect-error
    hasSection(holds([]), 'structure')
    // @ts-expect-error
    hasSection(holds([]), 'content')
    // @ts-expect-error
    hasSection(holds([]), 'workflow')
  })

  test('the command line takes both names for an area and a permission', () => {
    expect(areaName('components')).toBe('code')
    expect(areaName('code')).toBe('code')
    expect(areaName('structure')).toBeUndefined()
    expect(areaName('Crombolo.Section.Structure')).toBeUndefined()
    expect(areaName('content')).toBe('site')
    expect(permissionVerb('content:publish')).toEqual(permissionVerb('pages:publish'))
    expect(permissionVerb('pages:publish')).toMatchObject({
      ok: true,
      verb: 'Umb.Document.Publish',
    })
    expect(permissionVerb('form-entries:view')).toMatchObject({
      ok: true,
      verb: 'Crombolo.FormEntry.Read',
    })
    expect(permissionVerb('remote:apply-structure')).toMatchObject({
      ok: true,
      verb: 'Crombolo.Remote.ApplyTypes',
    })
    expect(permissionVerb('Crombolo.CliTokens.Create')).toMatchObject({
      ok: true,
      verb: 'Crombolo.Tokens.Create',
    })
    expect(mayAsNow(['--name', 'CI', '--may', 'apply-structure', '--may=apply-structure'])).toEqual(
      ['--name', 'CI', '--may', 'apply-types', '--may=apply-types'],
    )
  })

  test('migrations 140, 165 and 173 write the same names out, since the table goes at 1.0 and they do not', () => {
    expect(
      [...AREAS_RENAMED_IN_140, ...AREAS_RENAMED_IN_173].map(([before, after]) => [before, after]),
    ).toEqual(Object.entries(RENAMED_AREAS))
    expect(
      [...VERBS_RENAMED_IN_140, ...VERBS_RENAMED_IN_165, ...VERBS_RENAMED_IN_173].map(
        ([before, after]) => [before, after],
      ),
    ).toEqual(Object.entries(RENAMED_VERBS))
  })
})

describe('a group file naming areas as before', () => {
  test('is read as the areas and verbs it meant: components is Code, and structure and workflow are none (854)', () => {
    const loaded = loadSchemaDirectory(schemaWith(OLD_GROUP))
    expect(loaded.problems).toEqual([])
    expect(loaded.set.userGroups?.[0]?.sections).toEqual(NOW_SECTIONS)
    expect(loaded.set.userGroups?.[0]?.permissions).toEqual(NOW_VERBS)
  })

  test('hashes as the release before hashed it, so renaming is no change to the definitions', () => {
    const before = loadSchemaDirectory(schemaWith(OLD_GROUP))
    expect(hashSchemaSet(before.set)).toBe(HASH_NOW)
    expect(before.hashByNamesBefore).toBe(HASH_BEFORE)
    // Not a conversion `upgrade definitions` has to write: that is the data types' alone.
    expect(before.hashAsWritten).toBeUndefined()
    expect(storedByEarlier(HASH_BEFORE, before)).toBe(true)
    // Rewritten, it holds the same; without the areas story 854 dropped, `--fix` raises the version.
    const rewritten = loadSchemaDirectory(schemaWith(NEW_GROUP))
    expect(hashSchemaSet(rewritten.set)).toBe(HASH_NOW)
    expect(storedByEarlier(HASH_NOW, rewritten)).toBe(false)
  })

  test('is rewritten name for name, and nothing else in it', () => {
    expect(groupFileAsNow(OLD_GROUP)).toBe(NEW_GROUP)
    expect(groupFileAsNow(NEW_GROUP)).toBe(NEW_GROUP)
    expect(groupFileAsNow('sections = ["content", "media"]\nname = "content"\n')).toBe(
      'sections = ["site", "media"]\nname = "content"\n',
    )
  })
})

describe('an extension written before', () => {
  const manifest = {
    name: 'Acme',
    extensions: [
      {
        type: 'dashboard',
        alias: 'Acme.Dashboard',
        conditions: [
          { alias: 'Umb.Condition.SectionAlias', match: 'Crombolo.Section.Components' },
          { alias: 'Umb.Condition.SectionAlias', oneOf: ['Crombolo.Section.Structure'] },
        ],
      },
    ],
  }

  test("has its manifest's section conditions read as the sections they meant", () => {
    const now = JSON.parse(withSectionsAsNow(JSON.stringify(manifest)))
    expect(now.extensions[0].conditions).toEqual([
      { alias: 'Umb.Condition.SectionAlias', match: 'Crombolo.Section.Code' },
      { alias: 'Umb.Condition.SectionAlias', oneOf: ['Crombolo.Section.Types'] },
    ])
    expect(now.extensions[0].alias).toBe('Acme.Dashboard')
  })

  test('is named with each alias it still uses', () => {
    expect(renamedSectionsIn(manifest)).toEqual([
      'Crombolo.Section.Structure',
      'Crombolo.Section.Components',
    ])
    expect(renamedSectionsIn({ conditions: [{ match: 'Crombolo.Section.Types' }] })).toEqual([
      'Crombolo.Section.Types',
    ])
    expect(renamedSectionsIn({ name: 'Fine', extensions: [] })).toEqual([])
  })
})

const sectionRows = async (db: Db, id: number) =>
  (
    await db.q
      .selectFrom('user_group_section')
      .select('app_alias')
      .where('user_group_id', '=', id)
      .execute()
  )
    .map((row) => String(row.app_alias))
    .sort()

const verbRows = async (db: Db, key: string) =>
  (
    await db.q
      .selectFrom('user_group_permission')
      .select('permission')
      .where('user_group_key', '=', key)
      .execute()
  )
    .map((row) => String(row.permission))
    .sort()

describe(`migration 140, areas and permissions by today's names (${dialectUnderTest})`, () => {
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
  const setSections = async (db: Db, id: number, sections: string[]) => {
    await db.q.deleteFrom('user_group_section').where('user_group_id', '=', id).execute()
    for (const alias of sections)
      await db.q
        .insertInto('user_group_section')
        .values({ user_group_id: id, app_alias: alias })
        .execute()
  }
  const keyOf = async (db: Db, id: number) =>
    String(
      (
        await db.q
          .selectFrom('user_group')
          .select('key')
          .where('id', '=', id)
          .executeTakeFirstOrThrow()
      ).key,
    )
  const setVerbs = async (db: Db, key: string, verbs: string[]) => {
    await db.q.deleteFrom('user_group_permission').where('user_group_key', '=', key).execute()
    for (const permission of verbs)
      await db.q
        .insertInto('user_group_permission')
        .values({ user_group_key: key, permission })
        .execute()
  }

  test('rewrites every group and CI rule, keeps the rest, and leaves no area twice', async () => {
    const db = await seeded()
    await setSections(db, 2, ['content', 'pages', 'structure', 'components', 'workflow', 'media'])
    // A group that somehow holds both: the old row goes, the new one stays, once.
    await setSections(db, 4, ['content', 'site', 'components', 'code', 'settings'])
    await setSections(db, 5, ['media', 'Acme.Section.Design'])
    const two = await keyOf(db, 2)
    const four = await keyOf(db, 4)
    await setVerbs(db, two, [
      'Umb.Document.Read',
      'Crombolo.Remote.ApplyStructure',
      'Crombolo.CliTokens.Create',
    ])
    await setVerbs(db, four, ['Crombolo.Remote.ApplyStructure', 'Crombolo.Remote.ApplyTypes'])
    const page = '7d4b2e16-0000-4c9a-a5f8-3b6e1d9c0140'
    await db.q.deleteFrom('user_group_granular_permission').execute()
    for (const permission of ['Crombolo.CliTokens.Create', 'Umb.Document.Read'])
      await db.q
        .insertInto('user_group_granular_permission')
        .values({ user_group_key: two, unique_id: page, context: 'Document', permission })
        .execute()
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
      .set({
        permissions: JSON.stringify(['Crombolo.Remote.Push', 'Crombolo.Remote.ApplyStructure']),
      })
      .where('key', '=', rule.key)
      .execute()

    await areaNamesMigration.up(db)

    expect(await sectionRows(db, 2)).toEqual([
      'approvals',
      'code',
      'media',
      'pages',
      'site',
      'types',
    ])
    expect(await sectionRows(db, 4)).toEqual(['code', 'settings', 'site'])
    expect(await sectionRows(db, 5)).toEqual(['Acme.Section.Design', 'media'])
    expect(await verbRows(db, two)).toEqual([
      'Crombolo.Remote.ApplyTypes',
      'Crombolo.Tokens.Create',
      'Umb.Document.Read',
    ])
    expect(await verbRows(db, four)).toEqual(['Crombolo.Remote.ApplyTypes'])
    const granular = await db.q
      .selectFrom('user_group_granular_permission')
      .select('permission')
      .where('user_group_key', '=', two)
      .execute()
    expect(granular.map((row) => String(row.permission)).sort()).toEqual([
      'Crombolo.Tokens.Create',
      'Umb.Document.Read',
    ])
    const stored = await db.q
      .selectFrom('remote_trust_rule')
      .select('permissions')
      .where('key', '=', rule.key)
      .executeTakeFirstOrThrow()
    expect(JSON.parse(String(stored.permissions))).toEqual([
      'Crombolo.Remote.Push',
      'Crombolo.Remote.ApplyTypes',
    ])

    // Run again, it changes nothing.
    await areaNamesMigration.up(db)
    expect(await sectionRows(db, 2)).toEqual([
      'approvals',
      'code',
      'media',
      'pages',
      'site',
      'types',
    ])
    expect(await verbRows(db, four)).toEqual(['Crombolo.Remote.ApplyTypes'])
  })

  test('a new site seeds its groups by the names of now, and none from before', async () => {
    const db = await seeded()
    const held = (await db.q.selectFrom('user_group_section').select('app_alias').execute()).map(
      (row) => String(row.app_alias),
    )
    expect(held).toEqual(expect.arrayContaining(['site', 'pages', 'code']))
    for (const gone of ['types', 'approvals']) expect(held).not.toContain(gone)
    for (const before of Object.keys(RENAMED_AREAS)) expect(held).not.toContain(before)
  })

  test('a group saved with names from before is stored with the ones of now', async () => {
    const db = await seeded()
    const groups = new UserGroupRepository(db)
    const writer = await groups.byAlias('writer')
    if (!writer) throw new Error('no writer group')
    await groups.save({
      ...writer,
      sections: ['content', 'pages', 'structure', 'components'],
      permissions: ['Umb.Document.Read', 'Crombolo.Remote.ApplyStructure'],
    })
    const saved = await groups.byAlias('writer')
    expect([...(saved?.sections ?? [])].sort()).toEqual(['code', 'pages', 'site'])
    expect([...(saved?.permissions ?? [])].sort()).toEqual([
      'Crombolo.Remote.ApplyTypes',
      'Umb.Document.Read',
    ])
  })
})

describe(`old names arriving at a server (${dialectUnderTest})`, () => {
  const server = async (config: Record<string, unknown> = {}) => {
    const h = await signedInServer({ config })
    servers.push(h)
    return h
  }
  const body = (
    alias: string,
    sections: string[],
    fallbackPermissions = ['Umb.Document.Read'],
  ) => ({
    name: alias,
    alias,
    sections,
    languages: [],
    hasAccessToAllLanguages: true,
    documentRootAccess: true,
    documentStartNode: null,
    mediaRootAccess: true,
    mediaStartNode: null,
    elementRootAccess: false,
    elementStartNode: null,
    fallbackPermissions,
    permissions: [],
  })
  const opens = async (h: Harness) => ({
    types: (await h.call(`${V1}/tree/document-type/root?take=10`)).status,
    code: (await h.call(`${V1}/tree/partial-view/root?take=10`)).status,
  })

  test('an API client giving Components is given Code, and one giving Structure nothing for it (854)', async () => {
    const h = await server()
    const coders = await h.post(
      `${V1}/user-group`,
      body(
        'coders',
        ['Umb.Section.Content', 'Crombolo.Section.Components'],
        ['Umb.Document.Read', 'Crombolo.Remote.ApplyStructure'],
      ),
    )
    expect(coders.status, await coders.clone().text()).toBe(201)
    const modellers = await h.post(
      `${V1}/user-group`,
      body('modellers', ['Umb.Section.Content', 'Crombolo.Section.Structure']),
    )
    expect(modellers.status).toBe(201)

    const groups = new UserGroupRepository(h.server.db)
    const stored = await groups.byAlias('coders')
    expect([...(stored?.sections ?? [])].sort()).toEqual(['code', 'site'])
    expect(stored?.permissions).toContain('Crombolo.Remote.ApplyTypes')
    expect(stored?.permissions).not.toContain('Crombolo.Remote.ApplyStructure')
    expect([...((await groups.byAlias('modellers'))?.sections ?? [])].sort()).toEqual(['site'])
    const said = JSON.parse(modellers.headers.get('umb-notifications') ?? '[]')
    expect(JSON.stringify(said)).toContain('Types and forms is no longer a section')

    const coder = await signInAsGroup(h, 'coders')
    expect(await opens(coder)).toEqual({ types: 200, code: 200 })
    const user = await coder.json<{ allowedSections: string[] }>(`${V1}/user/current`)
    expect(user.allowedSections).toContain(SECTION_ALIASES.code)
    expect(user.allowedSections).not.toContain('Crombolo.Section.Components')
    const modeller = await signInAsGroup(h, 'modellers')
    expect(await opens(modeller)).toEqual({ types: 403, code: 403 })
  }, 60_000)

  test('a change carrying a group file with the names from before is applied as it meant', async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const schemaDir = mkdtempSync(join(process.cwd(), 'output', 'area-names-remote-'))
    dirs.push(schemaDir)
    writeFileSync(join(schemaDir, 'schema.ts'), SCHEMA_TS)
    const h = await server({
      schemaDir,
      schemaWritable: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
      },
    })
    const edited = await h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/schema/edits`, {
        method: 'POST',
        headers: { cookie: h.cookie(), 'content-type': 'application/json' },
        body: JSON.stringify({ edits: { 'user-groups/modellers.ts': OLD_GROUP } }),
      }),
    )
    expect(edited.status, await edited.clone().text()).toBe(200)
    const stored = await new UserGroupRepository(h.server.db).byAlias('modellers')
    expect([...(stored?.sections ?? [])].sort()).toEqual([...NOW_SECTIONS].sort())
    expect([...(stored?.permissions ?? [])].sort()).toEqual([...NOW_VERBS].sort())
    const person = await signInAsGroup(h, 'modellers')
    expect(await opens(person)).toEqual({ types: 200, code: 200 })
  }, 60_000)

  test('a users file carrying a group with the names from before is applied as it meant', async () => {
    const h = await server()
    const group: BundleUserGroup = {
      key: '5d0f3a6e-9c1b-4b0e-8e7f-2a1b3c4d5e6f',
      alias: 'coders',
      name: 'Coders',
      icon: null,
      sections: ['content', 'components'],
      permissions: ['Umb.Document.Read', 'Crombolo.CliTokens.Create'],
      hasAccessToAllLanguages: true,
      languages: [],
      documentStartNodeKey: null,
      mediaStartNodeKey: null,
    }
    const applied = await applyPeopleFile(h.server.db, {
      manifest: { id: '0663a000-0000-4000-8000-000000000001' },
      people: { memberGroups: [], members: [], userGroups: [group], users: [] },
    } as never)
    expect(applied.check.outstanding).toEqual([])
    const stored = await new UserGroupRepository(h.server.db).byAlias('coders')
    expect([...(stored?.sections ?? [])].sort()).toEqual(['code', 'site'])
    expect([...(stored?.permissions ?? [])].sort()).toEqual([
      'Crombolo.Tokens.Create',
      'Umb.Document.Read',
    ])
  }, 60_000)
})

describe('the command line on a site', () => {
  function site(group?: string): LocalSite {
    const local = localSite('area-names-cli')
    dirs.push(local.dir)
    if (group) writeFiles(local.dir, { 'schema/user-groups/modellers.ts': group })
    return local
  }
  const read = (local: LocalSite, path: string) => readFileSync(join(local.dir, path), 'utf8')

  test('takes the names from before and writes the ones of now', () => {
    const local = site()
    const made = cli(local, [
      'users',
      'groups',
      'new',
      'coders',
      '--name',
      'Coders',
      '--section',
      'content',
      '--section',
      'components',
      '--section',
      'structure',
      '--permission',
      'content:read',
      '--permission',
      'remote:apply-structure',
      '--language',
      'all',
    ])
    expect(made.code, made.out + made.err).toBe(0)
    const file = read(local, 'schema/user-groups/coders.ts')
    expect(file).toContain("sections: ['site', 'code']")
    expect(made.err).toContain('"structure" is left out: Types and forms is no longer a section.')
    expect(file).toContain("permissions: ['Umb.Document.Read', 'Crombolo.Remote.ApplyTypes']")
    const shown = JSON.parse(cli(local, ['users', 'groups', 'show', 'coders', '-o', 'json']).out)
    expect(shown.data?.sections ?? shown.sections).toEqual(['site', 'code'])

    const sections = cli(local, ['users', 'groups', 'sections', '-o', 'json']).out
    const permissions = cli(local, ['users', 'groups', 'permissions', '-o', 'json']).out
    const levels = cli(local, ['users', 'groups', 'levels', '-o', 'json']).out
    for (const name of ['"site"', '"code"']) expect(sections).toContain(name)
    for (const name of [
      '"types"',
      '"approvals"',
      '"content"',
      '"structure"',
      '"components"',
      '"workflow"',
    ])
      expect(sections).not.toContain(name)
    expect(permissions).toContain('pages:publish')
    expect(permissions).toContain('remote:apply-types')
    expect(permissions).toContain('form-entries:read')
    for (const text of [permissions, levels])
      expect(text).not.toMatch(/content:[a-z]|form-entries:view|apply-structure|CliTokens/)
  }, 120_000)

  test('upgrade check names a group file using them, and --fix rewrites it', async () => {
    const local = site(OLD_GROUP)
    const check = cli(local, ['upgrade', 'check'])
    expect(check.err).not.toContain('Error')
    expect(check.out).toContain(
      'names    schema/user-groups/modellers.ts: content is site now; components is code now; Crombolo.Remote.ApplyStructure is Crombolo.Remote.ApplyTypes now; Crombolo.CliTokens.Create is Crombolo.Tokens.Create now; structure is left out, as Types and forms is no longer a section; workflow is left out, as Approvals is no longer a section',
    )
    expect(check.out).toContain('`crombolo upgrade check --fix` rewrites the group files.')
    expect(read(local, 'schema/user-groups/modellers.ts')).toBe(OLD_GROUP)
    const json = JSON.parse(cli(local, ['upgrade', 'check', '-o', 'json']).out)
    expect((json.data ?? json).renamed).toMatchObject({
      groupFiles: [
        {
          where: 'schema/user-groups/modellers.ts',
          names: expect.arrayContaining([{ was: 'components', now: 'code' }]),
        },
      ],
      extensions: [],
      written: [],
    })

    const fixed = cli(local, ['upgrade', 'check', '--fix'])
    expect(fixed.code, fixed.out + fixed.err).toBe(0)
    expect(fixed.out).toContain('renamed  schema/user-groups/modellers.ts')
    expect(read(local, 'schema/user-groups/modellers.ts')).toBe(NEW_GROUP)
    const again = cli(local, ['upgrade', 'check'])
    expect(again.out).not.toContain('names    ')
    expect(again.out).not.toContain('renamed  ')
  }, 120_000)
})

describe('a production site the release before left, its group file as it was', () => {
  const PRODUCTION = { NODE_ENV: 'production' }
  const storedHash = (local: LocalSite) =>
    withSiteDb(local, async (db) => (await currentSchemaState(db)).hash)

  test('is upgraded with nothing asked of its version, which --fix raises for what it drops (854)', async () => {
    const local = localSite('area-names-upgrade')
    dirs.push(local.dir)
    writeFiles(local.dir, { 'schema/user-groups/modellers.ts': OLD_GROUP })
    const { db } = await bootstrapDatabase(local.config)
    try {
      await syncSchemaDirectory(db, local.config, { nodeId: 'test', revision: '0' })
      await updateSchemaStateHash(db, (await currentSchemaState(db)).id, HASH_BEFORE)
    } finally {
      await db.close()
    }

    const check = cli(local, ['upgrade', 'check'], PRODUCTION)
    expect(check.code, check.out + check.err).toBe(0)
    expect(check.out + check.err).not.toContain('but their version is still')
    expect(check.out).toContain('names    schema/user-groups/modellers.ts')

    const fixed = cli(local, ['upgrade', 'check', '--fix', '--backup-taken'], PRODUCTION)
    expect(fixed.code, fixed.out + fixed.err).toBe(0)
    expect(readFileSync(join(local.dir, 'schema/user-groups/modellers.ts'), 'utf8')).toBe(NEW_GROUP)

    const run = cli(local, ['upgrade', '--backup-taken'], PRODUCTION)
    expect(run.code, run.out + run.err).toBe(0)
    expect(run.out + run.err).not.toContain('but their version is still')
    const now = loadSchemaDirectory(join(local.dir, 'schema'))
    expect(now.set.userGroups?.[0]?.sections).toEqual(NOW_SECTIONS)
    expect(await storedHash(local)).toBe(hashSchemaSet(now.set))
    const stored = await withSiteDb(local, (db) => new UserGroupRepository(db).byAlias('modellers'))
    expect([...(stored?.sections ?? [])].sort()).toEqual([...NOW_SECTIONS].sort())
    expect([...(stored?.permissions ?? [])].sort()).toEqual([...NOW_VERBS].sort())
  }, 120_000)
})

describe('where an old name may be written', () => {
  /** The table, and the migrations, which rewrote names as they were at their release. */
  const ALLOWED = (file: string) =>
    file === 'packages/core/src/renamed-names.ts' || file.startsWith('packages/data/src/schema/')
  const SKIP = new Set([
    'node_modules',
    'dist',
    'generated',
    'output',
    '.next',
    'vendor',
    '.crombolo',
  ])
  const AREA = '(?:content|structure|components|workflow|data)'
  const OLD: Array<[string, RegExp]> = [
    ['a section alias from before', /Crombolo\.Section\.(?:Structure|Components|Workflow|Data)\b/],
    [
      'a verb from before',
      /Crombolo\.Remote\.ApplyStructure|Crombolo\.CliTokens\.Create|Crombolo\.Data\.Sensitive/,
    ],
    ['a constant named for a verb from before', /\b(?:ApplyStructure|EntriesView)\b/],
    [
      'a permission name from before',
      /form-entries:view|apply-structure|data:sensitive|['"`]content:(?:read|create|update|delete|publish|unpublish|move|duplicate|sort|rollback|permissions|culture-and-hostnames|public-access|property-value-write|recycle-bin-restore)\b/,
    ],
    [
      'a check naming an area as before',
      new RegExp(`\\b(?:hasSection|holdsSection)\\([^,()]+,\\s*['"]${AREA}['"]`),
    ],
    ['a section alias looked up by a name from before', new RegExp(`SECTION_ALIASES\\.${AREA}\\b`)],
    [
      'a command gated by an area from before',
      new RegExp(`override section\\s*=\\s*['"]${AREA}['"]`),
    ],
    [
      'a group given an area from before',
      new RegExp(`\\bsections\\s*[:=]\\s*\\[[^\\]]*['"]${AREA}['"]`),
    ],
    // `components` is also the folder a site's files are sent by, so it is not looked for here.
    [
      'an extension declared in an area from before',
      /\bsection:\s*['"](?:content|structure|workflow|data)['"]/,
    ],
  ]

  function sources(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(entry.name)) continue
      const path = join(dir, entry.name)
      if (entry.isDirectory()) sources(path, out)
      else if (/\.(?:ts|tsx|js|jsx|json)$/.test(entry.name)) out.push(path)
    }
    return out
  }

  test('nowhere in what Crombolo ships but the table and the migrations', () => {
    const found: string[] = []
    const roots = ['packages', 'scripts', 'sites'].map((root) => join(ROOT, root))
    for (const path of roots.flatMap((root) => sources(root))) {
      const file = relative(ROOT, path).split('\\').join('/')
      // The demo's pages are generated from the docs and the CLI reference.
      if (ALLOWED(file) || file.startsWith('sites/crombolo-demo/content/')) continue
      const lines = readFileSync(path, 'utf8').split('\n')
      lines.forEach((line, index) => {
        for (const [what, pattern] of OLD)
          if (pattern.test(line)) found.push(`${file}:${index + 1}: ${what}`)
      })
    }
    expect(found).toEqual([])
  })

  test('the rules above find each kind of old name', () => {
    const lines = [
      "conditions: [{ match: 'Crombolo.Section.Workflow' }]",
      "permissions: ['Crombolo.CliTokens.Create']",
      'if (!can(RemotePermissions.ApplyStructure)) return',
      "grant: ['content:read']",
      "if (!hasSection(call.principal, 'components')) return forbidden()",
      'const alias = SECTION_ALIASES.structure',
      "static override section = 'workflow'",
      "sections: ['media', 'content'],",
      "export const ext = { id: 'x', section: 'content' }",
    ]
    for (const line of lines)
      expect(
        OLD.some(([, pattern]) => pattern.test(line)),
        line,
      ).toBe(true)
    for (const line of [
      "if (!hasSection(call.principal, kind === 'content' ? 'site' : 'media')) return",
      "{ section: 'components', dir: config.componentsDir }",
      "sections: ['site', 'pages', 'types', 'code', 'approvals'],",
      "grant: ['pages:read']",
    ])
      expect(
        OLD.some(([, pattern]) => pattern.test(line)),
        line,
      ).toBe(false)
  })

  test('the requirements a route names are today’s areas', () => {
    const needs = sectionRequirements({
      method: 'post',
      path: '/umbraco/management/api/v1/document-type',
    } as Parameters<typeof sectionRequirements>[0])
    expect(JSON.stringify(needs)).not.toMatch(/"(?:content|structure|components|workflow)"/)
  })
})
