/**
 * Story 1117: pages a workspace puts up until a time, with each operation done to one of them in
 * between: at the time they come down, a second site takes both changes, and it is undone.
 */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { settled } from './support/operation-pairs.ts'
import { fromWords, played, type SequenceTree } from './support/operation-sequences.ts'

setDefaultTimeout(40_000)

const PUT_UP = [
  'one workspace: make Item',
  'one workspace: publish what step 1 made',
  'one workspace: publish Down',
  'one workspace: change Spare',
  'one workspace: go live',
]
const MADE = 'what step 1 made'
/** About is live in English, and its Danish is put up. */
const MIXED = [
  'published: unpublishDanish About',
  'one workspace: publish About',
  'one workspace: go live',
]
const BETWEEN: Readonly<Record<string, readonly string[]>> = {
  nothing: [],
  ...Object.fromEntries(
    ['change', 'publish', 'unpublish', 'move', 'copy', 'sort', 'bin', 'delete', 'make'].map(
      (operation) => [operation, [`published: ${operation} ${MADE}`]],
    ),
  ),
  'bin, then restore': [`published: bin ${MADE}`, `published: restore ${MADE}`],
  'unpublish, then publish': [`published: unpublish ${MADE}`, `published: publish ${MADE}`],
  'what it is in moved': ['published: move Item'],
  'what it is in binned': ['published: bin Item'],
  'the publish undone': ['published: undo step 5'],
  'changed in a workspace': [`another: change ${MADE}`],
}

describe(`pages put up until a time (${dialectUnderTest}, story 1117)`, () => {
  const holds = (name: string, tree: SequenceTree, steps: readonly string[], once = false) =>
    test(name, async () => {
      const sequence = { tree, steps: fromWords(steps), until: true, once }
      const { steps: did, faults } = await played(sequence)
      const left = settled(`until: ${name}`, faults)
      expect(left.length === 0 ? '' : [...did, ...left].join('\n')).toBe('')
      expect(did.join('\n')).toMatch(/the time to unpublish comes: [1-9]\d* put up/)
    })
  for (const [name, steps] of Object.entries(BETWEEN)) holds(name, 'pages', [...PUT_UP, ...steps])
  holds('a change with no workspace', 'pages', PUT_UP, true)
  holds('one language of a page', 'mixed', MIXED)
})
