/**
 * Story 1101: how long one type takes to save, stage and publish as a site gains types, on sites
 * of CROMBOLO_BENCH_TYPES types (10, 50 and 200 by default). docs/performance.md, "Saving and
 * publishing a type", holds the figures.
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { dropBesides } from '../support/beside.ts'
import { dialectUnderTest } from '../support/db.ts'
import {
  closeManyTypes,
  manyTypesSite,
  type Taken,
  typeWork,
  WAITS,
  type Wait,
} from '../support/many-types.ts'

const SIZES = (Bun.env.CROMBOLO_BENCH_TYPES ?? '10,50,200').split(',').map(Number)
const ROUNDS = Number(Bun.env.CROMBOLO_BENCH_ROUNDS ?? 5)
const MARGIN = Number(Bun.env.CROMBOLO_BENCH_MARGIN ?? 2)

/** What each may take at 200 types or fewer: `ms` fails only past MARGIN times it, `statements` past it. */
const STATEMENTS = 500
const BUDGET_MS: Record<Wait, number> = {
  'new type in Main': 500,
  'type saved in Main': 500,
  'first type saved in a workspace': 500,
  'type saved in a workspace': 500,
  'workspace published': 1500,
  'change staged elsewhere': 500,
  'change published there': 1500,
}

afterEach(closeManyTypes)
afterAll(dropBesides, 120_000)

const median = (values: number[]) =>
  values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)] as number
const sent = ({ count }: Taken) => count.reads + count.writes

for (const size of SIZES)
  test(`one type on a site of ${size} (${dialectUnderTest})`, async () => {
    const [here, there] = [await manyTypesSite(size), await manyTypesSite(size)]
    const rounds: Array<Record<Wait, Taken>> = []
    // The first is not counted: it reads what the rest have in memory.
    for (let round = 0; round <= ROUNDS; round++) rounds.push(await typeWork(here, there, round))
    const over: string[] = []
    for (const wait of WAITS) {
      const taken = rounds.slice(1).map((round) => round[wait])
      const times = taken.map(({ ms }) => ms)
      const [ms, statements] = [median(times), median(taken.map(sent))]
      if (size <= 200 && ms > BUDGET_MS[wait] * MARGIN)
        over.push(`${wait}: ${ms.toFixed(0)} ms, over ${BUDGET_MS[wait]} ms × ${MARGIN}`)
      if (size <= 200 && statements > STATEMENTS)
        over.push(`${wait}: ${statements} statements, over ${STATEMENTS}`)
      console.log(
        `${dialectUnderTest} ${size} types | ${wait} | ${ms.toFixed(0)} ms (${Math.min(...times).toFixed(0)}-${Math.max(...times).toFixed(0)}) | ${statements} statements`,
      )
      if (Bun.env.CROMBOLO_BENCH_CALLERS) {
        const last = taken.at(-1) as Taken
        for (const [caller, n] of [...last.count.callers]
          .sort(([, a], [, b]) => b - a)
          .slice(0, 14))
          console.log(`      ${n} × ${caller}`)
      }
    }
    expect(over).toEqual([])
  }, 1_800_000)
