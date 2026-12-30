/**
 * Story 626: analytics on a front end built apart. The Delivery API's `analytics` answer, for the
 * website `Start-Item` names, under the API's own access and never holding a key; the loader's
 * `crombolo.analytics.page()`, counting once a call with the tool's own counting off; and the
 * delivery client's helpers for a single-page app.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { corsMethodsFor } from '@crombolo/api-delivery'
import { type AnalyticsProvider, boundedAnalytics } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { type ApiAnalytics, countPage, placeAnalytics } from '@crombolo/delivery-client'
import { googleAnalytics } from '@crombolo/google-analytics'
import { plausible } from '@crombolo/plausible'
import { loaderScript } from '../packages/server/src/analytics.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const ANALYTICS = `${BACKOFFICE}/crombolo/api/analytics`
const DELIVERY = 'http://localhost/crombolo/delivery/api/v2/analytics'
const KEY = 'plausible-key-never-shown-77c1'
const OTHER_KEY = 'other-key-never-shown-2b8e'
const NONE = { tool: null, name: null, id: null, script: null, consent: null }
const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

/** A tool counting pages itself, standing in for any: its calls are written to `window.calls`. */
const standIn: AnalyticsProvider = {
  id: 'stand-in',
  name: 'Stand-in',
  fields: [{ id: 'site', label: 'Site' }],
  problem: () => undefined,
  script: (setup) => ({
    src: 'https://stand-in.example/manual.js',
    attributes: { 'data-site': String(setup.site) },
    pages: { before: 'window.calls=[];', count: 'window.calls.push(location.href);' },
  }),
  origins: () => ['https://stand-in.example'],
  reads: () => false,
  page: async () => ({ views: 0, visitors: 0, before: { views: 0, visitors: 0 } }),
  top: async () => [],
  check: async () => {},
}

interface FakePage {
  window: Record<string, unknown> & {
    crombolo?: { analytics: { allow(): void; refuse(): void; page(): void } }
    calls?: string[]
    dataLayer?: Array<ArrayLike<unknown>>
    plausible?: ((...args: unknown[]) => void) & { q?: unknown[][] }
  }
  added: Array<{ src: string; attributes: Record<string, string> }>
  location: { href: string }
  document: { title: string }
}

/** Runs a loader in a page of its own: what it adds to the head, and what it calls. */
function runLoader(body: string): FakePage {
  const added: FakePage['added'] = []
  const document = {
    title: 'Harbour',
    createElement: () => {
      const element = { src: '', defer: false, attributes: {} as Record<string, string> }
      return Object.assign(element, {
        setAttribute: (name: string, value: string) => {
          element.attributes[name] = value
        },
      })
    },
    head: { appendChild: (element: FakePage['added'][number]) => added.push(element) },
  }
  const location = { href: 'https://www.example.com/' }
  const window: FakePage['window'] = {}
  new Function('window', 'document', 'location', body)(window, document, location)
  return { window, added, location, document }
}

