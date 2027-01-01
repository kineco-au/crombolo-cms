/** Story 1300: a switch's presses are sent one at a time, and it ends as it was pressed last. */
import { expect, test } from 'bun:test'
import { SwitchPresses } from '../packages/backoffice-host/plugin/switch-presses.js'

/** A site whose answers wait until `answer()`; `refuses` those it does not take. */
function site(refuses: (key: string, on: boolean) => boolean = () => false) {
  const is = new Map<string, boolean>()
  const sent: string[] = []
  const waiting: Array<() => void> = []
  let drawn = 0
  const presses = new SwitchPresses(
    async (key: string, on: boolean) => {
      sent.push(`${key} ${on ? 'on' : 'off'}`)
      await new Promise<void>((done) => waiting.push(done))
      if (!refuses(key, on)) is.set(key, on)
    },
    () => drawn++,
  )
  return {
    presses,
    sent,
    is,
    drawn: () => drawn,
    answer: async () => {
      waiting.shift()?.()
      await Bun.sleep(1)
    },
  }
}

test('one press is sent once, and shown as pressed until it is answered', async () => {
  const s = site()
  s.presses.press('a', false)
  expect(s.presses.shown('a', true)).toBe(false)
  expect(s.presses.shown('b', true)).toBe(true)
  await s.answer()
  expect(s.sent).toEqual(['a off'])
  expect(s.presses.shown('a', true)).toBe(true)
  expect(s.drawn()).toBe(1)
})

test('pressed again while it waits, the last press is sent after', async () => {
  const s = site()
  s.presses.press('a', false)
  s.presses.press('a', true)
  expect(s.presses.shown('a', false)).toBe(true)
  await s.answer()
  await s.answer()
  expect(s.sent).toEqual(['a off', 'a on'])
  expect(s.is.get('a')).toBe(true)
})

test('pressed back to what is being sent, nothing more is sent', async () => {
  const s = site()
  for (const on of [false, true, false]) s.presses.press('a', on)
  await s.answer()
  expect(s.sent).toEqual(['a off'])
  expect(s.is.get('a')).toBe(false)
})

test('another switch waits its turn', async () => {
  const s = site()
  s.presses.press('a', false)
  s.presses.press('b', false)
  expect(s.sent).toEqual(['a off'])
  await s.answer()
  expect(s.presses.shown('b', true)).toBe(false)
  await s.answer()
  expect(s.sent).toEqual(['a off', 'b off'])
})

test('one refused is shown as the site has it, and the next press is sent', async () => {
  const s = site((key) => key === 'a')
  s.presses.press('a', false)
  await s.answer()
  expect(s.presses.shown('a', true)).toBe(true)
  s.presses.press('b', false)
  await s.answer()
  expect(s.is.get('b')).toBe(false)
})
