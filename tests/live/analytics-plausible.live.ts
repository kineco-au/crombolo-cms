/**
 * Story 602 against Plausible itself: `plausible()` with a real site and Stats API key passes the
 * conformance check, answers a check and a page's figures, and a wrong key is refused with the
 * plain reason. Calls Plausible's Stats API, which needs its Business plan, so `bun test` does not
 * collect it: `bun run test:live`, with `PLAUSIBLE_API_KEY` in the repo's `.env` and
 * `PLAUSIBLE_SITE` there or in the environment; without them these tests are skipped.
 * docs/testing.md, "On demand".
 */
import { describe, expect, test } from 'bun:test'
import { AnalyticsError, analyticsConformance, analyticsPeriods } from '@crombolo/core'
import { plausible } from '@crombolo/plausible'

const SITE = Bun.env.PLAUSIBLE_SITE
const KEY = Bun.env.PLAUSIBLE_API_KEY
const call = () => ({ signal: AbortSignal.timeout(20_000), fetch })

describe.skipIf(!SITE || !KEY)('Plausible itself', () => {
  const tool = plausible({ key: KEY })
  const setup = { site: SITE as string }

  test('meets the conformance check', async () => {
    const report = await analyticsConformance({ provider: tool, setup, page: { path: '/' } })
    expect(report.checks.filter((check) => !check.ok)).toEqual([])
  })

  test('answers a page’s figures and the top pages', async () => {
    const figures = await tool.page(
      setup,
      { addresses: [{ path: '/' }], ...analyticsPeriods(30) },
      call(),
    )
    expect(figures.views).toBeGreaterThanOrEqual(0)
    expect(figures.days).toHaveLength(30)
    const top = await tool.top(setup, { hosts: [], take: 5, ...analyticsPeriods(7) }, call())
    expect(top.length).toBeLessThanOrEqual(5)
  })

  test('a wrong key is refused, plainly', async () => {
    const refused = await plausible({ key: 'not-a-key' })
      .check(setup, call())
      .catch((error) => error)
    expect(refused).toBeInstanceOf(AnalyticsError)
    expect(refused.failure).toBe('key')
    expect(refused.message).toBe('Plausible refused the API key.')
  })
})
