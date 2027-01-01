/**
 * Story 1282: a site whose members another site holds, whose member types differ from that
 * site's. Two real sites in one process, as in `members-elsewhere.test.ts`: the holding one on
 * SQLite whatever the dialect, the one under test on the dialect under test.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { typeKeyFor } from '@crombolo/schema'
import { REMOTE_API_PATH, siteMemberPorts } from '@crombolo/server'
import { fieldsLackingOf } from '../packages/backoffice-host/plugin/members-source.js'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { REMOTE_DISCOVERY_PATH } from '../packages/server/src/site-public.ts'
import { commandBeside } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { localSite } from './support/local-site.ts'
import { SCHEMA_TS } from './support/schema-files.ts'

const CLIENT = { id: 'crombolo-back-office-content-site', secret: 'a-content-site-secret-1' }
const CUSTOMER = typeKeyFor('member', 'customer')
const CLUB = typeKeyFor('member', 'shelfClub')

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

const memberType = (alias: string, name: string, fields: Record<string, string>) => ({
  [`member-types/${alias}.type.ts`]: `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = memberType({
  name: '${name}',
  allowAtRoot: true,
  properties: {
${Object.entries(fields)
  .map(([field, said]) => `    ${field}: { type: textstring, name: '${said}' },\n`)
  .join('')}  },
})
`,
})

/** What the site under test has: a field and a member type more than the one holding the members. */
const HERE = {
  ...memberType('customer', 'Customer', { nickname: 'Nickname', shelfMark: 'Shelf mark' }),
  ...memberType('shelfClub', 'Shelf club', { nickname: 'Nickname' }),
}
const THERE = memberType('customer', 'Customer', { nickname: 'Nickname' })

function write(schemaDir: string, files: Record<string, string>) {
  for (const [path, text] of Object.entries({ 'schema.ts': SCHEMA_TS, ...files })) {
    mkdirSync(dirname(join(schemaDir, path)), { recursive: true })
    writeFileSync(join(schemaDir, path), text)
  }
}

const remote = {
  enabled: true,
  protected: false,
  approvals: false,
  maxUploadBytes: 1024 ** 2,
  access: 'content' as const,
}

/** The site holding the members; `earlier`: it answers as a release before 0.118.0 did. */
async function holdingSite(earlier = false) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const schemaDir = mkdtempSync(join(process.cwd(), 'output', 'member-types-there-'))
  dirs.push(schemaDir)
  write(schemaDir, THERE)
  const holding = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir,
      schemaWritable: true,
      dialect: 'sqlite',
      sqliteFile: ':memory:',
      apiClient: CLIENT,
      members: { actorsFrom: [CLIENT.id] },
      remote: { ...remote, environment: 'live' },
    },
  })
  open.push(holding)
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    async fetch(request) {
      const asked = request.clone()
      const answer = await holding.server.fetch(request)
      if (!earlier) return answer
      if (new URL(request.url).pathname === REMOTE_DISCOVERY_PATH) {
        const found = (await answer.json()) as { capabilities: string[] }
        return Response.json({
          ...found,
          capabilities: found.capabilities.filter((c) => c !== 'member-types-held'),
        })
      }
      // Until 0.118.0 a value for a field its type lacks was an error nothing caught.
      if (['POST', 'PUT'].includes(request.method) && asked.url.includes('/members-held/members')) {
        const { values } = (await asked.json()) as { values?: Array<{ alias: string }> }
        if (values?.some((v) => v.alias === 'shelfMark')) return new Response('', { status: 500 })
      }
      return answer
    },
  })
  served.push(server)
  return { holding, source: `http://127.0.0.1:${server.port}` }
}

async function sites(earlier = false) {
  const { holding, source } = await holdingSite(earlier)
  const root = mkdtempSync(join(process.cwd(), 'output', 'member-types-here-'))
  dirs.push(root)
  write(join(root, 'schema'), HERE)
  mkdirSync(join(root, 'components'), { recursive: true })
  const content = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      cliTokens: true,
      liveSite: { address: source, client: CLIENT },
      remote: { ...remote, environment: 'production' },
    },
  })
  open.push(content)
  const offered = async () =>
    (
      await content.json<{ items: Array<{ name: string }> }>(
        `${V1}/member-type/allowed-at-root?skip=0&take=100`,
      )
    ).items
      .map((type) => type.name)
      .sort()
  const heldThere = async () =>
    (await holding.json<{ total: number }>(`${V1}/filter/member?take=0`)).total
  const refused = async (response: Response) => {
    const body = (await response.json()) as { detail?: string; title?: string }
    return { status: response.status, said: body.detail ?? body.title }
  }
  return { holding, source, content, offered, heldThere, refused }
}

