/**
 * Story 603: what visitors search for, counted with nothing of who searched: the phrase
 * rules, letters typed one at a time, several servers at once, what is not counted, who may
 * read it, the settings, the clean-up, and `crombolo site-searches`, here and hosted.
 */
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  AuditLog,
  addSearchPhrases,
  ContentTypeRepository,
  type CountedPhrase,
  type Db,
  removeSearchPhrases,
  searchedFor,
  searchPhrase,
  UserGroupRepository,
} from '@crombolo/data'
import {
  countSays,
  foundSays,
  languageName,
  noneSays,
  searchesQuery,
  wholeMonths,
} from '../packages/backoffice-host/plugin/site-searches-model.js'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { loadConfig } from '../packages/server/src/config.ts'
import { configureLogging, logFileName } from '../packages/server/src/logging.ts'
import {
  dayOf,
  parseSiteSearchesSettings,
  readSiteSearchesSettings,
  removeOldSearches,
  SearchCounter,
  saveSiteSearchesSettings,
  searchesKeptSince,
} from '../packages/server/src/site-searches.ts'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest, migratedDb } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { cli, localSite, serveSite, withSiteDb } from './support/local-site.ts'
import { memorySearch } from './support/memory-search.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
const API = `${BACKOFFICE}/crombolo/api/site-searches`
const TODAY = dayOf(new Date())
const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const all = { from: '2000-01-01', to: '2999-01-01', skip: 0, take: 500 }
const counts = async (db: Db, query = {}) =>
  (await searchedFor(db, { ...all, ...query })).items.map((i) => [i.phrase, i.times, i.results])

const counted = (typed: string, over: Partial<CountedPhrase> = {}): CountedPhrase => ({
  ...(searchPhrase(typed) as { typed: string; folded: string }),
  day: '2026-10-01',
  culture: 'en-US',
  searched: 1,
  results: 3,
  nothing: 0,
  nothingFiltered: 0,
  ...over,
})

describe('a phrase', () => {
  test('is grouped whatever its case, accents and spacing, and shown as typed', () => {
    const folded = ['Café  Times', ' cafe times ', 'CAFÉ\ttimes'].map(
      (text) => searchPhrase(text)?.folded,
    )
    expect(new Set(folded)).toEqual(new Set(['cafe times']))
    expect(searchPhrase(' Café  Times ')?.typed).toBe('Café Times')
    expect(searchPhrase('x'.repeat(300))?.typed).toHaveLength(100)
    expect(searchPhrase('  ')).toBeUndefined()
  })

  test('that looks like an e-mail address or holds a long number is never kept', () => {
    for (const text of [
      'kit@example.com',
      'where is kit@example.com booked',
      '1234567',
      '0412 345 678',
      '+61 (412) 345-678',
      '4111.1111.1111.1111',
      '٠٤١٢٣٤٥٦٧٨',
      `${'x '.repeat(60)}0412345678`,
    ])
      expect(searchPhrase(text), text).toBeUndefined()
    for (const text of ['ferry 2026', 'form 123456', 'talk @ noon'])
      expect(searchPhrase(text), text).toBeDefined()
  })
})

describe('the screen’s words', () => {
  test('the query, the language, what was found and the line under the list', () => {
    const query = searchesQuery(
      { days: 7, culture: 'da-DK', nothing: true, text: ' ferry ', page: 2 },
      Date.parse('2026-12-16T10:00:00Z'),
    )
    expect(Object.fromEntries(query)).toEqual({
      from: '2026-12-10',
      to: '2026-12-16',
      skip: '50',
      take: '50',
      culture: 'da-DK',
      nothingFound: 'true',
      text: 'ferry',
    })
    expect(languageName('es')).toBe('Spanish')
    expect(foundSays({ results: 0, filtered: true })).toBe('Nothing, with a filter on')
    expect(foundSays({ results: 0, filtered: false })).toBe('Nothing')
    expect(countSays({ searches: 860, total: 1, others: 0 })).toBe('860 searches, 1 phrase')
    expect(countSays({ searches: 1, total: 1, others: 4 })).toContain('and 4 more not listed')
    expect(noneSays({ nothing: true, text: '' })).toBe('Every search found something.')
    expect(['12', '0', '', '-1', '1.5'].map(wholeMonths)).toEqual([true, true, false, false, false])
  })
})

