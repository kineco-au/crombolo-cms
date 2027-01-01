/** Story 1164: a deletion waiting in a workspace, taken back by a later change staged there, leaves the item in its place. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import {
  closed,
  EVERY_KIND,
  KINDS,
  type Letters,
  letters,
  type Taken,
  taken,
} from './support/letters.ts'

setDefaultTimeout(60_000)
afterEach(closed)

describe(`a deletion taken back by a change staged after it (${dialectUnderTest}, story 1164)`, () => {
  for (const [kind, between] of KINDS.flatMap((kind) => [
    [kind, ''] as const,
    [kind, ', the others put in order between'] as const,
  ]))
    test(`${kind}${between}: it is where it is on the site the changes are from`, async () => {
      const from = await letters(kind)
      const changes = [await from.binned()]
      if (between) changes.push(await from.inOrder('DCA'))
      changes.push(await from.restored())
      const should = await from.order()
      expect([...should].sort().join('')).toBe('ABCD')
      await closed()
      expect(await taken(await letters(kind), changes)).toBe(should)
    })
})

describe(`what is placed after an order staged in the same workspace (${dialectUnderTest}, story 1164)`, () => {
  for (const kind of KINDS) {
    test(`${kind}: one restored that is in the recycle bin there`, async () => {
      const from = await letters(kind)
      const deletion = await from.binned()
      const changes = [await from.inOrder('DCA'), await from.restored()]
      const should = await from.order()
      await closed()
      const to = await letters(kind)
      expect(await taken(to, [deletion])).toBe('ACD')
      expect(await taken(to, changes)).toBe(should)
    })

    test(`${kind}: one made`, async () => {
      const from = await letters(kind)
      const changes = [await from.inOrder('DCAB'), await from.made()]
      expect(await from.order()).toBe('DCABX')
      await closed()
      expect(await taken(await letters(kind), changes)).toBe('DCABX')
    })

    test(`${kind}: another order`, async () => {
      const from = await letters(kind)
      const changes = [await from.inOrder('DCBA'), await from.inOrder('DCAB')]
      await closed()
      expect(await taken(await letters(kind), changes)).toBe('DCAB')
    })
  }
})

/** Each is deleted on both sites first; then what one does is staged in one workspace of the other. */
const TOGETHER: ReadonlyArray<
  readonly [says: string, gone: string, does: (from: Letters) => Promise<Taken[]>]
> = [
  [
    'restored after an order',
    'B',
    async (from) => [await from.inOrder('DCA'), await from.restored()],
  ],
  [
    'restored before an order',
    'B',
    async (from) => [await from.restored(), await from.inOrder('DCBA')],
  ],
  ['two restored', 'BC', async (from) => [await from.restored('B'), await from.restored('C')]],
  [
    'two restored, the later first',
    'BC',
    async (from) => [await from.restored('C'), await from.restored('B')],
  ],
  [
    'the last two restored',
    'CD',
    async (from) => [await from.restored('D'), await from.restored('C')],
  ],
  [
    'restored, and one made after an order',
    'B',
    async (from) => [await from.inOrder('DCA'), await from.restored(), await from.made()],
  ],
]

describe(`what is restored beside other work staged in the workspace (${dialectUnderTest}, story 1298)`, () => {
  for (const kind of EVERY_KIND)
    for (const [says, gone, does] of TOGETHER)
      for (const names of ['ABCD', 'ACBD'])
        test(`${kind}: ${says}, made ${names} there`, async () => {
          const from = await letters(kind)
          const deletions: Taken[] = []
          for (const name of gone) deletions.push(await from.binned(name))
          const changes = await does(from)
          const should = await from.order()
          await closed()
          const to = await letters(kind, names)
          await taken(to, deletions)
          expect(await taken(to, changes)).toBe(should)
        })
})
