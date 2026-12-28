/**
 * Story 769: a workspace's site answers from the workspace's own routes, run in its process: a
 * request's body and an answer's streamed, its caller checked as on the live site, and a
 * workspace that cannot answer saying so, never Main in its place.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { connect as connectTo } from 'node:net'
import {
  AuditLog,
  SYSTEM_MEMBER_TYPE,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'

import { ANTIFORGERY_HEADER } from '@crombolo/render'
import { STAGED_READ_ONLY } from '../packages/server/src/workspaces.ts'
import { expectServerError } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import { ORIGIN, V1 } from './support/harness.ts'
import {
  closeSites,
  MAIN_ROUTES,
  type RoutesSite,
  routesSite,
  until,
} from './support/workspace-routes.ts'

const servers: Array<{ stop(force?: boolean): unknown }> = []
afterEach(async () => {
  for (const server of servers.splice(0)) server.stop(true)
  await closeSites()
})

const ROUTES_FILE = '/routes/hello.ts'
const DRAFT = `import { ok, route } from '@crombolo/crombolo/routes'

export const hello = route('/api/hello', { GET: () => ok({ by: 'workspace', pid: process.pid }) })
export const added = route('/api/added/:id', { GET: (_request, { params }) => ok({ added: params.id }) })
`

/** Routes that stream, read and write, saying what they did in the site's `said.jsonl`. */
const streaming = (log: string) => `import { redirect } from '@crombolo/crombolo/navigation'
import { ok, Outcome, route } from '@crombolo/crombolo/routes'
import { after, interceptable, site as here } from '@crombolo/crombolo/server'
import { appendFileSync } from 'node:fs'
import { createHash } from 'node:crypto'

const said = (what) => appendFileSync(${JSON.stringify(log)}, what + '\\n')
const text = (value) => new TextEncoder().encode(value)

export const echo = route('/api/echo', {
  POST: async (request) =>
    new Response(request.body, { status: 201, headers: { 'content-type': request.headers.get('content-type') ?? 'none' } }),
  PUT: async (request) => ok({ sha: createHash('sha256').update(new Uint8Array(await request.arrayBuffer())).digest('hex') }),
  PATCH: async (request) => {
    const form = await request.formData()
    const file = form.get('file')
    return ok({ note: form.get('note'), name: file.name, type: file.type, bytes: [...new Uint8Array(await file.arrayBuffer())] })
  },
  DELETE: () => new Response('not read', { status: 202 }),
})

export const heads = route('/api/heads', {
  GET: (_request, { setCookie }) => {
    setCookie('own', 'one')
    const headers = new Headers({ 'x-mine': 'yes', 'cache-control': 'public, max-age=60' })
    headers.append('set-cookie', 'raw=two')
    return new Response('teapot', { status: 418, statusText: 'Teapot', headers })
  },
})
export const outcomes = route('/api/outcomes/:kind', {
  GET: (_request, { params }) => {
    if (params.kind === 'moved') redirect('/there')
    if (params.kind === 'broken') throw new Error('It broke here.')
    if (params.kind === 'odd') return 'odd'
    return Outcome.notFound('No such kind.')
  },
})
export const endless = route('/api/endless', {
  GET: (request, { signal }) => {
    signal.addEventListener('abort', () => said('signal'))
    request.signal.addEventListener('abort', () => said('request'))
    let sent = 0
    return new Response(new ReadableStream({
      pull(controller) {
        sent++
        if (sent % 10 === 0) said('piece ' + sent)
        controller.enqueue(new Uint8Array(65536))
      },
      cancel() { said('cancelled') },
    }, { highWaterMark: 0 }))
  },
})
export const slow = route('/api/slow', {
  GET: () => new Response(new ReadableStream({
    async pull(controller) {
      controller.enqueue(text('one '))
      await Bun.sleep(30)
      after(() => said('after the body'))
      await interceptable('Tell the newsletter', async () => said('performed'))
      const { value: page } = await here().content.get('HOME')
      controller.enqueue(text(page ? 'two' : 'none'))
      controller.close()
    },
  }, { highWaterMark: 0 })),
})
export const crash = route('/api/crash', {
  GET: () => {
    let sent = 0
    return new Response(new ReadableStream({
      async pull(controller) {
        if (sent++ === 3) { await Bun.sleep(100); process.exit(3) }
        controller.enqueue(text('piece'))
      },
    }, { highWaterMark: 0 }))
  },
  POST: () => process.exit(4),
})
export const hang = route('/api/hang', {
  GET: (_request, { signal }) => new Promise(() => signal.addEventListener('abort', () => said('out of time'))),
  POST: () => { for (;;) {} },
})
`

