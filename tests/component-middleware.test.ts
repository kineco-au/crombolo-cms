/**
 * Story 770: a site's middleware is kept under components/middleware/ and runs where its config
 * lists componentMiddleware(). Loaded, checked and swapped with the components, in the order its
 * files give; a request runs one set throughout; and one that cannot run lets nothing past.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  componentMiddleware,
  defineMiddleware,
  definePageMiddleware,
  defineRequestMiddleware,
  type Middleware,
} from '@crombolo/common'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { type LoadedMiddleware, loadMiddleware } from '@crombolo/render'
import { checkComponents, loadConfig, middlewareScaffold } from '@crombolo/server'
import { withOrder } from '../packages/server/src/middleware-order.ts'
import {
  followed,
  numbersFor,
  type TurnedOff,
  turnedOff,
} from '../packages/server/src/site-middleware.ts'
import { expectServerError } from './support/answers.ts'
import { resetPostgresSchema } from './support/db.ts'
import {
  BACKOFFICE,
  createServer,
  type Harness,
  ORIGIN,
  signedInServer,
} from './support/harness.ts'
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

const PAGE_TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`
const VIEW = `export default function Page({ model }) {
  return <main><h1>{model.name}</h1></main>
}
`

function folder(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'component-middleware-'))
  dirs.push(root)
  writeFileSync(join(root, 'package.json'), '{ "name": "site", "type": "module" }\n')
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': VIEW,
    ...files,
  })
  return root
}

const configOf = (root: string) => ({
  siteDir: root,
  schemaDir: join(root, 'schema'),
  componentsDir: join(root, 'components'),
  componentsCacheDir: join(root, '.cache', 'components'),
})

/** A module whose middleware adds its name to `x-ran`, outermost first. */
const marks = (name: string, options = '', made = 'defineRequestMiddleware', exported = 'mark') =>
  `import { ${made} } from '@crombolo/common'

export const ${exported} = ${made}({ name: '${name}'${options && `, ${options}`} }, async (_request, next) => {
  const answer = await next()
  const headers = new Headers(answer.headers)
  headers.set('x-ran', ['${name}', headers.get('x-ran')].filter(Boolean).join(' > '))
  return new Response(answer.body, { status: answer.status, headers })
})
`

const configs = (name: string): Middleware => ({
  name,
  async handle(_request, next) {
    const answer = await next()
    const headers = new Headers(answer.headers)
    headers.set('x-ran', [name, headers.get('x-ran')].filter(Boolean).join(' > '))
    return new Response(answer.body, { status: answer.status, headers })
  },
})

const LISTED = { request: [componentMiddleware()], page: [componentMiddleware()] }

async function site(files: Record<string, string>, config: Record<string, unknown> = {}) {
  const root = folder(files)
  const h = await signedInServer({
    config: { ...configOf(root), middleware: LISTED, errors: { showDetails: false }, ...config },
  })
  open.push(h)
  const db = h.server.db
  const docs = new DocumentRepository(db, { nodeState: h.server.schema.nodeState })
  const type = await new ContentTypeRepository(db).byAlias('contentPage')
  const doc = await docs.create({
    key: crypto.randomUUID(),
    contentTypeKey: type?.key as string,
    parentKey: null,
    variants: [{ culture: null, segment: null, name: 'Home' }],
    values: [],
  })
  await docs.publish(doc.key, null)
  h.server.cache.invalidate()
  const visit = (path = '/', init?: RequestInit) =>
    h.server.fetch(new Request(`${ORIGIN}${path}`, init))
  const ran = async (path = '/') => (await visit(path)).headers.get('x-ran')
  const change = async (path: string, text: string | null) => {
    if (text === null) rmSync(join(root, path))
    else writeFiles(root, { [path]: text })
    await h.server.snapshots.refresh()
  }
  return { h, root, visit, ran, change }
}

describe('defining one', () => {
  test('the two named for their stage make what defineMiddleware does', () => {
    const handle = () => new Response('x')
    const shape = (one: object) => JSON.stringify(one)
    expect(shape(defineRequestMiddleware({ name: 'A', order: 1 }, handle))).toBe(
      shape(defineMiddleware({ name: 'A', order: 1, stage: 'request' }, handle)),
    )
    expect(definePageMiddleware({ name: 'A' }, handle).stage).toBe('page')
    expect(() => defineRequestMiddleware({ name: 'A', stage: 'page' } as never, handle)).toThrow(
      "takes no stage: it is always 'request'",
    )
  })
})

