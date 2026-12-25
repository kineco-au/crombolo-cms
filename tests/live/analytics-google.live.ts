/**
 * Story 625 against Google itself: `googleAnalytics()` with a real property and service account
 * passes the conformance check and answers a check, a page's figures and the top pages, which
 * may be empty; a wrong key and a property the account can't read are refused plainly. It says
 * what it saw and what it cost, and no secret. `bun test` does not collect it: `bun run
 * test:live`, with `GOOGLE_ANALYTICS_KEY`, `GOOGLE_ANALYTICS_PROPERTY_ID` and
 * `GOOGLE_ANALYTICS_MEASUREMENT_ID` in the repo's `.env` or the environment; without them these
 * tests are skipped. docs/testing.md, "On demand".
 */
import { describe, expect, test } from 'bun:test'
import { AnalyticsError, analyticsConformance, analyticsPeriods } from '@crombolo/core'
import { googleAnalytics } from '@crombolo/google-analytics'
import { serviceAccount } from '../support/google-analytics.ts'

const KEY = Bun.env.GOOGLE_ANALYTICS_KEY
const PROPERTY = Bun.env.GOOGLE_ANALYTICS_PROPERTY_ID
const MEASUREMENT = Bun.env.GOOGLE_ANALYTICS_MEASUREMENT_ID

interface Report {
  rowCount?: number
  metadata?: { timeZone?: string; subjectToThresholding?: boolean }
  propertyQuota?: Record<string, { consumed?: number; remaining?: number }>
}

/** Reaches Google, noting what each of its reports says of itself: never a header or a body sent. */
function reach() {
  const reports: Report[] = []
  const watched = async (input: string | URL | Request, init?: RequestInit) => {
    const response = await fetch(input, init)
    if (String(input).includes('/v1beta/') && response.ok) {
      const body = (await response.clone().json()) as Report & { reports?: Report[] }
      reports.push(...(body.reports ?? [body]))
    }
    return response
  }
  return { reports, call: { signal: AbortSignal.timeout(20_000), fetch: watched as typeof fetch } }
}

function say(what: string, reports: Report[]) {
  const tokens = reports.reduce((n, r) => n + (r.propertyQuota?.tokensPerDay?.consumed ?? 0), 0)
  const left = reports.at(-1)?.propertyQuota
  console.log(
    `${what}: ${reports.length} reports, rows ${reports.map((r) => r.rowCount ?? 0).join(', ')}; ` +
      `${tokens} tokens, left ${left?.tokensPerProjectPerHour?.remaining} this hour and ${left?.tokensPerDay?.remaining} today; ` +
      `days in ${reports[0]?.metadata?.timeZone}; thresholded: ${reports.some((r) => r.metadata?.subjectToThresholding)}`,
  )
}

describe.skipIf(!KEY || !PROPERTY || !MEASUREMENT)('Google Analytics itself', () => {
  const tool = googleAnalytics({ key: KEY })
  const setup = { measurement: MEASUREMENT as string, property: PROPERTY as string }

  test('meets the conformance check', async () => {
    const report = await analyticsConformance({ provider: tool, setup, page: { path: '/' } })
    expect(report.checks.filter((check) => !check.ok)).toEqual([])
  })

  test('answers a check, a page’s figures and the top pages, empty or not', async () => {
    const checked = reach()
    await tool.check(setup, checked.call)
    say('A check', checked.reports)

    const paged = reach()
    const figures = await tool.page(
      setup,
      { addresses: [{ path: '/' }, { host: 'localhost', path: '/' }], ...analyticsPeriods(30) },
      paged.call,
    )
    say('A page’s figures', paged.reports)
    console.log(
      `/ in 30 days: ${figures.views} views, ${figures.visitors} visitors; before: ${figures.before.views}, ${figures.before.visitors}; ` +
        `from ${JSON.stringify(figures.sources)}; devices ${JSON.stringify(figures.devices)}; note: ${figures.note ?? 'none'}`,
    )
    expect(figures.views).toBeGreaterThanOrEqual(0)
    expect(figures.days).toHaveLength(30)

    const listed = reach()
    const top = await tool.top(setup, { hosts: [], take: 5, ...analyticsPeriods(30) }, listed.call)
    say('The top pages', listed.reports)
    console.log(`Top pages: ${JSON.stringify(top)}`)
    expect(top.length).toBeLessThanOrEqual(5)
  })

  const refusal = async (key: string | undefined, ids: typeof setup) => {
    const refused = await googleAnalytics({ key })
      .check(ids, reach().call)
      .catch((error) => error)
    expect(refused).toBeInstanceOf(AnalyticsError)
    return refused as AnalyticsError
  }

  test('a wrong key is refused, plainly', async () => {
    const refused = await refusal(serviceAccount().json, setup)
    console.log(`A wrong key: ${refused.failure}: ${refused.message}`)
    expect(refused.failure).toBe('key')
  })

  test('a property the account can’t read is refused, plainly', async () => {
    const refused = await refusal(KEY, { ...setup, property: '1' })
    console.log(`Property 1: ${refused.failure}: ${refused.message}`)
    expect(refused.failure).toBe('site')
  })
})
