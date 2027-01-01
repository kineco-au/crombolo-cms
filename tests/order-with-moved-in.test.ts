/** Story 1301: an order with what a workspace moves there, and two at one number at a publish, by cases. */
import { describe, expect, test } from 'bun:test'
import { givingWay } from '@crombolo/data'
import { type Below, orderWithMovedIn } from '../packages/data/src/order-with-moved-in.ts'

/** `A0 B1> C->`: each by name with its number, `>` where the workspace moves it there, `-` for none. */
const below = (says: string): Below[] =>
  says.split(' ').map((one) => ({
    key: one[0] as string,
    moved: one.endsWith('>'),
    at: one[1] === '-' ? null : Number.parseInt(one.slice(1), 10),
  }))

describe('an order with what the workspace moves there', () => {
  for (const [title, says, named, order] of [
    ['named, it goes where it is put', 'A0 B1> C2 D3', 'DCBA', 'DCBA'],
    ['named first', 'A0 B1> C2 D3', 'BDCA', 'BDCA'],
    ['named, one that was to go last', 'A0 C1 B->', 'BCA', 'BCA'],
    ['not named, it goes after the one it follows', 'A0 B1> C2 D3', 'DCA', 'DCAB'],
    ['not named and first, it stays first', 'B0> A1 C2', 'CA', 'BCA'],
    ['not named and last, the publish still puts it last', 'A0 C1 B->', 'CA', 'CA'],
    ['two not named keep to one another', 'A0 B1> C2> D3', 'DA', 'DABC'],
    ['one named of two', 'A0 B1> C2> D3', 'CDA', 'CDAB'],
    ['one it moves away is ordered while it is listed', 'A0 B1> C2', 'CXA', 'CXAB'],
    ['only some named, the rest keep their numbers', 'A0 B1> C2 D3', 'C', 'CABD'],
  ] as const)
    test(title, () => {
      const order_ = orderWithMovedIn(
        below(says),
        new Map([...named].map((name, at) => [name, at])),
      )
      expect(order_.map(({ key }) => key).join('')).toBe(order)
      expect(order_.map(({ sortOrder }) => sortOrder)).toEqual(order_.map((_, n) => n))
    })
})

describe('each has a number of its own at a publish', () => {
  for (const [title, items, given, order] of [
    ['none shared, nothing is done', 'A0 B1 C2', 'B1', undefined],
    ['one of Main’s at a number given comes after it', 'A1 B1 C2', 'B1', 'B1 A2 C3'],
    ['two given one number, in the order they are listed', 'A0 B1 C1 D2', 'B1 C1', 'A0 B1 C2 D3'],
    ['with Main’s after a gap left alone', 'A0 B1 C1 D5', 'B1 C1', 'A0 B1 C2 D5'],
    ['three given one number', 'A3 B3 C3', 'A3 B3 C3', 'A3 B4 C5'],
    ['two given one that one of Main’s has too', 'A1 B1 C1', 'B1 C1', 'B1 C2 A3'],
  ] as const)
    test(title, () => {
      const read = (says: string) =>
        says.split(' ').map((one) => ({ key: one[0] as string, sortOrder: Number(one.slice(1)) }))
      const at = new Map(read(given).map(({ key, sortOrder }) => [key.toLowerCase(), sortOrder]))
      const done = givingWay(
        read(items).map((item) => ({ ...item, key: item.key.toLowerCase() })),
        at,
      )
      expect(
        done?.map(({ item, sortOrder }) => `${item.key.toUpperCase()}${sortOrder}`).join(' '),
      ).toBe(order)
    })
})
