/**
 * Story 444: a site's members held by another site. Two real sites in one process: the
 * one that holds the members, served over HTTP, and the one content is made on, whose
 * Members section, pickers, Public Access and `site().members` work on the other's
 * members through its Management API, naming who acted, and which keeps none itself.
 *
 * The holding site runs on SQLite whatever the suite's dialect: two sites cannot share
 * the suite's one Postgres database, and what the holding site does with members is
 * proven on both elsewhere. The site under test here runs on the dialect under test.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { MemberResponse, Principal } from '@crombolo/api-management'
import { ObjectTypes, typeTemplateKey } from '@crombolo/core'
import {
  AuditLog,
  ContentTypeRepository,
  PublicAccessRepository,
  readKeyValue,
  SYSTEM_MEMBER_TYPE,
} from '@crombolo/data'
import {
  actingForValue,
  checkBundleContent,
  createDiagnosticsPort,
  createMembersClient,
  createMembersSource,
  createRemoteSiteMembers,
  exportMembers,
  exportSite,
  extractTarball,
  fileSystemMediaStore,
  loadConfig,
  MEMBERS_TIMEOUT_MS,
  MembersSourceDown,
  type MembersSourceHealth,
  memberBody,
  membersHealthOf,
  membersKeptAt,
  membersSourceFor,
  notAnswering,
  readActingFor,
  serviceAccountUses,
  withSiteWrites,
} from '@crombolo/server'
import {
  applyMembersSource,
  GROUP_SAVE,
  keptAtLine,
  LACKING_LINE,
  renameWarning,
  SOURCE_NOTICE,
  sourceState,
} from '../packages/backoffice-host/plugin/members-source.js'
import { followLiveGroups } from '../packages/server/src/member-group-names.ts'
import { REMOTE_DISCOVERY_PATH } from '../packages/server/src/site-public.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const CLIENT = { id: 'crombolo-back-office-content-site', secret: 'a-content-site-secret-1' }
const PLUGIN = `${BACKOFFICE}/crombolo/api`

const open: Harness[] = []
const served: Array<ReturnType<typeof Bun.serve>> = []
const dirs: string[] = []
afterEach(async () => {
  while (served.length > 0) served.pop()?.stop(true)
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`

const memberBodyFor = (name: string, groups: string[] = []) => ({
  memberType: { id: SYSTEM_MEMBER_TYPE.key },
  email: `${name}@example.test`,
  username: name,
  password: 'correct-horse-battery',
  isApproved: true,
  groups,
  values: [],
  variants: [{ culture: null, segment: null, name }],
})

/** A save of the member as they are, with `change` on top: what an editor's save sends. */
const savedAs = (member: MemberResponse, change: Record<string, unknown> = {}) => ({
  email: member.email,
  username: member.username,
  isApproved: member.isApproved,
  isLockedOut: member.isLockedOut,
  isTwoFactorEnabled: member.isTwoFactorEnabled,
  groups: member.groups,
  values: member.values,
  variants: member.variants,
  ...change,
})

interface Options {
  /** Whether the holding site trusts the content site's account to say who acted. */
  trusted?: boolean
  managedBy?: string[]
  /** Story 461: the content site's `liveSite.timeoutMs`. */
  timeoutMs?: number
  /** Story 494: the content site takes work in workspaces. */
  workspaces?: boolean
}

/** Story 461: what the address the content site calls does: pass to the holding site, hang or fail. */
type FrontMode = 'up' | 'hang' | 'fail' | 'earlier'

async function sites(options: Options = {}) {
  const holding = await signedInServer({
    eachPublished: true,
    config: {
      dialect: 'sqlite',
      sqliteFile: ':memory:',
      apiClient: CLIENT,
      allowMemberRegistration: true,
      members: {
        ...(options.trusted === false ? {} : { actorsFrom: [CLIENT.id] }),
        ...(options.managedBy ? { managedBy: options.managedBy } : {}),
      },
      remote: {
        enabled: true,
        environment: 'live',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'content',
      },
    },
  })
  open.push(holding)
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: (request) => holding.server.fetch(request),
  })
  served.push(server)
  // Story 461: the content site calls the holding site through this, which can be made
  // to hang or fail and then answer again at the same address.
  const front = { mode: 'up' as FrontMode, asked: 0 }
  const frontServer = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (request) => {
      front.asked += 1
      if (front.mode === 'hang') return new Promise<Response>(() => {})
      if (front.mode === 'fail') return new Response('Service Unavailable', { status: 503 })
      if (front.mode === 'earlier' && request.url.endsWith(REMOTE_DISCOVERY_PATH)) {
        // A release before 0.115.0 (story 850).
        const found = (await (await holding.server.fetch(request)).json()) as {
          capabilities: string[]
        }
        found.capabilities = found.capabilities.filter((c) => c !== 'member-groups-followed')
        return Response.json(found)
      }
      return holding.server.fetch(request)
    },
  })
  served.push(frontServer)
  const source = `http://127.0.0.1:${frontServer.port}`

  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'members-elsewhere-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx':
      'export default ({ model }) => <main>{model.name}</main>\n',
  })
  const content = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      ...(options.workspaces
        ? {
            workspaces: true,
            schemaWritable: true,
            componentsCacheDir: join(root, '.cache', 'components'),
          }
        : {}),
      liveSite: {
        address: source,
        client: CLIENT,
        ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
      },
    },
  })
  open.push(content)

  const visit = (h: Harness, path: string, init: RequestInit = {}) =>
    h.server.fetch(new Request(`${ORIGIN}${path}`, init))
  const register = (name: string) =>
    visit(holding, '/umbraco/members/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        name,
        email: `${name}@example.test`,
        username: name,
        password: 'correct-horse-battery',
      }),
    })
  const made = async (response: Response) => {
    expect(response.status, await response.clone().text()).toBe(201)
    return response.headers.get('umb-generated-resource') as string
  }
  const typeKey = (await new ContentTypeRepository(content.server.db).byAlias('contentPage'))
    ?.key as string
  const componentKey = typeTemplateKey(typeKey)
  const page = async (name: string) =>
    made(
      await content.post(`${V1}/document`, {
        documentType: { id: typeKey },
        template: { id: componentKey },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      }),
    )
  const audited = async (key: string) =>
    (await new AuditLog(holding.server.db).query({}, { skip: 0, take: 200 })).items.filter(
      (entry) => entry.entityKey === key,
    )
  const memberRows = async () =>
    Number(
      (
        await content.server.db.q
          .selectFrom('member')
          .select((eb) => eb.fn.countAll().as('n'))
          .executeTakeFirst()
      )?.n ?? 0,
    )
  const groupRows = async () =>
    (
      await content.server.db.q
        .selectFrom('node')
        .select('unique_id')
        .where('node_object_type', '=', ObjectTypes.MemberGroup)
        .execute()
    ).length
  return {
    holding,
    content,
    server: frontServer,
    front,
    source,
    register,
    made,
    page,
    audited,
    memberRows,
    groupRows,
    visit,
  }
}

