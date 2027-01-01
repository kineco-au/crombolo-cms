/** Story 1282: what a save uses that the site holding the members lacks, and how it is said. */
import { describe, expect, test } from 'bun:test'
import {
  fieldsFilled,
  fieldsLackingAt,
  lackingFor,
  lackingLines,
  offeredHere,
  valuesFor,
} from '../packages/server/src/member-types-held.ts'

const [CUSTOMER, CLUB] = [
  '11111111-1111-4111-8111-111111111111',
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
]
const there = [{ key: CUSTOMER, properties: ['nickname'] }]
const customer = {
  key: CUSTOMER,
  name: 'Customer',
  fields: new Map([
    ['nickname', 'Nickname'],
    ['shelfMark', 'Shelf mark'],
    ['row', 'Row'],
  ]),
}
const club = { key: CLUB, name: 'Shelf club', fields: new Map() }
const value = (alias: string, given: unknown) => ({
  alias,
  culture: null,
  segment: null,
  value: given,
})

describe('what the site holding the members lacks', () => {
  for (const [what, type, filled, expected] of [
    ['nothing', CUSTOMER, ['nickname'], undefined],
    ['nothing, its key cased otherwise', CUSTOMER.toUpperCase(), [], undefined],
    ['a field', CUSTOMER, ['nickname', 'shelfMark'], { fields: ['shelfMark'] }],
    ['the type', CLUB, ['nickname'], { type: true }],
  ] as const)
    test(what, () => {
      expect(lackingFor(there, type, filled)).toEqual(expected as never)
    })

  test('a field left empty is not one filled in, and is not sent there', () => {
    const values = [
      value('nickname', 'Ada'),
      value('shelfMark', null),
      value('row', ''),
      value('ticked', false),
    ]
    expect(fieldsFilled(values)).toEqual(['nickname', 'ticked'])
    expect(valuesFor(there, CUSTOMER, values)).toEqual([value('nickname', 'Ada')])
    expect(valuesFor(there, CLUB, values)).toEqual(values)
  })

  test('only its types are offered, and what it lacks is said in the Members section', () => {
    expect(offeredHere([customer, club], there)).toEqual([customer])
    expect(lackingLines('https://live.example', [club, customer], there)).toEqual([
      `"Shelf club" isn't at https://live.example yet, so nobody can be added with it.`,
      `The fields "Shelf mark" and "Row" of "Customer" aren't at https://live.example yet, so they can't be filled in.`,
    ])
    expect(lackingLines('https://live.example', [], there)).toEqual([])
  })

  test('several fields are refused together', () => {
    expect(fieldsLackingAt('https://live.example', customer, ['shelfMark', 'row'])).toBe(
      `"Shelf mark" and "Row" can't be filled in yet: https://live.example, where members are kept, doesn't have those fields on "Customer". Add them there first, or leave them empty.`,
    )
  })
})
