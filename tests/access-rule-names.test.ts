/**
 * Story 914: a rule for a page, a media folder or a file names only member groups and
 * members there are: any other is refused by name, and nothing is saved.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  MediaAccessRepository,
  type PageAccess,
  PublicAccessRepository,
  SYSTEM_MEMBER_TYPE,
} from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { accessSite } from './support/access-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'

const API = `${BACKOFFICE}/crombolo/api`
const REMOTE = `${REMOTE_API_PATH}/environments/production`

const open: Array<Awaited<ReturnType<typeof accessSite>>> = []
afterEach(async () => {
  for (const site of open.splice(0)) {
    await site.h.db.close().catch(() => {})
    rmSync(site.root, { recursive: true, force: true })
  }
})

async function site() {
  const s = await accessSite({
    workspaces: true,
    workspacesHost: '{workspace}.preview.test',
    remote: {
      enabled: true,
      environment: 'production',
      protected: false,
      approvals: false,
      maxUploadBytes: 16 * 1024 ** 2,
      access: 'all',
    },
  })
  open.push(s)
  const made = async (path: string, body: unknown) => {
    const response = await s.send('POST', path, body)
    expect(response.status, await response.clone().text()).toBe(201)
    return response.headers.get('umb-generated-resource') as string
  }
  const member = (username: string) =>
    made(`${V1}/member`, {
      memberType: { id: SYSTEM_MEMBER_TYPE.key },
      email: `${username}@example.test`,
      username,
      password: 'correct-horse-battery',
      isApproved: true,
      groups: [],
      values: [],
      variants: [{ culture: null, segment: null, name: username }],
    })
  const opened = await s.send('POST', `${API}/workspaces`, { name: 'Work' })
  expect(opened.status).toBe(201)
  const work = ((await opened.json()) as { key: string }).key
  /** A rule sent to a page, and the status and words that come back. */
  const names = async (
    method: string,
    page: string,
    who: { groups?: string[]; members?: string[] },
    workspace?: string,
  ) => {
    const body = {
      ...s.rule(),
      memberGroupNames: who.groups ?? [],
      memberUserNames: who.members ?? [],
    }
    const response = await s.send(method, `${V1}/document/${page}/public-access`, body, workspace)
    return { status: response.status, said: await response.text() }
  }
  const held = async (page: string, workspace?: string) => {
    const read = await s.send('GET', `${V1}/document/${page}/public-access`, undefined, workspace)
    if (read.status === 404) return null
    const rule = (await read.json()) as {
      groups: Array<{ name: string }>
      members: Array<{ id: string }>
    }
    return { groups: rule.groups.map((g) => g.name), members: rule.members.map((m) => m.id) }
  }
  const group = (name: string) => made(`${V1}/member-group`, { name })
  const folder = (name: string) =>
    made(`${V1}/media`, {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
  const mediaRule = async (key: string, rule: Record<string, unknown>, workspace?: string) => {
    const response = await s.send('PUT', `${API}/media-access/${key}`, { rule }, workspace)
    return { status: response.status, said: await response.text() }
  }
  return { ...s, work, member, names, held, group, folder, mediaRule }
}

const reads = (...names: string[]) => ({
  publicRead: false,
  groups: names.map((name) => ({ name, read: true, write: false })),
})

describe(`a page's rule names who there is (${dialectUnderTest}, story 914)`, () => {
  for (const place of ['Main', 'a workspace'])
    test(`in ${place}, a group or member that does not exist is refused by name and nothing is saved`, async () => {
      const s = await site()
      const ana = await s.member('ana')
      const workspace = place === 'Main' ? undefined : s.work
      const page = await s.page('Offers')

      const cases: Array<[{ groups?: string[]; members?: string[] }, string]> = [
        [{ groups: ['Nobody'] }, 'There is no member group "Nobody".'],
        [{ groups: ['Subscribers', 'Nobody'] }, 'There is no member group "Nobody".'],
        [{ groups: ['Nobody', 'Gone'] }, 'There are no member groups "Nobody" and "Gone".'],
        [{ members: ['bob'] }, 'There is no member "bob".'],
        [{ members: ['ana', 'bob'] }, 'There is no member "bob".'],
      ]
      for (const [who, missing] of cases) {
        const added = await s.names('POST', page, who, workspace)
        expect([who, added.status]).toEqual([who, 400])
        expect((JSON.parse(added.said) as { detail: string }).detail).toBe(missing)
      }
      expect(await s.held(page, workspace)).toBeNull()

      expect((await s.names('POST', page, { groups: ['Subscribers'] }, workspace)).status).toBe(201)
      for (const who of [{ groups: ['Subscribers', 'Nobody'] }, { members: ['ana', 'bob'] }])
        expect((await s.names('PUT', page, who, workspace)).status).toBe(400)
      expect(await s.held(page, workspace)).toEqual({ groups: ['Subscribers'], members: [] })

      // In any case, and saved as the group and the member are named.
      expect((await s.names('PUT', page, { groups: ['subscribers'] }, workspace)).status).toBe(200)
      expect(await s.held(page, workspace)).toEqual({ groups: ['Subscribers'], members: [] })
      expect((await s.names('PUT', page, { members: ['ANA'] }, workspace)).status).toBe(200)
      expect(await s.held(page, workspace)).toEqual({ groups: [], members: [ana] })
    }, 60_000)

  test('the command line’s routes answer the same', async () => {
    const s = await site()
    const page = await s.page('Offers')
    const pages = { loginPage: s.login, noAccessPage: s.denied }
    for (const workspace of [undefined, s.work]) {
      for (const who of [{ groups: ['Subscribers', 'Nobody'] }, { members: ['Nobody'] }]) {
        const path = `${REMOTE}/content/${page}/access`
        const answered = await s.send('PUT', path, { ...who, ...pages }, workspace)
        expect(answered.status).toBe(404)
        expect(await answered.text()).toContain('Nobody')
      }
      expect(await s.held(page, workspace)).toBeNull()
    }
    const folder = await s.folder('Files')
    const refused = await s.send('PUT', `${REMOTE}/media-items/${folder}/access`, {
      groups: ['Nobody'],
      level: 'read',
    })
    expect(refused.status).toBe(404)
    expect(await refused.text()).toContain('There is no member group \\"Nobody\\"')
    expect(await new MediaAccessRepository(s.h.server.db).byNodeKey(folder)).toBeUndefined()
  }, 60_000)

  test('a group deleted after a rule named it keeps the page closed', async () => {
    const s = await site()
    const gold = await s.group('Gold')
    const page = await s.page('Offers')
    expect((await s.names('POST', page, { groups: ['Gold'] })).status).toBe(201)
    expect((await s.h.del(`${V1}/member-group/${gold}`)).status).toBe(200)

    const rule = (await new PublicAccessRepository(s.h.server.db).ruleOf(page)) as PageAccess
    expect(rule.memberGroups).toEqual(['Gold'])
    expect(await (await s.visit('/offers')).text()).toContain('<h1>Login</h1>')
    expect((await s.names('PUT', page, { groups: ['Gold'] })).status).toBe(400)
    expect(await (await s.visit('/offers')).text()).toContain('<h1>Login</h1>')
  }, 60_000)
})

describe(`a media rule names who there is (${dialectUnderTest}, story 914)`, () => {
  for (const place of ['Main', 'a workspace'])
    test(`in ${place}, a group or member that does not exist is refused by name and nothing is saved`, async () => {
      const s = await site()
      const ana = await s.member('ana')
      const nobody = crypto.randomUUID()
      const workspace = place === 'Main' ? undefined : s.work
      const folder = await s.folder('Files')
      const own = async () => {
        const read = await s.send('GET', `${API}/media-access/${folder}`, undefined, workspace)
        return ((await read.json()) as { own: { groups: Array<{ name: string }> } | null }).own
      }
      const members = [ana, nobody].map((key) => ({ key, read: true, write: false }))
      const cases: Array<[Record<string, unknown>, string]> = [
        [reads('Nobody'), 'There is no member group "Nobody".'],
        [reads('Subscribers', 'Nobody'), 'There is no member group "Nobody".'],
        [{ ...reads(), members }, `There is no member "${nobody}".`],
      ]
      for (const [rule, reason] of cases) {
        const answered = await s.mediaRule(folder, rule, workspace)
        expect(answered).toEqual({ status: 400, said: JSON.stringify({ reason }) })
        expect(await own()).toBeNull()
      }
      expect((await s.mediaRule(folder, reads('subscribers'), workspace)).status).toBe(200)
      expect((await s.mediaRule(folder, reads('Nobody'), workspace)).status).toBe(400)
      expect((await own())?.groups.map((g) => g.name)).toEqual(['Subscribers'])
    }, 60_000)

  test('a rule naming a group or member deleted since is still changed, and lets nobody else in', async () => {
    const s = await site()
    const gold = await s.group('Gold')
    const ana = await s.member('ana')
    const folder = await s.folder('Files')
    const rule = { ...reads('Gold'), members: [{ key: ana, read: true, write: false }] }
    expect((await s.mediaRule(folder, rule)).status).toBe(200)
    expect((await s.h.del(`${V1}/member-group/${gold}`)).status).toBe(200)
    expect((await s.h.del(`${V1}/member/${ana}`)).status).toBe(200)

    const more = { ...rule, groups: reads('Gold', 'Subscribers').groups }
    expect((await s.mediaRule(folder, more)).status).toBe(200)
    const held = await new MediaAccessRepository(s.h.server.db).byNodeKey(folder)
    expect(held?.publicRead).toBe(false)
    expect(held?.groups.map((g) => g.name).sort()).toEqual(['Gold', 'Subscribers'])
    expect((await s.mediaRule(await s.folder('Others'), reads('Gold'))).status).toBe(400)
  }, 60_000)
})
