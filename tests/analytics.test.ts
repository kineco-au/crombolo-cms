/**
 * Story 602: analytics tools connected in Settings, the one chosen counting for every website but
 * those left out, its script on published pages and nowhere else, its key from the environment and
 * never shown, figures beside each page and the top pages in Insights, and `crombolo analytics`,
 * here and hosted. Plausible is a stand-in served here.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type AnalyticsProvider,
  analyticsConformance,
  analyticsDays,
  analyticsPeriods,
  analyticsProviderProblems,
  boundedAnalytics,
} from '@crombolo/core'
import {
  AuditLog,
  ContentTypeRepository,
  keptFigures,
  removeKeptFigures,
  UserGroupRepository,
} from '@crombolo/data'
import { addressFilter, plausible, shares } from '@crombolo/plausible'
import { withHeadScript } from '@crombolo/render'
import {
  askedSays,
  changeSays,
  chartOf,
  connectionBodyOf,
  connectionDraftOf,
  countableTools,
  countingBodyOf,
  countingDraftOf,
  keyMark,
  sharesOf,
  statsOf,
} from '../packages/backoffice-host/plugin/analytics-model.js'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { addressOf, loaderScript } from '../packages/server/src/analytics.ts'
import { loadConfig } from '../packages/server/src/config.ts'
import { configureLogging } from '../packages/server/src/logging.ts'
import { ROOT } from '../scripts/packages.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { cli, localSite, serveSite } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const BIN = join(ROOT, 'packages/cli/bin/crombolo.ts')
const API = `${BACKOFFICE}/crombolo/api/analytics`
const SECRET = 'a-secret-key-long-enough-to-seal-with-0123456789'
const KEY = 'plausible-key-never-shown-4f9a'
const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

interface Asked {
  site: string
  body: Record<string, unknown>
}

/** Plausible's Stats API, as far as the story asks of it, and its script. */
function standIn() {
  const asked: Asked[] = []
  let answering: 'ok' | 'busy' | 'down' = 'ok'
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      if (url.pathname === '/js/script.manual.js')
        return new Response('window.counted = true', {
          headers: { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' },
        })
      if (url.pathname !== '/api/v2/query') return new Response('Not Found', { status: 404 })
      const body = (await request.json()) as Record<string, unknown>
      asked.push({ site: String(body.site_id), body })
      if (request.headers.get('authorization') !== `Bearer ${KEY}`)
        return Response.json({ error: 'Invalid API key' }, { status: 401 })
      if (answering === 'busy') return Response.json({ error: 'Too many' }, { status: 429 })
      if (answering === 'down') return new Response('', { status: 502 })
      if (body.site_id === 'nobody.example')
        return Response.json({ error: 'Site does not exist' }, { status: 400 })
      const dimensions = (body.dimensions as string[] | undefined) ?? []
      const [from, to] = body.date_range as string[]
      // Every period ends yesterday: one that ends earlier is the period before.
      const before = to !== analyticsPeriods(1).period.to
      if (dimensions[0] === 'time:day')
        return Response.json({ results: [{ dimensions: [from], metrics: [9] }] })
      if (dimensions[0] === 'visit:source')
        return Response.json({
          results: [
            { dimensions: ['Google'], metrics: [30] },
            { dimensions: ['Direct / None'], metrics: [10] },
          ],
        })
      if (dimensions[0] === 'visit:device')
        return Response.json({
          results: [
            { dimensions: ['Mobile'], metrics: [25] },
            { dimensions: ['Desktop'], metrics: [10] },
            { dimensions: ['Laptop'], metrics: [5] },
          ],
        })
      if (dimensions[0] === 'event:hostname')
        return Response.json({
          results: [
            { dimensions: ['', '/'], metrics: before ? [50] : [120, 80] },
            { dimensions: ['', '/ferry'], metrics: before ? [40] : [60, 50] },
            { dimensions: ['', '/products/gift-box'], metrics: before ? [10] : [20, 15] },
          ],
        })
      return Response.json({
        results: [{ dimensions: [], metrics: before ? [80, 60] : [100, 70] }],
      })
    },
  })
  cleanup.push(() => server.stop(true))
  return {
    address: `http://localhost:${server.port}`,
    asked,
    answer(how: typeof answering) {
      answering = how
    },
  }
}

const reach = (to: (url: string, init?: RequestInit) => Promise<Response>) => ({
  signal: new AbortController().signal,
  fetch: to as typeof fetch,
})