describe('the setting', () => {
  const env = [
    'CROMBOLO_LIVE_SITE',
    'CROMBOLO_LIVE_SITE_CLIENT_ID',
    'CROMBOLO_LIVE_SITE_CLIENT_SECRET',
    'CROMBOLO_MEMBERS_ACTORS_FROM',
  ] as const
  const withEnv = (values: Partial<Record<(typeof env)[number], string>>, run: () => void) => {
    const before = Object.fromEntries(env.map((name) => [name, process.env[name]]))
    try {
      for (const name of env) delete process.env[name]
      Object.assign(process.env, values)
      run()
    } finally {
      for (const name of env)
        if (before[name] === undefined) delete process.env[name]
        else process.env[name] = before[name]
    }
  }

  test('a live site named in the environment holds the members; who acts is read there too', () => {
    withEnv(
      {
        CROMBOLO_LIVE_SITE: 'https://www.example.com/',
        CROMBOLO_LIVE_SITE_CLIENT_ID: 'crombolo-back-office-a',
        CROMBOLO_LIVE_SITE_CLIENT_SECRET: 'a-secret',
        CROMBOLO_MEMBERS_ACTORS_FROM: ' one , two ,',
      },
      () => {
        const config = loadConfig({})
        expect(config.members).toMatchObject({ actorsFrom: ['one', 'two'] })
        expect(membersSourceFor(config)?.source).toBe('https://www.example.com')
        expect(loadConfig({ members: { actorsFrom: ['three'] } }).members).toMatchObject({
          actorsFrom: ['three'],
        })
      },
    )
  })

  test('without it, members are this site’s own', () => {
    withEnv({}, () => {
      expect(loadConfig({}).liveSite).toBeUndefined()
      expect(membersSourceFor(loadConfig({}))).toBeUndefined()
    })
  })

  test('a malformed list of who may act refuses to boot', () => {
    withEnv({}, () => {
      expect(() => loadConfig({ members: { actorsFrom: [' '] } })).toThrow(
        'members.actorsFrom in crombolo.config.ts is a list of API client ids.',
      )
    })
  })
})

describe('who acted', () => {
  test('Service accounts says what a trusted account is for', () => {
    expect(serviceAccountUses({ members: { actorsFrom: ['a'] } })('a')).toEqual([
      "Manages this site's members from another site, saying who for",
    ])
    expect(serviceAccountUses({ members: { actorsFrom: ['a'] } })('b')).toEqual([])
  })

  test('the header carries an id and a name, and is read back limited and clean', () => {
    const value = actingForValue({ id: 'b1f0|x', name: 'Ada Lovelace, route POST /x' })
    expect(readActingFor(value)).toEqual({ id: 'b1f0|x', name: 'Ada Lovelace, route POST /x' })
    expect(readActingFor(`id|${encodeURIComponent('A\u0007da')}`)).toEqual({
      id: 'id',
      name: 'Ada',
    })
    expect(readActingFor(`${'a'.repeat(300)}|${'b'.repeat(300)}`)).toEqual({
      id: 'a'.repeat(200),
      name: 'b'.repeat(100),
    })
    for (const bad of [null, '', 'no-bar', '|name', '%E0%A4%A|x'])
      expect(readActingFor(bad)).toBe(undefined)
  })

  test('a save sends what the Management API reads, and no password it was not given', () => {
    const input = {
      key: 'k',
      memberTypeKey: 't',
      email: 'a@example.test',
      username: 'a',
      isApproved: true,
      isLockedOut: false,
      isTwoFactorEnabled: false,
      groupKeys: undefined,
      values: [{ alias: 'x', culture: null, segment: null, value: 1 }],
      variants: [{ culture: null, segment: null, name: 'A' }],
    }
    expect(memberBody({ ...input, password: 'p' }, true)).toMatchObject({
      id: 'k',
      memberType: { id: 't' },
      password: 'p',
    })
    const update = memberBody(input, false)
    expect(update).not.toHaveProperty('groups')
    expect(update).not.toHaveProperty('newPassword')
    expect(update.values).toEqual([{ alias: 'x', culture: null, segment: null, value: 1 }])
  })

  test('the back office says where members are kept, and warns before a rename', () => {
    expect(keptAtLine('https://www.example.com')).toBe(
      'Members are kept at https://www.example.com.',
    )
    expect(renameWarning({ pages: 3, from: 'Gold', to: 'Premium', source: 'https://x.test' })).toBe(
      '3 pages here have rules naming "Gold". They are changed to name "Premium", but its members can\'t open those pages at https://x.test until that change arrives there.',
    )
    expect(
      renameWarning({ pages: 1, from: 'Gold', to: 'Premium', source: 'https://x.test' }),
    ).toContain('1 page here has a rule naming "Gold". It is changed')
  })
})

