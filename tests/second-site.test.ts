/**
 * Story 1049: what a second site may have otherwise, each rule shown to fail on a fault put there
 * on purpose and to say nothing without it; and that nothing two sites should share goes unseen.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { settleAnswers } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  DA,
  EN,
  MIXED_OPERATIONS,
  MIXED_THINGS,
  memberTypeSet,
  startOn,
} from './support/operation-mixed.ts'
import { besideIt, betweenOf } from './support/operation-sequences.ts'
import {
  CONFIG,
  changesOf,
  closeChanges,
  type SequenceSite,
  sequenceSite,
  writesOf,
} from './support/operation-site.ts'
import { MAY_DIFFER, MAY_REFUSE, notAllowed, type SecondSite } from './support/second-site.ts'
import { apart, type Difference, type Whole, wholeSite } from './support/whole-site.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

const open: Array<{ close(): Promise<void> }> = []
afterEach(async () => {
  for (const each of open.splice(0)) await each.close().catch(() => {})
})

/** Two sites, and what is said once the second has what `does` changed in the first. */
async function carried(
  does: (first: SequenceSite) => Promise<unknown>,
  harm?: (second: SecondSite, first: SequenceSite) => void,
) {
  const first = await sequenceSite('pages')
  open.push(first)
  const second = await besideIt(first)
  open.push(second)
  const writes = writesOf(first)
  harm?.(second, first)
  const before = new Set(await changesOf(first))
  await does(first)
  await closeChanges(first)
  const changes = (await changesOf(first)).filter((each) => !before.has(each)).reverse()
  const faults = await second.follow({ changes, writes })
  await settleAnswers()
  return faults.map(({ says }) => says)
}

/** Harms the second once it has published what it took. */
const once =
  (harm: (second: OperationsSite, first: SequenceSite) => Promise<unknown>) =>
  ({ s }: SecondSite, first: SequenceSite) => {
    const { send } = s
    s.send = async (method, path, ...rest) => {
      const answer = await send(method, path, ...rest)
      if (method === 'POST' && path.startsWith(WORKSPACES) && path.endsWith('/publish')) {
        s.send = send
        await harm(s, first)
      }
      return answer
    }
  }
const renamed = (s: OperationsSite, key: string) =>
  s.db.q
    .updateTable('content_version')
    .set({ text: 'Otherwise' })
    .where('node_id', '=', s.db.q.selectFrom('node').select('id').where('unique_id', '=', key))
    .execute()

type Tried = {
  does(first: SequenceSite): Promise<unknown>
  harm(second: SecondSite, first: SequenceSite): void
  says: RegExp
}
const target = (s: SequenceSite) => s.keys.target
/** By the story of each rule: what differs for that reason, and a fault beside it. */
const FAULTS: Record<number, Tried> = {
  430: {
    does: (s) => s.ok('DELETE', `/document/${target(s)}`),
    harm: once((s, first) =>
      s.ok('PUT', `/recycle-bin/document/${target(first)}/restore`, { target: null }),
    ),
    says: /^Target is there, out of the bin/m,
  },
  1043: {
    async does(s) {
      const workspace = await s.opened()
      await s.change('document', target(s), 'Newly', workspace)
      await s.ok('PUT', `/document/${target(s)}/move-to-recycle-bin`, undefined, workspace)
      await s.publishing(workspace)
    },
    harm: once((s, first) => renamed(s, target(first))),
    says: /^Target: name is “Otherwise”, not “Newly”/,
  },
  793: {
    does: (s) => s.change('document', target(s), 'Newly'),
    harm: ({ s }) => {
      // Left out, and nobody told.
      const { fetch } = s.h.server
      s.h.server.fetch = async (request: Request) => {
        const answer = await fetch(request)
        if (!request.url.endsWith('/changes?stage=true')) return answer
        const { notes: _, ...rest } = (await answer.json()) as Record<string, unknown>
        return Response.json(rest, { status: answer.status })
      }
    },
    says: /^Target: name is “Target”, not “Newly”/,
  },
  1204: {
    async does(s) {
      expect((await memberTypeSet(s)).ok).toBe(true)
      await s.ok('POST', '/dictionary', { name: 'Newly', parent: null, translations: [] })
    },
    harm: once((s) =>
      s.db.q
        .updateTable('dictionary_item')
        .set({ item_key: 'Otherwise' })
        .where('item_key', '=', 'Newly')
        .execute(),
    ),
    says: /name is “Otherwise”, not “Newly”/,
  },
}