describe('Plausible', () => {
  test('a page’s addresses, each on its host where it has one', () => {
    expect(addressFilter([{ path: '/a' }, { path: '/b' }])).toEqual([
      'is',
      'event:page',
      ['/a', '/b'],
    ])
    expect(addressFilter([{ host: 'a.example', path: '/' }, { path: '/es/' }])).toEqual([
      'or',
      [
        [
          'and',
          [
            ['is', 'event:hostname', ['a.example']],
            ['is', 'event:page', ['/']],
          ],
        ],
        ['is', 'event:page', ['/es/']],
      ],
    ])
    expect(
      shares(
        [
          { name: 'Desktop', visitors: 2 },
          { name: 'Mobile', visitors: 5 },
          { name: 'Laptop', visitors: 4 },
        ],
        { Desktop: 'Computer', Laptop: 'Computer', Mobile: 'Phone' },
      ),
    ).toEqual([
      { name: 'Computer', visitors: 6 },
      { name: 'Phone', visitors: 5 },
    ])
  })

  test('its setup, script and figures, and why it refused', async () => {
    const plausibleAt = standIn()
    const tool = plausible({ address: plausibleAt.address, key: KEY })
    expect(analyticsProviderProblems(tool)).toEqual([])
    expect(tool.problem({})).toContain('Enter the site')
    expect(tool.problem({ site: 'https://a.example' })).toContain('without https://')
    expect(tool.problem({ site: 'a.example' })).toBeUndefined()
    expect(tool.script({ site: 'a.example' })).toMatchObject({
      src: `${plausibleAt.address}/js/script.manual.js`,
      attributes: { 'data-domain': 'a.example' },
    })
    expect(plausible().origins({ site: 'a.example' })).toEqual(['https://plausible.io'])
    const keyless = plausible({ address: plausibleAt.address })
    expect(keyless.reads({ site: 'a.example' })).toBe(false)
    expect(keyless.missing?.()).toBe('Figures need an API key')
    expect(keyless.secret).toEqual({ label: 'API key', variable: 'PLAUSIBLE_API_KEY', set: false })
    expect(tool.reads({ site: 'a.example' })).toBe(true)
    expect(tool.missing?.()).toBeUndefined()
    expect(tool.secret?.set).toBe(true)

    const setup = { site: 'a.example' }
    const periods = analyticsPeriods(30)
    const figures = await tool.page(setup, { addresses: [{ path: '/' }], ...periods }, reach(fetch))
    expect(figures).toMatchObject({
      views: 100,
      visitors: 70,
      before: { views: 80, visitors: 60 },
      sources: [
        { name: 'Google', visitors: 30 },
        { name: 'Direct', visitors: 10 },
      ],
      devices: [
        { name: 'Phone', visitors: 25 },
        { name: 'Computer', visitors: 15 },
      ],
    })
    expect(figures.days).toHaveLength(30)
    expect(figures.days?.[0]).toEqual({ day: periods.period.from, views: 9 })
    expect(plausibleAt.asked.every((a) => a.site === 'a.example')).toBe(true)

    const refusedBy = async (site: string, key: string) =>
      plausible({ address: plausibleAt.address, key })
        .check({ site }, reach(fetch))
        .then(
          () => undefined,
          (error) => [error.failure, error.message],
        )
    expect(await refusedBy('a.example', KEY)).toBeUndefined()
    expect(await refusedBy('a.example', 'wrong')).toEqual(['key', 'Plausible refused the API key.'])
    expect(await refusedBy('nobody.example', KEY)).toEqual([
      'site',
      'Plausible has no site called nobody.example.',
    ])
    plausibleAt.answer('busy')
    expect((await refusedBy('a.example', KEY))?.[0]).toBe('busy')
    plausibleAt.answer('down')
    expect(await refusedBy('a.example', KEY)).toEqual(['down', 'Plausible is not answering.'])
    const nowhere = plausible({ address: 'http://localhost:1', key: KEY })
    expect(
      await nowhere.check(setup, reach(fetch)).then(
        () => '',
        (error) => error.failure,
      ),
    ).toBe('down')
  })

  test('meets the conformance check a tool of a site’s own is held to', async () => {
    const plausibleAt = standIn()
    const report = await analyticsConformance({
      provider: plausible({ address: plausibleAt.address, key: KEY }),
      setup: { site: 'a.example' },
      page: { path: '/' },
    })
    expect(report.checks.filter((c) => !c.ok)).toEqual([])
    expect(report.passed).toBe(true)
  })
})

describe('the contract', () => {
  const quiet: AnalyticsProvider = {
    id: 'quiet',
    name: 'Quiet',
    fields: [{ id: 'site', label: 'Site' }],
    problem: (setup) => (setup.site ? undefined : 'Enter the site.'),
    script: () => ({ src: 'https://quiet.example/q.js' }),
    origins: () => ['https://quiet.example'],
    reads: () => true,
    page: () => new Promise(() => {}),
    top: async () => [],
    check: async () => {
      throw new Error('no such site')
    },
    timeoutMs: 50,
  }

  test('what is not a tool is refused, and calls are bounded', async () => {
    expect(analyticsProviderProblems(null)).toEqual(['it is not an object'])
    expect(analyticsProviderProblems({ id: 'Bad Id', name: '', fields: [] })).toEqual(
      expect.arrayContaining([
        'its id is not a lowercase word',
        'it has no name',
        'it has no fields',
      ]),
    )
    const bounded = boundedAnalytics(quiet)
    const call = reach(fetch)
    const hung = await bounded
      .page({ site: 'a' }, { addresses: [], ...analyticsPeriods(7) }, call)
      .catch((error) => [error.failure, error.message])
    expect(hung).toEqual(['down', 'Quiet did not answer within 0 seconds.'])
    const thrown = await bounded
      .check({ site: 'a' }, call)
      .catch((error) => [error.name, error.failure])
    expect(thrown).toEqual(['AnalyticsError', 'failed'])
    const report = await analyticsConformance({
      provider: quiet,
      setup: { site: 'a' },
      page: { path: '/' },
    })
    expect(report.passed).toBe(false)
    expect(report.checks.find((c) => c.name === 'answers a check')?.detail).toBe('no such site')
  })

  test('a period ends yesterday and is compared with the one before it', () => {
    const { period, before } = analyticsPeriods(7, new Date('2026-12-18T10:00:00Z'))
    expect(period).toEqual({ from: '2026-12-11', to: '2026-12-17' })
    expect(before).toEqual({ from: '2026-12-04', to: '2026-12-10' })
    expect(analyticsDays(period)).toHaveLength(7)
  })

  test('the config names tools once, and only one is set up there', () => {
    const tool = plausible()
    expect(loadConfig({ analytics: { tools: [tool] } }).analytics).toEqual({
      tools: [tool],
      consent: 'banner',
    })
    expect(() => loadConfig({ analytics: { tools: [tool, plausible()] } })).toThrow(
      'names Plausible twice',
    )
    expect(() => loadConfig({ analytics: { tools: [{} as AnalyticsProvider] } })).toThrow(
      'not an analytics tool',
    )
    expect(() =>
      loadConfig({ analytics: { tools: [tool], consent: 'never' as 'always' } }),
    ).toThrow('banner or always')
  })

  test('the script a page loads, at once or once the visitor agrees', () => {
    const inConfig = { tool: boundedAnalytics(plausible()), values: { site: 'b.example' } }
    const waits = loaderScript(inConfig, 'banner')
    expect(waits).toContain('"data-domain","b.example"')
    expect(waits).toContain('c.analytics={allow:load')
    expect(waits).not.toContain('load();})')
    expect(loaderScript(inConfig, 'always')).toContain('load();})')
    expect(withHeadScript('<html><head><title>t</title></head></html>', '/x.js')).toBe(
      '<html><head><title>t</title><script defer src="/x.js"></script></head></html>',
    )
    expect(withHeadScript('<main></main>', '/x.js')).toBe('<main></main>')
    expect(addressOf('//a.example/es/')).toEqual({ host: 'a.example', path: '/es/' })
    expect(addressOf('/about')).toEqual({ path: '/about' })
    expect(addressOf('#')).toBeUndefined()
  })
})

