/**
 * Story 770: a site's middleware in the back office and on the command line. The list of what runs,
 * in order; a module made, saved, renamed and deleted under an action's rules, and refused where it
 * could not run; one moved up or down; and one turned off and on, on every node, in locked code too.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { scaffoldFiles } from '@crombolo/cli'
import { componentMiddleware, type Middleware } from '@crombolo/common'
import { loadMiddleware } from '@crombolo/render'
import { middlewareScaffold } from '@crombolo/server'
import {
  byStage,
  inOrder,
  MIDDLEWARE,
  middlewareChoices,
  middlewareReadOnlyWords,
  middlewareUnder,
  runsWords,
  STEPS,
  saysNotRun,
} from '../packages/backoffice-host/plugin/middleware-model.js'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ACTION_NAME_SAID } from '../packages/server/src/action-modules.ts'
import {
  BACKOFFICE,
  bootServer,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { cli, type LocalSite, localSite, serveSite } from './support/local-site.ts'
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

/** One that adds its name to `x-ran`, outermost first. */
const marks = (name: string, options = '', exported = 'mark') =>
  `import { defineRequestMiddleware } from '@crombolo/common'

export const ${exported} = defineRequestMiddleware({ name: '${name}'${options && `, ${options}`} }, async (_request, next) => {
  const answer = await next()
  const headers = new Headers(answer.headers)
  headers.set('x-ran', ['${name}', headers.get('x-ran')].filter(Boolean).join(' > '))
  return new Response(answer.body, { status: answer.status, headers })
})
`

const LEGACY = `import { defineMiddleware } from '@crombolo/common'

export const legacyPaths = defineMiddleware(
  { name: 'Legacy paths', stage: 'route', matcher: '/old/:path*' },
  (_request, next) => next(),
)
`

const headers: Middleware = { name: 'Security headers', handle: (_request, next) => next() }
const last = (_request: Request, next: () => Promise<Response>) => next()

const API = `${BACKOFFICE}/crombolo/api/middleware`
const enc = encodeURIComponent

interface Listed {
  modules: Array<{ path: string; folder: string; name: string; middleware: { name: string }[] }>
  folders: string[]
  middleware: Array<{
    name: string
    stage: string
    matcher: string[]
    order: number | null
    from: Record<string, string>
    on: boolean
    notRun: string | null
  }>
  allOff: boolean
  editable: boolean
  readOnlyBecause: string | null
  switchable: boolean
}

function folder(files: Record<string, string>) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'middleware-backoffice-'))
  dirs.push(root)
  writeFileSync(join(root, 'package.json'), '{ "name": "site", "type": "module" }\n')
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    ...files,
  })
  return root
}

const configOf = (root: string) => ({
  siteDir: root,
  schemaDir: join(root, 'schema'),
  componentsDir: join(root, 'components'),
  componentsCacheDir: join(root, '.cache', 'components'),
  middleware: { request: [headers, componentMiddleware(), last], page: [componentMiddleware()] },
})

async function site(
  config: Record<string, unknown> = {},
  files: Record<string, string> = {
    'components/middleware/oldShop.ts': marks('Old shop', "matcher: '/shop/:path*', order: 10"),
    'components/middleware/region.ts': marks('Region', 'order: 20'),
  },
) {
  const root = folder(files)
  const h = await signedInServer({
    config: { ...configOf(root), schemaWritable: true, workspaces: true, ...config },
  })
  open.push(h)
  const send = (method: string, path: string, body?: unknown, workspace?: string, as = h) =>
    as.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const list = async (workspace?: string) =>
    (await (await send('GET', API, undefined, workspace)).json()) as Listed
  const names = async () => (await list()).middleware.map(({ name }) => name)
  const file = (path: string) => `${V1}/partial-view/${enc(`/middleware/${path}`)}`
  const save = (path: string, content: string) => send('PUT', file(path), { content })
  const make = (name: string, content: string) =>
    send('POST', `${V1}/partial-view`, { name, parent: { path: '/middleware' }, content })
  const move = (name: string, direction: string) => send('POST', `${API}/move`, { name, direction })
  const turn = (name: string, on: boolean, workspace?: string, as = h) =>
    send('PUT', `${API}/switch`, { name, on }, workspace, as)
  /** What ran for an address: one with no page answers through the chain as well. */
  const ran = async (path = '/shop/x', server = h.server) =>
    (await server.fetch(new Request(`${ORIGIN}${path}`))).headers.get('x-ran')
  const at = (path: string) => join(root, 'components', 'middleware', path)
  const text = (path: string) => readFileSync(at(path), 'utf8')
  return { h, root, send, list, names, file, save, make, move, turn, ran, at, text }
}

