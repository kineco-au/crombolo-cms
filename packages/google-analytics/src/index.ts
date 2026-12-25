/**
 * Google Analytics as a site's analytics tool (story 625): `googleAnalytics()` in
 * `analytics.tools` in `crombolo.config.ts`. Its tag on every published page counts visits; with
 * a service account's key the back office shows a page's figures and the most viewed, through the
 * Analytics Data API (v1beta). docs/analytics.md, "Setting up Google Analytics".
 */
import {
  type AnalyticsAddress,
  type AnalyticsCall,
  AnalyticsError,
  type AnalyticsPageFigures,
  type AnalyticsPeriod,
  type AnalyticsProvider,
  type AnalyticsSetup,
  type AnalyticsShare,
  type AnalyticsTopAddress,
  analyticsDays,
} from '@crombolo/core'
import { accessTokens, ask, GOOGLE_TOKEN_ADDRESS, NAME } from './key.ts'
import { type PropertyQuota, quotaGuard } from './quota.ts'

export { GOOGLE_ANALYTICS_SCOPE, GOOGLE_TOKEN_ADDRESS } from './key.ts'

export interface GoogleAnalyticsOptions {
  /**
   * The service account's key the back office reads figures with, from the environment:
   * `process.env.GOOGLE_ANALYTICS_KEY`, as Google's JSON or as base64 of it. Without one the tag
   * still counts.
   */
  key?: string
  /** A stand-in for Google, by its address, for tests; Google itself when unset. */
  address?: string
  /** How long a call may take, in milliseconds; ten seconds when unset. */
  timeoutMs?: number
}

/** Where a site keeps the service account's key. */
export const GOOGLE_ANALYTICS_KEY_VARIABLE = 'GOOGLE_ANALYTICS_KEY'
export const GOOGLE_TAG_ADDRESS = 'https://www.googletagmanager.com'
export const GOOGLE_DATA_ADDRESS = 'https://analyticsdata.googleapis.com'

const LEFT_OUT = `${NAME} leaves out small numbers, to protect visitors.`

const DEVICES: Record<string, string> = {
  mobile: 'Phone',
  desktop: 'Computer',
  tablet: 'Tablet',
  'smart tv': 'TV',
}

/** Google's own words for no source, one it did not record, and the rest of a long list. */
const SOURCES: Record<string, string> = {
  '(direct)': 'Direct',
  '(not set)': 'Unknown',
  '': 'Unknown',
  '(other)': 'Other',
  google: 'Google',
  bing: 'Bing',
  duckduckgo: 'DuckDuckGo',
}

type Filter = Record<string, unknown>

const inList = (fieldName: string, values: readonly string[]): Filter => ({
  filter: { fieldName, inListFilter: { values: [...new Set(values)], caseSensitive: true } },
})

/** The filter that keeps to these addresses: each path on its host, where it has one. Pure. */
export function addressFilter(addresses: readonly AnalyticsAddress[]): Filter {
  const byHost = new Map<string, string[]>()
  for (const { host = '', path } of addresses) byHost.set(host, [...(byHost.get(host) ?? []), path])
  const each = [...byHost].map(([host, paths]): Filter => {
    const page = inList('pagePath', paths)
    return host ? { andGroup: { expressions: [inList('hostName', [host]), page] } } : page
  })
  return each.length === 1 ? (each[0] as Filter) : { orGroup: { expressions: each } }
}

interface Report {
  rows?: Array<{
    dimensionValues?: Array<{ value?: string }>
    metricValues?: Array<{ value?: string }>
  }>
  metadata?: { subjectToThresholding?: boolean }
  propertyQuota?: PropertyQuota
}

interface Row {
  dimensions: string[]
  metrics: number[]
}

const rowsOf = (report: Report | undefined): Row[] =>
  (report?.rows ?? []).map((row) => ({
    dimensions: (row.dimensionValues ?? []).map((d) => d.value ?? ''),
    metrics: (row.metricValues ?? []).map((m) => Number(m.value ?? 0)),
  }))

/** Visitors added up by the name people know each share by, most first. */
function shares(rows: readonly Row[], names: Record<string, string>): AnalyticsShare[] {
  const out = new Map<string, number>()
  for (const { dimensions, metrics } of rows) {
    const given = dimensions[0] ?? ''
    const name = names[given] ?? given
    out.set(name, (out.get(name) ?? 0) + (metrics[0] ?? 0))
  }
  return [...out]
    .map(([name, visitors]) => ({ name, visitors }))
    .sort((a, b) => b.visitors - a.visitors)
}