const bodyFor = (typeKey: string, name: string, values: Record<string, unknown> = {}) => ({
  memberType: { id: typeKey },
  email: `${name}@example.test`,
  username: name,
  password: 'correct-horse-battery',
  isApproved: true,
  groups: [],
  values: Object.entries(values).map(([alias, value]) => ({
    alias,
    culture: null,
    segment: null,
    value,
  })),
  variants: [{ culture: null, segment: null, name }],
})

/** A member type as the back office creates one. */
const typeBody = (key: string, alias: string, name: string) => ({
  id: key,
  alias,
  name,
  icon: 'icon-user',
  description: null,
  allowedAsRoot: true,
  variesByCulture: false,
  variesBySegment: false,
  isElement: false,
  containers: [],
  properties: [],
  compositions: [],
})

const noType = (source: string) =>
  `Nobody can be added as "Shelf club" yet: ${source}, where members are kept, doesn't have that member type. Add it there first.`
const noField = (source: string) =>
  `"Shelf mark" can't be filled in yet: ${source}, where members are kept, doesn't have that field on "Customer". Add it there first, or leave it empty.`

describe(`member types the site holding the members lacks (${dialectUnderTest})`, () => {
  test('a type it lacks is not offered, and says why; once it is there it is, with no restart', async () => {
    const { holding, source, content, offered } = await sites()
    const said = async () =>
      (await content.json<{ lacking?: string[] }>(`${BACKOFFICE}/crombolo/api/members-source`))
        .lacking
    expect(await offered()).toEqual(['Customer', 'Member'])
    expect(await said()).toEqual([
      `"Shelf club" isn't at ${source} yet, so nobody can be added with it.`,
      `The field "Shelf mark" of "Customer" isn't at ${source} yet, so it can't be filled in.`,
    ])

    const answer = await content.json<Record<string, unknown>>(
      `${BACKOFFICE}/crombolo/api/members-source`,
    )
    expect(fieldsLackingOf(answer, CUSTOMER.toUpperCase())).toBe(
      `The field "Shelf mark" of "Customer" isn't at ${source} yet, so it can't be filled in.`,
    )
    expect(fieldsLackingOf(answer, CLUB)).toBeNull()

    const added = await holding.post(`${V1}/member-type`, typeBody(CLUB, 'shelfClub', 'Shelf club'))
    expect(added.status, await added.clone().text()).toBe(201)
    expect(await offered()).toEqual(['Customer', 'Member', 'Shelf club'])
    expect((await said())?.some((line) => line.startsWith('"Shelf club" isn'))).toBe(false)
    const made = await content.post(`${V1}/member`, bodyFor(CLUB, 'ada'))
    expect(made.status, await made.clone().text()).toBe(201)
  }, 60_000)

  test('a member of a type it lacks is refused by name, and nobody is added', async () => {
    const { source, content, heldThere, refused } = await sites()
    expect(await refused(await content.post(`${V1}/member`, bodyFor(CLUB, 'ada')))).toEqual({
      status: 400,
      said: noType(source),
    })
    expect(await heldThere()).toBe(0)
  }, 60_000)

  test('a value for a field it lacks is refused by name, adding and saving; the rest is as it was', async () => {
    const { holding, source, content, heldThere, refused } = await sites()
    const wrong = { status: 400, said: noField(source) }
    expect(
      await refused(
        await content.post(
          `${V1}/member`,
          bodyFor(CUSTOMER, 'ada', { nickname: 'Ada', shelfMark: 'QA76' }),
        ),
      ),
    ).toEqual(wrong)
    expect(await heldThere()).toBe(0)

    const made = await content.post(
      `${V1}/member`,
      bodyFor(CUSTOMER, 'ada', { nickname: 'Ada', shelfMark: null }),
    )
    expect(made.status, await made.clone().text()).toBe(201)
    const at = `${V1}/member/${made.headers.get('umb-generated-resource')}`
    const stored = async () =>
      (await holding.json<{ values: Array<{ alias: string; value: unknown }> }>(at)).values.map(
        ({ alias, value }) => [alias, value],
      )
    expect(await stored()).toEqual([['nickname', 'Ada']])
    expect(
      await refused(
        await content.put(at, bodyFor(CUSTOMER, 'ada', { nickname: 'Countess', shelfMark: 'QA' })),
      ),
    ).toEqual(wrong)
    expect(await stored()).toEqual([['nickname', 'Ada']])
    const saved = await content.put(at, bodyFor(CUSTOMER, 'ada', { nickname: 'Countess' }))
    expect(saved.status, await saved.clone().text()).toBe(200)
    expect(await stored()).toEqual([['nickname', 'Countess']])
  }, 60_000)

  test('one of an earlier release, which can’t be asked, is still named with what it may lack', async () => {
    const { holding, source, content, offered, heldThere, refused } = await sites(true)
    expect(await offered()).toEqual(['Customer', 'Member', 'Shelf club'])
    expect(await refused(await content.post(`${V1}/member`, bodyFor(CLUB, 'ada')))).toEqual({
      status: 400,
      said: noType(source),
    })
    expect(
      await refused(
        await content.post(
          `${V1}/member`,
          bodyFor(CUSTOMER, 'ada', { nickname: 'Ada', shelfMark: 'QA76' }),
        ),
      ),
    ).toEqual({
      status: 400,
      said: `${source}, where members are kept, wouldn't save this member. It runs an earlier release of crombolo, which doesn't say why. It may not have a field you filled in: "Nickname", "Shelf mark".`,
    })
    expect(await heldThere()).toBe(0)
    expect((await holding.call(`${V1}/filter/member?take=0`)).status).toBe(200)
  }, 60_000)

  test('a site that holds its own members refuses a field its type lacks, by name', async () => {
    const { holding, refused } = await sites()
    const said = await refused(
      await holding.post(`${V1}/member`, bodyFor(CUSTOMER, 'ada', { shelfMark: 'QA76' })),
    )
    expect(said.status).toBe(400)
    expect(said.said).toContain('has no property "shelfMark"')
  }, 60_000)

  test('its remote protocol lists its member types, to an account with Members', async () => {
    const { holding } = await sites()
    const answer = await holding.call(
      `${REMOTE_API_PATH}/environments/live/members-held/member-types`,
    )
    expect(answer.status).toBe(200)
    const { items } = (await answer.json()) as {
      items: Array<{ key: string; properties: string[] }>
    }
    expect(items.find((type) => type.key === CUSTOMER)?.properties).toEqual(['nickname'])
    const anonymous = await holding.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/live/members-held/member-types`),
    )
    expect(anonymous.status).toBe(401)
  }, 60_000)
})

describe('`crombolo members` where the member types differ', () => {
  test('new and update are refused in the same words, and nothing is changed', async () => {
    const { holding, source } = await holdingSite()
    const here = localSite('member-types-elsewhere-cli')
    dirs.push(here.dir)
    write(join(here.dir, 'schema'), HERE)
    const env = here.env({
      CROMBOLO_LIVE_SITE: source,
      CROMBOLO_LIVE_SITE_CLIENT_ID: CLIENT.id,
      CROMBOLO_LIVE_SITE_CLIENT_SECRET: CLIENT.secret,
    })
    const synced = await commandBeside(['types', 'sync'], { cwd: here.dir, env })
    expect(synced.code, synced.err).toBe(0)
    const run = (...args: string[]) => commandBeside(['members', ...args], { cwd: here.dir, env })
    const refusedWith = async (said: string, ...args: string[]) => {
      const done = await run(...args)
      expect(done.code, done.out + done.err).toBe(ERROR_KINDS.refused.exitCode)
      expect(done.err).toContain(`Nothing was changed: ${said}`)
    }
    await refusedWith(noType(source), 'new', 'ada@example.test', '--type', 'shelfClub')
    const filled = ['--set', 'shelfMark=QA76']
    await refusedWith(noField(source), 'new', 'ada@example.test', '--type', 'customer', ...filled)
    const made = await run('new', 'ada@example.test', '--type', 'customer', '--set', 'nickname=Ada')
    expect(made.code, made.err).toBe(0)
    await refusedWith(noField(source), 'update', 'ada@example.test', ...filled)

    const there = await siteMemberPorts(holding.server.db, holding.server.config)
    const me = { id: '', name: 'x', isAdmin: true, allowedSections: ['members'], groups: [] }
    const ada = await there.members.filter({ skip: 0, take: 10 } as never, me as never)
    expect(ada.items.map((m) => m.values.map((v) => [v.alias, v.value]))).toEqual([
      [['nickname', 'Ada']],
    ])
  }, 120_000)
})