describe(`members held by another site (${dialectUnderTest})`, () => {
  test('the Members section lists that site’s members and groups, one who signed up a moment ago included', async () => {
    const { holding, content, register } = await sites()
    expect((await holding.post(`${V1}/member-group`, { name: 'Gold' })).status).toBe(201)
    expect((await holding.post(`${V1}/member`, memberBodyFor('ada'))).status).toBe(201)
    expect((await register('grace')).status).toBe(200)

    const listed = await content.json<{ items: MemberResponse[]; total: number }>(
      `${V1}/filter/member?skip=0&take=100`,
    )
    expect(listed.items.map((m) => m.username).sort()).toEqual(['ada', 'grace'])
    const groups = await content.json<{ items: Array<{ name: string }> }>(
      `${V1}/tree/member-group/root?skip=0&take=100`,
    )
    expect(groups.items.map((g) => g.name)).toEqual(['Gold'])
    const searched = await content.json<{ items: Array<{ id: string }> }>(
      `${V1}/item/member/search?query=grace&skip=0&take=10`,
    )
    expect(searched.items).toHaveLength(1)
    const status = await content.json<{ source: string; answering: boolean }>(
      `${PLUGIN}/members-source`,
    )
    expect(status.answering).toBe(true)
  }, 30_000)

  test('someone without Members is told nothing of the other site, and the back office loads quietly', async () => {
    const { content } = await sites()
    const writer = await signInAsGroup(content, 'writer')
    const asked = await writer.call(`${PLUGIN}/members-source`)
    expect(asked.status).toBe(200)
    expect(await asked.json()).toEqual({ source: null })
  }, 30_000)

  test('editing, disabling, adding and deleting a member changes it there at once, the person who did it audited', async () => {
    const { holding, content, made, audited, memberRows } = await sites()
    const key = await made(await content.post(`${V1}/member`, memberBodyFor('ada')))
    const there = await holding.json<MemberResponse>(`${V1}/member/${key}`)
    expect(there.username).toBe('ada')

    const read = await content.json<MemberResponse>(`${V1}/member/${key}`)
    const renamed = await content.put(
      `${V1}/member/${key}`,
      savedAs(read, { variants: [{ culture: null, segment: null, name: 'Ada L' }] }),
    )
    expect(renamed.status, await renamed.clone().text()).toBe(200)
    expect((await holding.json<MemberResponse>(`${V1}/member/${key}`)).variants[0]?.name).toBe(
      'Ada L',
    )
    const disabled = await content.put(
      `${V1}/member/${key}`,
      savedAs(await content.json<MemberResponse>(`${V1}/member/${key}`), { isApproved: false }),
    )
    expect(disabled.status).toBe(200)
    expect((await holding.json<MemberResponse>(`${V1}/member/${key}`)).isApproved).toBe(false)

    const entries = await audited(key)
    expect(entries.length).toBeGreaterThanOrEqual(3)
    for (const entry of entries) {
      expect(entry.actor?.name).toBe('Administrator')
      expect(entry.detail).toMatch(/by Administrator, through /i)
    }

    expect((await content.del(`${V1}/member/${key}`)).status).toBe(200)
    expect((await holding.call(`${V1}/member/${key}`)).status).toBe(404)
    expect((await audited(key)).some((e) => e.action === 'Delete' && e.actor !== null)).toBe(true)
    expect(await memberRows()).toBe(0)
  }, 30_000)

  test('an account the other site does not list is audited as itself, with nobody named', async () => {
    const { content, made, audited } = await sites({ trusted: false })
    const key = await made(await content.post(`${V1}/member`, memberBodyFor('ada')))
    const entries = await audited(key)
    expect(entries.length).toBeGreaterThan(0)
    for (const entry of entries) {
      expect(entry.actor).toBeNull()
      expect(entry.detail ?? '').not.toContain('through')
    }
  }, 30_000)

  test('a header from a caller not listed is ignored, whoever sends it', async () => {
    const { holding, made, audited } = await sites()
    const key = await made(
      await holding.call(`${V1}/member`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'Crombolo-Acting-For': actingForValue({ id: 'x', name: 'Mallory' }),
        },
        body: JSON.stringify(memberBodyFor('eve')),
      }),
    )
    for (const entry of await audited(key)) expect(entry.actor).toBeNull()
  }, 30_000)

  test('a refusal there comes back in its words, and nothing is written here', async () => {
    const { content, made, memberRows } = await sites({ managedBy: ['crombolo-back-office-other'] })
    await made(await content.post(`${V1}/member`, memberBodyFor('ada')))
    const taken = await content.post(`${V1}/member`, memberBodyFor('ada'))
    expect(taken.status).toBe(400)
    expect(await taken.text()).toContain('Another member already uses this username.')
    expect(await memberRows()).toBe(0)
  }, 30_000)

  test('a member a directory keeps there is read-only here too', async () => {
    const { content, made } = await sites({ managedBy: [CLIENT.id] })
    const key = await made(await content.post(`${V1}/member`, memberBodyFor('kept')))
    const member = await content.json<MemberResponse>(`${V1}/member/${key}`)
    expect(member.managedBy?.clientId).toBe(CLIENT.id)
    expect(member.flags).toEqual([{ alias: 'Crombolo.Member.Managed' }])
    const manager = await content.json<{ managedBy: { clientId: string } }>(
      `${PLUGIN}/members/${key}/manager`,
    )
    expect(manager.managedBy.clientId).toBe(CLIENT.id)
    expect((await content.del(`${PLUGIN}/members/${key}/manager`)).status).toBe(403)
  }, 30_000)

  test('member groups are added, renamed and removed there; a rename rewrites this site’s rules', async () => {
    const { holding, content, made, page, groupRows } = await sites()
    const home = await page('Home')
    const login = await page('Login')
    const denied = await page('Denied')
    const adaPage = await page('For Ada')
    const gold = await made(await content.post(`${V1}/member-group`, { name: 'Gold' }))
    expect((await holding.json<{ name: string }>(`${V1}/member-group/${gold}`)).name).toBe('Gold')

    const ada = await made(await holding.post(`${V1}/member`, memberBodyFor('ada', [gold])))
    // A page's Public Access picks that site's groups and members.
    expect(
      (
        await content.post(`${V1}/document/${home}/public-access`, {
          memberUserNames: [],
          memberGroupNames: ['Gold'],
          loginDocument: { id: login },
          errorDocument: { id: denied },
        })
      ).status,
    ).toBe(201)
    const entry = await content.json<{ groups: unknown[] }>(`${V1}/document/${home}/public-access`)
    expect(entry.groups).toEqual([{ id: gold, name: 'Gold', flags: [] }])
    expect(
      (
        await content.post(`${V1}/document/${adaPage}/public-access`, {
          memberUserNames: ['ada'],
          memberGroupNames: [],
          loginDocument: { id: login },
          errorDocument: { id: denied },
        })
      ).status,
    ).toBeLessThan(300)
    const named = await content.json<{ members: Array<{ id: string }> }>(
      `${V1}/document/${adaPage}/public-access`,
    )
    expect(named.members.map((m) => m.id)).toEqual([ada])

    const counted = await content.json<Record<string, unknown>>(
      `${PLUGIN}/member-groups/${gold}/rules`,
    )
    expect(counted).toEqual({ name: 'Gold', pages: 1, rewritten: true, followed: true })

    expect((await content.put(`${V1}/member-group/${gold}`, { name: 'Premium' })).status).toBe(200)
    expect((await holding.json<{ name: string }>(`${V1}/member-group/${gold}`)).name).toBe(
      'Premium',
    )
    const rule = await new PublicAccessRepository(content.server.db).byNodeKey(home)
    expect(rule?.memberGroupNames).toEqual(['Premium'])
    expect(
      (await content.json<{ pages: number }>(`${PLUGIN}/member-groups/${gold}/rules`)).pages,
    ).toBe(1)

    const duplicate = await content.post(`${V1}/member-group`, { name: 'Premium' })
    expect(duplicate.status).toBe(400)
    expect((await content.del(`${V1}/member-group/${gold}`)).status).toBe(200)
    expect((await holding.call(`${V1}/member-group/${gold}`)).status).toBe(404)
    expect(await groupRows()).toBe(0)
  }, 30_000)

  /** A page of the content site's for these groups. */
  const ruledPage = async (
    { content, page }: Awaited<ReturnType<typeof sites>>,
    name: string,
    groups: string[],
  ) => {
    const key = await page(name)
    const set = await content.post(`${V1}/document/${key}/public-access`, {
      memberUserNames: [],
      memberGroupNames: groups,
      loginDocument: { id: key },
      errorDocument: { id: key },
    })
    expect(set.status, await set.clone().text()).toBe(201)
    return key
  }

  test('one that leaves its own rules as they were is warned of; the rules here follow (850)', async () => {
    const s = await sites()
    s.front.mode = 'earlier'
    const gold = await s.made(await s.content.post(`${V1}/member-group`, { name: 'Gold' }))
    const home = await ruledPage(s, 'Home', ['Gold'])
    expect(
      await s.content.json<Record<string, unknown>>(`${PLUGIN}/member-groups/${gold}/rules`),
    ).toMatchObject({ pages: 1, followed: false })
    expect((await s.content.put(`${V1}/member-group/${gold}`, { name: 'Premium' })).status).toBe(
      200,
    )
    const rules = new PublicAccessRepository(s.content.server.db)
    expect((await rules.byNodeKey(home))?.memberGroupNames).toEqual(['Premium'])
  }, 30_000)

  test('a rule for a group or member that site has not got is refused by name; one added there a moment ago is found (914)', async () => {
    const s = await sites()
    await s.made(await s.holding.post(`${V1}/member-group`, { name: 'Gold' }))
    const home = await ruledPage(s, 'Home', ['Gold'])
    const rules = new PublicAccessRepository(s.content.server.db)
    const named = (memberGroupNames: string[], memberUserNames: string[] = []) =>
      s.content.put(`${V1}/document/${home}/public-access`, {
        memberUserNames,
        memberGroupNames,
        loginDocument: { id: home },
        errorDocument: { id: home },
      })
    for (const [answer, name] of [
      [await named(['Gold', 'Silver']), 'member group "Silver"'],
      [await named([], ['ada']), 'member "ada"'],
    ] as const) {
      expect(answer.status).toBe(400)
      expect(await answer.json()).toMatchObject({ detail: `There is no ${name}.` })
    }
    expect((await rules.byNodeKey(home))?.memberGroupNames).toEqual(['Gold'])

    await s.made(await s.holding.post(`${V1}/member-group`, { name: 'Silver' }))
    expect((await named(['silver'])).status).toBe(200)
    expect((await rules.byNodeKey(home))?.memberGroupNames).toEqual(['Silver'])

    s.front.mode = 'fail'
    expect((await named(['Bronze'])).status).toBe(503)
    expect((await rules.byNodeKey(home))?.memberGroupNames).toEqual(['Silver'])
  }, 30_000)

  test('groups renamed at the live site itself are followed here once they are next listed (850)', async () => {
    const s = await sites({ workspaces: true })
    const gold = await s.made(await s.holding.post(`${V1}/member-group`, { name: 'Gold' }))
    const staff = await s.made(await s.holding.post(`${V1}/member-group`, { name: 'Staff' }))
    const home = await ruledPage(s, 'Home', ['Gold'])
    const { db } = s.content.server
    const client = createMembersClient({ source: s.source, client: CLIENT })
    const listed = async () => createMembersSource(client).groups()
    expect(await followLiveGroups(db, await listed())).toBe(false)

    // The two change names with each other, and a new group takes a name nobody has any more.
    for (const [key, name] of [
      [gold, 'Between'],
      [staff, 'Gold'],
      [gold, 'Staff'],
    ])
      expect((await s.holding.put(`${V1}/member-group/${key}`, { name })).status).toBe(200)
    expect(await followLiveGroups(db, await listed())).toBe(true)
    const rules = new PublicAccessRepository(db)
    expect((await rules.byNodeKey(home))?.memberGroupNames).toEqual(['Staff'])

    expect((await s.holding.put(`${V1}/member-group/${gold}`, { name: 'Premium' })).status).toBe(
      200,
    )
    await s.made(await s.holding.post(`${V1}/member-group`, { name: 'Staff' }))
    expect(await followLiveGroups(db, await listed())).toBe(true)
    expect((await rules.byNodeKey(home))?.memberGroupNames).toEqual(['Premium'])
    expect(await followLiveGroups(db, await listed())).toBe(false)
  }, 30_000)

  test('health reads the groups there, and says when that site can’t be asked (850)', async () => {
    const s = await sites()
    await s.made(await s.holding.post(`${V1}/member-group`, { name: 'Gold' }))
    await ruledPage(s, 'Home', ['Gold'])
    const silver = await s.made(await s.content.post(`${V1}/member-group`, { name: 'Silver' }))
    await ruledPage(s, 'Old', ['Silver'])
    expect((await s.content.del(`${V1}/member-group/${silver}`)).status).toBe(200)
    const { config, db } = s.content.server
    const found = async () =>
      (
        await createDiagnosticsPort({
          config,
          db,
          media: fileSystemMediaStore(config.mediaDir),
        }).run('Content')
      )?.at(-1)?.results
    expect(await found()).toEqual([
      {
        resultType: 'Warning',
        message:
          'The page "Old" is for the member group "Silver", which doesn’t exist. Choose who may see it again, in its public access.',
      },
    ])
    s.front.mode = 'fail'
    const away = await found()
    expect(away).toHaveLength(1)
    expect(away?.[0]?.resultType).toBe('Warning')
    expect(away?.[0]?.message).not.toContain('Silver')
  }, 30_000)

  test('a server that lists the live site’s groups follows them itself (850)', async () => {
    const s = await sites()
    const gold = await s.made(await s.holding.post(`${V1}/member-group`, { name: 'Gold' }))
    const home = await ruledPage(s, 'Home', ['Gold'])
    // The page's access names its groups, which lists them.
    const shown = () => s.content.json(`${V1}/document/${home}/public-access`)
    await shown()
    const until = async (check: () => Promise<boolean>) => {
      for (let i = 0; i < 100 && !(await check()); i++) await Bun.sleep(50)
      expect(await check()).toBe(true)
    }
    const { db } = s.content.server
    await until(
      async () =>
        (await readKeyValue(db, 'crombolo:live-member-groups'))?.includes('Gold') === true,
    )
    expect((await s.holding.put(`${V1}/member-group/${gold}`, { name: 'Premium' })).status).toBe(
      200,
    )
    // A group added from here has them listed again, as the minute they are kept for does.
    await s.made(await s.content.post(`${V1}/member-group`, { name: 'Other' }))
    await shown()
    await until(
      async () =>
        (await new PublicAccessRepository(db).byNodeKey(home))?.memberGroupNames[0] === 'Premium',
    )
  }, 30_000)

  test('preview’s groups are that site’s', async () => {
    const { holding, content } = await sites()
    expect((await holding.post(`${V1}/member-group`, { name: 'Gold' })).status).toBe(201)
    const choice = await content.json<{ groups: Array<{ name: string }> }>(
      `${PLUGIN}/preview-member`,
    )
    expect(choice.groups.map((g) => g.name)).toEqual(['Gold'])
  }, 30_000)

  test('site().members reads and writes that site’s members, named in its audit as the code that wrote', async () => {
    const { holding, content, made, audited } = await sites()
    const gold = await made(await holding.post(`${V1}/member-group`, { name: 'Gold' }))
    const ada = await made(await holding.post(`${V1}/member`, memberBodyFor('ada')))
    const source = membersSourceFor(content.server.config)
    if (!source) throw new Error('no members source')
    const build = createRemoteSiteMembers({
      db: content.server.db,
      source,
      groups: { managed: ['Gold'] },
    })
    const staff = build(async () => ({
      kind: 'user',
      principal: {
        id: crypto.randomUUID(),
        name: 'Staff',
        allowedSections: ['Umb.Section.Members'],
        groups: [],
      } as unknown as Principal,
    }))
    const said = (result: { isOk(): boolean; message?: string; status?: number }) =>
      result.isOk() ? 'ok' : `${result.status} ${result.message}`

    const found = await staff.byUsername('ada')
    expect(found.isOk()).toBe(true)
    if (found.isOk()) expect(found.value.key).toBe(ada)
    const listed = await staff.list()
    expect(listed.isOk() && listed.value.items.map((m) => m.username)).toEqual(['ada'])

    const inJob = <T>(run: () => T) =>
      withSiteWrites({ via: 'job members.tidy', source: 'job' }, run)
    expect(said(await inJob(() => staff.update(ada, { name: 'Ada L' })))).toBe('ok')
    expect(said(await inJob(() => staff.addToGroups(ada, ['Gold'])))).toBe('ok')
    const there = await holding.json<MemberResponse>(`${V1}/member/${ada}`)
    expect(there.variants[0]?.name).toBe('Ada L')
    expect(there.groups).toEqual([gold])
    const got = await staff.get(ada)
    expect(got.isOk() && got.value.groups).toEqual(['Gold'])
    for (const entry of (await audited(ada)).filter((e) => e.action === 'Save'))
      expect(entry.actor?.name).toBe('job members.tidy')

    expect(said(await inJob(() => staff.delete(ada)))).toBe('ok')
    expect((await holding.call(`${V1}/member/${ada}`)).status).toBe(404)
    expect(said(await staff.get(ada))).toBe('404 There is no such member.')
  }, 30_000)

  test('this site holds no members: sign-in, registration and reset are off', async () => {
    const { content, visit, memberRows, groupRows, source } = await sites()
    for (const path of ['login', 'register', 'forgot-password'])
      expect(
        (
          await visit(content, `/umbraco/members/${path}`, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ username: 'ada', password: 'x', email: 'ada@example.test' }),
          })
        ).status,
      ).toBe(404)
    expect(
      (
        await visit(content, '/umbraco/delivery/api/v1/security/member/token', {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: 'grant_type=client_credentials&client_id=x&client_secret=y',
        })
      ).status,
    ).toBe(404)
    await expect(
      exportMembers(content.server.db, content.server.config, {
        out: join(process.cwd(), 'output', 'never.tgz'),
        passphrase: 'a-passphrase-long-enough',
      }),
    ).rejects.toThrow(`This site holds no members: they are kept at ${source}.`)
    expect(await memberRows()).toBe(0)
    expect(await groupRows()).toBe(0)
  }, 30_000)

  test('with the other site unreachable, the Members section says so and writes nothing', async () => {
    const { content, server, source, memberRows } = await sites()
    server.stop(true)
    const listed = await content.call(`${V1}/filter/member?skip=0&take=10`)
    expect(listed.status).toBe(503)
    expect(((await listed.json()) as { title: string }).title).toBe(notAnswering(source))
    const added = await content.post(`${V1}/member`, memberBodyFor('ada'))
    expect(added.status).toBe(503)
    const status = await content.json<{ source: string; answering: boolean; message: string }>(
      `${PLUGIN}/members-source`,
    )
    expect(status).toEqual({ source, answering: false, message: notAnswering(source) })
    expect(await memberRows()).toBe(0)
  }, 30_000)

  test('a refused account is said in words', async () => {
    const { source } = await sites()
    const client = createMembersClient({ source, client: { id: CLIENT.id, secret: 'wrong' } })
    await expect(
      client.remote('members-held', 'GET', 'members-held/member-groups', {
        query: { skip: 0, take: 1 },
      }),
    ).rejects.toThrow(
      `${source} refused this site's service account, ${CLIENT.id}: check liveSite.client.`,
    )
  }, 30_000)

  test('a token is kept until it expires', async () => {
    const { source } = await sites()
    let asked = 0
    let now = 0
    const client = createMembersClient({
      source,
      client: CLIENT,
      now: () => now,
      fetch: ((input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith('/security/back-office/token')) asked += 1
        return fetch(input, init)
      }) as typeof fetch,
    })
    for (let i = 0; i < 3; i++)
      expect(
        (
          await client.remote('members-held', 'GET', 'members-held/member-groups', {
            query: { skip: 0, take: 1 },
          })
        ).ok,
      ).toBe(true)
    expect(asked).toBe(1)
    now += 60 * 60 * 1000
    expect(
      (
        await client.remote('members-held', 'GET', 'members-held/member-groups', {
          query: { skip: 0, take: 1 },
        })
      ).ok,
    ).toBe(true)
    expect(asked).toBe(2)
  }, 30_000)
})

