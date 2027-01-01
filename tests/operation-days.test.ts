/**
 * Story 1152: the days of the recycle bin pass among other operations: what is in it goes, on one
 * site and then on the second, and what was done before it is undone or done to all the same.
 */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { DAYS_PASS } from './support/operation-days.ts'
import { fromWords, newIn, played, type SequenceTree } from './support/operation-sequences.ts'

setDefaultTimeout(40_000)

const PASS = `published: ${DAYS_PASS}`
const AMONG: Readonly<Record<string, readonly string[]>> = {
  'binned, and its deletion undone': ['published: bin Item', PASS, 'published: undo step 1'],
  'binned, restored and binned again': [
    'published: bin Item',
    'published: restore Item',
    'published: bin Item',
    PASS,
    'published: undo step 3',
  ],
  'changed in a workspace, and gone once that is published': [
    'one workspace: change Below',
    'published: bin Below',
    PASS,
    'one workspace: go live',
    PASS,
  ],
  'moved into in a workspace': ['one workspace: move Spare', 'published: bin Target', PASS],
  'one thing in it by itself, and what it was in after': [
    'published: bin Below',
    'published: bin Item',
    PASS,
    'published: undo step 2',
    'published: undo step 1',
  ],
  'made, binned, and made again since': [
    'published: make Item',
    'published: bin what step 1 made',
    PASS,
  ],
  'twice, with what was brought back binned again': [
    'published: bin Item',
    PASS,
    'published: undo step 1',
    'published: bin Item',
    PASS,
    'published: undo step 4',
  ],
}
/** Folders of the Library, as all of these are, are changed in Main only. */
const NOT_FOR: Readonly<Record<string, readonly SequenceTree[]>> = {
  'changed in a workspace, and gone once that is published': ['library'],
  'moved into in a workspace': ['library'],
}

describe(`the days of the recycle bin pass (${dialectUnderTest}, story 1152)`, () => {
  const holds = (name: string, tree: SequenceTree, steps: readonly string[]) => {
    const sequence = { tree, steps: fromWords(steps) }
    test(`${tree}: ${name}`, async () => {
      const { steps: did, faults } = await played(sequence, { alone: true })
      expect(
        faults.length === 0 ? '' : [...did, ...faults.map(({ says }) => says)].join('\n'),
      ).toBe('')
      expect(did.join('\n')).toMatch(/the days pass: [1-9]\d* gone from the bin/)
    })
    // A Library folder in the bin stays out of it on another site until story 1078.
    if (tree !== 'library')
      test(`${tree}: ${name}, and on the second site`, async () => {
        const { steps: did, faults } = await played(sequence)
        const left = newIn(sequence, faults)
        expect(left.length === 0 ? '' : [...did, ...left].join('\n')).toBe('')
      })
  }
  for (const tree of ['pages', 'media', 'library'] as const)
    for (const [name, steps] of Object.entries(AMONG))
      if (!NOT_FOR[name]?.includes(tree)) holds(name, tree, steps)
})
