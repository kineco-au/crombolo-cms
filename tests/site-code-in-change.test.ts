/**
 * Story 1220: a site's config and server code go in the change an import makes, are published and
 * undone with it, and say the site waits for a restart; packages it can't install are refused.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { RemotePermissions } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import { restartPending, siteStatus } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite, deployment } from './support/deploying-site.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { writeFiles } from './support/schema-files.ts'
import { undo, undone } from './support/undone.ts'

const CONFIG = (name: string) => `export default { siteName: '${name}' }\n`
const NEEDS_WORDS = '{ "name": "site", "dependencies": { "words": "file:words" } }\n'
const LOCK = (more = '') =>
  `{ "lockfileVersion": 1, "workspaces": { "": ${NEEDS_WORDS.trim()} }, "packages": { "words": ["words@file:words", {}] } }${more}\n`
const ROUTE = `export default { path: '/api/hello', GET: () => new Response('hello') }\n`
const WAITS = 'Its code takes effect once the site restarts.'

let site: DeployingSite
const config = () => site.h.server.config as { runtimeInstalls: boolean; siteDir: string }

beforeAll(async () => {
  site = await deployingSite({
    files: { 'crombolo.config.ts': CONFIG('As it was'), 'package.json': '{ "name": "site" }\n' },
  })
}, 60_000)
afterAll(() => site.close())
afterEach(() => {
  config().runtimeInstalls = true
  rmSync(join(site.root, '.crombolo', 'restart-pending.json'), { force: true })
})

const waiting = () => restartPending(site.root)?.reasons ?? []
const held = async (key: string) => (await site.diff(key)).files.map((f) => f.path).sort()

/** An import of the site with these files of its own code. */
const imported = async (workspace: string, code: Record<string, string>) => {
  const bytes = await deployment(site.h, (files) => {
    for (const [path, text] of Object.entries(code)) files.set(`code/${path}`, text)
  })
  const { status, body } = await site.apply(bytes, { workspace, aside: true })
  expect(status, JSON.stringify(body)).toBe(200)
  return body as typeof body & { notStaged: string[]; staged?: boolean }
}

describe(`a site's own code in a change (${dialectUnderTest})`, () => {
  test('an import holds the config and a route, and leaves out what is as it is here', async () => {
    const same = await imported('Same', {
      'crombolo.config.ts': CONFIG('As it was'),
      'routes/hello.ts': ROUTE,
    })
    expect(same.notStaged).toEqual([])
    expect(await held(same.workspace?.key as string)).toEqual(['site/routes/hello.ts'])
    expect(existsSync(join(site.root, 'routes', 'hello.ts'))).toBe(false)
  })

  test('its publish and its undo write them and say the site waits for a restart', async () => {
    const { workspace, notStaged } = await imported('Config', {
      'crombolo.config.ts': CONFIG('As it is'),
      'routes/hello.ts': ROUTE,
    })
    expect(notStaged).toEqual([])
    const key = workspace?.key as string
    const tried = await site.send('POST', `${site.workspaces}/${key}/publish`, { rehearse: true })
    expect(((await tried.json()) as { warnings: string[] }).warnings).toContain(WAITS)
    expect(waiting()).toEqual([])

    const published = await site.send('POST', `${site.workspaces}/${key}/publish`, {})
    const answer = (await published.json()) as { changeId: string; warnings: string[] }
    expect(published.status, JSON.stringify(answer)).toBe(200)
    expect(answer.warnings).toContain(WAITS)
    expect(site.text('crombolo.config.ts')).toContain('As it is')
    expect(site.text('routes/hello.ts')).toBe(ROUTE)
    expect(waiting()).toEqual(['crombolo.config.ts and routes/hello.ts published'])
    const said = (await siteStatus(site.h.server.config)).warnings
    expect(said.some((line) => line.includes('routes/hello.ts published'))).toBe(true)

    rmSync(join(site.root, '.crombolo', 'restart-pending.json'))
    const { change } = await undo(site.h, answer.changeId)
    expect(site.text('crombolo.config.ts')).toContain('As it is')
    expect(waiting()).toEqual([])
    const undoing = await site.send('POST', `${site.workspaces}/${change?.key}/publish`, {
      accept: ['file-removed'],
    })
    const back = (await undoing.json()) as { warnings?: string[] }
    expect(undoing.status, JSON.stringify(back)).toBe(200)
    expect(back.warnings).toContain(WAITS)
    expect(site.text('crombolo.config.ts')).toContain('As it was')
    expect(existsSync(join(site.root, 'routes', 'hello.ts'))).toBe(false)
    expect(waiting()).toHaveLength(1)
  })

  test('packages this site can’t install are refused with nothing written', async () => {
    const made = await site.ok(await site.send('POST', site.workspaces, { name: 'Packages' }))
    const { key } = (await made.json()) as { key: string }
    const carry = async (json: unknown) =>
      site.ok(
        await site.send('PUT', `${site.workspaces}/${key}/site-files`, {
          path: 'package.json',
          text: JSON.stringify(json),
        }),
      )
    config().runtimeInstalls = false
    const before = site.text('package.json')
    await carry({ name: 'site', dependencies: { ky: '^1.0.0' } })
    for (const rehearse of [true, false]) {
      const refused = await site.send('POST', `${site.workspaces}/${key}/publish`, { rehearse })
      expect(refused.status).toBe(409)
      expect(((await refused.json()) as { blockers: string[] }).blockers).toEqual([
        'This site doesn’t install packages while it runs, so a change to package.json can’t be published here.',
      ])
    }
    expect(site.text('package.json')).toBe(before)
    expect(waiting()).toEqual([])

    await carry({ name: 'site', private: true })
    const { status, says } = await site.publish(key)
    expect(status, says).toBe(200)
    expect(site.text('package.json')).toContain('private')
  })

  test('an undo isn’t published where they can’t be installed again', async () => {
    const before = site.text('package.json')
    writeFiles(site.root, {
      'words/package.json': '{ "name": "words", "version": "1.0.0" }\n',
      'package.json': NEEDS_WORDS,
      'bun.lock': LOCK(),
    })
    const made = await site.ok(await site.send('POST', site.workspaces, { name: 'Lock' }))
    const { key } = (await made.json()) as { key: string }
    await site.ok(
      await site.send('PUT', `${site.workspaces}/${key}/site-files`, {
        path: 'crombolo.config.ts',
        text: CONFIG('With a lock'),
      }),
    )
    await site.ok(
      await site.send('PUT', `${site.workspaces}/${key}/site-files`, {
        path: 'bun.lock',
        text: LOCK('\n'),
      }),
    )
    const published = await site.send('POST', `${site.workspaces}/${key}/publish`, {})
    const { changeId } = (await published.json()) as { changeId: string }
    expect(published.status).toBe(200)
    config().runtimeInstalls = false
    const undo = await site.ok(
      await site.send('POST', `${BACKOFFICE}/crombolo/api/changes/${changeId}/revert`, {}),
    )
    const { change } = (await undo.json()) as { change: { key: string } }
    const refused = await site.send('POST', `${site.workspaces}/${change.key}/publish`, {})
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('a change to bun.lock can’t be published here')
    expect(site.text('bun.lock')).toBe(LOCK('\n'))
    expect(site.text('crombolo.config.ts')).toContain('With a lock')
    writeFiles(site.root, { 'package.json': before })
  })
})

