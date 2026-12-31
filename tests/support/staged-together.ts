/**
 * Stories 1203 and 1207: an item one site made and changed, taken by another with its changes
 * staged into one workspace, or staged and published one at a time.
 */
import { expect } from 'bun:test'
import { DocumentRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { BACKOFFICE, ORIGIN } from './harness.ts'
import { startOn } from './operation-mixed.ts'
import { CONFIG, changesOf, closeChanges } from './operation-site.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './workspace-operations.ts'

export type PublishedKind = 'document' | 'element'
export type Cultures = readonly (string | null)[]
interface Item {
  s: OperationsSite
  kind: PublishedKind
  key: string
  workspace?: string
}
/** A change of the first site's, in a workspace it publishes or, `inMain`, written there itself. */
export interface Step {
  inMain?: true
  run(item: Item): Promise<unknown>
}

export const down = (cultures: string[] | null): Step => ({
  run: ({ s, kind, key, workspace }) =>
    s.ok('PUT', `/${kind}/${key}/unpublish`, { cultures }, workspace),
})
export const back: Step = {
  run: ({ s, key, workspace }) =>
    s.ok('POST', `${BACKOFFICE}/crombolo/api/publishing/bring-back`, { page: key }, workspace),
}
/** Its text saved in Main and not published, with languages taken down in the same change. */
export const draft = (text: string, off?: string[]): Step => ({
  inMain: true,
  async run({ s, kind, key }) {
    const now = await s.read<{ values: Array<{ value: unknown }> }>(`/${kind}/${key}`)
    const values = now.values.map((v) => ({ ...v, value: text }))
    await s.ok('PUT', `/${kind}/${key}`, { ...now, values })
    if (off) await s.ok('PUT', `/${kind}/${key}/unpublish`, { cultures: off })
  },
})
export const publish = (cultures: Cultures): Step => ({
  inMain: true,
  run: ({ s, kind, key }) =>
    s.ok('PUT', `/${kind}/${key}/publish`, {
      publishSchedules: cultures.map((culture) => ({ culture })),
    }),
})

export const remote = (s: OperationsSite, path: string, init: RequestInit = {}) =>
  s.h.server.fetch(
    new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
      ...init,
      headers: { cookie: s.h.cookie(), ...(init.headers as Record<string, string>) },
    }),
  )

const TYPES = { document: ['contentPage', 'varied'], element: ['promo', 'saying'] } as const

async function make({ s, kind, key, workspace }: Item, cultures: Cultures) {
  const type = await s.db.q
    .selectFrom('content_type as t')
    .innerJoin('node as n', 'n.id', 't.node_id')
    .select('n.unique_id')
    .where('t.alias', '=', TYPES[kind][cultures[0] === null ? 0 : 1])
    .executeTakeFirstOrThrow()
  const body = {
    id: key,
    documentType: { id: String(type.unique_id) },
    parent: null,
    values: cultures.map((culture) => ({ alias: 'title', culture, segment: null, value: 'News' })),
    variants: cultures.map((culture) => ({ culture, segment: null, name: 'News' })),
  }
  await s.ok('POST', `/${kind}`, body, workspace)
}

/** What visitors have of it in each language: its text, or null where it isn't live. */
export async function served({ s, kind, key }: Item, cultures: Cultures) {
  const repo = new DocumentRepository(s.db, { kind, nodeState: s.h.server.schema.nodeState })
  const live = (await repo.loadPublished()).find((each) => each.key === key)
  const { variants } = await s.read<{
    variants: Array<{ culture: string | null; state: string }>
  }>(`/${kind}/${key}`)
  return Object.fromEntries(
    cultures.map((culture) => [
      culture ?? 'all',
      variants.find((v) => v.culture === culture)?.state.startsWith('Published')
        ? (live?.values.find((v) => v.alias === 'title' && v.culture === culture)?.value ?? '')
        : null,
    ]),
  )
}
/** What an editor has of it in each language. */
async function text({ s, kind, key }: Item, cultures: Cultures) {
  const { values } = await s.read<{
    values: Array<{ alias: string; culture: string | null; value: unknown }>
  }>(`/${kind}/${key}`)
  return Object.fromEntries(
    cultures.map((c) => [
      c ?? 'all',
      values.find((v) => v.alias === 'title' && v.culture === c)?.value,
    ]),
  )
}

