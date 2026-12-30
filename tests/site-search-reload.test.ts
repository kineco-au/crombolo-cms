/**
 * Story 629: site search reloaded from Settings → Search, keeping what visitors find meanwhile;
 * how far it is, the same for everyone; a provider that stops responding; and `crombolo index`.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  NodeRepository,
  queueForSearch,
  SearchIndex,
  type SiteSearchState,
} from '@crombolo/data'
import {
  askAgainIn,
  siteSearchSays,
} from '../packages/backoffice-host/plugin/site-search-status-model.js'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { cli, localSite, serveSite } from './support/local-site.ts'
import { memorySearch } from './support/memory-search.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const FILES = {
  'components/content-types/article.type.ts': `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const article = pageType({
  name: 'Article',
  allowAtRoot: true,
  properties: { bodyText: { type: textarea, name: 'Body' } },
})
`,
  'components/content-types/article.tsx':
    'export default function Page({ model }) {\n  return <h1>{model.name}</h1>\n}\n',
}

const PATH = `${BACKOFFICE}/crombolo/api/site-search`

async function publish(h: Harness, names: string[]) {
  const type = await new ContentTypeRepository(h.server.db).byAlias('article')
  const keys: string[] = []
  for (const name of names) {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: type?.key },
      parent: null,
      values: [{ alias: 'bodyText', value: 'The harbour', culture: null, segment: null }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
    keys.push(key)
  }
  return keys
}

async function site(config: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'site-search-reload-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...FILES })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      deliveryApi: { enabled: true },
      ...config,
    },
  })
  cleanup.push(() => h.db.close().catch(() => {}))
  // Nothing is indexed but when a test says so: each batch is one this test asked for.
  h.server.jobs.stop()
  const keys = await publish(h, ['Ferry', 'Quay', 'Tide', 'Wharf'])
  const search = new SearchIndex(h.server.db, { hasTemplate: () => true })
  await search.indexAll()
  const state = () => h.json<SiteSearchState>(PATH)
  const reload = () => h.post(PATH, {})
  const found = async () => {
    const response = await h.call('/umbraco/delivery/api/v2/search?term=harbour')
    return ((await response.json()) as { total: number }).total
  }
  return { h, keys, search, state, reload, found }
}

describe(`reloading site search (${process.env.CROMBOLO_DB ?? 'sqlite'})`, () => {
  test('counts the pages done of all until it ends, and visitors find every page throughout', async () => {
    const { h, search, state, reload, found } = await site()
    expect(await state()).toEqual({
      provider: 'the database',
      status: 'ready',
      pages: 4,
      pending: 0,
      reload: null,
    })
    const started = await reload()
    expect(started.status).toBe(200)
    const first = (await started.json()) as SiteSearchState
    expect(first).toMatchObject({ status: 'reloading', pages: 4 })
    const total = first.reload?.total as number
    expect(first.reload).toEqual({ done: 0, total })
    expect(await found()).toBe(4)

    await search.indexQueued(1)
    const half = await state()
    expect(half.reload).toEqual({ done: 1, total })
    expect(await found()).toBe(4)
    // Another person sees the same.
    const other = await signInAsGroup(h, 'admin', 'kit@example.com')
    expect(await (await other.call(PATH)).json()).toEqual(half)

    await search.indexAll()
    expect(await state()).toMatchObject({ status: 'ready', pages: 4, reload: null })
    expect(await found()).toBe(4)
  })

  test('a page edited meanwhile counts as done, once, and one edited later starts no reload', async () => {
    const { h, keys, search, state, reload } = await site()
    const ferry = (await new NodeRepository(h.server.db).byKey(keys[0] as string))?.id as number
    const total = ((await (await reload()).json()) as SiteSearchState).reload?.total as number
    await Bun.sleep(5)
    await queueForSearch(h.server.db, [ferry])
    expect((await state()).reload).toEqual({ done: 1, total })
    await search.indexAll()
    expect((await state()).reload).toBeNull()

    await queueForSearch(h.server.db, [ferry])
    expect(await state()).toMatchObject({ status: 'ready', pending: 1, reload: null })
  })

  test('a second reload is refused while one runs; each is audited, and only Settings may', async () => {
    const { h, search, reload } = await site()
    expect((await reload()).status).toBe(200)
    expect((await reload()).status).toBe(409)
    await search.indexAll()
    expect((await reload()).status).toBe(200)
    const audited = await h.server.db.q
      .selectFrom('audit_entry')
      .select('action')
      .where('entity_type', '=', 'SiteSearch')
      .execute()
    expect(audited.map((row) => row.action)).toEqual(['Reload', 'Reload'])

    expect((await h.call(PATH, { method: 'DELETE' })).status).toBe(405)
    const writer = await signInAsGroup(h, 'writer', 'sam@example.com')
    expect((await writer.call(PATH)).status).toBe(403)
    expect((await writer.post(PATH, {})).status).toBe(403)
    expect((await h.server.fetch(new Request(`http://localhost${PATH}`))).status).toBe(401)
  })

  test('a provider that stops responding part way says so, and the reload ends once it is back', async () => {
    const memory = memorySearch()
    const { search, state, reload, found } = await site({ search: { site: () => memory.site } })
    const total = ((await (await reload()).json()) as SiteSearchState).reload?.total as number
    await search.indexQueued(1)

    memory.healthy = false
    memory.failing = new Error('unplugged')
    expect(await search.indexQueued()).toBe(0)
    expect(await state()).toMatchObject({
      status: 'down',
      pages: null,
      reload: { done: 1, total },
    })

    memory.healthy = true
    memory.failing = undefined
    expect(await state()).toMatchObject({ status: 'reloading', reload: { done: 1, total } })
    expect(await found()).toBe(4)
    await search.indexAll()
    expect(await state()).toMatchObject({ status: 'ready', pages: 4, reload: null })
  })
})

describe('what the screen says', () => {
  const state = { status: 'ready' as const, pages: 4812, reload: null }
  const reload = { done: 1240, total: 4812 }

  test('each state, with its progress, and whether it may be reloaded', () => {
    expect(siteSearchSays(state)).toEqual({
      title: 'Ready',
      line: '4,812 pages can be found',
      reloadable: true,
    })
    expect(siteSearchSays({ ...state, pages: 1 }).line).toBe('1 page can be found')
    expect(siteSearchSays({ ...state, status: 'reloading', reload })).toEqual({
      title: 'Reloading',
      line: '1,240 of 4,812 pages',
      percent: 25,
      reloadable: false,
    })
    expect(siteSearchSays({ status: 'down', pages: null, reload })).toMatchObject({
      title: 'Not responding',
      line: 'Paused at 1,240 of 4,812 pages',
      percent: 25,
      reloadable: false,
    })
    expect(siteSearchSays({ status: 'setting-up', pages: 0, reload })).toMatchObject({
      title: 'Setting up',
      line: '1,240 of 4,812 pages',
      reloadable: false,
    })
    expect(siteSearchSays({ status: 'down', pages: null, reload: null }).line).toBe(
      'Visitors can’t search',
    )
  })

  test('it asks again within two seconds while a reload runs', () => {
    expect(askAgainIn({ status: 'reloading' })).toBeLessThanOrEqual(2000)
    expect(askAgainIn({ status: 'setting-up' })).toBeLessThanOrEqual(2000)
    expect(askAgainIn(undefined)).toBeGreaterThan(2000)
  })
})

describe('from the command line', () => {
  test('index list gives the state and progress, and index rebuild counts as a reload', async () => {
    const here = localSite('search-reload-cli')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    writeFiles(here.dir, FILES)
    expect(cli(here, ['types', 'sync']).code).toBe(0)
    const h = await serveSite(here, {}, {}, { eachPublished: true })
    try {
      await publish(h, ['Ferry', 'Quay'])
      await h.server.jobs.runSearchIndexing()
    } finally {
      await h.db.close()
    }
    const listed = () => {
      const out = cli(here, ['index', 'list', '-o', 'json'])
      expect(out.code, out.err).toBe(0)
      return JSON.parse(out.out).siteSearch as SiteSearchState
    }
    expect(listed()).toMatchObject({ status: 'ready', pages: 2, pending: 0, reload: null })
    expect(cli(here, ['index', 'list']).out).toContain('ready, 2 page(s) can be found')

    expect(cli(here, ['index', 'rebuild', 'MembersIndex', '--queue-only']).code).toBe(0)
    expect(listed().reload).toBeNull()
    expect(cli(here, ['index', 'rebuild', '--queue-only']).code).toBe(0)
    const { status, reload } = listed()
    expect(status).toBe('reloading')
    expect(reload?.done).toBe(0)
    expect(cli(here, ['index', 'list']).out).toContain(`reloading, 0 of ${reload?.total} page(s)`)

    expect(cli(here, ['index', 'rebuild']).code).toBe(0)
    expect(listed()).toMatchObject({ status: 'ready', pages: 2, reload: null })
  }, 120_000)
})
