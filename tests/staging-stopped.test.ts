/**
 * A new workspace that a staging or an undo was filling as its server stopped is taken away
 * (story 1257): nobody is left with a part of a change that looks like all of it.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, ORIGIN } from './support/harness.ts'
import type { Cleanup } from './support/one-language-sites.ts'
import type { stoppable, WhatStops } from './support/stops.ts'
import { twoChanged as changed, openOnes } from './support/two-changed.ts'

setDefaultTimeout(600_000)

const API = `${BACKOFFICE}/crombolo/api`

const cleanup: Cleanup = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

const twoChanged = (beside: boolean) => changed(cleanup, beside)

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
        'Revert of Spring',
      )
    })
  })
