/**
 * Story 768: a site whose config lists routes is refused at start, `crombolo upgrade check` says
 * where each goes or why it is left, and `--fix` moves them with the code only they use.
 */
import { afterAll, afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { codeTokens, listsRoutes, routesBeforeIn } from '@crombolo/core'
import {
  buildAhead,
  createServer,
  describeBootFailure,
  loadConfig,
  loadSiteConfig,
  RoutesBeforeError,
  routesBefore,
  type ServerHandle,
} from '@crombolo/server'
import type { ChangeBundle } from '@crombolo/transfer'
import { readModule } from '../packages/cli/src/support/upgrade-routes/module.ts'
import { applyRoutes, planRoutes } from '../packages/cli/src/support/upgrade-routes/plan.ts'
import { packChange, unpackChange } from '../packages/server/src/remote-changes.ts'
import { componentRoutes } from './support/component-routes.ts'
import { dialectUnderTest, resetPostgresSchema } from './support/db.ts'
import { bootServer, ORIGIN } from './support/harness.ts'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { writeFiles } from './support/schema-files.ts'

const made: string[] = []
const servers: ServerHandle[] = []
afterEach(async () => {
  while (servers.length > 0) await servers.pop()?.close()
})
afterAll(() => {
  while (made.length > 0) rmSync(made.pop() as string, { recursive: true, force: true })
})

const CONFIG = `import { defineConfig } from '@crombolo/crombolo'
import { fromRouteModule, ok, route } from '@crombolo/crombolo/routes'
import { prices } from './components/shared/prices.ts'
import * as feed from './src/feed.ts'
import { greeting } from './src/lib/greeting.ts'
import { bySpecies, observations } from './src/records.ts'
import { hours } from './src/routes/hours.ts'
import shopRoutes from './src/routes/shop.ts'

// Stripe posts here.
const webhook = route(
  '/hooks/stripe',
  { POST: async (request) => ok({ got: await request.text() }) },
  { csrf: false },
)

export default defineConfig({
  siteName: 'Old routes',
  // The site's own endpoints.
  routes: [
    bySpecies,
    observations, // a member's own
    hours,
    ...shopRoutes,
    fromRouteModule('/api/feed', feed),
    webhook,
    // Says hello.
    route<never, never>(
      '/api/hello/:name',
      {
        GET: (_request, { params }) => ok({ hello: \`\${greeting(params.name ?? '')}
      and more\` }),
      },
      { rateLimit: false },
    ),
    route('/api/hello', { GET: () => ok({ hello: 'nobody', prices }) }),
  ],
  routeTimeoutMs: 5000,
})
`
const FILES = {
  'crombolo.config.ts': CONFIG,
  'components/shared/prices.ts': 'export const prices = { bread: 3 }\n',
  'src/feed.ts': `export const rateLimit = { perMinute: 1000 }
export const GET = async (_request: Request, { params }: { params: Promise<object> }) =>
  Response.json({ feed: Object.keys(await params) })
`,
  'src/lib/greeting.ts': `import type { Name } from '../types.ts'

export const greeting = (name: Name) => \`Hello \${name}\`
`,
  'src/types.ts': 'export type Name = string\n',
  'src/lib/db.ts': "export const birds = ['wren', 'robin']\n",
  // It exports something besides, so it is passed on by a module of its own.
  'src/records.ts': `import { ok, route } from '@crombolo/crombolo/routes'
import { birds } from './lib/db.ts'

export const count = () => birds.length

export const bySpecies = route('/api/records/:species', {
  GET: (_request, { params }) => ok({ bird: birds[Number(params.species)], of: count() }),
})

export const observations = route(
  '/api/records',
  { GET: () => ok(birds), POST: () => ok('added') },
  { members: true },
)
`,
  'src/routes/hours.ts': `import { ok, route } from '@crombolo/crombolo/routes'

export const hours = route('/api/hours', { GET: () => ok({ open: '07:00' }) })
`,
  // A list of its own, with one written in it, one a constant and one from another file.
  'src/routes/shop.ts': `import { Outcome, ok, route } from '@crombolo/crombolo/routes'
import { stock } from './stock.ts'

const cart = route('/api/shop/cart', { GET: () => ok({ cart: [] }) })

export default [
  cart,
  // Gone for good.
  route('/api/shop/old', { GET: () => Outcome.gone('It has closed.') }),
  stock,
]
`,
  'src/routes/stock.ts': `import { ok, route } from '@crombolo/crombolo/routes'
import { birds } from '../lib/db.ts'

export const stock = route('/api/shop/stock/:rest*', { GET: () => ok(birds) }, { cors: true })
`,
}

function site(files: Record<string, string>): LocalSite {
  const one = localSite('upgrade-routes')
  made.push(one.dir)
  writeFiles(one.dir, { 'package.json': '{ "name": "old", "type": "module" }\n', ...files })
  return one
}

/** The site's config as its file has it, as a command run there reads it. */
async function configOf(one: LocalSite) {
  const { default: own } = await import(join(one.dir, 'crombolo.config.ts'))
  return loadConfig({ ...one.config, ...own }, one.dir)
}

const planOf = async (one: LocalSite) => planRoutes(await configOf(one))

/** Every file of the site's code, by its path. */
const tree = ({ dir }: LocalSite): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => join(entry.parentPath, entry.name).slice(dir.length + 1))
      .filter((path) => /^(?:src|components|jobs|lib|package|crombolo)/.test(path))
      .sort()
      .map((path) => [path, readFileSync(join(dir, path), 'utf8')]),
  )

