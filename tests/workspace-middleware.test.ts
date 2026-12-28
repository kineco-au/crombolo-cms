/**
 * Story 771: a workspace's site and preview run the workspace's middleware, in its process, with
 * `next()` answered by the server; and where it cannot be run nothing is answered without it,
 * neither by the workspace nor with Main's in its place.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test'
import { createHash } from 'node:crypto'
import { createWorkspaceMiddleware } from '../packages/server/src/workspace-middleware.ts'
import { expectServerError } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { marks, middlewareSite } from './support/workspace-middleware.ts'
import { closeSites, until } from './support/workspace-routes.ts'

afterEach(closeSites)

const FILE = '/middleware/mark.ts'

/** One whose handler is this, at the request stage. */
const does = (name: string, body: string, options = '') =>
  `import { defineRequestMiddleware, rewrite, withCookie } from '@crombolo/crombolo/middleware'
import { after, interceptable } from '@crombolo/crombolo/server'
import { appendFileSync } from 'node:fs'

export const it = defineRequestMiddleware({ name: '${name}'${options && `, ${options}`} }, async (request, next, context) => {
  ${body}
})
`

const ranOf = (answer: Response) => answer.headers.get('x-ran')

/** A workspace with one middleware doing this, and a browser on its site. */
async function doing(
  body: string,
  options: Parameters<typeof middlewareSite>[0] = {},
  files: Record<string, string> = {},
) {
  const s = await middlewareSite(options)
  const key = await s.workspace('Spring', {
    '/middleware/it.ts': does(
      'It',
      body.replaceAll('LOG', JSON.stringify(s.log)).replace('HOME', s.home),
    ),
    ...files,
  })
  return { ...s, key, there: await s.browser(key) }
}

const echo = `import { route } from '@crombolo/crombolo/routes'
export const echo = route('/api/echo', {
  POST: async (request) => new Response(await request.arrayBuffer(), { headers: { 'x-sent': request.headers.get('x-sent') ?? '' } }),
  PUT: (request) => new Response(request.body),
})
`

