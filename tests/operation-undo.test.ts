/**
 * Story 1119: what is done between asking for an undo and publishing it. Until it is published the
 * site is as it was, and what was done since stands or is asked about.
 */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { fromWords, newIn, played } from './support/operation-sequences.ts'
import type { Tree } from './support/operation-site.ts'
import { LEAVE_UNDO, PUBLISH_UNDO } from './support/operation-undo.ts'
import { OPERATIONS, RESTORES } from './support/operations.ts'

setDefaultTimeout(60_000)

/** A page or media with others below it; in the Library an item, as a folder is undone at once. */
const ON: Record<
  Tree,
  readonly [name: string, kind: 'document' | 'media' | 'element', other: string]
> = {
  pages: ['Item', 'document', 'Above'],
  media: ['Item', 'media', 'Above'],
  library: ['Deep', 'element', 'Down'],
}
const PUBLISHED = 'published, undo step 2: published: done'

async function held(tree: Tree, steps: readonly string[]): Promise<string[]> {
  const sequence = { tree, steps: fromWords(steps) }
  const { steps: did, faults } = await played(sequence)
  const left = newIn(sequence, faults)
  expect(left.length === 0 ? '' : [...did, ...left].join('\n')).toBe('')
  return did
}

describe(`between asking for an undo and publishing it (${dialectUnderTest}, story 1119)`, () => {
  for (const [tree, [item, kind, other]] of Object.entries(ON) as Array<
    [Tree, (typeof ON)[Tree]]
  >) {
    const changed = [`one workspace: change ${item}`, 'one workspace: go live']
    const [ask, publish] = [`published: ${LEAVE_UNDO} step 2`, `published: ${PUBLISH_UNDO} step 2`]

    test(`${tree}: nothing`, async () => {
      const did = await held(tree, [...changed, ask, publish])
      expect(did).toContain('published, undo step 2: done, and waits')
      expect(did).toContain(PUBLISHED)
    })

    test(`${tree}: it is never published`, async () => {
      expect(await held(tree, [...changed, ask])).not.toContain(PUBLISHED)
    })

    test(`${tree}: another undo is asked for, and that is published first`, async () => {
      const did = await held(tree, [
        ...changed,
        `another: change ${other}`,
        'another: go live',
        ask,
        `published: ${LEAVE_UNDO} step 4`,
        `published: ${PUBLISH_UNDO} step 4`,
        publish,
      ])
      expect(did).toContain('published, undo step 4: published: done')
      expect(did).toContain(PUBLISHED)
    })

    for (const [name, { not }] of Object.entries(OPERATIONS))
      for (const [place, where] of [
        ['published', 'published'],
        ['another', 'a workspace'],
      ] as const) {
        if (name === 'undo' || name === 'import' || RESTORES.has(name)) continue
        if (not?.(kind, where, true)) continue
        test(`${tree}: ${name} in ${where}`, async () => {
          const live = place === 'published' ? [] : ['another: go live']
          await held(tree, [...changed, ask, `${place}: ${name} ${item}`, ...live, publish])
        })
      }
  }
})