describe('loading middleware', () => {
  test('by stage, lowest order first, then by name, one without a number last', async () => {
    const root = folder({
      'components/middleware/a.ts': marks('Zed', 'order: 5'),
      'components/middleware/shop/b.ts': `${marks('Beta')}export function dispose() {}\n`,
      'components/middleware/c.ts': marks('Alpha'),
      'components/middleware/d.ts': marks('Yan', 'order: 5'),
      'components/middleware/e.ts': marks('Page', '', 'definePageMiddleware'),
      'components/middleware/f.ts': marks('Route', "stage: 'route'", 'defineMiddleware'),
    })
    const { middleware, problems } = await loadMiddleware(join(root, 'components'))
    expect(problems).toEqual([])
    expect(middleware.map((one) => one.middleware.name)).toEqual([
      'Yan',
      'Zed',
      'Alpha',
      'Beta',
      'Route',
      'Page',
    ])
  })

  test('what cannot run is refused, naming the file and what to do', async () => {
    const root = folder({
      'components/middleware/helpers.ts': 'export const format = (n: number) => String(n)\n',
      'components/middleware/main.ts': `import { defineRequestMiddleware } from '@crombolo/common'
export default defineRequestMiddleware({ name: 'M' }, (_r, next) => next())\n`,
      'components/middleware/stage.ts': marks('S', "stage: 'later'", 'defineMiddleware'),
      'components/middleware/said.ts': marks('T', "stage: 'request'"),
      'components/middleware/pattern.ts': marks('P', "matcher: '/a/(['"),
      'components/middleware/slash.ts': marks('L', "matcher: 'shop'"),
      'components/middleware/value.ts': marks(
        'V',
        "matcher: { source: '/', has: [{ type: 'cookie', key: 'a', value: '(' }] }",
      ),
      'components/middleware/order.ts': marks('O', "order: 'first'"),
      'components/middleware/one.ts': marks('Twin'),
      'components/middleware/two.ts': marks('Twin'),
      'components/middleware/broken.ts': "throw new Error('no key')\n",
    })
    const { problems } = await loadMiddleware(join(root, 'components'))
    const said = problems.join('\n')
    expect(problems).toContain(
      'components/middleware/helpers.ts: "format" is not a middleware. Every export of a module in components/middleware/ is made with defineRequestMiddleware(), definePageMiddleware() or defineMiddleware(). Move anything else to components/shared/, and change what imports it.',
    )
    expect(said).toContain('components/middleware/main.ts: a middleware is exported by name')
    expect(said).toContain('its stage is "later": it is request, route or page')
    expect(said).toContain('components/middleware/said.ts did not load: defineRequestMiddleware()')
    expect(said).toContain(
      'pattern.ts: "mark" cannot run: its matcher "/a/([" is not a path pattern',
    )
    expect(said).toContain('its matcher "shop" does not start with /')
    expect(said).toContain('"(" in its matcher "/" is not a regular expression')
    expect(said).toContain('its order is not a number')
    expect(said).toContain(
      'components/middleware/two.ts and components/middleware/one.ts both name a middleware "Twin"',
    )
    expect(problems).toContain('components/middleware/broken.ts did not load: no key')
  })

  test('what a new one starts as loads, in each stage and whatever it is called', async () => {
    const root = folder({
      'components/middleware/oldShop.ts': middlewareScaffold('oldShop'),
      'components/middleware/a/new.ts': middlewareScaffold('a/new', 'route'),
      'components/middleware/2-fast.ts': middlewareScaffold('2-fast', 'page'),
    })
    const { middleware, problems } = await loadMiddleware(join(root, 'components'))
    expect(problems).toEqual([])
    expect(middleware.map((one) => [one.middleware.stage, one.middleware.name])).toEqual([
      ['request', 'Old shop'],
      ['route', 'New'],
      ['page', '2 fast'],
    ])
    expect(middlewareScaffold('oldShop')).toContain('defineRequestMiddleware(')
    expect(middlewareScaffold('oldShop', 'page')).toContain('definePageMiddleware(')
  })
})

