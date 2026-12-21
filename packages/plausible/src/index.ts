/**
 * Plausible as a site's analytics tool (story 602): `plausible()` in `analytics.tools` in
 * `crombolo.config.ts`. Its script on every published page counts visits; with an API key the
 * back office shows a page's figures and the most viewed, through Plausible's Stats API (v2),
 * which is part of its Business plan. docs/analytics.md, "Plausible".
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

export interface PlausibleOptions {
  /** A Plausible somebody hosts themselves, by its address; Plausible's own when unset. */
  address?: string
  /**
   * The Stats API key the back office reads figures with, from the environment:
   * `process.env.PLAUSIBLE_API_KEY`. Without one the script still counts.
   */
  key?: string
  /** How long a call may take, in milliseconds; ten seconds when unset. */
  timeoutMs?: number
}

const NAME = 'Plausible'
export const PLAUSIBLE_ADDRESS = 'https://plausible.io'
/** Where a site keeps Plausible's Stats API key. */
export const PLAUSIBLE_KEY_VARIABLE = 'PLAUSIBLE_API_KEY'

type Filter = unknown[]

/** Plausible's devices as people call them. */
const DEVICES: Record<string, string> = {
  Mobile: 'Phone',
  Desktop: 'Computer',
  Laptop: 'Computer',
  Tablet: 'Tablet',
}

const SOURCES: Record<string, string> = { 'Direct / None': 'Direct' }

/** The filter that keeps to these addresses: each path on its host, where it has one. Pure. */
export function addressFilter(addresses: readonly AnalyticsAddress[]): Filter {
  const byHost = new Map<string, string[]>()
  for (const { host, path } of addresses) {
    const key = host ?? ''
    byHost.set(key, [...new Set([...(byHost.get(key) ?? []), path])])
  }
  const each = [...byHost].map(([host, paths]): Filter => {
    const page = ['is', 'event:page', paths]
    return host ? ['and', [['is', 'event:hostname', [host]], page]] : page
  })
  return each.length === 1 ? (each[0] as Filter) : ['or', each]
}

/** Shares added up by the name people know them by, most first. Pure. */
export function shares(
  rows: ReadonlyArray<{ name: string; visitors: number }>,
  names: Record<string, string>,
): AnalyticsShare[] {
  const out = new Map<string, number>()
  for (const { name, visitors } of rows) {
    const shown = names[name] ?? name
    out.set(shown, (out.get(shown) ?? 0) + visitors)
  }
  return [...out]
    .map(([name, visitors]) => ({ name, visitors }))
    .sort((a, b) => b.visitors - a.visitors)
}

interface Row {
  metrics: number[]
  dimensions: string[]
}

const text = (value: string | undefined) => (value ?? '').trim()