type Named = { cultures: string[] | null } | null
type Planned = { key: string; publish: Named; stays: Named }
/** Whether a publish's preview says it goes live, in each language. */
const goesLive = (page: Planned | undefined, cultures: Cultures) => {
  const has = (of: Named | undefined, culture: string | null) =>
    !!of && (of.cultures === null || of.cultures.includes(culture as string))
  return Object.fromEntries(
    cultures.map((c) => [c ?? 'all', has(page?.publish, c) && !has(page?.stays, c)]),
  )
}

/** The first site makes an item live and does each step; the second takes each change. */
export async function taken({
  kind,
  cultures,
  steps,
  together,
  sites,
}: {
  kind: PublishedKind
  cultures: Cultures
  steps: readonly Step[]
  together: boolean
  /** Whoever asks closes them. */
  sites: OperationsSite[]
}) {
  const { saved } = await startOn()
  const inMain = steps.some((step) => step.inMain)
  const first = await operationsSite({
    from: saved,
    config: CONFIG,
    ...(inMain ? { writesMain: '1123' } : {}),
  })
  sites.push(first)
  const second = await operationsSite({ from: saved, config: CONFIG })
  sites.push(second)
  const key = crypto.randomUUID()
  const bundles: Array<{ body: Uint8Array<ArrayBuffer>; sha: string }> = []
  for (const { inMain, run } of [{ run: (item: Item) => make(item, cultures) } as Step, ...steps]) {
    const had = new Set(await changesOf(first))
    const at = new Date().toISOString()
    await Bun.sleep(20)
    if (inMain) await run({ s: first, kind, key })
    else {
      const workspace = await first.opened()
      await run({ s: first, kind, key, workspace })
      await first.publishing(workspace)
    }
    await closeChanges(first)
    const [made] = (await changesOf(first)).filter((each) => !had.has(each))
    // A Library item saved in Main makes no change: it goes with what was done since then.
    const given = await remote(first, made ? `changes/${made}/bundle` : `changes/since?at=${at}`)
    expect(given.status, given.ok ? '' : await given.clone().text()).toBe(200)
    bundles.push({
      body: new Uint8Array(await given.arrayBuffer()),
      sha: given.headers.get('crombolo-sha256') as string,
    })
  }

  const notes: string[] = []
  let said: Record<string, boolean> | undefined
  let workspace: string | undefined
  const publishIt = async () => {
    if (!workspace) return
    const { pages } = await second.read<{ pages: Planned[] }>(`${WORKSPACES}/${workspace}/publish`)
    said = goesLive(
      pages.find((p) => p.key === key),
      cultures,
    )
    await second.publishing(workspace)
    workspace = undefined
  }
  for (const { body, sha } of bundles) {
    const answer = await remote(
      second,
      `changes?stage=true${workspace ? `&into=${workspace}` : ''}`,
      {
        method: 'PUT',
        body,
        headers: { 'crombolo-sha256': sha, 'content-type': 'application/gzip' },
      },
    )
    const staged = (await answer.json()) as {
      workspace?: string
      conflicts?: unknown[]
      notes?: Array<{ says: string }>
    }
    expect([answer.status, staged.conflicts ?? []]).toEqual([200, []])
    notes.push(...(staged.notes ?? []).map(({ says }) => says))
    workspace = staged.workspace ?? workspace
    if (!together) await publishIt()
  }
  await publishIt()
  const there = { s: second, kind, key }
  return {
    first: await served({ s: first, kind, key }, cultures),
    second: await served(there, cultures),
    text: await text(there, cultures),
    /** What the last preview said goes live. */
    said,
    notes,
  }
}