describe('a site with components/middleware/', () => {
  test('runs them nested in the entry’s place, and a change reaches the next request', async () => {
    const s = await site(
      {
        'components/middleware/a.ts': marks('Second', 'order: 20'),
        'components/middleware/b.ts': marks('First', 'order: 10'),
        'components/middleware/c.ts': marks('Shop', "matcher: '/shop/:path*'"),
        'components/middleware/p.ts': marks('Page', '', 'definePageMiddleware'),
        'components/middleware/r.ts': marks('Route', "stage: 'route'", 'defineMiddleware'),
      },
      {
        middleware: {
          request: [configs('outer'), componentMiddleware(), configs('inner')],
          page: [componentMiddleware()],
        },
      },
    )
    // `Route` is not run: nothing in the config's list says where.
    expect(await s.ran()).toBe('outer > First > Second > inner > Page')
    expect(await s.ran('/shop/x')).toStartWith('outer > First > Second > Shop > inner')
    await s.change('components/middleware/a.ts', marks('Second', 'order: 5'))
    expect(await s.ran()).toBe('outer > Second > First > inner > Page')
    await s.change('components/middleware/a.ts', null)
    expect(await s.ran()).toBe('outer > First > inner > Page')
    // Refused: the last good set keeps running.
    await s.change('components/middleware/b.ts', 'export const x = 1\n')
    expect(await s.ran()).toBe('outer > First > inner > Page')
    expect(s.h.server.snapshots.status().refused).toContain('components/middleware/b.ts')
  })

  test('does not start with one that cannot run, or with the entry twice in a stage', async () => {
    const start = async (files: Record<string, string>, middleware: object = LISTED) => {
      await resetPostgresSchema()
      return createServer(
        loadConfig({
          ...configOf(folder(files)),
          sqliteFile: ':memory:',
          middleware: middleware as never,
        }),
      )
    }
    await expect(
      start({ 'components/middleware/x.ts': 'export const help = 1\n' }),
    ).rejects.toThrow('Move anything else to components/shared/')
    await expect(
      start({}, { page: [componentMiddleware(), componentMiddleware()] }),
    ).rejects.toThrow('componentMiddleware() is listed twice in the page stage')
  })

  test('one that throws or overruns answers the error page, and lets nobody past', async () => {
    const throwing = (body: string) => `import { definePageMiddleware } from '@crombolo/common'
export const guard = definePageMiddleware({ name: 'Guard' }, async (_r, next) => { ${body} })
`
    const s = await site(
      { 'components/middleware/guard.ts': throwing("throw new Error('lost')") },
      { middlewareTimeoutMs: 100 },
    )
    expectServerError('Error: lost')
    expectServerError("longer than the middleware chain's time limit")
    const failed = async () => {
      const answer = await s.visit()
      expect(answer.status).toBe(500)
      const text = await answer.text()
      expect(text).toMatch(/[0-9A-F]{10}/)
      expect(text).not.toContain('<h1>Home</h1>')
    }
    await failed()
    await s.change(
      'components/middleware/guard.ts',
      throwing('await Bun.sleep(400); return next()'),
    )
    await failed()
  })

  test('files that could not be loaded are never passed over', async () => {
    // Over the size a snapshot may be, so there is no generation to run any from.
    const s = await site(
      { 'components/middleware/guard.ts': marks('Guard') },
      { componentsSnapshot: { maxFiles: 1 } },
    )
    expect(s.h.server.snapshots.status().hash).toBeUndefined()
    expectServerError('could not be loaded')
    expect((await s.visit()).status).toBe(500)
  })

  test('a request runs one set to its end, whatever is saved meanwhile', async () => {
    const s = await site({
      'components/middleware/slow.ts': `import { defineRequestMiddleware } from '@crombolo/common'
export const slow = defineRequestMiddleware({ name: 'Slow', matcher: '/' }, async (_r, next) => {
  ;(globalThis as any).entered?.()
  await (globalThis as any).held
  return next()
})
`,
      'components/middleware/p.ts': marks('Before', '', 'definePageMiddleware'),
    })
    const shared = globalThis as unknown as { entered?: () => void; held?: Promise<void> }
    let release = () => {}
    shared.held = new Promise<void>((resolve) => {
      release = resolve
    })
    const entered = new Promise<void>((resolve) => {
      shared.entered = resolve
    })
    try {
      const asked = s.visit()
      await entered
      await s.change('components/middleware/p.ts', marks('After', '', 'definePageMiddleware'))
      release()
      expect((await asked).headers.get('x-ran')).toBe('Before')
      expect(await s.ran()).toBe('After')
    } finally {
      release()
      delete shared.held
      delete shared.entered
    }
  })

  test('after() asked for in one runs once the answer is sent', async () => {
    const s = await site({
      'components/middleware/a.ts': `import { defineRequestMiddleware } from '@crombolo/common'
import { after } from '@crombolo/crombolo/server'

export const counted = defineRequestMiddleware({ name: 'Counted' }, async (_request, next) => {
  after(() => { globalThis.__afterMiddleware = (globalThis.__afterMiddleware ?? 0) + 1 })
  return next()
})
`,
    })
    const ran = () => (globalThis as { __afterMiddleware?: number }).__afterMiddleware
    const answer = await s.visit()
    expect(ran()).toBeUndefined()
    await answer.text()
    for (let n = 0; n < 100 && ran() === undefined; n++) await Bun.sleep(10)
    expect(ran()).toBe(1)
  })

  test('dispose() is called as its generation is retired', async () => {
    const root = join(process.cwd(), 'output')
    const said = join(mkdtempSync(join(root, 'disposed-')), 'said.txt')
    dirs.push(join(said, '..'))
    const s = await site({
      'components/middleware/a.ts': `import { writeFileSync } from 'node:fs'
${marks('A')}export const dispose = () => writeFileSync(${JSON.stringify(said)}, 'gone')
`,
    })
    await s.change('components/middleware/a.ts', marks('A'))
    for (let n = 0; n < 40 && !existsSync(said); n++) await Bun.sleep(25)
    expect(readFileSync(said, 'utf8')).toBe('gone')
  })

  test.each([['published'], ['body']])(
    'a copy a browser holds is sent again after a change, or one turned off (%s ETags)',
    async (validator) => {
      const s = await site(
        { 'components/middleware/a.ts': marks('One') },
        { cache: { maxAge: 60, validator } },
      )
      const asked = async (etag: string | null) =>
        s.visit('/', { headers: { 'if-none-match': etag as string } })
      const first = (await s.visit()).headers.get('etag')
      expect((await asked(first)).status).toBe(304)
      await s.change('components/middleware/a.ts', marks('Two'))
      const after = await asked(first)
      expect([after.status, after.headers.get('x-ran')]).toEqual([200, 'Two'])
      const second = after.headers.get('etag')
      expect((await asked(second)).status).toBe(304)
      const turned = await s.h.call(`${BACKOFFICE}/crombolo/api/middleware/switch`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Two', on: false }),
      })
      expect(turned.status).toBe(200)
      const off = await asked(second)
      expect([off.status, off.headers.get('x-ran')]).toEqual([200, null])
    },
  )

  test('CROMBOLO_COMPONENT_MIDDLEWARE off runs none, and does not stop the start', async () => {
    const s = await site(
      {
        'components/middleware/a.ts': marks('A'),
        'components/middleware/broken.ts': "throw new Error('x')\n",
      },
      { componentMiddleware: false },
    )
    expect((await s.visit()).status).toBe(200)
    expect(await s.ran()).toBeNull()
  })

  test('the setting is on or off', () => {
    const was = process.env.CROMBOLO_COMPONENT_MIDDLEWARE
    try {
      process.env.CROMBOLO_COMPONENT_MIDDLEWARE = 'OFF'
      expect(loadConfig({}).componentMiddleware).toBe(false)
      process.env.CROMBOLO_COMPONENT_MIDDLEWARE = 'false'
      expect(() => loadConfig({})).toThrow('it is on or off')
    } finally {
      if (was === undefined) delete process.env.CROMBOLO_COMPONENT_MIDDLEWARE
      else process.env.CROMBOLO_COMPONENT_MIDDLEWARE = was
    }
  })
})

