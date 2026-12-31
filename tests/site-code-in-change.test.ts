/**
 * Story 1220: a site's config and server code go in the change an import makes, are published and
 * undone with it, and say the site waits for a restart; packages it can't install are refused.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { restartPending, siteStatus } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { type DeployingSite, deployingSite, deployment } from './support/deploying-site.ts'
import { BACKOFFICE, signInAsGroup, V1 } from './support/harness.ts'

const CONFIG = (name: string) => `export default { siteName: '${name}' }\n`
const ROUTE = `export default { path: '/api/hello', GET: () => new Response('hello') }\n`
const WAITS = 'Its code takes effect once the site restarts.'
const ONLY_ADMIN = 'Only an administrator publishes a change to the site’s own code or settings.'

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
    const undone = await site.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${answer.changeId}/revert`,
      {},
    )
    const back = (await undone.json()) as { warnings?: string[] }
    expect(undone.status, JSON.stringify(back)).toBe(200)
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

  test('undoing one is refused where they can’t be installed again', async () => {
    const lock = join(site.root, 'bun.lock')
    writeFileSync(lock, 'first\n')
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
        text: 'second\n',
      }),
    )
    const published = await site.send('POST', `${site.workspaces}/${key}/publish`, {})
    const { changeId } = (await published.json()) as { changeId: string }
    expect(published.status).toBe(200)
    config().runtimeInstalls = false
    const refused = await site.send(
      'POST',
      `${BACKOFFICE}/crombolo/api/changes/${changeId}/revert`,
      {},
    )
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('a change to bun.lock can’t be published here')
    expect(site.text('bun.lock')).toBe('second\n')
    expect(site.text('crombolo.config.ts')).toContain('With a lock')
  })
})

describe('who publishes a site’s own code', () => {
  test('in a workspace, an administrator, whatever else somebody may do', async () => {
    const made = await site.ok(await site.send('POST', site.workspaces, { name: 'By whom' }))
    const { key } = (await made.json()) as { key: string }
    await site.ok(
      await site.send('PUT', `${site.workspaces}/${key}/site-files`, {
        path: 'crombolo.config.ts',
        text: CONFIG('By whom'),
      }),
    )
    const editor = await signInAsGroup(site.h, 'editor')
    const { id } = await editor.json<{ id: string }>(`${V1}/user/current`)
    await site.ok(await site.send('POST', `${site.workspaces}/${key}/members`, { userKey: id }))
    const refused = await editor.call(`${site.workspaces}/${key}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    expect(refused.status).toBe(403)
    expect(((await refused.json()) as { refusals: string[] }).refusals).toContain(ONLY_ADMIN)
    const { status, says } = await site.publish(key)
    expect(status, says).toBe(200)
  })
})
