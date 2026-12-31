/** Story 1298: the numbers what a workspace restores and those beside it are given, by cases. */
import { expect, test } from 'bun:test'
import { numbersAround, type Stands } from '../packages/server/src/place-restored.ts'

/** `D0* B-* C1`: each by name with its number, `*` where the workspace gives it, `-` for none. */
const standing = (says: string): Stands[] =>
  says.split(' ').map((one) => ({
    key: one[0] as string,
    given: one.endsWith('*'),
    at: one[1] === '-' ? null : Number.parseInt(one.slice(1), 10),
  }))

for (const [title, wanted, numbers, taken] of [
  ['where one was taken out, the rest stay', 'A0 B-* C2 D3', 'B1'],
  ['first', 'B-* A0 C1', 'B0'],
  ['before one of Main’s at that number, which makes way', 'A0 B-* C1 D2', 'B1'],
  ['last, it is put there by the publish', 'A0 C1 B-*', ''],
  ['before those an order gives numbers', 'D0* B-* C1* A2*', 'B1 C2 A3'],
  ['only those in the way of it get another', 'D0* B-* C1* A5*', 'B1 C2'],
  ['between two restored before it', 'A0 B1* C-* D2* E5', 'C2 D3'],
  ['Main’s left behind by one that moved on is given its place too', 'A0 B-* C1* D1', 'B1 C2 D3'],
  ['Main’s at the number of one given makes way for it', 'A0 B-* C1* D2', 'B1 C2'],
  ['before one that goes last', 'A0 B-* D-*', 'B1'],
  ['after one that went last, before another', 'A0 C-* B-* D3', 'C1 B2'],
  ['past a number given in the list beside it', 'A0 B-* C2', 'B3 C4', [1, 2]],
] as Array<[string, string, string, number[]?]>)
  test(title, () => {
    const restored = wanted.includes('B-') ? 'B' : 'C'
    const given = numbersAround(standing(wanted), restored, new Set(taken ?? []))
    expect(given.map(({ key, at }) => `${key}${at}`).join(' ')).toBe(numbers)
  })