describe(`a workspace's middleware (story 771, ${dialectUnderTest})`, () => {
  test('runs on its site and in its preview, in its process; Main runs its own', async () => {
    const s = await middlewareSite()
    const key = await s.workspace('Spring', {
      [FILE]: marks('Changed', 'order: 20'),
      '/middleware/early.ts': marks('Added', 'order: 10'),
      '/middleware/shop.ts': marks('Shop', "matcher: '/shop/:path*'"),
      '/middleware/page.ts': marks('Page', '', 'page'),
      '/middleware/route.ts': marks('Route', '', 'route'),
    })
    const there = await s.browser(key)
    const answer = await there.fetch('/')
    expect(ranOf(answer)).toBe('Added > Changed > Route > Page')
    expect(answer.headers.get('x-pid')).toBe(String(s.h.server.workspaceProcesses?.pidOf(key)))
    expect(await answer.text()).toContain('<main>Home</main>')
    expect(ranOf(await there.fetch('/shop/shoes'))).toStartWith('Added > Changed > Shop')
    const live = await s.browser()
    const main = await live.fetch('/')
    expect([ranOf(main), main.headers.get('x-pid')]).toEqual(['Main', String(process.pid)])

    const enter = await s.send(
      'GET',
      `${V1}/document/${s.home}/preview-url?providerAlias=umbDocumentUrlProvider`,
      undefined,
      key,
    )
    expect(enter.status).toBe(200)
    const previewed = await s.h.call(`/${s.home}`)
    expect([ranOf(previewed), previewed.headers.get('x-pid')]).toEqual([
      'Added > Changed > Route > Page',
      String(s.h.server.workspaceProcesses?.pidOf(key)),
    ])

    await s.need(s.save(FILE, marks('Changed', 'order: 5'), key))
    expect(ranOf(await there.fetch('/'))).toBe('Changed > Added > Route > Page')
    await s.need(s.send('DELETE', s.file(FILE), undefined, key))
    expect(ranOf(await there.fetch('/'))).toBe('Added > Route > Page')
    expect(ranOf(await live.fetch('/'))).toBe('Main')
  }, 60_000)

  test("is Main's while it changes none, and follows Main's where it changed another", async () => {
    const s = await middlewareSite({
      files: { 'components/middleware/other.ts': marks('Other', '', 'page') },
    })
    const plain = await s.browser(await s.workspace('Untouched'))
    expect(ranOf(await plain.fetch('/'))).toBe('Main > Other')
    const there = await s.browser(await s.workspace('Spring', { [FILE]: marks('Own') }))
    expect(ranOf(await there.fetch('/'))).toBe('Own > Other')
    await s.need(s.save('/middleware/other.ts', marks('Newer', '', 'page')))
    await s.need(s.save(FILE, marks('Main two')))
    expect(ranOf(await there.fetch('/'))).toBe('Own > Newer')
    expect(ranOf(await plain.fetch('/'))).toBe('Main two > Newer')
  }, 60_000)

  test.skipIf(dialectUnderTest !== 'sqlite')(
    'runs on the node where no other process can open the database',
    async () => {
      const s = await middlewareSite({ memory: true })
      const there = await s.browser(await s.workspace('Spring', { [FILE]: marks('Own') }))
      const answer = await there.fetch('/')
      expect([ranOf(answer), answer.headers.get('x-pid')]).toEqual(['Own', String(process.pid)])
    },
    60_000,
  )

  test('is given its page, its member and its place, and says when it read cookies', async () => {
    const at = (stage: string) => `import { defineMiddleware } from '@crombolo/crombolo/middleware'
export const ${stage} = defineMiddleware({ name: '${stage}', stage: '${stage}' }, async (_request, next, context) => {
  const answer = await next()
  answer.headers.set('x-${stage}', JSON.stringify([context.stage, context.page?.name, 'member' in context, context.preview, context.url.pathname, typeof context.site().content.get]))
  return answer
})
`
    const s = await middlewareSite()
    const there = await s.browser(
      await s.workspace('Spring', {
        '/middleware/a.ts': at('request'),
        '/middleware/b.ts': at('route'),
        '/middleware/c.ts': at('page'),
        '/middleware/d.ts': does(
          'Cookies',
          "const r = await next(); return withCookie(r, 'seen', context.cookies.get('mine')?.value ?? 'none')",
        ),
      }),
    )
    const answer = await there.fetch('/', { headers: { cookie: 'mine=yes' } })
    const said = (stage: string) => JSON.parse(answer.headers.get(`x-${stage}`) as string)
    expect(said('request')).toEqual(['request', null, false, false, '/', 'function'])
    expect(said('route')).toEqual(['route', 'Home', false, false, '/', 'function'])
    expect(said('page')).toEqual(['page', 'Home', true, false, '/', 'function'])
    expect(answer.headers.getSetCookie().join()).toContain('seen=yes')
    expect(answer.headers.get('cache-control')).toContain('no-store')
  }, 60_000)

  test('answers outright, rewrites, redirects, and may call next() twice', async () => {
    const s = await doing(
      `const { pathname } = context.url
  if (pathname === '/teapot') return new Response('short', { status: 418, statusText: 'Teapot' })
  if (pathname === '/old') return Response.redirect(new URL('/new', request.url), 301)
  if (pathname === '/rewritten') return next(rewrite(request, '/'))
  if (pathname === '/twice') {
    const [one, two] = [await next(rewrite(request, '/')), await next(rewrite(request, '/nowhere'))]
    return new Response(one.status + ' ' + two.status + ' ' + (await one.text()).includes('Home'))
  }
  if (pathname === '/away') return next(rewrite(request, '/umbraco'))
  if (pathname === '/caught') return next(rewrite(request, '/umbraco')).catch((error) => new Response(error.message))
  if (pathname === '/odd') return 'odd'
  return next()`,
    )
    const teapot = await s.there.fetch('/teapot')
    expect([teapot.status, await teapot.text()]).toEqual([418, 'short'])
    const moved = await s.there.fetch('/old')
    expect([moved.status, new URL(moved.headers.get('location') as string).pathname]).toEqual([
      301,
      '/new',
    ])
    const rewritten = await s.there.fetch('/rewritten')
    expect([rewritten.status, await rewritten.text()]).toEqual([
      200,
      expect.stringContaining('Home'),
    ])
    expect(await (await s.there.fetch('/twice')).text()).toBe('200 404 true')
    expectServerError('GET /away was')
    expectServerError('GET /odd was')
    expect((await s.there.fetch('/away')).status).toBe(500)
    expect(await (await s.there.fetch('/caught')).text()).toContain(
      'A rewrite cannot go to /umbraco',
    )
    expect((await s.there.fetch('/odd')).status).toBe(500)
    expect((await s.there.fetch('/')).status).toBe(200)
  }, 60_000)

  test('streams bodies both ways, read by it or not', async () => {
    const s = await doing(
      `const { pathname, searchParams } = context.url
  const how = searchParams.get('how')
  if (how === 'copied') { const text = await request.clone().text(); const a = await next(); a.headers.set('x-length', String(text.length)); return a }
  if (how === 'headers') return next(new Request(request, { headers: { ...Object.fromEntries(request.headers), 'x-sent': 'added' } }))
  if (how === 'replaced') return next(new Request(request.url, { method: 'POST', body: 'replaced' }))
  if (how === 'read') { await request.text(); return next() }
  if (how === 'upper') {
    const answer = await next()
    return new Response(answer.body.pipeThrough(new TransformStream({ transform(piece, to) { to.enqueue(new TextEncoder().encode(new TextDecoder().decode(piece).toUpperCase())) } })), answer)
  }
  return next()`,
      {},
      { '/routes/echo.ts': echo },
    )
    const whole = new Uint8Array(3 * 1024 * 1024 + 7).fill(97)
    const sha = (bytes: ArrayBuffer | Uint8Array) =>
      createHash('sha256').update(new Uint8Array(bytes)).digest('hex')
    for (const how of ['plain', 'copied', 'headers'])
      for (const method of ['POST', 'PUT']) {
        const back = await s.there.fetch(`/api/echo?how=${how}`, { method, body: whole })
        expect([how, method, back.status, sha(await back.arrayBuffer())]).toEqual([
          how,
          method,
          200,
          sha(whole),
        ])
        if (how === 'copied') expect(back.headers.get('x-length')).toBe(String(whole.length))
        if (how === 'headers' && method === 'POST') expect(back.headers.get('x-sent')).toBe('added')
      }
    const replaced = await s.there.fetch('/api/echo?how=replaced', { method: 'POST', body: whole })
    expect(await replaced.text()).toBe('replaced')
    expectServerError('echo?how=read was')
    // As on the live site: a body the middleware used up is not there for what follows.
    expect((await s.there.fetch('/api/echo?how=read', { method: 'POST', body: 'x' })).status).toBe(
      500,
    )
    const upper = await s.there.fetch('/api/echo?how=upper', { method: 'POST', body: 'quiet' })
    expect(await upper.text()).toBe('QUIET')
    expect(await (await s.there.fetch('/?how=upper')).text()).toContain('<MAIN>HOME</MAIN>')
    expect((await s.there.fetch('/', { method: 'HEAD' })).status).toBe(200)
  }, 60_000)

  test('has after(), services and what it wraps, as at its place', async () => {
    const s = await doing(
      `const said = (what) => appendFileSync(LOG, what + '\\n')
  after(() => said('after'))
  await interceptable('Tell the newsletter', async () => said('performed'))
  const { value } = await context.site().content.get('HOME')
  const answer = await next()
  answer.headers.set('x-page', value?.name ?? value?.variants?.[0]?.name ?? 'none')
  return answer`,
    )
    const answer = await s.there.fetch('/')
    expect(answer.status).toBe(200)
    expect(answer.headers.get('x-page')).not.toBe('none')
    await answer.text()
    await until(() => s.said().includes('after'))
    expect(s.said()).not.toContain('performed')
  }, 60_000)

  test('one that throws, overruns or stops its process answers the error page', async () => {
    const s = await doing(
      `const { pathname } = context.url
  if (pathname === '/throws') throw new Error('lost here')
  if (pathname === '/slow') { context.signal.addEventListener('abort', () => appendFileSync(LOG, 'told\\n')); await Bun.sleep(3000); return next() }
  if (pathname === '/stops') process.exit(3)
  if (pathname === '/stops-after') { await next(); process.exit(3) }
  if (pathname === '/hangs') for (;;) {}
  return next()`,
      { config: { middlewareTimeoutMs: 500, workspaceRenderSeconds: 5 } },
    )
    // The process has just started: its start is not the middleware's time.
    expect((await s.there.fetch('/')).status).toBe(200)
    expectServerError('GET /throws was')
    expectServerError('GET /slow was')
    expectServerError('GET /stops was')
    expectServerError('GET /stops-after was')
    expectServerError('GET /hangs was')
    const failed = async (path: string) => {
      const answer = await s.there.fetch(path)
      const text = await answer.text()
      expect([path, answer.status]).toEqual([path, 500])
      expect(text).toMatch(/[0-9A-F]{10}/)
      expect(text).not.toContain('<main>Home')
      expect(text).not.toContain('lost here')
    }
    await failed('/throws')
    await failed('/slow')
    await until(() => s.said().includes('told'))
    const pid = () => s.h.server.workspaceProcesses?.pidOf(s.key)
    for (const path of ['/stops', '/stops-after', '/hangs']) {
      const before = pid()
      await failed(path)
      await until(() => pid() !== before)
      expect((await s.there.fetch('/')).status).toBe(200)
    }
    const live = await s.browser()
    expect(ranOf(await live.fetch('/throws'))).toBe('Main')
  }, 90_000)

  test('runs its last good set, and with none answers the error page naming the file', async () => {
    const s = await middlewareSite()
    const key = await s.workspace('Spring', { [FILE]: marks('Good') })
    const there = await s.browser(key)
    expect(ranOf(await there.fetch('/'))).toBe('Good')
    // As a file reaches a workspace without its save being checked.
    const { WorkspaceFileRepository } = await import('@crombolo/data')
    const id = (
      await s.db.q
        .selectFrom('workspace')
        .select('id')
        .where('key', '=', key)
        .executeTakeFirstOrThrow()
    ).id
    await new WorkspaceFileRepository(s.db).write(
      id,
      `components${FILE}`,
      'export const mark = 1\n',
      'none',
    )
    expect(ranOf(await there.fetch('/'))).toBe('Good')
    s.h.server.workspaceProcesses?.stop(key)
    expectServerError('components/middleware/mark.ts')
    const answer = await there.fetch('/')
    const text = await answer.text()
    expect(answer.status).toBe(500)
    expect(text).toContain('components/middleware/mark.ts')
    expect(text).toContain('Spring')
    expect(text).not.toContain('<main>Home')
    expect(ranOf(answer)).toBeNull()
    const live = await s.browser()
    expect(ranOf(await live.fetch('/'))).toBe('Main')
  }, 60_000)

  test('one that could not be brought up to date with Main answers nothing until it is', async () => {
    const s = await middlewareSite()
    const there = await s.browser(await s.workspace('Spring', { [FILE]: marks('Own') }))
    expect(ranOf(await there.fetch('/'))).toBe('Own')
    await s.need(s.save('/middleware/other.ts', marks('Newer', '', 'page')))
    const { WorkspaceFileRepository } = await import('@crombolo/data')
    const follow = spyOn(WorkspaceFileRepository.prototype, 'follow').mockRejectedValueOnce(
      new Error('The database is busy.'),
    )
    try {
      expectServerError('could not be brought up to date')
      const answer = await there.fetch('/')
      expect(answer.status).toBe(500)
      expect(await answer.text()).not.toContain('<main>Home')
      expect(follow).toHaveBeenCalledTimes(1)
      expect(ranOf(await there.fetch('/'))).toBe('Own > Newer')
    } finally {
      follow.mockRestore()
    }
  }, 60_000)

  test("one that has Main's answers nothing where Main's could not be loaded", async () => {
    const of = (holds: boolean) =>
      createWorkspaceMiddleware({
        chain: undefined,
        site: { listed: true, on: true, loaded: () => undefined, holds: () => holds },
        sites: { middlewareOf: async () => undefined },
      } as unknown as Parameters<typeof createWorkspaceMiddleware>[0]).setOf({
        id: 1,
        key: 'spring',
        name: 'Spring',
      })
    await expect(of(true)).rejects.toThrow('could not be loaded')
    expect((await of(false)).request).toEqual([])
  })

  test('a request runs one set to its end, whatever is saved meanwhile', async () => {
    const s = await doing(
      `if (context.url.pathname !== '/held') return next()
  appendFileSync(LOG, 'held\\n')
  await Bun.sleep(1500)
  return next(rewrite(request, '/'))`,
      {},
      { '/middleware/p.ts': marks('Before', '', 'page') },
    )
    expect(ranOf(await s.there.fetch('/'))).toBe('Main > Before')
    const asked = s.there.fetch('/held')
    await until(() => s.said().includes('held'))
    await s.need(s.save('/middleware/p.ts', marks('After', '', 'page'), s.key))
    expect(ranOf(await s.there.fetch('/'))).toBe('Main > After')
    expect(ranOf(await asked)).toBe('Main > Before')
  }, 60_000)

  test('CROMBOLO_COMPONENT_MIDDLEWARE off runs none, a broken one among them', async () => {
    const s = await middlewareSite({ config: { componentMiddleware: false } })
    const there = await s.browser(
      await s.workspace('Spring', {
        '/content-types/contentPage.tsx': 'export default () => <main>Theirs</main>\n',
      }),
    )
    const answer = await there.fetch('/')
    expect([answer.status, ranOf(answer)]).toEqual([200, null])
    expect(await answer.text()).toContain('Theirs')
  }, 60_000)
})
