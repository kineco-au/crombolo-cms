/**
 * Story 1207: a draft one site saved in Main isn't made live on another by a workspace that also
 * holds the change that made the item: staged together ends as staged and published in turn.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { DA, EN } from './support/operation-mixed.ts'
import {
  back,
  type Cultures,
  down,
  draft,
  type PublishedKind,
  publish,
  type Step,
  taken,
} from './support/staged-together.ts'
import type { OperationsSite } from './support/workspace-operations.ts'

const sites: OperationsSite[] = []
afterEach(async () => {
  for (const each of sites.splice(0)) await each.close().catch(() => {})
}, 30_000)

/** `ends` is what visitors have there, by language; `text` what an editor has; `left` if it is told. */
interface Case {
  name: string
  steps: readonly Step[]
  cultures: Cultures
  ends: Record<string, string | null>
  text: Record<string, string>
  left: boolean
  only?: PublishedKind
}
const CASES: readonly Case[] = [
  {
    name: 'a draft',
    steps: [draft('Draft')],
    cultures: [null],
    ends: { all: 'News' },
    text: { all: 'News' },
    left: true,
  },
  {
    name: 'a draft in two languages, one of them taken down',
    steps: [draft('Draft', [DA])],
    cultures: [EN, DA],
    ends: { [EN]: 'News', [DA]: null },
    text: { [EN]: 'News', [DA]: 'Draft' },
    left: true,
    // One change of a page's; a Library item's draft makes none in Main.
    only: 'document',
  },
  {
    name: 'a draft in two languages',
    steps: [draft('Draft')],
    cultures: [EN, DA],
    ends: { [EN]: 'News', [DA]: 'News' },
    text: { [EN]: 'News', [DA]: 'News' },
    left: true,
  },
  {
    name: 'taken down, brought back, then a draft',
    steps: [down(null), back, draft('Draft')],
    cultures: [null],
    ends: { all: 'News' },
    text: { all: 'News' },
    left: true,
  },
  {
    name: 'taken down, then a draft',
    steps: [down(null), draft('Draft')],
    cultures: [null],
    ends: { all: null },
    text: { all: 'Draft' },
    left: false,
  },
  {
    name: 'a draft that is then published',
    steps: [draft('Draft'), publish([null])],
    cultures: [null],
    ends: { all: 'Draft' },
    text: { all: 'Draft' },
    left: true,
  },
]

for (const kind of ['document', 'element'] as const)
  describe(`${kind}: a draft after the change that made it (${dialectUnderTest}, story 1207)`, () => {
    for (const { name, steps, cultures, ends, text, left } of CASES.filter(
      ({ only = kind }) => only === kind,
    ))
      for (const together of [true, false])
        test(`${name}, ${together ? 'all staged into one workspace' : 'each staged and published in turn'}`, async () => {
          const there = await taken({ kind, cultures, steps, together, sites })
          expect({
            first: there.first,
            second: there.second,
            text: there.text,
            left: there.notes.some((says) => / left (there|as it is)/.test(says)),
          }).toEqual({ first: ends, second: ends, text, left })
        }, 60_000)
  })