describe('the Middleware row’s words', () => {
  test('its tree, its count and what each row offers', () => {
    const list = {
      folders: ['shop'],
      modules: [
        { path: 'a.ts', folder: '', name: 'a.ts', middleware: [{ name: 'A' }] },
        { path: 'shop/b.ts', folder: 'shop', name: 'b.ts', middleware: [{ name: 'B' }] },
      ],
    }
    expect(middlewareUnder(list)).toEqual([
      { kind: 'folder', path: 'shop', name: 'shop' },
      { kind: 'module', path: 'a.ts', name: 'a.ts', count: 1 },
    ])
    expect(runsWords(list, 'shop')).toBe('Runs B.')
    expect(runsWords(list, 'gone')).toBe('')
    expect(inOrder(6)).toBe('6 in order')
    expect(middlewareChoices('folder', '', true)[0]).toMatchObject({
      label: 'New middleware',
      quick: true,
    })
    expect(middlewareChoices('folder', '', false)).toEqual([])
    expect(MIDDLEWARE.moduleHref('shop/b.ts')).toBe(
      'section/content/structure/middleware?module=shop%2Fb.ts',
    )
    expect(middlewareReadOnlyWords('locked')).toContain("can't be changed on this site")
    expect(middlewareReadOnlyWords('workspace')).toBe('Middleware is changed in Main.')
    expect(middlewareReadOnlyWords(null)).toBeUndefined()
  })

  test('its stages, what may move, and what is said not to run', () => {
    const own = (name: string, stage = 'request') => ({ name, stage, from: { kind: 'site' } })
    const config = { name: 'C', stage: 'request', from: { kind: 'config' } }
    const stages = byStage({ middleware: [config, own('A'), own('B'), config, own('P', 'page')] })
    expect(stages.map(({ label }) => label)).toEqual(['Request', 'Page'])
    expect(
      stages[0]?.items.map((one: { up: boolean; down: boolean }) => [one.up, one.down]),
    ).toEqual([
      [false, false],
      [false, true],
      [true, false],
      [false, false],
    ])
    expect(saysNotRun({ on: true, notRun: 'stage' })).toBe(true)
    expect(saysNotRun({ on: true, notRun: null })).toBe(false)
    // Its switch says so already.
    expect(saysNotRun({ on: false, notRun: 'off' })).toBe(false)
  })

  test('the order a request goes through, Crombolo’s own steps fixed', () => {
    expect(STEPS.map(({ label, fixed }) => `${label}${fixed ? ' (fixed)' : ''}`)).toEqual([
      'Request middleware',
      'Public files (fixed)',
      'Routes (fixed)',
      'Redirects (fixed)',
      'Finding the page (fixed)',
      'Route middleware',
      'Public access (fixed)',
      'Page middleware',
      'The page (fixed)',
    ])
  })
})

