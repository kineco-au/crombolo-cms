/** Story 1279: what a change brings out of the recycle bin with an item, as it is packed. */
import { describe, expect, test } from 'bun:test'
import type { PagePlace, TransferChange } from '@crombolo/data'
import { broughtAlong, withAlong } from '../packages/server/src/change-brought-along.ts'

const key = (n: number) => `00000000-0000-4000-8000-00000000000${n}`
const row = (n: number, more: Partial<TransferChange> = {}): TransferChange => ({
  id: n,
  runId: key(9),
  nodeKey: key(n),
  kind: 'document',
  action: 'update',
  beforeEventId: 10 + n,
  beforePublishedEventId: null,
  eventId: 10 + n,
  ...more,
})
const place = (along: string[] | undefined, was = true, is = false) => ({
  before: { parentKey: null, published: false, trashed: was, along } as PagePlace,
  after: { parentKey: key(8), published: false, trashed: is } as PagePlace,
})

describe('what came out of the recycle bin with an item', () => {
  for (const [says, rows, places, came] of [
    ['each below it, in the order kept', [row(1)], [[1, place([key(2), key(3)])]], [2, 3]],
    ['not what has a row of its own', [row(1), row(2)], [[1, place([key(2), key(3)])]], [3]],
    ['nothing for one that only moved', [row(1)], [[1, place([key(2)], false)]], []],
    ['nothing for one in the bin still', [row(1)], [[1, place([key(2)], true, true)]], []],
    ['nothing where none is named', [row(1)], [[1, place(undefined)]], []],
    ['nothing with no place kept', [row(1)], [], []],
  ] as Array<[string, TransferChange[], Array<[number, ReturnType<typeof place>]>, number[]]>)
    test(says, () => {
      const found = broughtAlong(rows, new Map(places.map(([n, at]) => [key(n), at])))
      expect(found.map((one) => one.key)).toEqual(came.map(key))
      expect(found.every((one) => one.top === key(1) && one.kind === 'document')).toBe(true)
    })

  test('each goes straight after the item, with its version or none', () => {
    const came = [2, 3].map((n) => ({ key: key(n), kind: 'document', top: key(1) }))
    const rows = withAlong([row(1), row(4)], came, new Map([[key(2), 7]]))
    expect(rows.map((one) => [one.nodeKey, one.action, one.beforeEventId, one.eventId])).toEqual([
      [key(1), 'update', 11, 11],
      [key(2), 'unrecycle', 7, 7],
      [key(3), 'unrecycle', null, null],
      [key(4), 'update', 14, 14],
    ])
  })
})
