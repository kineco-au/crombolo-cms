/** Story 1071: an order given in a workspace says nothing of an item Main has moved elsewhere since. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

let s: OperationsSite
afterEach(async () => {
  try {
    await expectUndamaged(s.h)
  } finally {
    await s.close()
  }
})

describe(`put in order in a workspace, moved in Main (${dialectUnderTest}, story 1071)`, () => {
  for (const kind of ['document', 'media'] as const) {
    const site = async () => {
      s = await operationsSite()
      const [from, to] = [await s.make(kind, 'From'), await s.make(kind, 'To')]
      const keys = new Map<string, string>()
      for (const name of ['A', 'B', 'C']) keys.set(await s.make(kind, name, from), name)
      for (const name of ['X', 'Y', 'Z']) keys.set(await s.make(kind, name, to), name)
      const keyOf = (name: string) => [...keys].find(([, each]) => each === name)?.[0] as string
      const shown = async (parent: string) => {
        const { items } = await new DocumentRepository(s.db).ofKind(kind).children(parent, 0, 100)
        return items.map(({ key }) => keys.get(key)).join('')
      }
      const sorter = await s.opened('Sorter')
      const sorting = ['C', 'B', 'A'].map((name, sortOrder) => ({ id: keyOf(name), sortOrder }))
      await s.ok('PUT', `/${kind}/sort`, { parent: { id: from }, sorting }, sorter)
      const move = (name: string, target: string) =>
        s.ok('PUT', `/${kind}/${keyOf(name)}/move`, { target: { id: target } })
      return { from, to, shown, sorter, move }
    }

    test(`${kind}: it stays where Main put it, and the rest are in the order given`, async () => {
      const { from, to, shown, sorter, move } = await site()
      await move('C', to)
      expect(await shown(to)).toBe('XYZC')
      await s.publishing(sorter, [])
      expect(await shown(to)).toBe('XYZC')
      expect(await shown(from)).toBe('BA')
    })

    test(`${kind}: moved there and back, it is in the order given`, async () => {
      const { from, to, shown, sorter, move } = await site()
      await move('C', to)
      await move('C', from)
      await s.publishing(sorter, [])
      expect(await shown(to)).toBe('XYZ')
      expect(await shown(from)).toBe('CBA')
    })
  }
})