describe('the loader', () => {
  test('page() counts once a call, only once the visitor agrees, with the tool’s own counting off', () => {
    const setup = { tool: boundedAnalytics(standIn), values: { site: 'a.example' } }
    const page = runLoader(loaderScript(setup, 'banner'))
    const analytics = page.window.crombolo?.analytics
    expect(analytics).toBeDefined()

    analytics?.page()
    analytics?.refuse()
    expect(page.added).toEqual([])
    expect(page.window.calls).toBeUndefined()

    analytics?.allow()
    expect(page.added).toHaveLength(1)
    expect(page.added[0]?.src).toBe('https://stand-in.example/manual.js')
    expect(page.added[0]?.attributes).toEqual({ 'data-site': 'a.example' })
    expect(page.window.calls).toEqual(['https://www.example.com/'])

    analytics?.allow()
    expect(page.added).toHaveLength(1)
    expect(page.window.calls).toHaveLength(1)

    page.location.href = 'https://www.example.com/ferry'
    analytics?.page()
    page.location.href = 'https://www.example.com/tides'
    analytics?.page()
    expect(page.window.calls).toEqual([
      'https://www.example.com/',
      'https://www.example.com/ferry',
      'https://www.example.com/tides',
    ])
  })

  test('with consent always, the first page is counted at once', () => {
    const setup = { tool: boundedAnalytics(standIn), values: { site: 'a.example' } }
    const page = runLoader(loaderScript(setup, 'always'))
    expect(page.added).toHaveLength(1)
    expect(page.window.calls).toEqual(['https://www.example.com/'])
  })

  test('a tool that counts pages itself is only loaded: page() leaves it alone', () => {
    const own = { ...standIn, script: () => ({ src: 'https://own.example/a.js' }) }
    const page = runLoader(loaderScript({ tool: own, values: {} }, 'always'))
    expect(page.added).toHaveLength(1)
    page.window.crombolo?.analytics.page()
    expect(page.window.calls).toBeUndefined()
  })

  test('Google’s tag counts nothing by itself, and is told each page with its address and title', () => {
    const tool = googleAnalytics()
    const setup = { tool, values: { measurement: 'G-ABC123DEF4', property: '412883907' } }
    const page = runLoader(loaderScript(setup, 'banner'))
    page.window.crombolo?.analytics.page()
    expect(page.added).toEqual([])
    expect(page.window.dataLayer).toBeUndefined()

    page.window.crombolo?.analytics.allow()
    expect(page.added.map((s) => s.src)).toEqual([
      'https://www.googletagmanager.com/gtag/js?id=G-ABC123DEF4',
    ])
    page.location.href = 'https://www.example.com/ferry'
    page.document.title = 'Ferry'
    page.window.crombolo?.analytics.page()
    const queued = page.window.dataLayer?.map((call) => Array.from(call))
    expect(queued?.[0]?.[0]).toBe('js')
    const shown = (page_location: string, page_title: string) => [
      'event',
      'page_view',
      { send_to: 'G-ABC123DEF4', page_location, page_title },
    ]
    expect(queued?.slice(1)).toEqual([
      ['config', 'G-ABC123DEF4', { send_page_view: false }],
      shown('https://www.example.com/', 'Harbour'),
      shown('https://www.example.com/ferry', 'Ferry'),
    ])
  })

  test('what runs ahead of Google’s tag only queues: no element, request or cookie', () => {
    const { pages } = googleAnalytics().script({ measurement: 'G-ABC123DEF4', property: '1' })
    const window: Record<string, unknown> = {}
    // Nothing but `window` is given, and the page's own globals are shadowed.
    new Function('window', 'document', 'fetch', 'navigator', pages?.before ?? '')(window)
    expect(Object.keys(window).sort()).toEqual(['dataLayer', 'gtag'])
  })

  test('Plausible loads its script without its own page counting, and is told each page', () => {
    const tool = plausible({ address: 'https://stats.example' })
    expect(tool.script({ site: 'a.example' }).src).toBe('https://stats.example/js/script.manual.js')
    const page = runLoader(loaderScript({ tool, values: { site: 'a.example' } }, 'banner'))
    page.window.crombolo?.analytics.page()
    expect(page.window.plausible).toBeUndefined()
    page.window.crombolo?.analytics.allow()
    expect(page.added[0]?.attributes).toEqual({ 'data-domain': 'a.example' })
    page.location.href = 'https://www.example.com/ferry'
    page.window.crombolo?.analytics.page()
    expect(page.window.plausible?.q?.map((call) => [...call])).toEqual([
      ['pageview', { u: 'https://www.example.com/' }],
      ['pageview', { u: 'https://www.example.com/ferry' }],
    ])
  })
})

