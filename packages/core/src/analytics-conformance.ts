/**
 * The checks every analytics tool is held to (story 602), run against a tool of a site's own by
 * its tests: it is one, its script and addresses, a check, a page's figures and the most viewed,
 * and a call given up on settling at once. Needs no test framework and answers a report, as the
 * commerce connectors' does. docs/analytics.md, "A tool of your own".
 */
import {
  type AnalyticsAddress,
  type AnalyticsProvider,
  type AnalyticsSetup,
  analyticsDays,
  analyticsPeriods,
  analyticsProviderProblems,
  boundedAnalytics,
} from './analytics.ts'

export interface AnalyticsConformanceCheck {
  name: string
  ok: boolean
  detail?: string
}

export interface AnalyticsConformanceReport {
  passed: boolean
  checks: AnalyticsConformanceCheck[]
}

export interface AnalyticsConformanceOptions {
  provider: AnalyticsProvider
  /** A setup that reads figures. */
  setup: AnalyticsSetup
  /** An address the tool has counted visits to. */
  page: AnalyticsAddress
  /** How the tool is reached; the global `fetch` when unset. */
  fetch?: typeof fetch
  /** The days asked for; 30 when unset. */
  days?: number
}

const isCount = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0

export async function analyticsConformance(
  options: AnalyticsConformanceOptions,
): Promise<AnalyticsConformanceReport> {
  const checks: AnalyticsConformanceCheck[] = []
  const record = async (
    name: string,
    run: () => Promise<string | undefined> | string | undefined,
  ) => {
    try {
      const problem = await run()
      checks.push(problem ? { name, ok: false, detail: problem } : { name, ok: true })
    } catch (error) {
      checks.push({
        name,
        ok: false,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }
  const shape = analyticsProviderProblems(options.provider)
  checks.push(
    shape.length === 0
      ? { name: 'is an analytics tool', ok: true }
      : { name: 'is an analytics tool', ok: false, detail: shape.join(', ') },
  )
  if (shape.length > 0) return { passed: false, checks }
  const tool = boundedAnalytics(options.provider)
  const call = () => ({ signal: new AbortController().signal, fetch: options.fetch ?? fetch })
  const { period, before } = analyticsPeriods(options.days ?? 30)

  await record('refuses a setup missing what it needs', () =>
    tool.problem({}) ? undefined : 'an empty setup was taken',
  )
  await record('takes the setup it is given', () => tool.problem(options.setup))
  await record('names a script', () => {
    const { src } = tool.script(options.setup)
    return /^https?:\/\//.test(src) ? undefined : `its script is at ${src}`
  })
  await record('names the addresses to allow', () =>
    tool.origins(options.setup).every((o) => /^https?:\/\/[^/]+$/.test(o))
      ? undefined
      : 'an address is not a scheme and host',
  )
  await record('reads figures with this setup', () =>
    tool.reads(options.setup) ? undefined : 'it says this setup reads no figures',
  )
  await record('answers a check', async () => {
    await tool.check(options.setup, call())
    return undefined
  })
  await record("answers a page's figures", async () => {
    const figures = await tool.page(
      options.setup,
      { addresses: [options.page], period, before },
      call(),
    )
    if (!isCount(figures.views) || !isCount(figures.visitors)) return 'views or visitors not counts'
    if (!isCount(figures.before?.views) || !isCount(figures.before?.visitors))
      return 'the period before is not counted'
    if (figures.days) {
      const days = analyticsDays(period)
      if (figures.days.map((d) => d.day).join() !== days.join())
        return 'its days are not every day of the period, in order'
    }
    for (const list of [figures.sources, figures.devices])
      if (list?.some((s) => !s.name || !isCount(s.visitors)))
        return 'a share is not named and counted'
    return undefined
  })
  await record('answers the most viewed, most first, no more than asked', async () => {
    const top = await tool.top(options.setup, { hosts: [], period, before, take: 5 }, call())
    if (top.length > 5) return `${top.length} answered for 5`
    for (let i = 1; i < top.length; i++)
      if ((top[i]?.views ?? 0) > (top[i - 1]?.views ?? 0)) return 'not most first'
    return top.every((t) => t.path.startsWith('/') && isCount(t.views) && isCount(t.viewsBefore))
      ? undefined
      : 'an address is not a path with counts'
  })
  await record('settles at once when given up on', async () => {
    const controller = new AbortController()
    const started = Date.now()
    const asked = tool.check(options.setup, {
      signal: controller.signal,
      fetch: options.fetch ?? fetch,
    })
    controller.abort()
    await asked.then(
      () => {},
      () => {},
    )
    return Date.now() - started < 1000 ? undefined : 'it went on after being given up on'
  })
  return { passed: checks.every((c) => c.ok), checks }
}