/** Story 461: every member and member group operation of the Management API, as the content site is asked it. */
const memberOperations = (member: string, group: string) =>
  [
    ['GET', `${V1}/filter/member?skip=0&take=10`],
    ['GET', `${V1}/item/member?id=${member}`],
    ['GET', `${V1}/item/member/search?query=ada&skip=0&take=10`],
    ['POST', `${V1}/member`, memberBodyFor('ada')],
    ['GET', `${V1}/member/${member}`],
    ['PUT', `${V1}/member/${member}`, savedAs(memberBodyFor('ada') as unknown as MemberResponse)],
    ['DELETE', `${V1}/member/${member}`],
    [
      'PUT',
      `${V1}/member/${member}/validate`,
      savedAs(memberBodyFor('ada') as unknown as MemberResponse),
    ],
    ['GET', `${V1}/item/member-group?id=${group}`],
    ['GET', `${V1}/member-group?skip=0&take=10`],
    ['POST', `${V1}/member-group`, { name: 'Gold' }],
    ['GET', `${V1}/member-group/${group}`],
    ['PUT', `${V1}/member-group/${group}`, { name: 'Gold plus' }],
    ['DELETE', `${V1}/member-group/${group}`],
    ['GET', `${V1}/tree/member-group/root?skip=0&take=10`],
  ] as const