describe(`what a second site may have otherwise (${dialectUnderTest}, story 1049)`, () => {
  for (const { story, why } of MAY_DIFFER.filter((rule) => FAULTS[rule.story])) {
    const { does, harm, says } = FAULTS[story] as Tried
    test(`${why} (${story})`, async () => {
      expect(await carried(does)).toEqual([])
    })
    test(`and a fault beside it is told (${story})`, async () => {
      expect((await carried(does, harm)).join('\n')).toMatch(says)
    })
  }

  test('the version of its definitions, and nothing else of them (927)', () => {
    const text = (version: string, more = '') =>
      `siteSettings({\n  version: '${version}',${more}\n})`
    const both = (first: string, second: string): Difference[] => [
      { thing: 'file schema/schema.ts', part: 'text', first, second },
    ]
    const none: Whole = new Map()
    const taking = {
      was: { first: none, second: none },
      now: { first: none, second: none },
      left: [],
    }
    expect(notAllowed(both(text('1.0.0'), text('1.1.0')), taking, new Map())).toEqual([])
    const other = both(text('1.0.0'), text('1.1.0', '\n  name: 1,'))
    expect(notAllowed(other, taking, new Map())).toEqual(other)
  })

  test('each of those rules is tried here', () => {
    const tried = [...Object.keys(FAULTS).map(Number), 927].sort()
    expect(MAY_DIFFER.map(({ story }) => story).sort()).toEqual(tried)
  })

  test('a deletion of what the first still uses may be refused, and of nothing else (1043)', () => {
    const key = crypto.randomUUID()
    const site = (uses: string): Whole =>
      new Map([
        [`item ${key}`, new Map([['bin', 'in the bin']])],
        [
          'item user',
          new Map([
            ['bin', 'out of the bin'],
            ['about', uses],
          ]),
        ],
      ])
    const [rule] = MAY_REFUSE
    const says = '"W": "Photo" is still used here by "Uses", so it is not deleted.'
    expect(MAY_REFUSE).toHaveLength(1)
    expect(rule?.allows(says, site(`umb://document/${key.replaceAll('-', '')}`))).toBe(true)
    expect(rule?.allows(says, site('nothing'))).toBe(false)
    expect(rule?.allows('"W": "Photo" was changed here since.', site(key))).toBe(false)
  })
})

describe(`all that two sites should share is compared (${dialectUnderTest}, story 1049)`, () => {
  const asks = (operation: string, on: string) => ({ operation, on })
  /** What is done to one of two alike, and what is then said to differ. */
  const SEEN: ReadonlyArray<readonly [{ operation: string; on: string }, RegExp]> = [
    [asks('write', 'Section'), new RegExp(`^item .* title in ${EN}$`, 'm')],
    [asks('renameDanish', 'Section'), new RegExp(`^item .* name in ${DA}$`, 'm')],
    [asks('unpublishDanish', 'Section'), new RegExp(`^item .* live name in ${DA}$`, 'm')],
    [asks('move', 'About'), /^item .* in$/m],
    [asks('sort', 'Section'), /^order .* order$/m],
    [asks('bin', 'Photo'), /^item .* bin$/m],
    [asks('close', 'Section'), /^item .* for$/m],
    [asks('replaceFile', 'Photo'), /^item .* file$/m],
    [asks('make', 'Section'), /^item .* there$/m],
    [asks('translate', 'Bye'), new RegExp(`^word .* word in ${EN}$`, 'm')],
    [asks('renameWord', 'Bye'), /^word .* name$/m],
    [asks('move', 'Bye'), /^word .* in$/m],
    [asks('changeLanguage', 'German'), /^language de-DE name$/m],
    [asks('delete', 'German'), /^language de-DE there$/m],
    [asks('addField', 'the rare type'), /^type document rare fields$/m],
    [asks('renameField', 'the rare type'), /^file .*rare.* text$/m],
    [asks('importFiles', 'the stylesheet'), /^file .*imported.* there$/m],
    [asks('saveFile', 'the stylesheet'), /^file .*site\.css.* text$/m],
    [asks('saveAnother', 'the stylesheet'), /^file .*site\.js.* text$/m],
  ]
  for (const [{ operation, on }, says] of SEEN)
    test(`${operation} ${on}`, async () => {
      const { saved, more } = await startOn()
      const [one, other] = [
        await operationsSite({ writesMain: '1124', from: saved, config: CONFIG }),
        await operationsSite({ writesMain: '1124', from: saved, config: CONFIG }),
      ]
      open.push(one, other)
      expect(apart(await wholeSite(one), await wholeSite(other))).toEqual([])
      const done = await MIXED_OPERATIONS[operation]?.run({
        s: other,
        key: more.keys.get(on) as string,
        kind: MIXED_THINGS[on] as (typeof MIXED_THINGS)[string],
        keys: more.keys,
      })
      const answer = done instanceof Response ? done : done?.answer
      expect(answer?.status).toBeLessThan(300)
      const differs = apart(await wholeSite(one), await wholeSite(other))
      expect(differs.map(({ thing, part }) => `${thing} ${part}`).join('\n')).toMatch(says)
    })
})

test('on Postgres, seeds go from each database to the other and within one', () => {
  const seeds = [0, 1, 2, 3, 4, 5]
  expect(new Set(seeds.map((seed) => betweenOf(seed, 'postgres')?.join(' to ')))).toEqual(
    new Set([undefined, 'postgres to sqlite', 'sqlite to postgres']),
  )
  expect(seeds.map((seed) => betweenOf(seed, 'sqlite'))).toEqual(seeds.map(() => undefined))
})
