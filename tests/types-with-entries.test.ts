/** Story 1240: which types visitors' entries are over. */
import { expect, test } from 'bun:test'
import { entriesOver } from '../packages/server/src/types-with-entries.ts'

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
  expect(entriesOver([booking], [{ formKey }], forms)).toBe(over)
})

test('one over a type composed of it counts, and no entry or no such type is none', () => {
  const composed = [booking, { alias: 'message', key: 'other' }]
  expect(entriesOver(composed, [{ formKey: 'contact' }], forms)).toBe(true)
  expect(entriesOver([booking], [], forms)).toBe(false)
  expect(entriesOver([], [{ formKey: KEY }], forms)).toBe(false)
})
