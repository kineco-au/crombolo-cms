/**
 * Story 772: `after()` runs a few lines once a request's answer has been sent. The first half is
 * the line it waits in, on its own; the second a site's middleware, routes, actions, templates
 * and jobs calling it. A workspace's own process is `workspace-afters.test.ts`.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ACTION_PLACE_FIELD } from '@crombolo/common'
import { type Middleware, NextResponse, withCookie } from '@crombolo/crombolo/middleware'
import { Outcome, ok, route } from '@crombolo/crombolo/routes'
import { after, type SiteServices, site as services } from '@crombolo/crombolo/server'
import {
  afterStandings,
  ContentTypeRepository,
  JobRepository,
  startAfterStanding,
  writeAfterStanding,
} from '@crombolo/data'
import { emailScope } from '@crombolo/render'
import { siteStatus } from '@crombolo/server'
import { Afters, type AftersOptions, askingAfter } from '../packages/server/src/after.ts'
import { SENDS_OWNER } from '../packages/server/src/held-sends.ts'
import { expectServerError } from './support/answers.ts'
import { componentRoutes } from './support/component-routes.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const until = async (what: () => boolean | Promise<boolean>, ms = 5000) => {
  const end = Date.now() + ms
  while (!(await what())) {
    if (Date.now() > end) throw new Error('It did not happen in time.')
    await Bun.sleep(10)
  }
}

describe('the line', () => {
  const line = (options: Partial<AftersOptions> = {}) =>
    new Afters({ timeoutMs: 0, limit: 0, letGo: async () => {}, ...options })
  const get = (init?: RequestInit) => new Request('http://x/page?q=secret', init)
  const asks =
    (answer: () => Response | Promise<Response>, ...runs: Parameters<typeof after>[0][]) =>
    async () =>
      askingAfter(() => {
        for (const run of runs) after(run)
        return answer()
      })

  test('runs what was asked for in order, once the body has been read and not before', async () => {
    const said: string[] = []
    const response = await line().answering(
      get(),
      asks(
        () => new Response('hello'),
        async () => {
          await Bun.sleep(20)
          said.push('one')
        },
        () => said.push('two'),
      ),
    )
    await Bun.sleep(50)
    expect(said).toEqual([])
    expect(await response.text()).toBe('hello')
    expect(said).toEqual([])
    await until(() => said.length === 2)
    expect(said).toEqual(['one', 'two'])
  })

  test('a streamed body is waited for to its end, and may ask for more on the way', async () => {
    const said: string[] = []
    let release = () => {}
    const response = await line().answering(
      get(),
      asks(
        () =>
          new Response(
            new ReadableStream({
              async start(controller) {
                controller.enqueue(new TextEncoder().encode('a'))
                await new Promise<void>((resolve) => {
                  release = resolve
                })
                after(() => said.push('from the stream'))
                controller.enqueue(new TextEncoder().encode('b'))
                controller.close()
              },
            }),
          ),
        () => said.push('first'),
      ),
    )
    const reader = (response.body as ReadableStream<Uint8Array>).getReader()
    await reader.read()
    await Bun.sleep(30)
    expect(said).toEqual([])
    release()
    while (!(await reader.read()).done);
    await until(() => said.length === 2)
    expect(said).toEqual(['first', 'from the stream'])
  })

  test('a body cancelled part-way, one that fails and a visitor who has left count as gone', async () => {
    const said: string[] = []
    const cancelled = await line().answering(
      get(),
      asks(
        () => new Response(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(8)) })),
        () => said.push('cancelled'),
      ),
    )
    await cancelled.body?.cancel()
    await until(() => said.includes('cancelled'))

    const failed = await line().answering(
      get(),
      asks(
        () =>
          new Response(
            new ReadableStream({
              pull() {
                throw new Error('It broke.')
              },
            }),
          ),
        () => said.push('failed'),
      ),
    )
    await failed.text().catch(() => {})
    await until(() => said.includes('failed'))

    const visitor = new AbortController()
    await line().answering(
      get({ signal: visitor.signal }),
      asks(
        () => new Response('never read'),
        () => said.push('left'),
      ),
    )
    visitor.abort()
    await until(() => said.includes('left'))
  })

  test('a HEAD, an answer with no body and a request that fails have nothing to wait for', async () => {
    const said: string[] = []
    await line().answering(
      get({ method: 'HEAD' }),
      asks(
        () => new Response('not sent'),
        () => said.push('head'),
      ),
    )
    await line().answering(
      get(),
      asks(
        () => new Response(null, { status: 304 }),
        () => said.push('304'),
      ),
    )
    const failing = line().answering(
      get(),
      asks(
        () => {
          throw new Error('It broke.')
        },
        () => said.push('failed'),
      ),
    )
    expect(failing).rejects.toThrow('It broke.')
    await until(() => said.length === 3)
    expect(said.sort()).toEqual(['304', 'failed', 'head'])
  })

  test('an answer nothing was asked for in is handed on as it is', async () => {
    const response = new Response('as it was')
    expect(await line().answering(get(), async () => response)).toBe(response)
  })

  test('one called inside another runs after those already waiting', async () => {
    const said: string[] = []
    const response = await line().answering(
      get(),
      asks(
        () => new Response(null),
        () => {
          said.push('one')
          after(() => said.push('inside one'))
        },
        () => said.push('two'),
      ),
    )
    expect(response.status).toBe(200)
    await until(() => said.length === 3)
    expect(said).toEqual(['one', 'two', 'inside one'])
  })

  test('one that throws, or answers, is counted, and the next still runs', async () => {
    const said: string[] = []
    const afters = line()
    await afters.answering(
      get(),
      asks(
        () => new Response(null),
        () => {
          throw new Error('It broke.')
        },
        () => {
          throw Outcome.seeOther('/')
        },
        () => said.push('three'),
      ),
    )
    await until(() => said.length === 1)
    expect(afters.lost).toBe(2)
  })

  test('one past its time is cut off, its signal aborted, and the next runs', async () => {
    const said: string[] = []
    const afters = line({ timeoutMs: 50 })
    await afters.answering(
      get(),
      asks(
        () => new Response(null),
        ({ signal }) => {
          signal.addEventListener('abort', () => said.push(String(signal.reason)))
          return new Promise(() => {})
        },
        () => said.push('next'),
      ),
    )
    await until(() => said.length === 2)
    expect(said).toEqual(['Error: It took longer than 50ms, and was cut off.', 'next'])
    expect(afters.lost).toBe(1)
  })

  test('requests run side by side', async () => {
    const afters = line()
    const said: string[] = []
    let release = () => {}
    await afters.answering(
      get(),
      asks(
        () => new Response(null),
        () => new Promise<void>((resolve) => (release = resolve)),
      ),
    )
    await afters.answering(
      get(),
      asks(
        () => new Response(null),
        () => said.push('other'),
      ),
    )
    await until(() => said.length === 1)
    release()
    await afters.stop()
    expect(afters.lost).toBe(0)
  })

  test('past the limit the oldest waiting is dropped, never one that runs', async () => {
    const said: number[] = []
    const told: number[] = []
    const afters = line({ limit: 2, lost: (count) => told.push(count) })
    const responses = []
    for (const n of [1, 2, 3, 4])
      responses.push(
        await afters.answering(
          get(),
          asks(
            () => new Response('x'),
            () => said.push(n),
          ),
        ),
      )
    expect(told).toEqual([1, 2])
    for (const response of responses) await response.text()
    await until(() => said.length === 2)
    await afters.stop()
    expect(said).toEqual([3, 4])
    expect(afters.lost).toBe(2)
  })

  test('a stop lets what waits run, whether or not its answer was read', async () => {
    const said: string[] = []
    const afters = line()
    await afters.answering(
      get(),
      asks(
        () => new Response('never read'),
        async () => {
          await Bun.sleep(30)
          said.push('one')
        },
        () => said.push('two'),
      ),
    )
    await afters.stop()
    expect(said).toEqual(['one', 'two'])
    expect(afters.lost).toBe(0)
  })

  test('a stop cuts off what is left at its end, and counts what it never started', async () => {
    const aborted: string[] = []
    const afters = line()
    const slow = ({ signal }: { signal: AbortSignal }) =>
      new Promise<void>(() => {
        signal.addEventListener('abort', () => aborted.push(String(signal.reason)))
      })
    for (const _ of [1, 2])
      await afters.answering(
        get(),
        asks(
          () => new Response(null),
          slow,
          () => aborted.push('started'),
          () => aborted.push('started'),
        ),
      )
    const began = Date.now()
    await afters.stop(100)
    expect(Date.now() - began).toBeLessThan(1000)
    expect(aborted).toEqual([
      'Error: It was cut off as the server stopped.',
      'Error: It was cut off as the server stopped.',
    ])
    expect(afters.lost).toBe(6)
    await afters.answering(
      get(),
      asks(
        () => new Response(null),
        () => aborted.push('started'),
      ),
    )
    await Bun.sleep(30)
    expect(aborted).toHaveLength(2)
    expect(afters.lost).toBe(7)
  })

  test('a server that waits for nothing stops at once', async () => {
    const began = Date.now()
    await line().stop()
    expect(Date.now() - began).toBeLessThan(200)
  })
})

describe('where it may be called', () => {
  test('not where no request is answered', () => {
    expect(() => after(() => {})).toThrow(
      'It may be called in a middleware, a route handler or an action',
    )
  })

  test('not in an e-mail’s template drawn by an action', async () => {
    const afters = new Afters({ timeoutMs: 0, limit: 0, letGo: async () => {} })
    const asked = afters.answering(new Request('http://x/'), async () =>
      askingAfter(() =>
        emailScope(() => {
          after(() => {})
          return new Response('x')
        }),
      ),
    )
    expect(asked).rejects.toThrow('after() was called in a template')
  })
})

// ------------------------------------------------------------------ a site's

const TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`
const VIEW = `import { after } from '@crombolo/crombolo/server'
import * as notes from '../actions/notes.ts'

export default function Page() {
  if (globalThis.__afterInTemplate) after(() => {})
  return <main>drawn <form action={notes.wrapped}><button>Go</button></form></main>
}
`
const ACTIONS = `import { ok, Outcome } from '@crombolo/common'
import { after, interceptable, site as here } from '@crombolo/crombolo/server'

const said = (what) => (globalThis.__afterSaid ??= []).push(what)

export async function save(form, { setCookie }) {
  after(() => {
    said('action, as ' + String(form.get('name')))
  })
  after(() => setCookie('late', '1'))
  return form.get('refuse') ? Outcome.badRequest('No.') : ok('saved')
}

export async function mail(form) {
  const how = String(form.get('how'))
  after(async ({ signal }) => {
    const sent = await here().email.send({ to: 'team@shop.test', subject: how, body: how })
    if (!sent.isOk()) throw new Error(sent.message)
    if (how === 'throws') throw new Error('It broke.')
    if (how === 'overruns') await new Promise(() => {})
    said('mail ' + how)
  })
  return ok('asked')
}

export async function wrapped() {
  after(() => interceptable('Tell the newsletter', async () => said('performed'), { shows: 'ada@example.test' }))
  after(() => said('wrapped done'))
  return ok('asked')
}
`

const said = (): string[] => {
  const shared = globalThis as { __afterSaid?: string[] }
  shared.__afterSaid ??= []
  return shared.__afterSaid
}

const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }
const late = (what: string, run: () => unknown) =>
  after(() => {
    try {
      run()
      said().push(`${what}: allowed`)
    } catch (error) {
      said().push(`${what}: ${(error as Error).message}`)
    }
  })

const views: Middleware = async (request, next, { site }) => {
  const { pathname } = new URL(request.url)
  const answer = await next()
  if (pathname === '/headers') {
    late('set', () => answer.headers.set('x-late', '1'))
    late('withCookie', () => withCookie(new Response('x'), 'a', 'b'))
    late('NextResponse', () => NextResponse.next().cookies.set('a', 'b'))
  } else if (pathname === '/mail') {
    after(async () => {
      const sent = await services().email.send({ to: 'a@shop.test', subject: 'm', body: 'm' })
      said().push(`middleware mail ${sent.isOk()}`)
    })
  } else if (pathname === '/')
    after(async () => {
      const same = (await site().members.me()).isOk() === (await services().members.me()).isOk()
      said().push(`middleware ${request.method} ${answer.status} ${same}`)
    })
  return answer
}

const dirs: string[] = []
const open: Harness[] = []
async function aSite(config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'after-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    'components/actions/notes.ts': ACTIONS,
    'package.json': '{ "name": "site", "type": "module" }\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsCacheDir: join(root, '.cache', 'components'),
      logsDir: join(root, 'logs'),
      sqliteFile: join(root, 'site.sqlite'),
      apiClient: CLIENT,
      content: { actAs: CLIENT.id },
      runJobs: false,
      afterTimeoutMs: 500,
      email: {
        description: 'the test’s',
        provider: 'custom',
        from: { email: 'shop@shop.test', name: 'The shop' },
        send: async () => ({ ok: true, id: null }),
      },
      middleware: { request: [views] },
      jobs: {
        notes: {
          later: async () => {
            after(() => said().push('from a job'))
          },
        },
      },
      ...componentRoutes(
        [
          route('/api/slow', {
            GET: () => {
              after(async () => {
                await Bun.sleep(300)
                said().push('route')
              })
              return new Response('quick')
            },
          }),
          route('/api/fails', {
            GET: () => {
              after(() => {
                throw new Error('The view was not counted.')
              })
              throw new Error('The route broke.')
            },
          }),
          route('/api/job', {
            POST: async (_request, { site }) => {
              after(() => said().push('beside a job'))
              return ok(await (site as () => SiteServices)().jobs.enqueue('notes.later', {}))
            },
          }),
        ],
        join(root, 'components'),
      ),
      ...config,
    } as never,
  })
  open.push(h)
  const db = h.server.db
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const created = await h.post(`${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  const home = created.headers.get('umb-generated-resource') as string
  const published = await h.put(`${V1}/document/${home}/publish`, {
    publishSchedules: [{ culture: null }],
  })
  expect(published.status, await published.clone().text()).toBe(200)
  const logged = () =>
    existsSync(join(root, 'logs'))
      ? readdirSync(join(root, 'logs'))
          .flatMap((file) => readFileSync(join(root, 'logs', file), 'utf8').split('\n'))
          .filter(Boolean)
          .map((entry) => JSON.parse(entry) as Record<string, unknown>)
      : []
  const visit = (path: string, init?: RequestInit) =>
    h.server.fetch(new Request(`${ORIGIN}${path}`, init))
  const post = (id: string, fields: Record<string, string> = {}, call = visit) =>
    call(`/crombolo/actions/${id}`, {
      method: 'POST',
      body: new URLSearchParams(fields),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
      },
    })
  const sends = async () => (await new JobRepository(db).list({ owner: SENDS_OWNER })).items
  return { h, db, home, logged, visit, post, sends }
}

afterEach(() => {
  said().length = 0
  ;(globalThis as { __afterInTemplate?: boolean }).__afterInTemplate = false
})
afterAll(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

describe("a site's", () => {
  let s: Awaited<ReturnType<typeof aSite>>
  beforeAll(async () => {
    s = await aSite()
  })

  test('middleware runs it after a page, a HEAD and a page the browser has kept', async () => {
    const page = await s.visit('/')
    expect(said()).toEqual([])
    expect(await page.text()).toContain('drawn')
    await until(() => said().length === 1)
    const etag = page.headers.get('etag') as string
    expect(etag).toBeTruthy()
    const kept = await s.visit('/', { headers: { 'if-none-match': etag } })
    expect(kept.status).toBe(304)
    await until(() => said().length === 2)
    await s.visit('/', { method: 'HEAD' })
    await until(() => said().length === 3)
    expect(said()).toEqual([
      'middleware GET 200 true',
      'middleware GET 304 true',
      'middleware HEAD 200 true',
    ])
  })

  test('route is answered without waiting for it, over HTTP too', async () => {
    const { fetch } = s.h.server.serveOptions
    const server = Bun.serve({ port: 0, fetch: fetch as never })
    try {
      const began = Date.now()
      const answer = await globalThis.fetch(`${server.url}api/slow`)
      expect(await answer.text()).toBe('quick')
      expect(Date.now() - began).toBeLessThan(290)
      expect(said()).toEqual([])
      await until(() => said().length === 1)
    } finally {
      await server.stop(true)
    }
  })

  test('action runs it whatever it answered, and it can set no cookie', async () => {
    for (const refuse of ['', 'yes']) {
      const answer = await s.post('notes.save', { name: 'Ada', refuse })
      expect(answer.status).toBe(refuse ? 400 : 200)
      await answer.text()
    }
    await until(() => said().length === 2)
    expect(said()).toEqual(['action, as Ada', 'action, as Ada'])
    await until(
      () =>
        s.logged().filter((line) => String(line['@x']).includes('setCookie() was called inside'))
          .length === 2,
    )
  })

  test('answer can be given no header or cookie by it', async () => {
    await (await s.visit('/headers')).text()
    await until(() => said().length === 3)
    for (const line of said()) expect(line).toContain('the answer has gone')
  })

  test('failure is logged with the reference the visitor was given, and no query', async () => {
    expectServerError('GET /api/fails')
    const answer = await s.visit('/api/fails?token=secret', {
      headers: { accept: 'application/json' },
    })
    const { reference } = (await answer.json()) as { reference: string }
    expect(reference).toBeTruthy()
    const mine = () =>
      s.logged().filter((line) => String(line['@x']).includes('The view was not counted.'))
    await until(() => mine().length === 1)
    expect(mine()[0]).toMatchObject({ reference, method: 'GET', path: '/api/fails' })
  })

  test('e-mail asked for inside it is queued once it finishes, and never where it is lost', async () => {
    await s.db.q.deleteFrom('job').execute()
    await (await s.post('notes.mail', { how: 'finishes' })).text()
    await until(async () => (await s.sends()).length === 1)
    await (await s.post('notes.mail', { how: 'throws' })).text()
    await (await s.post('notes.mail', { how: 'overruns' })).text()
    await until(
      () =>
        s.logged().filter((line) => String(line['@x']).includes('longer than 500ms')).length > 0,
    )
    expect(await s.sends()).toHaveLength(1)
    await (await s.visit('/mail')).text()
    await until(async () => (await s.sends()).length === 2)
    expect(said()).toEqual(['mail finishes', 'middleware mail true'])
  })

  test('template may not call it, though a middleware is round it', async () => {
    ;(globalThis as { __afterInTemplate?: boolean }).__afterInTemplate = true
    expectServerError('was called in a template')
    const page = await s.visit('/', { headers: { 'cache-control': 'no-cache' } })
    expect(page.status).toBe(500)
    await page.text()
    await until(() => said().length === 1)
    expect(said()).toEqual(['middleware GET 500 true'])
    expect(s.logged().some((l) => JSON.stringify(l).includes('was called in a template'))).toBe(
      true,
    )
  })

  test('job may not, though a request that may woke it', async () => {
    await s.db.q.deleteFrom('job').execute()
    const asked = await s.visit('/api/job', { method: 'POST', headers: { origin: ORIGIN } })
    expect(asked.status, await asked.text()).toBe(200)
    await until(() => said().length === 1)
    await s.h.server.backgroundJobs.runDue()
    const [job] = (await new JobRepository(s.db).list({})).items
    expect(job?.lastError).toContain('after() was called where no request is being answered')
    expect(said()).toEqual(['beside a job'])
  })

  test('preview intercepts what it wraps, logged and listed nowhere', async () => {
    await (await s.post('notes.wrapped')).text()
    await until(() => said().length === 2)
    expect(said()).toEqual(['performed', 'wrapped done'])
    said().length = 0
    const entered = await s.h.call(
      `${V1}/document/${s.home}/preview-url?providerAlias=umbDocumentUrlProvider`,
    )
    expect(entered.status).toBe(200)
    const page = await (await s.h.call(`/${s.home}`)).text()
    const place = new RegExp(`name="${ACTION_PLACE_FIELD}" value="([^"]+)"`).exec(page)?.[1]
    expect(place).toBeDefined()
    const answer = await s.post(
      'notes.wrapped',
      { [ACTION_PLACE_FIELD]: place as string },
      (path, init) => s.h.call(path, init),
    )
    expect(await answer.json()).toEqual({ ok: true, value: 'asked' })
    await until(() => said().length === 1)
    expect(said()).toEqual(['wrapped done'])
    const intercepted = s.logged().filter((l) => l.SourceContext === 'crombolo.intercepted')
    expect(intercepted).toHaveLength(1)
    expect(intercepted[0]).toMatchObject({
      does: 'Tell the newsletter',
      place: "Main's preview",
      from: 'the action notes.wrapped',
    })
    expect(answer.headers.getSetCookie().join()).not.toContain('crombolo-intercepted')
    expect(await (await s.h.call(`/${s.home}`)).text()).not.toContain('Tell the newsletter')
  })

  test('losses are in the status, and in the status checks', async () => {
    const lost = async () => (await siteStatus(s.h.server.config)).after
    await until(async () => (await lost()).lost > 0)
    const { servers } = await lost()
    expect(servers).toMatchObject([{ nodeId: s.h.server.config.nodeId }])
    const checks = JSON.stringify(
      await (await s.h.post(`${V1}/health-check-group/Servers/check`, {})).json(),
    )
    expect(checks).toContain('left until after an answer lost since it started')
  })

  test('count is of the server that runs now, under a name an older one had', async () => {
    const nodeId = s.h.server.config.nodeId
    const earlier = new Date(Date.now() - 60_000).toISOString()
    await startAfterStanding(s.db, nodeId)
    expect(await afterStandings(s.db)).toEqual([])
    await writeAfterStanding(s.db, { nodeId, lost: 9, since: earlier })
    expect(await afterStandings(s.db)).toEqual([])
  })
})

describe('a stop', () => {
  test('lets it reach the database first', async () => {
    const s = await aSite()
    await s.db.q.deleteFrom('job').execute()
    await s.post('notes.mail', { how: 'finishes' })
    let queued = 0
    const close = s.db.close.bind(s.db)
    s.db.close = async () => {
      queued = (await s.sends()).length
      await close()
    }
    await s.h.server.close()
    open.splice(open.indexOf(s.h), 1)
    expect(said()).toEqual(['mail finishes'])
    expect(queued).toBe(1)
  })
})