describe(`when the site that holds them doesn't answer (461, ${dialectUnderTest})`, () => {
  const ask = (h: Harness, [method, path, body]: readonly [string, string, unknown?]) =>
    h.call(path, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    })

  const answersDown = async (h: Harness, source: string, withinMs: number) => {
    const member = crypto.randomUUID()
    const group = crypto.randomUUID()
    for (const operation of memberOperations(member, group)) {
      const started = performance.now()
      const answer = await ask(h, operation)
      const took = performance.now() - started
      const said = (await answer.json().catch(() => ({}))) as { title?: string }
      expect({
        operation: operation.slice(0, 2),
        status: answer.status,
        title: said.title,
      }).toEqual({ operation: operation.slice(0, 2), status: 503, title: notAnswering(source) })
      expect(took).toBeLessThan(withinMs)
    }
  }

  test('a site that refuses: every member and group operation answers 503 naming it, and nothing is written', async () => {
    const { content, server, source, memberRows, groupRows } = await sites()
    server.stop(true)
    await answersDown(content, source, 5000)
    // What only this site knows: a new member's form checked against its member types, a
    // member's ancestors (none), and this site's own references to a member.
    const member = crypto.randomUUID()
    for (const [method, path, body] of [
      ['POST', `${V1}/member/validate`, memberBodyFor('ada')],
      ['GET', `${V1}/item/member/ancestors?id=${member}`],
      ['GET', `${V1}/member/${member}/referenced-by?skip=0&take=10`],
      ['GET', `${V1}/member/${member}/referenced-descendants?skip=0&take=10`],
      ['GET', `${V1}/member/are-referenced?id=${member}`],
    ] as const)
      expect({ path, status: (await ask(content, [method, path, body])).status }).toEqual({
        path,
        status: 200,
      })
    expect(await memberRows()).toBe(0)
    expect(await groupRows()).toBe(0)
  }, 60_000)

  test('a site that hangs: every operation answers 503 within liveSite.timeoutMs', async () => {
    const { content, front, source } = await sites({ timeoutMs: 300 })
    front.mode = 'hang'
    await answersDown(content, source, 300 * 3 + 1000)
  }, 60_000)

  test('a site that fails answers 503 too, and the section works again once it answers', async () => {
    const { content, front, source, made } = await sites()
    front.mode = 'fail'
    const listed = await content.call(`${V1}/filter/member?skip=0&take=10`)
    expect(listed.status).toBe(503)
    expect(((await listed.json()) as { title: string }).title).toBe(notAnswering(source))
    front.mode = 'up'
    const key = await made(await content.post(`${V1}/member`, memberBodyFor('ada')))
    expect((await content.call(`${V1}/member/${key}`)).status).toBe(200)
  }, 30_000)

  test('a call waits 5 seconds by default, liveSite.timeoutMs another time', () => {
    expect(MEMBERS_TIMEOUT_MS).toBe(5000)
    const base = { address: 'https://members.example.test', client: CLIENT }
    expect(loadConfig({ liveSite: base }).liveSite?.timeoutMs).toBe(5000)
    expect(loadConfig({ liveSite: { ...base, timeoutMs: 1500 } }).liveSite?.timeoutMs).toBe(1500)
  })

  test('visitors: sign-in, registration and their profile never ask that site, so answer as at any time', async () => {
    const { content, front, visit, source } = await sites({ timeoutMs: 2000 })
    front.mode = 'hang'
    front.asked = 0
    for (const path of ['login', 'register', 'forgot-password', 'profile']) {
      const started = performance.now()
      const answer = await visit(content, `/umbraco/members/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'ada', password: 'x', email: 'ada@example.test' }),
      })
      expect(performance.now() - started).toBeLessThan(1000)
      expect(answer.status).toBe(404)
      expect(((await answer.json()) as { message: string }).message).toBe(membersKeptAt(source))
    }
    expect(front.asked).toBe(0)
  }, 30_000)

  test('/health says members are degraded, and since when, while it is down; answering once it is back; 200 throughout', async () => {
    const { content, front } = await sites({ timeoutMs: 400 })
    type Health = { ok: boolean; members: MembersSourceHealth }
    const health = async () => {
      const started = performance.now()
      const answer = await content.server.fetch(new Request(`${ORIGIN}/health`))
      const took = performance.now() - started
      expect(answer.status).toBe(200)
      expect(took).toBeLessThan(200)
      return (await answer.json()) as Health
    }
    const settles = async (status: MembersSourceHealth['status']) => {
      for (let i = 0; i < 50; i++) {
        const seen = await health()
        if (seen.members.status === status) return seen
        await Bun.sleep(50)
      }
      throw new Error(`/health's members entry never said ${status}`)
    }

    expect((await content.call(`${V1}/member-group?skip=0&take=1`)).status).toBe(200)
    const answering = await health()
    expect(answering.ok).toBe(true)
    expect(answering.members).toMatchObject({ status: 'answering', since: null })
    expect(answering.members.lastAnswered).not.toBeNull()

    front.mode = 'hang'
    const before = Date.now()
    expect((await content.call(`${V1}/member-group?skip=0&take=1`)).status).toBe(503)
    const down = await health()
    expect(down.ok).toBe(true)
    expect(down.members.status).toBe('degraded')
    expect(Date.parse(down.members.since as string)).toBeGreaterThanOrEqual(before)
    expect(down.members.lastAnswered).toBe(answering.members.lastAnswered)

    // Still down: the time it went down is kept, not moved on by each failure.
    expect((await content.call(`${V1}/member-group?skip=0&take=1`)).status).toBe(503)
    expect((await health()).members.since).toBe(down.members.since)

    front.mode = 'up'
    expect((await content.call(`${V1}/member-group?skip=0&take=1`)).status).toBe(200)
    const back = await settles('answering')
    expect(back.ok).toBe(true)
    expect(back.members.since).toBeNull()
  }, 30_000)

  test('/health never asks that site itself (545)', async () => {
    const { content, front } = await sites({ timeoutMs: 400 })
    const health = async () =>
      (
        (await (await content.server.fetch(new Request(`${ORIGIN}/health`))).json()) as {
          members: MembersSourceHealth
        }
      ).members
    front.asked = 0
    for (let i = 0; i < 5; i++) expect((await health()).status).toBe('unknown')
    await Bun.sleep(100)
    expect((await health()).state).toBe('unknown')
    expect(front.asked).toBe(0)
  }, 30_000)
})