export function plausible(options: PlausibleOptions = {}): AnalyticsProvider {
  const address = (options.address ?? PLAUSIBLE_ADDRESS).replace(/\/+$/, '')
  const key = text(options.key)

  async function query(
    setup: AnalyticsSetup,
    body: Record<string, unknown>,
    call: AnalyticsCall,
  ): Promise<Row[]> {
    let response: Response
    try {
      response = await call.fetch(`${address}/api/v2/query`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${key}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: JSON.stringify({ site_id: text(setup.site), ...body }),
        signal: call.signal,
      })
    } catch (error) {
      if (call.signal.aborted) throw error
      throw new AnalyticsError(NAME, 'down', `${NAME} could not be reached.`, { cause: error })
    }
    const answer = ((await response.json().catch(() => null)) ?? {}) as {
      results?: Row[]
      error?: string
    }
    if (response.ok) return answer.results ?? []
    const said = typeof answer.error === 'string' ? answer.error : ''
    if (response.status === 401)
      throw new AnalyticsError(NAME, 'key', `${NAME} refused the API key.`)
    if (response.status === 429)
      throw new AnalyticsError(NAME, 'busy', `${NAME} has had too many requests.`)
    if (response.status >= 500) throw new AnalyticsError(NAME, 'down', `${NAME} is not answering.`)
    if (response.status === 404 || /site/i.test(said))
      throw new AnalyticsError(NAME, 'site', `${NAME} has no site called ${text(setup.site)}.`)
    throw new AnalyticsError(
      NAME,
      'failed',
      `${NAME} answered ${response.status}${said ? `: ${said}` : ''}.`,
    )
  }

  const range = ({ from, to }: AnalyticsPeriod) => [from, to]
  const totals = async (
    setup: AnalyticsSetup,
    filters: Filter[],
    period: AnalyticsPeriod,
    call: AnalyticsCall,
  ) => {
    const [row] = await query(
      setup,
      { metrics: ['pageviews', 'visitors'], date_range: range(period), filters },
      call,
    )
    return { views: row?.metrics[0] ?? 0, visitors: row?.metrics[1] ?? 0 }
  }
  const byDimension = async (
    setup: AnalyticsSetup,
    dimension: string,
    filters: Filter[],
    period: AnalyticsPeriod,
    call: AnalyticsCall,
  ) =>
    (
      await query(
        setup,
        { metrics: ['visitors'], date_range: range(period), filters, dimensions: [dimension] },
        call,
      )
    ).map((row) => ({ name: row.dimensions[0] ?? '', visitors: row.metrics[0] ?? 0 }))

  return {
    id: 'plausible',
    name: NAME,
    fields: [{ id: 'site', label: 'Site', placeholder: 'example.com' }],
    secret: { label: 'API key', variable: PLAUSIBLE_KEY_VARIABLE, set: key !== '' },
    ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),

    problem(setup) {
      const site = text(setup.site)
      if (!site) return 'Enter the site, as it is named in Plausible.'
      if (/\s|:\/\//.test(site))
        return 'Enter the site as Plausible names it, such as example.com, without https://.'
      return undefined
    },

    script(setup) {
      return {
        src: `${address}/js/script.manual.js`,
        attributes: { 'data-domain': text(setup.site) },
        pages: {
          before:
            'window.plausible=window.plausible||function(){(window.plausible.q=window.plausible.q||[]).push(arguments)};',
          count: "window.plausible('pageview',{u:location.href});",
        },
      }
    },

    origins() {
      return [new URL(address).origin]
    },

    missing() {
      return key ? undefined : 'Figures need an API key'
    },

    reads() {
      return key !== ''
    },

    async page(setup, { addresses, period, before }, call): Promise<AnalyticsPageFigures> {
      const filters = [addressFilter(addresses)]
      const [now, then, days, sources, devices] = await Promise.all([
        totals(setup, filters, period, call),
        totals(setup, filters, before, call),
        query(
          setup,
          { metrics: ['pageviews'], date_range: range(period), filters, dimensions: ['time:day'] },
          call,
        ),
        byDimension(setup, 'visit:source', filters, period, call),
        byDimension(setup, 'visit:device', filters, period, call),
      ])
      const viewsOn = new Map(days.map((row) => [row.dimensions[0] ?? '', row.metrics[0] ?? 0]))
      return {
        ...now,
        before: then,
        days: analyticsDays(period).map((day) => ({ day, views: viewsOn.get(day) ?? 0 })),
        sources: shares(sources, SOURCES),
        devices: shares(devices, DEVICES),
      }
    },

    async top(setup, { hosts, period, before, take }, call): Promise<AnalyticsTopAddress[]> {
      const onHosts: Filter[] = hosts.length > 0 ? [['is', 'event:hostname', [...hosts]]] : []
      const dimensions = ['event:hostname', 'event:page']
      const now = await query(
        setup,
        {
          metrics: ['pageviews', 'visitors'],
          date_range: range(period),
          filters: onHosts,
          dimensions,
          order_by: [['pageviews', 'desc']],
          pagination: { limit: take, offset: 0 },
        },
        call,
      )
      if (now.length === 0) return []
      const paths = [...new Set(now.map((row) => row.dimensions[1] ?? '/'))]
      const then = await query(
        setup,
        {
          metrics: ['pageviews'],
          date_range: range(before),
          filters: [...onHosts, ['is', 'event:page', paths]],
          dimensions,
        },
        call,
      )
      const earlier = new Map(then.map((row) => [row.dimensions.join(' '), row.metrics[0] ?? 0]))
      return now.map((row) => ({
        ...(row.dimensions[0] ? { host: row.dimensions[0] } : {}),
        path: row.dimensions[1] ?? '/',
        views: row.metrics[0] ?? 0,
        visitors: row.metrics[1] ?? 0,
        viewsBefore: earlier.get(row.dimensions.join(' ')) ?? 0,
      }))
    },

    async check(setup, call) {
      await query(setup, { metrics: ['visitors'], date_range: 'day' }, call)
    },
  }
}