describe('the delivery client', () => {
  test('placeAnalytics adds the script once, and nothing where none is set up; countPage tells it', async () => {
    const added: Array<{ src: string; async: boolean }> = []
    const scripts: Array<{ src: string }> = []
    const fake = {
      get scripts() {
        return scripts
      },
      createElement: () => ({ src: '', async: false }),
      head: {
        appendChild: (element: { src: string; async: boolean }) => {
          added.push(element)
          scripts.push(element)
        },
      },
    }
    const global = globalThis as Record<string, unknown>
    const had = global.document
    global.document = fake
    try {
      const set: ApiAnalytics = {
        tool: 'plausible',
        name: 'Plausible',
        id: 'a.example',
        script: 'https://cms.example/crombolo/analytics/abc.js',
        consent: 'banner',
      }
      const asked: unknown[] = []
      const client = {
        analytics: async (options?: unknown) => {
          asked.push(options)
          return set
        },
      }
      expect(await placeAnalytics(client, { startItem: 'harbour' })).toEqual(set)
      expect(await placeAnalytics(client)).toEqual(set)
      expect(added).toEqual([{ src: set.script as string, async: true }])
      expect(asked[0]).toEqual({ startItem: 'harbour' })
      expect(await placeAnalytics({ analytics: async () => NONE })).toBeUndefined()
      expect(added).toHaveLength(1)
    } finally {
      global.document = had
    }

    countPage()
    let counted = 0
    global.crombolo = { analytics: { page: () => counted++ } }
    try {
      countPage()
      expect(counted).toBe(1)
    } finally {
      delete global.crombolo
    }
  })

  test('the answer is allowed from another origin, as the API’s other reads are', () => {
    expect(corsMethodsFor('v2/analytics')).toBe('GET, HEAD')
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

async function page(h: Harness, name: string) {
  const created = await h.post(`${V1}/document`, {
    documentType: { id: (await new ContentTypeRepository(h.server.db).byAlias('article'))?.key },
    parent: null,
    values: [{ alias: 'bodyText', value: name, culture: null, segment: null }],
    variants: [{ culture: null, segment: null, name }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  const key = created.headers.get('umb-generated-resource') as string
  await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
  return key
}

/** A tool with a secret of its own, beside Plausible, so both are held to keeping it out. */
const otherTool = (): AnalyticsProvider => ({
  id: 'other',
  name: 'Other',
  fields: [{ id: 'property', label: 'Property ID' }],
  secret: { label: 'Key', variable: 'OTHER_KEY', set: true },
  problem: (setup) => (setup.property ? undefined : 'Enter the property.'),
  script: (setup) => ({
    src: `https://other.example/o.js?k=${String(setup.property)}`,
  }),
  origins: () => ['https://other.example'],
  reads: () => true,
  page: async () => ({ views: 1, visitors: 1, before: { views: 0, visitors: 0 } }),
  top: async () => [],
  check: async () => {},
})

async function site(config: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'analytics-front-end-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...FILES })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      analytics: { tools: [plausible({ key: KEY }), otherTool()] },
      ...config,
    },
  })
  cleanup.push(() => h.db.close().catch(() => {}))
  h.server.jobs.stop()
  const home = await page(h, 'Harbour')
  return { h, home }
}

const ask = (h: Harness, headers: Record<string, string> = {}) =>
  h.server.fetch(new Request(DELIVERY, { headers }))
const answerOf = async (h: Harness, headers: Record<string, string> = {}) => {
  const response = await ask(h, headers)
  expect(response.status, await response.clone().text()).toBe(200)
  return (await response.json()) as ApiAnalytics
}
const scriptIn = (html: string) =>
  /<script defer src="(\/crombolo\/analytics\/[0-9a-f]+\.js)">/.exec(html)?.[1]

describe(`the Delivery API's analytics (${dialectUnderTest})`, () => {
  test('none where nothing is set up; the tool, its ID, its script on the CMS and consent once it is', async () => {
    const { h } = await site({ cache: { validator: 'published' } })
    expect(await answerOf(h)).toEqual(NONE)

    expect(
      (await h.put(`${ANALYTICS}/connections/plausible`, { values: { site: 'harbour.example' } }))
        .status,
    ).toBe(200)
    const set = await answerOf(h)
    const rendered = scriptIn(
      await (await h.server.fetch(new Request('http://localhost/'))).text(),
    ) as string
    expect(set).toEqual({
      tool: 'plausible',
      name: 'Plausible',
      id: 'harbour.example',
      script: `http://localhost${rendered}`,
      consent: 'banner',
    })
    const loader = await h.server.fetch(new Request(set.script as string))
    expect(await loader.text()).toContain('page:page')

    // Kept as the API's other answers are, and asked again once the setup changes.
    const first = await ask(h)
    const etag = first.headers.get('etag') as string
    expect(etag).toBeTruthy()
    expect(first.headers.get('vary')).toContain('Start-Item')
    expect((await ask(h, { 'if-none-match': etag })).status).toBe(304)
    await h.put(`${ANALYTICS}/connections/other`, { values: { property: '4128' } })
    await h.put(`${ANALYTICS}/counting`, { tool: 'other' })
    const moved = await ask(h, { 'if-none-match': etag })
    expect(moved.status).toBe(200)
    expect(((await moved.json()) as ApiAnalytics).tool).toBe('other')

    // A preview places nothing, and is never kept.
    const preview = await ask(h, { preview: 'true' })
    expect(preview.status).toBe(200)
    expect(preview.headers.get('cache-control')).toBe('no-store')
    expect(await preview.json()).toEqual(NONE)

    expect((await h.server.fetch(new Request(DELIVERY, { method: 'POST' }))).status).toBe(405)
  })

  test('the website is the one Start-Item names; without it, the site’s own', async () => {
    const { h, home } = await site()
    const shop = await page(h, 'Shop')
    for (const [key, domainName] of [
      [home, 'harbour.example'],
      [shop, 'shop.example'],
    ] as const) {
      const set = await h.put(`${V1}/document/${key}/domains`, {
        defaultIsoCode: 'en-US',
        domains: [{ domainName, isoCode: 'en-US' }],
      })
      expect(set.status, await set.clone().text()).toBe(200)
    }
    await h.put(`${V1}/document/${shop}/publish`, { publishSchedules: [] })
    await h.put(`${ANALYTICS}/connections/plausible`, { values: { site: 'harbour.example' } })
    const left = await h.put(`${ANALYTICS}/counting`, { websites: { 'shop.example': false } })
    expect(left.status, await left.clone().text()).toBe(200)

    expect((await answerOf(h)).tool).toBe('plausible')
    expect((await answerOf(h, { 'start-item': home })).tool).toBe('plausible')
    expect((await answerOf(h, { 'start-item': 'harbour' })).tool).toBe('plausible')
    expect(await answerOf(h, { 'start-item': shop })).toEqual(NONE)
    expect(await answerOf(h, { 'start-item': 'shop' })).toEqual(NONE)
    expect((await ask(h, { 'start-item': 'nowhere' })).status).toBe(404)
  })

  test('access is the API’s own: refused without the key where one is required, and never kept then', async () => {
    const { h } = await site({
      deliveryApi: { enabled: true, publicAccess: false, apiKey: 'delivery-key-1' },
    })
    await h.put(`${ANALYTICS}/connections/plausible`, { values: { site: 'harbour.example' } })
    const refused = await ask(h)
    expect(refused.status).toBe(401)
    expect(await refused.text()).toBe('')
    expect((await ask(h, { 'api-key': 'wrong' })).status).toBe(401)
    const keyed = await ask(h, { 'api-key': 'delivery-key-1' })
    expect(keyed.status).toBe(200)
    expect(keyed.headers.get('cache-control')).toContain('no-store')
    const body = await keyed.text()
    expect(JSON.parse(body)).toMatchObject({ tool: 'plausible' })
    expect(body).not.toContain('delivery-key-1')

    const off = await site({ deliveryApi: { enabled: false } })
    expect((await ask(off.h)).status).toBe(401)
  })

  test('no key or secret is in the answer, for every tool', async () => {
    const { h } = await site()
    await h.put(`${ANALYTICS}/connections/plausible`, { values: { site: 'harbour.example' } })
    await h.put(`${ANALYTICS}/connections/other`, { values: { property: '4128' } })
    for (const tool of ['plausible', 'other']) {
      expect((await h.put(`${ANALYTICS}/counting`, { tool })).status).toBe(200)
      const response = await ask(h)
      const body = await response.text()
      expect(Object.keys(JSON.parse(body)).sort()).toEqual([
        'consent',
        'id',
        'name',
        'script',
        'tool',
      ])
      expect(JSON.parse(body).tool).toBe(tool)
      for (const secret of [KEY, OTHER_KEY, 'PLAUSIBLE_API_KEY', 'OTHER_KEY', 'secret'])
        expect(body).not.toContain(secret)
      const script = await (
        await h.server.fetch(new Request(JSON.parse(body).script as string))
      ).text()
      for (const secret of [KEY, OTHER_KEY, 'PLAUSIBLE_API_KEY', 'OTHER_KEY'])
        expect(script).not.toContain(secret)
    }
  })

  test('a workspace’s site places nothing', async () => {
    const { h } = await site({ workspaces: true, workspacesHost: '{workspace}.preview.test' })
    await h.put(`${ANALYTICS}/connections/plausible`, { values: { site: 'harbour.example' } })
    const workspaces = `${BACKOFFICE}/crombolo/api/workspaces`
    const made = await h.post(workspaces, { name: 'Spring sale' })
    const { key } = (await made.json()) as { key: string }
    const { url } = (await (await h.post(`${workspaces}/${key}/open`, { path: '/' })).json()) as {
      url: string
    }
    const handoff = await h.server.fetch(new Request(url, { redirect: 'manual' }))
    const cookie = handoff.headers.getSetCookie()[0]?.split(';')[0] as string
    const inWorkspace = await h.server.fetch(
      new Request(new URL('/crombolo/delivery/api/v2/analytics', url), { headers: { cookie } }),
    )
    expect(inWorkspace.status).toBe(200)
    expect(await inWorkspace.json()).toEqual(NONE)
    expect((await answerOf(h)).tool).toBe('plausible')
  })
})