describe('the back office for members held elsewhere', () => {
  test('says where they are kept and warns before a rename; the live side’s page stands in while that site is away (545)', () => {
    const registered: Array<{ alias: string }> = []
    const registry = { register: (manifest: { alias: string }) => registered.push(manifest) }
    expect(applyMembersSource(registry, { source: null })).toBe(false)
    expect(registered).toEqual([])
    const answer = { source: 'https://www.example.com', answering: false }
    expect(applyMembersSource(registry, answer)).toBe(true)
    expect(sourceState.get()).toEqual(answer)
    expect(registered.map((m) => m.alias)).toEqual([
      SOURCE_NOTICE.alias,
      GROUP_SAVE.alias,
      LACKING_LINE.alias,
    ])
  })
})

describe('the members entry (461)', () => {
  test('is said from what the calls so far heard', () => {
    expect(membersHealthOf({})).toEqual({
      status: 'unknown',
      state: 'unknown',
      since: null,
      lastAnswered: null,
    })
    expect(
      membersHealthOf({ lastAnswered: 0, lastHeard: 0 }, { state: 'answering', at: 0 }),
    ).toEqual({
      status: 'answering',
      state: 'answering',
      since: null,
      lastAnswered: '1970-01-01T00:00:00.000Z',
    })
    expect(
      membersHealthOf(
        { lastAnswered: 0, downSince: 1000, lastHeard: 2000 },
        { state: 'not-answering', at: 2000 },
      ),
    ).toEqual({
      status: 'degraded',
      state: 'not-answering',
      since: '1970-01-01T00:00:01.000Z',
      lastAnswered: '1970-01-01T00:00:00.000Z',
    })
  })

  test('is never a call of its own: only what members, entries and checks heard (545)', async () => {
    let asked = 0
    const client = createMembersClient({
      source: 'http://members.example.test',
      client: CLIENT,
      fetch: (async (input: RequestInfo | URL) => {
        asked += 1
        if (String(input).endsWith('/security/back-office/token'))
          return Response.json({ access_token: 't', expires_in: 3600 })
        throw new TypeError('connection refused')
      }) as typeof fetch,
    })
    const source = createMembersSource(client)
    for (let i = 0; i < 3; i++) expect(source.health().status).toBe('unknown')
    await Bun.sleep(5)
    expect(asked).toBe(0)
    expect(await source.answering()).toMatchObject({ ok: false })
    expect(source.health()).toMatchObject({ status: 'degraded', state: 'not-answering' })
    const after = asked
    source.health()
    await Bun.sleep(5)
    expect(asked).toBe(after)
  })

  test('a call that fails throws MembersSourceDown, naming the address', async () => {
    const client = createMembersClient({
      source: 'http://members.example.test/',
      client: CLIENT,
      fetch: (async () => {
        throw new TypeError('connection refused')
      }) as unknown as typeof fetch,
    })
    const failed = await client
      .remote('members-held', 'GET', 'members-held/member-groups')
      .catch((error: unknown) => error)
    expect(failed).toBeInstanceOf(MembersSourceDown)
    expect((failed as MembersSourceDown).address).toBe('http://members.example.test')
    expect((failed as MembersSourceDown).message).toBe(notAnswering('http://members.example.test'))
  })
})

