/**
 * A job whose server is killed (story 1257): done where its change is in Main or its workspace is
 * there, and failed with nothing changed where not, for whoever asks the server started after it.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { StopPoint } from '@crombolo/core'
import { ContentTypeRepository, WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signInAsGroup, V1 } from './support/harness.ts'
import type { Cleanup } from './support/one-language-sites.ts'
import { stoppable } from './support/stops.ts'
import { openOnes, twoChanged } from './support/two-changed.ts'

setDefaultTimeout(600_000)

const API = `${BACKOFFICE}/crombolo/api`
const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

interface Job {
  key: string
  state: string
  stage: string | null
  change?: string
  problem?: { title: string }
}

/** How the job of this key ended, asked for until it has. */
const ended = async (h: Harness, key: string): Promise<Job> => {
  for (let tries = 0; tries < 200; tries++) {
    const { items } = await h.json<{ items: Job[] }>(`${API}/changes/jobs`)
    const job = items.find((one) => one.key === key)
    if (!job) throw new Error('There is no such job')
    if (job.state !== 'running' && job.stage !== 'finishing') return job
    await Bun.sleep(100)
  }
  throw new Error('It never ended')
}

const changesOf = async (h: Harness) =>
  (await h.json<{ items: Array<{ id: string; name: string; undone?: boolean }> }>(`${API}/changes`))
    .items

const STOPPED = 'The server stopped before this finished. Nothing was changed. Try again.'

/** Every page is approved by an administrator before it is published. */
const LEGAL = {
  'components/workflows/legal.ts': `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../../components/content-types/contentPage.type.ts'
export const legal = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [contentPage] },
  stages: [{ alias: 'legal', name: 'Legal stage', approvers: ['admin'], sendBack: 'editor' }],
})
`,
}

