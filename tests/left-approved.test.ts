/**
 * A workspace whose approval publishes it, and whose server stops between the two (story 1262):
 * the next server publishes it, as it does one with a time or in a release.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { atStopPoints, type StopPoint } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import type { Cleanup } from './support/one-language-sites.ts'
import { stoppable } from './support/stops.ts'

setDefaultTimeout(600_000)

const API = `${BACKOFFICE}/crombolo/api`
const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const LEGAL = {
  'components/workflows/legal.ts': `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../../components/content-types/contentPage.type.ts'
export const legal = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [contentPage] },
  publishersMaySkip: true,
  stages: [{ alias: 'legal', name: 'Legal stage', approvers: ['admin'], sendBack: 'editor' }],
})
`,
}

const post = async (
  who: Harness,
  path: string,
  body: unknown,
  workspace?: string,
): Promise<{ key: string }> => {
  const answer = await who.call(path, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(workspace ? { 'crombolo-workspace': workspace } : {}),
    },
    body: JSON.stringify(body),
  })
  expect(answer.status, await answer.clone().text()).toBe(201)
  return (await answer.json().catch(() => ({}))) as { key: string }
}

interface Job {
  id: string
  key?: string
  state: string
  stage: string | null
  problem?: { title: string }
  answer?: { status: number; body: { state?: string; workspace?: { key: string } } }
}

/** Runs `work` once, as `does` first reaches the point, before it goes on. */
async function meanwhile<T>(point: StopPoint, work: () => Promise<void>, does: () => Promise<T>) {
  let met = false
  const stop = atStopPoints(async (at) => {
    if (at !== point || met) return
    met = true
    await work()
  })
  try {
    return await does()
  } finally {
    stop()
  }
}

/** A workspace with a new page, of somebody's. */
async function withPage(s: Awaited<ReturnType<typeof stoppable>>, who: Harness): Promise<string> {
  const type = (await new ContentTypeRepository(s.h.server.db).byAlias('contentPage'))?.key
  const { key } = await post(who, `${API}/workspaces`, { name: 'Spring' })
  const page = {
    documentType: { id: type },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Spring' }],
  }
  await post(who, `${V1}/document`, page, key)
  return key
}

/** One ready to publish, and the request that is its last approval, or sends it past every one. */
async function asked(
  s: Awaited<ReturnType<typeof stoppable>>,
  skipping: boolean,
  made: (who: Harness) => Promise<string> = (who) => withPage(s, who),
) {
  const who = skipping ? s.h : await signInAsGroup(s.h, 'editor')
  const key = await made(who)
  const send = `${API}/workspaces/${key}/send`
  const path = skipping
    ? send
    : `${API}/approvals/workspace/${(await post(who, send, {})).key}/approve`
  return { key, request: { method: 'POST', path, body: skipping ? { skip: ['legal'] } : {} } }
}