const list = (routes: string, more = '') =>
  `import { ok, route } from '@crombolo/crombolo/routes'\n${more}\nexport default {\n  routes: ${routes},\n}\n`
const ONE = `route('/api/one', { GET: () => ok(1) })`
const FILE_ONE = `import { ok, route } from '@crombolo/crombolo/routes'\n`

describe('what each route becomes', () => {
  test('upgrade check names each file, and changes nothing', () => {
    const one = site(FILES)
    const before = tree(one)
    const run = cli(one, ['upgrade', 'check'])
    expect(run.code, run.err + run.out).toBe(0)
    for (const line of [
      'route    /api/records/:species: components/routes/records.ts, as bySpecies',
      'route    /api/hours: components/routes/hours.ts, as hours',
      'route    /api/shop/old: components/routes/shop.ts, as old',
      'route    /hooks/stripe: components/routes/hooks/stripe.ts, as webhook',
      'route    /api/hello/:name: components/routes/hello.ts, as helloByName',
      'file     src/records.ts: components/shared/records.ts',
      'file     src/lib/db.ts: components/shared/lib/db.ts',
      'crombolo upgrade check --fix',
    ])
      expect(run.out).toContain(line)
    expect(tree(one)).toEqual(before)
    const { routes, blocking } = JSON.parse(cli(one, ['upgrade', 'check', '-o', 'json']).out) as {
      routes: Awaited<ReturnType<typeof planRoutes>>
      blocking: boolean
    }
    expect(blocking).toBe(false)
    expect(routes.left).toEqual([])
    expect(routes.moves).toHaveLength(10)
  }, 90_000)

  test('--fix moves them all, with what they use, and takes the list out of the config', () => {
    const one = site(FILES)
    const run = cli(one, ['upgrade', 'check', '--fix'])
    expect(run.code, run.err + run.out).toBe(0)
    expect(run.out).toContain('route    /api/hours moved: components/routes/hours.ts, as hours')
    const after = tree(one)
    expect(Object.keys(after)).toEqual([
      'components/routes/feed.ts',
      'components/routes/hello.ts',
      'components/routes/hooks/stripe.ts',
      'components/routes/hours.ts',
      'components/routes/records.ts',
      'components/routes/shop.ts',
      'components/routes/stock.ts',
      'components/shared/feed.ts',
      'components/shared/lib/db.ts',
      'components/shared/lib/greeting.ts',
      'components/shared/prices.ts',
      'components/shared/records.ts',
      'components/shared/types.ts',
      'crombolo.config.ts',
      'package.json',
    ])
    expect(existsSync(join(one.dir, 'src'))).toBe(false)
    expect(after['crombolo.config.ts']).toBe(`import { defineConfig } from '@crombolo/crombolo'

export default defineConfig({
  siteName: 'Old routes',
  routeTimeoutMs: 5000,
})
`)
    expect(after['components/routes/records.ts']).toBe(
      "export { bySpecies, observations } from '../shared/records.ts'\n",
    )
    expect(after['components/routes/hours.ts']).toBe(FILES['src/routes/hours.ts'])
    expect(after['components/shared/records.ts']).toBe(FILES['src/records.ts'])
    expect(after['components/routes/feed.ts']).toBe(
      `import { fromRouteModule } from '@crombolo/crombolo/routes'
import * as feed from '../shared/feed.ts'

export const feedRoute = fromRouteModule('/api/feed', feed)
`,
    )
    expect(
      after['components/routes/hooks/stripe.ts'],
    ).toBe(`import { ok, route } from '@crombolo/crombolo/routes'

// Stripe posts here.
export const webhook = route(
  '/hooks/stripe',
  { POST: async (request) => ok({ got: await request.text() }) },
  { csrf: false },
)
`)
    expect(
      after['components/routes/hello.ts'],
    ).toBe(`import { ok, route } from '@crombolo/crombolo/routes'
import { prices } from '../shared/prices.ts'
import { greeting } from '../shared/lib/greeting.ts'

// Says hello.
export const helloByName = route<never, never>(
  '/api/hello/:name',
  {
    GET: (_request, { params }) => ok({ hello: \`\${greeting(params.name ?? '')}
      and more\` }),
  },
  { rateLimit: false },
)

export const hello = route('/api/hello', { GET: () => ok({ hello: 'nobody', prices }) })
`)
    expect(
      after['components/routes/shop.ts'],
    ).toBe(`import { Outcome, ok, route } from '@crombolo/crombolo/routes'

export const cart = route('/api/shop/cart', { GET: () => ok({ cart: [] }) })

// Gone for good.
export const old = route('/api/shop/old', { GET: () => Outcome.gone('It has closed.') })
`)
    expect(after['components/routes/stock.ts']).toContain("from '../shared/lib/db.ts'")
    // Run again, there is nothing left to say.
    const again = cli(one, ['upgrade', 'check', '--fix'])
    expect(again.code).toBe(0)
    expect(again.out).not.toContain('components/routes/')
    expect(tree(one)).toEqual(after)
  }, 120_000)

  test('a moved route answers as it did', async () => {
    const one = site(FILES)
    const config = await configOf(one)
    const listed = routesBefore(config) as never
    const base = { siteDir: one.dir, schemaDir: one.config.schemaDir, routeTimeoutMs: 5000 }
    const answers = async (componentsDir: string) => {
      const server = await bootServer({ config: { ...base, componentsDir } })
      servers.push(server)
      const out: unknown[] = []
      for (const [method, path, headers] of [
        ['GET', '/api/records/1'],
        ['GET', '/api/records'],
        ['POST', '/api/records'],
        ['GET', '/api/hours'],
        ['HEAD', '/api/hours'],
        ['OPTIONS', '/api/records'],
        ['DELETE', '/api/hours'],
        ['GET', '/api/shop/cart'],
        ['GET', '/api/shop/old'],
        ['GET', '/api/shop/stock/a/b'],
        ['GET', '/api/feed'],
        ['POST', '/hooks/stripe', { origin: 'https://stripe.test' }],
        ['GET', '/api/hello/Ada'],
        ['GET', '/api/hello'],
      ] as Array<[string, string, Record<string, string>?]>) {
        const answer = await server.fetch(
          new Request(`${ORIGIN}${path}`, {
            method,
            headers: headers ?? {},
            ...(method === 'POST' ? { body: 'x' } : {}),
          }),
        )
        const kept = ['content-type', 'cache-control', 'allow', 'location'].map((name) =>
          answer.headers.get(name),
        )
        out.push([method, path, answer.status, kept, await answer.text()])
      }
      return out
    }
    const was = await answers(
      componentRoutes(listed, join(one.dir, 'output-before', 'components')).componentsDir,
    )
    expect(was.map((one) => (one as [string, string, number])[2])).toEqual([
      200, 401, 401, 200, 200, 204, 405, 200, 410, 200, 200, 200, 200, 200,
    ])
    expect(applyRoutes(config, await planRoutes(config))).toBe(true)
    expect(await answers(one.config.componentsDir)).toEqual(was)
  }, 60_000)

  test('an empty list stops nothing, and is taken out', async () => {
    const one = site({ 'crombolo.config.ts': 'export default {\n  routes: [],\n  port: 1,\n}\n' })
    const config = await configOf(one)
    const plan = await planRoutes(config)
    expect(plan).toMatchObject({ listed: true, moves: [], left: [] })
    expect(applyRoutes(config, plan)).toBe(true)
    expect(tree(one)['crombolo.config.ts']).toBe('export default {\n  port: 1,\n}\n')
    await resetPostgresSchema()
    const server = await createServer(config)
    servers.push(server)
  }, 30_000)

  test('a site with none is untouched', async () => {
    const one = site({ 'components/routes/one.ts': `${FILE_ONE}export const one = ${ONE}\n` })
    const before = tree(one)
    const plan = await planOf(one)
    expect(plan).toMatchObject({ listed: false, moves: [], left: [], problems: [] })
    expect(applyRoutes(one.config, plan)).toBe(false)
    expect(tree(one)).toEqual(before)
  }, 30_000)

  test('a constant of the config, and a list beside others on one line', async () => {
    const one = site({
      'crombolo.config.ts': `${FILE_ONE}
const one = ${ONE}

export default { routes: [one], port: 1 }
`,
    })
    const config = await configOf(one)
    applyRoutes(config, await planRoutes(config))
    const after = tree(one)
    expect(after['components/routes/one.ts']).toBe(`${FILE_ONE}\nexport const one = ${ONE}\n`)
    expect(after['crombolo.config.ts']).toBe('export default { port: 1 }\n')
  }, 30_000)

  test('lists named in the config, a file that only lists, a package.json path and a type import', async () => {
    const one = site({
      'package.json': '{ "name": "old", "type": "module", "imports": { "#lib/*": "./lib/*" } }\n',
      'crombolo.config.ts': `import { all } from './src/index.ts'

const routes = [...all]

export default { port: 1, routes }
`,
      'src/index.ts': `import { a } from './a.ts'
import { b } from './b.ts'

export const all = [a, ...b]
`,
      'src/a.ts': `${FILE_ONE}import { n } from '#lib/n.ts'\n\nexport const a = route('/a', { GET: () => ok(n) })\n`,
      'src/b.ts': `${FILE_ONE}\nexport const b = [\n  route('/b', { GET: () => ok(2) }),\n  route('/b/:id', { GET: () => ok(3) }),\n]\n`,
      'lib/n.ts': 'export const n = 1\n\nexport type N = number\n',
      'components/n.tsx':
        "import type { N } from '../lib/n.ts'\n\nexport const N1 = ({ n }: { n: N }) => <b>{n}</b>\n",
    })
    const config = await configOf(one)
    const plan = await planRoutes(config)
    expect(plan.left).toEqual([])
    expect(plan.rewritten).toEqual(['components/n.tsx'])
    applyRoutes(config, plan)
    const after = tree(one)
    expect(after['crombolo.config.ts']).toBe('export default { port: 1 }\n')
    expect(Object.keys(after).filter((path) => path.startsWith('src/'))).toEqual([])
    expect(after['components/routes/a.ts']).toContain("from '../shared/lib/n.ts'")
    expect(after['components/routes/b.ts']).toBe(
      `${FILE_ONE}\nexport const b2 = route('/b', { GET: () => ok(2) })\n\nexport const bById = route('/b/:id', { GET: () => ok(3) })\n`.replace(
        'b2',
        'bRoute',
      ),
    )
    expect(after['components/n.tsx']).toContain("from './shared/lib/n.ts'")
  }, 60_000)
})

