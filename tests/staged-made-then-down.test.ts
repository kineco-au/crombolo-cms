/**
 * Story 1203: a page or Library item one site made and then took down is down on another, whether
 * the two changes are published there one at a time or staged into one workspace.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { DA, EN } from './support/operation-mixed.ts'
import { back, type Cultures, down, type Step, taken } from './support/staged-together.ts'
import type { OperationsSite } from './support/workspace-operations.ts'

const sites: OperationsSite[] = []
afterEach(async () => {
  for (const each of sites.splice(0)) await each.close().catch(() => {})
}, 30_000)

/** `ends` is what visitors have, by language: its text, or null where it is down. */
interface Case {
  name: string
  steps: readonly Step[]
  cultures: Cultures
  ends: Record<string, string | null>
}
const CASES: readonly Case[] = [
  { name: 'taken down', steps: [down(null)], cultures: [null], ends: { all: null } },
  {
    name: 'in two languages, taken down in both',
    steps: [down(null)],
    cultures: [EN, DA],
    ends: { [EN]: null, [DA]: null },
  },
  {
    name: 'in two languages, taken down in one',
    steps: [down([DA])],
    cultures: [EN, DA],
    ends: { [EN]: 'News', [DA]: null },
  },
  {
    name: 'taken down and brought back',
    steps: [down(null), back],
    cultures: [null],
    ends: { all: 'News' },
  },
  {
    name: 'taken down, brought back and taken down again',
    steps: [down(null), back, down(null)],
    cultures: [null],
    ends: { all: null },
  },
]

for (const kind of ['document', 'element'] as const)
  describe(`${kind}: made by one change, then changed by others (${dialectUnderTest}, story 1203)`, () => {
    for (const { name, steps, cultures, ends } of CASES) {
      test(`${name}, all staged into one workspace`, async () => {
        const { first, second, said } = await taken({
          kind,
          cultures,
          steps,
          together: true,
          sites,
        })
        const live = Object.fromEntries(Object.entries(ends).map(([c, says]) => [c, says !== null]))
        expect({ first, second, said }).toEqual({ first: ends, second: ends, said: live })
      }, 60_000)

      test(`${name}, each staged and published in turn`, async () => {
        const { second } = await taken({ kind, cultures, steps, together: false, sites })
        expect(second).toEqual(ends)
      }, 60_000)
    }
  })