describe(`a workspace approved as its server stops (${dialectUnderTest}, story 1262)`, () => {
  for (const by of ['its last approval', 'a send past every approval'] as const)
    test(`${by} is published by the next server`, async () => {
      const s = await stoppable(cleanup, true, LEGAL)
      const { key, request } = await asked(s, by !== 'its last approval')
      expect(
        await s.killed({ point: 'publish:all-written', requests: [request] }),
        s.answered(),
      ).toBe(true)
      const stands = await s.started(async (h) => {
        await h.server.runScheduledWorkspaces(new Date(Date.now() + 3_600_000))
        const { request, past } = await h.json<{
          request: { state: string; workflows: Array<{ state: string }> } | null
          past: Array<{ state: string }>
        }>(`${API}/workspaces/${key}/request`)
        const { items } = await h.json<{ items: Array<{ name: string }> }>(`${API}/changes`)
        return {
          waiting: request && [request.state, ...request.workflows.map((w) => w.state)],
          past: past.map((one) => one.state),
          published: items.filter((one) => one.name === 'Spring').length,
        }
      })
      expect(stands).toEqual({ waiting: null, past: ['published'], published: 1 })
    })

  for (const by of ['its last approval', 'a send past every approval'] as const)
    test(`${by}, waited for as a job, says how it ended once that is so`, async () => {
      const s = await stoppable(cleanup, false, LEGAL)
      const { key, request } = await asked(s, by !== 'its last approval')
      const job = 'approved-as-a-job'
      const killed = (point: StopPoint) => s.killed({ point, requests: [{ ...request, job }] })
      expect(await killed('publish:all-written'), s.answered()).toBe(true)
      const seen = await s.started(async (h) => {
        const look = async () => {
          const { items } = await h.json<{ items: Job[] }>(`${API}/changes/jobs`)
          const id = items.find((one) => one.key === job)?.id
          return h.json<Job>(`${API}/changes/jobs/${id}`)
        }
        const before = await look()
        await h.server.runScheduledWorkspaces(new Date(Date.now() + 3_600_000))
        const after = await look()
        return {
          before: [before.state, before.stage, before.problem],
          after: [after.state, after.stage, after.answer?.status, after.answer?.body.state],
          workspace: after.answer?.body.workspace?.key,
        }
      })
      expect(seen).toEqual({
        before: ['done', 'finishing', undefined],
        after: ['done', null, 200, 'published'],
        workspace: key,
      })
    })

  test('one Main has changed under since goes back to its sender with the reason', async () => {
    const s = await stoppable(cleanup, false, LEGAL)
    const type = (await new ContentTypeRepository(s.h.server.db).byAlias('contentPage'))?.key
    const saved = (name: string) => ({
      values: [{ alias: 'title', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    })
    const home = await s.h.post(`${V1}/document`, {
      documentType: { id: type },
      parent: null,
      ...saved('Home'),
    })
    expect(home.status, await home.clone().text()).toBe(201)
    const page = home.headers.get('umb-generated-resource')
    const edited = (name: string) => async (who: Harness) => {
      const { key } = await post(who, `${API}/workspaces`, { name })
      const put = await who.call(`${V1}/document/${page}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
        body: JSON.stringify(saved(name)),
      })
      expect(put.status, await put.clone().text()).toBe(200)
      return key
    }
    const first = await asked(s, true, edited('Spring'))
    const other = await asked(s, true, edited('Summer'))
    expect(
      await s.killed({ point: 'publish:all-written', requests: [first.request] }),
      s.answered(),
    ).toBe(true)
    const stands = await s.started(async (h) => {
      const sent = await h.post(other.request.path, other.request.body)
      expect(sent.status, await sent.clone().text()).toBe(201)
      await h.server.runScheduledWorkspaces(new Date(Date.now() + 3_600_000))
      const { request, past } = await h.json<{
        request: unknown
        past: Array<{ state: string; outcome: string }>
      }>(`${API}/workspaces/${first.key}/request`)
      return { request, state: past[0]?.state, outcome: past[0]?.outcome }
    })
    expect(stands).toEqual({
      request: null,
      state: 'sent-back',
      outcome: expect.stringMatching(/^Approved, but Main changed while it waited: /),
    })
  })

  test('one that is still being published isn’t published twice', async () => {
    const s = await stoppable(cleanup, true, LEGAL)
    const { key, request } = await asked(s, true)
    let meantime: Promise<unknown> | undefined
    const answer = await meanwhile(
      'publish:all-written',
      async () => {
        meantime = s.h.server.runScheduledWorkspaces(new Date(Date.now() + 3_600_000))
        await Bun.sleep(500)
      },
      () => s.h.post(request.path, request.body),
    )
    expect(answer.status, await answer.clone().text()).toBe(201)
    await meantime
    const { past } = await s.h.json<{ past: Array<{ state: string }> }>(
      `${API}/workspaces/${key}/request`,
    )
    expect(past.map((one) => one.state)).toEqual(['published'])
    const { items } = await s.h.json<{ items: Array<{ name: string }> }>(`${API}/changes`)
    expect(items.filter((one) => one.name === 'Spring')).toHaveLength(1)
  })
})