describe('a route that is left', () => {
  const cases: Array<
    [why: string, files: Record<string, string>, left: Record<string, string>, moves?: string[]]
  > = [
    [
      'its handler reads what the config declares',
      {
        'crombolo.config.ts': list(
          `[route('/api/two', { GET: () => ok(limit) }), ${ONE}]`,
          'const limit = 2\n',
        ),
      },
      { '/api/two': 'it reads `limit`, which crombolo.config.ts declares' },
      ['/api/one'],
    ],
    [
      'the config exports it, for whatever imports it there',
      { 'crombolo.config.ts': list('[one]', `export const one = ${ONE}\n`) },
      { '/api/one': 'crombolo.config.ts uses `one` for more than its routes' },
    ],
    [
      'it needs a file a job uses too',
      {
        'crombolo.config.ts': list(
          `[two, ${ONE}]`,
          "import * as nightly from './jobs/nightly.ts'\nimport { two } from './src/two.ts'\n",
        ).replace('export default {', 'export default {\n  jobs: { nightly },'),
        'src/two.ts': `${FILE_ONE}import { db } from './db.ts'\nexport const two = route('/api/two', { GET: () => ok(db) })\n`,
        'src/db.ts': 'export const db = 1\n',
        'jobs/nightly.ts':
          "import { db } from '../src/db.ts'\nexport const run = async () => void db\n",
      },
      { '/api/two': 'it needs src/db.ts, which jobs/nightly.ts uses too' },
      ['/api/one'],
    ],
    [
      'the config uses its file for something else',
      {
        'crombolo.config.ts': list('[two]', "import { name, two } from './src/two.ts'\n").replace(
          'export default {',
          'export default {\n  siteName: name,',
        ),
        'src/two.ts': `${FILE_ONE}export const name = 'x'\nexport const two = route('/api/two', { GET: () => ok(1) })\n`,
      },
      { '/api/two': 'it needs src/two.ts, which crombolo.config.ts uses too' },
    ],
    [
      'the list is built in a way that cannot be read',
      {
        'crombolo.config.ts': list(
          "['/a', '/b'].map((path) => route(path, { GET: () => ok(path) }))",
        ),
      },
      {
        '/a': 'crombolo.config.ts builds its list of routes in a way that cannot be read',
        '/b': 'crombolo.config.ts builds its list of routes in a way that cannot be read',
      },
    ],
    [
      'one is listed only sometimes',
      {
        'crombolo.config.ts': list(
          `[${ONE}, ...(process.env.CROMBOLO_NEVER_SET ? [route('/x', {})] : [])]`,
        ),
      },
      {
        "...(process.env.CROMBOLO_NEVER_SET ? [route('/x', {})] : [])":
          'crombolo.config.ts builds its list of routes in a way that cannot be read',
      },
      ['/api/one'],
    ],
    [
      'a file is at the path it would take',
      {
        'crombolo.config.ts': list(`[${ONE}, route('/api/two', { GET: () => ok(2) })]`),
        'components/routes/one.ts': `${FILE_ONE}export const other = route('/other', { GET: () => ok(1) })\n`,
      },
      { '/api/one': 'components/routes/one.ts is already there' },
      ['/api/two'],
    ],
    [
      'a file is at the path its code would take',
      {
        'crombolo.config.ts': list('[two]', "import { two } from './src/two.ts'\n"),
        'src/two.ts': `${FILE_ONE}import { db } from './db.ts'\nexport const two = route('/api/two', { GET: () => ok(db) })\n`,
        'src/db.ts': 'export const db = 1\n',
        'components/shared/db.ts': 'export const db = 2\n',
      },
      { '/api/two': 'components/shared/db.ts is already there' },
    ],
    [
      'the order gives an address to the less exact',
      {
        'crombolo.config.ts': list(
          `[route('/r/:id', { GET: () => ok(1) }), route('/r/new', { GET: () => ok(2) }), ${ONE}]`,
        ),
      },
      {
        '/r/:id': '/r/:id is listed before /r/new and answers its address',
        '/r/new': '/r/:id is listed before /r/new and answers its address',
      },
      ['/api/one'],
    ],
    [
      'two match one address and neither is more exact',
      {
        'crombolo.config.ts': list(
          `[route('/r/:type/new', { GET: () => ok(1) }), route('/r/records/:id', { GET: () => ok(2) })]`,
        ),
      },
      { '/r/:type/new': 'neither is more exact', '/r/records/:id': 'neither is more exact' },
    ],
    [
      'a file reads its own place',
      {
        'crombolo.config.ts': list('[two]', "import { two } from './src/two.ts'\n"),
        'src/two.ts': `${FILE_ONE}export const two = route('/api/two', { GET: () => ok(import.meta.dir) })\n`,
      },
      { '/api/two': 'reads `import.meta.dir`, which is not the same in another folder' },
    ],
    [
      'a save of it would be refused',
      {
        'crombolo.config.ts': list(`[route('/api/taken', { GET: () => ok(1) }), ${ONE}]`),
        'components/routes/mine.ts': `${FILE_ONE}export const mine = route('/api/taken', { GET: () => ok(1) })\n`,
      },
      { '/api/taken': 'it would be refused in components/routes/' },
      ['/api/one'],
    ],
    [
      'one beside it in its file is left',
      {
        'crombolo.config.ts': list(
          `[a, b, route('/r/new', { GET: () => ok(2) })]`,
          "import { a, b } from './src/two.ts'\n",
        ),
        'src/two.ts': `${FILE_ONE}export const a = route('/r/:id', { GET: () => ok(1) })\nexport const b = route('/b', { GET: () => ok(1) })\n`,
      },
      {
        '/r/:id': 'is listed before',
        '/b': 'src/two.ts holds it beside /r/:id, which is left',
        '/r/new': 'is listed before',
      },
    ],
  ]

  test.each(cases)(
    '%s',
    async (_why, files, left, moves = []) => {
      const one = site(files)
      const before = tree(one)
      const config = await configOf(one)
      const plan = await planRoutes(config)
      expect(Object.fromEntries(plan.left.map(({ route, reason }) => [route, reason]))).toEqual(
        Object.fromEntries(
          Object.entries(left).map(([route, reason]) => [route, expect.stringContaining(reason)]),
        ),
      )
      for (const { write } of plan.left) expect(write).not.toBe('')
      expect(plan.moves.map(({ route }) => route).sort()).toEqual([...moves].sort())
      expect(tree(one)).toEqual(before)
      applyRoutes(config, plan)
      const after = tree(one)
      const written = new Set([...plan.moves.map(({ file }) => file), 'crombolo.config.ts'])
      for (const [path, text] of Object.entries(before))
        if (!written.has(path)) expect(after[path], path).toBe(text)
      if (moves.length === 0) expect(after).toEqual(before)
      else expect(after['crombolo.config.ts']).toContain('routes: [')
      // Those left are still listed, and still stop the start.
      expect(listsRoutes(after['crombolo.config.ts'] as string)).toBe(true)
    },
    30_000,
  )

  test('--fix moves the rest, exits as blocked, and the start is refused until none is left', () => {
    const one = site({
      'crombolo.config.ts': list(
        `[\n    // A limit.\n    route('/api/two', { GET: () => ok(limit) }),\n    ${ONE},\n  ]`,
        'const limit = 2\n',
      ),
    })
    const run = cli(one, ['upgrade', 'check', '--fix'])
    expect(run.code, run.err + run.out).toBe(21)
    expect(run.out).toContain('route    /api/one moved: components/routes/one.ts, as one')
    expect(run.out).toContain('left     /api/two: it reads `limit`')
    expect(run.out).toContain('write `limit` in a file of its own under components/shared/')
    expect(tree(one)['crombolo.config.ts']).toBe(
      list(
        "[\n    // A limit.\n    route('/api/two', { GET: () => ok(limit) }),\n  ]",
        'const limit = 2\n',
      ),
    )
    const refused = cli(one, ['upgrade'])
    expect(refused.code).not.toBe(0)
    expect(refused.out + refused.err).toContain('crombolo.config.ts would stop the site')
  }, 90_000)
})

