/**
 * Story 825: an extension's saved settings are what it runs with on every server of the
 * site, with no restart: its process is replaced where the stored settings are not those
 * it started with.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  appendCacheInstruction,
  connect,
  ExtensionSettingRepository,
  latestCacheInstructionId,
} from '@crombolo/data'
import {
  localBundleAdmin,
  REMOTE_API_PATH,
  restartPending,
  type ServerHandle,
} from '@crombolo/server'
import { siteDeclaring } from './support/bundles.ts'
import { type TreeSite, treeSite, writeTreeSchema } from './support/content-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  bootServer,
  giveAdminsInstallCode,
  type Harness,
  type HarnessOptions,
  ORIGIN,
} from './support/harness.ts'

const KEY = 'a-secret-key-that-is-long-enough-to-use-0123'
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const REMOTE = {
  enabled: true,
  environment: 'production',
  protected: false,
  approvals: false,
  maxUploadBytes: 1024 ** 2,
  access: 'all',
} as const

const sites: TreeSite[] = []
const servers: ServerHandle[] = []
afterEach(async () => {
  while (servers.length > 0)
    await servers
      .pop()
      ?.close()
      .catch(() => {})
  while (sites.length > 0) await sites.pop()?.close()
})

/** Answers its process and what it was started with; one region stops it starting. */
const LIVE = `import { route } from '@crombolo/extension'

export function live(settings) {
  if (settings.region === 'nowhere') throw new Error('there is no such region')
  return {
    id: 'live',
    section: 'settings',
    routes: [
      route('/live/state', { GET: () => Response.json({ pid: Deno.pid, settings }) }),
      route('/live/slow', {
        GET: async () => {
          await new Promise((done) => setTimeout(done, 2500))
          return Response.json({ pid: Deno.pid, settings })
        },
      }),
    ],
  }
}
`

function liveSite(): string {
  return writeTreeSchema(
    siteDeclaring('extension-settings-live', {
      '@acme/live': {
        json: {
          exports: './index.js',
          crombolo: {
            id: 'live',
            name: 'Live',
            server: 'live',
            root: { path: '/live', type: 'contentPage' },
            permissions: { 'routes.public': 'Answers on the site' },
            settings: {
              region: { label: 'Region', type: 'text', default: 'uk' },
              token: { label: 'Token', type: 'text', secret: true },
            },
          },
        },
        files: { 'index.js': LIVE },
      },
    }),
  )
}

async function boot(config: Record<string, unknown> = {}) {
  const root = liveSite()
  const sqliteFile = join(root, 'site.sqlite')
  const shared = { siteDir: root, sqliteFile, secretKey: KEY, workspaces: true, remote: REMOTE }
  const site = await treeSite({ root, config: { ...shared, nodeId: 'node-a', ...config } as never })
  sites.push(site)
  const another = async (server?: HarnessOptions['server']) => {
    const node = await bootServer({
      server,
      keepDatabase: true,
      config: {
        ...shared,
        nodeId: 'node-b',
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        componentsCacheDir: join(root, '.crombolo-b'),
        ...config,
      } as never,
    })
    servers.push(node)
    return node
  }
  return { root, h: site.h, another }
}

interface State {
  pid: number
  settings: { region?: string; token?: string }
}
const stateOf = async (node: ServerHandle): Promise<State | undefined> => {
  const response = await node.fetch(new Request(`${ORIGIN}/live/state`))
  return response.status === 200 ? ((await response.json()) as State) : undefined
}

const grant = async (h: Harness) => {
  const answer = await h.post(`${BACKOFFICE}/crombolo/api/bundles/grant`, {
    id: 'live',
    grant: ['routes.public'],
  })
  expect(answer.status, await answer.clone().text()).toBe(200)
}

const save = async (h: Harness, values: Record<string, unknown>, workspace?: string) => {
  const response = await h.call(`${BACKOFFICE}/crombolo/api/bundles/settings`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(workspace ? { 'crombolo-workspace': workspace } : {}),
    },
    body: JSON.stringify({ id: 'live', values }),
  })
  expect(response.status, await response.clone().text()).toBe(200)
  return (await response.json()) as { ok: boolean; message: string; couldNotStart?: string }
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

