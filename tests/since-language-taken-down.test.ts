/**
 * Story 1216: a language taken down in Main comes down on another site that takes what was done
 * since a time, staged and published by itself.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { type LiveEvidence, liveAt } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { DA, EN, startOn } from './support/operation-mixed.ts'
import { CONFIG, closeChanges } from './support/operation-site.ts'
import {
  down,
  draft,
  type PublishedKind,
  publish,
  remote,
  type Step,
  served,
} from './support/staged-together.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

const sites: OperationsSite[] = []
afterEach(async () => {
  for (const each of sites.splice(0)) await each.close().catch(() => {})
}, 30_000)

const BOTH = [EN, DA]
const ITEMS: Record<PublishedKind, string> = { document: 'Section', element: 'Saying' }

interface Case {
  name: string
  /** Done before that time on the first site, and on the second where it `had` it too. */
  before?: Step
  had?: boolean
  since: readonly Step[]
  /** Its languages can't be told for a Library item changed by hand, so the note names it. */
  named?: true
  /** The languages live on the second once it has taken what was done since. */
  live: readonly string[]
}
const CASES: readonly Case[] = [
  { name: 'one language taken down', since: [down([DA])], live: [EN] },
  { name: 'edited, and one language taken down', since: [draft('Draft', [DA])], live: [EN] },
  { name: 'both languages taken down', since: [down(null)], live: [] },
  { name: 'edited, and both languages taken down', since: [draft('Draft', BOTH)], live: [] },
  {
    name: 'a language brought back',
    before: down([DA]),
    had: true,
    since: [publish([DA])],
    live: BOTH,
  },
  {
    name: 'edited since, a language taken down before then and live there stays',
    before: down([DA]),
    since: [draft('Draft')],
    live: BOTH,
  },
  {
    name: 'a language taken down before then, and the other since',
    before: down([DA]),
    had: true,
    since: [down([EN])],
    live: [],
  },
  {
    name: 'a language taken down, and an edit published in the other',
    since: [down([DA]), draft('Draft'), publish([EN])],
    live: [EN],
  },
  {
    name: 'a language taken down before then, and the other since and published again',
    before: down([DA]),
    since: [down([EN]), publish([EN])],
    named: true,
    live: BOTH,
  },
]

const WAYS = (['document', 'element'] as const).flatMap((kind) =>
  [true, false].map((byHand) => ({ kind, byHand })),
)

for (const { kind, byHand } of WAYS)
  describe(`${kind}: done since a time, ${byHand ? 'by hand' : 'in a workspace'} (${dialectUnderTest}, story 1216)`, () => {
    for (const { name, before, had, named, since, live } of CASES)
      test(name, async () => {
        const { saved, more } = await startOn()
        const first = await operationsSite({
          from: saved,
          config: CONFIG,
          ...(byHand ? { eachPublished: true } : {}),
        })
        sites.push(first)
        const second = await operationsSite({ from: saved, config: CONFIG })
        sites.push(second)
        const key = more.keys.get(ITEMS[kind]) as string
        await before?.run({ s: first, kind, key })
        if (had) await before?.run({ s: second, kind, key })
        await closeChanges(first)
        await Bun.sleep(1100)
        const at = new Date().toISOString()
        await Bun.sleep(1100)
        for (const step of since) await step.run({ s: first, kind, key })

        const given = await remote(first, `changes/since?at=${encodeURIComponent(at)}`)
        expect(given.status).toBe(200)
        const answer = await remote(second, 'changes?stage=true', {
          method: 'PUT',
          body: new Uint8Array(await given.arrayBuffer()),
          headers: {
            'crombolo-sha256': given.headers.get('crombolo-sha256') as string,
            'content-type': 'application/gzip',
          },
        })
        const staged = (await answer.json()) as {
          workspace?: string
          conflicts?: unknown[]
          notes?: Array<{ says: string }>
        }
        expect([answer.status, staged.conflicts ?? []]).toEqual([200, []])
        const says = (staged.notes ?? []).filter(({ says }) => says.includes('unpublishing'))
        expect(says.length > 0).toBe(named === true && byHand && kind === 'element')
        if (staged.workspace)
          await second.ok('POST', `${WORKSPACES}/${staged.workspace}/publish`, {
            accept: [`publishes-shared-draft:${key}`],
          })
        const now = await served({ s: second, kind, key }, BOTH)
        expect(BOTH.filter((culture) => now[culture] !== null)).toEqual([...live])
      }, 60_000)
  })

describe('what an item had live at a time (story 1216)', () => {
  const day = (n: number) => new Date(Date.UTC(2026, 0, n))
  const at = day(10)
  const said = (more: Partial<LiveEvidence>): LiveEvidence => ({
    taken: [],
    unpublished: [],
    known: [
      { culture: EN, at: day(2) },
      { culture: DA, at: day(2) },
    ],
    live: [EN],
    logFrom: day(1),
    ...more,
  })
  const cases: Array<[string, Partial<LiveEvidence>, ReturnType<typeof liveAt>]> = [
    ['nothing says it was taken down', {}, undefined],
    ['taken down before then alone', { unpublished: [day(5)] }, undefined],
    ['a language taken down since', { taken: [day(12)], unpublished: [day(12)] }, [EN, DA]],
    [
      'another taken down before then too',
      { taken: [day(12)], unpublished: [day(5), day(12)] },
      'unsure',
    ],
    [
      'taken down before then, and published again by then',
      {
        taken: [day(12)],
        unpublished: [day(5), day(12)],
        known: [
          { culture: EN, at: day(2) },
          { culture: DA, at: day(7) },
        ],
      },
      [EN, DA],
    ],
    [
      'a log that goes back less far',
      { taken: [day(12)], unpublished: [day(12)], logFrom: day(6) },
      'unsure',
    ],
    [
      'nothing left live, then one published again',
      { found: { at: day(13), live: [] }, taken: [day(12)], unpublished: [day(5), day(12)] },
      'unsure',
    ],
    ['nothing left live', { taken: [day(12)], unpublished: [day(5), day(12)], live: [] }, [EN, DA]],
    [
      'one first published since',
      { taken: [day(12)], unpublished: [day(12)], known: [{ culture: DA, at: day(11) }] },
      [EN],
    ],
    [
      'one in no language',
      {
        taken: [day(12)],
        unpublished: [day(12)],
        live: [],
        known: [{ culture: null, at: day(2) }],
      },
      [null],
    ],
    ['a change that found it', { found: { at: day(11), live: [EN, DA] } }, [EN, DA]],
    [
      'a change that found it, and what the log has after it',
      { found: { at: day(11), live: [DA] }, taken: [day(12)], unpublished: [day(5), day(12)] },
      [DA],
    ],
    [
      'taken down by hand before the first change',
      { found: { at: day(13), live: [EN] }, taken: [day(12)], unpublished: [day(12)] },
      [EN, DA],
    ],
  ]
  for (const [name, more, was] of cases)
    test(name, () => expect(liveAt(at, said(more))).toEqual(was as never))
})