describe('every file is written or none', () => {
  test('one that cannot be written puts the rest back', async () => {
    const one = site(FILES)
    const config = await configOf(one)
    const plan = await planRoutes(config)
    const before = tree(one)
    // A folder where the last file goes, made after the plan was.
    const last = [...plan.writes.keys()].filter((path) => path.startsWith('components/')).at(-1)
    mkdirSync(join(one.dir, last as string), { recursive: true })
    expect(() => applyRoutes(config, plan)).toThrow()
    rmSync(join(one.dir, last as string), { recursive: true })
    expect(tree(one)).toEqual(before)
    expect(existsSync(join(one.dir, 'components/shared/lib'))).toBe(false)
  }, 30_000)

  test('one that cannot be taken away puts the rest back', async () => {
    const one = site(FILES)
    const config = await configOf(one)
    const plan = await planRoutes(config)
    const last = plan.removes.at(-1) as string
    rmSync(join(one.dir, last))
    const before = tree(one)
    expect(() => applyRoutes(config, plan)).toThrow()
    expect(tree(one)).toEqual(before)
    expect(existsSync(join(one.dir, 'components/routes/hours.ts'))).toBe(false)
  }, 30_000)
})

describe('what components/routes/ holds already', () => {
  test('code that is no route is named by upgrade check, with what to do', () => {
    const one = site({ 'components/routes/links.ts': 'export const links = []\n' })
    const run = cli(one, ['upgrade', 'check'])
    expect(run.code).toBe(21)
    expect(run.out).toContain('stops    components/routes/links.ts: "links" is not a route.')
    expect(run.out).toContain('Move anything else to components/shared/')
    const fixed = cli(one, ['upgrade', 'check', '--fix'])
    expect(fixed.code).toBe(21)
    expect(tree(one)['components/routes/links.ts']).toBe('export const links = []\n')
  }, 60_000)
})

