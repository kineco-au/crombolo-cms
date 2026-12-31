/**
 * Story 1220: a change with the site's own code in it is published and undone only where the
 * servers running share the folder it is written in.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { DbDate, type ServerIdentity, touchServer } from '@crombolo/data'
import { VERSION } from '@crombolo/server'
import { ensurePlace } from '../packages/server/src/journal.ts'
import { dialectUnderTest } from './support/db.ts'
import { CARD, type DeployingSite, deployingSite, deployment } from './support/deploying-site.ts'
import { BACKOFFICE } from './support/harness.ts'

const ROUTE = `export default { path: '/api/hello', GET: () => new Response('hello') }\n`
const APART = 'This site’s servers don’t share a folder'
const EARLIER = 'A server of this site still runs an earlier release'

let site: DeployingSite
let here: string

beforeAll(async () => {
  site = await deployingSite({ files: { 'package.json': '{ "name": "site" }\n' } })
  here = ensurePlace(site.root) as string
}, 60_000)
afterAll(() => site.close())
beforeEach(() => site.h.server.db.q.deleteFrom('server').execute())

const running = async (nodeId: string, more: Partial<ServerIdentity> & { place?: string }) =>
  touchServer(site.h.server.db, {
    nodeId,
    version: '1',
    revision: '1',
    role: 'all',
    cromboloVersion: VERSION,
    ...more,
  })
const lastSeen = (nodeId: string, ago: number) =>
  site.h.server.db.q
    .updateTable('server')
    .set({ last_seen: DbDate.toDb(new Date(Date.now() - ago)) as never })
    .where('node_id', '=', nodeId)
    .execute()

const holding = async (path: string, text: string) => {
  const made = await site.ok(await site.send('POST', site.workspaces, { name: `With ${path}` }))
  const { key } = (await made.json()) as { key: string }
  await site.ok(
    await site.send('PUT', `${site.workspaces}/${key}/site-files`, {
      path,
      text: `${text}// ${key}\n`,
    }),
  )
  return key
}
const publish = async (key: string, rehearse = false) => {
  const answered = await site.send('POST', `${site.workspaces}/${key}/publish`, { rehearse })
  return {
    status: answered.status,
    ...((await answered.json()) as { changeId?: string; blockers?: string[] }),
  }
}
const written = () => existsSync(join(site.root, 'routes', 'hello.ts'))

describe(`the site's own code on several servers (${dialectUnderTest})`, () => {
  test.each([
    ['in another folder', { place: crypto.randomUUID() }, APART],
    ['whose folder has no id, as one that only serves the site', { role: 'web' }, APART],
    ['of an earlier release, which says no folder', { cromboloVersion: '0.1.0' }, EARLIER],
  ])('a publish is refused beside a server %s, with nothing written', async (_what, more, says) => {
    await running('other', more)
    const key = await holding('routes/hello.ts', ROUTE)
    for (const rehearse of [true, false]) {
      const refused = await publish(key, rehearse)
      expect(refused.status).toBe(409)
      expect(refused.blockers).toEqual([expect.stringContaining(says)])
      expect(refused.blockers?.[0]).toContain('routes/hello.ts')
    }
    expect(written()).toBe(false)
  })

  test('one that shares the folder, and one that has stopped, stand in nobody’s way', async () => {
    await running('beside', { place: here })
    await running('stopped', { place: crypto.randomUUID() })
    await running('stopped-earlier', { cromboloVersion: '0.1.0' })
    await lastSeen('stopped', 120_000)
    await lastSeen('stopped-earlier', 120_000)
    const done = await publish(await holding('routes/hello.ts', ROUTE))
    expect(done.status, JSON.stringify(done)).toBe(200)
    expect(written()).toBe(true)

    await running('other', { place: crypto.randomUUID() })
    const undo = `${BACKOFFICE}/crombolo/api/changes/${done.changeId}/revert`
    const refused = await site.send('POST', undo, {})
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain(APART)
    expect(written()).toBe(true)

    await lastSeen('other', 120_000)
    await site.ok(await site.send('POST', undo, {}))
    expect(written()).toBe(false)
  })

  test('templates are published whatever the servers share', async () => {
    await running('other', { place: crypto.randomUUID() })
    const bytes = await deployment(site.h, (files) => {
      files.set(CARD, 'export const Card = () => <b>Card</b>\n')
    })
    const { status, body } = await site.apply(bytes, { workspace: 'Card', aside: true })
    expect(status, JSON.stringify(body)).toBe(200)
    const done = await publish(body.workspace?.key as string)
    expect(done.status, JSON.stringify(done)).toBe(200)
  })
})