describe('settings', () => {
  test('what is refused, and how far back is kept', () => {
    expect(parseSiteSearchesSettings({ countSearches: false, keepSearchesMonths: null })).toEqual({
      countSearches: false,
      keepSearchesMonths: null,
    })
    for (const bad of [null, [], { countSearches: 'no' }, { keepSearchesMonths: 1.5 }])
      expect(typeof parseSiteSearchesSettings(bad)).toBe('string')
    expect(parseSiteSearchesSettings({ keepSearchesMonths: -1 })).toBeString()
    expect(searchesKeptSince(0)).toBeUndefined()
    expect(searchesKeptSince(12, new Date('2026-12-16T00:00:00Z'))).toBe('2025-12-16')
    expect(searchesKeptSince(1, new Date('2026-03-31T00:00:00Z'))).toBe('2026-02-28')
    expect(() => loadConfig({ siteSearch: { keepSearchesMonths: -2 } })).toThrow('whole number')
  })
})

describe(`counting (${dialectUnderTest})`, () => {
  let db: Db
  beforeEach(async () => {
    db = await migratedDb()
    cleanup.push(() => db.close())
  })
  const counter = (config = {}) => {
    const made = new SearchCounter(db, config, 60_000)
    cleanup.push(() => made.close())
    return made
  }
  const START = Date.parse(`${TODAY}T00:00:00Z`)
  const saw = (c: SearchCounter, query: string, after = 0, over = {}) =>
    c.saw({ query, culture: 'en-US', at: START + after, results: 2, filtered: false, ...over })

  test('letters typed one at a time are one search, answered in any order', async () => {
    const c = counter()
    for (const [i, query] of ['f', 'fe', 'fer', 'ferr', 'ferry'].entries()) saw(c, query, i * 200)
    // Slower to answer than the longer phrase typed after it.
    saw(c, 'tides', 1_000)
    saw(c, 'tide', 800)
    // Another language, and the same words later on, are searches of their own.
    saw(c, 'fe', 900, { culture: 'da-DK' })
    saw(c, 'fer', 10_000)
    await c.write(true)
    expect(await counts(db, { culture: 'en-US' })).toEqual([
      ['fer', 1, 2],
      ['ferry', 1, 2],
      ['tides', 1, 2],
    ])
    expect((await searchedFor(db, all)).cultures).toEqual(['da-DK', 'en-US'])
  })

  test('a longer phrase takes one shorter one with it, not everybody’s', async () => {
    const c = counter()
    for (let i = 0; i < 3; i++) saw(c, 'ferry', i)
    saw(c, 'ferry times', 100)
    await c.write(true)
    expect(await counts(db)).toEqual([
      ['ferry', 2, 2],
      ['ferry times', 1, 2],
    ])
  })

  test('the same words twice in one page are one search, and found what either did', async () => {
    const c = counter()
    const render = new Map()
    const search = { query: 'Ferry', culture: 'en-US', at: START, results: 0, filtered: true }
    c.saw(search, render)
    c.saw({ ...search, query: 'ferry', results: 4, filtered: false }, render)
    await c.write(true)
    expect(await counts(db)).toEqual([['Ferry', 1, 4]])
  })

  test('a search that found nothing only with a filter on is told apart', async () => {
    const c = counter()
    saw(c, 'ferry', 0, { results: 0, filtered: true })
    saw(c, 'parking', 0, { results: 0 })
    saw(c, 'tides')
    await c.write(true)
    const { items } = await searchedFor(db, { ...all, nothing: true })
    expect(items.map((i) => [i.phrase, i.filtered])).toEqual([
      ['ferry', true],
      ['parking', false],
    ])
  })

  test('several servers add to one count, writing at once', async () => {
    const servers = [counter(), counter(), counter()]
    for (const c of servers)
      for (const query of ['ferry', 'tides', 'parking', 'Ferry']) saw(c, query)
    await Promise.all(servers.map((c) => c.write(true)))
    expect(
      (await counts(db)).map(([phrase, times]) => [String(phrase).toLowerCase(), times]),
    ).toEqual([
      ['ferry', 6],
      ['parking', 3],
      ['tides', 3],
    ])
  })

  test('turned off nothing is written, and neither an address nor a number ever is', async () => {
    const off = counter({ siteSearch: { countSearches: false } })
    saw(off, 'ferry')
    await off.write(true)
    const on = counter()
    saw(on, 'kit@example.com')
    saw(on, '0412 345 678')
    await on.write(true)
    expect(await db.q.selectFrom('site_search_phrase').selectAll().execute()).toEqual([])
  })

  test('a write that fails says what kind of failure, never the words', async () => {
    const dir = mkdtempSync(join(process.cwd(), 'output', 'site-searches-logs-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    const broken = new Proxy(db, {
      get(target, name) {
        if (name === 'transaction')
          return () => Promise.reject(new Error('constraint failed for "secret words"'))
        const value = Reflect.get(target, name, target)
        return typeof value === 'function' ? value.bind(target) : value
      },
    })
    const c = new SearchCounter(broken, {}, 60_000)
    configureLogging({ logsDir: dir, level: 'info', console: false })
    try {
      saw(c, 'secret words')
      await c.close()
    } finally {
      configureLogging({
        logsDir: join(process.cwd(), 'output', 'test-logs'),
        level: 'info',
        console: false,
      })
    }
    const said = readFileSync(join(dir, logFileName(new Date())), 'utf8')
    expect(said).toContain('could not be counted')
    expect(said).not.toContain('secret words')
  })

  test('past a day’s limit searches are only counted, and known phrases still add up', async () => {
    await addSearchPhrases(db, [counted('a'), counted('b')], new Map(), 2)
    await addSearchPhrases(
      db,
      [counted('c', { searched: 5 }), counted('a')],
      new Map([['2026-10-01', 2]]),
      2,
    )
    const found = await searchedFor(db, all)
    expect(found).toMatchObject({ total: 2, searches: 3, others: 7 })
    expect(found.items.map((i) => [i.phrase, i.times])).toEqual([
      ['a', 2],
      ['b', 1],
    ])
  })

  test('the list: a period, words in it, its pages, and what was found last', async () => {
    await addSearchPhrases(db, [
      counted('Ferry times', { searched: 4, results: 0, nothing: 4 }),
      counted('ferry times', { day: '2026-10-05', searched: 2, results: 6 }),
      counted('100% off', { day: '2026-10-05', results: 0, nothing: 1 }),
      counted('tides', { day: '2026-10-09' }),
    ])
    expect(await counts(db)).toEqual([
      ['ferry times', 6, 6],
      ['100% off', 1, 0],
      ['tides', 1, 3],
    ])
    expect(await counts(db, { to: '2026-10-01' })).toEqual([['Ferry times', 4, 0]])
    expect(await counts(db, { nothing: true })).toEqual([['100% off', 1, 0]])
    expect(await counts(db, { text: 'FÉRRY' })).toEqual([['ferry times', 6, 6]])
    expect(await counts(db, { text: '%' })).toEqual([['100% off', 1, 0]])
    expect(await counts(db, { skip: 1, take: 1 })).toEqual([['100% off', 1, 0]])
  })

  test('old days go after the months set, and 0 keeps them all', async () => {
    const fill = () =>
      addSearchPhrases(db, [counted('old', { day: '2025-10-01', searched: 3 }), counted('new')])
    const now = new Date('2026-12-16T00:00:00Z')
    await fill()
    expect(await removeOldSearches(db, { siteSearch: { keepSearchesMonths: 0 } }, now)).toBe(0)
    expect(await removeOldSearches(db, {}, now)).toBe(3)
    expect(await counts(db)).toEqual([['new', 1, 3]])
    expect(await saveSiteSearchesSettings(db, { keepSearchesMonths: 1 })).toBeUndefined()
    expect((await readSiteSearchesSettings(db, {})).sources).toEqual({
      countSearches: 'default',
      keepSearchesMonths: 'backoffice',
    })
    expect(await removeOldSearches(db, {}, now)).toBe(1)
    await fill()
    expect(await removeSearchPhrases(db)).toBe(4)
  })
})

