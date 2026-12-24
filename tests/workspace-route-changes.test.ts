/**
 * Story 769: a workspace's Routes row and what it saves, its routes following Main's, and what
 * a merge does to the addresses the site answers: said, asked about, refused, and served.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ok, route } from '@crombolo/common'
import { WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import type { ServerBundle } from '@crombolo/server'
import {
  addressesLost,
  filesCalling,
  lostWords,
  routeChanges,
} from '../packages/server/src/route-changes.ts'
import type { DeclaredRoute } from '../packages/server/src/routes.ts'
import { siteDeclaring } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import { ORIGIN, signInAsGroup } from './support/harness.ts'
import {
  closeSites,
  ROUTES,
  type RoutesSite,
  routesSite,
  WORKSPACES,
} from './support/workspace-routes.ts'

afterEach(closeSites)

const HELLO = '/routes/hello.ts'
const HELLO_PATH = 'components/routes/hello.ts'
const answering = (path: string, by: string, more = '') =>
  `import { ok, route } from '@crombolo/crombolo/routes'

export const only = route('${path}', { GET: () => ok({ by: '${by}' }), POST: () => ok({}) }${more})
`
const HELLO_ONLY = answering('/api/hello', 'spring')

interface Listed {
  modules: Array<{ path: string; routes: Array<{ address: string }> }>
  addresses: Array<{ address: string }>
  editable: boolean
  foldersEditable: boolean
  readOnlyBecause: string | null
}

const list = async (s: RoutesSite, key?: string) =>
  (await (await s.need(s.send('GET', ROUTES, undefined, key))).json()) as Listed
const addresses = (listed: Listed) => listed.addresses.map((a) => a.address)
const live = async (s: RoutesSite, path: string) => {
  const response = await s.h.server.fetch(new Request(`${ORIGIN}${path}`))
  return response.status === 200
    ? ((await response.json()) as { by: string }).by
    : `${response.status}`
}
const read = (s: RoutesSite, path: string) => readFileSync(join(s.root, path), 'utf8')
const merge = async (s: RoutesSite, key: string, accept: string[] = []) => {
  const response = await s.send('POST', `${WORKSPACES}/${key}/publish`, { accept })
  return { status: response.status, says: await response.text() }
}
interface Diffed {
  routes: Array<Record<string, unknown> & { address: string }>
  files: Array<{ path: string }>
}
const diff = async (s: RoutesSite, key: string) =>
  (await (await s.need(s.send('GET', `${WORKSPACES}/${key}/diff`))).json()) as Diffed

const declared = (path: string, options = {}): DeclaredRoute =>
  ({
    route: route(path, { GET: () => ok({}), POST: () => ok({}) }, options),
    owner: 'site',
    file: 'components/routes/a.ts',
  }) as never

describe('what a merge does to addresses', () => {
  test('the files that may still call one are those holding its address, or its start', () => {
    const files = new Map([
      ['components/records-list.tsx', "fetch('/api/records/' + species)"],
      ['scripts/site.js', "fetch('/api/records')"],
      ['components/other.tsx', "fetch('/api/records-old/x') + '/v2/api/recordset'"],
    ])
    expect(filesCalling(files, '/api/records/:species')).toEqual(['components/records-list.tsx'])
    expect(filesCalling(files, '/api/records')).toEqual(['scripts/site.js'])
    expect(filesCalling(files, '/:anything')).toEqual([])
  })

  test('one another route answers is not lost, whatever its parameter is called', () => {
    const before = [declared('/a/:id'), declared('/b/one'), declared('/c')]
    expect(addressesLost(before, [declared('/a/:slug'), declared('/b/:any')], [])).toEqual(['/c'])
    expect(addressesLost(before, [], [declared('/c')])).toEqual(['/a/:id', '/b/one'])
  })

  test('added, taken away, and changed with what it turns off; its code alone says nothing', () => {
    const changes = routeChanges(
      [declared('/same'), declared('/gone'), declared('/hook')],
      [declared('/same'), declared('/new'), declared('/hook', { csrf: false })],
      [],
      new Map([['components/list.tsx', '"/gone"']]),
    )
    expect(changes.map((c) => [c.address, c.change])).toEqual([
      ['/gone', 'removed'],
      ['/hook', 'changed'],
      ['/new', 'added'],
    ])
    expect(changes[0]).toMatchObject({
      files: ['components/list.tsx'],
      accept: 'route-removed:/gone',
    })
    expect(changes[1]).toMatchObject({
      off: ['Takes posts from other sites'],
      says: ['takes posts from other sites'],
    })
  })

  test('one members alone could call, opened to anyone', () => {
    const [change] = routeChanges(
      [declared('/a', { members: true })],
      [declared('/a')],
      [],
      new Map(),
    )
    expect(change).toMatchObject({
      change: 'changed',
      off: ['May be called by anyone'],
      says: ['may be called by anyone'],
    })
    expect(change?.was).toBeDefined()
  })

  test('in words', () => {
    expect(lostWords('/a', [])).toBe('Nothing will answer /a.')
    expect(lostWords('/a', ['components/x/list.tsx', 'scripts/b.js'])).toBe(
      'Nothing will answer /a. list.tsx and b.js may still call it.',
    )
  })
})

describe(`a workspace's Routes row (${dialectUnderTest}, story 769)`, () => {
  test('lists its own routes; made, saved, renamed and deleted there, Main untouched', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring')
    expect(addresses(await list(s, key)).sort()).toEqual(['/api/gone', '/api/hello'])
    await s.need(s.save(HELLO, HELLO_ONLY, key))
    await s.need(s.save('/routes/extra.ts', answering('/api/extra', 'spring'), key))
    const listed = await list(s, key)
    expect(listed).toMatchObject({ editable: true, foldersEditable: false, readOnlyBecause: null })
    expect(addresses(listed).sort()).toEqual(['/api/extra', '/api/hello'])
    expect(listed.modules.map((m) => m.path).sort()).toEqual(['extra.ts', 'hello.ts'])
    const text = await s.need(s.send('GET', `${ROUTES}?module=hello.ts`, undefined, key))
    expect(((await text.json()) as { content: string }).content).toBe(HELLO_ONLY)
    expect((await s.send('GET', `${ROUTES}?module=extra.ts`)).status).toBe(404)

    await s.need(s.send('PUT', `${s.file('/routes/extra.ts')}/rename`, { name: 'more.ts' }, key))
    expect((await list(s, key)).modules.map((m) => m.path).sort()).toEqual(['hello.ts', 'more.ts'])
    await s.need(s.send('DELETE', s.file('/routes/more.ts'), undefined, key))
    expect(addresses(await list(s, key))).toEqual(['/api/hello'])

    expect(addresses(await list(s)).sort()).toEqual(['/api/gone', '/api/hello'])
    expect(existsSync(join(s.root, 'components/routes/more.ts'))).toBe(false)
    expect(await live(s, '/api/gone')).toBe('main')
  }, 60_000)

  test('a save that would not serve is refused, naming the route, and nothing kept', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring')
    const clash = await s.save('/routes/twice.ts', answering('/api/hello', 'x'), key)
    expect(clash.status).toBe(400)
    expect(await clash.text()).toContain('/api/hello')
    const broken = await s.save('/routes/bad.ts', "throw new Error('no')\n", key)
    expect(broken.status).toBe(400)
    expect((await list(s, key)).modules.map((m) => m.path)).toEqual(['hello.ts'])

    const check = async (path: string, content: string) =>
      (await (await s.need(s.send('POST', `${ROUTES}/check`, { path, content }, key))).json()) as {
        problems: string[]
        asks: unknown[]
      }
    expect((await check('twice.ts', answering('/api/hello', 'x'))).problems.join()).toContain(
      '/api/hello',
    )
    expect(await check('hook.ts', answering('/api/hook', 'x', ', { csrf: false }'))).toEqual({
      problems: [],
      asks: [{ address: '/api/hook', says: 'takes posts from other sites' }],
    })
  }, 60_000)

  test('deleting one says what nothing would answer and what may call it', async () => {
    const s = await routesSite({
      files: { 'components/list.tsx': "export default () => <a href='/api/gone'>x</a>\n" },
    })
    const key = await s.workspace('Spring', { [HELLO]: HELLO_ONLY })
    const leaving = async (path: string, workspace?: string) =>
      (
        (await (
          await s.need(s.send('GET', `${ROUTES}?leaving=${path}`, undefined, workspace))
        ).json()) as { leaving: unknown }
      ).leaving
    expect(await leaving('hello.ts')).toEqual([
      { address: '/api/gone', files: ['components/list.tsx'] },
      { address: '/api/hello', files: [] },
    ])
    expect(await leaving('hello.ts', key)).toEqual([{ address: '/api/hello', files: [] }])
  }, 60_000)

  test('never without Code', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring')
    const writer = await signInAsGroup(s.h, 'writer')
    expect((await s.send('GET', ROUTES, undefined, key, writer)).status).toBe(403)
    const body = { path: 'x.ts', content: HELLO_ONLY }
    expect((await s.send('POST', `${ROUTES}/check`, body, key, writer)).status).toBe(403)
    expect((await s.save(HELLO, HELLO_ONLY, key, writer)).ok).toBe(false)
    await writer.db.close().catch(() => {})
  }, 60_000)
})

describe(`a workspace's routes as files (${dialectUnderTest}, story 769)`, () => {
  test('one it did not change follows Main’s; one it did keeps its own, changed in Main', async () => {
    const s = await routesSite({ files: { 'components/routes/b.ts': answering('/api/b', 'main') } })
    const key = await s.workspace('Spring', { [HELLO]: HELLO_ONLY })
    const there = await s.browser(key)
    const by = async (path: string) =>
      ((await (await there.fetch(path)).json()) as { by: string }).by
    expect(await by('/api/b')).toBe('main')
    await s.need(s.save('/routes/b.ts', answering('/api/b', 'main again')))
    await s.need(s.save(HELLO, answering('/api/hello', 'main again')))
    expect(await by('/api/b')).toBe('main again')
    expect(await by('/api/hello')).toBe('spring')

    const at = `${WORKSPACES}/${key}/changes`
    const marks = await (await s.need(s.send('GET', `${WORKSPACES}/${key}/marks`))).text()
    expect(marks).toContain('hello.ts')
    expect(marks).not.toContain('routes/b.ts')
    const compared = await s.need(
      s.send('GET', `${at}/diff?path=${encodeURIComponent(HELLO_PATH)}`),
    )
    expect(await compared.text()).toContain('main again')
    expect((await merge(s, key)).says).toContain('was changed in both the workspace and Main')

    // Undone, it is Main's again.
    await s.need(s.send('DELETE', at, { path: HELLO_PATH }))
    expect(await by('/api/hello')).toBe('main again')
  }, 90_000)

  test('one opened before it held routes has Main’s, from its first request', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring', {
      '/content-types/contentPage.tsx': 'export default () => <main>Spring</main>\n',
    })
    // As one opened by 0.109.0: no copy of a route.
    await s.db.q.deleteFrom('workspace_file').where('path', '=', HELLO_PATH).execute()
    const there = await s.browser(key)
    expect(await (await there.fetch('/api/hello')).json()).toMatchObject({ by: 'main' })
  }, 60_000)

  test('Update from Main and a copy to another workspace carry one', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring', { [HELLO]: HELLO_ONLY })
    const other = await s.workspace('Summer')
    await s.need(
      s.send('POST', `${WORKSPACES}/${key}/changes/copy`, {
        to: other,
        path: HELLO_PATH,
        confirm: true,
      }),
    )
    const summer = await s.browser(other)
    expect(await (await summer.fetch('/api/hello')).json()).toEqual({ by: 'spring' })

    await s.need(s.save(HELLO, answering('/api/hello', 'main again')))
    await s.need(
      s.send('POST', `${WORKSPACES}/${key}/files/resolve`, { path: HELLO_PATH, side: 'theirs' }),
    )
    const spring = await s.browser(key)
    expect(await (await spring.fetch('/api/hello')).json()).toEqual({ by: 'main again' })
  }, 90_000)
})

describe(`merging a workspace's routes (${dialectUnderTest}, story 769)`, () => {
  test('is said first, and answers at once on the live site', async () => {
    const s = await routesSite()
    const hook = answering('/api/hook', 'spring', ', { csrf: false }')
    const key = await s.workspace('Spring', { '/routes/hook.ts': hook })
    expect((await diff(s, key)).routes).toEqual([
      {
        address: '/api/hook',
        change: 'added',
        methods: ['GET', 'POST'],
        callers: 'Anyone',
        off: ['Takes posts from other sites'],
        says: ['takes posts from other sites'],
        files: [],
      },
    ])
    expect(await live(s, '/api/hook')).toBe('404')
    expect((await merge(s, key)).status).toBe(200)
    expect(await live(s, '/api/hook')).toBe('spring')
    expect(read(s, 'components/routes/hook.ts')).toBe(hook)
  }, 60_000)

  test('one that takes an address away stops, naming the files, until it is accepted', async () => {
    const s = await routesSite({
      files: { 'components/list.tsx': "export default () => <a href='/api/gone'>x</a>\n" },
    })
    const before = read(s, HELLO_PATH)
    const key = await s.workspace('Spring', { [HELLO]: HELLO_ONLY })
    expect((await diff(s, key)).routes[0]).toMatchObject({
      address: '/api/gone',
      change: 'removed',
      files: ['components/list.tsx'],
    })
    const stopped = await merge(s, key)
    expect(stopped.status).toBe(409)
    expect(stopped.says).toContain('Nothing will answer /api/gone. list.tsx may still call it.')
    expect(read(s, HELLO_PATH)).toBe(before)
    expect(await live(s, '/api/gone')).toBe('main')
    expect((await merge(s, key, ['route-removed:/api/gone'])).status).toBe(200)
    expect(await live(s, '/api/gone')).toBe('404')
    expect(await live(s, '/api/hello')).toBe('spring')
  }, 60_000)

  test('a module deleted costs its addresses, accepted by their kind alone', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring')
    await s.need(s.send('DELETE', s.file(HELLO), undefined, key))
    const stopped = await merge(s, key)
    expect(stopped.status).toBe(409)
    expect(stopped.says).not.toContain('file-removed')
    expect((await merge(s, key, ['route-removed'])).status).toBe(200)
    expect(existsSync(join(s.root, HELLO_PATH))).toBe(false)
    expect(await live(s, '/api/hello')).toBe('404')
  }, 60_000)

  test('is refused, nothing written, where it would clash with a route Main gained', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring', {
      '/routes/one.ts': answering('/api/new', 'spring'),
      '/routes/other.ts': answering('/api/other', 'spring'),
    })
    await s.need(s.save('/routes/two.ts', answering('/api/new', 'main')))
    const refused = await merge(s, key)
    expect(refused.status).toBe(409)
    expect(refused.says).toContain('/api/new')
    for (const file of ['one.ts', 'other.ts'])
      expect(existsSync(join(s.root, 'components/routes', file))).toBe(false)
    expect(await live(s, '/api/new')).toBe('main')
    expect(await live(s, '/api/other')).toBe('404')
  }, 60_000)

  test('is refused where it would clash with an extension’s, whose route is Main’s there', async () => {
    const bundle = {
      id: 'visits',
      name: 'Visits',
      section: 'settings',
      capabilities: [],
      routes: [route('/visits/:id', { GET: () => ok({ by: 'visits' }) })],
    } as unknown as ServerBundle
    const s = await routesSite({
      made: siteDeclaring('workspace-routes', {
        '@acme/visits': {
          json: {
            crombolo: {
              id: 'visits',
              name: 'Visits',
              server: 'visits',
              permissions: { 'routes.public': 'Answers visits' },
            },
          },
        },
      }),
      config: { bundles: [bundle] },
    })
    const key = await s.workspace('Spring', { '/routes/new.ts': answering('/api/new', 'spring') })
    const there = await s.browser(key)
    expect(await (await there.fetch('/visits/7')).json()).toEqual({ by: 'visits' })
    const clash = answering('/visits/:key', 'spring')
    expect((await s.save('/routes/new.ts', clash, key)).status).toBe(400)
    // As one saved before the extension came.
    const held = await new WorkspaceRepository(s.db).byKey(key)
    await new WorkspaceFileRepository(s.db).write(
      held?.id as number,
      'components/routes/new.ts',
      clash,
    )
    const refused = await merge(s, key)
    expect(refused.status).toBe(409)
    expect(refused.says).toContain('/visits/:')
    expect(existsSync(join(s.root, 'components/routes/new.ts'))).toBe(false)
    expect(await live(s, '/visits/7')).toBe('visits')
  }, 60_000)

  test('is refused where Main’s routes would not load', async () => {
    const s = await routesSite({ files: { 'components/words.ts': "export const word = 'a'\n" } })
    const uses = `import { ok, route } from '@crombolo/crombolo/routes'
import { word } from '../words.ts'

export const words = route('/api/words', { GET: () => ok({ by: word }) })
`
    const key = await s.workspace('Spring', { '/routes/words.ts': uses })
    await s.need(s.save('/words.ts', "export const other = 'a'\n"))
    const refused = await merge(s, key)
    expect(refused.status).toBe(409)
    expect(refused.says).toContain('routes/words.ts')
    expect(existsSync(join(s.root, 'components/routes/words.ts'))).toBe(false)
  }, 60_000)

  test('needs Code', async () => {
    const s = await routesSite()
    const key = await s.workspace('Spring', { '/routes/new.ts': answering('/api/new', 'spring') })
    await s.need(s.send('PATCH', `${WORKSPACES}/${key}`, { visibility: 'editors' }))
    const editor = await signInAsGroup(s.h, 'editor')
    const refused = await s.send('POST', `${WORKSPACES}/${key}/publish`, {}, undefined, editor)
    expect(refused.ok).toBe(false)
    expect(await live(s, '/api/new')).toBe('404')
    await editor.db.close().catch(() => {})
  }, 60_000)
})