/** Waits for something a server does when it hears, polling it now and then. */
async function eventually<T>(read: () => Promise<T> | T, done: (value: T) => boolean): Promise<T> {
  let value = await read()
  for (let i = 0; i < 60 && !done(value); i++) {
    await Bun.sleep(250)
    value = await read()
  }
  return value
}

describe(`two servers on one database (${dialectUnderTest})`, () => {
  test('a saved setting, a secret one included, is what both run with, and no restart is waited for', async () => {
    const { root, h, another } = await boot()
    await grant(h)
    const b = await another()
    const before = [await stateOf(h.server), await stateOf(b)]
    expect(before.map((state) => state?.settings.region)).toEqual(['uk', 'uk'])

    const saved = await save(h, { region: 'eu', token: 's3cret' })
    expect(saved).toEqual({ ok: true, message: "Live's settings are saved." })
    const wanted = { region: 'eu', token: 's3cret' }
    expect((await stateOf(h.server))?.settings).toEqual(wanted)
    await b.poll()
    const there = await eventually(
      () => stateOf(b),
      (state) => state?.settings.region === 'eu',
    )
    expect(there?.settings).toEqual(wanted)
    expect(restartPending(root)).toBeUndefined()

    for (const state of before)
      expect(
        await eventually(
          () => alive(state?.pid as number),
          (running) => !running,
        ),
      ).toBe(false)

    // What the other server hears never says what was saved.
    const rows = await h.server.db.q.selectFrom('cache_instruction').selectAll().execute()
    const told = rows.filter((row) => row.kind === 'extensions')
    expect(told.length).toBeGreaterThan(0)
    for (const row of told) expect(JSON.parse(String(row.payload))).toEqual({ id: 'live' })
  }, 120_000)

  test('a server that hears twice, or of nothing new, leaves its process be', async () => {
    const { h, another } = await boot()
    await grant(h)
    await save(h, { region: 'eu' })
    const b = await another()
    const running = (await stateOf(b))?.pid
    for (let i = 0; i < 2; i++)
      await appendCacheInstruction(h.server.db, { kind: 'extensions', payload: { id: 'live' } })
    await b.poll()
    await save(h, { region: 'eu' })
    await b.poll()
    await Bun.sleep(1500)
    expect((await stateOf(b))?.pid).toBe(running as number)
  }, 120_000)

  test('two saves in quick succession leave one process on each, with the last', async () => {
    const { h, another } = await boot()
    await grant(h)
    const b = await another()
    const seen = new Set([(await stateOf(h.server))?.pid, (await stateOf(b))?.pid])
    const saves = [save(h, { region: 'eu' })]
    await Bun.sleep(50)
    saves.push(save(h, { region: 'us' }))
    void b.poll()
    await Promise.all(saves)
    seen.add((await stateOf(h.server))?.pid)
    expect((await stateOf(h.server))?.settings.region).toBe('us')
    await b.poll()
    const there = await eventually(
      async () => {
        const state = await stateOf(b)
        seen.add(state?.pid)
        return state
      },
      (state) => state?.settings.region === 'us',
    )
    expect(there?.settings.region).toBe('us')
    const last = [(await stateOf(h.server))?.pid, there?.pid]
    const others = [...seen].filter((pid) => pid !== undefined && !last.includes(pid)) as number[]
    expect(
      await eventually(
        () => others.filter(alive),
        (left) => left.length === 0,
      ),
    ).toEqual([])
    expect(last.every((pid) => alive(pid as number))).toBe(true)
  }, 120_000)

  test('a setting saved in a workspace reaches both once it is published, not before', async () => {
    const { root, h, another } = await boot()
    await grant(h)
    const b = await another()
    const before = [(await stateOf(h.server))?.pid, (await stateOf(b))?.pid]
    const opened = await h.post(WORKSPACES, { name: 'Region' })
    const { key } = (await opened.json()) as { key: string }
    await save(h, { region: 'eu' }, key)
    await b.poll()
    await Bun.sleep(1000)
    expect([(await stateOf(h.server))?.pid, (await stateOf(b))?.pid]).toEqual(before)

    const published = await h.post(`${WORKSPACES}/${key}/publish`, {})
    expect(published.status, await published.clone().text()).toBeLessThan(300)
    for (const node of [h.server, b]) {
      await node.poll()
      const state = await eventually(
        () => stateOf(node),
        (now) => now?.settings.region === 'eu',
      )
      expect(state?.settings.region).toBe('eu')
    }
    expect(restartPending(root)).toBeUndefined()
  }, 120_000)

  test('one saved while the other server starts reaches it', async () => {
    const { root, h, another } = await boot()
    await grant(h)
    let there: State['settings'] | undefined
    // Its extensions have started by the time it opens the database.
    const b = await another({
      openDatabase: async () => {
        await save(h, { region: 'eu' })
        return connect({ dialect: dialectUnderTest, file: join(root, 'site.sqlite') })
      },
    })
    await eventually(
      async () => (there = (await stateOf(b))?.settings),
      (now) => now?.region === 'eu',
    )
    expect(there?.region).toBe('eu')
  }, 120_000)

  test('one whose instruction was cleared before a server read it reaches it', async () => {
    const { h, another } = await boot()
    await grant(h)
    const b = await another()
    // At once: the other server is woken by each it can read, and would have missed none.
    await h.server.db.transaction(async (tx) => {
      await new ExtensionSettingRepository(tx).set('live', 'region', 'eu', null)
      for (let i = 0; i < 3; i++)
        await appendCacheInstruction(tx, { kind: 'extensions', payload: { id: 'another' } })
      const last = await latestCacheInstructionId(tx)
      await tx.q.deleteFrom('cache_instruction').where('id', '<', last).execute()
    })
    await b.poll()
    const there = await eventually(
      () => stateOf(b),
      (state) => state?.settings.region === 'eu',
    )
    expect(there?.settings.region).toBe('eu')
  }, 120_000)
})

