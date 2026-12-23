/**
 * Story 767: a site's routes are kept under components/routes/. Loaded, checked and swapped with
 * the components: a change reaches the next request in one step, what cannot serve is refused
 * and the last good routes keep answering, and a caller's count carries over.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ok, route } from '@crombolo/common'
import { loadRoutes, ViewSnapshots } from '@crombolo/render'
import {
  checkComponents,
  createServer,
  type DeclaredRoute,
  loadConfig,
  type ServerBundle,
} from '@crombolo/server'
import { routeAsks } from '../packages/server/src/site-routes.ts'
import { siteDeclaring } from './support/bundles.ts'
import { resetPostgresSchema } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

function folder(files: Record<string, string> = {}, made?: string) {
  const root = made ?? mkdtempSync(join(process.cwd(), 'output', 'component-routes-'))
  dirs.push(root)
  if (!made) writeFileSync(join(root, 'package.json'), '{ "name": "site", "type": "module" }\n')
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...files })
  return root
}

const configOf = (root: string) => ({
  siteDir: root,
  schemaDir: join(root, 'schema'),
  componentsDir: join(root, 'components'),
  componentsCacheDir: join(root, '.cache', 'components'),
})

const module = (
  path: string,
  says: string,
  options = '',
) => `import { ok, route } from '@crombolo/common'

export const get = route('${path}', { GET: () => ok('${says}') }${options && `, ${options}`})
`

async function site(
  files: Record<string, string>,
  config: Record<string, unknown> = {},
  made?: string,
) {
  const root = folder(files, made)
  const h = await signedInServer({ config: { ...configOf(root), ...config } })
  open.push(h)
  const get = async (path: string, init?: RequestInit) => {
    const response = await h.server.fetch(new Request(`${ORIGIN}${path}`, init))
    return { status: response.status, body: await response.json().catch(() => undefined) }
  }
  const change = async (path: string, text: string | null) => {
    if (text === null) rmSync(join(root, path))
    else writeFiles(root, { [path]: text })
    await h.server.snapshots.refresh()
  }
  return { h, root, get, change }
}

describe('loading routes', () => {
  test('each named export of a module made by route() is one, in folders too', async () => {
    const root = folder({
      'components/routes/records.ts': `${module('/api/records', 'all')}
export const one = route('/api/records/:id', { GET: () => ok('one') })
export function dispose() {}
`,
      'components/routes/shop/orders.ts': module('/api/orders', 'orders'),
    })
    const { routes, problems } = await loadRoutes(join(root, 'components'))
    expect(problems).toEqual([])
    expect(routes.map(({ file, name, route: { path } }) => [file, name, path])).toEqual([
      ['components/routes/records.ts', 'get', '/api/records'],
      ['components/routes/records.ts', 'one', '/api/records/:id'],
      ['components/routes/shop/orders.ts', 'get', '/api/orders'],
    ])
  })

  test('ordinary code there, a default export and a bad name are refused, saying what to do', async () => {
    const root = folder({
      'components/routes/helpers.ts': 'export const format = (n: number) => String(n)\n',
      'components/routes/main.ts': `import { route } from '@crombolo/common'\nexport default route('/x', {})\n`,
      'components/routes/a.b.ts': module('/ab', 'x'),
      'components/routes/staff.ts': module('/staff', 'x', "{ audience: 'backoffice' }"),
      'components/routes/broken.ts': "throw new Error('no key')\n",
    })
    const { problems } = await loadRoutes(join(root, 'components'))
    expect(problems).toContain(
      'components/routes/helpers.ts: "format" is not a route. Every export of a module in components/routes/ is a route made with route(). Move anything else to components/shared/, and change what imports it.',
    )
    expect(problems.join('\n')).toContain('components/routes/main.ts: a route is exported by name')
    expect(problems.join('\n')).toContain('components/routes/a.b.ts: "a.b" may hold only')
    expect(problems.join('\n')).toContain("only an extension's route can be")
    expect(problems).toContain('components/routes/broken.ts did not load: no key')
  })

  test('a timer started as a module loads is warned of, with its line', async () => {
    const root = folder({
      'components/routes/a.ts': `setInterval(() => {}, 1e6).unref()\n${module('/a', 'a')}`,
    })
    const { warnings } = await loadRoutes(join(root, 'components'))
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toStartWith('components/routes/a.ts:1 starts')
    expect(warnings[0]).toContain('dispose()')
  })
})

describe('a tree tried before it is written', () => {
  test('is the generation it becomes, in any folder', async () => {
    const root = folder({
      'components/a-b.ts': 'export const a = 1\n',
      'components/a/z.ts': 'export const z = 1\n',
      'components/routes/a.ts': module('/a', 'a'),
    })
    const snapshots = new ViewSnapshots({
      sourceDir: join(root, 'components'),
      cacheDir: join(root, '.cache'),
    })
    const before = await snapshots.refresh()
    const text = module('/b', 'b')
    const tried = await snapshots.trial(
      new Map([
        ['routes/shop/b.ts', text],
        ['a/z.ts', null],
      ]),
      async (generation) => generation,
    )
    expect(tried.hash).not.toBe(before as string)
    expect(existsSync(join(root, 'components/routes/shop/b.ts'))).toBe(false)
    expect(snapshots.status().hash).toBe(before as string)
    writeFiles(root, { 'components/routes/shop/b.ts': text })
    rmSync(join(root, 'components/a/z.ts'))
    expect(await snapshots.refresh()).toBe(tried.hash)
  })
})

describe('a site with components/routes/', () => {
  test('answers at their paths, and a change, an addition and a removal reach the next request', async () => {
    const { get, change } = await site({ 'components/routes/a.ts': module('/api/a', 'first') })
    expect(await get('/api/a')).toEqual({ status: 200, body: 'first' })
    await change('components/routes/a.ts', module('/api/a', 'second'))
    expect((await get('/api/a')).body).toBe('second')
    await change('components/routes/b.ts', module('/api/b', 'b'))
    expect((await get('/api/b')).body).toBe('b')
    await change('components/routes/a.ts', null)
    expect((await get('/api/a')).status).toBe(404)
  })

  test('a change that cannot serve is not taken: the last good routes keep answering', async () => {
    const { get, change } = await site({ 'components/routes/a.ts': module('/api/a', 'first') })
    await change('components/routes/b.ts', module('/api/a', 'clash'))
    expect((await get('/api/a')).body).toBe('first')
    await change('components/routes/b.ts', 'export const nothing = 1\n')
    await change('components/routes/a.ts', module('/api/a', 'second'))
    expect((await get('/api/a')).body).toBe('first')
    await change('components/routes/b.ts', null)
    expect((await get('/api/a')).body).toBe('second')
  })

  test('does not start with one that cannot serve', async () => {
    const root = folder({ 'components/routes/a.ts': module('/umbraco/x', 'x') })
    await resetPostgresSchema()
    const refused = await createServer(loadConfig(configOf(root))).catch((error: Error) => error)
    expect(refused).toBeInstanceOf(Error)
    expect((refused as Error).message).toContain(
      'components/routes/a.ts: the route "/umbraco/x" is under',
    )
  })

  test('one that clashes with an extension’s is refused, and beside it both answer', async () => {
    const bundle = {
      id: 'visits',
      name: 'Visits',
      section: 'settings',
      capabilities: [],
      routes: [route('/visits/:id', { GET: () => ok('visit') })],
    } as unknown as ServerBundle
    const { get, change } = await site(
      { 'components/routes/a.ts': module('/visits/new', 'new') },
      { bundles: [bundle] },
      siteDeclaring('component-routes', {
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
    )
    expect((await get('/visits/new')).body).toBe('new')
    expect((await get('/visits/7')).body).toBe('visit')
    await change('components/routes/a.ts', module('/visits/:key', 'mine'))
    expect((await get('/visits/7')).body).toBe('visit')
    expect((await get('/visits/new')).body).toBe('new')
  })

  test('a caller’s count carries over a change to the code, and a new limit holds at once', async () => {
    const limited = (says: string, perMinute: number) =>
      module('/api/a', says, `{ rateLimit: { perMinute: ${perMinute}, by: 'caller' } }`)
    const { get, change } = await site({ 'components/routes/a.ts': limited('first', 2) })
    expect((await get('/api/a')).status).toBe(200)
    expect((await get('/api/a')).status).toBe(200)
    expect((await get('/api/a')).status).toBe(429)
    await change('components/routes/a.ts', limited('second', 2))
    expect((await get('/api/a')).status).toBe(429)
    await change('components/routes/a.ts', limited('third', 100))
    expect((await get('/api/a')).body).toBe('third')
  })

  test('a request being answered finishes on the code that took it', async () => {
    const { get, change } = await site({
      'components/routes/a.ts': `import { ok, route } from '@crombolo/common'

export const slow = route('/api/a', {
  GET: async () => {
    await Bun.sleep(400)
    return ok('first')
  },
})
`,
    })
    const taken = get('/api/a')
    await Bun.sleep(50)
    await change('components/routes/a.ts', module('/api/a', 'second'))
    expect((await get('/api/a')).body).toBe('second')
    expect((await taken).body).toBe('first')
  })

  test('dispose() is called as its generation is retired', async () => {
    const root = folder()
    const told = join(root, 'told.txt')
    const { change } = await site({
      'components/routes/a.ts': `${module('/api/a', 'a')}
import { writeFileSync } from 'node:fs'
export function dispose() { writeFileSync(${JSON.stringify(told)}, 'gone') }
`,
    })
    await change('components/routes/a.ts', module('/api/a', 'b'))
    expect(readFileSync(told, 'utf8')).toBe('gone')
  })
})

describe('components check', () => {
  test('names every problem a save would be refused for', async () => {
    const root = folder({
      'components/routes/a.ts': module('/api/:type/new', 'a'),
      'components/routes/b.ts': module('/api/records/:id', 'b'),
      'components/routes/c.ts': module('/shop/x', 'c'),
      'components/routes/helpers.ts': 'export const format = String\n',
    })
    const beside: DeclaredRoute[] = [
      { route: route('/shop/x', { GET: () => ok(1) }), owner: 'the bundle shop' },
    ]
    const { problems, routes } = await checkComponents({
      componentsDir: join(root, 'components'),
      siteDir: root,
      routesBeside: beside,
      backOfficePath: '/umbraco',
    })
    const said = problems.map(({ file, message }) => `${file}: ${message}`).join('\n')
    expect(said).toContain('components/routes/helpers.ts: "format" is not a route')
    expect(said).toContain('neither is more exact')
    expect(said).toContain('both claim the route "/shop/x"')
    expect(routes).toHaveLength(3)
  })

  test('a client module importing a route is refused', async () => {
    const root = folder({
      'components/routes/a.ts': module('/api/a', 'a'),
      'components/client/map.tsx': `'use client'
import { get } from '../routes/a.ts'
export default function Map() { return <button onClick={() => console.log(get)}>Map</button> }
`,
    })
    const { problems } = await checkComponents({
      componentsDir: join(root, 'components'),
      siteDir: root,
    })
    expect(problems).toContainEqual({
      file: 'components/client/map.tsx',
      message:
        'imports ../routes/a.ts, a route handler. Code that runs in the browser calls its address instead.',
    })
  })
})

describe('what a save asks about', () => {
  const entry = (path: string, options = {}, file = 'components/routes/a.ts', name = 'get') =>
    ({
      route: route(path, { GET: () => ok(1), POST: () => ok(1) }, options),
      owner: 'the site',
      file,
      name,
    }) as DeclaredRoute
  const none = new Map<string, { key: string; name: string }>()

  test('a protection newly turned off, and nothing already off', () => {
    const off = { csrf: false, rateLimit: false, cors: true } as const
    expect(routeAsks([], [entry('/hooks', off)], none)).toEqual([
      { address: '/hooks', says: 'takes posts from other sites' },
      { address: '/hooks', says: 'has no rate limit' },
      { address: '/hooks', says: 'answers other origins' },
    ])
    expect(routeAsks([entry('/hooks', off)], [entry('/hooks', off)], none)).toEqual([])
    // Moved to another address, it is asked of there.
    expect(routeAsks([entry('/hooks', off)], [entry('/moved', off)], none)).toHaveLength(3)
  })

  test('members taken away, at the address or by the same export', () => {
    const members = entry('/a', { members: true })
    const says = 'may be called by anyone'
    expect(routeAsks([members], [entry('/a')], none)).toEqual([{ address: '/a', says }])
    expect(routeAsks([members], [entry('/b')], none)).toEqual([{ address: '/b', says }])
    expect(routeAsks([members], [entry('/a', { members: { groups: ['x'] } })], none)).toEqual([])
    expect(routeAsks([], [entry('/a')], none)).toEqual([])
  })

  test('the pages newly hidden, a few by name', () => {
    const pages = new Map(
      ['/news', '/news/a', '/news/b', '/news/c', '/news/d', '/about'].map((url) => [
        url,
        { key: url, name: url.split('/').pop() as string },
      ]),
    )
    expect(routeAsks([], [entry('/about')], pages)).toEqual([
      { address: '/about', says: 'hides the page about' },
    ])
    expect(routeAsks([], [entry('/news/:rest*')], pages)[0]?.says).toBe(
      'hides the pages news, a, b and 2 more',
    )
    expect(routeAsks([entry('/about')], [entry('/about')], pages)).toEqual([])
  })
})