describe('the list', () => {
  test('is what runs by stage and in order, the config’s in its place, and what is not run', async () => {
    const s = await site(
      {},
      {
        'components/middleware/region.ts': marks('Region', 'order: 20'),
        'components/middleware/shop/oldShop.ts': marks(
          'Old shop',
          "matcher: '/shop/:path*', order: 10",
        ),
        'components/middleware/legacy.ts': LEGACY,
      },
    )
    const listed = await s.list()
    expect(listed).toMatchObject({ editable: true, allOff: false, switchable: true })
    expect(listed.folders).toEqual(['shop'])
    expect(listed.modules.map(({ path }) => path).sort()).toEqual([
      'legacy.ts',
      'region.ts',
      'shop/oldShop.ts',
    ])
    const own = { on: true, notRun: null }
    const config = { stage: 'request', matcher: [], order: null, from: { kind: 'config' }, ...own }
    expect(listed.middleware).toEqual([
      { name: 'Security headers', ...config },
      {
        name: 'Old shop',
        stage: 'request',
        matcher: ['/shop/:path*'],
        order: 10,
        from: { kind: 'site', module: 'shop/oldShop.ts', exported: 'mark' },
        ...own,
      },
      {
        name: 'Region',
        stage: 'request',
        matcher: [],
        order: 20,
        from: { kind: 'site', module: 'region.ts', exported: 'mark' },
        ...own,
      },
      { ...config, name: expect.any(String) },
      {
        name: 'Legacy paths',
        stage: 'route',
        matcher: ['/old/:path*'],
        order: null,
        from: { kind: 'site', module: 'legacy.ts', exported: 'legacyPaths' },
        on: true,
        notRun: 'stage',
      },
    ])
  })

  test('says that all are off where the server’s setting has it so', async () => {
    const s = await site({ componentMiddleware: false })
    const { allOff, middleware } = await s.list()
    expect(allOff).toBe(true)
    expect(middleware.map(({ notRun }) => notRun)).toEqual([null, 'all-off', 'all-off', null])
  })

  test('a module is read by its path, and nothing outside the folder', async () => {
    const s = await site()
    const read = (path: string) => s.send('GET', `${API}?module=${enc(path)}`)
    expect(await (await read('region.ts')).json()).toMatchObject({
      content: marks('Region', 'order: 20'),
    })
    expect((await read('../content-types/contentPage.type.ts')).status).toBe(404)
    expect(await (await s.send('GET', `${API}?new`)).json()).toMatchObject({
      content: middlewareScaffold(),
    })
  })
})