describe('who changes a site’s own code', () => {
  const NEEDS = 'needs "Install code on this site"'
  /** What a group may do, its right to install code given or taken away. */
  const installs = async (alias: string, may: boolean) => {
    const groups = new UserGroupRepository(site.h.server.db)
    const group = await groups.byAlias(alias)
    if (!group) throw new Error(`no group ${alias}`)
    const others = group.permissions.filter((p) => p !== RemotePermissions.InstallCode)
    await groups.save({
      ...group,
      permissions: may ? [...others, RemotePermissions.InstallCode] : others,
    })
  }
  const as = (person: Harness) => (method: string, path: string, body: unknown) =>
    person.call(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  const opened = async (name: string, member: string) => {
    const made = await site.ok(await site.send('POST', site.workspaces, { name }))
    const { key } = (await made.json()) as { key: string }
    await site.ok(await site.send('POST', `${site.workspaces}/${key}/members`, { userKey: member }))
    return key
  }

  test('whoever may install code puts it in a workspace, publishes it and undoes it; nobody else', async () => {
    const editor = await signInAsGroup(site.h, 'editor')
    const { id } = await editor.json<{ id: string }>(`${V1}/user/current`)
    const send = as(editor)
    const key = await opened('By an editor', id)
    const file = { path: 'routes/theirs.ts', text: ROUTE }
    const carry = () => send('PUT', `${site.workspaces}/${key}/site-files`, file)
    const publish = () => send('POST', `${site.workspaces}/${key}/publish`, {})

    const noFile = await carry()
    expect(noFile.status).toBe(403)
    expect(await noFile.text()).toContain('Install code on this site')
    await site.ok(await site.send('PUT', `${site.workspaces}/${key}/site-files`, file))
    const noPublish = await publish()
    expect(noPublish.status).toBe(403)
    expect(((await noPublish.json()) as { refusals: string[] }).refusals.join()).toContain(NEEDS)

    await installs('editor', true)
    await site.ok(await carry())
    const published = await publish()
    const { changeId } = (await published.json()) as { changeId: string }
    expect(published.status).toBe(200)
    expect(site.text('routes/theirs.ts')).toBe(ROUTE)
    const revert = () => send('POST', `${BACKOFFICE}/crombolo/api/changes/${changeId}/revert`, {})

    await installs('editor', false)
    const noUndo = await revert()
    expect(noUndo.status).toBe(403)
    expect(await noUndo.text()).toContain('Install code on this site')
    await installs('editor', true)
    await undone(editor, changeId)
    expect(existsSync(join(site.root, 'routes', 'theirs.ts'))).toBe(false)
    await installs('editor', false)
  })

  test('an administrator does without that right', async () => {
    await installs('admin', false)
    try {
      const made = await site.ok(await site.send('POST', site.workspaces, { name: 'By admin' }))
      const { key } = (await made.json()) as { key: string }
      await site.ok(
        await site.send('PUT', `${site.workspaces}/${key}/site-files`, {
          path: 'crombolo.config.ts',
          text: CONFIG('By admin'),
        }),
      )
      const published = await site.send('POST', `${site.workspaces}/${key}/publish`, {})
      const { changeId } = (await published.json()) as { changeId: string }
      expect(published.status).toBe(200)
      await undone(site.h, changeId)
    } finally {
      await installs('admin', true)
    }
  })
})
