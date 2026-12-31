/** Story 1222: a site file's media rules laid over the media access file, as a table of cases. */
import { describe, expect, test } from 'bun:test'
import type { BundleMediaAccess } from '@crombolo/transfer'
import { readKeyedLines } from '../packages/server/src/keyed-lines.ts'
import { withMediaAccessOf } from '../packages/server/src/settings-files.ts'

const KEY = '7a1c2e9e-4a3b-4c1d-9f10-0d6f1b2c3d4e'
const OTHER = '8b1c2e9e-4a3b-4c1d-9f10-0d6f1b2c3d4e'
const rule = (publicRead: boolean): NonNullable<BundleMediaAccess['rule']> => ({
  publicRead,
  groups: [],
  newRead: null,
  newWrite: null,
})
const over = (here: string | null, mediaAccess?: BundleMediaAccess, key = KEY) =>
  withMediaAccessOf(here, [{ key, ...(mediaAccess ? { mediaAccess } : {}) }])
const shown = (text: string | null) =>
  [...readKeyedLines(text).values()].map((line) =>
    line.key.startsWith('rule:')
      ? `${line.key.slice(5, 7)} public=${line.publicRead}`
      : `${line.key.slice(5, 7)} ${line.read}/${line.write}`,
  )
const here = (access: BundleMediaAccess, key = KEY) => over(null, access, key)

const CASES: Array<[string, string | null, BundleMediaAccess | undefined, string[]]> = [
  ['nothing said, nothing here', null, undefined, []],
  ['nothing said leaves a rule', here({ rule: rule(false) }), undefined, ['7a public=false']],
  ['a rule arrives', null, { rule: rule(false) }, ['7a public=false']],
  ['a rule replaces one', here({ rule: rule(true) }), { rule: rule(false) }, ['7a public=false']],
  [
    'policies alone close what a rule opened',
    here({ rule: rule(true) }),
    { readPolicy: 'members' },
    ['7a members/inherit'],
  ],
  [
    'policies alone leave a closed rule',
    here({ rule: rule(false) }),
    { readPolicy: 'members' },
    ['7a members/inherit', '7a public=false'],
  ],
  [
    'a policy not said stays',
    here({ writePolicy: 'groups' }),
    { readPolicy: 'members' },
    ['7a members/groups'],
  ],
  [
    'a policy not said that is public goes',
    here({ readPolicy: 'public' }),
    { writePolicy: 'groups' },
    ['7a inherit/groups'],
  ],
  [
    'who made it alone keeps a policy',
    here({ readPolicy: 'members' }),
    { creator: OTHER },
    ['7a members/inherit'],
  ],
  [
    'another item stays',
    here({ rule: rule(false) }, OTHER),
    { rule: rule(false) },
    ['7a public=false', '8b public=false'],
  ],
]

describe('media rules of a site file over the ones here (story 1222)', () => {
  for (const [what, before, said, after] of CASES)
    test(what, () => expect(shown(over(before, said)).sort()).toEqual(after))

  test('the same said again is the same text', () => {
    const once = here({ rule: rule(false), readPolicy: 'members' })
    expect(over(once, { rule: rule(false), readPolicy: 'members' })).toBe(once)
  })
})