const FILES = {
  'components/content-types/article.type.ts': `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const article = pageType({
  name: 'article',
  allowAtRoot: true,
  properties: { bodyText: { type: textarea, name: 'Body', siteSearch: 'high' } },
})
`,
  'components/content-types/article.tsx': `import { search } from '@crombolo/crombolo'

export default async function Page({ request }) {
  const q = new URL(request.url).searchParams
  const results = await search(q.get('q') ?? '', {
    skip: Number(q.get('skip') ?? 0),
    types: q.getAll('type'),
  })
  return <p>{results.total}</p>
}
`,
}

async function ferry(h: Harness) {
  const created = await h.post(`${V1}/document`, {
    documentType: { id: (await new ContentTypeRepository(h.server.db).byAlias('article'))?.key },
    parent: null,
    values: [{ alias: 'bodyText', value: 'The harbour', culture: null, segment: null }],
    variants: [{ culture: null, segment: null, name: 'Ferry' }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  const key = created.headers.get('umb-generated-resource') as string
  await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
  await h.server.jobs.runSearchIndexing()
  return key
}

async function site(config: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'site-searches-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...FILES })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      deliveryApi: { enabled: true, apiKey: 'preview-key' },
      ...config,
    },
  })
  cleanup.push(() => h.db.close().catch(() => {}))
  h.server.jobs.stop()
  const key = await ferry(h)
  return { h, key }
}