describe('changing one in the back office', () => {
  test('one is made, saved, renamed and deleted, running at once and audited', async () => {
    const s = await site({}, {})
    expect((await s.make('a.ts', marks('First'))).status).toBe(201)
    expect(await s.ran()).toBe('First')
    expect((await s.save('a.ts', marks('Second'))).status).toBe(200)
    expect(await s.ran()).toBe('Second')
    expect((await s.send('PUT', `${s.file('a.ts')}/rename`, { name: 'b.ts' })).status).toBe(201)
    expect(existsSync(s.at('b.ts'))).toBe(true)
    expect(await s.ran()).toBe('Second')
    expect((await s.send('DELETE', s.file('b.ts'))).status).toBe(200)
    expect(await s.ran()).toBeNull()
    const audited = await s.h.server.db.q
      .selectFrom('audit_entry')
      .select(['action'])
      .where('entity_type', '=', 'PartialView')
      .execute()
    expect(audited.length).toBeGreaterThanOrEqual(4)
  })

  test('one that could not run is refused, naming the file, and nothing written or changed', async () => {
    const s = await site()
    const refused = async (content: string, says: string) => {
      const response = await s.make('new.ts', content)
      expect(response.status).toBe(400)
      const { detail } = (await response.json()) as { detail: string }
      expect(detail).toContain(says)
      expect(detail).toContain('components/middleware/new.ts')
      expect(existsSync(s.at('new.ts'))).toBe(false)
    }
    await refused(marks('Region'), '"Region"')
    await refused(marks('X', "stage: 'page'"), 'takes no stage')
    await refused(marks('X', "matcher: '/:'"), 'matcher')
    await refused(LEGACY.replace("'route'", "'early'"), 'early')
    await refused('export const format = String\n', '"format" is not a middleware')
    await refused('export default 1\n', 'default export')
    expect(await (await s.make('new.ts', 'export const x = (\n')).json()).toMatchObject({
      operationStatus: 'DoesNotCompile',
    })
    expect((await s.save('region.ts', 'export default 1\n')).status).toBe(400)
    expect(s.text('region.ts')).toBe(marks('Region', 'order: 20'))
    expect(await s.ran()).toBe('Old shop > Region')
    const named = async (name: string) =>
      ((await (await s.make(name, marks('X'))).json()) as { detail: string }).detail
    expect(await named('a.b.ts')).toBe(ACTION_NAME_SAID)
  })

  test('a folder is made, renamed with its modules, which keep running, and deleted when empty', async () => {
    const s = await site({}, { 'components/middleware/shop/a.ts': marks('A') })
    const folders = (method: string, body: unknown) => s.send(method, `${API}/folders`, body)
    expect((await folders('POST', { path: 'store' })).status).toBe(200)
    expect((await folders('PUT', { from: 'shop', to: 'market' })).status).toBe(200)
    expect(await s.ran()).toBe('A')
    expect((await s.list()).modules.map(({ path }) => path)).toEqual(['market/a.ts'])
    expect((await folders('DELETE', { path: 'market' })).status).toBe(409)
    expect((await folders('DELETE', { path: 'store' })).status).toBe(200)
  })

  test('up and down rewrite the numbers in the files', async () => {
    const s = await site()
    expect((await s.move('Region', 'up')).status).toBe(200)
    expect(await s.ran()).toBe('Region > Old shop')
    expect(s.text('region.ts')).toContain('order: 10')
    expect(s.text('oldShop.ts')).toContain('order: 20')
    expect((await s.names()).slice(1, 3)).toEqual(['Region', 'Old shop'])
    expect((await s.move('Region', 'down')).status).toBe(200)
    expect(await s.ran()).toBe('Old shop > Region')
    expect((await s.move('Old shop', 'up')).status).toBe(409)
    expect((await s.move('Security headers', 'down')).status).toBe(409)
    expect((await s.move('Region', 'over')).status).toBe(400)
    writeFileSync(s.at('region.ts'), `const order = 20\n${marks('Region', 'order')}`)
    await s.h.server.snapshots.refresh()
    const refused = await s.move('Region', 'up')
    expect(refused.status).toBe(409)
    expect(await refused.json()).toMatchObject({
      message: expect.stringContaining('is worked out in components/middleware/region.ts'),
    })
    expect(await s.ran()).toBe('Old shop > Region')
  })

  test('never while code is locked, though one is still turned off and on', async () => {
    const s = await site({ code: 'locked' })
    expect(await s.list()).toMatchObject({
      editable: false,
      readOnlyBecause: 'locked',
      switchable: true,
    })
    expect((await s.make('x.ts', marks('X'))).status).toBe(403)
    expect((await s.save('region.ts', marks('X'))).status).toBe(403)
    expect((await s.send('DELETE', s.file('region.ts'))).status).toBe(403)
    expect((await s.move('Region', 'up')).status).toBe(403)
    expect((await s.send('POST', `${API}/folders`, { path: 'x' })).status).toBe(403)
    expect((await s.turn('Region', false)).status).toBe(200)
    expect(await s.ran()).toBe('Old shop')
  })

  test('nor in a Main that takes changes only by a merge, though one is still turned off', async () => {
    const s = await site({ mainMergeOnly: true })
    const before = s.text('region.ts')
    for (const response of [
      await s.make('x.ts', marks('X')),
      await s.save('region.ts', marks('X')),
      await s.send('DELETE', s.file('region.ts')),
      await s.move('Region', 'up'),
      await s.send('POST', `${API}/folders`, { path: 'x' }),
    ])
      expect(response.status).toBeGreaterThanOrEqual(400)
    expect(existsSync(s.at('x.ts'))).toBe(false)
    expect(s.text('region.ts')).toBe(before)
    expect((await s.turn('Region', false)).status).toBe(200)
    expect(await s.ran()).toBe('Old shop')
  })

  test('never without Code', async () => {
    const s = await site()
    const writer = await signInAsGroup(s.h, 'writer')
    const as = (method: string, path: string, body?: unknown) =>
      s.send(method, path, body, undefined, writer)
    expect((await as('GET', API)).status).toBe(403)
    expect((await as('POST', `${API}/move`, { name: 'Region', direction: 'up' })).status).toBe(403)
    expect((await as('POST', `${API}/folders`, { path: 'x' })).status).toBe(403)
    expect((await as('PUT', s.file('region.ts'), { content: marks('X') })).status).toBe(403)
    expect((await s.turn('Region', false, undefined, writer)).status).toBe(403)
    expect(await s.ran()).toBe('Old shop > Region')
  })

  test('with a workspace chosen the list is Main’s, read only', async () => {
    const s = await site()
    const made = await s.send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Try' })
    const { key } = (await made.json()) as { key: string }
    expect(await s.list(key)).toMatchObject({
      editable: false,
      readOnlyBecause: 'workspace',
      switchable: false,
    })
    expect((await s.turn('Region', false, key)).status).toBe(409)
    expect((await s.send('POST', `${API}/folders`, { path: 'x' }, key)).status).toBe(409)
    expect(await s.ran()).toBe('Old shop > Region')
  })
})