const shaOf = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex')

/** The site behind a real port, for what only a connection shows. */
function listening(s: RoutesSite) {
  const server = Bun.serve({
    port: 0,
    idleTimeout: 0,
    fetch: (request) => s.h.server.fetch(request),
  })
  servers.push(server)
  return server.port as number
}

/** A connection that reads only when told to. */
function connection(port: number, host: string, path: string, cookie: string) {
  const socket = connectTo(port, '127.0.0.1')
  let bytes = 0
  let head = ''
  socket.on('data', (data) => {
    if (bytes === 0) head = data.toString('latin1').slice(0, 200)
    bytes += data.length
  })
  let closed = false
  socket.on('close', () => {
    closed = true
  })
  socket.on('error', () => {})
  socket.write(`GET ${path} HTTP/1.1\r\nHost: ${host}\r\nCookie: ${cookie}\r\n\r\n`)
  return { socket, bytes: () => bytes, head: () => head, closed: () => closed }
}

describe(`a workspace's routes (story 769, ${dialectUnderTest})`, () => {
  test('answer on its site and in its preview; Main still answers with its own', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring', { [ROUTES_FILE]: DRAFT })
    const there = await s.browser(key)
    const hello = await there.fetch('/api/hello')
    const body = (await hello.json()) as { by: string; pid: number }
    expect(body.by).toBe('workspace')
    expect(body.pid).toBe(s.h.server.workspaceProcesses?.pidOf(key) as number)
    expect(hello.headers.get('cache-control')).toContain('no-store')
    expect(hello.headers.get('x-robots-tag')).toContain('noindex')
    expect(await (await there.fetch('/api/added/7')).json()).toEqual({ added: '7' })
    expect((await there.fetch('/api/gone')).status).toBe(404)

    const live = await s.browser()
    expect(await (await live.fetch('/api/hello')).json()).toMatchObject({ by: 'main' })
    expect((await live.fetch('/api/gone')).status).toBe(200)
    expect((await live.fetch('/api/added/7')).status).toBe(404)

    // A save is answered from at once.
    await s.need(s.save(ROUTES_FILE, DRAFT.replace("'workspace'", "'second'"), key))
    expect(await (await there.fetch('/api/hello')).json()).toMatchObject({ by: 'second' })
  }, 60_000)

  test("are Main's where it changed no component, still as the workspace's", async () => {
    const s = await routesSite()
    const there = await s.browser(await s.workspace('Untouched'))
    expect(await (await there.fetch('/api/hello')).json()).toMatchObject({
      by: 'main',
      pid: process.pid,
    })
  }, 60_000)

  test.skipIf(dialectUnderTest !== 'sqlite')(
    'run on the node where no other process can open the database',
    async () => {
      const s = await routesSite({ memory: true })
      const there = await s.browser(await s.workspace('Spring', { [ROUTES_FILE]: DRAFT }))
      expect(await (await there.fetch('/api/hello')).json()).toEqual({
        by: 'workspace',
        pid: process.pid,
      })
      expect((await there.fetch('/api/gone')).status).toBe(404)
    },
    60_000,
  )

  test('take a body whatever its type, and pass their answer on as it was sent', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring', { '/routes/streaming.ts': streaming(s.log) })
    const there = await s.browser(key)
    const every = Uint8Array.from({ length: 256 }, (_, n) => n)
    const echoed = await there.fetch('/api/echo', {
      method: 'POST',
      body: every,
      headers: { 'content-type': 'application/x-odd' },
    })
    expect(echoed.status).toBe(201)
    expect(echoed.headers.get('content-type')).toBe('application/x-odd')
    expect(new Uint8Array(await echoed.arrayBuffer())).toEqual(every)

    const large = crypto.getRandomValues(new Uint8Array(65536))
    const whole = new Uint8Array(12 * 1024 * 1024 + 7)
    for (let at = 0; at < whole.length; at += large.length)
      whole.set(large.subarray(0, Math.min(large.length, whole.length - at)), at)
    const hashed = await there.fetch('/api/echo', { method: 'PUT', body: whole })
    expect(await hashed.json()).toEqual({ sha: shaOf(whole) })
    const back = await there.fetch('/api/echo', { method: 'POST', body: whole })
    expect(shaOf(new Uint8Array(await back.arrayBuffer()))).toBe(shaOf(whole))

    const form = new FormData()
    form.set('note', 'Ünïcode')
    form.set('file', new File([every], 'a b.png', { type: 'image/png' }))
    expect(await (await there.fetch('/api/echo', { method: 'PATCH', body: form })).json()).toEqual({
      note: 'Ünïcode',
      name: 'a b.png',
      type: 'image/png',
      bytes: [...every],
    })
    const unread = await there.fetch('/api/echo', { method: 'DELETE', body: whole })
    expect([unread.status, await unread.text()]).toEqual([202, 'not read'])

    const heads = await there.fetch('/api/heads')
    expect([heads.status, heads.statusText, await heads.text()]).toEqual([418, 'Teapot', 'teapot'])
    expect(heads.headers.get('x-mine')).toBe('yes')
    expect(heads.headers.get('cache-control')).toContain('no-store')
    expect(heads.headers.getSetCookie().map((one) => one.split(';')[0])).toEqual([
      'raw=two',
      'own=one',
    ])
    const headed = await there.fetch('/api/heads', { method: 'HEAD' })
    expect([headed.status, await headed.text()]).toEqual([418, ''])

    const moved = await there.fetch('/api/outcomes/moved')
    expect([moved.status, moved.headers.get('location')]).toEqual([307, '/there'])
    const missing = await there.fetch('/api/outcomes/none')
    expect([missing.status, await missing.json()]).toMatchObject([404, { detail: 'No such kind.' }])
    expectServerError('outcomes/broken was')
    expectServerError('outcomes/odd was')
    for (const kind of ['broken', 'odd'])
      expect((await there.fetch(`/api/outcomes/${kind}`)).status).toBe(500)
    expect((await there.fetch('/api/echo')).status).toBe(405)
  }, 60_000)

  test('are read no faster than the visitor reads, and hear of one who leaves', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring', { '/routes/streaming.ts': streaming(s.log) })
    const there = await s.browser(key)
    await there.fetch('/api/hello')
    const port = listening(s)
    const slow = connection(port, s.hostOf(key), '/api/endless', there.cookie())
    await until(() => slow.bytes() > 0)
    expect(slow.head()).toContain('200')
    slow.socket.pause()
    const made = () =>
      Number(
        s
          .said()
          .findLast((one) => one.startsWith('piece'))
          ?.slice(6) ?? 0,
      )
    let before = -1
    await until(async () => {
      const now = made()
      const still = now === before
      before = now
      await Bun.sleep(300)
      return still
    })
    const paused = made()
    // What the sockets between hold, and no more: far from what it would have made by now.
    expect(paused * 65536).toBeLessThan(64 * 1024 * 1024)
    await Bun.sleep(500)
    expect(made()).toBe(paused)
    slow.socket.resume()
    await until(() => made() > paused)
    expect(s.said()).not.toContain('signal')
    slow.socket.destroy()
    await until(() => ['signal', 'request', 'cancelled'].every((one) => s.said().includes(one)))
    // The process goes on, for the next visitor.
    expect((await there.fetch('/api/heads')).status).toBe(418)
  }, 60_000)

  test('have after(), services and what they wrap while their body is sent', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring', {
      '/routes/streaming.ts': streaming(s.log).replace('HOME', s.home),
    })
    const there = await s.browser(key)
    const answer = await there.fetch('/api/slow')
    expect(await answer.text()).toBe('one two')
    await until(() => s.said().includes('after the body'))
    // Off the live site what is wrapped is not performed.
    expect(s.said()).not.toContain('performed')
  }, 60_000)

  test("say which workspace cannot answer, and never answer with Main's", async () => {
    const s = await routesSite({ config: { routeTimeoutMs: 1_000, workspaceRenderSeconds: 5 } })
    const key = await s.workspace('Spring', { '/routes/streaming.ts': streaming(s.log) })
    const there = await s.browser(key)
    const late = await there.fetch('/api/hang')
    expect([late.status, await late.json()]).toMatchObject([
      503,
      { detail: 'The workspace "Spring" took longer than 1 seconds to answer.' },
    ])
    await until(() => s.said().includes('out of time'))

    // One that is stuck is answered in time, and its process stopped.
    const pid = s.h.server.workspaceProcesses?.pidOf(key)
    expect((await there.fetch('/api/hang', { method: 'POST' })).status).toBe(503)
    await until(() => s.h.server.workspaceProcesses?.pidOf(key) !== pid)

    const crashed = await there.fetch('/api/crash', { method: 'POST' })
    expect(crashed.status).toBe(503)
    expect(((await crashed.json()) as { detail: string }).detail).toContain('"Spring" stopped')

    // Partway: what was sent stands, and the answer ends as failed.
    const partway = await there.fetch('/api/crash')
    expect(partway.status).toBe(200)
    const reader = (partway.body as ReadableStream<Uint8Array>).getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('piece')
    await expect(
      (async () => {
        while (!(await reader.read()).done);
      })(),
    ).rejects.toThrow('stopped')
    expect(await (await there.fetch('/api/hello')).json()).toMatchObject({ by: 'main' })
    expect(await (await (await s.browser()).fetch('/api/hello')).json()).toMatchObject({
      by: 'main',
      pid: process.pid,
    })
  }, 60_000)

  test('that cannot be loaded answer nothing, and nor does Main', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring', { [ROUTES_FILE]: DRAFT })
    const there = await s.browser(key)
    // Written past the checks a save makes, as a change brought from elsewhere may be.
    const held = await new WorkspaceRepository(s.db).byKey(key)
    await new WorkspaceFileRepository(s.db).rebase(
      held?.id as number,
      'components/routes/hello.ts',
      MAIN_ROUTES,
      `${MAIN_ROUTES}\nthrow new Error('Not here.')\n`,
    )
    s.h.server.workspaceProcesses?.stop(key)
    for (const path of ['/api/hello', '/api/gone', '/api/none']) {
      const answer = await there.fetch(path)
      expect([answer.status, await answer.json()]).toMatchObject([
        503,
        { detail: 'The workspace "Spring" could not answer: its routes could not be loaded.' },
      ])
    }
    expect((await (await s.browser()).fetch('/api/hello')).status).toBe(200)
  }, 60_000)

  test('are called only by whoever its site lets in', async () => {
    const s = await routesSite({
      config: {
        deliveryApi: { publicAccess: false, cors: { allowedOrigins: ['https://app.test'] } },
      },
    })
    const key = await s.workspace('Spring', {
      '/routes/shared.ts': `import { ok, route } from '@crombolo/crombolo/routes'
export const shared = route('/api/shared', { GET: () => ok('shared'), POST: () => ok('posted') }, { cors: true })
`,
    })
    const url = `http://${s.hostOf(key)}/api/shared`
    const stranger = (init: RequestInit = {}) => s.h.server.fetch(new Request(url, init))
    expect((await stranger()).status).toBe(404)
    expect((await stranger({ method: 'POST' })).status).toBe(404)
    // A browser asks first with nothing that lets it in, and learns nothing of what is there.
    const ask = (path: string, origin: string) =>
      s.h.server.fetch(
        new Request(`http://${s.hostOf(key)}${path}`, {
          method: 'OPTIONS',
          headers: { origin, 'access-control-request-method': 'POST' },
        }),
      )
    const [there, nowhere, other] = await Promise.all([
      ask('/api/shared', 'https://app.test'),
      ask('/api/none', 'https://app.test'),
      ask('/api/shared', 'https://evil.test'),
    ])
    expect([...there.headers]).toEqual([...nowhere.headers])
    expect(there.headers.get('access-control-allow-origin')).toBe('https://app.test')
    expect(other.headers.get('access-control-allow-origin')).toBeNull()

    const b = await s.browser(key)
    const answer = await b.fetch('/api/shared', { headers: { origin: 'https://app.test' } })
    expect(answer.headers.get('access-control-allow-origin')).toBe('https://app.test')
    const elsewhere = await b.fetch('/api/shared', { headers: { origin: 'https://evil.test' } })
    expect(elsewhere.headers.get('access-control-allow-origin')).toBeNull()
  }, 60_000)

  test('are held to members, the anti-forgery check and limits of their own', async () => {
    const s = await routesSite()
    const limited = (max: number, by: string) =>
      `import { ok, route } from '@crombolo/crombolo/routes'
export const few = route('/api/few', { GET: () => ok('${by}') }, { rateLimit: { perMinute: ${max} } })
export const mine = route('/api/mine', {
  GET: async (_request, { member, site }) => ok({ name: (await member())?.username, me: (await site().members.me()).isOk() }),
  POST: () => ok('posted'),
}, { members: true })
export const staff = route('/api/staff', { GET: () => ok('staff') }, { members: { groups: ['Staff'] } })
`
    await s.need(s.save('/routes/limits.ts', limited(3, 'main')))
    await s.need(
      s.send('POST', `${V1}/member`, {
        memberType: { id: SYSTEM_MEMBER_TYPE.key },
        email: 'ada@example.test',
        username: 'ada',
        password: 'password-123',
        isApproved: true,
        groups: [],
        values: [],
        variants: [{ culture: null, segment: null, name: 'ada' }],
      }),
    )
    const key = await s.workspace('Spring', { '/routes/limits.ts': limited(1, 'workspace') })
    const b = await s.browser(key)
    expect((await b.fetch('/api/few')).status).toBe(200)
    expect((await b.fetch('/api/few')).status).toBe(429)
    // The live site's own count, under its own limit, is as it was.
    const live = await s.browser()
    const statuses: number[] = []
    for (let n = 0; n < 4; n++) statuses.push((await live.fetch('/api/few')).status)
    expect(statuses).toEqual([200, 200, 200, 429])

    expect((await b.fetch('/api/mine')).status).toBe(401)
    const signedIn = await b.fetch('/umbraco/members/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'ada', password: 'password-123' }),
    })
    expect(signedIn.status).toBe(200)
    expect(await (await b.fetch('/api/mine')).json()).toEqual({ name: 'ada', me: true })
    expect((await b.fetch('/api/staff')).status).toBe(403)
    const crossSite = { 'sec-fetch-site': 'cross-site', origin: 'https://evil.test' }
    expect((await b.fetch('/api/mine', { method: 'POST', headers: crossSite })).status).toBe(403)
    expect(
      (
        await b.fetch('/api/mine', {
          method: 'POST',
          headers: { ...crossSite, [ANTIFORGERY_HEADER]: 'forged' },
        })
      ).status,
    ).toBe(403)
    expect(
      (await b.fetch('/api/mine', { method: 'POST', headers: { 'sec-fetch-site': 'same-origin' } }))
        .status,
    ).toBe(200)
  }, 60_000)

  test("write the workspace's pages, never Main's; each call that may is audited", async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring', {
      '/routes/pages.ts': `import { ok, route } from '@crombolo/crombolo/routes'
export const pages = route('/api/pages', {
  GET: async (_request, { site }) => ok((await site().content.get('${s.home}')).value.name),
  POST: (_request, { site }) => site().content.update('${s.home}', { name: 'Changed' }),
})
`,
    })
    const b = await s.browser(key)
    expect(await (await b.fetch('/api/pages')).json()).toBe('Home')
    const audited = async () =>
      (await new AuditLog(s.db).page({ action: 'RoutePosted' }, { limit: 10 })).items
    expect(await audited()).toHaveLength(0)
    expect((await b.fetch('/api/pages', { method: 'POST' })).status).toBe(200)
    expect(await (await b.fetch('/api/pages')).json()).toBe('Changed')
    const inMain = (await (await s.send('GET', `${V1}/document/${s.home}`)).json()) as {
      variants: { name: string }[]
    }
    expect(inMain.variants[0]?.name).toBe('Home')
    expect(await audited()).toMatchObject([
      { entityName: 'Spring', detail: 'The route POST /api/pages' },
    ])

    // A staged change is read only until it is decided: its routes answer, and write nothing.
    const workspaces = new WorkspaceRepository(s.db)
    const held = await workspaces.byKey(key)
    await workspaces.setStaged(held?.id as number, [])
    const refused = await b.fetch('/api/pages', { method: 'POST' })
    expect([refused.status, await refused.json()]).toMatchObject([
      403,
      { detail: STAGED_READ_ONLY },
    ])
  }, 60_000)

  test('leave the live site as it was', async () => {
    const s = await routesSite()
    const answer = await s.h.server.fetch(new Request(`${ORIGIN}/api/hello`))
    expect(await answer.json()).toMatchObject({ by: 'main' })
  }, 60_000)
})
