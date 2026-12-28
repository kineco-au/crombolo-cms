/** Story 1012: what a workspace makes, copies or moves stands last there, and once it is live. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

type Kind = 'document' | 'media'
let s: OperationsSite

const order = async (kind: Kind, parent: string | null, workspace?: string) =>
  (
    await s.read<{ items: Array<{ id: string }> }>(
      `/tree/${kind}/${parent ? `children?parentId=${parent}&` : 'root?'}skip=0&take=500`,
      workspace,
    )
  ).items.map((i) => i.id)
const sort = (kind: Kind, parent: string, keys: readonly string[], workspace?: string) =>
  s.ok(
    'PUT',
    `/${kind}/sort`,
    { parent: { id: parent }, sorting: keys.map((id, sortOrder) => ({ id, sortOrder })) },
    workspace,
  )
/** A parent of Main's with three below it. */
async function family(kind: Kind) {
  const parent = await s.make(kind, s.fresh('Parent'))
  const has: string[] = []
  for (const name of ['A', 'B', 'C']) has.push(await s.make(kind, s.fresh(name), parent))
  return { parent, has: has as [string, string, string] }
}
/** What the release before gave everything a workspace made. */
const placedFirst = async (key: string) => {
  const node = await new NodeRepository(s.db).byKey(key)
  await s.db.q
    .updateTable('node')
    .set({ sort_order: 0 })
    .where('id', '=', node?.id as number)
    .execute()
}

describe(`what is made in a workspace goes last (${dialectUnderTest}, story 1012)`, () => {
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  for (const kind of ['document', 'media'] as const) {
    test(`${kind}: made there, it is last there and in Main`, async () => {
      const { parent, has } = await family(kind)
      const here = await s.opened()
      const one = await s.make(kind, s.fresh('One'), parent, here)
      const two = await s.make(kind, s.fresh('Two'), parent, here)
      expect(await order(kind, parent, here)).toEqual([...has, one, two])
      expect(await order(kind, parent)).toEqual(has)
      await s.publishing(here)
      expect(await order(kind, parent)).toEqual([...has, one, two])
    })

    test(`${kind}: made at the top level, it is last there too`, async () => {
      await family(kind)
      const has = await order(kind, null)
      const here = await s.opened()
      const one = await s.make(kind, s.fresh('One'), null, here)
      expect(await order(kind, null, here)).toEqual([...has, one])
      await s.publishing(here)
      expect(await order(kind, null)).toEqual([...has, one])
    })

    test(`${kind}: one made there and moved is last where it goes`, async () => {
      const { parent, has } = await family(kind)
      const other = await family(kind)
      const here = await s.opened()
      const one = await s.make(kind, s.fresh('One'), other.parent, here)
      await s.ok('PUT', `/${kind}/${one}/move`, { target: { id: parent } }, here)
      expect(await order(kind, parent, here)).toEqual([...has, one])
      await s.publishing(here)
      expect(await order(kind, parent)).toEqual([...has, one])
    })

    test(`${kind}: an order chosen there is kept, and what comes after it is last`, async () => {
      const { parent, has } = await family(kind)
      const [a, b, c] = has
      const here = await s.opened()
      const one = await s.make(kind, s.fresh('One'), parent, here)
      await sort(kind, parent, [c, one, a, b], here)
      const two = await s.make(kind, s.fresh('Two'), parent, here)
      // Main has one more since, which the workspace's order says nothing of.
      const since = await s.make(kind, s.fresh('Since'), parent)
      await s.publishing(here)
      const now = await order(kind, parent)
      expect(now.filter((key) => key !== since)).toEqual([c, one, a, b, two])
      expect(now.at(-1)).toBe(two)
    })

    test(`${kind}: one to be moved away takes no part in an order given where it was`, async () => {
      const [from, to] = [await family(kind), await family(kind)]
      const [a, b, c] = from.has
      const here = await s.opened()
      await s.ok('PUT', `/${kind}/${a}/move`, { target: { id: to.parent } }, here)
      const one = await s.make(kind, s.fresh('One'), from.parent, here)
      await sort(kind, from.parent, [one, b], here)
      await s.publishing(here)
      expect(await order(kind, to.parent)).toEqual([...to.has, a])
      expect(new Set(await order(kind, from.parent))).toEqual(new Set([one, b, c]))
    })

    test(`${kind}: one given a place by itself stands there, after the one that has it`, async () => {
      const { parent, has } = await family(kind)
      const [a, b, c] = has
      const here = await s.opened()
      const one = await s.make(kind, s.fresh('One'), parent, here)
      await s.ok(
        'PUT',
        `/${kind}/sort`,
        { parent: { id: parent }, sorting: [{ id: one, sortOrder: 1 }] },
        here,
      )
      await s.publishing(here)
      expect(await order(kind, parent)).toEqual([a, b, one, c])
    })

    test(`${kind}: two workspaces that each add one publish in either order`, async () => {
      for (const last of [0, 1]) {
        const { parent, has } = await family(kind)
        const spaces = [await s.opened(), await s.opened()] as const
        const made: string[] = []
        for (const here of spaces) made.push(await s.make(kind, s.fresh('One'), parent, here))
        const [first, then] = [1 - last, last] as [0 | 1, 0 | 1]
        await s.publishing(spaces[first])
        expect(await order(kind, parent)).toEqual([...has, made[first] as string])
        await s.publishing(spaces[then])
        expect(await order(kind, parent)).toEqual([
          ...has,
          made[first] as string,
          made[then] as string,
        ])
      }
    })

    test(`${kind}: made before this release, it goes last when it is published`, async () => {
      const { parent, has } = await family(kind)
      const here = await s.opened()
      const one = await s.make(kind, s.fresh('One'), parent, here)
      await placedFirst(one)
      await s.publishing(here)
      expect(await order(kind, parent)).toEqual([...has, one])
    })

    test(`${kind}: made before this release after a sort, it goes last too`, async () => {
      const { parent, has } = await family(kind)
      const [a, b, c] = has
      const here = await s.opened()
      await sort(kind, parent, [c, b, a], here)
      const one = await s.make(kind, s.fresh('One'), parent, here)
      await placedFirst(one)
      await s.publishing(here)
      expect(await order(kind, parent)).toEqual([c, b, a, one])
    })
  }

  test('a copy made there is last where it goes', async () => {
    const { parent, has } = await family('document')
    const { has: from } = await family('document')
    const here = await s.opened()
    const copy = s.keyOf(
      await s.ok(
        'POST',
        `/document/${from[0]}/copy`,
        { target: { id: parent }, relateToOriginal: false, includeDescendants: true },
        here,
      ),
    )
    expect(await order('document', parent, here)).toEqual([...has, copy])
    await s.publishing(here)
    expect(await order('document', parent)).toEqual([...has, copy])
  })

  test('a Library item made there is after those beside it', async () => {
    const folder = crypto.randomUUID()
    await s.ok('POST', '/element/folder', { id: folder, name: s.fresh('Folder'), parent: null })
    const has = [await s.make('element', s.fresh('A'), folder)]
    const here = await s.opened()
    has.push(await s.make('element', s.fresh('B'), folder, here))
    await s.publishing(here)
    const nodes = new NodeRepository(s.db)
    const places = (await nodes.byKeys(has)).map((n) => [n.key, n.sortOrder] as const)
    const at = new Map(places)
    expect(at.get(has[1] as string)).toBeGreaterThan(at.get(has[0] as string) as number)
  })
})