describe('turning one off and on', () => {
  test('changes no file, is audited once, and stays off through a rename', async () => {
    const s = await site()
    const before = s.text('region.ts')
    const off = await s.turn('region', false)
    expect(await off.json()).toMatchObject({
      changed: true,
      middleware: { name: 'Region', on: false, notRun: 'off' },
    })
    expect(await s.ran()).toBe('Old shop')
    expect(await (await s.turn('Region', false)).json()).toMatchObject({ changed: false })
    expect(s.text('region.ts')).toBe(before)

    expect((await s.save('region.ts', marks('Country', 'order: 20'))).status).toBe(200)
    expect(await s.ran()).toBe('Old shop')
    expect(
      (await s.send('PUT', `${s.file('region.ts')}/rename`, { name: 'country.ts' })).status,
    ).toBe(201)
    expect(await s.ran()).toBe('Old shop')
    expect((await s.turn('Country', true)).status).toBe(200)
    expect(await s.ran()).toBe('Old shop > Country')

    const audited = await s.h.server.db.q
      .selectFrom('audit_entry')
      .select(['action', 'entity_name'])
      .where('entity_type', '=', 'Middleware')
      .orderBy('id')
      .execute()
    expect(audited).toEqual([
      { action: 'Disable', entity_name: 'Region' },
      { action: 'Enable', entity_name: 'Country' },
    ])
  })

  test('the config’s, and one that is not there, are refused', async () => {
    const s = await site()
    const config = await s.turn('Security headers', false)
    expect(config.status).toBe(409)
    expect(((await config.json()) as { message: string }).message).toContain(
      "is listed in the site's own files",
    )
    expect((await s.turn('Nothing', false)).status).toBe(404)
    expect((await s.send('PUT', `${API}/switch`, { name: 'Region' })).status).toBe(400)
  })

  test('every node stops running it, and runs what another saved', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'middleware-node-'))
    dirs.push(root)
    const sqliteFile = join(root, 'site.sqlite')
    const s = await site({ sqliteFile, nodeId: 'node-a' })
    const other = await bootServer({
      keepDatabase: true,
      config: {
        ...configOf(s.root),
        componentsCacheDir: join(s.root, '.cache', 'other'),
        sqliteFile,
        nodeId: 'node-b',
      },
    })
    const becomes = async (wanted: string) => {
      let ran: string | null = null
      for (let n = 0; n < 60 && ran !== wanted; n++) {
        await other.poll()
        ran = await s.ran('/shop/x', other)
        if (ran !== wanted) await Bun.sleep(250)
      }
      expect(ran).toBe(wanted)
    }
    try {
      await becomes('Old shop > Region')
      expect((await s.turn('Region', false)).status).toBe(200)
      await becomes('Old shop')
      expect((await s.make('c.ts', marks('C'))).status).toBe(201)
      await becomes('Old shop > C')
    } finally {
      await other.close()
    }
  })
})

