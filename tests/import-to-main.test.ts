/** Which imports are written to Main, and which go into a change (story 1119). No site. */
import { describe, expect, test } from 'bun:test'
import { type WrittenToMain, writtenToMain } from '../packages/server/src/import-to-main.ts'

type Asked = Parameters<typeof writtenToMain>[0]
const stage: Asked['stage'] = async () => undefined
const replace = 'replace' as const

describe('an import is written to Main', () => {
  const cases: Array<[string, Asked, WrittenToMain]> = [
    ['a new site’s first content', { firstContent: true }, 'first content'],
    [
      'first content a start would otherwise stage',
      { firstContent: true, aside: true, stage },
      'first content',
    ],
    [
      'first content in the place of what is there',
      { firstContent: true, replace },
      'first content',
    ],
    ['what of a deploy no change holds', { unheld: true }, 'no change holds it'],
    ['an extension’s own content', { expects: 'extension' }, 'extension'],
    ['a site put in the place of another', { expects: 'site', replace }, 'whole site'],
  ]
  for (const [what, asked, why] of cases) test(what, () => expect(writtenToMain(asked)).toBe(why))
})

describe('an import goes into a change', () => {
  const cases: Array<[string, Asked]> = [
    ['a site’s package', { expects: 'site' }],
    ['a bundle of no kind said', {}],
    ['a replace that is staged', { replace, stage }],
    ['a replace asked to go into a change', { replace, aside: true }],
    ['an extension’s content that is staged', { expects: 'extension', stage }],
    ['an extension’s asked to go into one', { expects: 'extension', aside: true }],
  ]
  for (const [what, asked] of cases) test(what, () => expect(writtenToMain(asked)).toBeUndefined())
})
