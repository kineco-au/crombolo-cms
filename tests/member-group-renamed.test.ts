/** Story 850: a renamed member group keeps the pages and files it opens, in Main and in every workspace. */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  ChangeRepository,
  MediaAccessRepository,
  PublicAccessRepository,
  SETTINGS_MEDIA_ACCESS_FILE,
  SiteFileRepository,
  SYSTEM_MEMBER_TYPE,
  writeKeyValue,
} from '@crombolo/data'
import { type CromboloConfig, createDiagnosticsPort, fileSystemMediaStore } from '@crombolo/server'
import { mediaFileRenamed, renamerOf } from '../packages/server/src/member-group-names.ts'
import { type AccessSite, accessSite } from './support/access-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, signedInServer, V1 } from './support/harness.ts'

const open: AccessSite[] = []
afterEach(async () => {
  for (const s of open.splice(0)) {
    await s.h.db.close().catch(() => {})
    rmSync(s.root, { recursive: true, force: true })
  }
})

const heading = (body: string) => /<h1>([^<]*)<\/h1>/.exec(body)?.[1]

async function site(config: Partial<CromboloConfig> = {}) {
  const s = await accessSite({
    workspaces: true,
    workspacesHost: '{workspace}.preview.test',
    ...config,
  })
  open.push(s)
  const groups = await s.h.json<{ items: Array<{ id: string; name: string }> }>(
    `${V1}/member-group?skip=0&take=100`,
  )
  const subscribers = groups.items.find((g) => g.name === 'Subscribers')?.id as string
  const group = async (name: string) => {
    const made = await s.send('POST', `${V1}/member-group`, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const member = async (username: string, of: string[]) => {
    const made = await s.send('POST', `${V1}/member`, {
      memberType: { id: SYSTEM_MEMBER_TYPE.key },
      email: `${username}@example.test`,
      username,
      password: 'correct-horse-battery',
      isApproved: true,
      groups: of,
      values: [],
      variants: [{ culture: null, segment: null, name: username }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const signedIn = await s.h.server.fetch(
      new Request('http://localhost/umbraco/members/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username, password: 'correct-horse-battery' }),
      }),
    )
    expect(signedIn.status).toBe(200)
    return (signedIn.headers.getSetCookie()[0] ?? '').split(';')[0] ?? ''
  }
  const get = (path: string, cookie = '', headers: Record<string, string> = {}) =>
    s.h.server.fetch(
      new Request(`http://localhost${path}`, {
        headers: { ...(cookie ? { cookie } : {}), ...headers },
        redirect: 'manual',
      }),
    )
  const sees = async (path: string, cookie = '') => heading(await (await get(path, cookie)).text())
  const rename = (key: string, name: string) => s.send('PUT', `${V1}/member-group/${key}`, { name })
  const renamed = async (key: string, name: string) => {
    const done = await rename(key, name)
    expect(done.status, await done.clone().text()).toBe(200)
  }
  return { ...s, subscribers, group, member, get, sees, rename, renamed }
}

describe(`a renamed member group (${dialectUnderTest}, story 850)`, () => {
  test('its members open the pages it opened, and a new group with the old name opens none', async () => {
    const s = await site()
    const ada = await s.member('ada', [s.subscribers])
    expect(await s.sees('/members', ada)).toBe('Members')

    await s.renamed(s.subscribers, 'Readers')
    expect(await s.sees('/members', ada)).toBe('Members')
    expect(await s.sees('/members')).toBe('Login')

    const bob = await s.member('bob', [await s.group('Subscribers')])
    expect(await s.sees('/members', bob)).toBe('Denied')
  })

  test('media it could see or change stays so, and the site’s own list of settings says so too', async () => {
    const s = await site()
    const { db } = s.h.server
    const made = await s.send('POST', `${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Private' }],
    })
    const folder = made.headers.get('umb-generated-resource') as string
    const readers = await s.group('readers')
    const set = await s.send('PUT', `${BACKOFFICE}/crombolo/api/media-access/${folder}`, {
      rule: {
        publicRead: false,
        groups: [
          { name: 'Subscribers', read: true, write: false },
          // As a rename before 0.115.0 left it.
          { name: 'readers', read: false, write: true },
        ],
        newRead: null,
        newWrite: null,
      },
    })
    expect(set.status, await set.clone().text()).toBe(200)
    expect((await s.h.del(`${V1}/member-group/${readers}`)).status).toBe(200)
    const listed = async () => {
      const files = new SiteFileRepository(db)
      const hash = (await files.list()).get(SETTINGS_MEDIA_ACCESS_FILE) as string
      return (await files.texts([hash])).get(hash)
    }
    expect(await listed()).toContain('Subscribers')
    const changes = async () => (await new ChangeRepository(db).list()).items.length
    const before = await changes()

    await s.renamed(s.subscribers, 'Readers')
    expect((await new MediaAccessRepository(db).byNodeKey(folder))?.groups).toEqual([
      { name: 'Readers', read: true, write: true },
    ])
    expect(await listed()).toContain('{"name":"Readers","read":true,"write":true}')
    expect(await listed()).not.toContain('Subscribers')
    expect(await changes()).toBe(before)
  })

  test('a name another group has, in any case, is refused and changes nothing', async () => {
    const s = await site()
    await s.group('Staff')
    const { db } = s.h.server
    const kept = async () => ({
      rules: (await new PublicAccessRepository(db).allRules()).map((r) => r.memberGroupNames),
      told: (await s.instructions()).length,
    })
    const before = await kept()
    for (const name of ['Staff', ' staff '])
      expect(await (await s.rename(s.subscribers, name)).json()).toMatchObject({
        operationStatus: 'DuplicateName',
      })
    expect((await s.rename(crypto.randomUUID(), 'Readers')).status).toBe(404)
    expect(await kept()).toEqual(before)
  })

  test('a rename of its case alone is one, spaces around the name are not kept, and its own name is nothing', async () => {
    const s = await site()
    const { db } = s.h.server
    const rule = async () => (await new PublicAccessRepository(db).ruleOf(s.members))?.memberGroups
    await s.renamed(s.subscribers, '  SUBSCRIBERS ')
    expect(await rule()).toEqual(['SUBSCRIBERS'])
    const told = (await s.instructions()).length
    await s.renamed(s.subscribers, 'SUBSCRIBERS')
    expect((await s.instructions()).length).toBe(told)
  })

  test('a rule that names it in another case follows; one of a group that has that other name does not', () => {
    const now = renamerOf([{ from: 'Gold', to: 'Premium' }], ['Staff'])
    expect(['gold', 'Gold', 'Staff', 'Gold '].map(now)).toEqual([
      'Premium',
      'Premium',
      'Staff',
      'Gold ',
    ])
    const beside = renamerOf([{ from: 'Gold', to: 'Premium' }], ['gold'])
    expect(['gold', 'Gold'].map(beside)).toEqual(['gold', 'Premium'])
    const text = '{"groups":[{"name":"Staff","read":true,"write":true}],"key":"rule:a"}\n'
    expect(mediaFileRenamed(text, now)).toBe(text)
  })

  test('on another server its members keep their pages, and a new group with the old name opens none', async () => {
    const file = join(mkdtempSync(join(process.cwd(), 'output', 'renamed-group-')), 'site.sqlite')
    const s = await site({ sqliteFile: file })
    const other = await signedInServer({
      eachPublished: true,
      keepDatabase: true,
      config: s.h.server.config,
    })
    try {
      const ada = await s.member('ada', [s.subscribers])
      const there = async (cookie = '') =>
        heading(
          await (
            await other.server.fetch(
              new Request('http://localhost/members', { headers: cookie ? { cookie } : {} }),
            )
          ).text(),
        )
      expect(await there(ada)).toBe('Members')
      await s.renamed(s.subscribers, 'Readers')
      expect(await there(ada)).toBe('Members')
      expect(await there(await s.member('bob', [await s.group('Subscribers')]))).toBe('Denied')
      expect(await there()).toBe('Login')
    } finally {
      await other.db.close()
      rmSync(dirname(file), { recursive: true, force: true })
    }
  })

  test('every server is told, and nobody keeps a copy of a page only its members see', async () => {
    const s = await site()
    const ada = await s.member('ada', [s.subscribers])
    await s.renamed(s.subscribers, 'Readers')
    expect((await s.instructions()).at(-1)).toEqual({ publicAccess: true, media: true })
    const page = await s.get('/members', ada)
    expect(page.headers.get('cache-control')).toContain('no-store')
  })

  test('sign-in services give the group by its new name', async () => {
    const s = await site()
    const { db } = s.h.server
    const key = 'crombolo:identity-provider:member:acme'
    await writeKeyValue(
      db,
      key,
      JSON.stringify({
        groupMap: { a: 'subscribers', b: 'Staff' },
        defaultGroups: ['Subscribers'],
      }),
    )
    await s.renamed(s.subscribers, 'Readers')
    const row = await db.q
      .selectFrom('key_value')
      .select('value')
      .where('key', '=', key)
      .executeTakeFirstOrThrow()
    expect(JSON.parse(String(row.value))).toEqual({
      groupMap: { a: 'Readers', b: 'Staff' },
      defaultGroups: ['Readers'],
    })
  })

  test('health names what an earlier rename left, on a page, on media and in the settings', async () => {
    const s = await site()
    const { db, config } = s.h.server
    const check = async (over: object = {}) => {
      const port = createDiagnosticsPort({
        config: { ...config, ...over },
        db,
        media: fileSystemMediaStore(config.mediaDir),
        routeGroups: () => ['Subscribers', 'Drivers'],
      })
      const found = (await port.run('Content')) ?? []
      return found.at(-1)?.results
    }
    expect(await check()).toEqual([
      {
        resultType: 'Warning',
        message:
          'A route in the site’s code is limited to the member group "Drivers", which doesn’t exist.',
      },
    ])
    // The group alone renamed, as before 0.115.0.
    await db.q
      .updateTable('node')
      .set({ text: 'Readers' })
      .where('text', '=', 'Subscribers')
      .execute()
    const messages = (await check({ members: { groups: { managed: ['Subscribers'] } } }))?.map(
      (r) => `${r.resultType}: ${r.message}`,
    )
    expect(messages).toEqual([
      'Warning: The page "Members" is for the member group "Subscribers", which doesn’t exist. Choose who may see it again, in its public access.',
      'Error: members.groups in the site’s settings names the member group "Subscribers", which doesn’t exist. The site’s code can’t add members to it.',
      'Warning: A route in the site’s code is limited to the member groups "Subscribers", "Drivers", which don’t exist.',
    ])
    // Renamed back and again, its pages follow.
    await s.renamed(s.subscribers, 'Subscribers')
    await s.renamed(s.subscribers, 'Members')
    expect((await check())?.map((r) => r.message)).toEqual([
      'A route in the site’s code is limited to the member groups "Subscribers", "Drivers", which don’t exist.',
    ])
  })
})