describe('the command line', () => {
  const CONFIG = `import { defineConfig } from '@crombolo/crombolo'
import { componentMiddleware } from '@crombolo/crombolo/middleware'

export default defineConfig({
  middleware: {
    request: [
      { name: 'Security headers', handle: (_request, next) => next() },
      componentMiddleware(),
    ],
  },
})
`
  const here = (files: Record<string, string> = {}): LocalSite => {
    const made = localSite('middleware-cli')
    dirs.push(made.dir)
    writeFileSync(join(made.dir, 'package.json'), '{ "name": "site", "type": "module" }\n')
    writeFiles(made.dir, { 'crombolo.config.ts': CONFIG, ...files })
    return made
  }
  const json = (made: LocalSite, args: string[], extra: Record<string, string> = {}) => {
    const ran = cli(made, [...args, '-o', 'json'], extra)
    const text = ran.out || ran.err
    return { ...ran, said: text.trim().startsWith('{') ? JSON.parse(text) : text }
  }

  test('components new middleware/<name> writes one that passes the checks, in each stage', async () => {
    const made = here()
    const ran = json(made, ['components', 'new', 'middleware/oldShop', '--stage', 'request'])
    expect(ran.code, ran.err).toBe(0)
    expect(ran.said).toMatchObject({
      created: 'components/middleware/oldShop.ts',
      middleware: true,
      route: false,
    })
    const text = (name: string) =>
      readFileSync(join(made.config.componentsDir, 'middleware', `${name}.ts`), 'utf8')
    expect(text('oldShop')).toContain('defineRequestMiddleware(')
    const paged = cli(made, ['components', 'new', 'middleware/shop/views', '--stage', 'page'])
    expect(paged.code, paged.err).toBe(0)
    expect(paged.out).toContain('lists componentMiddleware() in middleware.page')
    expect(text('shop/views')).toContain('definePageMiddleware(')
    expect(cli(made, ['components', 'new', 'middleware/legacy', '--stage', 'route']).code).toBe(0)
    expect(text('legacy')).toContain("stage: 'route'")
    const { middleware, problems } = await loadMiddleware(made.config.componentsDir)
    expect(problems).toEqual([])
    expect(middleware).toHaveLength(3)
    const checked = json(made, ['components', 'check'])
    expect(checked.said.problems).toEqual([])
    expect(checked.said.middlewareNotRun).toHaveLength(2)

    const refused = (...args: string[]) => cli(made, ['components', 'new', ...args]).err
    expect(refused('middleware/oldShop')).toContain('There is already a middleware oldShop.ts.')
    expect(refused('middleware/a.b')).toContain(ACTION_NAME_SAID)
    expect(refused('--folder', 'middleware/x')).toContain('one file, not a folder')
    expect(refused('routes/x', '--stage', 'page')).toContain('--stage is for a middleware')
    expect(refused('middleware/x', '--stage', 'early')).toContain('--stage')
  }, 60_000)

  test('components list --middleware lists what the row does', () => {
    const made = here({
      'components/middleware/oldShop.ts': marks('Old shop', "matcher: '/shop/:path*', order: 10"),
      'components/middleware/legacy.ts': LEGACY,
    })
    const { said } = json(made, ['components', 'list', '--middleware'])
    expect(said.items).toEqual([
      expect.objectContaining({ middleware: ['Security headers'], from: 'crombolo.config.ts' }),
      expect.objectContaining({
        path: 'components/middleware/oldShop.ts',
        middleware: ['Old shop'],
        stage: 'request',
        matcher: ['/shop/:path*'],
        order: 10,
        on: true,
        notRun: null,
        from: 'oldShop.ts',
      }),
      expect.objectContaining({ middleware: ['Legacy paths'], stage: 'route', notRun: 'stage' }),
    ])
    const { out } = cli(made, ['components', 'list', '--middleware'])
    expect(out).toContain('RUNS FOR')
    expect(out).toContain('Not run')
    expect(json(made, ['components', 'list']).said.items).toContainEqual(
      expect.objectContaining({
        alias: 'middleware/oldShop',
        kind: 'middleware',
        middleware: ['Old shop'],
      }),
    )
    const none = here({ 'crombolo.config.ts': 'export default {}\n' })
    expect(cli(none, ['components', 'list', '--middleware']).out).toContain('has no middleware')
  }, 60_000)

  test('components check and upgrade check name ordinary code kept there, and what to do', () => {
    const made = here({ 'components/middleware/helpers.ts': 'export const format = String\n' })
    const { code, said } = json(made, ['components', 'check'])
    expect(code).toBe(20)
    expect(JSON.stringify(said.problems)).toContain('is not a middleware')
    const upgrade = json(made, ['upgrade', 'check'])
    expect(upgrade.code).not.toBe(0)
    expect(upgrade.out + upgrade.err).toContain('components/middleware/helpers.ts')
    expect(upgrade.out + upgrade.err).toContain('components/shared/')
  }, 60_000)

  test('components middleware disable and enable turn one off and on, code locked or not', async () => {
    const made = here({ 'components/middleware/region.ts': marks('Region') })
    await (await serveSite(made)).server.close()
    const locked = { CROMBOLO_CODE: 'locked' }
    const turn = (does: string, name: string) =>
      json(made, ['components', 'middleware', does, name], locked)
    const off = turn('disable', 'region')
    expect(off.code, off.err).toBe(0)
    expect(off.said).toMatchObject({ name: 'Region', on: false, changed: true, notRun: 'off' })
    expect(turn('disable', 'Region').said).toMatchObject({ changed: false })
    const items = json(made, ['components', 'list', '--middleware']).said.items
    expect(items[1]).toMatchObject({ middleware: ['Region'], on: false, notRun: 'off' })
    expect(turn('enable', 'Region').said).toMatchObject({ on: true, changed: true, notRun: null })
    expect(turn('disable', 'Nothing').code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(turn('disable', 'Security headers').err).toContain("listed in the site's own files")
  }, 90_000)

  test('and with --profile, on the hosted site; one from before says it needs upgrading', async () => {
    const s = await site({
      cliTokens: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'content',
      },
    })
    const listening = Bun.serve({ port: 0, fetch: (request) => s.h.server.fetch(request) })
    const old: ReturnType<typeof Bun.serve> = Bun.serve({
      port: 0,
      fetch: async (request): Promise<Response> => {
        const { pathname, search } = new URL(request.url)
        const answer = await s.h.server.fetch(
          new Request(`http://localhost:${listening.port}${pathname}${search}`, request),
        )
        if (pathname !== '/.well-known/crombolo-remote') return answer
        // Every address it names is its own.
        const found = JSON.parse(
          (await answer.text()).replaceAll(`:${listening.port}`, `:${old.port}`),
        ) as { capabilities: string[] }
        return Response.json({
          ...found,
          capabilities: found.capabilities.filter((one) => one !== 'component-middleware'),
        })
      },
    })
    try {
      const profiles = join(s.root, 'profiles')
      writeFileSync(
        profiles,
        `[prod]\nurl = "http://localhost:${listening.port}"\n\n[old]\nurl = "http://localhost:${old.port}"\n`,
      )
      const { token } = (await (
        await s.h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'ci' })
      ).json()) as { token: string }
      // Spawned, not run synchronously: the server answering it is in this process.
      const run = async (profile: string, does: string, name: string) => {
        const proc = Bun.spawn(
          [
            'bun',
            join(process.cwd(), 'packages/cli/bin/crombolo.ts'),
            ...['components', 'middleware', does, name, '--profile', profile, '-o', 'json'],
          ],
          {
            cwd: s.root,
            stdin: 'ignore',
            stdout: 'pipe',
            stderr: 'pipe',
            env: {
              ...(process.env as Record<string, string>),
              CROMBOLO_PROFILES_FILE: profiles,
              CROMBOLO_TOKEN: token,
            },
          },
        )
        const [out, err, code] = await Promise.all([
          new Response(proc.stdout).text(),
          new Response(proc.stderr).text(),
          proc.exited,
        ])
        return { code, out, err }
      }
      const off = await run('prod', 'disable', 'Region')
      expect(off.code, off.err).toBe(0)
      expect(JSON.parse(off.out)).toMatchObject({ name: 'Region', on: false, changed: true })
      expect(await s.ran()).toBe('Old shop')
      expect((await run('prod', 'enable', 'Region')).code).toBe(0)
      expect(await s.ran()).toBe('Old shop > Region')
      expect((await run('prod', 'disable', 'Nothing')).code).toBe(ERROR_KINDS.not_found.exitCode)
      expect((await run('old', 'disable', 'Region')).err).toContain('needs a newer crombolo')
      expect(await s.ran()).toBe('Old shop > Region')
    } finally {
      listening.stop(true)
      old.stop(true)
    }
  }, 90_000)

  test('a new site’s config lists it for request and page, and one added there runs', async () => {
    const files = scaffoldFiles({ siteName: 'New' })
    expect(files.map(({ path }) => path)).toContain('components/middleware/.gitkeep')
    const text = files.find(({ path }) => path === 'crombolo.config.ts')?.text as string
    const root = folder({
      'crombolo.config.ts': text,
      'components/middleware/region.ts': marks('Region'),
    })
    const { default: config } = await import(join(root, 'crombolo.config.ts'))
    expect(Object.keys(config.middleware)).toEqual(['request', 'page'])
    const h = await signedInServer({
      config: { ...configOf(root), middleware: config.middleware },
    })
    open.push(h)
    const answer = await h.server.fetch(new Request(`${ORIGIN}/x`))
    expect(answer.headers.get('x-ran')).toBe('Region')
  })
})
