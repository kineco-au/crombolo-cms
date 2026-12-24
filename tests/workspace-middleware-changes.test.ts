/**
 * Story 771: a workspace's Middleware row and what it saves, moves and turns on for itself; its
 * modules following Main's; and what a merge does to the site's middleware: said, refused, and run.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { MiddlewareStage } from '@crombolo/common'
import {
  readKeyValue,
  WorkspaceFileRepository,
  WorkspaceRepository,
  workspaceMiddlewareKey,
} from '@crombolo/data'
import type { LoadedMiddleware } from '@crombolo/render'
import { middlewareChanges, runsEverywhere } from '../packages/server/src/middleware-changes.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signInAsGroup } from './support/harness.ts'
import { LISTED, marks, middlewareSite } from './support/workspace-middleware.ts'
import { closeSites, type RoutesSite, WORKSPACES } from './support/workspace-routes.ts'

afterEach(closeSites)

const API = `${BACKOFFICE}/crombolo/api/middleware`
const MARK = '/middleware/mark.ts'
const MARK_PATH = 'components/middleware/mark.ts'

interface Listed {
  modules: Array<{ path: string }>
  middleware: Array<{ name: string; on: boolean; notRun: string | null; offInMain?: true }>
  editable: boolean
  foldersEditable: boolean
  readOnlyBecause: string | null
  switchable: boolean
}
interface Diffed {
  middleware: Array<{
    name: string
    change: string
    stage: string
    says: string
    badges: string[]
  }>
}

const list = async (s: RoutesSite, key?: string) =>
  (await (await s.need(s.send('GET', API, undefined, key))).json()) as Listed
const names = async (s: RoutesSite, key?: string) =>
  (await list(s, key)).middleware.map(({ name }) => name)
const turn = (s: RoutesSite, name: string, on: boolean, key?: string, who?: Harness) =>
  s.send('PUT', `${API}/switch`, { name, on }, key, who)
const move = (s: RoutesSite, name: string, direction: string, key?: string) =>
  s.send('POST', `${API}/move`, { name, direction }, key)
const live = async (s: RoutesSite) =>
  (await s.h.server.fetch(new Request(`${ORIGIN}/`))).headers.get('x-ran')
const ranOn = async (there: { fetch: (path: string) => Promise<Response> }) =>
  (await there.fetch('/')).headers.get('x-ran')
const merge = async (s: RoutesSite, key: string) => {
  const response = await s.send('POST', `${WORKSPACES}/${key}/publish`, {
    accept: ['file-removed'],
  })
  return { status: response.status, says: await response.text() }
}
const diff = async (s: RoutesSite, key: string) =>
  ((await (await s.need(s.send('GET', `${WORKSPACES}/${key}/diff`))).json()) as Diffed).middleware
const read = (s: RoutesSite, path: string) => readFileSync(join(s.root, path), 'utf8')
const recordOf = (s: RoutesSite, key: string) => readKeyValue(s.db, workspaceMiddlewareKey(key))

const loaded = (
  name: string,
  { file = `components/middleware/${name}.ts`, stage = 'request', ...options } = {} as {
    file?: string
    stage?: string
    matcher?: string
  },
): LoadedMiddleware =>
  ({
    middleware: { name, stage: stage as MiddlewareStage, handle: () => {}, ...options },
    file,
    exported: 'it',
  }) as never

const changes = (
  before: LoadedMiddleware[],
  after: LoadedMiddleware[],
  more: Partial<Parameters<typeof middlewareChanges>[0]> = {},
) =>
  middlewareChanges({
    before,
    after,
    off: new Set(),
    tried: new Set(),
    written: new Set(after.map(({ file }) => file)),
    chain: LISTED,
    on: true,
    ...more,
  })

describe('what a merge does to middleware', () => {
  test('one that runs on every page is told from one that does not', () => {
    for (const every of [undefined, '/(.*)', ['/', '/:any*']])
      expect([every, runsEverywhere(every)]).toEqual([every, true])
    // `/:path*` is every page but the home page.
    for (const some of [
      '/:path*',
      '/shop/:path*',
      '/',
      '/:one',
      { source: '/(.*)', has: [{ type: 'header' as const, key: 'x-a' }] },
    ])
      expect([some, runsEverywhere(some)]).toEqual([some, false])
  })

  test('added, taken away, and changed in stage, matcher or name; its code alone says nothing', () => {
    const said = changes(
      [
        loaded('Same'),
        loaded('Gone', { stage: 'page' }),
        loaded('Shop', { matcher: '/shop' }),
        loaded('Old', { file: 'components/middleware/a.ts', matcher: '/a' }),
      ],
      [
        loaded('Same'),
        loaded('Shop', { stage: 'route' }),
        loaded('New name', { file: 'components/middleware/a.ts', matcher: '/a' }),
        loaded('Fresh', { matcher: '/b' }),
      ],
    )
    expect(said.map(({ name, change, says, badges }) => [name, change, says, badges])).toEqual([
      ['Gone', 'removed', 'Page', []],
      ['Shop', 'changed', 'Route, was Request, /shop', ['Runs on every page']],
      ['New name', 'changed', 'Request, /a, was Old', []],
      ['Fresh', 'added', 'Request, /b', []],
    ])
  })

  test('a stage’s new order, one the config does not list, and one off', () => {
    const [a, b, c] = [loaded('A'), loaded('B'), loaded('C', { stage: 'page' })]
    expect(changes([a, b, c], [b, a, c])).toEqual([
      { name: 'Order', change: 'order', stage: 'request', says: 'Request: B, A', badges: [] },
    ])
    expect(changes([], [c], { chain: { request: LISTED.request } })[0]?.badges).toEqual([
      'Runs on every page',
      'Not run',
    ])
    expect(changes([a], [a], { off: new Set([a]) })[0]?.badges).toEqual(['Stays off'])
    expect(changes([a], [a], { off: new Set([a]), written: new Set() })).toEqual([])
  })
})

describe(`a workspace's Middleware row (${dialectUnderTest}, story 771)`, () => {
  test('lists its own; made, saved, moved, renamed and deleted there, Main untouched', async () => {
    const s = await middlewareSite()
    const before = read(s, MARK_PATH)
    const key = await s.workspace('Spring')
    expect(await names(s, key)).toEqual(['Main'])
    await s.need(s.save(MARK, marks('Own', 'order: 10'), key))
    await s.need(s.save('/middleware/extra.ts', marks('Extra', 'order: 20'), key))
    expect(await list(s, key)).toMatchObject({
      editable: true,
      foldersEditable: false,
      readOnlyBecause: null,
      switchable: false,
    })
    expect(await names(s, key)).toEqual(['Own', 'Extra'])
    const there = await s.browser(key)
    expect(await ranOn(there)).toBe('Own > Extra')

    await s.need(move(s, 'Extra', 'up', key))
    expect(await names(s, key)).toEqual(['Extra', 'Own'])
    expect(await ranOn(there)).toBe('Extra > Own')
    await s.need(move(s, 'Extra', 'down', key))
    expect(await ranOn(there)).toBe('Own > Extra')

    const text = await s.need(s.send('GET', `${API}?module=extra.ts`, undefined, key))
    expect(((await text.json()) as { content: string }).content).toContain("'Extra'")
    expect((await s.send('GET', `${API}?module=extra.ts`)).status).toBe(404)
    await s.need(
      s.send('PUT', `${s.file('/middleware/extra.ts')}/rename`, { name: 'more.ts' }, key),
    )
    expect((await list(s, key)).modules.map(({ path }) => path).sort()).toEqual([
      'mark.ts',
      'more.ts',
    ])
    await s.need(s.send('DELETE', s.file('/middleware/more.ts'), undefined, key))
    expect(await ranOn(there)).toBe('Own')

    expect(await names(s)).toEqual(['Main'])
    expect(read(s, MARK_PATH)).toBe(before)
    expect(existsSync(join(s.root, 'components/middleware/extra.ts'))).toBe(false)
    expect(await live(s)).toBe('Main')
  }, 60_000)

  test('a save that would not run is refused; folders are Main’s; none without Code', async () => {
    const s = await middlewareSite()
    const key = await s.workspace('Spring')
    const clash = await s.save('/middleware/twice.ts', marks('Main'), key)
    expect(clash.status).toBe(400)
    expect(await clash.text()).toContain('Main')
    expect((await s.save('/middleware/bad.ts', "throw new Error('no')\n", key)).status).toBe(400)
    expect(await names(s, key)).toEqual(['Main'])
    expect((await s.send('POST', `${API}/folders`, { path: 'x' }, key)).status).toBe(409)

    await s.need(turn(s, 'Main', false))
    const writer = await signInAsGroup(s.h, 'writer')
    expect((await s.send('GET', API, undefined, key, writer)).status).toBe(403)
    expect((await turn(s, 'Main', true, key, writer)).status).toBe(403)
    const body = { name: 'Main', direction: 'up' }
    expect((await s.send('POST', `${API}/move`, body, key, writer)).status).toBe(403)
    expect(await recordOf(s, key)).toBeFalsy()
    await writer.db.close().catch(() => {})
  }, 60_000)
})

describe(`one off live, in a workspace (${dialectUnderTest}, story 771)`, () => {
  test('is off there until turned on for it alone, audited, and follows the live site again', async () => {
    const s = await middlewareSite()
    const key = await s.workspace('Spring', { '/middleware/own.ts': marks('Own', 'order: 1') })
    const other = await s.workspace('Summer')
    const spring = await s.browser(key)
    const summer = await s.browser(other)
    const refused = await turn(s, 'Main', false, key)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('is on in Main')

    await s.need(turn(s, 'Main', false))
    expect([await live(s), await ranOn(spring), await ranOn(summer)]).toEqual([null, 'Own', null])
    expect((await list(s, key)).middleware.find(({ name }) => name === 'Main')).toMatchObject({
      on: false,
      notRun: 'off',
      offInMain: true,
    })

    const on = await (await s.need(turn(s, 'main', true, key))).json()
    expect(on).toMatchObject({
      changed: true,
      workspace: 'Spring',
      middleware: { name: 'Main', on: true, notRun: null },
    })
    expect(await (await turn(s, 'Main', true, key)).json()).toMatchObject({ changed: false })
    expect([await live(s), await ranOn(spring), await ranOn(summer)]).toEqual([
      null,
      'Own > Main',
      null,
    ])
    const audited = await s.db.q
      .selectFrom('audit_entry')
      .selectAll()
      .where('entity_type', '=', 'Workspace')
      .where('entity_key', '=', key)
      .where('action', '=', 'Enable')
      .execute()
    expect(audited).toHaveLength(1)

    // Renamed there, it is still the one that was turned on, and still the one off live.
    await s.need(s.save(MARK, marks('Renamed'), key))
    expect(await ranOn(spring)).toBe('Own > Renamed')
    await s.need(turn(s, 'Renamed', false, key))
    expect(await ranOn(spring)).toBe('Own')
    await s.need(turn(s, 'Main', true))
    expect([await live(s), await ranOn(spring)]).toEqual(['Main', 'Own > Renamed'])
  }, 90_000)

  test('is turned on while code is locked, and never in one waiting or closed', async () => {
    const s = await middlewareSite()
    await s.need(turn(s, 'Main', false))
    const key = await s.workspace('Spring')
    const locked = s.h.server.config as { schemaWritable: boolean }
    const was = locked.schemaWritable
    locked.schemaWritable = false
    try {
      expect((await turn(s, 'Main', true, key)).status).toBe(200)
    } finally {
      locked.schemaWritable = was
    }
    expect(await recordOf(s, key)).toContain('Main')
    await s.need(s.send('DELETE', `${WORKSPACES}/${key}`))
    expect(await recordOf(s, key)).toBeFalsy()
    expect((await turn(s, 'Main', true, key)).ok).toBe(false)
    expect((await turn(s, 'Main', true, crypto.randomUUID())).status).toBe(404)
    expect(await live(s)).toBeNull()
  }, 60_000)

  test('stays off after the merge, whatever it is called now, and the merge says so', async () => {
    const s = await middlewareSite()
    await s.need(turn(s, 'Main', false))
    const key = await s.workspace('Spring', { [MARK]: marks('Renamed') })
    await s.need(turn(s, 'Renamed', true, key))
    const there = await s.browser(key)
    expect(await ranOn(there)).toBe('Renamed')
    expect(await diff(s, key)).toEqual([
      {
        name: 'Renamed',
        change: 'changed',
        stage: 'request',
        says: 'Request, was Main',
        badges: ['Stays off'],
      },
    ])
    expect(await merge(s, key)).toMatchObject({ status: 200 })
    expect(read(s, MARK_PATH)).toContain("'Renamed'")
    expect(await live(s)).toBeNull()
    expect((await list(s)).middleware[0]).toMatchObject({ name: 'Renamed', on: false })
    expect(await recordOf(s, key)).toBeFalsy()
    await s.need(turn(s, 'Renamed', true))
    expect(await live(s)).toBe('Renamed')
  }, 60_000)

  test('one the workspace only runs itself is said to stay off too', async () => {
    const s = await middlewareSite()
    await s.need(turn(s, 'Main', false))
    const key = await s.workspace('Spring')
    await s.need(turn(s, 'Main', true, key))
    expect(await diff(s, key)).toMatchObject([{ name: 'Main', badges: ['Stays off'] }])
  }, 60_000)
})

describe(`a workspace's middleware as files (${dialectUnderTest}, story 771)`, () => {
  test('one it changed is marked, compared, in conflict, undone, updated and copied', async () => {
    const s = await middlewareSite()
    const key = await s.workspace('Spring', { [MARK]: marks('Own') })
    const other = await s.workspace('Summer')
    const at = `${WORKSPACES}/${key}/changes`
    expect(await (await s.need(s.send('GET', `${WORKSPACES}/${key}/marks`))).text()).toContain(
      'mark.ts',
    )
    await s.need(s.send('POST', `${at}/copy`, { to: other, path: MARK_PATH, confirm: true }))
    expect(await ranOn(await s.browser(other))).toBe('Own')

    await s.need(s.save(MARK, marks('Main again')))
    const compared = await s.need(s.send('GET', `${at}/diff?path=${encodeURIComponent(MARK_PATH)}`))
    expect(await compared.text()).toContain('Main again')
    const stopped = await merge(s, key)
    expect(stopped.status).toBe(409)
    expect(stopped.says).toContain('was changed in both the workspace and Main')
    expect(await live(s)).toBe('Main again')

    const there = await s.browser(key)
    expect(await ranOn(there)).toBe('Own')
    await s.need(s.send('DELETE', at, { path: MARK_PATH }))
    expect(await ranOn(there)).toBe('Main again')
    await s.need(
      s.send('POST', `${WORKSPACES}/${other}/files/resolve`, { path: MARK_PATH, side: 'theirs' }),
    )
    expect(await ranOn(await s.browser(other))).toBe('Main again')
  }, 90_000)

  test('one opened before it held middleware has Main’s, from its first request', async () => {
    const s = await middlewareSite()
    const key = await s.workspace('Spring', { '/x.tsx': 'export default () => <b>x</b>\n' })
    await s.db.q.deleteFrom('workspace_file').where('path', '=', MARK_PATH).execute()
    expect(await ranOn(await s.browser(key))).toBe('Main')
  }, 60_000)
})

describe(`merging a workspace's middleware (${dialectUnderTest}, story 771)`, () => {
  test('is said first, and runs at once on the live site', async () => {
    const s = await middlewareSite({
      files: { 'components/middleware/gone.ts': marks('Gone', 'order: 5', 'page') },
    })
    const key = await s.workspace('Spring', {
      '/middleware/new.ts': marks('New', 'order: 1'),
      '/middleware/shop.ts': marks('Shop', "matcher: '/shop/:path*'", 'page'),
    })
    await s.need(s.send('DELETE', s.file('/middleware/gone.ts'), undefined, key))
    expect((await diff(s, key)).map((m) => [m.name, m.change, m.says, m.badges])).toEqual([
      ['Gone', 'removed', 'Page', []],
      ['New', 'added', 'Request', ['Runs on every page']],
      ['Shop', 'added', 'Page, /shop/:path*', []],
    ])
    expect(await live(s)).toBe('Main > Gone')
    expect(await merge(s, key)).toMatchObject({ status: 200 })
    expect(await live(s)).toBe('New > Main')
  }, 60_000)

  test('is refused, nothing written, where Main’s middleware would not load after it', async () => {
    const s = await middlewareSite({
      files: { 'components/words.ts': "export const word = 'a'\n" },
    })
    const key = await s.workspace('Spring', {
      '/middleware/words.ts': `import { word } from '../words.ts'
${marks('Words', 'order: word.length')}`,
      '/middleware/other.ts': marks('Other'),
    })
    await s.need(s.save('/words.ts', "export const other = 'a'\n"))
    const refused = await merge(s, key)
    expect(refused.status).toBe(409)
    expect(refused.says).toContain('middleware/words.ts')
    for (const file of ['words.ts', 'other.ts'])
      expect(existsSync(join(s.root, 'components/middleware', file))).toBe(false)
    expect(await live(s)).toBe('Main')
  }, 60_000)

  test('is refused where two would have one name, Main having gained it since', async () => {
    const s = await middlewareSite()
    const key = await s.workspace('Spring', { '/middleware/a.ts': marks('Same') })
    await s.need(s.save('/middleware/b.ts', marks('Same')))
    const refused = await merge(s, key)
    expect(refused.status).toBe(409)
    expect(refused.says).toContain('Same')
    expect(existsSync(join(s.root, 'components/middleware/a.ts'))).toBe(false)
    // As one saved around the checks.
    const held = await new WorkspaceRepository(s.db).byKey(key)
    await new WorkspaceFileRepository(s.db).write(
      held?.id as number,
      'components/middleware/a.ts',
      "throw new Error('no')\n",
    )
    expect((await merge(s, key)).status).toBe(409)
  }, 60_000)

  test('needs Code', async () => {
    const s = await middlewareSite()
    const key = await s.workspace('Spring', { '/middleware/new.ts': marks('New') })
    await s.need(s.send('PATCH', `${WORKSPACES}/${key}`, { visibility: 'editors' }))
    const editor = await signInAsGroup(s.h, 'editor')
    const refused = await s.send('POST', `${WORKSPACES}/${key}/publish`, {}, undefined, editor)
    expect(refused.ok).toBe(false)
    expect(await live(s)).toBe('Main')
    await editor.db.close().catch(() => {})
  }, 60_000)
})
