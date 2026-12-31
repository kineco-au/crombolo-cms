/** Story 1167: a field the client only covers where it is read only takes no typing either. */
import { describe, expect, test } from 'bun:test'
import { heldFromTyping } from '../packages/backoffice-host/plugin/covered-fields.js'

const property = (covered: boolean) => ({
  localName: 'umb-property',
  shadowRoot: { querySelector: (of: string) => (covered && of === '#overlay' ? {} : null) },
})
const field = { localName: 'input' }
const event = (type: string, more: Record<string, unknown> = {}, covered = true) => ({
  type,
  composedPath: () => [field, property(covered), { localName: 'body' }],
  ...more,
})

describe('a covered field (story 1167)', () => {
  test('takes no text, key, paste or drop', () => {
    for (const type of ['beforeinput', 'paste', 'cut', 'drop'])
      expect([type, heldFromTyping(event(type))]).toEqual([type, true])
    for (const key of ['a', '1', 'Enter', ' ', 'ArrowUp', 'Backspace', 'Delete'])
      for (const type of ['keydown', 'keyup'])
        expect([type, key, heldFromTyping(event(type, { key }))]).toEqual([type, key, true])
  })

  test('is still passed by, and its text copied', () => {
    for (const more of [
      { key: 'Tab' },
      { key: 'Tab', shiftKey: true },
      { key: 'Escape' },
      { key: 'c', ctrlKey: true },
      { key: 'a', metaKey: true },
      { key: 'F5' },
    ])
      expect([more, heldFromTyping(event('keydown', more))]).toEqual([more, false])
    for (const key of ['v', 'x', 'z'])
      expect(heldFromTyping(event('keydown', { key, metaKey: true }))).toBe(true)
  })

  test('is the only one held', () => {
    expect(heldFromTyping(event('keydown', { key: 'a' }, false))).toBe(false)
    expect(heldFromTyping({ type: 'keydown', key: 'a', composedPath: () => [field] })).toBe(false)
  })
})
