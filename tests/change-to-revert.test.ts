/** Story 1343: which change `crombolo revert` means by what it is given. */
import { expect, test } from 'bun:test'
import { changeToRevert } from '../packages/cli/src/support/change-commands.ts'

const published = [
  { id: 'a', name: 'Spring' },
  { id: 'b', name: 'My changes' },
  { id: 'c', name: 'My changes' },
  { id: 'd', name: null },
]
const open = [{ id: 'e', name: 'Revert of Spring' }]

test('the one published under that name, whatever its capitals', () => {
  expect(changeToRevert(published, open, ' spring ', 'here')).toBe('a')
})

test('one not published yet is found, for the site to say it is not', () => {
  expect(changeToRevert(published, open, 'Revert of Spring', 'here')).toBe('e')
  const both = [...published, { id: 'f', name: 'Revert of Spring' }]
  expect(changeToRevert(both, open, 'Revert of Spring', 'here')).toBe('f')
})

test('a name two have is refused, with their ids', () => {
  expect(() => changeToRevert(published, open, 'My changes', 'here')).toThrow(
    '2 changes are called "My changes".',
  )
})

test('a name none has is refused', () => {
  expect(() => changeToRevert(published, open, 'Summer', 'here')).toThrow(
    'There is no change "Summer" on here.',
  )
})
