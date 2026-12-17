/**
 * Story 588: site search narrowed by type, tag and publish date, in a template, the
 * Delivery API and its client; types and properties left out from the type editor;
 * and `crombolo search` and `crombolo index clear`, here and on a hosted site.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  countsAsked,
  publishedRange,
  siteSearchRefusal,
  tagFilters,
  tagPairs,
} from '@crombolo/core'
import {
  ContentTypeRepository,
  DbDate,
  NodeRepository,
  PublicAccessRepository,
  queueForSearch,
  siteSearchTagProperties,
} from '@crombolo/data'
import { createDeliveryClient, DeliveryError } from '@crombolo/delivery-client'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { ROOT } from '../scripts/packages.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { cli, localSite, serveSite } from './support/local-site.ts'
import { memorySearch } from './support/memory-search.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const type = (
  alias: string,
) => `import { pageType, tags, textarea } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${alias}',
  allowAtRoot: true,
  properties: {
    bodyText: { type: textarea, name: 'Body', siteSearch: 'high' },
    topics: { type: tags, name: 'Topics' },
    audience: { type: tags, name: 'Audience' },
    internal: { type: tags, name: 'Internal', siteSearch: false },
  },
})
`

const RESULTS = `import { search } from '@crombolo/crombolo'

export default async function Page({ request }) {
  const q = new URL(request.url).searchParams
  const results = await search(q.get('q') ?? '', {
    types: q.getAll('type'),
    tags: { topics: q.getAll('topic'), audience: q.get('audience') ?? undefined },
    from: q.get('from'),
    to: q.get('to'),
  })
  return <p>{results.total}:{results.items.map((i) => i.name).join(',')}</p>
}
`

const FILES = {
  'components/content-types/article.type.ts': type('article'),
  'components/content-types/news.type.ts': type('news'),
  'components/content-types/article.tsx': RESULTS,
  'components/content-types/news.tsx': RESULTS,
}

type Tags = Partial<Record<'topics' | 'audience' | 'internal', string[]>>

/** Creates and publishes pages, dates their publishing, and indexes them. */
function pages(h: Harness) {
  const db = h.server.db
  const types = new ContentTypeRepository(db)
  const nodes = new NodeRepository(db)
  const page = async (name: string, alias: string, tags: Tags = {}, publishedOn?: string) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: (await types.byAlias(alias))?.key },
      parent: null,
      values: [
        { alias: 'bodyText', value: 'The harbour', culture: null, segment: null },
        ...Object.entries(tags).map(([alias, value]) => ({
          alias,
          value,
          culture: null,
          segment: null,
        })),
      ],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
    if (publishedOn) {
      const id = (await nodes.byKey(key))?.id as number
      await db.q
        .updateTable('content_version')
        .set({ version_date: DbDate.toDb(new Date(publishedOn)) })
        .where('node_id', '=', id)
        .execute()
      // It may have been indexed already, under the day it was published.
      await queueForSearch(db, [id])
    }
    return key
  }
  return page
}

async function site(config: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'site-search-filters-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...FILES })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      deliveryApi: { enabled: true },
      ...config,
    },
  })
  cleanup.push(() => h.db.close().catch(() => {}))
  h.server.jobs.stop()
  const page = pages(h)
  const index = () => h.server.jobs.runSearchIndexing()
  const three = async () => {
    const ferry = await page(
      'Ferry',
      'news',
      { topics: ['Ferries'], audience: ['Kids'] },
      '2026-01-10T12:00:00Z',
    )
    const tide = await page(
      'Tide',
      'news',
      { topics: ['Tides'], internal: ['Ferries'] },
      '2026-02-10T12:00:00Z',
    )
    const quay = await page('Quay', 'article', { topics: ['Ferries'] }, '2026-03-10T12:00:00Z')
    await index()
    return { ferry, tide, quay }
  }
  const api = async (query: string) => {
    const response = await h.call(`/umbraco/delivery/api/v2/search?term=harbour${query}`)
    const body = (await response.json()) as {
      total: number
      items: Array<{ name: string }>
      detail?: string
    }
    return {
      status: response.status,
      body,
      found: [
        body.total,
        body.items
          ?.map((i) => i.name)
          .sort()
          .join(),
      ],
    }
  }
  return { h, root, page, index, three, api }
}

