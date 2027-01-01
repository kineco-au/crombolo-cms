/** Story 1272: what somebody is told stops a publish, where it tells of what they may not open. */
import { describe, expect, test } from 'bun:test'
import { blockersTold, findingsTold, type TellingBlocker } from '@crombolo/content'
import { ofPage, Telling } from '../packages/content/src/blockers-told.ts'

const EMPTY = `"Secret": Required: 'Body' must have a value before publishing.`
const PLAIN = '“Secret” isn’t ready to be published. Ask someone who can open it to see why.'
const MOVED = '"Team": where it was moved to is no longer in Main. Move it somewhere else first.'
const of = (says: string, keys = ['secret'], workspace = 1): TellingBlocker => ({
  says,
  untold: PLAIN,
  keys,
  workspace,
})

const CASES: Array<[string, string[], TellingBlocker[], string[], string[]]> = [
  ['nothing is in its way', [], [], [], []],
  ['the page is open to them', [EMPTY], [of(EMPTY)], ['1|secret'], [EMPTY]],
  ['the page is closed to them', [EMPTY], [of(EMPTY)], [], [PLAIN]],
  ['what tells no more than a name stands', [MOVED, EMPTY], [of(EMPTY)], [], [MOVED, PLAIN]],
  ['two things of one page are said once', [EMPTY, 'b'], [of(EMPTY), of('b')], [], [PLAIN]],
  ['open in another workspace only', [EMPTY], [of(EMPTY)], ['2|secret'], [PLAIN]],
  ['one of two pages is open', [EMPTY, 'b'], [of(EMPTY), of('b', ['b'])], ['1|b'], [PLAIN, 'b']],
  ['it tells of two, and one is closed', [EMPTY], [of(EMPTY, ['a', 'b'])], ['1|a'], [PLAIN]],
  ['it tells of two, both open', [EMPTY], [of(EMPTY, ['a', 'b'])], ['1|a', '1|b'], [EMPTY]],
]

describe('what somebody is told stops a publish (story 1272)', () => {
  for (const [what, blockers, telling, open, told] of CASES)
    test(what, () =>
      expect(
        blockersTold(blockers, telling, (key, workspace) => open.includes(`${workspace}|${key}`)),
      ).toEqual(told),
    )

  test('a blocker is kept with its workspace’s words, and apart where it tells more', () => {
    const telling = new Telling()
    const words = (says: string) => `In "Then": ${says}`
    expect(telling.say({ says: MOVED }, 7, words)).toBe(`In "Then": ${MOVED}`)
    expect(telling.say({ says: EMPTY, tells: ofPage('secret', 'Secret') }, 7, words)).toBe(
      `In "Then": ${EMPTY}`,
    )
    expect(telling.all).toEqual([
      {
        says: `In "Then": ${EMPTY}`,
        untold: `In "Then": ${PLAIN}`,
        keys: ['secret'],
        workspace: 7,
      },
    ])
  })

  test('a finding says the same, and what was held back is in neither', () => {
    const finding = { id: 'one', says: EMPTY, tells: ofPage('secret', 'Secret') }
    expect(findingsTold([finding], () => true)).toEqual([{ id: 'one', says: EMPTY }])
    expect(findingsTold([finding], () => false)).toEqual([{ id: 'one', says: PLAIN }])
  })
})
