/** Story 1265: the shape and order of a branch as a workspace has it, from what was read. */
import { describe, expect, test } from 'bun:test'
import { childrenByParent, inPlacedOrder } from '../packages/data/src/repositories/branch-here.ts'

const at = (...ids: number[]) => ({ id: ids.at(-1) as number, ids })

describe('what is below a page', () => {
  const cases: Array<[string, Array<ReturnType<typeof at>>, Record<number, number[]>]> = [
    ['nothing', [], {}],
    ['as Main has them', [at(1, 2), at(1, 2, 3), at(1, 4)], { 1: [2, 4], 2: [3] }],
    ['one moved elsewhere, and what is in it', [at(1, 2), at(9, 3), at(9, 3, 4)], { 1: [2] }],
    ['one moved in from elsewhere', [at(1, 2), at(1, 2, 8)], { 1: [2], 2: [8] }],
    ['one in what the workspace binned', [at(1, 2), at(3), at(3, 4)], { 1: [2] }],
    ['two moved into each other', [at(1, 2, 3, 2), at(1, 2, 3, 2, 3)], { 1: [2], 2: [3] }],
  ]
  for (const [name, rows, inside] of cases)
    test(name, () => {
      const found = [...childrenByParent(1, rows)].map(([id, items]) => [
        id,
        items.map((i) => i.id),
      ])
      expect(Object.fromEntries(found)).toEqual(inside)
    })
})

test('the order is what the workspace gave, and one moved there without a place goes last', () => {
  const row = (id: number, parentId: number, sortOrder: number) => ({ id, parentId, sortOrder })
  const items = [row(1, 7, 0), row(2, 7, 1), row(3, 8, 0), row(4, 7, 2)]
  const placed = [row(1, 7, 5), row(2, 7, 1)]
  expect(inPlacedOrder(items, placed, 7).map(({ id }) => id)).toEqual([2, 4, 1, 3])
})
