/**
 * Story 829: when the back office reads again what this site knows of the live site, with a clock
 * the test turns.
 */
import { describe, expect, test } from 'bun:test'
import { testClock } from './support/test-clock.ts'

const PLUGIN = '../packages/backoffice-host/plugin'
// biome-ignore lint/suspicious/noExplicitAny: the back office's own scripts have no types
type Loose = any
const { AT_MOST_EVERY_MS, EVERY_MS, liveSiteAsks, SOON_MS } = (await import(
  `${PLUGIN}/live-site-asks-model.js`
)) as Loose

const setUp = (startHidden = false) => {
  const clock = testClock()
  const reads: number[] = []
  let hidden = startHidden
  const asks = liveSiteAsks(
    () => reads.push(clock.now()),
    () => hidden,
    clock,
  )
  return {
    clock,
    reads,
    asks,
    hide(value: boolean) {
      hidden = value
      asks.shown()
    },
  }
}

describe('when the live site is read again', () => {
  test('at most once in 30 seconds, and every five minutes while the tab shows', () => {
    expect(AT_MOST_EVERY_MS).toBe(30_000)
    expect(EVERY_MS).toBe(300_000)
    const { clock, reads } = setUp()
    clock.advance(EVERY_MS - 1)
    expect(reads).toEqual([])
    clock.advance(1)
    expect(reads).toEqual([EVERY_MS])
    clock.advance(EVERY_MS)
    expect(reads).toEqual([EVERY_MS, 2 * EVERY_MS])
  })

  test('one asked for sooner waits, and is made once the time is up', () => {
    const { clock, reads, asks } = setUp()
    clock.advance(10_000)
    asks.ask()
    asks.ask()
    expect(reads).toEqual([])
    clock.advance(20_000)
    expect(reads).toEqual([30_000])
    clock.advance(40_000)
    asks.ask()
    expect(reads).toEqual([30_000, 70_000])
  })

  test('the many asked for in one wait are one read', () => {
    const { clock, reads, asks } = setUp()
    clock.advance(40_000)
    asks.ask()
    for (let i = 0; i < 5; i++) {
      clock.advance(1_000)
      asks.ask()
    }
    clock.advance(60_000)
    expect(reads).toEqual([40_000, 70_000])
  })

  test('a read starts the five minutes again', () => {
    const { clock, reads, asks } = setUp()
    clock.advance(100_000)
    asks.ask()
    clock.advance(EVERY_MS - 1)
    expect(reads).toEqual([100_000])
    clock.advance(1)
    expect(reads).toEqual([100_000, 100_000 + EVERY_MS])
  })

  test('a hidden tab asks nothing and keeps no timer', () => {
    const { clock, reads, asks, hide } = setUp()
    clock.advance(10_000)
    asks.ask()
    hide(true)
    expect(clock.pending()).toBe(0)
    asks.ask()
    clock.advance(10 * EVERY_MS)
    expect(reads).toEqual([])
  })

  test('the tab shown again reads at once, or once 30 seconds are up', () => {
    const { clock, reads, hide } = setUp()
    hide(true)
    clock.advance(EVERY_MS)
    hide(false)
    expect(reads).toEqual([EVERY_MS])
    hide(true)
    clock.advance(5_000)
    hide(false)
    expect(reads).toEqual([EVERY_MS])
    clock.advance(25_000)
    expect(reads).toEqual([EVERY_MS, EVERY_MS + 30_000])
  })

  test('a tab hidden from the start waits until it shows', () => {
    const { clock, reads, hide } = setUp(true)
    expect(clock.pending()).toBe(0)
    clock.advance(EVERY_MS)
    expect(reads).toEqual([])
    hide(false)
    expect(reads).toEqual([EVERY_MS])
  })

  test('something changed is read sooner, the many said at once in one read (story 859)', () => {
    expect(SOON_MS).toBe(2_000)
    const { clock, reads, asks } = setUp()
    clock.advance(10_000)
    for (let i = 0; i < 50; i++) asks.soon()
    clock.advance(0)
    expect(reads).toEqual([10_000])
    clock.advance(500)
    for (let i = 0; i < 50; i++) asks.soon()
    clock.advance(1_499)
    expect(reads).toEqual([10_000])
    clock.advance(1)
    expect(reads).toEqual([10_000, 12_000])
    clock.advance(EVERY_MS - 1)
    expect(reads).toEqual([10_000, 12_000])
  })

  test('raised over and over, it is read once in 2 seconds', () => {
    const { clock, reads, asks } = setUp()
    for (let i = 0; i < 100; i++) {
      asks.soon()
      clock.advance(100)
    }
    expect(reads).toEqual([2_000, 4_000, 6_000, 8_000, 10_000])
  })

  test('something changed is read before one waiting for its 30 seconds, and in its place', () => {
    const { clock, reads, asks } = setUp()
    clock.advance(5_000)
    asks.ask()
    asks.soon()
    asks.ask()
    clock.advance(60_000)
    expect(reads).toEqual([5_000])
  })

  test('what changed as the tab was hidden, or before it was, is read as it shows', () => {
    const { clock, reads, asks, hide } = setUp()
    clock.advance(500)
    asks.soon()
    hide(true)
    expect(clock.pending()).toBe(0)
    asks.soon()
    clock.advance(3_000)
    expect(reads).toEqual([])
    hide(false)
    clock.advance(0)
    expect(reads).toEqual([3_500])
    hide(true)
    clock.advance(3_000)
    hide(false)
    expect(reads).toEqual([3_500])
  })

  test('stopped, it asks nothing more', () => {
    const { clock, reads, asks } = setUp()
    asks.ask()
    asks.stop()
    clock.advance(10 * EVERY_MS)
    expect(reads).toEqual([])
    expect(clock.pending()).toBe(0)
  })
})
