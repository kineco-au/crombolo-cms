/** Which types visitors' entries are over (story 1240), and how many are said (story 1244). */
import { expect, test } from 'bun:test'
import { entriesWords, formKeysOver } from '../packages/server/src/types-with-entries.ts'

const KEY = '9c4a7d1e-0001-4b2a-9f31-6d8e2c5a7b92'
const booking = { alias: 'booking', key: KEY }
const forms = [
  { alias: 'bookTable', key: 'book-key', type: { alias: 'Booking' } },
  { alias: 'contact', type: { alias: 'message' } },
]

test.each([
  ['sent with a form over it', 'book-key', true],
  ['stored over it with no form', KEY, true],
  ['stored over it under a name of its own', `${KEY}.${'a'.repeat(24)}`, true],
  ['sent with a form over another type', 'contact', false],
  ['of a form since deleted', 'gone', false],
])('an entry %s', (_, formKey, over) => {
  expect(formKeysOver([booking], [{ formKey }], forms)).toEqual(over ? [formKey] : [])
})

test('one over a type composed of it counts, and no entry or no such type is none', () => {
  const composed = [booking, { alias: 'message', key: 'other' }]
  expect(formKeysOver(composed, [{ formKey: 'contact' }], forms)).toEqual(['contact'])
  expect(formKeysOver([booking], [], forms)).toEqual([])
  expect(formKeysOver([], [{ formKey: KEY }], forms)).toEqual([])
})

test.each([
  [0, 'field', 'No entries have an answer to it'],
  [1, 'field', '1 entry has an answer to it'],
  [3, 'field', '3 entries have an answer to it'],
  [1, 'type', '1 entry was sent with it'],
  [3, 'type', '3 entries were sent with it'],
] as const)('%i of a %s', (n, of, words) => {
  expect(entriesWords(n, of)).toBe(words)
})
