/** Story 1148: each operation done in one step, published, taken by a second site, then undone. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { THEN, triedOnce, whyNotOnce } from './support/operation-one-step.ts'
import { settled } from './support/operation-pairs.ts'
import { TREES } from './support/operation-site.ts'
import { OPERATIONS } from './support/operations.ts'

setDefaultTimeout(30_000)

for (const tree of TREES)
  describe(`${tree} in one step (${dialectUnderTest}, story 1148)`, () => {
    for (const operation of Object.keys(OPERATIONS)) {
      if (whyNotOnce(tree, operation)) continue
      for (const then of THEN)
        test(`${operation}, ${then}`, async () => {
          const { faults, steps } = await triedOnce(tree, operation, then)
          const left = settled(`${tree} in one step: ${operation}, ${then}`, faults)
          expect(left.length === 0 ? '' : [...steps, ...left].join('\n')).toBe('')
        })
    }
  })
