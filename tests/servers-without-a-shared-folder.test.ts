/**
 * Story 1220: a change with the site's own code in it is published and undone only where the
 * servers running share the folder it is written in.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { DbDate, type ServerIdentity, touchServer } from '@crombolo/data'
import { VERSION } from '@crombolo/server'
import { ensurePlace } from '../packages/server/src/journal.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  type Applied,
  CARD,
  type DeployingSite,
  deployingSite,
  deployment,
} from './support/deploying-site.ts'
import { BACKOFFICE } from './support/harness.ts'
import { writeFiles } from './support/schema-files.ts'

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

const running = async (nodeId: string, more: Partial<ServerIdentity>) =>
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
const publish = async (key: string, rehearse = false, accept: string[] = []) => {
  const answered = await site.send('POST', `${site.workspaces}/${key}/publish`, {
    rehearse,
    accept,
  })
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
    const asked = await site.ok(await site.send('POST', undo, {}))
    const { change } = (await asked.json()) as { change: { key: string } }
    const refused = await publish(change.key, false, ['file-removed'])
    expect(refused.status).toBe(409)
    expect(JSON.stringify(refused)).toContain(APART)
    expect(written()).toBe(true)

    await lastSeen('other', 120_000)
    const undone = await publish(change.key, false, ['file-removed'])
    expect(undone.status, JSON.stringify(undone)).toBe(200)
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

const LEFT =
  'This site’s servers don’t share a folder, so its code was left out. Put it on each server.'
const CODE = {
  'code/crombolo.config.ts': "export default { siteName: 'Deployed' }\n",
  'code/routes/deployed.ts': ROUTE,
  'code/package.json': '{ "name": "site", "dependencies": { "ky": "^1.0.0" } }\n',
}
type Answer = Applied & {
  notStaged?: string[]
  notes?: string[]
  publishedToMain?: unknown
  rest?: unknown
  code?: unknown
  codeLeftOut?: { files: string[]; says: string } | null
}

describe(`a deploy to several servers (${dialectUnderTest})`, () => {
  const card = (says: string) => `export const Card = () => <p>${says}</p>\n`
  const sent = (files: Record<string, string>) =>
    deployment(site.h, (all) => {
      for (const [path, text] of Object.entries(files)) all.set(path, text)
    })
  const deploy = async (files: Record<string, string>, more: Record<string, unknown> = {}) => {
    const { status, body } = await site.apply(await sent(files), {
      workspace: undefined,
      new: undefined,
      deploys: true,
      publish: true,
      ...more,
    })
    return { status, body: body as Answer }
  }

  test('beside one in another folder it publishes the rest and names the code it leaves out', async () => {
    await running('other', { place: crypto.randomUUID() })
    const packages = site.text('package.json')
    const files = { [CARD]: card('Deployed'), ...CODE }
    const left = { files: Object.keys(CODE).sort(), says: LEFT }
    const checked = await deploy(files, { dryRun: true })
    expect(checked.status, JSON.stringify(checked.body)).toBe(200)
    expect(checked.body.codeLeftOut).toEqual(left)
    expect(checked.body.code).not.toContainEqual(
      expect.objectContaining({ path: 'code/crombolo.config.ts' }),
    )

    const { status, body } = await deploy(files)
    expect(status, JSON.stringify(body)).toBe(200)
    expect(body.publishedToMain).toBeTruthy()
    expect(body.codeLeftOut).toEqual(left)
    expect(body.rest).toBeUndefined()
    expect(site.text(CARD)).toBe(card('Deployed'))
    expect(site.text('package.json')).toBe(packages)
    expect(existsSync(join(site.root, 'crombolo.config.ts'))).toBe(false)
    expect(existsSync(join(site.root, 'routes', 'deployed.ts'))).toBe(false)
  })

  test('where nothing is installed while it runs, it is refused for a template too', async () => {
    await running('other', { place: crypto.randomUUID() })
    const config = site.h.server.config as { runtimeInstalls: boolean }
    const before = site.text(CARD)
    config.runtimeInstalls = false
    try {
      for (const dryRun of [true, false]) {
        const { status, body } = await deploy({ [CARD]: card('Refused'), ...CODE }, { dryRun })
        expect(status).toBe(409)
        expect(body as unknown).toMatchObject({ code: 'installs-elsewhere', items: [CARD] })
      }
    } finally {
      config.runtimeInstalls = true
    }
    expect(site.text(CARD)).toBe(before)
  })

  test('an import into a workspace leaves it out too, by name and with the reason', async () => {
    await running('other', { place: crypto.randomUUID() })
    const { status, body } = await site.apply(await sent({ [CARD]: card('Imported'), ...CODE }), {
      workspace: 'Imported',
      aside: true,
    })
    expect(status, JSON.stringify(body)).toBe(200)
    const answer = body as Answer
    expect(answer.notStaged?.sort()).toEqual(Object.keys(CODE).sort())
    expect(answer.notes).toContain(LEFT)
    const held = (await site.diff(body.workspace?.key as string)).files.map((f) => f.path)
    expect(held).toEqual([CARD])
  })

  test('one with nothing but code says that it left it out', async () => {
    await running('other', { place: crypto.randomUUID() })
    const { status, body } = await deploy({ 'code/routes/deployed.ts': ROUTE })
    expect(status, JSON.stringify(body)).toBe(200)
    expect(body.publishedToMain).toBeFalsy()
    expect(body.codeLeftOut).toEqual({ files: ['code/routes/deployed.ts'], says: LEFT })
    expect(body.notes).toContain(LEFT)
  })

  test('code already on the server that takes it is not in the change, so nothing is left out', async () => {
    await running('other', { place: crypto.randomUUID() })
    writeFiles(site.root, { 'routes/deployed.ts': ROUTE })
    const { status, body } = await deploy({
      [CARD]: card('Code first'),
      'code/routes/deployed.ts': ROUTE,
    })
    expect(status, JSON.stringify(body)).toBe(200)
    expect(body.publishedToMain).toBeTruthy()
    expect(body.codeLeftOut).toBeNull()
    expect(site.text(CARD)).toBe(card('Code first'))
    rmSync(join(site.root, 'routes', 'deployed.ts'))
  })

  test('beside one of an earlier release it is refused whole', async () => {
    await running('other', { cromboloVersion: '0.1.0' })
    const { body } = await deploy({
      [CARD]: card('Too early'),
      'code/routes/deployed.ts': ROUTE,
    })
    expect(body.publishedToMain).toBeFalsy()
    expect(JSON.stringify(body.notSent)).toContain(EARLIER)
    expect(site.text(CARD)).toBe(card('Code first'))
  })
})
