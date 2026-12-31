/** Story 1146: which items share a place, the numbers that part them, and how it is said, by cases. */
import { describe, expect, test } from 'bun:test'
import {
  atOnePlace,
  numberedAfresh,
  type Standing,
  sharedPlaceSaid,
} from '../packages/data/src/repositories/shared-places.ts'

/** Items by id, each at the number given. */
const items = (...at: number[]): Standing[] =>
  at.map((number, id) => ({
    id,
    key: `${id}`,
    name: `${id}`,
    objectType: '',
    parentId: 1,
    at: number,
  }))
const ids = (all: readonly Standing[]) => all.map(({ id }) => id)

describe('items at one place', () => {
  for (const [title, at, shared, afresh] of [
    ['none', [], [], []],
    ['each its own, with gaps', [4, 0, 9], [], ['0 to 1', '2 to 2']],
    ['two at one', [0, 1, 1], [[1, 2]], ['2 to 2']],
    ['the first by id is shown first', [5, 5, 0], [[0, 1]], ['0 to 1', '1 to 2']],
    [
      'two places shared',
      [3, 1, 3, 1, 1],
      [
        [1, 3, 4],
        [0, 2],
      ],
      ['1 to 0', '4 to 2', '2 to 4'],
    ],
  ] as Array<[string, number[], number[][], string[]]>)
    test(title, () => {
      const all = items(...at)
      expect(atOnePlace(all).map(ids)).toEqual(shared)
      expect(
        numberedAfresh(all).map(({ item, sortOrder }) => `${item.id} to ${sortOrder}`),
      ).toEqual(afresh)
    })

  for (const [named, said] of [
    [['AB'], '"A" and "B" have the same place in the order, so any of them may come first.'],
    [['ABC'], '"A", "B" and "C" have the same'],
    [['ABCDE'], '"A", "B", "C" and 2 more have the same'],
    [['AB', 'CD'], 'may come first. The same goes for "C" and "D".'],
    [['AB', 'CD', 'EF', 'GH', 'IJ'], 'come first. The same goes for 4 more places.'],
  ] as Array<[string[], string]>)
    test(said, () => {
      const groups = named.map((names) => [...names].map((name) => ({ name })))
      expect(sharedPlaceSaid(groups)).toContain(said)
    })
})
