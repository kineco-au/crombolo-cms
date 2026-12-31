/**
 * Story 1203: a page one site made and then took down is down on another, whether the two changes
 * are published there one at a time or staged into one workspace.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { REMOTE_API_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, ORIGIN } from './support/harness.ts'
import { DA, EN, startOn } from './support/operation-mixed.ts'
import { CONFIG, changesOf, closeChanges } from './support/operation-site.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

const sites: OperationsSite[] = []
afterEach(async () => {
  for (const each of sites.splice(0)) await each.close().catch(() => {})
}, 30_000)

const remote = (s: OperationsSite, path: string, init: RequestInit = {}) =>
  s.h.server.fetch(
    new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
      ...init,
      headers: { cookie: s.h.cookie(), ...(init.headers as Record<string, string>) },
    }),
  )

type Step = (s: OperationsSite, key: string, workspace: string) => Promise<unknown>
const down =
  (cultures: string[] | null): Step =>
  (s, key, w) =>
    s.ok('PUT', `/document/${key}/unpublish`, { cultures }, w)
const back: Step = (s, key, w) =>
  s.ok('POST', `${BACKOFFICE}/crombolo/api/publishing/bring-back`, { page: key }, w)

/** Two copies of a site: the first makes a page in one workspace and does each step in another. */
async function changed(steps: readonly Step[], cultures: readonly (string | null)[]) {
  const { saved } = await startOn()
  const first = await operationsSite({ from: saved, config: CONFIG })
  const second = await operationsSite({ from: saved, config: CONFIG })
  sites.push(first, second)
  const alias = cultures[0] === null ? 'contentPage' : 'varied'
  const type = await first.db.q
    .selectFrom('content_type as t')
    .innerJoin('node as n', 'n.id', 't.node_id')
    .select('n.unique_id')
    .where('t.alias', '=', alias)
    .executeTakeFirstOrThrow()
  const key = crypto.randomUUID()
  const make: Step = (s, id, w) =>
    s.ok(
      'POST',
      '/document',
      {
        id,
        documentType: { id: String(type.unique_id) },
        parent: null,
        values: cultures.map((culture) => ({
          alias: 'title',
          culture,
          segment: null,
          value: 'News',
        })),
        variants: cultures.map((culture) => ({ culture, segment: null, name: 'News' })),
      },
      w,
    )
  const bundles: Array<{ body: Uint8Array<ArrayBuffer>; sha: string }> = []
  for (const step of [make, ...steps]) {
    const workspace = await first.opened()
    await step(first, key, workspace)
    await first.publishing(workspace)
    await closeChanges(first)
    const [newest] = await changesOf(first)
    const given = await remote(first, `changes/${newest}/bundle`)
    expect(given.status).toBe(200)
    bundles.push({
      body: new Uint8Array(await given.arrayBuffer()),
      sha: given.headers.get('crombolo-sha256') as string,
    })
  }
  const stage = async (each: (typeof bundles)[number], into?: string) => {
    const answer = await remote(second, `changes?stage=true${into ? `&into=${into}` : ''}`, {
      method: 'PUT',
      body: each.body,
      headers: { 'crombolo-sha256': each.sha, 'content-type': 'application/gzip' },
    })
    const said = (await answer.json()) as { workspace: string; conflicts?: unknown[] }
    expect([answer.status, said.conflicts ?? []]).toEqual([200, []])
    return said.workspace
  }
  return { first, second, key, bundles, stage }
}

/** Whether visitors have the page, in each of its languages. */
const live = async (s: OperationsSite, key: string) =>
  Object.fromEntries(
    (
      await s.read<{ variants: Array<{ culture: string | null; state: string }> }>(
        `/document/${key}`,
      )
    ).variants.map((v) => [v.culture ?? 'all', v.state.startsWith('Published')]),
  )

type Cultures = { cultures: string[] | null } | null
type Planned = { key: string; publish: Cultures; stays: Cultures }
/** Whether a publish's preview says it goes live, in each of its languages. */
const goesLive = (page: Planned | undefined, cultures: readonly (string | null)[]) => {
  const has = (of: Cultures | undefined, culture: string | null) =>
    !!of && (of.cultures === null || of.cultures.includes(culture as string))
  return Object.fromEntries(
    cultures.map((c) => [c ?? 'all', has(page?.publish, c) && !has(page?.stays, c)]),
  )
}

const CASES = [
  { name: 'taken down', steps: [down(null)], cultures: [null], ends: { all: false } },
  {
    name: 'in two languages, taken down in both',
    steps: [down(null)],
    cultures: [EN, DA],
    ends: { [EN]: false, [DA]: false },
  },
  {
    name: 'in two languages, taken down in one',
    steps: [down([DA])],
    cultures: [EN, DA],
    ends: { [EN]: true, [DA]: false },
  },
  {
    name: 'taken down and brought back',
    steps: [down(null), back],
    cultures: [null],
    ends: { all: true },
  },
  {
    name: 'taken down, brought back and taken down again',
    steps: [down(null), back, down(null)],
    cultures: [null],
    ends: { all: false },
  },
]

describe(`a page made by one change, then changed by others (${dialectUnderTest}, story 1203)`, () => {
  for (const { name, steps, cultures, ends } of CASES) {
    test(`${name}, all staged into one workspace`, async () => {
      const { first, second, key, bundles, stage } = await changed(steps, cultures)
      expect(await live(first, key)).toEqual(ends)
      let workspace: string | undefined
      for (const each of bundles) workspace = await stage(each, workspace)
      const { pages } = await second.read<{ pages: Planned[] }>(
        `${WORKSPACES}/${workspace}/publish`,
      )
      const said = goesLive(
        pages.find((p) => p.key === key),
        cultures,
      )
      await second.publishing(workspace as string)
      expect({ said, is: await live(second, key) }).toEqual({ said: ends, is: ends })
    }, 60_000)

    test(`${name}, each staged and published in turn`, async () => {
      const { second, key, bundles, stage } = await changed(steps, cultures)
      for (const each of bundles) await second.publishing(await stage(each))
      expect(await live(second, key)).toEqual(ends)
    }, 60_000)
  }
})