describe('components check', () => {
  test('names the files, and says why one is not run', async () => {
    const root = folder({
      'components/middleware/a.ts': marks('A', "stage: 'route'", 'defineMiddleware'),
      'components/middleware/b.ts': 'export const x = 1\n',
      'components/shared/island.tsx': `'use client'
import { mark } from '../middleware/a.ts'
export default () => <p>{String(mark)}</p>
`,
    })
    const report = await checkComponents({
      componentsDir: join(root, 'components'),
      siteDir: root,
      middleware: LISTED,
    })
    const said = report.problems.map(({ file, message }) => `${file}: ${message}`).join('\n')
    expect(said).toContain('components/middleware/b.ts: "x" is not a middleware')
    expect(said).toContain('imports ../middleware/a.ts, a middleware')
    expect(report.middlewareNotRun).toEqual([
      '"A" (components/middleware/a.ts) is not run: crombolo.config.ts does not list componentMiddleware() in middleware.route.',
    ])
  })
})

const one = (name: string, order?: number, file = 'a.ts', exported = name): LoadedMiddleware => ({
  file: `components/middleware/${file}`,
  exported,
  middleware: defineRequestMiddleware({ name, ...(order === undefined ? {} : { order }) }, () => {
    throw new Error('never run')
  }) as LoadedMiddleware['middleware'],
})

