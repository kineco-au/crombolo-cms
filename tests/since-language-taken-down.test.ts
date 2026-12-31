/**
 * Story 1216: a language taken down in Main comes down on another site that takes what was done
 * since a time, staged and published by itself.
 */
import { afterEach, describe, expect, test } from 'bun:test'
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
]

for (const kind of ['document', 'element'] as const)
  describe(`${kind}: what was done since a time (${dialectUnderTest}, story 1216)`, () => {
    for (const { name, before, had, since, live } of CASES)
      test(name, async () => {
        const { saved, more } = await startOn()
        const first = await operationsSite({ from: saved, config: CONFIG })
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
        const staged = (await answer.json()) as { workspace?: string; conflicts?: unknown[] }
        expect([answer.status, staged.conflicts ?? []]).toEqual([200, []])
        if (staged.workspace)
          await second.ok('POST', `${WORKSPACES}/${staged.workspace}/publish`, {
            accept: [`publishes-shared-draft:${key}`],
          })
        const now = await served({ s: second, kind, key }, BOTH)
        expect(BOTH.filter((culture) => now[culture] !== null)).toEqual([...live])
      }, 60_000)
  })