describe('reading filters', () => {
  test('a day alone is whole, an instant is itself, and what is not a date is named', () => {
    expect(publishedRange('2026-01-01', '2026-01-31').range).toEqual({
      from: '2026-01-01T00:00:00.000Z',
      before: '2026-02-01T00:00:00.000Z',
    })
    expect(publishedRange(null, new Date('2026-01-31T10:00:00Z')).range).toEqual({
      before: '2026-01-31T10:00:00.001Z',
    })
    expect(publishedRange('', undefined)).toEqual({})
    expect(publishedRange('soon', '2026-01-01').problem).toBe('from')
    expect(publishedRange('2026-01-01', 'later').problem).toBe('to')
  })

  test('tags: blank ones are no filter, and a pair needs both halves', () => {
    expect(tagFilters({ topics: ['', 'A'], audience: '', other: undefined })).toEqual({
      topics: ['A'],
    })
    expect(tagFilters({ topics: [] })).toBeUndefined()
    expect(tagPairs(['topics=a=b', 'topics=c'])).toEqual({ topics: ['a=b', 'c'] })
    for (const bad of ['topics', '=a', 'topics=']) expect(tagPairs([bad])).toBeUndefined()
  })

  test('a provider that declares nothing is refused every new filter, and nothing else', () => {
    const old = { name: 'old' }
    expect(siteSearchRefusal(old, {})).toBeUndefined()
    expect(siteSearchRefusal(old, { tags: { topics: ['a'] } })).toContain('by tag')
    expect(siteSearchRefusal(old, { published: {} })).toContain('by date')
    expect(siteSearchRefusal(old, { counts: ['type'] })).toContain('gives no counts')
  })
})