describe(`a check looks for a rule's groups where the members are (494, ${dialectUnderTest})`, () => {
  const protectedFor = async (h: Harness, page: string, groups: string[], workspace?: string) => {
    const login = await made(await h.post(`${V1}/document`, pageBody(h, 'Login')))
    const denied = await made(await h.post(`${V1}/document`, pageBody(h, 'Denied')))
    const set = await h.call(`${V1}/document/${page}/public-access`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify({
        memberUserNames: [],
        memberGroupNames: groups,
        loginDocument: { id: login },
        errorDocument: { id: denied },
      }),
    })
    expect(set.status, await set.clone().text()).toBe(201)
  }
  const keys = new WeakMap<Harness, { type: string; component: string }>()
  const pageBody = (h: Harness, name: string) => ({
    documentType: { id: keys.get(h)?.type },
    template: { id: keys.get(h)?.component },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name }],
  })
  const made = async (response: Response) => {
    expect(response.status, await response.clone().text()).toBe(201)
    return response.headers.get('umb-generated-resource') as string
  }
  const known = async (h: Harness) => {
    const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
      ?.key as string
    keys.set(h, { type, component: typeTemplateKey(type) })
  }
  /** The site's own site file, unpacked, as a bundle to check. */
  const siteFile = async (h: Harness) => {
    const out = mkdtempSync(join(process.cwd(), 'output', 'members-elsewhere-'))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'members-elsewhere-'))
    dirs.push(out, dir)
    const result = await exportSite(h.server.db, h.server.config, { out: join(out, 'site.tgz') })
    await extractTarball(result.out, dir)
    return dir
  }
  const groupFindings = async (h: Harness, bundle: string) => {
    const checked = await checkBundleContent(h.server.db, h.server.config, { bundle })
    return {
      outstanding: checked.check.outstanding.length,
      found: checked.check.findings.filter((f) => f.code.startsWith('access-group')),
    }
  }

  test('a group the other site holds raises nothing; one it lacks names that site; unreachable is said once', async () => {
    const { holding, content, front, source, page } = await sites()
    await known(content)
    const home = await page('Home')
    const offers = await page('Offers')
    const gold = await made(await content.post(`${V1}/member-group`, { name: 'Gold' }))
    await protectedFor(content, home, ['Gold'])
    await protectedFor(content, offers, ['Gold'])
    const bundle = await siteFile(content)

    expect(await groupFindings(content, bundle)).toEqual({ outstanding: 0, found: [] })

    expect((await holding.del(`${V1}/member-group/${gold}`)).status).toBe(200)
    const lacking = await groupFindings(content, bundle)
    expect(lacking.outstanding).toBe(0)
    expect(lacking.found.map((f) => [f.kind, f.code, f.subjectName]).sort()).toEqual([
      ['auto', 'access-group-missing', 'Home'],
      ['auto', 'access-group-missing', 'Offers'],
    ])
    for (const finding of lacking.found) {
      expect(finding.message).toContain(source)
      expect(finding.message).toContain('added there')
      expect(finding.message).not.toContain('here yet')
    }

    front.mode = 'fail'
    const unread = await groupFindings(content, bundle)
    expect(unread.outstanding).toBe(0)
    expect(unread.found.map((f) => [f.kind, f.code])).toEqual([['auto', 'access-groups-unchecked']])
    expect(unread.found[0]?.message).toContain(notAnswering(source))
    expect(unread.found[0]?.message).toContain('"Home"')
    expect(unread.found[0]?.message).toContain('"Offers"')
    expect(unread.found[0]?.message).toContain('could not be looked up')
  }, 60_000)

  test('a site that holds its own members says what it said before', async () => {
    const { content } = await sites()
    await known(content)
    const own = await signedInServer({
      eachPublished: true,
      config: {
        siteDir: content.server.config.siteDir,
        schemaDir: content.server.config.schemaDir,
        componentsDir: content.server.config.componentsDir,
        dialect: 'sqlite',
        sqliteFile: ':memory:',
      },
    })
    open.push(own)
    await known(own)
    const home = await made(await own.post(`${V1}/document`, pageBody(own, 'Home')))
    const gold = await made(await own.post(`${V1}/member-group`, { name: 'Gold' }))
    await protectedFor(own, home, ['Gold'])
    const bundle = await siteFile(own)
    expect((await groupFindings(own, bundle)).found).toEqual([])
    expect((await own.del(`${V1}/member-group/${gold}`)).status).toBe(200)
    const lacking = await groupFindings(own, bundle)
    expect(lacking.found.map((f) => f.code)).toEqual(['access-group-missing'])
    expect(lacking.found[0]?.message).toContain('there is no member group for here yet')
  }, 60_000)

  test('the merge view says the same, and once when the other site is away', async () => {
    const { content, front, source, page } = await sites({ workspaces: true })
    await known(content)
    const home = await page('Home')
    const opened = await content.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Platinum' })
    expect(opened.status, await opened.clone().text()).toBe(201)
    const work = ((await opened.json()) as { key: string }).key
    const platinum = await made(await content.post(`${V1}/member-group`, { name: 'Platinum' }))
    await protectedFor(content, home, ['Platinum'], work)
    expect((await content.del(`${V1}/member-group/${platinum}`)).status).toBe(200)
    const view = () =>
      content.json<{ notes?: Array<{ key: string; group: string; says: string }> }>(
        `${BACKOFFICE}/crombolo/api/workspaces/${work}/publish`,
      )
    const lacking = await view()
    expect(lacking.notes?.map((n) => [n.key, n.group])).toEqual([[home, 'Platinum']])
    expect(lacking.notes?.[0]?.says).toContain(source)
    expect(lacking.notes?.[0]?.says).toContain('added there')
    // A group made from here forgets the groups kept, so the next view asks again.
    expect((await content.post(`${V1}/member-group`, { name: 'Silver' })).status).toBe(201)
    front.mode = 'fail'
    const unread = await view()
    expect(unread.notes).toHaveLength(1)
    expect(unread.notes?.[0]?.says).toContain(notAnswering(source))
    expect(unread.notes?.[0]?.says).toContain('could not be looked up')
  }, 60_000)
})

describe(`without the setting (${dialectUnderTest})`, () => {
  test('members behave as today, and the back office hears there is no other site', async () => {
    const h = await signedInServer({ eachPublished: true })
    open.push(h)
    expect(await h.json<{ source: null }>(`${PLUGIN}/members-source`)).toEqual({ source: null })
    const made = await h.post(`${V1}/member`, memberBodyFor('ada'))
    expect(made.status).toBe(201)
    const listed = await h.json<{ total: number }>(`${V1}/filter/member?skip=0&take=10`)
    expect(listed.total).toBe(1)
  })
})