describe('the screens’ words', () => {
  test('changes, figures, the chart, shares and the setup sent', () => {
    expect(changeSays(1985, 1890)).toBe('↑ 5%')
    expect(changeSays(1207, 1312)).toBe('↓ 8%')
    expect(changeSays(5, 0)).toBe('New')
    expect(
      statsOf({ views: 1985, visitors: 1469, before: { views: 1890, visitors: 1400 } }, 30)[0],
    ).toMatchObject({ value: '1,985', change: '↑ 5%', before: '1,890 in the 30 days before' })
    const chart = chartOf([
      { day: '2026-12-01', views: 42 },
      { day: '2026-12-02', views: 0 },
      { day: '2026-12-03', views: 57 },
    ])
    expect(chart).toMatchObject({ top: 60, mid: 30, first: '1 Dec', last: '3 Dec' })
    expect(chart.label).toBe('Views by day from 1 Dec to 3 Dec, 99 in all, most in a day 57')
    expect(chart.bars[1]?.title).toBe('2 Dec: 0 views')
    expect(
      sharesOf([
        { name: 'Phone', visitors: 3 },
        { name: 'Computer', visitors: 1 },
      ]),
    ).toMatchObject([
      { name: 'Phone', percent: '75%' },
      { name: 'Computer', percent: '25%' },
    ])
    expect(askedSays('2026-12-18T09:15:00', new Date('2026-12-18T12:00:00'))).toBe('09:15')
    const tool = {
      id: 'plausible',
      fields: [{ id: 'site' }],
      values: { site: 'a.example' },
      secret: { set: true },
      setUp: true,
    }
    const draft = connectionDraftOf(tool)
    expect(draft).toEqual({ site: 'a.example' })
    expect(connectionBodyOf({ site: ' b.example ' })).toEqual({ values: { site: 'b.example' } })
    expect(connectionBodyOf({ site: ' ' })).toEqual({ values: {} })
    expect(keyMark(tool)).toBe('set')
    expect(keyMark({ ...tool, secret: { set: false } })).toBe('unset')
    expect(keyMark({ ...tool, refused: { failure: 'key' } })).toBe('refused')
    expect(keyMark({ ...tool, secret: null })).toBeUndefined()

    const view = {
      tools: [tool, { id: 'google', setUp: false }],
      counting: { id: 'plausible' },
      websites: [
        { key: 'h', hosts: ['harbour.example'], counted: true },
        { key: 's', hosts: ['shop.example'], counted: false },
      ],
    }
    expect(countableTools(view).map((t: { id: string }) => t.id)).toEqual(['plausible'])
    const counting = countingDraftOf(view)
    expect(counting).toEqual({ tool: 'plausible', websites: { h: true, s: false } })
    expect(countingBodyOf(counting, view)).toEqual({})
    expect(countingBodyOf({ tool: 'google', websites: { h: false, s: false } }, view)).toEqual({
      tool: 'google',
      websites: { h: false },
    })
  })
})

const FILES = {
  'components/content-types/article.type.ts': `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const article = pageType({
  name: 'article',
  allowAtRoot: true,
  get allowChildren() {
    return [article]
  },
  properties: { bodyText: { type: textarea, name: 'Body' } },
})
`,
  'components/content-types/article.tsx':
    'export default function Page({ model }) {\n  return <html><head><title>{model.name}</title></head><body><p>{model.name}</p></body></html>\n}\n',
}

