/** Story 1301: an order made in a workspace is of what the workspace restores and moves there too. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import {
  closed,
  EVERY_KIND,
  type Kind,
  type Letters,
  letters,
  staged,
  type Taken,
  taken,
} from './support/letters.ts'

setDefaultTimeout(60_000)
afterEach(closed)

/** No two at the top of a tree at one number. */
async function apart(to: Letters, kind: Kind) {
  const { items } = await new DocumentRepository(to.site.db).ofKind(kind).children(null, 0, 100)
  const numbers = items.map(({ sortOrder }) => sortOrder)
  expect(new Set(numbers).size, numbers.join()).toBe(numbers.length)
}

/** A second site with B in its bin, and a workspace that restores it, taken from the first. */
async function restoring(kind: Kind, names: string) {
  const from = await letters(kind)
  const [deletion, restore] = [await from.binned(), await from.restored()]
  await closed()
  const to = await letters(kind, names)
  await taken(to, [deletion])
  return { to, workspace: await staged(to, [restore]) }
}

describe(`an order by hand beside a staged restore (${dialectUnderTest}, story 1301)`, () => {
  for (const kind of EVERY_KIND)
    for (const names of ['ABCD', 'ACBD'])
      for (const [says, order, should] of [
        ['one that names it', 'DCBA', 'DCBA'],
        ['one that puts it first', 'BDCA', 'BDCA'],
        ['one that puts it last', 'ACDB', 'ACDB'],
        ['one that doesn’t name it keeps it after the one it follows', 'DCA', 'DCAB'],
      ] as const)
        test(`${kind}: ${says}, made ${names}`, async () => {
          const { to, workspace } = await restoring(kind, names)
          expect(await to.sorting(workspace, order)).toBe('sorted')
          await to.site.publishing(workspace)
          expect(await to.order()).toBe(should)
          await apart(to, kind)
        })
})

type Does = (from: Letters) => Promise<Taken[]>

describe(`one a taken change moves in from elsewhere (${dialectUnderTest}, story 1301)`, () => {
  for (const kind of EVERY_KIND) {
    const both = async (does: Does) => {
      const from = await letters(kind)
      await from.elsewhere()
      const changes = await does(from)
      const should = await from.order()
      await closed()
      const to = await letters(kind)
      await to.elsewhere()
      return { to, should, workspace: await staged(to, changes) }
    }
    const ways: ReadonlyArray<readonly [string, Does]> = [
      ['by itself', async (from) => [await from.movedIn()]],
      ['before an order', async (from) => [await from.movedIn(), await from.inOrder('DXCBA')]],
      ['after an order', async (from) => [await from.inOrder('DCBA'), await from.movedIn()]],
    ]
    for (const [says, does] of ways)
      test(`${kind}: ${says}`, async () => {
        const { to, should, workspace } = await both(does)
        await to.site.publishing(workspace)
        expect(await to.order()).toBe(should)
        await apart(to, kind)
      })

    test(`${kind}: an order by hand names it`, async () => {
      const { to, workspace } = await both(async (from) => [await from.movedIn()])
      expect(await to.sorting(workspace, 'DXCBA')).toBe('sorted')
      await to.site.publishing(workspace)
      expect(await to.order()).toBe('DXCBA')
      await apart(to, kind)
    })
  }
})