interface Listed {
  counting: boolean
  total: number
  items: Array<{ phrase: string; times: number; results: number; filtered: boolean }>
}

/** The list once what was just searched for has waited for a longer phrase. */
async function listed(h: Harness, query = '') {
  await Bun.sleep(3_100)
  const found = await h.json<Listed>(`${API}?${query}`)
  return found.items.map((i) => [i.phrase, i.times, i.results])
}

describe(`on a site (${dialectUnderTest})`, () => {
  test('templates and the Delivery API are counted; previews, later pages and the command are not', async () => {
    const { h, key } = await site()
    const visit = (path: string, headers: Record<string, string> = {}) =>
      h.server.fetch(new Request(`http://localhost${path}`, { headers }))
    expect(await (await visit('/?q=harbour')).text()).toContain('<p>1</p>')
    await visit('/?q=harbour&skip=10')
    await visit('/?q=parking')
    await visit('/?q=kit%40example.com')
    const delivery = '/umbraco/delivery/api/v2/search?term='
    expect((await visit(`${delivery}HARBOUR`)).status).toBe(200)
    await visit(`${delivery}harbour&skip=10`)
    expect(
      (await visit(`${delivery}previewed`, { preview: 'true', 'api-key': 'preview-key' })).status,
    ).toBe(200)
    expect((await visit(`${delivery}refused&from=soon`)).status).toBe(400)

    const link = await h.post(`${BACKOFFICE}/crombolo/api/preview-link`, { document: key })
    const { url } = (await link.json()) as { url: string }
    const opened = await h.server.fetch(new Request(url, { redirect: 'manual' }))
    const cookie = opened.headers.get('set-cookie')?.split(';')[0] as string
    expect((await visit('/?q=drafted', { cookie })).status).toBe(200)

    expect(await listed(h)).toEqual([
      ['HARBOUR', 2, 1],
      ['parking', 1, 0],
    ])
    expect((await h.json<Listed>(`${API}?nothingFound=true`)).items).toMatchObject([
      { phrase: 'parking', filtered: false },
    ])
    const kept = JSON.stringify(
      await h.server.db.q.selectFrom('site_search_phrase').selectAll().execute(),
    )
    expect(kept).not.toContain('example.com')
  })

  test('a site’s own search provider is counted the same', async () => {
    const { h } = await site({ search: { site: () => memorySearch().site } })
    await h.server.fetch(new Request('http://localhost/?q=harbour'))
    expect(await listed(h)).toEqual([['harbour', 1, 1]])
  })

  test('what was counted is written as the server stops', async () => {
    const { h } = await site()
    await h.server.fetch(new Request('http://localhost/?q=harbour'))
    let written: unknown
    const { db } = h.server
    const transaction = db.transaction.bind(db)
    db.transaction = (async (...args: Parameters<typeof transaction>) => {
      const done = await transaction(...args)
      written = await counts(db)
      return done
    }) as typeof db.transaction
    await h.server.close()
    expect(written).toEqual([['harbour', 1, 1]])
  })

  test('Insights lists it, Settings sets it up and clears it, and each is refused without', async () => {
    const { h } = await site()
    const writer = await signInAsGroup(h, 'writer', 'kit@example.com')
    const sections = async (who: Harness) =>
      (await who.json<{ allowedSections: string[] }>(`${V1}/user/current`)).allowedSections
    expect(await sections(writer)).toContain('Crombolo.Section.Insights')
    expect((await writer.call(API)).status).toBe(200)
    expect((await writer.del(API)).status).toBe(403)
    expect((await writer.call(`${API}/settings`)).status).toBe(403)
    expect((await writer.put(`${API}/settings`, { countSearches: false })).status).toBe(403)
    expect((await h.server.fetch(new Request(`http://localhost${API}`))).status).toBe(401)
    for (const bad of ['from=soon', 'to=2026-02-30', 'take=0', 'take=5000', 'skip=-1'])
      expect((await h.call(`${API}?${bad}`)).status, bad).toBe(400)
    expect((await h.call(`${API}/elsewhere`)).status).toBe(404)

    await h.server.db.q
      .deleteFrom('user_group_section')
      .where('app_alias', '=', 'insights')
      .where('user_group_id', 'in', (eb) =>
        eb.selectFrom('user_group').select('id').where('alias', '=', 'writer'),
      )
      .execute()
    const without = await signInAsGroup(h, 'writer', 'lee@example.com')
    expect((await without.call(API)).status).toBe(403)
    expect(await sections(without)).not.toContain('Crombolo.Section.Insights')

    await h.server.fetch(new Request('http://localhost/?q=harbour'))
    expect(await listed(h)).toHaveLength(1)
    expect(await (await h.del(API)).json()).toEqual({ searches: 1 })
    expect((await h.json<Listed>(API)).total).toBe(0)

    expect((await h.put(`${API}/settings`, { keepSearchesMonths: 'x' })).status).toBe(400)
    const saved = await h.put(`${API}/settings`, { countSearches: false, keepSearchesMonths: 6 })
    expect(await saved.json()).toEqual({
      effective: { countSearches: false, keepSearchesMonths: 6 },
      sources: { countSearches: 'backoffice', keepSearchesMonths: 'backoffice' },
    })
    expect(await sections(h)).not.toContain('Crombolo.Section.Insights')
    await h.server.fetch(new Request('http://localhost/?q=harbour'))
    expect(await listed(h)).toEqual([])
    await h.put(`${API}/settings`, { countSearches: null })
    expect(await sections(h)).toContain('Crombolo.Section.Insights')

    const { items } = await new AuditLog(h.server.db).page({}, { limit: 50 })
    const ours = items.filter((e) => e.entityType === 'SiteSearches')
    expect(ours.map((e) => e.action).sort()).toEqual(['Clear', 'Save', 'Save'])
  })

  test('the hourly job removes what is past its months', async () => {
    const { h } = await site()
    await addSearchPhrases(h.server.db, [counted('old', { day: '2020-01-01' })])
    expect(await h.server.jobs.runSearchesRetention()).toBe(1)
  })
})

