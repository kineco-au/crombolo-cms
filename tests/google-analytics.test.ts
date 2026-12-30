/**
 * Story 625: Google Analytics as an analytics tool, against a stand-in for Google: its key in
 * both forms, the token it signs for, its reports, each refusal, the tokens it keeps back, and
 * on a site what Plausible's tests hold Settings, `crombolo analytics` and the key to.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { analyticsConformance, analyticsPeriods, analyticsProviderProblems } from '@crombolo/core'
import { AuditLog, ContentTypeRepository } from '@crombolo/data'
import {
  addressFilter,
  GOOGLE_ANALYTICS_SCOPE,
  GOOGLE_TOKEN_ADDRESS,
  googleAnalytics,
} from '@crombolo/google-analytics'
import { plausible } from '@crombolo/plausible'
import { decodeJwt, decodeProtectedHeader } from 'jose'
import { needsSays } from '../packages/backoffice-host/plugin/analytics-model.js'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { nextQuotaDay } from '../packages/google-analytics/src/quota.ts'
import { configureLogging } from '../packages/server/src/logging.ts'
import { settingsAttention } from '../packages/server/src/settings-attention.ts'
import { commandBeside } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  GOOGLE_PROPERTY,
  type GoogleAnswering,
  serveGoogle,
  serviceAccount,
} from './support/google-analytics.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { cli, localSite, serveSite } from './support/local-site.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)

const API = `${BACKOFFICE}/crombolo/api/analytics`
const SECRET = 'a-secret-key-long-enough-to-seal-with-0123456789'
const IDS = { measurement: 'G-ABC123DEF4', property: GOOGLE_PROPERTY }
const ACCOUNT = serviceAccount()
const OTHER_ACCOUNT = serviceAccount()
const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

function standIn() {
  const google = serveGoogle(ACCOUNT.publicKey)
  cleanup.push(google.stop)
  return google
}

const reach = () => ({ signal: new AbortController().signal, fetch })
const base64 = (json: string) => Buffer.from(json).toString('base64')

/** A line of the private key, long enough to be only its own. */
const secretsOf = (google: ReturnType<typeof serveGoogle>) => [
  ACCOUNT.privateKey.split('\n')[1] as string,
  base64(ACCOUNT.json).slice(0, 60),
  'BEGIN PRIVATE KEY',
  'ya29.',
  ...google.assertions,
]

