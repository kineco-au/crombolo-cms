/** Story 850: a renamed member group keeps the pages and files it opens, in Main and in every workspace. */
import { afterEach, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { SYSTEM_MEMBER_TYPE } from '@crombolo/data'
import { type AccessSite, accessSite } from './support/access-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'

const open: AccessSite[] = []
afterEach(async () => {
  for (const s of open.splice(0)) {
    await s.h.db.close().catch(() => {})
    rmSync(s.root, { recursive: true, force: true })
  }
})

const heading = (body: string) => /<h1>([^<]*)<\/h1>/.exec(body)?.[1]

async function site() {
  const s = await accessSite({ workspaces: true, workspacesHost: '{workspace}.preview.test' })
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
})