describe(`settings saved while the site runs (${dialectUnderTest})`, () => {
  test('a request it is answering is answered, by the process that took it', async () => {
    const { h } = await boot()
    await grant(h)
    const first = (await stateOf(h.server)) as State
    const slow = h.server.fetch(new Request(`${ORIGIN}/live/slow`))
    await Bun.sleep(300)
    await save(h, { region: 'eu' })
    expect((await stateOf(h.server))?.settings.region).toBe('eu')
    const answered = await slow
    expect(answered.status).toBe(200)
    expect(await answered.json()).toEqual(first as never)
    expect(
      await eventually(
        () => alive(first.pid),
        (running) => !running,
      ),
    ).toBe(false)
  }, 90_000)

  test('its routes answer throughout', async () => {
    const { h } = await boot()
    await grant(h)
    let saving = true
    const answers: number[] = []
    const asking = (async () => {
      while (saving) {
        answers.push((await h.server.fetch(new Request(`${ORIGIN}/live/state`))).status)
        await Bun.sleep(1)
      }
    })()
    await save(h, { region: 'eu' })
    await save(h, { region: 'us' })
    saving = false
    await asking
    expect(answers.length).toBeGreaterThan(0)
    expect(answers.filter((status) => status !== 200)).toEqual([])
  }, 90_000)

  test('one that does not start with them says why, and keeps them; put right, it starts', async () => {
    const { h } = await boot()
    await grant(h)
    const pid = (await stateOf(h.server))?.pid as number
    const { key } = (await (await h.post(WORKSPACES, { name: 'Region' })).json()) as { key: string }
    expect(await save(h, { region: 'nowhere' }, key)).toMatchObject({ ok: true })
    const published = await h.post(`${WORKSPACES}/${key}/publish`, {})
    expect(await published.json()).toMatchObject({
      ok: true,
      warnings: ["Live's settings are saved. It could not start: there is no such region"],
    })
    expect((await new ExtensionSettingRepository(h.server.db).of('live')).region).toBe('nowhere')
    const listed = await h.json<{ items: { id: string; couldNotStart?: string }[] }>(
      `${BACKOFFICE}/crombolo/api/bundles/installed`,
    )
    expect(listed.items.find((item) => item.id === 'live')?.couldNotStart).toContain(
      'there is no such region',
    )
    expect((await h.server.fetch(new Request(`${ORIGIN}/live/state`))).status).toBe(404)
    expect(
      await eventually(
        () => alive(pid),
        (running) => !running,
      ),
    ).toBe(false)

    expect((await save(h, { region: 'eu' })).couldNotStart).toBeUndefined()
    expect((await stateOf(h.server))?.settings.region).toBe('eu')
  }, 90_000)

  test('one off, or not granted, stays so, and starts with them later', async () => {
    const { root, h } = await boot()
    expect(await save(h, { region: 'eu' })).toEqual({
      ok: true,
      message: "Live's settings are saved.",
    })
    expect(await stateOf(h.server)).toBeUndefined()
    await grant(h)
    expect((await stateOf(h.server))?.settings.region).toBe('eu')
    await h.post(`${BACKOFFICE}/crombolo/api/bundles/disable`, { id: 'live' })
    await save(h, { region: 'us' })
    expect((await h.server.fetch(new Request(`${ORIGIN}/live/state`))).status).toBe(503)
    await h.post(`${BACKOFFICE}/crombolo/api/bundles/enable`, { id: 'live' })
    expect((await stateOf(h.server))?.settings.region).toBe('us')
    expect(restartPending(root)).toBeUndefined()
  }, 90_000)

  test('a host setting them over the remote does the same', async () => {
    const { h } = await boot()
    await grant(h)
    await giveAdminsInstallCode(h)
    const response = await h.call(
      `${REMOTE_API_PATH}/environments/production/installed/live/settings`,
      {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ values: { token: 's3cret' } }),
      },
    )
    expect(response.status, await response.clone().text()).toBe(200)
    expect(await response.json()).toEqual({ ok: true, message: "Live's settings are saved." })
    expect((await stateOf(h.server))?.settings.token).toBe('s3cret')
  }, 90_000)

  test('set on the site’s machine, a server running there hears', async () => {
    const { root, h } = await boot()
    await grant(h)
    const admin = await localBundleAdmin(h.server.db, h.server.config)
    const actor = { id: null, name: 'someone', email: null, isAdmin: true, source: 'cli' as const }
    expect(await admin.setSettings(actor, 'live', { region: 'eu' })).toEqual({
      status: 200,
      ok: true,
      message: "Live's settings are saved.",
    })
    await h.server.poll()
    const state = await eventually(
      () => stateOf(h.server),
      (now) => now?.settings.region === 'eu',
    )
    expect(state?.settings.region).toBe('eu')
    expect(restartPending(root)).toBeUndefined()
  }, 90_000)

  test('one the site’s own code imports waits for a restart, saved or published', async () => {
    const { root, h } = await boot({
      bundles: [{ id: 'live', section: 'settings', capabilities: [], routes: [] }],
    })
    const { key } = (await (await h.post(WORKSPACES, { name: 'Region' })).json()) as { key: string }
    await save(h, { region: 'eu' }, key)
    expect(restartPending(root)).toBeUndefined()
    const published = await h.post(`${WORKSPACES}/${key}/publish`, {})
    expect(published.status, await published.clone().text()).toBeLessThan(300)
    expect(restartPending(root)?.reasons).toEqual(['Settings of live changed'])
    expect((await save(h, { region: 'us' })).ok).toBe(true)
    expect(restartPending(root)?.reasons).toHaveLength(2)
  }, 90_000)

  test('with a new version installed and waiting for a restart, they wait for it too', async () => {
    const { root, h } = await boot()
    await grant(h)
    const pid = (await stateOf(h.server))?.pid
    const file = join(root, 'extensions', 'live', 'node_modules', '@acme', 'live', 'package.json')
    const json = JSON.parse(readFileSync(file, 'utf8')) as { version: string }
    writeFileSync(file, JSON.stringify({ ...json, version: '1.1.0' }))
    expect((await save(h, { region: 'eu' })).ok).toBe(true)
    expect(await stateOf(h.server)).toMatchObject({ pid, settings: { region: 'uk' } })
  }, 90_000)
})