describe(`filters on a site (${process.env.CROMBOLO_DB ?? 'sqlite'})`, () => {
  test('type, tag and date, alone and together, in the Delivery API and a template', async () => {
    const { h, three, api } = await site()
    await three()
    expect((await api('')).found).toEqual([3, 'Ferry,Quay,Tide'])
    expect((await api('&contentType=news')).found).toEqual([2, 'Ferry,Tide'])
    expect((await api('&tag=topics%3Dferries')).found).toEqual([2, 'Ferry,Quay'])
    expect((await api('&tag=topics%3Dferries&take=1')).body.total).toBe(2)
    expect((await api('&tag=topics%3DFerries&tag=topics%3DTides')).found[0]).toBe(3)
    expect((await api('&tag=topics%3DFerries&tag=audience%3DKids')).found).toEqual([1, 'Ferry'])
    expect((await api('&from=2026-02-10')).found).toEqual([2, 'Quay,Tide'])
    expect((await api('&to=2026-02-10')).found).toEqual([2, 'Ferry,Tide'])
    expect(
      (await api('&contentType=news&tag=topics%3DFerries&from=2026-01-01&to=2026-01-31')).found,
    ).toEqual([1, 'Ferry'])
    // A Tags property left out of site search is no filter.
    expect((await api('&tag=internal%3DFerries')).found).toEqual([0, ''])

    const shown = async (query: string) =>
      /<p>(.*?)<\/p>/.exec(await (await h.call(`/?q=harbour${query}`)).text())?.[1]
    expect(await shown('&type=news&topic=Ferries&from=2026-01-01&to=2026-01-31')).toBe('1:Ferry')
    expect(await shown('&audience=kids')).toBe('1:Ferry')
    // What a form sends when nothing is chosen narrows nothing.
    expect(await shown('&topic=&audience=&from=&to=')).toStartWith('3:')
    expect(await shown('&from=whenever')).toBe('0:')
  })

  test('counts, a bad tag and a bad date are refused by the Delivery API, saying why', async () => {
    const { three, api } = await site()
    await three()
    const counts = await api('&count=topics')
    expect(counts.status).toBe(400)
    expect(counts.body.detail).toContain('gives no counts')
    expect(counts.body.detail).toContain('crombolo.config.ts')
    expect((await api('&tag=ferries')).status).toBe(400)
    expect((await api('&from=soon')).body.detail).toContain('"from" must be a date')
  })

  test('the typed client sends the filters, and answers a refusal as an error', async () => {
    const { h, three } = await site()
    await three()
    const client = createDeliveryClient({
      baseUrl: 'http://localhost',
      apiPath: '/umbraco/delivery/api/v2',
      fetch: ((input: RequestInfo | URL, init?: RequestInit) =>
        h.server.fetch(new Request(input, init))) as typeof fetch,
    })
    const found = await client.search('harbour', {
      contentType: 'news',
      tags: { topics: ['Ferries', 'Tides'] },
      from: '2026-02-01',
      to: '2026-02-28',
    })
    expect([found.total, found.items[0]?.name]).toEqual([1, 'Tide'])
    expect(client.search('harbour', { counts: 'topics' })).rejects.toBeInstanceOf(DeliveryError)
  })

  test('a protected page is neither found nor counted under a filter', async () => {
    const { h, three, api } = await site()
    const { ferry, quay } = await three()
    await new PublicAccessRepository(h.server.db).save({
      nodeKey: ferry,
      loginNodeKey: quay,
      errorNodeKey: quay,
      memberGroupNames: ['staff'],
      memberUserNames: [],
    })
    expect((await api('&tag=topics%3DFerries')).found).toEqual([1, 'Quay'])
  })

  test('the date is when each language was last published', async () => {
    const { h, page, index, api } = await site()
    const key = await page('Again', 'article', {}, '2026-01-10T12:00:00Z')
    await index()
    expect((await api('&to=2026-01-31')).body.total).toBe(1)
    await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
    await index()
    expect((await api('&to=2026-01-31')).body.total).toBe(0)
  })

  test('a provider of the site’s own: an older one refused, a newer one filtering and counting', async () => {
    const older = memorySearch()
    const one = await site({ search: { site: () => older.site } })
    await one.three()
    expect((await one.api('&contentType=news')).found).toEqual([2, 'Ferry,Tide'])
    const refused = await one.api('&tag=topics%3DFerries')
    expect([refused.status, refused.body.detail]).toEqual([
      400,
      'Site search with memory cannot filter by tag.',
    ])

    const newer = memorySearch({ filters: true })
    const two = await site({ search: { site: () => newer.site } })
    await two.three()
    const counted = await two.api('&count=topics&count=type')
    expect((counted.body as unknown as { counts: unknown }).counts).toEqual({
      topics: [
        { value: 'Ferries', count: 2 },
        { value: 'Tides', count: 1 },
      ],
      type: [
        { value: 'news', count: 2 },
        { value: 'article', count: 1 },
      ],
    })
    const dated = await two.api('&count=published%3A2026-01-01..2026-01-31&count=published%3A..')
    expect([dated.status, dated.body.detail]).toEqual([
      400,
      expect.stringContaining('must be published:<from>..<to>'),
    ])
    const ranges = await two.api(
      '&count=published%3A2026-02-01..2026-12-31&count=published%3A..2026-12-31',
    )
    expect((ranges.body as unknown as { counts: unknown }).counts).toEqual({
      published: [
        { value: '2026-02-01..2026-12-31', count: expect.any(Number) },
        { value: '..2026-12-31', count: 3 },
      ],
    })

    const olderCounts = { ...newer.site, countsPublished: undefined }
    const three = await site({ search: { site: () => olderCounts } })
    await three.three()
    expect((await three.api('&count=published%3A2026-01-01..')).body.detail).toBe(
      'Site search with memory cannot count by date.',
    )
  })

  test('a range of dates to count is read from either end', () => {
    expect(
      countsAsked(['type', 'published:2026-01-01..2026-01-31', 'published:2026-02-01..']),
    ).toEqual({
      counts: ['type'],
      ranges: [
        {
          value: '2026-01-01..2026-01-31',
          from: '2026-01-01T00:00:00.000Z',
          before: '2026-02-01T00:00:00.000Z',
        },
        { value: '2026-02-01..', from: '2026-02-01T00:00:00.000Z' },
      ],
    })
    for (const bad of ['published:', 'published:..', 'published:soon..', 'published:2026-01-01'])
      expect(countsAsked([bad]).problem, bad).toContain('must be published:<from>..<to>')
  })

  test('a property, then a type, left out in the type editor: indexed again, its tags no filter', async () => {
    const { h, root, three, index, api } = await site()
    await three()
    const key = (await new ContentTypeRepository(h.server.db).byAlias('news'))?.key as string
    type Body = { siteSearch: boolean; properties: Array<{ alias: string; siteSearch?: unknown }> }
    const read = () => h.json<Body>(`${V1}/document-type/${key}`)
    const body = await read()
    expect(body.siteSearch).toBe(true)
    expect(Object.fromEntries(body.properties.map((p) => [p.alias, p.siteSearch]))).toEqual({
      bodyText: 'high',
      topics: 'normal',
      audience: 'normal',
      internal: false,
    })
    for (const property of body.properties)
      if (property.alias === 'topics') property.siteSearch = false
    const saved = await h.put(`${V1}/document-type/${key}`, body)
    expect(saved.status, await saved.clone().text()).toBe(200)
    await index()
    expect((await api('&tag=topics%3DFerries')).found).toEqual([1, 'Quay'])
    const file = () => readFileSync(join(root, 'components/content-types/news.type.ts'), 'utf8')
    expect(file().match(/siteSearch: false/g)).toHaveLength(2)
    expect(file()).toContain("siteSearch: 'high'")

    // A save that says nothing of it, as another client's, leaves it as it was.
    const { siteSearch: _, ...silent } = await read()
    await h.put(`${V1}/document-type/${key}`, {
      ...silent,
      properties: silent.properties.map(({ siteSearch: _level, ...p }) => p),
    })
    expect((await read()).properties.find((p) => p.alias === 'topics')?.siteSearch).toBe(false)

    expect(
      (await h.put(`${V1}/document-type/${key}`, { ...(await read()), siteSearch: false })).status,
    ).toBe(200)
    await index()
    expect((await api('')).found).toEqual([1, 'Quay'])
    expect(await siteSearchTagProperties(h.server.db)).toEqual(['audience', 'topics'])
  })
})

