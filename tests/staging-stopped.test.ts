/**
 * A new workspace that a staging or an undo was filling as its server stopped is taken away
 * (story 1257): nobody is left with a part of a change that looks like all of it.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, V1 } from './support/harness.ts'
import type { Cleanup } from './support/one-language-sites.ts'
import { stoppable, type WhatStops } from './support/stops.ts'

setDefaultTimeout(600_000)

const API = `${BACKOFFICE}/crombolo/api`

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const saved = (name: string) => ({
  values: [{ alias: 'title', culture: null, segment: null, value: name }],
  variants: [{ culture: null, segment: null, name }],
})

const openOnes = async (h: Harness) =>
  (await h.json<{ items: Array<{ name: string; state: string }> }>(`${API}/workspaces`)).items
    .filter(({ name, state }) => state === 'open' && name !== 'Main')
    .map(({ name }) => name)

/** A site with two pages, and a workspace that changes both. */
async function twoChanged(beside: boolean) {
  const s = await stoppable(cleanup, beside)
  const type = (await new ContentTypeRepository(s.h.server.db).byAlias('contentPage'))?.key
  const keys: string[] = []
  for (const name of ['Home', 'About']) {
    const made = await s.h.post(`${V1}/document`, {
      documentType: { id: type },
      parent: keys[0] ? { id: keys[0] } : null,
      ...saved(name),
    })
    expect(made.status, await made.clone().text()).toBe(201)
    keys.push(made.headers.get('umb-generated-resource') as string)
  }
  const opened = await s.h.post(`${API}/workspaces`, { name: 'Spring' })
  const { key } = (await opened.json()) as { key: string }
  for (const [at, page] of keys.entries()) {
    const edited = await s.h.call(`${V1}/document/${page}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify(saved(`Spring ${at}`)),
    })
    expect(edited.status, await edited.clone().text()).toBe(200)
  }
  return { s, workspace: key }
}

type Asked = NonNullable<WhatStops['requests']>[number]

for (const beside of [false, true])
  describe(`a workspace part filled as its server is killed (${dialectUnderTest}, ${beside ? 'beside another' : 'by itself'}, story 1257)`, () => {
    /** Killed part of the way it leaves no workspace; let go on, it leaves the whole of one. */
    const whole = async (
      s: Awaited<ReturnType<typeof stoppable>>,
      request: Asked,
      name: string,
    ) => {
      expect(await s.killed({ point: 'staging:part-written', requests: [request] })).toBe(true)
      expect(await s.started(openOnes)).toEqual([])
      expect(await s.killed({ requests: [request] })).toBe(false)
      expect(await s.started(openOnes), s.answered()).toEqual([name])
    }

    test('by a staging, it is taken away', async () => {
      const { s, workspace } = await twoChanged(beside)
      const sent = await s.h.server.fetch(
        new Request(`${ORIGIN}${API}/workspaces/${workspace}/change`, {
          headers: { authorization: `Bearer ${await s.h.bearer()}` },
        }),
      )
      expect(sent.status, sent.ok ? '' : await sent.clone().text()).toBe(200)
      const file = join(s.folder, 'change.tgz')
      writeFileSync(file, new Uint8Array(await sent.arrayBuffer()))
      expect((await s.h.del(`${API}/workspaces/${workspace}`)).status).toBeLessThan(300)
      await whole(s, { method: 'PUT', path: `${API}/changes?stage=true`, file }, 'Spring')
    })

    test('by an undo made in one, it is taken away', async () => {
      const { s, workspace } = await twoChanged(beside)
      const published = await s.h.post(`${API}/workspaces/${workspace}/publish`, {})
      expect(published.status, await published.clone().text()).toBe(200)
      const { items } = await s.h.json<{ items: Array<{ id: string; name: string }> }>(
        `${API}/changes`,
      )
      const change = items.find(({ name }) => name === 'Spring')?.id
      await whole(
        s,
        {
          method: 'POST',
          path: `${API}/changes/${change}/revert`,
          body: { inWorkspace: true, accept: [] },
        },
        'Undo Spring',
      )
    })
  })