describe('crombolo site-searches', () => {
  const DAY = dayOf(new Date(Date.now() - 86_400_000))
  const phrases = () => [
    counted('Ferry', { day: DAY, searched: 5 }),
    counted('parking', { day: DAY, searched: 2, results: 0, nothing: 2, nothingFiltered: 2 }),
    counted('havn', { day: DAY, culture: 'da-DK', results: 0, nothing: 1 }),
  ]

  test('here: list and its filters, settings, clear, their refusals, and `search` counts nothing', async () => {
    const here = localSite('site-searches-cli')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    writeFiles(here.dir, FILES)
    expect(cli(here, ['types', 'sync']).code).toBe(0)
    const h = await serveSite(here)
    try {
      await ferry(h)
      await addSearchPhrases(h.server.db, phrases())
    } finally {
      await h.db.close()
    }
    const run = (...args: string[]) => cli(here, ['site-searches', ...args])
    const list = (...args: string[]) => {
      const { code, out, err } = run('list', ...args, '-o', 'json')
      expect(code, err).toBe(0)
      return JSON.parse(out)
    }
    const names = (found: { items: Array<{ phrase: string }> }) => found.items.map((i) => i.phrase)

    expect(cli(here, ['search', 'harbour']).out).toContain('1 of 1')
    const found = list()
    expect(found).toMatchObject({ counting: true, total: 3, searches: 8, others: 0 })
    expect(names(found)).toEqual(['Ferry', 'parking', 'havn'])
    expect(names(list('--nothing-found'))).toEqual(['parking', 'havn'])
    expect(names(list('--culture', 'da-DK'))).toEqual(['havn'])
    expect(names(list('--text', 'park'))).toEqual(['parking'])
    expect(names(list('--take', '1', '--skip', '1'))).toEqual(['parking'])
    expect(names(list('--from', TODAY))).toEqual([])
    expect(names(list('--from', DAY, '--to', DAY))).toHaveLength(3)
    expect(run('list').out).toContain('nothing found, with a filter on')
    const soon = run('list', '--from', 'soon')
    expect(soon.code).not.toBe(0)
    expect(soon.err).toContain('must be a date')

    expect(run('settings', '--keep-months', 'x').code).toBe(ERROR_KINDS.usage.exitCode)
    const set = run('settings', '--count', 'off', '--keep-months', '6', '-o', 'json')
    expect(JSON.parse(set.out), set.err).toMatchObject({
      countSearches: false,
      keepSearchesMonths: 6,
      sources: { countSearches: 'backoffice' },
    })
    expect(run('list').out).toContain('not being counted')
    expect(run('settings', '--count', 'default').out).toContain('counted  (default)')

    const asks = run('clear')
    expect(asks.code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    expect(list().total).toBe(3)
    expect(JSON.parse(run('clear', '--yes', '-o', 'json').out)).toMatchObject({ searches: 8 })
    expect(list().total).toBe(0)
    const audited = await withSiteDb(here, (db) =>
      new AuditLog(db).page({ action: 'Clear' }, { limit: 5 }),
    )
    expect(audited.items).toHaveLength(1)
  }, 180_000)

  test('a hosted site, with --profile: the same, and refused without the sections', async () => {
    const { h } = await site({
      cliTokens: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        oidcIssuers: [],
      },
    })
    await addSearchPhrases(h.server.db, phrases())
    const writer = await signInAsGroup(h, 'writer', 'kit@example.com')
    const listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    cleanup.push(() => listening.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'site-searches-hosted-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const tokenFor = async (who: Harness) => {
      const made = await who.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'searches' })
      expect(made.status, await made.clone().text()).toBeLessThan(300)
      return ((await made.json()) as { token: string }).token
    }
    const run = async (token: string, ...args: string[]) => {
      const proc = Bun.spawn(['bun', BIN, 'site-searches', ...args, '--profile', 'prod'], {
        cwd: dir,
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
        env: {
          ...(process.env as Record<string, string>),
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: token,
        },
      })
      const [out, err, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ])
      return { out, err, code }
    }
    const admin = await tokenFor(h)
    const found = await run(admin, 'list', '--nothing-found', '-o', 'json')
    expect(found.code, found.err).toBe(0)
    expect(JSON.parse(found.out)).toMatchObject({ total: 2, items: [{ phrase: 'parking' }, {}] })
    const kept = await run(
      admin,
      'settings',
      '--env',
      'production',
      '--keep-months',
      '3',
      '-o',
      'json',
    )
    expect(kept.code, kept.err).toBe(0)
    expect(JSON.parse(kept.out)).toMatchObject({ keepSearchesMonths: 3 })

    const groups = new UserGroupRepository(h.server.db)
    const group = await groups.byAlias('writer')
    if (!group) throw new Error('no writer group')
    await groups.save({
      ...group,
      permissions: [...group.permissions, 'Crombolo.CliTokens.Create'],
    })
    const kit = await tokenFor(writer)
    expect((await run(kit, 'list')).code).toBe(0)
    const refused = await run(kit, 'clear', '--env', 'production', '--yes')
    expect(refused.code).not.toBe(0)
    expect(refused.err).toContain('You may not')
    const cleared = await run(admin, 'clear', '--env', 'production', '--yes', '-o', 'json')
    expect(cleared.code, cleared.err).toBe(0)
    expect(JSON.parse(cleared.out)).toMatchObject({ searches: 8 })
  }, 180_000)
})