for (const beside of [false, true])
  describe(`a job whose server is killed (${dialectUnderTest}, ${beside ? 'beside another' : 'by itself'}, story 1257)`, () => {
    test('a publish and an undo are failed before their commit, and done after it', async () => {
      const { s, workspace } = await twoChanged(cleanup, beside)
      // With a file, so that something follows the commit of each.
      const { db } = s.h.server
      const { id } = (await new WorkspaceRepository(db).byKey(workspace)) as { id: number }
      await new WorkspaceFileRepository(db).write(id, 'stylesheets/spring.css', 'p {}\n', 'none')
      let key = 0
      const killed = async (path: string, point: StopPoint) => {
        const job = `killed-job-${++key}`
        const requests = [{ method: 'POST', path: `${API}/${path}`, body: {}, job }]
        expect(await s.killed({ point, requests }), s.answered()).toBe(true)
        return s.started(async (h) => {
          const { state, problem, change } = await ended(h, job)
          return { state, title: problem?.title, change, changes: (await changesOf(h)).length }
        })
      }
      const publish = `workspaces/${workspace}/publish`
      const before = await s.started(async (h) => (await changesOf(h)).length)
      expect(await killed(publish, 'publish:all-written')).toEqual({
        state: 'failed',
        title: STOPPED,
        change: undefined,
        changes: before,
      })
      const made = await killed(publish, 'publish:to-place')
      expect(made).toMatchObject({ state: 'done', changes: before + 1 })
      expect(await killed(`changes/${made.change}/revert`, 'staging:part-written')).toMatchObject({
        state: 'failed',
        title: STOPPED,
        changes: before + 1,
      })
      expect(await s.started(openOnes)).toEqual([])
    })

    test('an undo done at once is failed before its commit, and asked for again is done', async () => {
      const s = await stoppable(cleanup, beside)
      const ok = async (method: string, path: string, body: unknown = {}) => {
        const headers = { 'content-type': 'application/json' }
        const init = { method, headers, body: JSON.stringify(body) }
        const answer = await s.h.call(`${V1}/${path}`, init)
        expect(answer.status, await answer.clone().text()).toBeLessThan(300)
      }
      // All its undo does is put a Library folder back in the recycle bin.
      const id = crypto.randomUUID()
      await ok('POST', 'element/folder', { id, name: 'Shelf', parent: null })
      await ok('PUT', `element/folder/${id}/move-to-recycle-bin`)
      await ok('PUT', `recycle-bin/element/folder/${id}/restore`, { target: null })
      const all = await changesOf(s.h)
      const change = all[0]?.id
      const undone = async (job: string, point?: StopPoint) => {
        const path = `${API}/changes/${change}/revert`
        const requests = [{ method: 'POST', path, body: {}, job }]
        const killed = await s.killed({ ...(point ? { point } : {}), requests })
        expect(killed, s.answered()).toBe(point !== undefined)
        return s.started(async (h) => {
          const { state, problem } = await ended(h, job)
          return { state, title: problem?.title, changes: (await changesOf(h)).length }
        })
      }
      expect(await undone('undo-stopped-1', 'publish:all-written')).toEqual({
        state: 'failed',
        title: STOPPED,
        changes: all.length,
      })
      expect(await undone('undo-stopped-2')).toEqual({
        state: 'done',
        title: undefined,
        changes: all.length + 1,
      })
    })

    test('a staging is failed with no workspace left, and asked for again is done', async () => {
      const { s, workspace } = await twoChanged(cleanup, beside)
      const sent = await s.h.server.fetch(
        new Request(`${ORIGIN}${API}/workspaces/${workspace}/change`, {
          headers: { authorization: `Bearer ${await s.h.bearer()}` },
        }),
      )
      expect(sent.status).toBe(200)
      const file = join(s.folder, 'change.tgz')
      writeFileSync(file, new Uint8Array(await sent.arrayBuffer()))
      expect((await s.h.del(`${API}/workspaces/${workspace}`)).status).toBeLessThan(300)
      const request = { method: 'PUT', path: `${API}/changes?stage=true`, file }
      const requests = [{ ...request, job: 'staging-stopped' }]
      expect(await s.killed({ point: 'staging:part-written', requests })).toBe(true)
      const [stopped, left] = await s.started(async (h) => [
        (await ended(h, 'staging-stopped')).state,
        await openOnes(h),
      ])
      expect([stopped, left]).toEqual(['failed', []])
      expect(await s.killed({ requests: [{ ...request, job: 'staging-again' }] })).toBe(false)
      expect(
        await s.started(async (h) => [(await ended(h, 'staging-again')).state, await openOnes(h)]),
      ).toEqual(['done', ['Spring']])
    })

    test('a publish without approval leaves its request to be approved as it was', async () => {
      const s = await stoppable(cleanup, beside, LEGAL)
      const editor = await signInAsGroup(s.h, 'editor')
      const send = (path: string, body: unknown, workspace?: string) =>
        editor.call(path, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(workspace ? { 'crombolo-workspace': workspace } : {}),
          },
          body: JSON.stringify(body),
        })
      const opened = await send(`${API}/workspaces`, { name: 'Spring' })
      const { key } = (await opened.json()) as { key: string }
      const type = (await new ContentTypeRepository(s.h.server.db).byAlias('contentPage'))?.key
      const page = {
        documentType: { id: type },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Spring' }],
      }
      expect((await send(`${V1}/document`, page, key)).status).toBe(201)
      const asked = await send(`${API}/workspaces/${key}/send`, {})
      expect(asked.status, await asked.clone().text()).toBe(201)
      // With a file, so that something follows the publish's commit.
      const { db } = s.h.server
      const { id } = (await new WorkspaceRepository(db).byKey(key)) as { id: number }
      await new WorkspaceFileRepository(db).write(id, 'stylesheets/spring.css', 'p {}\n', 'none')
      const killed = async (job: string, point: StopPoint) => {
        const path = `${API}/workspaces/${key}/without-approval`
        const requests = [{ method: 'POST', path, body: { reason: 'A recall' }, job }]
        expect(await s.killed({ point, requests }), s.answered()).toBe(true)
        return s.started(async (h) => {
          const { state, problem } = await ended(h, job)
          const said = await h.json<{
            request: { state: string; workflows: Array<{ state: string }> } | null
            past: Array<{ state: string; outcome: string | null }>
          }>(`${API}/workspaces/${key}/request`)
          return {
            job: [state, problem?.title],
            waiting: said.request && [said.request.state, said.request.workflows[0]?.state],
            past: said.past.map((one) => [one.state, one.outcome]),
          }
        })
      }
      expect(await killed('without-approval-1', 'publish:all-written')).toEqual({
        job: ['failed', STOPPED],
        waiting: ['waiting', 'waiting'],
        past: [],
      })
      expect(await killed('without-approval-2', 'publish:to-place')).toEqual({
        job: ['done', undefined],
        waiting: null,
        past: [['published', 'Not approved: published by Administrator. Reason: A recall']],
      })
    })
  })