describe(`the start refused (${dialectUnderTest})`, () => {
  test('by name, with the fix, on the page too', async () => {
    const one = site({ 'crombolo.config.ts': list(`[${ONE}]`) })
    const refused = await createServer(await configOf(one)).then(
      () => undefined,
      (error: unknown) => error,
    )
    expect(refused).toBeInstanceOf(RoutesBeforeError)
    expect((refused as Error).message).toContain('still lists /api/one')
    expect((refused as Error).message).toContain('`crombolo upgrade check --fix`')
    const page = describeBootFailure(refused, 'site.sqlite')
    expect(page.title).toBe("The site's routes are in its config")
    expect(page.detail).toContain('/api/one')
    expect(page.remedy).toContain('`crombolo upgrade check --fix`')
    // `crombolo install` builds what a start would, so it says so too.
    expect((await buildAhead(await configOf(one))).join()).toContain('still lists /api/one')
    // As a site's folder is read.
    expect(routesBefore(await loadSiteConfig(one.dir))).toHaveLength(1)
  })
})

describe('what was made before', () => {
  test('its config is told by its text', () => {
    expect(listsRoutes('export default { routes: [] }')).toBe(false)
    expect(listsRoutes('export default defineConfig({ jobs: { routes: [a] } })')).toBe(false)
    expect(listsRoutes("export default { a: '`{', b: /[/'\"]/, routes: [a] }")).toBe(true)
    expect(listsRoutes('const c = defineConfig({ routes })\nexport default c')).toBe(true)
    expect(listsRoutes('// routes: [a]\nexport default {}')).toBe(false)
    expect(routesBeforeIn('code/crombolo.config.ts', CONFIG)).toContain(
      'upgrade the site it came from first',
    )
    expect(routesBeforeIn('site/crombolo.config.ts', 'export default {}')).toBeUndefined()
    expect(routesBeforeIn('components/x.ts', CONFIG)).toBeUndefined()
  })
})