const text = (value: string | undefined) => (value ?? '').trim()
const named = (names: readonly string[]) => names.map((name) => ({ name }))
const range = ({ from, to }: AnalyticsPeriod, name?: string) => ({
  startDate: from,
  endDate: to,
  ...(name ? { name } : {}),
})

const VIEWS = 'screenPageViews'
/** What Analytics' own reports call users. */
const VISITORS = 'activeUsers'

export function googleAnalytics(options: GoogleAnalyticsOptions = {}): AnalyticsProvider {
  const key = text(options.key)
  const standIn = options.address?.replace(/\/+$/, '')
  const tokens = accessTokens(key, standIn ? `${standIn}/token` : GOOGLE_TOKEN_ADDRESS)
  const quota = quotaGuard()

  function refusal(status: number, body: Record<string, unknown>, property: string) {
    const error = (body.error ?? {}) as { details?: Array<{ reason?: string }> }
    const reasons = Array.isArray(error.details) ? error.details.map((d) => d?.reason) : []
    if (status === 401)
      return new AnalyticsError(NAME, 'key', 'Google refused the service account key.')
    if (reasons.includes('SERVICE_DISABLED'))
      return new AnalyticsError(
        NAME,
        'site',
        'The Google Analytics Data API is not turned on in the key’s Google Cloud project.',
      )
    if (status === 403)
      return new AnalyticsError(
        NAME,
        'site',
        `The service account can’t read property ${property}, or there is no such property.`,
      )
    if (status === 404)
      return new AnalyticsError(NAME, 'site', `${NAME} has no property ${property}.`)
    return new AnalyticsError(NAME, 'failed', `${NAME} answered ${status}.`)
  }

  async function send(
    property: string,
    method: string,
    body: unknown,
    call: AnalyticsCall,
    again = true,
  ): Promise<Record<string, unknown>> {
    const token = await tokens.token(call)
    const address = `${standIn ?? GOOGLE_DATA_ADDRESS}/v1beta/properties/${encodeURIComponent(property)}:${method}`
    const answer = await ask(call, address, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (answer.response.ok) return answer.body
    // A token can be withdrawn before it runs out: one more try, with a new one.
    if (answer.response.status === 401) {
      tokens.forget()
      if (again) return send(property, method, body, call, false)
    }
    throw refusal(answer.response.status, answer.body, property)
  }

  async function run(
    setup: AnalyticsSetup,
    requests: Array<Record<string, unknown>>,
    call: AnalyticsCall,
  ): Promise<Report[]> {
    const property = text(setup.property)
    if (quota.spent(property))
      throw new AnalyticsError(NAME, 'busy', `${NAME} has had too many requests.`)
    const each = requests.map((request) => ({ ...request, returnPropertyQuota: true }))
    const reports =
      each.length === 1
        ? [(await send(property, 'runReport', each[0], call)) as Report]
        : (((await send(property, 'batchRunReports', { requests: each }, call)).reports as
            | Report[]
            | undefined) ?? [])
    quota.note(
      property,
      reports.map((report) => report.propertyQuota),
    )
    return reports
  }

  return {
    id: 'google-analytics',
    name: NAME,
    fields: [
      { id: 'measurement', label: 'Measurement ID', placeholder: 'G-ABC123DEF4' },
      { id: 'property', label: 'Property ID', placeholder: '123456789' },
    ],
    secret: {
      label: 'Service account key',
      variable: GOOGLE_ANALYTICS_KEY_VARIABLE,
      set: key !== '',
    },
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),

    problem(setup) {
      if (!/^G-[A-Z0-9]+$/.test(text(setup.measurement)))
        return 'Enter the measurement ID, such as G-ABC123DEF4.'
      if (!/^\d+$/.test(text(setup.property)))
        return 'Enter the property ID, a number such as 123456789.'
      return undefined
    },

    script(setup) {
      const id = JSON.stringify(text(setup.measurement))
      return {
        src: `${standIn ?? GOOGLE_TAG_ADDRESS}/gtag/js?id=${encodeURIComponent(text(setup.measurement))}`,
        pages: {
          before: `window.dataLayer=window.dataLayer||[];window.gtag=window.gtag||function(){window.dataLayer.push(arguments)};window.gtag('js',new Date());window.gtag('config',${id},{send_page_view:false});`,
          count: `window.gtag('event','page_view',{send_to:${id},page_location:location.href,page_title:document.title});`,
        },
      }
    },

    origins() {
      return standIn
        ? [new URL(standIn).origin]
        : [GOOGLE_TAG_ADDRESS, 'https://*.google-analytics.com', 'https://*.google.com']
    },

    missing() {
      return key ? undefined : 'Figures need a service account key'
    },

    reads() {
      return key !== ''
    },

    async page(setup, { addresses, period, before }, call): Promise<AnalyticsPageFigures> {
      const dimensionFilter = addressFilter(addresses)
      const by = (dimension: string, metric: string) => ({
        dimensions: named([dimension]),
        metrics: named([metric]),
        dateRanges: [range(period)],
        dimensionFilter,
      })
      const reports = await run(
        setup,
        [
          {
            metrics: named([VIEWS, VISITORS]),
            dateRanges: [range(period, 'now'), range(before, 'before')],
            dimensionFilter,
          },
          by('date', VIEWS),
          by('sessionSource', VISITORS),
          by('deviceCategory', VISITORS),
        ],
        call,
      )
      const [totals, days, sources, devices] = reports.map(rowsOf)
      const total = (name: string) => {
        const row = totals?.find((r) => r.dimensions.at(-1) === name)
        return { views: row?.metrics[0] ?? 0, visitors: row?.metrics[1] ?? 0 }
      }
      const viewsOn = new Map(days?.map((row) => [row.dimensions[0], row.metrics[0] ?? 0]))
      return {
        ...total('now'),
        before: total('before'),
        days: analyticsDays(period).map((day) => ({
          day,
          views: viewsOn.get(day.replaceAll('-', '')) ?? 0,
        })),
        sources: shares(sources ?? [], SOURCES),
        devices: shares(devices ?? [], DEVICES),
        ...(reports.some((r) => r.metadata?.subjectToThresholding) ? { note: LEFT_OUT } : {}),
      }
    },

    async top(setup, { hosts, period, before, take }, call): Promise<AnalyticsTopAddress[]> {
      const dimensions = named(['hostName', 'pagePath'])
      const onHosts = hosts.length > 0 ? [inList('hostName', hosts)] : []
      const [found] = await run(
        setup,
        [
          {
            dimensions,
            metrics: named([VIEWS, VISITORS]),
            dateRanges: [range(period)],
            ...(onHosts[0] ? { dimensionFilter: onHosts[0] } : {}),
            orderBys: [{ metric: { metricName: VIEWS }, desc: true }],
            limit: take,
          },
        ],
        call,
      )
      // "(not set)" and "(other)" are no page's path.
      const now = rowsOf(found).filter((row) => row.dimensions[1]?.startsWith('/'))
      if (now.length === 0) return []
      const paths = inList(
        'pagePath',
        now.map((row) => row.dimensions[1] ?? '/'),
      )
      const [earlier] = await run(
        setup,
        [
          {
            dimensions,
            metrics: named([VIEWS]),
            dateRanges: [range(before)],
            dimensionFilter: onHosts[0]
              ? { andGroup: { expressions: [onHosts[0], paths] } }
              : paths,
          },
        ],
        call,
      )
      const viewsBefore = new Map(
        rowsOf(earlier).map((row) => [row.dimensions.join(' '), row.metrics[0] ?? 0]),
      )
      return now.map((row) => ({
        ...(row.dimensions[0] && row.dimensions[0] !== '(not set)'
          ? { host: row.dimensions[0] }
          : {}),
        path: row.dimensions[1] ?? '/',
        views: row.metrics[0] ?? 0,
        visitors: row.metrics[1] ?? 0,
        viewsBefore: viewsBefore.get(row.dimensions.join(' ')) ?? 0,
      }))
    },

    async check(setup, call) {
      await run(
        setup,
        [
          {
            metrics: named([VISITORS]),
            dateRanges: [{ startDate: 'yesterday', endDate: 'yesterday' }],
          },
        ],
        call,
      )
    },
  }
}
