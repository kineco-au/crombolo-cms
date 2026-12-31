/**
 * Story 1237: a request to one of the site's own APIs isn't cut off while it is answered, once it is
 * found to be from somebody signed in; anyone else's keeps the server's own idle limit.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { SYSTEM_MEMBER_TYPE } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { LEGACY_V1, ORIGIN, V1 } from './support/harness.ts'
import { API, closeSites, site, WORKSPACES } from './support/waiting-workspaces.ts'

const REMOTE = `${REMOTE_API_PATH}/environments/production`
const ID = '6b2f1f0e-3c1d-4a8e-9f00-000000000001'

type Limits = { requestIP(): null; timeout(request: Request, seconds: number): void }

let s: Awaited<ReturnType<typeof site>>
let serve: (request: Request, server: Limits) => Promise<Response>
beforeAll(async () => {
  s = await site()
  serve = s.admin.server.serveOptions.fetch as unknown as typeof serve
}, 60_000)
afterAll(closeSites)

/** The limits a request is given as it is answered, in turn: 0 is none. */
async function limits(method: string, path: string, headers: Record<string, string>) {
  const given: number[] = []
  const response = await serve(new Request(`${ORIGIN}${path}`, { method, headers }), {
    requestIP: () => null,
    timeout: (_, seconds) => given.push(seconds),
  })
  return { status: response.status, given }
}

const ASKED = [
  ['GET', `${API}/changes/${ID}/revert`],
  ['POST', `${API}/changes/${ID}/revert`],
  ['GET', `${API}/workspaces/${ID}/publish`],
  ['POST', `${API}/workspaces/${ID}/publish`],
  ['POST', `${API}/workspaces/${ID}/send`],
  ['POST', `${API}/releases/${ID}/publish`],
  ['POST', `${API}/approvals/workspace/${ID}/approve`],
  ['GET', `${REMOTE}/changes/${ID}/bundle`],
  ['PUT', `${REMOTE}/changes`],
  ['PUT', `${REMOTE}/bundles`],
  ['POST', `${REMOTE}/inspect/${ID}?types=settled`],
  ['POST', `${REMOTE}/runs/${ID}/revert`],
  ['POST', `${REMOTE}/users-file/runs/${ID}/revert`],
  ['POST', `${REMOTE}/members-file/runs/${ID}/revert`],
  ['POST', `${REMOTE}/recycle-bin/empty`],
  ['PUT', `${V1}/document/${ID}/move-to-recycle-bin`],
  ['PUT', `${LEGACY_V1}/document/${ID}/move-to-recycle-bin`],
  ['PUT', `${V1}/document/${ID}/publish-with-descendants`],
  ['POST', `${V1}/document-version/${ID}/rollback`],
  ['PUT', `${V1}/recycle-bin/document/${ID}/restore`],
  ['DELETE', `${V1}/recycle-bin/media`],
  ['DELETE', `${V1}/dictionary/${ID}`],
] as const

describe(`how long an answer is waited for (${dialectUnderTest}, story 1237)`, () => {
  test('for as long as it takes, from somebody signed in, and held to a limit once answered', async () => {
    const cookie = { cookie: s.admin.cookie() }
    for (const [method, path] of ASKED)
      expect((await limits(method, path, cookie)).given, `${method} ${path}`).toEqual([0, 30])
    const token = { authorization: `Bearer ${await s.admin.bearer()}` }
    expect((await limits('GET', `${REMOTE}/changes`, token)).given).toEqual([0, 30])
  }, 30_000)

  test('no longer than the server’s own limit from anyone else', async () => {
    const made = await s.admin.post(`${V1}/member`, {
      memberType: { id: SYSTEM_MEMBER_TYPE.key },
      email: 'silvia@example.test',
      username: 'silvia',
      password: 'correct-horse-battery',
      isApproved: true,
      groups: [],
      values: [],
      variants: [{ culture: null, segment: null, name: 'silvia' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const login = await s.admin.server.fetch(
      new Request(`${ORIGIN}/umbraco/members/login`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: 'silvia', password: 'correct-horse-battery' }),
      }),
    )
    expect(login.status).toBe(200)
    const member = (login.headers.getSetCookie()[0] ?? '').split(';')[0] ?? ''

    const gone = { cookie: s.people.brand.cookie(), token: await s.people.brand.bearer() }
    const { id } = await s.people.brand.json<{ id: string }>(`${V1}/user/current`)
    expect((await s.admin.post(`${V1}/user/disable`, { userIds: [{ id }] })).status).toBe(200)

    for (const [who, headers] of [
      ['nobody', {}],
      ['a member of the site', { cookie: member }],
      ['a token that is none', { authorization: 'Bearer not-a-token' }],
      [
        'a cookie changed by hand',
        { cookie: s.admin.cookie().replaceAll(/=[^;]{8}/g, '=changed0') },
      ],
      ['a user since disabled', { cookie: gone.cookie }],
      ['a disabled user’s token', { authorization: `Bearer ${gone.token}` }],
    ] as const)
      for (const [method, path] of ASKED) {
        const { status, given } = await limits(method, path, headers as Record<string, string>)
        expect(given, `${who}: ${method} ${path} (${status})`).toEqual([])
      }
  }, 60_000)

  test('a page of the site keeps it too, whoever asks', async () => {
    for (const path of ['/', '/no-such-page', '/umbraco/delivery/api/v2/content'])
      expect((await limits('GET', path, { cookie: s.admin.cookie() })).given, path).toEqual([])
  })

  test('a workspace published slowly, over a connection, is answered', async () => {
    const page = await s.page('note', 'Slow')
    const workspace = await s.admin.post(WORKSPACES, { name: 'Slowly' })
    const { key } = (await workspace.json()) as { key: string }
    const deleted = await s.admin.call(`${V1}/document/${page}/move-to-recycle-bin`, {
      method: 'PUT',
      headers: { 'crombolo-workspace': key },
    })
    expect(deleted.status).toBe(200)
    const db = s.db as unknown as { transaction: (...args: unknown[]) => Promise<unknown> }
    const real = db.transaction.bind(db)
    let slow = true
    db.transaction = async (...args) => {
      if (slow) {
        slow = false
        await Bun.sleep(7_000)
      }
      return real(...args)
    }
    // The server's own is ten seconds, which this stands for.
    const served = Bun.serve({
      port: 0,
      idleTimeout: 2,
      fetch: (request, server) => {
        const { pathname } = new URL(request.url)
        return serve(new Request(`${ORIGIN}${pathname}`, request), {
          requestIP: () => null,
          timeout: (_, seconds) => server.timeout(request, seconds),
        })
      },
    })
    try {
      const answered = await fetch(new URL(`${WORKSPACES}/${key}/publish`, served.url), {
        method: 'POST',
        headers: {
          cookie: s.admin.cookie(),
          origin: ORIGIN,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ accept: ['page-deleted'] }),
      }).then(
        ({ status }) => status,
        (error: { code?: string }) => error.code,
      )
      // Long enough for what goes on after the connection closes.
      if (answered !== 200) await Bun.sleep(5_000)
      const kept = await s.admin.json<{ isTrashed: boolean }>(`${V1}/document/${page}`)
      expect({ answered, deleted: kept.isTrashed }).toEqual({ answered: 200, deleted: true })
    } finally {
      db.transaction = real
      await served.stop(true)
    }
  }, 30_000)
})