describe('Google Analytics', () => {
  test('its fields, secret, script and the addresses to allow', () => {
    const tool = googleAnalytics({ key: ACCOUNT.json })
    expect(analyticsProviderProblems(tool)).toEqual([])
    expect(tool.id).toBe('google-analytics')
    // The first is the public ID a front end built apart is given.
    expect(tool.fields.map((f) => f.id)).toEqual(['measurement', 'property'])
    expect(tool.problem({})).toContain('Enter the measurement ID')
    expect(tool.problem({ ...IDS, measurement: 'UA-1234-1' })).toContain('G-ABC123DEF4')
    expect(tool.problem({ ...IDS, property: 'properties/1' })).toContain('Enter the property ID')
    expect(tool.problem(IDS)).toBeUndefined()
    expect(tool.origins(IDS)).toEqual([
      'https://www.googletagmanager.com',
      'https://*.google-analytics.com',
      'https://*.google.com',
    ])
    expect(tool.reads(IDS)).toBe(true)
    expect(tool.missing?.()).toBeUndefined()
    const keyless = googleAnalytics({ key: ' ' })
    expect(keyless.reads(IDS)).toBe(false)
    expect(keyless.secret).toEqual({
      label: 'Service account key',
      variable: 'GOOGLE_ANALYTICS_KEY',
      set: false,
    })
    expect(settingsAttention({ analytics: [keyless] })).toEqual([
      {
        card: 'Crombolo.Dashboard.Analytics',
        area: 'Analytics',
        reason: 'Figures need a service account key',
      },
    ])
    expect(needsSays({ needs: keyless.missing?.() })).toBe('Figures need a service account key.')
    expect(needsSays({})).toBe('Figures need an API key.')
  })

  test('its token: signed by the key, for Google, to read only, and kept until it nears its end', async () => {
    const google = standIn()
    for (const key of [ACCOUNT.json, base64(ACCOUNT.json), `\n${ACCOUNT.json}\n`])
      await googleAnalytics({ key, address: google.address }).check(IDS, reach())
    expect(google.tokens).toHaveLength(3)
    const claims = decodeJwt(google.assertions[0] as string)
    expect(claims).toMatchObject({ aud: GOOGLE_TOKEN_ADDRESS, scope: GOOGLE_ANALYTICS_SCOPE })
    expect((claims.exp ?? 0) - (claims.iat ?? 0)).toBe(3600)
    expect(decodeProtectedHeader(google.assertions[0] as string)).toEqual({
      alg: 'RS256',
      typ: 'JWT',
      kid: 'key-id-1',
    })

    const tool = googleAnalytics({ key: ACCOUNT.json, address: google.address })
    await tool.check(IDS, reach())
    await tool.check(IDS, reach())
    expect(google.tokens).toHaveLength(4)
    // One with less than five minutes left is not used again.
    google.state.expiresIn = 299
    const short = googleAnalytics({ key: ACCOUNT.json, address: google.address })
    await short.check(IDS, reach())
    await short.check(IDS, reach())
    expect(google.tokens).toHaveLength(6)
  })

  test('a token withdrawn early is asked for again, once', async () => {
    const google = standIn()
    google.state.answering = 'token-withdrawn'
    const tool = googleAnalytics({ key: ACCOUNT.json, address: google.address })
    await tool.check(IDS, reach())
    expect(google.tokens).toHaveLength(2)
  })

  test('a page’s figures, in one request of four reports', async () => {
    const google = standIn()
    const tool = googleAnalytics({ key: ACCOUNT.json, address: google.address })
    const periods = analyticsPeriods(30)
    const addresses = [{ host: 'a.example', path: '/' }, { path: '/es/' }, { path: '/old' }]
    const figures = await tool.page(IDS, { addresses, ...periods }, reach())
    expect(figures).toMatchObject({
      views: 100,
      visitors: 70,
      before: { views: 80, visitors: 60 },
      sources: [
        { name: 'Google', visitors: 30 },
        { name: 'Direct', visitors: 10 },
        { name: 'Unknown', visitors: 2 },
      ],
      devices: [
        { name: 'Phone', visitors: 25 },
        { name: 'Computer', visitors: 15 },
        { name: 'TV', visitors: 1 },
      ],
    })
    expect(figures.note).toBeUndefined()
    // Days Google has no row for are there, with none.
    expect(figures.days).toHaveLength(30)
    expect(figures.days?.[0]).toEqual({ day: periods.period.from, views: 9 })
    expect(figures.days?.[1]?.views).toBe(0)
    expect(google.requests).toEqual([
      '/token',
      `/v1beta/properties/${GOOGLE_PROPERTY}:batchRunReports`,
    ])
    expect(google.asked).toHaveLength(4)
    expect(google.asked[0]?.metrics).toEqual([{ name: 'screenPageViews' }, { name: 'activeUsers' }])
    for (const report of google.asked) {
      expect(report.returnPropertyQuota).toBe(true)
      expect(report.dimensionFilter).toEqual(addressFilter(addresses))
    }
    const inList = (fieldName: string, values: string[]) => ({
      filter: { fieldName, inListFilter: { values, caseSensitive: true } },
    })
    expect(addressFilter(addresses)).toEqual({
      orGroup: {
        expressions: [
          {
            andGroup: {
              expressions: [inList('hostName', ['a.example']), inList('pagePath', ['/'])],
            },
          },
          inList('pagePath', ['/es/', '/old']),
        ],
      },
    })
  })

  test('small numbers left out are said, and no rows are no views', async () => {
    const google = standIn()
    const tool = googleAnalytics({ key: ACCOUNT.json, address: google.address })
    const query = { addresses: [{ path: '/' }], ...analyticsPeriods(7) }
    google.state.thresholded = true
    expect((await tool.page(IDS, query, reach())).note).toBe(
      'Google Analytics leaves out small numbers, to protect visitors.',
    )
    google.state.thresholded = false
    google.state.empty = true
    const none = await tool.page(IDS, query, reach())
    expect(none).toMatchObject({ views: 0, visitors: 0, sources: [], devices: [] })
    expect(none.days).toHaveLength(7)
    expect(await tool.top(IDS, { hosts: [], take: 5, ...analyticsPeriods(7) }, reach())).toEqual([])
  })

  test('the most viewed, with the period before, leaving out what is no page', async () => {
    const google = standIn()
    const tool = googleAnalytics({ key: ACCOUNT.json, address: google.address })
    const query = { hosts: ['localhost'], take: 3, ...analyticsPeriods(7) }
    expect(await tool.top(IDS, query, reach())).toEqual([
      { host: 'localhost', path: '/', views: 120, visitors: 80, viewsBefore: 50 },
      { host: 'localhost', path: '/ferry', views: 60, visitors: 50, viewsBefore: 40 },
    ])
    expect(google.asked).toHaveLength(2)
    expect(JSON.stringify(google.asked[0]?.dimensionFilter)).toContain('"hostName"')
    expect(JSON.stringify(google.asked[1]?.dimensionFilter)).toContain('/ferry')
  })

  test('meets the conformance check', async () => {
    const google = standIn()
    const report = await analyticsConformance({
      provider: googleAnalytics({ key: ACCOUNT.json, address: google.address }),
      setup: IDS,
      page: { path: '/' },
    })
    expect(report.checks.filter((c) => !c.ok)).toEqual([])
    expect(report.passed).toBe(true)
  })

  test('each refusal is said plainly, and holds no key, token or answer of Google’s', async () => {
    const google = standIn()
    const refusedBy = async (key: string, ids = IDS, answering: GoogleAnswering = 'ok') => {
      google.state.answering = answering
      const error = await googleAnalytics({ key, address: google.address })
        .check(ids, reach())
        .then(
          () => undefined,
          (e) => e,
        )
      expect(error?.name).toBe('AnalyticsError')
      const all = `${error.message}\n${error.stack}\n${Bun.inspect(error)}\n${Bun.inspect(error.cause)}`
      for (const secret of [...secretsOf(google), 'sufficient permissions', 'Invalid JWT'])
        expect(all).not.toContain(secret)
      return [error.failure, error.message]
    }
    const notJson = ['key', 'The service account key is not the JSON Google gives.']
    const notAccount = ['key', 'The key is not a service account’s.']
    expect(await refusedBy('not-a-key')).toEqual(notJson)
    expect(await refusedBy('{"type": "service_account",')).toEqual(notJson)
    expect(await refusedBy('{"installed":{"client_id":"1"}}')).toEqual(notAccount)
    expect(await refusedBy('{"type":"authorized_user","client_id":"1"}')).toEqual(notAccount)
    const damaged = JSON.stringify({ ...JSON.parse(ACCOUNT.json), private_key: 'damaged' })
    expect(await refusedBy(damaged)).toEqual(notAccount)
    expect(google.assertions).toEqual([])

    const refusedKey = [
      'key',
      'Google refused the service account key. It may be disabled or deleted, or blocked by your organisation.',
    ]
    expect(await refusedBy(OTHER_ACCOUNT.json)).toEqual(refusedKey)
    expect(await refusedBy(ACCOUNT.json, IDS, 'key-disabled')).toEqual(refusedKey)
    expect(await refusedBy(ACCOUNT.json, IDS, 'clock')).toEqual([
      'key',
      'Google refused the service account key: the server’s clock is wrong.',
    ])
    expect(await refusedBy(ACCOUNT.json, IDS, 'api-off')).toEqual([
      'site',
      'The Google Analytics Data API is not turned on in the key’s Google Cloud project.',
    ])
    expect(await refusedBy(ACCOUNT.json, { ...IDS, property: '1' })).toEqual([
      'site',
      'The service account can’t read property 1, or there is no such property.',
    ])
    expect(await refusedBy(ACCOUNT.json, IDS, 'no-property')).toEqual([
      'site',
      `Google Analytics has no property ${GOOGLE_PROPERTY}.`,
    ])
    expect(await refusedBy(ACCOUNT.json, IDS, 'busy')).toEqual([
      'busy',
      'Google Analytics has had too many requests.',
    ])
    expect(await refusedBy(ACCOUNT.json, IDS, 'down')).toEqual([
      'down',
      'Google Analytics is not answering.',
    ])
    google.stop()
    expect(await refusedBy(ACCOUNT.json)).toEqual([
      'down',
      'Google Analytics could not be reached.',
    ])
  })

  test('it stops asking before the hour’s or the day’s tokens are gone', async () => {
    const google = standIn()
    const busy = ['busy', 'Google Analytics has had too many requests.']
    const checked = (tool: ReturnType<typeof googleAnalytics>, ids = IDS) =>
      tool.check(ids, reach()).then(
        () => 'ok',
        (e) => [e.failure, e.message],
      )
    const plenty = { ...google.state.remaining }
    for (const low of [{ project: 150 }, { hour: 150 }, { day: 150 }]) {
      google.state.remaining = { ...plenty }
      const tool = googleAnalytics({ key: ACCOUNT.json, address: google.address })
      expect(await checked(tool)).toBe('ok')
      google.state.remaining = { ...plenty, ...low }
      // The answer that says so is still used; the next question is not asked.
      expect(await checked(tool)).toBe('ok')
      const asked = google.requests.length
      expect(await checked(tool)).toEqual(busy)
      expect(google.requests).toHaveLength(asked)
      // Another property's tokens are its own.
      expect((await checked(tool, { ...IDS, property: '1' }))[0]).toBe('site')
    }
    expect(new Date(nextQuotaDay(Date.parse('2026-12-25T07:59:00Z'))).toISOString()).toBe(
      '2026-12-25T08:00:00.000Z',
    )
    expect(new Date(nextQuotaDay(Date.parse('2026-12-25T08:00:00Z'))).toISOString()).toBe(
      '2026-12-26T08:00:00.000Z',
    )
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

async function page(h: Harness, name: string, parent: string | null = null) {
  const created = await h.post(`${V1}/document`, {
    documentType: { id: (await new ContentTypeRepository(h.server.db).byAlias('article'))?.key },
    parent: parent ? { id: parent } : null,
    values: [{ alias: 'bodyText', value: name, culture: null, segment: null }],
    variants: [{ culture: null, segment: null, name }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  const key = created.headers.get('umb-generated-resource') as string
  await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })
  return key
}

/** A site naming Plausible and Google Analytics, the latter against the stand-in. */
async function site(config: Record<string, unknown> = {}, key: string | null = ACCOUNT.json) {
  const google = standIn()
  const root = mkdtempSync(join(process.cwd(), 'output', 'google-analytics-'))
  cleanup.push(() => rmSync(root, { recursive: true, force: true }))
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS, ...FILES })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      secretKey: SECRET,
      allowPrivateAddresses: true,
      analytics: {
        tools: [
          plausible({ key: 'k' }),
          googleAnalytics({ address: google.address, ...(key ? { key } : {}) }),
        ],
      },
      ...config,
    },
  })
  cleanup.push(() => h.db.close().catch(() => {}))
  h.server.jobs.stop()
  const home = await page(h, 'Harbour')
  const ferry = await page(h, 'Ferry', home)
  return { h, home, ferry, google }
}