async function page(h: Harness, name: string, parent: string | null = null, publish = true) {
  const created = await h.post(`${V1}/document`, {
    documentType: { id: (await new ContentTypeRepository(h.server.db).byAlias('article'))?.key },
    parent: parent ? { id: parent } : null,
    values: [{ alias: 'bodyText', value: name, culture: null, segment: null }],
    variants: [{ culture: null, segment: null, name }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  const key = created.headers.get('umb-generated-resource') as string
  if (publish) await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
  return key
}

/** A site counting with the stand-in Plausible, its key given as the environment would, or none. */
async function site(config: Record<string, unknown> = {}, key: string | null = KEY) {
  const plausibleAt = standIn()
  const root = mkdtempSync(join(process.cwd(), 'output', 'analytics-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...FILES })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      secretKey: SECRET,
      allowPrivateAddresses: true,
      analytics: {
        tools: [plausible({ address: plausibleAt.address, ...(key ? { key } : {}) })],
      },
      ...config,
    },
  })
  cleanup.push(() => h.db.close().catch(() => {}))
  h.server.jobs.stop()
  const home = await page(h, 'Harbour')
  const ferry = await page(h, 'Ferry', home)
  return { h, home, ferry, plausibleAt }
}

const visit = async (h: Harness, path: string, host = 'localhost') =>
  (await h.server.fetch(new Request(`http://${host}${path}`))).text()
const scriptIn = (html: string) =>
  /<script defer src="(\/crombolo\/analytics\/[0-9a-f]+\.js)">/.exec(html)?.[1]

/** A second tool, so a site can connect two and choose the one that counts. */
function otherTool(): AnalyticsProvider {
  return {
    id: 'other',
    name: 'Other',
    fields: [{ id: 'property', label: 'Property ID' }],
    secret: { label: 'Key', variable: 'OTHER_KEY', set: true },
    problem: (setup) => (setup.property ? undefined : 'Enter the property.'),
    script: (setup) => ({
      src: 'https://other.example/o.js',
      attributes: { 'data-property': String(setup.property) },
    }),
    origins: () => ['https://other.example'],
    reads: () => true,
    page: async () => ({ views: 7, visitors: 5, before: { views: 3, visitors: 2 } }),
    top: async () => [],
    check: async () => {},
  }
}

const connect = (h: Harness, values: Record<string, string>, tool = 'plausible') =>
  h.put(`${API}/connections/${tool}`, { values })

/** Gives each page its own domain, so each is a website. */
async function domains(h: Harness, pages: ReadonlyArray<readonly [string, string]>) {
  for (const [key, domainName] of pages) {
    const set = await h.put(`${V1}/document/${key}/domains`, {
      defaultIsoCode: 'en-US',
      domains: [{ domainName, isoCode: 'en-US' }],
    })
    expect(set.status, await set.clone().text()).toBe(200)
  }
}

type View = {
  tools: Array<{
    id: string
    values: Record<string, string>
    setUp: boolean
    connected: boolean
    refused: { failure: string; message: string } | null
    reads: boolean
    secret: { variable: string; set: boolean } | null
  }>
  counting: { id: string; name: string } | null
  consent: string
  websites: Array<{ key: string; hosts: string[]; counted: boolean }>
}

describe(`on a site (${dialectUnderTest})`, () => {
  test('connected in Settings, every published page carries the script; cleared, none does', async () => {
    const { h, home } = await site({}, null)
    const before = await visit(h, '/')
    expect(scriptIn(before)).toBeUndefined()
    expect(await h.json(`${API}/status`)).toMatchObject({ setUp: false })
    expect(await h.json<View>(`${API}/setup`)).toMatchObject({
      tools: [{ id: 'plausible', setUp: false, connected: false, values: {} }],
      counting: null,
      consent: 'banner',
      websites: [],
    })

    expect((await h.put(`${API}/connections/plausible`, 'nope')).status).toBe(400)
    expect((await connect(h, { site: 'https://a.example' })).status).toBe(400)
    expect((await connect(h, { site: 'a' }, 'matomo')).status).toBe(404)
    const saved = await connect(h, { site: 'harbour.example' })
    expect(saved.status, await saved.clone().text()).toBe(200)
    // The first tool connected counts.
    expect(await saved.json()).toMatchObject({
      tools: [
        {
          id: 'plausible',
          values: { site: 'harbour.example' },
          setUp: true,
          connected: true,
          refused: null,
          secret: { label: 'API key', variable: 'PLAUSIBLE_API_KEY', set: false },
          reads: false,
        },
      ],
      counting: { id: 'plausible', name: 'Plausible' },
    })
    const html = await visit(h, '/')
    const src = scriptIn(html)
    expect(src).toBeDefined()
    expect(html.replace(/<script defer src="[^"]+"><\/script>/, '')).toBe(before)
    expect(scriptIn(await visit(h, '/ferry'))).toBe(src)
    const loader = await h.server.fetch(new Request(`http://localhost${src}`))
    expect(loader.headers.get('cache-control')).toContain('immutable')
    expect(await loader.text()).toContain('"data-domain","harbour.example"')
    expect(await h.json(`${API}/status`)).toMatchObject({ setUp: true })

    // A preview and the back office's own render carry none.
    const link = await h.post(`${BACKOFFICE}/crombolo/api/preview-link`, { document: home })
    const { url } = (await link.json()) as { url: string }
    const opened = await h.server.fetch(new Request(url, { redirect: 'manual' }))
    const cookie = opened.headers.get('set-cookie')?.split(';')[0] as string
    const previewed = await (
      await h.server.fetch(new Request('http://localhost/', { headers: { cookie } }))
    ).text()
    expect(previewed).toContain('Harbour')
    expect(scriptIn(previewed)).toBeUndefined()

    // Without a key the figures are not asked for, and Settings says why, on its card too.
    expect(await h.json(`${BACKOFFICE}/crombolo/api/settings-attention`)).toMatchObject({
      items: expect.arrayContaining([
        {
          card: 'Crombolo.Dashboard.Analytics',
          area: 'Analytics',
          reason: 'Figures need an API key',
        },
      ]),
    })
    expect(await h.json(`${API}/check`, { method: 'POST' })).toMatchObject({
      tool: { id: 'plausible' },
      ok: true,
      counts: true,
      reads: false,
      message: 'Connected. Figures need an API key.',
    })
    expect(await h.json(`${API}/page?page=${home}`)).toMatchObject({
      published: true,
      reads: false,
    })

    // Saved with no ID, it is cleared, as removing it is.
    const emptied = await connect(h, { site: ' ' })
    expect(await emptied.json()).toMatchObject({ tools: [{ setUp: false }], counting: null })
    expect(scriptIn(await visit(h, '/'))).toBeUndefined()
    expect((await h.server.fetch(new Request(`http://localhost${src}`))).status).toBe(404)
    await connect(h, { site: 'harbour.example' })
    expect((await h.del(`${API}/connections/plausible`)).status).toBe(200)
    expect(scriptIn(await visit(h, '/'))).toBeUndefined()
    expect((await h.call(`${API}/check`, { method: 'POST' })).status).toBe(409)
    const audited = await new AuditLog(h.server.db).page({ category: 'settings' }, { limit: 50 })
    expect(
      audited.items
        .filter((e) => e.entityType === 'Analytics')
        .map((e) => e.action)
        .sort(),
    ).toEqual(['Clear', 'Clear', 'Save', 'Save'])
  })

  test('a workspace’s site carries no script', async () => {
    const { h } = await site({ workspaces: true, workspacesHost: '{workspace}.preview.test' })
    await connect(h, { site: 'harbour.example' })
    const workspaces = `${BACKOFFICE}/crombolo/api/workspaces`
    const made = await h.post(workspaces, { name: 'Spring sale' })
    expect(made.status).toBe(201)
    const { key } = (await made.json()) as { key: string }
    const { url } = (await (await h.post(`${workspaces}/${key}/open`, { path: '/' })).json()) as {
      url: string
    }
    const handoff = await h.server.fetch(new Request(url, { redirect: 'manual' }))
    const cookie = handoff.headers.getSetCookie()[0]?.split(';')[0] as string
    const inWorkspace = await (
      await h.server.fetch(new Request(new URL('/', url), { headers: { cookie } }))
    ).text()
    expect(inWorkspace).toContain('Harbour')
    expect(scriptIn(inWorkspace)).toBeUndefined()
    expect(scriptIn(await visit(h, '/'))).toBeDefined()
  })

  test('the key is from the environment, and never in a page, the log, the database or an answer', async () => {
    const { h, home, plausibleAt } = await site()
    const logs = mkdtempSync(join(process.cwd(), 'output', 'analytics-logs-'))
    cleanup.push(() => rmSync(logs, { recursive: true, force: true }))
    configureLogging({ logsDir: logs, level: 'debug', console: false })
    cleanup.push(() =>
      configureLogging({ logsDir: join(logs, 'after'), level: 'info', console: false }),
    )
    // A key given beside the IDs is not kept: only the environment gives it.
    const given = await connect(h, { site: 'harbour.example', key: 'typed-in-key' })
    expect(given.status).toBe(200)
    const answered = await given.text()
    expect(answered).not.toContain(KEY)
    expect(answered).not.toContain('typed-in-key')
    expect(JSON.parse(answered)).toMatchObject({
      tools: [
        {
          values: { site: 'harbour.example' },
          secret: { label: 'API key', variable: 'PLAUSIBLE_API_KEY', set: true },
          reads: true,
        },
      ],
    })
    expect(await h.json(`${API}/check?tool=plausible`, { method: 'POST' })).toMatchObject({
      ok: true,
      reads: true,
      message: 'Connected.',
    })
    expect(await h.json(`${BACKOFFICE}/crombolo/api/settings-attention`)).not.toMatchObject({
      items: expect.arrayContaining([expect.objectContaining({ area: 'Analytics' })]),
    })

    const stored = await h.server.db.q.selectFrom('key_value').select('value').execute()
    expect(JSON.stringify(stored)).not.toContain(KEY)
    expect(JSON.stringify(stored)).not.toContain('typed-in-key')
    const audit = await new AuditLog(h.server.db).page({ category: 'settings' }, { limit: 50 })
    expect(JSON.stringify(audit.items)).not.toContain(KEY)
    expect(audit.items.map((e) => e.detail)).toContain('Plausible, Site harbour.example')
    const html = await visit(h, '/')
    const loader = await visit(h, scriptIn(html) as string)
    expect(html + loader).not.toContain(KEY)
    const figures = await h.call(`${API}/page?page=${home}`)
    expect(await figures.text()).not.toContain(KEY)
    plausibleAt.answer('down')
    await h.call(`${API}/top?days=7`)
    await h.json(`${API}/check`, { method: 'POST' })
    expect(plausibleAt.asked.length).toBeGreaterThan(0)
    const logged = readdirSync(logs)
      .filter((file) => file.endsWith('.json') || file.includes('Crombolo'))
      .map((file) => readFileSync(join(logs, file), 'utf8'))
      .join('\n')
    expect(logged).not.toContain(KEY)
  })

  test('a key the tool refuses is said plainly, and Settings marks it until it answers', async () => {
    const { h, home } = await site({}, 'wrong')
    await connect(h, { site: 'harbour.example' })
    expect(await h.json(`${API}/check`, { method: 'POST' })).toMatchObject({
      ok: false,
      failure: 'key',
      message: 'Plausible refused the API key.',
    })
    const refusedView = await h.json<View>(`${API}/setup`)
    expect(refusedView.tools[0]).toMatchObject({
      setUp: true,
      connected: false,
      refused: { failure: 'key', message: 'Plausible refused the API key.' },
    })
    // It still counts: the script needs no key.
    expect(scriptIn(await visit(h, '/'))).toBeDefined()
    expect(await h.json(`${API}/page?page=${home}`)).toMatchObject({
      problem: { failure: 'key' },
    })
    // New IDs start again.
    await connect(h, { site: 'other.example' })
    expect((await h.json<View>(`${API}/setup`)).tools[0]).toMatchObject({
      connected: true,
      refused: null,
    })
  })

  test('a page’s figures: every address, kept 15 minutes, and the last kept when the tool is busy', async () => {
    const { h, home, ferry, plausibleAt } = await site()
    await connect(h, { site: 'harbour.example' })
    // Renamed, its earlier address is counted too.
    const document = await h.json<{ variants: Array<Record<string, unknown>>; values: unknown[] }>(
      `${V1}/document/${ferry}`,
    )
    const renamed = await h.put(`${V1}/document/${ferry}`, {
      values: document.values,
      variants: [{ culture: null, segment: null, name: 'Ferry times' }],
    })
    expect(renamed.status, await renamed.clone().text()).toBe(200)
    await h.put(`${V1}/document/${ferry}/publish`, { publishSchedules: [] })

    type Found = {
      published: boolean
      addresses: Array<{ path: string; until?: string }>
      figures: { views: number; before: { views: number } } | null
      askedAt: string | null
      problem: { failure: string; message: string } | null
    }
    const found = await h.json<Found>(`${API}/page?page=${ferry}&days=7`)
    expect(found.addresses.map((a) => a.path).sort()).toEqual(['/ferry', '/ferry-times'])
    expect(found.addresses.find((a) => a.path === '/ferry')?.until).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(found.figures).toMatchObject({ views: 100, before: { views: 80 } })
    const sent = plausibleAt.asked.at(-1)?.body.filters as unknown[]
    expect(JSON.stringify(sent)).toContain('/ferry-times')
    expect(JSON.stringify(sent)).toContain('"/ferry"')

    // By path, as the command line names a page, and kept: the tool is not asked again.
    const asked = plausibleAt.asked.length
    const again = await h.json<Found>(`${API}/page?page=/ferry-times&days=7`)
    expect(again.askedAt).toBe(found.askedAt)
    expect(plausibleAt.asked.length).toBe(asked)

    // Down, with nothing kept: it says so, and there are no figures.
    plausibleAt.answer('down')
    const none = await h.json<Found>(`${API}/page?page=${home}&days=90`)
    expect(none).toMatchObject({ figures: null, problem: { failure: 'down' } })

    plausibleAt.answer('ok')
    // Old, and the tool busy: the last figures with their time, and it is left alone a while.
    await h.server.db.q
      .updateTable('analytics_figure')
      .set({ asked_at: '2026-01-01T00:00:00.000Z' })
      .execute()
    plausibleAt.answer('busy')
    const busy = await h.json<Found>(`${API}/page?page=${ferry}&days=7`)
    expect(busy.figures).toMatchObject({ views: 100 })
    expect(busy.problem).toEqual({
      failure: 'busy',
      message: 'Plausible has had too many requests.',
    })
    expect(new Date(busy.askedAt as string).getFullYear()).toBe(2026)
    const quiet = plausibleAt.asked.length
    await h.json(`${API}/page?page=${ferry}&days=7`)
    expect(plausibleAt.asked.length).toBe(quiet)

    const unpublished = await page(h, 'Draft', null, false)
    expect(await h.json(`${API}/page?page=${unpublished}`)).toMatchObject({ published: false })
    expect((await h.call(`${API}/page?page=${home}&days=12`)).status).toBe(400)
    expect(await removeKeptFigures(h.server.db, new Date('2026-06-01'))).toBeGreaterThan(0)
    expect(await keptFigures(h.server.db, 'nothing')).toBeUndefined()
  })

  test('top pages leave out what a person may not open, and are refused without Insights', async () => {
    const { h, home } = await site()
    await connect(h, { site: 'harbour.example' })
    type Top = {
      pages: Array<{ key: string; name: string; views: number; viewsBefore: number }>
      others: Array<{ path: string }> | null
    }
    const top = await h.json<Top>(`${API}/top`)
    expect(top.pages.map((p) => [p.name, p.views, p.viewsBefore])).toEqual([
      ['Harbour', 120, 50],
      ['Ferry', 60, 40],
    ])
    expect(top.others?.map((o) => o.path)).toEqual(['/products/gift-box'])

    const ferry = top.pages.find((p) => p.name === 'Ferry')?.key as string
    const groups = new UserGroupRepository(h.server.db)
    const writers = await groups.byAlias('writer')
    if (!writers) throw new Error('no writer group')
    await groups.save({
      ...writers,
      sections: [...new Set([...writers.sections, 'insights'])],
      startNodes: { ...writers.startNodes, document: { root: false, key: ferry } },
    })
    const writer = await signInAsGroup(h, 'writer', 'kit@example.com')
    const seen = await writer.json<Top>(`${API}/top`)
    expect(seen.pages.map((p) => p.name)).toEqual(['Ferry'])
    expect(seen.others).toBeNull()
    // The page they may open shows them its figures; the one they may not is not found.
    expect((await writer.call(`${API}/page?page=${ferry}`)).status).toBe(200)
    expect((await writer.call(`${API}/page?page=${home}`)).status).toBe(404)
    expect((await writer.call(`${API}/setup`)).status).toBe(403)
    expect((await writer.put(`${API}/counting`, { tool: 'plausible' })).status).toBe(403)
    await groups.save({ ...writers, sections: writers.sections.filter((s) => s !== 'insights') })
    const without = await writer.call(`${API}/top`)
    expect(without.status).toBe(403)
    expect(await without.text()).toContain('You may not see the top pages')
    expect((await writer.call(`${API}/page?page=${ferry}`)).status).toBe(200)
  })

  test('a page in two languages: each language’s addresses apart, and both together', async () => {
    const { h, plausibleAt } = await site()
    expect(
      (
        await h.post(`${V1}/language`, {
          isoCode: 'da-DK',
          name: 'Danish',
          isDefault: false,
          isMandatory: false,
          fallbackIsoCode: null,
        })
      ).status,
    ).toBe(201)
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('article'))?.key as string
    const type = await h.json<Record<string, unknown>>(`${V1}/document-type/${typeKey}`)
    expect(
      (await h.put(`${V1}/document-type/${typeKey}`, { ...type, variesByCulture: true })).status,
    ).toBe(200)
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [],
      variants: [
        { culture: 'en-US', segment: null, name: 'Tides' },
        { culture: 'da-DK', segment: null, name: 'Tidevand' },
      ],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const tides = created.headers.get('umb-generated-resource') as string
    expect(
      (
        await h.put(`${V1}/document/${tides}/domains`, {
          defaultIsoCode: 'en-US',
          domains: [
            { domainName: 'tides.example', isoCode: 'en-US' },
            { domainName: 'tides.example/da', isoCode: 'da-DK' },
          ],
        })
      ).status,
    ).toBe(200)
    const published = await h.put(`${V1}/document/${tides}/publish`, {
      publishSchedules: [{ culture: 'en-US' }, { culture: 'da-DK' }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    await connect(h, { site: 'tides.example' })

    type Found = {
      cultures: string[]
      addresses: Array<{ host?: string; path: string; culture?: string | null }>
    }
    const both = await h.json<Found>(`${API}/page?page=${tides}`)
    expect(both.cultures.map((c) => c.toLowerCase()).sort()).toEqual(['da-dk', 'en-us'])
    expect(both.addresses.map((a) => `${a.host}${a.path}`).sort()).toEqual([
      'tides.example/',
      'tides.example/da/',
    ])
    plausibleAt.asked.length = 0
    const danish = await h.json<Found>(`${API}/page?page=${tides}&culture=da-DK`)
    expect(danish.addresses.map((a) => `${a.host}${a.path}`)).toEqual(['tides.example/da/'])
    expect(JSON.stringify(plausibleAt.asked[0]?.body.filters)).not.toContain('"/"')
  })

  test('two tools connected: only the one chosen counts and gives figures, every website moving at once; a website left out has no script', async () => {
    const plausibleAt = standIn()
    const { h, home } = await site({
      analytics: {
        tools: [plausible({ address: plausibleAt.address, key: KEY }), otherTool()],
      },
    })
    const shop = await page(h, 'Shop')
    await page(h, 'Cart', shop)
    await domains(h, [
      [home, 'harbour.example'],
      [shop, 'shop.example'],
    ])
    await h.put(`${V1}/document/${shop}/publish`, { publishSchedules: [] })
    await connect(h, { site: 'harbour.example' })
    const both = await connect(h, { property: '412883907' }, 'other')
    expect(await both.json()).toMatchObject({
      tools: [
        { id: 'plausible', connected: true },
        { id: 'other', connected: true },
      ],
      counting: { id: 'plausible' },
      websites: [
        { hosts: ['harbour.example'], counted: true },
        { hosts: ['shop.example'], counted: true },
      ],
    })

    // One script for every website, from the tool that counts.
    const harbour = scriptIn(await visit(h, '/', 'harbour.example'))
    expect(scriptIn(await visit(h, '/', 'shop.example'))).toBe(harbour)
    expect(scriptIn(await visit(h, '/cart', 'shop.example'))).toBe(harbour)
    expect(await visit(h, harbour as string)).toContain('"data-domain","harbour.example"')

    // A website's figures come from that tool, kept to its domain.
    plausibleAt.asked.length = 0
    await h.json(`${API}/page?page=${shop}`)
    expect(new Set(plausibleAt.asked.map((a) => a.site))).toEqual(new Set(['harbour.example']))
    expect(JSON.stringify(plausibleAt.asked[0]?.body.filters)).toContain('shop.example')

    // Chosen, the other counts for both, and gives the figures.
    expect((await h.put(`${API}/counting`, { tool: 'other' })).status).toBe(200)
    const other = scriptIn(await visit(h, '/', 'harbour.example'))
    expect(other).not.toBe(harbour)
    expect(scriptIn(await visit(h, '/', 'shop.example'))).toBe(other)
    expect(await visit(h, other as string)).toContain('"data-property","412883907"')
    expect(await h.json(`${API}/page?page=${home}`)).toMatchObject({
      tool: 'Other',
      figures: { views: 7 },
    })

    // Left out, the shop carries no script and its pages show no figures; put back, it counts.
    const left = await h.put(`${API}/counting`, { websites: { 'shop.example': false } })
    expect(await left.json()).toMatchObject({
      websites: [{ counted: true }, { counted: false }],
    })
    expect(scriptIn(await visit(h, '/', 'shop.example'))).toBeUndefined()
    expect(scriptIn(await visit(h, '/', 'harbour.example'))).toBe(other)
    expect((await h.call(`${API}/page?page=${shop}`)).status).toBe(409)
    await h.put(`${API}/counting`, { websites: { [shop]: true } })
    expect(scriptIn(await visit(h, '/cart', 'shop.example'))).toBe(other)

    expect((await h.put(`${API}/counting`, { tool: 'nobody' })).status).toBe(404)
    expect(
      (await h.put(`${API}/counting`, { websites: { 'nowhere.example': false } })).status,
    ).toBe(404)
    await h.del(`${API}/connections/plausible`)
    expect((await h.put(`${API}/counting`, { tool: 'plausible' })).status).toBe(409)
    const audit = await new AuditLog(h.server.db).page({ category: 'settings' }, { limit: 50 })
    expect(audit.items.map((e) => e.detail)).toEqual(
      expect.arrayContaining([
        'counts visits with Other',
        'shop.example left out',
        'shop.example put back',
      ]),
    )
  })

  test('with one website there are no checkboxes, and nothing to leave out', async () => {
    const { h, home } = await site()
    await domains(h, [[home, 'harbour.example']])
    await connect(h, { site: 'harbour.example' })
    expect((await h.json<View>(`${API}/setup`)).websites).toEqual([])
    const refused = await h.put(`${API}/counting`, { websites: { 'harbour.example': false } })
    expect(refused.status).toBe(409)
    expect(scriptIn(await visit(h, '/', 'harbour.example'))).toBeDefined()
  })

  test('with consent always, the script loads at once, and Settings says so', async () => {
    const plausibleAt = standIn()
    const { h } = await site({
      analytics: { tools: [plausible({ address: plausibleAt.address })], consent: 'always' },
    })
    await connect(h, { site: 'harbour.example' })
    expect(await h.json(`${API}/setup`)).toMatchObject({ consent: 'always' })
    const src = scriptIn(await visit(h, '/'))
    expect(await visit(h, src as string)).toContain('load();})')
  })

  test('with no tool in the config, nothing of it shows but Settings saying how to add one', async () => {
    const { h, home } = await site({ analytics: { tools: [] } })
    expect(await h.json(`${API}/setup`)).toMatchObject({ tools: [], counting: null })
    expect(await h.json(`${API}/status`)).toMatchObject({ setUp: false })
    expect((await h.call(`${API}/page?page=${home}`)).status).toBe(409)
    expect((await h.json<{ reads: boolean }>(`${API}/top`)).reads).toBe(false)
  })

  test('without a secret key the key still serves, and a private address is refused unless allowed', async () => {
    const { h, plausibleAt } = await site({ secretKey: undefined, allowPrivateAddresses: false })
    expect((await connect(h, { site: 'a.example' })).status).toBe(200)
    expect((await h.json<View>(`${API}/setup`)).tools[0]).toMatchObject({
      secret: { set: true },
      reads: true,
    })
    expect(await h.json(`${API}/check`, { method: 'POST' })).toMatchObject({ ok: false })
    expect(plausibleAt.asked).toEqual([])
  })

  test('with several websites, Top pages lists those counted and keeps to the one chosen', async () => {
    const { h, home, plausibleAt } = await site()
    const shop = await page(h, 'Shop')
    const tides = await page(h, 'Tides')
    await domains(h, [
      [home, 'harbour.example'],
      [shop, 'shop.example'],
      [tides, 'tides.example'],
    ])
    await connect(h, { site: 'harbour.example' })
    await h.put(`${API}/counting`, { websites: { 'tides.example': false } })
    const { websites } = await h.json<View>(`${API}/setup`)
    plausibleAt.asked.length = 0
    const top = await h.json<{ websites: Array<{ hosts: string[] }> }>(
      `${API}/top?website=${websites[1]?.key}`,
    )
    expect(top.websites.map((w) => w.hosts[0])).toEqual(['harbour.example', 'shop.example'])
    expect(new Set(plausibleAt.asked.map((a) => a.site))).toEqual(new Set(['harbour.example']))
    expect(JSON.stringify(plausibleAt.asked[0]?.body.filters)).toContain('shop.example')
  })

  test('Insights shows for a tool counting with searches not counted', async () => {
    const { h } = await site({ siteSearch: { countSearches: false } })
    const sections = async () =>
      (await h.json<{ allowedSections: string[] }>(`${V1}/user/current`)).allowedSections
    expect(await sections()).not.toContain('Crombolo.Section.Insights')
    await connect(h, { site: 'a.example' })
    expect(await sections()).toContain('Crombolo.Section.Insights')
  })
})

describe('crombolo analytics', () => {
  test('here: set, show, check, count, leave-out, put-back, page, top and clear, and their refusals', async () => {
    const plausibleAt = standIn()
    const here = localSite('analytics-cli')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    writeFiles(here.dir, FILES)
    writeFileSync(
      join(here.dir, 'crombolo.config.ts'),
      `import { plausible } from '@crombolo/plausible'\n\nexport default { analytics: { tools: [plausible({ address: '${plausibleAt.address}', key: process.env.PLAUSIBLE_API_KEY })] } }\n`,
    )
    const env = {
      CROMBOLO_SECRET_KEY: SECRET,
      CROMBOLO_ALLOW_PRIVATE_ADDRESSES: 'true',
      PLAUSIBLE_API_KEY: '',
    }
    expect(cli(here, ['types', 'sync'], env).code).toBe(0)
    const h = await serveSite(here)
    let home: string
    try {
      home = await page(h, 'Harbour')
    } finally {
      await h.db.close()
    }
    // Asynchronously: the stand-in answers from this process while a command waits on it.
    let key = ''
    const run = async (...args: string[]) => {
      const proc = Bun.spawn(['bun', BIN, 'analytics', ...args], {
        cwd: here.dir,
        env: here.env({ ...env, PLAUSIBLE_API_KEY: key }),
        stdin: 'ignore',
        stdout: 'pipe',
        stderr: 'pipe',
      })
      const [out, err, code] = await Promise.all([
        new Response(proc.stdout).text(),
        new Response(proc.stderr).text(),
        proc.exited,
      ])
      return { out, err, code }
    }
    const json = async (...args: string[]) => {
      const { code, out, err } = await run(...args, '-o', 'json')
      expect(code, err).toBe(0)
      return JSON.parse(out)
    }
    expect(await json('show')).toMatchObject({ counting: null, tools: [{ setUp: false }] })
    expect((await run('set', '--value', 'nope')).code).toBe(ERROR_KINDS.usage.exitCode)
    expect((await run('set', '--value', 'colour=red')).err).toContain('asks for no colour')
    expect((await run('set', '--tool', 'matomo', '--value', 'site=a')).code).toBe(
      ERROR_KINDS.usage.exitCode,
    )
    expect((await run('set', '--key')).code).toBe(ERROR_KINDS.usage.exitCode)
    expect((await run('check')).code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(await json('set', '--value', 'site=harbour.example')).toMatchObject({
      tools: [{ values: { site: 'harbour.example' }, connected: true, reads: false }],
      counting: { id: 'plausible' },
    })
    expect((await run('show')).out).toContain('API key      PLAUSIBLE_API_KEY, not set')
    expect(await json('check')).toMatchObject({
      ok: true,
      reads: false,
      message: 'Connected. Figures need an API key.',
    })
    // Set in the environment, as a restarted site has it.
    key = KEY
    const shown = await run('show', '-o', 'json')
    expect(shown.out + shown.err).not.toContain(KEY)
    expect(JSON.parse(shown.out)).toMatchObject({
      tools: [{ secret: { variable: 'PLAUSIBLE_API_KEY', set: true }, reads: true }],
    })
    expect(await json('check', '--tool', 'plausible')).toMatchObject({ ok: true, reads: true })
    expect(await json('count', 'plausible')).toMatchObject({ counting: { id: 'plausible' } })
    expect((await run('count', 'matomo')).code).toBe(ERROR_KINDS.usage.exitCode)
    expect((await run('leave-out', home)).code).toBe(ERROR_KINDS.not_found.exitCode)
    expect((await run('put-back', 'nowhere.example')).code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(await json('page', '/', '--days', '7')).toMatchObject({ figures: { views: 100 } })
    expect(await json('page', home)).toMatchObject({ page: { key: home } })
    expect((await run('page', '/nowhere')).code).toBe(ERROR_KINDS.not_found.exitCode)
    expect((await json('top')).pages.map((p: { name: string }) => p.name)).toEqual(['Harbour'])
    expect((await run('top', '--website', 'nowhere.example')).code).toBe(
      ERROR_KINDS.not_found.exitCode,
    )
    key = 'wrong'
    const refused = await run('check')
    expect(refused.code).toBe(ERROR_KINDS.unavailable.exitCode)
    expect(refused.err).toContain('Plausible refused the API key.')
    expect((await run('show')).out).toContain('Plausible: not connected')
    key = KEY
    expect((await run('clear')).code).toBe(ERROR_KINDS.confirmation_required.exitCode)
    expect(await json('clear', '--yes')).toMatchObject({
      counting: null,
      tools: [{ setUp: false }],
    })
    expect((await run('check')).code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(readFileSync(join(here.dir, 'crombolo.config.ts'), 'utf8')).not.toContain(KEY)
  }, 180_000)

  test('a hosted site, with --profile: the same, with two websites, and refused without the sections', async () => {
    const { h, home } = await site({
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
    const shop = await page(h, 'Shop')
    await domains(h, [
      [home, 'harbour.example'],
      [shop, 'shop.example'],
    ])
    const writer = await signInAsGroup(h, 'writer', 'kit@example.com')
    const listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    cleanup.push(() => listening.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'analytics-hosted-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const tokenFor = async (who: Harness) => {
      const made = await who.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'analytics' })
      expect(made.status, await made.clone().text()).toBeLessThan(300)
      return ((await made.json()) as { token: string }).token
    }
    const run = async (token: string, args: string[]) => {
      const proc = Bun.spawn(['bun', BIN, 'analytics', ...args, '--profile', 'prod'], {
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
    const set = await run(admin, [
      'set',
      '--env',
      'production',
      '--value',
      'site=harbour.example',
      '-o',
      'json',
    ])
    expect(set.code, set.err).toBe(0)
    expect(set.out + set.err).not.toContain(KEY)
    expect(JSON.parse(set.out)).toMatchObject({
      tools: [{ secret: { set: true }, reads: true }],
      counting: { id: 'plausible' },
    })
    const left = await run(admin, [
      'leave-out',
      'shop.example',
      '--env',
      'production',
      '-o',
      'json',
    ])
    expect(left.code, left.err).toBe(0)
    expect(JSON.parse(left.out).websites).toMatchObject([{ counted: true }, { counted: false }])
    expect(scriptIn(await visit(h, '/', 'shop.example'))).toBeUndefined()
    const back = await run(admin, ['put-back', 'shop.example', '--env', 'production'])
    expect(back.code, back.err).toBe(0)
    expect(back.out).toContain('shop.example counted')
    expect(scriptIn(await visit(h, '/', 'shop.example'))).toBeDefined()
    const top = await run(admin, ['top', '-o', 'json'])
    expect(top.code, top.err).toBe(0)
    expect(JSON.parse(top.out).pages[0]).toMatchObject({ name: 'Harbour', views: 120 })
    const checked = await run(admin, ['check', '-o', 'json'])
    expect(JSON.parse(checked.out)).toMatchObject({ ok: true, counts: true })

    const repo = new UserGroupRepository(h.server.db)
    const group = await repo.byAlias('writer')
    if (!group) throw new Error('no writer group')
    await repo.save({ ...group, permissions: [...group.permissions, 'Crombolo.CliTokens.Create'] })
    const kit = await tokenFor(writer)
    const refused = await run(kit, ['clear', '--env', 'production', '--yes'])
    expect(refused.code).toBe(ERROR_KINDS.auth.exitCode)
    expect(refused.err).toContain('You may not')
    const notCounted = await run(kit, ['count', 'plausible', '--env', 'production'])
    expect(notCounted.code).toBe(ERROR_KINDS.auth.exitCode)
    const cleared = await run(admin, ['clear', '--env', 'production', '--yes', '-o', 'json'])
    expect(cleared.code, cleared.err).toBe(0)
    expect(JSON.parse(cleared.out)).toMatchObject({ counting: null })
  }, 180_000)
})
