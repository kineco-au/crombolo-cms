/**
 * Story 1101: saving, staging or publishing one type asks the database no more on a site of many
 * types than on one of few. docs/performance.md, "Saving and publishing a type".
 */
import { afterAll, afterEach, expect, test } from 'bun:test'
import { dropBesides } from './support/beside.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  closeManyTypes,
  manyTypesSite,
  type Taken,
  typeWork,
  WAITS,
  type Wait,
} from './support/many-types.ts'

afterEach(closeManyTypes, 60_000)
afterAll(dropBesides, 60_000)

/** Published pages read again beside it are some 15 statements; one for each type would be 32. */
const ROOM = 20

const sent = ({ count }: Taken) => count.reads + count.writes

/** The fewest of three rounds, as what a server reads in its own time may fall in one. */
async function worked(types: number) {
  const [here, there] = [await manyTypesSite(types), await manyTypesSite(types)]
  await typeWork(here, there, 0)
  const rounds = [
    await typeWork(here, there, 1),
    await typeWork(here, there, 2),
    await typeWork(here, there, 3),
  ]
  await closeManyTypes()
  const fewest = (wait: Wait) =>
    rounds.map((round) => round[wait]).sort((a, b) => sent(a) - sent(b))[0] as Taken
  return Object.fromEntries(WAITS.map((wait) => [wait, fewest(wait)])) as Record<Wait, Taken>
}

test(`one type takes as many statements on a site of 40 types as on one of 8 (${dialectUnderTest})`, async () => {
  const [few, many] = [await worked(8), await worked(40)]
  const grown = WAITS.flatMap((wait) => {
    const more = sent(many[wait]) - sent(few[wait])
    if (more <= ROOM) return []
    const askers = [...many[wait].count.callers]
      .map(([caller, n]) => [caller, n - (few[wait].count.callers.get(caller) ?? 0)] as const)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 8)
      .map(([caller, n]) => `  +${n} ${caller}`)
    return [`${wait}: ${sent(few[wait])} statements, then ${sent(many[wait])}`, ...askers]
  })
  expect(grown.join('\n')).toBe('')
}, 240_000)