const connect = (h: Harness, values: Record<string, string>) =>
  h.put(`${API}/connections/google-analytics`, { values })
const visit = async (h: Harness, path: string, host = 'localhost') =>
  (await h.server.fetch(new Request(`http://${host}${path}`))).text()
const scriptIn = (html: string) =>
  /<script defer src="(\/crombolo\/analytics\/[0-9a-f]+\.js)">/.exec(html)?.[1]
const googleIn = async (h: Harness) =>
  (
    await h.json<{ tools: Array<{ id: string } & Record<string, unknown>> }>(`${API}/setup`)
  ).tools.find((t) => t.id === 'google-analytics')

describe(`on a site (${dialectUnderTest})`, () => {
  test('connected, changed and cleared in Settings, its figures shown, and one website left out', async () => {
    const { h, home, ferry, google } = await site()
    expect((await connect(h, { measurement: 'G-ABC123DEF4' })).status).toBe(400)
    expect((await connect(h, { ...IDS, property: 'mine' })).status).toBe(400)
    const saved = await connect(h, IDS)
    expect(await saved.json()).toMatchObject({ counting: { id: 'google-analytics' } })
    const src = scriptIn(await visit(h, '/')) as string
    expect(await visit(h, src)).toContain('/gtag/js?id=G-ABC123DEF4')
    expect(await h.json(`${API}/check`, { method: 'POST' })).toMatchObject({
      ok: true,
      reads: true,
      message: 'Connected.',
    })

    expect(await h.json(`${API}/page?page=${ferry}&days=7`)).toMatchObject({
      tool: 'Google Analytics',
      figures: { views: 100, visitors: 70, before: { views: 80 } },
      problem: null,
    })
    google.state.thresholded = true
    expect(await h.json(`${API}/page?page=${home}&days=7`)).toMatchObject({
      figures: { note: 'Google Analytics leaves out small numbers, to protect visitors.' },
    })
    const top = await h.json<{
      pages: Array<{ name: string; views: number; viewsBefore: number }>
      others: Array<{ path: string }>
    }>(`${API}/top`)
    expect(top.pages.map((p) => [p.name, p.views, p.viewsBefore])).toEqual([
      ['Harbour', 120, 50],
      ['Ferry', 60, 40],
    ])
    expect(top.others.map((o) => o.path)).toEqual(['/products/gift-box'])

    const changed = await connect(h, { ...IDS, measurement: 'G-CHANGED1' })
    expect(changed.status).toBe(200)
    const moved = scriptIn(await visit(h, '/')) as string
    expect(moved).not.toBe(src)
    expect(await visit(h, moved)).toContain('G-CHANGED1')

    // Two websites: one left out carries no script, and the other's figures keep to its domain.
    const shop = await page(h, 'Shop')
    for (const [key, domainName] of [
      [home, 'harbour.example'],
      [shop, 'shop.example'],
    ])
      await h.put(`${V1}/document/${key}/domains`, {
        defaultIsoCode: 'en-US',
        domains: [{ domainName, isoCode: 'en-US' }],
      })
    await h.put(`${V1}/document/${shop}/publish`, { publishSchedules: [] })
    await h.put(`${API}/counting`, { websites: { 'shop.example': false } })
    expect(scriptIn(await visit(h, '/', 'shop.example'))).toBeUndefined()
    expect(scriptIn(await visit(h, '/', 'harbour.example'))).toBe(moved)
    google.asked.length = 0
    await h.json(`${API}/page?page=${home}&days=30`)
    expect(JSON.stringify(google.asked[0]?.dimensionFilter)).toContain('harbour.example')

    expect((await connect(h, { measurement: ' ' })).status).toBe(200)
    expect(await googleIn(h)).toMatchObject({ setUp: false, connected: false })
    expect(scriptIn(await visit(h, '/', 'harbour.example'))).toBeUndefined()
  })

  test('with no key it counts, and Settings says what figures need', async () => {
    const { h, home } = await site({}, null)
    await connect(h, IDS)
    expect(scriptIn(await visit(h, '/'))).toBeDefined()
    expect(await googleIn(h)).toMatchObject({
      connected: true,
      reads: false,
      secret: { variable: 'GOOGLE_ANALYTICS_KEY', set: false },
    })
    expect(await h.json(`${API}/check`, { method: 'POST' })).toMatchObject({
      ok: true,
      message: 'Connected. Figures need a service account key.',
    })
    expect(await h.json(`${API}/page?page=${home}`)).toMatchObject({
      reads: false,
      needs: 'Figures need a service account key',
    })
    expect(await h.json(`${API}/top`)).toMatchObject({
      reads: false,
      needs: 'Figures need a service account key',
    })
    expect(await h.json(`${BACKOFFICE}/crombolo/api/settings-attention`)).toMatchObject({
      items: expect.arrayContaining([
        {
          card: 'Crombolo.Dashboard.Analytics',
          area: 'Analytics',
          reason: 'Figures need a service account key',
        },
      ]),
    })
  })

  test('a wrong key and a property it can’t read mark the connection; a limit does not', async () => {
    const { h, google } = await site()
    await connect(h, IDS)
    const check = () => h.json(`${API}/check`, { method: 'POST' })
    google.state.answering = 'key-disabled'
    expect(await check()).toMatchObject({ ok: false, failure: 'key' })
    expect(await googleIn(h)).toMatchObject({ connected: false, refused: { failure: 'key' } })
    google.state.answering = 'ok'
    expect(await check()).toMatchObject({ ok: true })
    expect(await googleIn(h)).toMatchObject({ connected: true, refused: null })
    await connect(h, { ...IDS, property: '1' })
    expect(await check()).toMatchObject({ ok: false, failure: 'site' })
    expect(await googleIn(h)).toMatchObject({ connected: false, refused: { failure: 'site' } })
    await connect(h, IDS)
    google.state.answering = 'busy'
    expect(await check()).toMatchObject({
      ok: false,
      failure: 'busy',
      message: 'Google Analytics has had too many requests.',
    })
    expect(await googleIn(h)).toMatchObject({ connected: true, refused: null })
  })

  test('the key, the token and the assertion are in no answer, page, log or table', async () => {
    const { h, home, google } = await site()
    const logs = mkdtempSync(join(process.cwd(), 'output', 'google-analytics-logs-'))
    cleanup.push(() => rmSync(logs, { recursive: true, force: true }))
    configureLogging({ logsDir: logs, level: 'debug', console: false })
    cleanup.push(() =>
      configureLogging({ logsDir: join(logs, 'after'), level: 'info', console: false }),
    )
    const shown: string[] = [await (await connect(h, { ...IDS, key: ACCOUNT.json })).text()]
    const answerings: GoogleAnswering[] = ['key-disabled', 'api-off', 'down', 'ok', 'busy']
    for (const answering of answerings) {
      google.state.answering = answering
      shown.push(await (await h.call(`${API}/check`, { method: 'POST' })).text())
      shown.push(await (await h.call(`${API}/page?page=${home}&days=7`)).text())
      shown.push(await (await h.call(`${API}/top?days=90`)).text())
    }
    google.state.answering = 'ok'
    shown.push(await (await h.call(`${API}/setup`)).text())
    const html = await visit(h, '/')
    shown.push(html, await visit(h, scriptIn(html) as string))
    shown.push(await visit(h, '/crombolo/delivery/api/v2/analytics'))
    // Nowhere in the database, so in no change or export either.
    const tables = (await h.server.db.q.introspection.getTables()).map((t) => t.name)
    expect(tables).toContain('analytics_figure')
    for (const table of tables)
      shown.push(
        JSON.stringify(
          await h.server.db.q
            .selectFrom(table as 'key_value')
            .selectAll()
            .execute(),
          (_, value) => (typeof value === 'bigint' ? String(value) : value),
        ),
      )
    const audit = await new AuditLog(h.server.db).page({ category: 'settings' }, { limit: 50 })
    expect(audit.items.map((e) => e.detail)).toContain(
      `Google Analytics, Measurement ID G-ABC123DEF4, Property ID ${GOOGLE_PROPERTY}`,
    )
    shown.push(JSON.stringify(audit.items))
    const logged = readdirSync(logs)
      .filter((file) => file.endsWith('.json') || file.includes('Crombolo'))
      .map((file) => readFileSync(join(logs, file), 'utf8'))
      .join('\n')
    expect(logged).toContain('did not answer')
    shown.push(logged)
    expect(google.assertions.length).toBeGreaterThan(0)
    for (const secret of secretsOf(google)) expect(shown.join('\n')).not.toContain(secret)
  })
})

