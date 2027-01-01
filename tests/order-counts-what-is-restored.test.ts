/** Story 1301: an order made in a workspace is of what the workspace restores and moves there too. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository } from '@crombolo/data'
import { damage } from './support/damage.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  closed,
  EVERY_KIND,
  KINDS,
  type Kind,
  keyOf,
  type Letters,
  letters,
  staged,
  type Taken,
  taken,
} from './support/letters.ts'
import { WORKSPACES } from './support/workspace-operations.ts'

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

describe(`the back office’s own request (${dialectUnderTest}, story 1301)`, () => {
  for (const kind of KINDS)
    test(`${kind}: an order that names what is restored is taken`, async () => {
      const { to, workspace } = await restoring(kind, 'ABCD')
      const sorting = [...'DCBA'].map((name, sortOrder) => ({ id: keyOf(name), sortOrder }))
      await to.site.ok('POST', `${WORKSPACES}/${workspace}/editable`, {})
      await to.site.ok('PUT', `/${kind}/sort`, { parent: null, sorting }, workspace)
      await to.site.publishing(workspace)
      expect(await to.order()).toBe('DCBA')
      await apart(to, kind)
    })

  test('one still in the bin there is refused', async () => {
    const to = await letters('document')
    await to.binned()
    const workspace = await to.site.opened()
    expect(await to.sorting(workspace, 'DCBA')).toBe('notFound')
  })
})

describe(`two a workspace gives one number (${dialectUnderTest}, story 1301)`, () => {
  for (const kind of EVERY_KIND)
    test(`${kind}: given before this, each has its own once published`, async () => {
      const { to, workspace } = await restoring(kind, 'ABCD')
      const idOf = async (name: string) =>
        (await new DocumentRepository(to.site.db).nodes.byKey(keyOf(name)))?.id
      const work = `(SELECT id FROM workspace WHERE key = '${workspace}')`
      for (const [name, at] of [
        ['D', 0],
        ['C', 1],
        ['A', 2],
      ] as const)
        await damage(
          to.site.db,
          `INSERT INTO workspace_pending (workspace_id, node_id, kind, sort_order, recorded_at) VALUES (${work}, ${await idOf(name)}, 'sort', ${at}, '2026-01-01T00:00:00.000Z')`,
        )
      await to.site.publishing(workspace)
      expect(await to.order()).toBe('DBCA')
      await apart(to, kind)
    })

  for (const kind of EVERY_KIND)
    test(`${kind}: one made and put in order there, that Main then has too`, async () => {
      const to = await letters(kind)
      const workspace = await to.site.opened()
      await to.make('X', workspace)
      expect(await to.sorting(workspace, 'DXCBA')).toBe('sorted')
      await to.make('X')
      await to.site.publishing(workspace)
      expect(await to.order()).toBe('DXCBA')
      await apart(to, kind)
    })
})
