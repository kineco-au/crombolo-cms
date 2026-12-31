/**
 * A workspace whose approval publishes it, and whose server stops between the two (story 1262):
 * the next server publishes it, as it does one with a time or in a release.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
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

describe(`a workspace approved as its server stops (${dialectUnderTest}, story 1262)`, () => {
  for (const by of ['its last approval', 'a send past every approval'] as const)
    test(`${by} is published by the next server`, async () => {
      const s = await stoppable(cleanup, true, LEGAL)
      const skipping = by !== 'its last approval'
      const who = skipping ? s.h : await signInAsGroup(s.h, 'editor')
      const key = await withPage(s, who)
      const send = `${API}/workspaces/${key}/send`
      const path = skipping
        ? send
        : `${API}/approvals/workspace/${(await post(who, send, {})).key}/approve`
      const body = skipping ? { skip: ['legal'] } : {}
      const requests = [{ method: 'POST', path, body }]
      expect(await s.killed({ point: 'publish:all-written', requests }), s.answered()).toBe(true)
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
})
