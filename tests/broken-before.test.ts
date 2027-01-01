/** Story 1283: which problems of a site's components are a publish's own, and which were there before it. */
import { describe, expect, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management/domain'
import {
  brokenBefore,
  brokenBeforeWords,
  fixesCodeIn,
  heldBackTold,
  heldBackWords,
} from '../packages/server/src/broken-before.ts'

const on = (file: string, ...messages: string[]) => messages.map((message) => ({ file, message }))
const HELPERS = 'components/routes/helpers.ts'
const BOX = 'components/shared/box.tsx'

describe('what a publish breaks, beside what was broken (story 1283)', () => {
  const cases: Array<
    [
      name: string,
      before: ReturnType<typeof on>,
      after: ReturnType<typeof on>,
      written: string[],
      stops: string[],
    ]
  > = [
    ['nothing was broken: each problem is its own', [], on(HELPERS, 'bad'), [HELPERS], ['bad']],
    [
      'one it causes in a file it does not write',
      [],
      on(BOX, 'no such file'),
      [HELPERS],
      ['no such file'],
    ],
    [
      'one that was there, in a file it does not write',
      on(HELPERS, 'bad'),
      on(HELPERS, 'bad'),
      [BOX],
      [],
    ],
    [
      'the same one, in a file it writes',
      on(HELPERS, 'bad'),
      on(HELPERS, 'bad'),
      [HELPERS],
      ['bad'],
    ],
    [
      'one whose words changed, its file not written',
      on(HELPERS, 'bad'),
      on(HELPERS, 'worded anew'),
      [BOX],
      [],
    ],
    [
      'one more in a file that had one',
      on(HELPERS, 'bad'),
      on(HELPERS, 'bad', 'worse'),
      [BOX],
      ['worse'],
    ],
    [
      'one more, said before the one it had',
      on(HELPERS, 'bad'),
      on(HELPERS, 'worse', 'bad'),
      [BOX],
      ['worse'],
    ],
    ['one on another line', on(`${BOX}:3:1`, 'odd'), on(`${BOX}:4`, 'odd'), [HELPERS], []],
    [
      'one that a file had, and another has now',
      on(HELPERS, 'bad'),
      on(BOX, 'bad'),
      [HELPERS],
      ['bad'],
    ],
    [
      'the same twice, where it was there once',
      on(HELPERS, 'bad'),
      on(HELPERS, 'bad', 'bad'),
      [BOX],
      ['bad'],
    ],
  ]
  for (const [name, before, after, written, stops] of cases)
    test(name, () => {
      const said = brokenBefore(after, before, new Set(written))
      expect(said.stops.map((p) => p.message)).toEqual(stops)
      expect(said.stops.length + said.before.length).toBe(after.length)
    })

  test('each is said once with its file', () => {
    expect(brokenBeforeWords([])).toEqual([])
    expect(brokenBeforeWords(on(BOX, 'Syntax Error'))).toEqual([
      `${BOX} was broken before this was published: Syntax Error`,
    ])
  })

  const WARES = 'components/middleware/helpers.ts'
  for (const [name, file, code, middleware, held] of [
    ['code beside a broken route', HELPERS, [BOX], true, true],
    ['no code beside one', HELPERS, [], true, false],
    ['code beside a broken component', BOX, [HELPERS], true, false],
    ['code beside broken middleware', WARES, [BOX], true, true],
    ['code beside middleware the site does not run', WARES, [BOX], false, false],
  ] as const)
    test(`${name} is ${held ? 'held back' : 'taken'}`, () => {
      const said = heldBackWords(on(file, 'It is odd.'), [...code], middleware)
      expect(said).toEqual(
        held ? [`${file} is broken, so no code can be published until it's fixed: It is odd.`] : [],
      )
    })

  test('who can fix the file in what they publish', () => {
    const person = (...allowedSections: string[]) =>
      ({ isAdmin: false, allowedSections, permissions: [] }) as unknown as Principal
    const developer = person('Crombolo.Section.Code')
    expect(fixesCodeIn(developer, { changeOnly: false })).toBe(true)
    expect(fixesCodeIn(developer, { changeOnly: true })).toBe(false)
    expect(fixesCodeIn(developer, undefined)).toBe(false)
    expect(fixesCodeIn(person('Umb.Section.Settings'), { changeOnly: false })).toBe(false)
    // One that goes live by itself has nobody to tell.
    expect(fixesCodeIn(null, { changeOnly: false })).toBe(false)
  })

  test('only who can fix the file in the workspace is told to', () => {
    expect(heldBackTold(['It is broken.'], true)).toEqual([
      'It is broken. Fix it in this workspace, then publish.',
    ])
    expect(heldBackTold(['It is broken.'], false)).toEqual(['It is broken.'])
    expect(heldBackTold(undefined, true)).toEqual([])
  })
})
