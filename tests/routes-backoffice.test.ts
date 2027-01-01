/**
 * Story 767: a site's routes in the back office and on the command line. The list of every
 * address the site answers, a module made, saved, renamed and deleted under an action's rules,
 * refused where the site's routes would not serve after it, and what a save asks first.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { loadRoutes } from '@crombolo/render'
import { routeScaffold } from '@crombolo/server'
import {
  addressesCount,
  afterCheck,
  answersWords,
  hiddenPages,
  lostRoutes,
  mayCallWords,
  ROUTES,
  routeChoices,
  routeQuiet,
  routesCount,
  routesReadOnlyWords,
  routesUnder,
  routeWord,
} from '../packages/backoffice-host/plugin/routes-model.js'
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
import { type LocalSite, localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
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

const RECORDS = `import { ok, route } from '@crombolo/common'

export const all = route('/api/records', { GET: () => ok('all') })

export const mine = route('/api/records/:id', {
  GET: () => ok('one'),
  POST: () => ok('saved'),
}, { members: { groups: ['Trade members'] } })
`

const one = (
  path: string,
  says: string,
  options = '{}',
) => `import { ok, route } from '@crombolo/common'

export const only = route('${path}', { GET: () => ok('${says}'), POST: () => ok('${says}') }, ${options})
`

const API = `${BACKOFFICE}/crombolo/api/routes`
const enc = encodeURIComponent

interface Listed {
  modules: Array<{ path: string; folder: string; routes: Array<{ address: string }> }>
  folders: string[]
  addresses: Array<{
    address: string
    methods: string[]
    callers: string
    off: string[]
    from: Record<string, string>
    hides: Array<{ name: string; url: string; key: string }>
  }>
  editable: boolean
  readOnlyBecause: string | null
}

async function site(config: Record<string, unknown> = {}, files: Record<string, string> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'routes-backoffice-'))
  dirs.push(root)
  writeFileSync(join(root, 'package.json'), '{ "name": "site", "type": "module" }\n')
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/routes/records.ts': RECORDS,
    ...files,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      ...config,
    },
  })
  open.push(h)
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const list = async (workspace?: string) =>
    (await (await send('GET', API, undefined, workspace)).json()) as Listed
  const file = (path: string) => `${V1}/partial-view/${enc(`/routes/${path}`)}`
  const save = (path: string, content: string) => send('PUT', file(path), { content })
  const make = (name: string, content: string, folder = '') =>
    send('POST', `${V1}/partial-view`, {
      name,
      parent: { path: folder ? `/routes/${folder}` : '/routes' },
      content,
    })
  const check = async (path: string, content: string) =>
    (await (await send('POST', `${API}/check`, { path, content })).json()) as {
      problems: string[]
      asks: Array<{ address: string; says: string }>
    }
  const get = async (path: string) => {
    const response = await h.server.fetch(new Request(`${ORIGIN}${path}`))
    return { status: response.status, body: await response.json().catch(() => undefined) }
  }
  const at = (path: string) => join(root, 'components', 'routes', path)
  /** A page published at the site's top. */
  const publish = async (name: string) => {
    const type = await new ContentTypeRepository(h.server.db).byAlias('contentPage')
    const created = await h.post(`${V1}/document`, {
      documentType: { id: type?.key },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
    return key
  }
  return { h, root, send, list, file, save, make, check, get, at, publish }
}

describe('the Routes row’s words', () => {
  test('its tree, its counts and what each row offers', () => {
    const list = {
      folders: ['shop'],
      modules: [
        { path: 'records.ts', folder: '', name: 'records.ts', routes: [{ address: '/a' }] },
        { path: 'shop/x.ts', folder: 'shop', name: 'x.ts', routes: [{ address: '/b' }] },
      ],
    }
    expect(routesUnder(list)).toEqual([
      { kind: 'folder', path: 'shop', name: 'shop' },
      { kind: 'module', path: 'records.ts', name: 'records.ts', count: 1 },
    ])
    expect(answersWords(list, 'shop')).toBe('Answers /b.')
    expect(answersWords(list, 'gone')).toBe('')
    expect([addressesCount(1), addressesCount(6)]).toEqual(['1 address', '6 addresses'])
    expect([routesCount(1), routesCount(2)]).toEqual(['1 route', '2 routes'])
    expect(mayCallWords({ callers: 'Anyone' })).toBe('Anyone may call it')
    expect(routeChoices('folder', '', true)[0]).toMatchObject({ label: 'New route', quick: true })
    expect(routeChoices('folder', '', false)).toEqual([])
    expect(ROUTES.moduleHref('shop/x.ts')).toBe(
      'section/content/structure/routes?module=shop%2Fx.ts',
    )
    expect(ROUTES.openedAt('/crombolo/section/content/structure/routes', '')).toEqual({
      kind: 'list',
    })
    expect(routesReadOnlyWords('locked')).toContain("can't be changed on this site")
    expect(routesReadOnlyWords(null)).toBeUndefined()
  })

  test('what a merge does to an address (story 769)', () => {
    const now = { methods: ['GET', 'POST'], callers: 'Members' }
    expect(routeWord({ change: 'added' })).toBe('Added')
    expect(routeWord({ change: 'removed' })).toBe('Taken away')
    expect(routeQuiet(now)).toBe('GET, POST, members')
    expect(routeQuiet({ ...now, was: { methods: ['GET'], callers: 'Anyone' } })).toBe(
      'GET, POST, members, was GET, anyone',
    )
    const lost = { address: '/a', accept: 'route-removed:/a' }
    expect(lostRoutes([{ address: '/b' }, lost])).toEqual([lost])
    expect(lostRoutes(undefined)).toEqual([])
  })

  test('the pages a row names, and how many more', () => {
    const hides = ['a', 'b', 'c', 'd'].map((name) => ({ name }))
    expect(hiddenPages({ hides })).toEqual({ pages: hides.slice(0, 3), more: 1 })
    expect(hiddenPages({ hides: [] })).toEqual({ pages: [], more: 0 })
  })

  test('what follows a check: the save, a question or the problem', () => {
    const asks = [{ address: '/x', says: 'has no rate limit' }]
    expect(afterCheck({ ok: true, problems: [], asks: [] })).toEqual({ next: 'save' })
    expect(afterCheck({ ok: true, problems: [], asks })).toEqual({ next: 'ask', asks })
    expect(afterCheck({ ok: true, problems: ['a', 'b'], asks: [] })).toEqual({
      next: 'problem',
      message: 'a\nb',
    })
    // Refused for the person: the save says why. Anything else is not saved unasked.
    expect(afterCheck({ ok: false, status: 403 })).toEqual({ next: 'save' })
    expect(afterCheck({ ok: false, status: 500 }).next).toBe('problem')
  })
})

describe('the list', () => {
  test('is every address, with who may call it, what is off, where from and the page it hides', async () => {
    const s = await site(
      {},
      {
        'components/routes/feeds/news.ts': one(
          '/news-feed',
          'feed',
          '{ csrf: false, rateLimit: false, cors: true, members: true }',
        ),
      },
    )
    // The first page at the top is the home page, at /.
    await s.publish('Home')
    const key = await s.publish('News feed')
    const { addresses, modules, folders, editable } = await s.list()
    expect(editable).toBe(true)
    expect(folders).toEqual(['feeds'])
    expect(modules.map(({ path, routes }) => [path, routes.length])).toEqual([
      ['feeds/news.ts', 1],
      ['records.ts', 2],
    ])
    expect(addresses).toEqual([
      {
        address: '/api/records',
        methods: ['GET'],
        callers: 'Anyone',
        off: [],
        from: { kind: 'site', module: 'records.ts', name: 'all' },
        hides: [],
      },
      {
        address: '/api/records/:id',
        methods: ['GET', 'POST'],
        callers: 'Trade members',
        off: [],
        from: { kind: 'site', module: 'records.ts', name: 'mine' },
        hides: [],
      },
      {
        address: '/news-feed',
        methods: ['GET', 'POST'],
        callers: 'Members',
        off: ['Takes posts from other sites', 'No rate limit', 'Answers other origins'],
        from: { kind: 'site', module: 'feeds/news.ts', name: 'only' },
        hides: [{ key, name: 'News feed', url: '/news-feed' }],
      },
    ])
  })

  test('a module is read by its path, and nothing outside the folder', async () => {
    const s = await site()
    const read = (path: string) => s.send('GET', `${API}?module=${enc(path)}`)
    expect(await (await read('records.ts')).json()).toMatchObject({ content: RECORDS })
    expect((await read('../content-types/contentPage.type.ts')).status).toBe(404)
    expect(await (await s.send('GET', `${API}?new`)).json()).toMatchObject({
      content: routeScaffold(),
    })
  })
})

describe('changing a route in the back office', () => {
  test('one is made, saved, renamed and deleted, answering at once and audited', async () => {
    const s = await site()
    expect((await s.make('hooks.ts', one('/hooks', 'first'))).status).toBe(201)
    expect((await s.get('/hooks')).body).toBe('first')
    expect((await s.save('hooks.ts', one('/hooks', 'second'))).status).toBe(200)
    expect((await s.get('/hooks')).body).toBe('second')
    expect((await s.send('PUT', `${s.file('hooks.ts')}/rename`, { name: 'in.ts' })).status).toBe(
      201,
    )
    expect(existsSync(s.at('in.ts'))).toBe(true)
    expect((await s.get('/hooks')).body).toBe('second')
    expect((await s.send('DELETE', s.file('in.ts'))).status).toBe(200)
    expect((await s.get('/hooks')).status).toBe(404)
    const audited = await s.h.server.db.q
      .selectFrom('audit_entry')
      .select(['action'])
      .where('entity_type', '=', 'PartialView')
      .execute()
    expect(audited.length).toBeGreaterThanOrEqual(4)
  })

  test('every node answers with what one saved', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'routes-node-'))
    dirs.push(root)
    const sqliteFile = join(root, 'site.sqlite')
    const s = await site({ sqliteFile, nodeId: 'node-a' })
    const other = await bootServer({
      eachPublished: true,
      keepDatabase: true,
      config: {
        siteDir: s.root,
        schemaDir: join(s.root, 'schema'),
        componentsDir: join(s.root, 'components'),
        componentsCacheDir: join(s.root, '.cache', 'other'),
        sqliteFile,
        nodeId: 'node-b',
      },
    })
    try {
      const there = async () =>
        (await other.fetch(new Request(`${ORIGIN}/hooks`))).json().catch(() => undefined)
      expect((await s.make('hooks.ts', one('/hooks', 'saved'))).status).toBe(201)
      let answered: unknown
      for (let n = 0; n < 60 && answered !== 'saved'; n++) {
        await other.poll()
        answered = await there()
        if (answered !== 'saved') await Bun.sleep(250)
      }
      expect(answered).toBe('saved')
    } finally {
      await other.close()
    }
  })

  test('one that would not serve is refused, naming the route, and nothing written or changed', async () => {
    const s = await site()
    const refused = async (content: string, says: string) => {
      const response = await s.make('new.ts', content)
      expect(response.status).toBe(400)
      expect(((await response.json()) as { detail: string }).detail).toContain(says)
      expect(existsSync(s.at('new.ts'))).toBe(false)
      expect((await s.check('new.ts', content)).problems.join('\n')).toContain(says)
    }
    await refused(one('/umbraco/x', 'x'), '"/umbraco/x" is under one of crombolo')
    await refused(one('/api/records', 'x'), 'both claim the route "/api/records"')
    await refused(one('/api/:type/new', 'x'), 'neither is more exact')
    await refused('export const format = String\n', '"format" is not a route')
    await refused('export default 1\n', 'default export')
    const broken = await s.make('new.ts', 'export const x = (\n')
    expect(broken.status).toBe(400)
    expect(await broken.json()).toMatchObject({ operationStatus: 'DoesNotCompile' })

    expect((await s.save('records.ts', one('/umbraco/x', 'x'))).status).toBe(400)
    expect(readFileSync(s.at('records.ts'), 'utf8')).toBe(RECORDS)
    expect((await s.get('/api/records')).body).toBe('all')
  })

  test('a route broken in Main stops a publish of code, the site answering as it did (story 1283)', async () => {
    const s = await site()
    writeFileSync(s.at('helpers.ts'), 'export const format = String\n')
    const refused = await s.make('b.ts', one('/b', 'b'))
    expect(refused.status).toBe(409)
    expect(existsSync(s.at('b.ts'))).toBe(false)
    // The site keeps answering as it did until that file is put right, which a delete does.
    expect((await s.get('/api/records')).body).toBe('all')
    expect((await s.send('DELETE', s.file('helpers.ts'))).status).toBe(200)
    expect((await s.make('b.ts', one('/b', 'b'))).status).toBe(201)
    expect((await s.get('/b')).body).toBe('b')
  })

  describe('beside a file broken in Main before it (story 1283)', () => {
    const BROKEN = 'export const format = String\n'
    const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
    const workspaceOf = async (s: Awaited<ReturnType<typeof site>>, name = 'Spring') => {
      const opened = await s.h.post(WORKSPACES, { name })
      expect(opened.status).toBe(201)
      const { key } = (await opened.json()) as { key: string }
      const wrote = async (answer: Promise<Response>) => {
        const done = await answer
        expect(done.ok, await done.clone().text()).toBe(true)
      }
      return {
        make: (name: string, content: string) =>
          wrote(
            s.send(
              'POST',
              `${V1}/partial-view`,
              { name, parent: { path: '/routes' }, content },
              key,
            ),
          ),
        save: (name: string, content: string) =>
          wrote(s.send('PUT', s.file(name), { content }, key)),
        removeShared: (name: string) =>
          wrote(s.send('DELETE', `${V1}/partial-view/${enc(`/shared/${name}`)}`, undefined, key)),
        /** A file of Main's that the workspace may not have yet, as it is to be. */
        mend: async (name: string, content: string) => {
          const saved = await s.send('PUT', s.file(name), { content }, key)
          if (saved.ok) return
          const made = { name, parent: { path: '/routes' }, content }
          await wrote(s.send('POST', `${V1}/partial-view`, made, key))
        },
        makeType: (alias: string) =>
          wrote(
            s.send(
              'POST',
              `${V1}/document-type`,
              {
                id: crypto.randomUUID(),
                alias,
                name: alias,
                icon: 'icon-document',
                allowedAsRoot: true,
                variesByCulture: false,
                variesBySegment: false,
                isElement: false,
                containers: [],
                properties: [],
                compositions: [],
                allowedDocumentTypes: [],
                cleanup: { preventCleanup: false },
                allowedTemplates: [],
              },
              key,
            ),
          ),
        publish: async (accepted: string[] = [], rehearse = false) => {
          const answer = await s.h.post(`${WORKSPACES}/${key}/publish`, { accepted, rehearse })
          return {
            status: answer.status,
            said: (await answer.json()) as { warnings?: string[]; blockers?: string[] },
          }
        },
      }
    }

    const PUT_RIGHT = 'You can put it right in this workspace, then publish.'

    test('a sound route is refused whole beside a broken one, and goes once it is mended there', async () => {
      const s = await site()
      const spring = await workspaceOf(s)
      writeFileSync(s.at('helpers.ts'), BROKEN)
      await spring.make('b.ts', one('/b', 'b'))
      for (const rehearse of [true, false]) {
        const { status, said } = await spring.publish([], rehearse)
        expect(status).toBe(409)
        expect(said.blockers?.join(' ')).toContain('components/routes/helpers.ts is broken')
        expect(said.blockers?.join(' ')).toContain('"format" is not a route')
        expect(said.blockers?.join(' ')).toContain(PUT_RIGHT)
      }
      expect(existsSync(s.at('b.ts'))).toBe(false)
      // The workspace was opened with the file as it was before, or without it.
      await spring.mend('helpers.ts', one('/mended', 'mended'))
      for (const rehearse of [true, false]) {
        const { status, said } = await spring.publish([], rehearse)
        expect(status, JSON.stringify(said)).toBe(200)
        expect(said.warnings).toBeUndefined()
      }
      expect((await s.get('/b')).body).toBe('b')
      expect((await s.get('/mended')).body).toBe('mended')
    })

    test('a type is published beside it, and the answer names the file', async () => {
      const s = await site()
      const spring = await workspaceOf(s)
      writeFileSync(s.at('helpers.ts'), BROKEN)
      await spring.makeType('leaflet')
      for (const rehearse of [true, false]) {
        const { status, said } = await spring.publish([], rehearse)
        expect(status, JSON.stringify(said)).toBe(200)
        expect(said.warnings?.join(' ')).toContain(
          'components/routes/helpers.ts was broken before this was published: "format" is not a route',
        )
      }
      expect(existsSync(join(s.root, 'components/content-types/leaflet.type.ts'))).toBe(true)
    })

    test('a route is published beside a broken component, and answers', async () => {
      const s = await site()
      const spring = await workspaceOf(s)
      writeFiles(s.root, { 'components/shared/box.tsx': 'export const Box = (\n' })
      await spring.make('b.ts', one('/b', 'b'))
      const { status, said } = await spring.publish()
      expect(status, JSON.stringify(said)).toBe(200)
      expect(said.warnings?.join(' ')).toContain('components/shared/box.tsx')
      expect((await s.get('/b')).body).toBe('b')
    })

    test('a route that a broken file answered is not said to go', async () => {
      const s = await site()
      const spring = await workspaceOf(s)
      writeFileSync(s.at('records.ts'), BROKEN)
      await spring.makeType('leaflet')
      const { status, said } = await spring.publish()
      expect(status, JSON.stringify(said)).toBe(200)
      expect((await s.get('/api/records')).body).toBe('all')
    })

    test('one that breaks a file of its own, or another, is refused for that alone', async () => {
      const s = await site(
        {},
        {
          'components/routes/words.ts': `import { word } from '../shared/word.ts'\n${one('/word', 'w')}export const said = route('/said', { GET: () => ok(word) })\n`,
          'components/shared/word.ts': "export const word = 'w'\n",
        },
      )
      writeFiles(s.root, { 'components/shared/box.tsx': 'export const Box = (\n' })
      const refused = async (spring: Awaited<ReturnType<typeof workspaceOf>>, says: string) => {
        const { status, said } = await spring.publish(['file-removed'])
        expect(status).toBe(409)
        expect(said.blockers?.join(' ')).toContain(says)
        expect(said.blockers?.join(' ')).not.toContain('box.tsx')
      }
      const spring = await workspaceOf(s)
      await spring.make('b.ts', one('/b', 'twice'))
      writeFileSync(s.at('c.ts'), one('/b', 'c'))
      await refused(spring, 'both claim the route "/b"')
      const autumn = await workspaceOf(s, 'Autumn')
      await autumn.removeShared('word.ts')
      await refused(autumn, 'components/routes/words.ts')
    })

    test('the broken file written and still broken is refused; mended alone, it is published', async () => {
      const word = 'components/shared/word.ts'
      const s = await site({}, { [word]: "export const word = 'w'\n" })
      writeFileSync(s.at('helpers.ts'), BROKEN)
      const spring = await workspaceOf(s)
      // Sound as it is saved: what it imports goes from Main afterwards.
      await spring.save(
        'helpers.ts',
        `import { word } from '../shared/word.ts'\n${one('/b', 'b')}export const said = route('/said', { GET: () => ok(word) })\n`,
      )
      rmSync(join(s.root, word))
      const worse = await spring.publish()
      expect(worse.status).toBe(409)
      expect(worse.said.blockers?.join(' ')).toContain('helpers.ts')
      await spring.save('helpers.ts', one('/b', 'mended'))
      const mended = await spring.publish()
      expect(mended.status, JSON.stringify(mended.said)).toBe(200)
      expect(mended.said.warnings).toBeUndefined()
      expect((await s.get('/b')).body).toBe('mended')
    })
  })

  test('a name no route module can have, or one taken, is refused', async () => {
    const s = await site()
    const detail = async (name: string) =>
      ((await (await s.make(name, one('/x', 'x'))).json()) as { detail: string }).detail
    expect(await detail('a.b.ts')).toBe(ACTION_NAME_SAID)
    expect(await detail('Records.tsx')).toBe('There is already a route records.ts.')
  })

  test('a folder is made, renamed with its modules, which keep answering, and deleted when empty', async () => {
    const s = await site({}, { 'components/routes/shop/a.ts': one('/a', 'a') })
    const folders = (method: string, body: unknown) => s.send(method, `${API}/folders`, body)
    expect((await folders('POST', { path: 'store/pay' })).status).toBe(200)
    expect((await folders('PUT', { from: 'shop', to: 'market' })).status).toBe(200)
    expect((await s.get('/a')).body).toBe('a')
    expect((await s.list()).modules.map(({ path }) => path)).toEqual(['market/a.ts', 'records.ts'])
    expect((await folders('DELETE', { path: 'market' })).status).toBe(409)
    expect((await folders('DELETE', { path: 'store/pay' })).status).toBe(200)
    expect((await folders('POST', { path: 'a.b' })).status).toBe(400)
  })

  test('never while code is locked: read-only, refused, and no code of a check is run', async () => {
    const s = await site({ code: 'locked' })
    expect(await s.list()).toMatchObject({ editable: false, readOnlyBecause: 'locked' })
    const ran = join(s.root, 'ran.txt')
    const code = `import { writeFileSync } from 'node:fs'\nwriteFileSync(${JSON.stringify(ran)}, 'x')\n${one('/x', 'x')}`
    expect((await s.make('x.ts', code)).status).toBe(403)
    expect((await s.save('records.ts', code)).status).toBe(403)
    expect((await s.send('DELETE', s.file('records.ts'))).status).toBe(403)
    expect((await s.send('POST', `${API}/check`, { path: 'x.ts', content: code })).status).toBe(403)
    expect((await s.send('POST', `${API}/folders`, { path: 'x' })).status).toBe(403)
    expect(existsSync(ran)).toBe(false)
  })

  test('never without Code', async () => {
    const s = await site()
    const writer = await signInAsGroup(s.h, 'writer')
    const as = (method: string, path: string, body?: unknown) =>
      writer.call(path, {
        method,
        headers: { 'content-type': 'application/json' },
        ...(body ? { body: JSON.stringify(body) } : {}),
      })
    expect((await as('GET', API)).status).toBe(403)
    const body = { path: 'x.ts', content: one('/x', 'x') }
    expect((await as('POST', `${API}/check`, body)).status).toBe(403)
    expect((await as('POST', `${API}/folders`, { path: 'x' })).status).toBe(403)
    expect((await as('PUT', s.file('records.ts'), { content: body.content })).status).toBe(403)
  })

  test('with a workspace chosen its folders stay the site’s', async () => {
    const s = await site()
    const made = await s.send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Try' })
    const { key } = (await made.json()) as { key: string }
    expect(await s.list(key)).toMatchObject({ editable: true, foldersEditable: false })
    expect((await s.send('POST', `${API}/folders`, { path: 'x' }, key)).status).toBe(409)
  })
})