describe('a change made before', () => {
  test('that carries such a config is refused by name', async () => {
    const one = site({})
    const read = async (after: string) => {
      const file = join(one.dir, 'change.tgz')
      const change = {
        key: '0b6f3d6e-0751-4b2a-9f31-6d8e2c5a7b41',
        name: 'Spring',
        kind: 'merge',
        madeBy: 'Ada',
        createdAt: '2026-12-01T00:00:00.000Z',
        source: 'elsewhere',
        depends: [],
        pages: [],
        files: [
          {
            path: 'site/crombolo.config.ts',
            kind: 'site',
            class: 'additive',
            before: 'export default {}',
            after,
            lastChange: null,
          },
        ],
        media: [],
      } as unknown as ChangeBundle
      writeFileSync(file, packChange(change, new Map()))
      return unpackChange(file)
    }
    await expect(read(CONFIG)).rejects.toThrow('site/crombolo.config.ts lists routes')
    expect((await read('export default { port: 1 }')).change.files).toHaveLength(1)
  })
})

describe('a module read without running it', () => {
  test('its tokens, templates and regular expressions among them', () => {
    const words = (source: string) => codeTokens(source)?.map(({ text }) => text)
    expect(words('a / b / c')).toEqual(['a', '/', 'b', '/', 'c'])
    expect(words("x = /'/g")).toEqual(['x', '=', "/'/g"])
    expect(words(['`a$', '{b(`c$', '{d}`)}e`'].join(''))).toEqual([
      '`a',
      '${',
      'b',
      '(',
      '`c',
      '${',
      'd',
      '}',
      '`',
      ')',
      '}',
      'e`',
    ])
    expect(codeTokens("<p>Don't</p>")).toBeUndefined()
  })

  test('its statements, with no semicolons', () => {
    const read = readModule(`import a, { type B, c as d } from './a.ts'
import type { E } from './e.ts'
type F = Array<B>
export const g: Map<string, F> = new Map<string, F>()
const { h, i: j } = a
export function k() {
  return h
}
export default [g]
export * from './l.ts'
`)
    expect(read?.statements.map(({ kind, names }) => [kind, names])).toEqual([
      ['import', ['a', 'B', 'd']],
      ['import', ['E']],
      ['type', ['F']],
      ['variable', ['g']],
      ['variable', ['h', 'i', 'j']],
      ['declaration', ['k']],
      ['default', []],
      ['reexport', []],
    ])
  })
})