describe('from the command line', () => {
  test('here: search and its filters, its refusals, and index clear', async () => {
    const here = localSite('search-cli')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    writeFiles(here.dir, FILES)
    expect(cli(here, ['types', 'sync']).code).toBe(0)
    const h = await serveSite(here)
    try {
      const page = pages(h)
      await page('Ferry', 'news', { topics: ['Ferries'] }, '2026-01-10T12:00:00Z')
      await page('Quay', 'article', { topics: ['Ferries'] }, '2026-03-10T12:00:00Z')
      await h.server.jobs.runSearchIndexing()
    } finally {
      await h.db.close()
    }
    const found = cli(here, [
      'search',
      'harbour',
      '--tag',
      'topics=ferries',
      '--to',
      '2026-01-31',
      '-o',
      'json',
    ])
    expect(found.code, found.err).toBe(0)
    expect(JSON.parse(found.out)).toMatchObject({
      total: 1,
      items: [{ name: 'Ferry', contentType: 'news', excerpt: 'The harbour' }],
    })
    expect(cli(here, ['search', 'harbour']).out).toContain('2 of 2')
    const exit = (...args: string[]) => cli(here, ['search', 'harbour', ...args])
    expect(exit('--tag', 'ferries').code).toBe(ERROR_KINDS.usage.exitCode)
    expect(exit('--from', 'soon').code).toBe(ERROR_KINDS.usage.exitCode)
    expect(exit('--count', 'published:soon').code).toBe(ERROR_KINDS.usage.exitCode)
    const unknown = exit('--tag', 'internal=x')
    expect(unknown.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(unknown.err).toContain('there is audience, topics')
    const counted = exit('--count', 'topics')
    expect(counted.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(counted.err).toContain('gives no counts')

    const queued = cli(here, ['index', 'clear', '--queue-only', '-o', 'json'])
    expect(JSON.parse(queued.out)).toEqual({ pages: 0, pending: 2 })
    const cleared = cli(here, ['index', 'clear', '-o', 'json'])
    expect(JSON.parse(cleared.out)).toEqual({ pages: 2, pending: 0 })

    const out = cli(here, ['types', 'property', 'update', 'news', 'topics', '--site-search', 'off'])
    expect(out.code, out.err).toBe(0)
    expect(cli(here, ['types', 'update', 'article', '--no-site-search']).code).toBe(0)
    expect(cli(here, ['index', 'rebuild']).code).toBe(0)
    const after = cli(here, ['search', 'harbour', '-o', 'json'])
    expect(JSON.parse(after.out).items.map((i: { name: string }) => i.name)).toEqual(['Ferry'])
    expect(exit('--tag', 'topics=ferries').err).toContain('there is audience')
  }, 120_000)

  test('a hosted site, with --profile: the same answers and refusals', async () => {
    const { h, three } = await site({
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
    await three()
    const listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    cleanup.push(() => listening.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'search-hosted-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const { token } = (await (
      await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'search' })
    ).json()) as { token: string }
    const run = async (...args: string[]) => {
      const proc = Bun.spawn(['bun', BIN, 'search', ...args, '--profile', 'prod'], {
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
    const found = await run('harbour', '--type', 'news', '--tag', 'topics=Ferries', '-o', 'json')
    expect(found.code, found.err).toBe(0)
    expect(JSON.parse(found.out)).toMatchObject({ total: 1, items: [{ name: 'Ferry' }] })
    const refused = await run('harbour', '--tag', 'colour=red')
    expect(refused.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refused.err).toContain('No Tags property "colour"')
  }, 120_000)
})