describe('what a save asks first', () => {
  test('a protection turned off and a page hidden, said once and saved without asking from a file', async () => {
    const s = await site()
    await s.publish('Home')
    await s.publish('About')
    const open = one('/hooks/stripe', 'x', '{ csrf: false }')
    expect(await s.check('hooks.ts', open)).toEqual({
      problems: [],
      asks: [{ address: '/hooks/stripe', says: 'takes posts from other sites' }],
    })
    expect(existsSync(s.at('hooks.ts'))).toBe(false)
    expect((await s.make('hooks.ts', open)).status).toBe(201)
    expect((await s.check('hooks.ts', open)).asks).toEqual([])
    expect((await s.check('about.ts', one('/about', 'x'))).asks).toEqual([
      { address: '/about', says: 'hides the page About' },
    ])
    expect(
      (
        await s.check(
          'records.ts',
          RECORDS.replace(", { members: { groups: ['Trade members'] } }", ''),
        )
      ).asks,
    ).toEqual([{ address: '/api/records/:id', says: 'may be called by anyone' }])
  })
})

describe('the command line', () => {
  const here = (files: Record<string, string> = {}): LocalSite => {
    const made = localSite('routes-cli')
    dirs.push(made.dir)
    writeFileSync(join(made.dir, 'package.json'), '{ "name": "site", "type": "module" }\n')
    writeFiles(made.dir, files)
    return made
  }
  const json = (made: LocalSite, ...args: string[]) => {
    const ran = cliLive(made, [...args, '-o', 'json'])
    return { ...ran, said: ran.out ? JSON.parse(ran.out) : JSON.parse(ran.err) }
  }

  test('components new routes/<name> writes a module that passes the checks', async () => {
    const made = here()
    const ran = json(made, 'components', 'new', 'routes/records')
    expect(ran.code, ran.err).toBe(0)
    expect(ran.said).toMatchObject({ created: 'components/routes/records.ts', route: true })
    expect(cliLive(made, ['components', 'new', 'routes/shop/orders']).code).toBe(0)
    const { routes, problems } = await loadRoutes(made.config.componentsDir)
    expect(problems).toEqual([])
    expect(routes.map((entry) => entry.route.path)).toEqual(['/api/records', '/api/shop/orders'])
    expect(json(made, 'components', 'check').said.problems).toEqual([])

    const refused = (...args: string[]) => cliLive(made, ['components', 'new', ...args])
    expect(refused('routes/records').err).toContain('There is already a route records.ts.')
    expect(refused('routes/a.b').err).toContain(ACTION_NAME_SAID)
    expect(refused('--folder', 'routes/x').err).toContain('one file, not a folder')
  })

  test('components list --routes lists what the row does', async () => {
    const made = here({
      'components/routes/records.ts': RECORDS,
      'components/routes/hooks.ts': one('/hooks', 'x', '{ csrf: false }'),
    })
    const { said } = json(made, 'components', 'list', '--routes')
    expect(said.items).toEqual([
      expect.objectContaining({ routes: ['/api/records'], callers: 'Anyone', from: 'records.ts' }),
      expect.objectContaining({
        routes: ['/api/records/:id'],
        methods: ['GET', 'POST'],
        callers: 'Trade members',
        off: [],
        hides: [],
      }),
      expect.objectContaining({
        path: 'components/routes/hooks.ts',
        routes: ['/hooks'],
        off: ['Takes posts from other sites'],
      }),
    ])
    const { out } = cliLive(made, ['components', 'list', '--routes'])
    expect(out).toContain('WHO MAY CALL IT')
    expect(out).toContain('Takes posts from other sites')
    const all = json(made, 'components', 'list').said.items
    expect(all).toContainEqual(
      expect.objectContaining({
        alias: 'routes/records',
        kind: 'route',
        routes: ['/api/records', '/api/records/:id'],
      }),
    )
    const none = here()
    mkdirSync(join(none.dir, 'components', 'routes'), { recursive: true })
    expect(cliLive(none, ['components', 'list', '--routes']).out).toContain('answers at no routes')
  })

  test('components check names each problem a save would be refused for', () => {
    const made = here({
      'components/routes/a.ts': one('/api/a', 'a'),
      'components/routes/b.ts': one('/api/a', 'b'),
      'components/routes/c.ts': one('/umbraco/c', 'c'),
      'components/routes/helpers.ts': 'export const format = String\n',
    })
    const { code, said } = json(made, 'components', 'check')
    expect(code).toBe(20)
    const messages = said.problems.map(
      ({ file, message }: { file: string; message: string }) => `${file}: ${message}`,
    )
    expect(messages.join('\n')).toContain('both claim the route "/api/a"')
    expect(messages.join('\n')).toContain('"/umbraco/c" is under one of')
    expect(messages.join('\n')).toContain('components/routes/helpers.ts: "format" is not a route')
  })
})