describe('crombolo analytics, for Google Analytics', () => {
  test('here: set, show, count, check, page, top and clear, and its refusals', async () => {
    const google = standIn()
    const here = localSite('google-analytics-cli')
    cleanup.push(() => rmSync(here.dir, { recursive: true, force: true }))
    writeFiles(here.dir, FILES)
    writeFileSync(
      join(here.dir, 'crombolo.config.ts'),
      `import { googleAnalytics } from '@crombolo/google-analytics'\n\nexport default { analytics: { tools: [googleAnalytics({ address: '${google.address}', key: process.env.GOOGLE_ANALYTICS_KEY })] } }\n`,
    )
    const env = {
      CROMBOLO_SECRET_KEY: SECRET,
      CROMBOLO_ALLOW_PRIVATE_ADDRESSES: 'true',
      GOOGLE_ANALYTICS_KEY: '',
    }
    expect(cli(here, ['types', 'sync'], env).code).toBe(0)
    const h = await serveSite(here, {}, {}, { eachPublished: true })
    try {
      await page(h, 'Harbour')
    } finally {
      await h.db.close()
    }
    let key = ''
    const said: string[] = []
    const run = async (...args: string[]) => {
      const ran = await commandBeside(['analytics', ...args], {
        cwd: here.dir,
        env: here.env({ ...env, GOOGLE_ANALYTICS_KEY: key }),
      })
      said.push(ran.out, ran.err)
      return ran
    }
    const json = async (...args: string[]) => {
      const { code, out, err } = await run(...args, '-o', 'json')
      expect(code, err).toBe(0)
      return JSON.parse(out)
    }
    const tool = ['--tool', 'google-analytics']
    const ids = ['--value', 'measurement=G-ABC123DEF4', '--value', `property=${GOOGLE_PROPERTY}`]
    expect((await run('set', '--value', 'key=x')).code).toBe(ERROR_KINDS.usage.exitCode)
    expect(await json('set', ...tool, ...ids)).toMatchObject({
      tools: [{ values: IDS, connected: true, reads: false }],
      counting: { id: 'google-analytics' },
    })
    expect((await run('show')).out).toContain('GOOGLE_ANALYTICS_KEY, not set')
    expect((await run('check')).out).toContain('Figures need a service account key.')
    expect((await run('page', '/')).out).toContain('Figures need a service account key.')
    expect((await run('top')).out).toContain('Figures need a service account key.')

    key = base64(ACCOUNT.json)
    expect(await json('check', ...tool)).toMatchObject({ ok: true, reads: true })
    expect(await json('count', 'google-analytics')).toMatchObject({
      counting: { id: 'google-analytics' },
    })
    google.state.thresholded = true
    const shown = await run('page', '/')
    expect(shown.out).toContain('views     100')
    expect(shown.out).toContain('leaves out small numbers')
    expect((await json('top')).pages[0]).toMatchObject({ name: 'Harbour', views: 120 })

    const refusals: Array<[GoogleAnswering, string]> = [
      ['key-disabled', 'Google refused the service account key.'],
      ['api-off', 'Data API is not turned on'],
      ['busy', 'too many requests'],
      ['down', 'is not answering'],
    ]
    for (const [answering, message] of refusals) {
      google.state.answering = answering
      const refused = await run('check')
      expect(refused.code).toBe(ERROR_KINDS.unavailable.exitCode)
      expect(refused.err).toContain(message)
    }
    google.state.answering = 'ok'
    key = 'not-a-key'
    expect((await run('check')).err).toContain('is not the JSON Google gives')
    key = ACCOUNT.json
    await json('set', ...tool, '--value', 'property=1')
    expect((await run('check')).err).toContain('can’t read property 1')
    expect(await json('clear', ...tool, '--yes')).toMatchObject({ counting: null })
    for (const secret of secretsOf(google)) expect(said.join('\n')).not.toContain(secret)
  }, 180_000)

  test('a hosted site, with --profile', async () => {
    const { h, google } = await site({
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
    const listening = Bun.serve({ port: 0, fetch: (request) => h.server.fetch(request) })
    cleanup.push(() => listening.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'google-analytics-hosted-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const made = await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'analytics' })
    const { token } = (await made.json()) as { token: string }
    const said: string[] = []
    const run = async (...args: string[]) => {
      const ran = await commandBeside(['analytics', ...args, '--profile', 'prod'], {
        cwd: dir,
        env: {
          ...process.env,
          CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
          CROMBOLO_TOKEN: token,
        },
      })
      said.push(ran.out, ran.err)
      return ran
    }
    const set = await run(
      'set',
      '--tool',
      'google-analytics',
      '--value',
      'measurement=G-ABC123DEF4',
      '--value',
      `property=${GOOGLE_PROPERTY}`,
      '--env',
      'production',
    )
    expect(set.code, set.err).toBe(0)
    const checked = await run('check', '-o', 'json')
    expect(JSON.parse(checked.out)).toMatchObject({ ok: true, reads: true, counts: true })
    const top = await run('top', '-o', 'json')
    expect(JSON.parse(top.out).pages[0]).toMatchObject({ name: 'Harbour', views: 120 })
    google.state.answering = 'api-off'
    const refused = await run('check')
    expect(refused.code).toBe(ERROR_KINDS.unavailable.exitCode)
    expect(refused.err).toContain('Data API is not turned on')
    for (const secret of secretsOf(google)) expect(said.join('\n')).not.toContain(secret)
  }, 180_000)
})
