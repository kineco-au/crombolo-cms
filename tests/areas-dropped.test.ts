/**
 * Story 854: *Types and forms* and *Approvals* are areas no more, and form entries are reviewed
 * only with their sensitive answers. What a group held from before opens nothing and is left for
 * a server still on the release before; the upgrade names each group that loses something, and
 * gives none anything.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management'
import { AuthService, AuthStore, hashPassword, passwordConfigJson } from '@crombolo/auth'
import {
  COMPONENTS_SECTION,
  FormPermissions,
  INBOX_SECTION,
  SECTION_ALIASES,
  withoutLoneReview,
} from '@crombolo/core'
import {
  type Db,
  groupLosingSays,
  groupsLosing,
  losesAreas,
  MIGRATION_STATE_KEY,
  seedIdentity,
  tableNamesMigration,
  UserGroupRepository,
} from '@crombolo/data'
import { bootstrapDatabase, ciAccess, shownSections } from '@crombolo/server'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { coversAccess } from '../packages/server/src/access-compared.ts'
import { principalOf } from '../packages/server/src/principal.ts'
import {
  dialectUnderTest,
  migratedDb,
  PERSON_PICTURES_REWIND,
  REJECTION_THREADS_REWIND,
  TABLE_NAMES_REWIND,
} from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import {
  cli,
  keepSignIn,
  localSite,
  serveSite,
  sessionFor,
  withSiteDb,
} from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const { EntriesRead: READ, EntriesManage: REVIEW, EntriesSensitive: SENSITIVE } = FormPermissions
const TYPES = `${BACKOFFICE}/crombolo/api/types`

const open: Harness[] = []
const dbs: Db[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dbs.length > 0) await dbs.pop()?.close()
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

/** A group as the release before stored it: its rows, whatever this one makes of them. */
async function before(db: Db, alias: string, sections: string[], verbs: string[] = []) {
  const groups = new UserGroupRepository(db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  const key = crypto.randomUUID()
  await groups.save({ ...writer, key, alias, name: alias, sections: [], permissions: [] })
  const { id } = await db.q
    .selectFrom('user_group')
    .select('id')
    .where('alias', '=', alias)
    .executeTakeFirstOrThrow()
  for (const section of sections)
    await db.q
      .insertInto('user_group_section')
      .values({ user_group_id: id, app_alias: section } as never)
      .execute()
  for (const verb of verbs)
    await db.q
      .insertInto('user_group_permission')
      .values({ user_group_key: key, permission: verb } as never)
      .execute()
  return key
}

const heldBy = async (db: Db, alias: string) =>
  (
    await db.q
      .selectFrom('user_group_section as s')
      .innerJoin('user_group as g', 'g.id', 's.user_group_id')
      .select('s.app_alias')
      .where('g.alias', '=', alias)
      .execute()
  )
    .map((row) => String(row.app_alias))
    .sort()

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

async function site(config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'areas-dropped-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/plainPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const plainPage = pageType({ name: 'Page', allowAtRoot: true })
`,
    'components/content-types/plainPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      ...config,
    },
  })
  open.push(h)
  return h
}

const group = (alias: string, sections: string[], verbs: string[] = []) => ({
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
  fallbackPermissions: verbs,
  permissions: [],
})

describe(`what each kind of group opens (${dialectUnderTest})`, () => {
  test('types and forms by Code, member types by Members, and neither by what was held before', async () => {
    const h = await site()
    const { db } = h.server
    const kinds: Array<[string, string[], { types: number; members: number; forms: number }]> = [
      ['typesAndCode', ['site', 'types', 'code'], { types: 200, members: 403, forms: 200 }],
      ['codeAlone', ['site', 'code'], { types: 200, members: 403, forms: 200 }],
      ['membersAlone', ['members'], { types: 403, members: 200, forms: 403 }],
      ['typesAlone', ['site', 'types'], { types: 403, members: 403, forms: 403 }],
      ['structureAlone', ['site', 'structure'], { types: 403, members: 403, forms: 403 }],
    ]
    for (const [alias, sections, opens] of kinds) {
      await before(db, alias, sections)
      const by = await signInAsGroup(h, alias)
      open.push(by)
      const status = async (path: string) => (await by.call(path)).status
      expect(
        {
          types: await status(`${V1}/tree/document-type/root?take=10`),
          members: await status(`${V1}/tree/member-type/root?take=10`),
          forms: await status(`${BACKOFFICE}/crombolo/api/site-forms/new`),
        },
        alias,
      ).toEqual(opens)
      const shown = (await by.json<{ allowedSections: string[] }>(`${V1}/user/current`))
        .allowedSections
      expect(shown.includes(COMPONENTS_SECTION), alias).toBe(opens.types === 200)
      // What another release stored is left as it was.
      expect(await heldBy(db, alias)).toEqual([...sections].sort())
    }
  }, 60_000)

  test('member types with Members while code is locked, and never in a workspace', async () => {
    const h = await site({ code: 'locked', workspaces: true })
    await before(h.server.db, 'keepers', ['members', 'site', 'pages'])
    await before(h.server.db, 'coders', ['site', 'code'])
    const keeper = await signInAsGroup(h, 'keepers')
    const coder = await signInAsGroup(h, 'coders')
    open.push(keeper, coder)
    const tree = await keeper.json<{
      editable: boolean
      kinds: object
      rows: Record<string, { editable?: boolean }>
    }>(TYPES)
    expect(tree).toMatchObject({ editable: false, kinds: {}, rows: { member: { editable: true } } })
    expect(Object.keys(tree.rows)).toEqual(['member'])

    const { items } = await keeper.json<{ items: Array<{ id: string }> }>(
      `${V1}/tree/member-type/root?take=10`,
    )
    const path = `${V1}/member-type/${items[0]?.id}`
    const model = await keeper.json<Record<string, unknown>>(path)
    const named = { ...model, name: 'Subscriber' }
    expect((await coder.put(path, named)).status).toBe(403)
    const saved = await keeper.put(path, named)
    expect(saved.status, await saved.clone().text()).toBe(200)

    const made = await keeper.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Mine' })
    expect(made.status, await made.clone().text()).toBe(201)
    const { key } = (await made.json()) as { key: string }
    const inOne = await keeper.call(path, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({ ...model, name: 'Not this' }),
    })
    expect(inOne.status).toBeGreaterThanOrEqual(400)
    expect((await keeper.json<{ name: string }>(path)).name).toBe('Subscriber')
  }, 60_000)

  test('the Inbox is shown to Site, to who reads entries, and to whom a request involves', () => {
    const who = (allowedSections: string[], permissions: string[] = [], isAdmin = false) =>
      ({ isAdmin, allowedSections, permissions }) as unknown as Principal
    const sees = (principal: Principal, involved = false) =>
      shownSections(principal, true, true, involved).includes(INBOX_SECTION)
    expect(sees(who([]))).toBe(false)
    expect(sees(who([SECTION_ALIASES.media, SECTION_ALIASES.code]))).toBe(false)
    expect(sees(who([]), true)).toBe(true)
    expect(sees(who([SECTION_ALIASES.site]))).toBe(true)
    expect(sees(who([], [READ]))).toBe(true)
    expect(sees(who([], [], true))).toBe(true)
  })
})

describe(`reviewing entries (${dialectUnderTest})`, () => {
  test('a group is not saved reviewing without sensitive answers, and is with them', async () => {
    const h = await site()
    const refused = await h.post(`${V1}/user-group`, group('half', [], [READ, REVIEW]))
    expect(refused.status).toBe(400)
    expect(await refused.json()).toMatchObject({
      title: 'The group needs See sensitive answers',
      detail: 'Approve, reject and delete needs See sensitive answers too.',
    })
    const made = await h.post(`${V1}/user-group`, group('whole', [], [READ, SENSITIVE, REVIEW]))
    expect(made.status, await made.clone().text()).toBe(201)
    const path = made.headers.get('umb-generated-resource')
    const again = await h.put(`${V1}/user-group/${path}`, group('whole', [], [READ, REVIEW]))
    expect(again.status).toBe(400)
  })

  test('groups add up: one from before that reviews, and one that sees sensitive answers', async () => {
    const h = await site()
    const { db } = h.server
    const half = await before(db, 'half', ['site'], [READ, REVIEW])
    const sensitive = await new UserGroupRepository(db).byAlias('sensitiveData')
    const holds = async (name: string, ...groups: string[]) => {
      const made = await h.post(`${V1}/user`, {
        kind: 'Default',
        email: `${name}@example.com`,
        userName: `${name}@example.com`,
        name,
        userGroupIds: groups.map((id) => ({ id })),
      })
      expect(made.status, await made.clone().text()).toBe(201)
      const { id } = await db.q
        .selectFrom('user_account')
        .select('id')
        .where('key', '=', made.headers.get('umb-generated-resource') as string)
        .executeTakeFirstOrThrow()
      const identity = await new AuthService(new AuthStore(db)).identityOf(Number(id))
      return (await principalOf(db, identity as NonNullable<typeof identity>)).permissions
    }
    expect((await new UserGroupRepository(db).byAlias('half'))?.permissions).toEqual([READ])
    expect(await holds('alone', half)).not.toContain(REVIEW)
    expect(await holds('both', half, sensitive?.key as string)).toContain(REVIEW)
  })

  test('the Editors of a new site read only, and no group reviews without sensitive answers', async () => {
    const db = await seeded()
    const rows = await db.q
      .selectFrom('user_group_permission as p')
      .innerJoin('user_group as g', 'g.key', 'p.user_group_key')
      .select(['g.alias', 'p.permission'])
      .execute()
    const verbs = (alias: string) =>
      rows.filter((r) => String(r.alias) === alias).map((r) => String(r.permission))
    expect(verbs('editor')).toContain(READ)
    for (const alias of new Set(rows.map((r) => String(r.alias)))) {
      if (alias === 'admin') continue
      expect(withoutLoneReview(verbs(alias), [{ alias }]), alias).toEqual(verbs(alias))
    }
    expect(verbs('editor')).not.toContain(REVIEW)
  })
})

describe(`someone holding what is gone, compared and as a CI job (${dialectUnderTest})`, () => {
  test('neither has more for it (857)', async () => {
    const h = await site()
    const { db } = h.server
    const sections = ['site', 'pages', 'users']
    const plain = await before(db, 'plain', sections, [READ])
    const left = await before(db, 'left', [...sections, 'types', 'approvals'], [READ, REVIEW])
    const code = await before(db, 'coding', [...sections, 'code'], [READ])
    const access = async (key: string) => {
      const alias = (await new UserGroupRepository(db).byKey(key))?.alias as string
      const by = await signInAsGroup(h, alias)
      open.push(by)
      const { id } = await by.json<{ id: string }>(`${V1}/user/current`)
      const row = await db.q
        .selectFrom('user_account')
        .select('id')
        .where('key', '=', id)
        .executeTakeFirstOrThrow()
      const identity = await new AuthService(new AuthStore(db)).identityOf(Number(row.id))
      const principal = await principalOf(db, identity as NonNullable<typeof identity>)
      return { ...principal, standing: new Set<string>() }
    }
    const [a, b, c] = [await access(plain), await access(left), await access(code)]
    const places = {
      document: new Map(),
      media: new Map(),
      element: new Map(),
      blueprint: new Map(),
    }
    expect(coversAccess(a, b, places)).toBe(true)
    expect(coversAccess(b, a, places)).toBe(true)
    expect(coversAccess(b, c, places)).toBe(false)
    expect(coversAccess(c, b, places)).toBe(true)

    // A CI job acting as that group is given no area for the one that went.
    const job = await ciAccess(db, [left])
    expect(job.allowedSections).not.toContain('Crombolo.Section.Types')
    expect(job.allowedSections).not.toContain(SECTION_ALIASES.code)
    expect(job.groups.flatMap((g) => g.defaults)).not.toContain(REVIEW)
  })
})

describe('the upgrade', () => {
  const KINDS: Array<[string, string[], string[], string[]]> = [
    ['Both', ['site', 'types', 'code', 'members'], [], []],
    ['Coders', ['site', 'types', 'code'], [], ['member types, which need Members']],
    [
      'Modellers',
      ['site', 'structure'],
      [],
      ['types and forms, which need Code', 'member types, which need Members'],
    ],
    ['Watchers', ['approvals'], [], ["approval requests that don't involve its people"]],
    [
      'Reviewers',
      ['site'],
      [READ, REVIEW],
      ['approving, rejecting and deleting form entries, which need seeing sensitive answers'],
    ],
    ['Trusted', ['site'], [READ, REVIEW, SENSITIVE], []],
    ['Plain', ['site', 'code'], [READ], []],
  ]
  const expected = KINDS.filter(([, , , loses]) => loses.length > 0).map(([name, , , loses]) => ({
    group: name,
    loses,
  }))

  test(`names each group that loses something, and what (${dialectUnderTest})`, async () => {
    const db = await seeded()
    for (const [name, sections, verbs] of KINDS) await before(db, name, sections, verbs)
    expect(await groupsLosing(db)).toEqual(expected)
    expect(losesAreas([tableNamesMigration.name])).toBe(true)
    expect(losesAreas([])).toBe(false)
  })

  test('`upgrade check` and `upgrade` name them, give nobody anything, and once run say nothing', async () => {
    const local = localSite('areas-dropped')
    dirs.push(local.dir)
    const { db } = await bootstrapDatabase(local.config)
    try {
      for (const [name, sections, verbs] of KINDS) await before(db, name, sections, verbs)
      // As the release before left it: 0.114's step still to run.
      for (const statement of [
        ...PERSON_PICTURES_REWIND,
        ...REJECTION_THREADS_REWIND,
        ...TABLE_NAMES_REWIND,
      ])
        await db.exec(statement)
      await db.exec('UPDATE key_value SET value = ? WHERE key = ?', [
        tableNamesMigration.from,
        MIGRATION_STATE_KEY,
      ])
    } finally {
      await db.close()
    }
    const held = () =>
      withSiteDb(local, async (at) => {
        const out: Record<string, unknown> = {}
        for (const [name] of KINDS) {
          const now = await new UserGroupRepository(at).byAlias(name)
          out[name] = [await heldBy(at, name), [...(now?.permissions ?? [])].sort()]
        }
        return out
      })
    const was = await held()

    const check = cli(local, ['upgrade', 'check'])
    const ran = cli(local, ['upgrade', '--backup-taken'])
    expect(ran.code, ran.out + ran.err).toBe(0)
    for (const { out } of [check, ran]) {
      for (const losing of expected) expect(out).toContain(`group    ${groupLosingSays(losing)}`)
      for (const name of ['Both', 'Trusted', 'Plain']) expect(out).not.toContain(`"${name}"`)
    }
    expect(await held()).toEqual(was)
    expect(cli(local, ['upgrade', 'check']).out).not.toContain('group    ')
  }, 120_000)

  test('`users groups` offers neither area, drops one named, and refuses half of reviewing', () => {
    const local = localSite('areas-dropped-groups')
    dirs.push(local.dir)
    const run = (...args: string[]) => cli(local, ['users', 'groups', ...args])
    const listed = run('sections').out
    for (const gone of ['types', 'approvals', 'Approvals', 'Types and forms'])
      expect(listed).not.toMatch(new RegExp(`^\\s*${gone}\\b`, 'm'))

    const lone = ['--permission', 'form-entries:read', '--permission', 'form-entries:manage']
    const refused = run('new', 'half', '--name', 'Half', ...lone)
    expect(refused.code).not.toBe(0)
    expect(refused.err).toContain('form-entries:manage needs form-entries:sensitive too.')
    const made = run(
      'new',
      'whole',
      '--name',
      'Whole',
      '--section',
      'approvals',
      ...lone,
      '--permission',
      'form-entries:sensitive',
    )
    expect(made.code, made.err).toBe(0)
    expect(made.err).toContain('"approvals" is left out: Approvals is no longer a section.')
    const show = JSON.parse(run('show', 'whole', '-o', 'json').out)
    expect((show.data ?? show).sections).toEqual([])
    const halved = run('update', 'whole', '--remove-permission', 'form-entries:sensitive')
    expect(halved.code).not.toBe(0)
    expect(halved.err).toContain('form-entries:manage needs form-entries:sensitive too.')
  }, 120_000)

  test('a group file from before is read without them, `upgrade check` says so, and --fix writes it so', () => {
    const local = localSite('areas-dropped-file')
    dirs.push(local.dir)
    const file = 'schema/user-groups/reviewers.ts'
    writeFiles(local.dir, {
      [file]: `import { userGroup } from '@crombolo/crombolo/schema'

export const reviewers = userGroup({
  name: 'Reviewers',
  sections: ['site', 'approvals'],
  permissions: ['${READ}', '${REVIEW}'],
})
`,
    })
    const check = cli(local, ['upgrade', 'check']).out
    expect(check).toContain('approvals is left out, as Approvals is no longer a section')
    expect(check).toContain(
      'form-entries:manage is left out, as it needs form-entries:sensitive too',
    )
    const fixed = cli(local, ['upgrade', 'check', '--fix', '--backup-taken'])
    expect(fixed.code, fixed.out + fixed.err).toBe(0)
    const now = readFileSync(join(local.dir, file), 'utf8')
    expect(now).toContain("sections: ['site'],")
    expect(now).toContain(`permissions: ['${READ}'],`)
    expect(cli(local, ['types', 'sync']).code).toBe(0)
  }, 120_000)
})

describe('from the command line, signed in', () => {
  test('types and forms ask for Code, and a member type for Members', async () => {
    const local = localSite('areas-dropped-types')
    dirs.push(local.dir)
    writeFiles(local.dir, {
      'schema/member-types/trader.type.ts': `import { memberType } from '@crombolo/crombolo/schema'

export const trader = memberType({ name: 'Trader' })
`,
      'components/content-types/plainPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const plainPage = pageType({ name: 'Page', allowAtRoot: true })
`,
    })
    const h = await serveSite(local)
    try {
      await before(h.server.db, 'coders', ['site', 'code'])
      await before(h.server.db, 'keepers', ['members'])
      await before(h.server.db, 'modellers', ['site', 'types'])
      for (const alias of ['coders', 'keepers', 'modellers'])
        await signInAsGroup(h, alias, `${alias}@example.com`)
    } finally {
      await h.db.close()
    }
    const run = (...args: string[]) => cli(local, args, { CROMBOLO_CLI_ACCESS: 'sign-in' })
    const REFUSED = ERROR_KINDS.refused.exitCode
    const codes = async (alias: string) => {
      await keepSignIn(local, await sessionFor(local, `${alias}@example.com`))
      return [
        ['types', 'show', 'plainPage'],
        ['types', 'show', 'trader'],
        ['forms', 'list'],
      ].map((args) => run(...args).code)
    }
    expect(await codes('modellers')).toEqual([REFUSED, REFUSED, REFUSED])
    expect(await codes('coders')).toEqual([0, REFUSED, 0])
    expect(run('types', 'list').out).not.toContain('trader')
    expect(run('types', 'show', 'trader').err).toContain('needs the Members section')
    expect(await codes('keepers')).toEqual([REFUSED, 0, REFUSED])
    const listed = run('types', 'list').out
    expect(listed).toContain('trader')
    expect(listed).not.toContain('plainPage')
  }, 120_000)
})