describe('what is turned off', () => {
  const record: TurnedOff = {
    name: 'Old shop',
    file: 'components/middleware/a.ts',
    exported: 'oldShop',
  }
  const offAmong = (loaded: LoadedMiddleware[], records = [record]) =>
    [...turnedOff(records, loaded).values()].map(({ middleware }) => middleware.name)

  test('stays off by another name, export or file, and is no other’s', () => {
    expect(offAmong([one('Old shop', 1, 'moved.ts')])).toEqual(['Old shop'])
    expect(offAmong([one('Shop', 1, 'a.ts', 'oldShop'), one('B')])).toEqual(['Shop'])
    expect(offAmong([one('Shop', 1, 'a.ts', 'shop')])).toEqual(['Shop'])
    expect(offAmong([one('B', 1, 'a.ts'), one('C', 1, 'a.ts')])).toEqual([])
    expect(offAmong([one('B', 1, 'b.ts')])).toEqual([])
  })

  test('is followed to its new name, and once gone is kept by its name alone', () => {
    expect(followed([record], [one('Shop', 1, 'a.ts', 'oldShop')])).toEqual([
      { ...record, name: 'Shop' },
    ])
    const gone = followed([record], [one('B', 1, 'b.ts')])
    expect(gone).toEqual([{ name: 'Old shop', file: null, exported: null }])
    expect(offAmong([one('New', 1, 'a.ts', 'oldShop')], gone)).toEqual([])
    expect(offAmong([one('Old shop', 1, 'c.ts')], gone)).toEqual(['Old shop'])
  })
})

describe('the numbers that move one', () => {
  const names = (numbers: Map<LoadedMiddleware, number>) =>
    Object.fromEntries([...numbers].map(([{ middleware }, order]) => [middleware.name, order]))

  test('two are swapped where that is enough, and otherwise all are counted again', () => {
    const [a, b, c] = [one('A', 10), one('B', 20), one('C', 30)]
    expect(names(numbersFor([a, b, c], [b, a, c]))).toEqual({ A: 20, B: 10 })
    const [x, y, z] = [one('X', 10), one('Y'), one('Z')]
    expect(names(numbersFor([x, y, z], [x, z, y]))).toEqual({ Z: 20, Y: 30 })
    // Beside another of the same number, a swap would not put it where it was asked.
    const [q, m, n] = [one('Q', 1), one('M', 2), one('N', 2)]
    expect(names(numbersFor([q, m, n], [m, q, n]))).toEqual({ M: 10, Q: 20, N: 30 })
  })

  test('are written into the file, and nothing else is', () => {
    const source = `// order: 1
export const a = defineRequestMiddleware(
  {
    name: 'order: 2',
    matcher: { source: '/', has: [{ type: 'query', key: 'order' }] }, // order: 3
    order: 4,
  },
  (_r, next) => next(),
)
export const b = defineMiddleware({ name: 'B', stage: 'route' }, handle)
export const c = defineMiddleware({ name: 'C', stage: 'route', order: FIRST }, handle)
export const d = defineMiddleware({ name: 'D', stage: 'route', order }, handle)
export const e = defineMiddleware(options, handle)
export const f = definePageMiddleware({
  name: 'F',
}, handle)
`
    expect(withOrder(source, 'a', 70)).toBe(source.replace('order: 4', 'order: 70'))
    expect(withOrder(source, 'b', 70)).toBe(
      source.replace("name: 'B', stage: 'route' }", "name: 'B', stage: 'route', order: 70 }"),
    )
    expect(withOrder(source, 'f', 70)).toBe(source.replace("'F',\n", "'F',\n  order: 70,\n"))
    for (const name of ['c', 'd', 'e', 'missing'])
      expect(withOrder(source, name, 70)).toBeUndefined()
  })
})
