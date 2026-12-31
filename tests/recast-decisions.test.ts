import { describe, expect, test } from 'bun:test'
import {
  type RowRead,
  rowWritten,
  takesMains,
} from '../packages/data/src/repositories/recast-decisions.ts'

describe('what a change of editor does with a stored value (story 1142)', () => {
  const row = (becomes: RowRead['becomes'], ...is: Array<'shown' | 'emptied' | 'follows'>) => ({
    becomes,
    shown: is.includes('shown'),
    emptied: is.includes('emptied'),
    follows: is.includes('follows'),
  })
  for (const [read, written] of [
    [row('a value', 'shown'), 'in place'],
    [row('a value'), 'in place'],
    [row('a value', 'shown', 'follows'), 'again'],
    [row('nothing', 'shown'), 'left'],
    [row('nothing', 'follows'), 'again'],
    [row('lost', 'shown'), 'left'],
    [row('lost', 'shown', 'emptied'), 'emptied'],
    [row('lost', 'shown', 'emptied', 'follows'), 'emptied'],
    [row('lost', 'emptied'), 'left'],
    [row('lost', 'emptied', 'follows'), 'as it was'],
  ] as const)
    test(`${JSON.stringify(read)}: ${written}`, () => expect(rowWritten(read)).toBe(written))

  const text = { editor: 'Umbraco.TextBox', storage: 'Nvarchar' } as const
  for (const [name, own, takes] of [
    ['no copy of it', undefined, true],
    ['one kept as Main’s was', text, true],
    ['one with another editor', { ...text, editor: 'Umbraco.EmailAddress' }, false],
    ['one stored another way', { ...text, storage: 'Ntext' }, false],
  ] as const)
    test(`a workspace with ${name}: ${takes}`, () => expect(takesMains(text, own)).toBe(takes))
})
