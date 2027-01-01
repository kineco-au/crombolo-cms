/**
 * Settings an extension can't start with, published from a workspace (story 1119): the check
 * before the publish names it, the publish goes through and names it, and the command prints it.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { REMOTE_API_PATH, type ServerHandle } from '@crombolo/server'
import { jsonOf, type WorkSite } from '../packages/cli/src/support/work-site.ts'
import { publishWorkspaces } from '../packages/cli/src/support/workspace-commands.ts'
import { siteDeclaring } from './support/bundles.ts'
import { type TreeSite, treeSite, writeTreeSchema } from './support/content-tree.ts'
import {
  BACKOFFICE,
  bootServer,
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

describe('settings an extension cannot start with, published', () => {
  const SAID = "Live's settings are saved. It could not start: there is no such region"

  async function changed(region: string) {
    const { h } = await boot()
    await grant(h)
    const opened = await h.post(WORKSPACES, { name: 'Region' })
    const { key } = (await opened.json()) as { key: string }
    await save(h, { region }, key)
    const publish = async (body: Record<string, unknown>) => {
      const answer = await h.post(`${WORKSPACES}/${key}/publish`, body)
      expect(answer.status, await answer.clone().text()).toBe(200)
      return ((await answer.json()) as { warnings?: string[] }).warnings ?? []
    }
    return { h, key, publish }
  }

  test('the check names it with the one running left alone, and the publish goes through and names it', async () => {
    const { h, publish } = await changed('nowhere')
    const running = await stateOf(h.server)
    expect(running?.settings.region).toBe('uk')
    for (const _ of [1, 2]) expect(await publish({ rehearse: true })).toEqual([SAID])
    expect(await stateOf(h.server)).toEqual(running)

    expect(await publish({})).toEqual([SAID])
    const listed = await h.json<{ items: { id: string; couldNotStart?: string }[] }>(
      `${BACKOFFICE}/crombolo/api/bundles/installed`,
    )
    expect(listed.items.find((item) => item.id === 'live')?.couldNotStart).toContain(
      'there is no such region',
    )
    expect(await stateOf(h.server)).toBeUndefined()
  }, 90_000)

  test('one that starts with them runs with them once the publish answers, and nothing is said', async () => {
    const { h, publish } = await changed('fr')
    expect(await publish({ rehearse: true })).toEqual([])
    expect((await stateOf(h.server))?.settings.region).toBe('uk')
    expect(await publish({})).toEqual([])
    expect((await stateOf(h.server))?.settings.region).toBe('fr')
  }, 90_000)

  test('crombolo workspace publish prints it, before with --dry-run and after', async () => {
    const { h, key } = await changed('nowhere')
    const said: string[] = []
    const io = { say: (line = '') => void said.push(line) } as unknown as Parameters<
      typeof publishWorkspaces
    >[0]
    await publishWorkspaces(io, siteOf(h), [key], { 'dry-run': true })
    expect(said.join('\n')).toContain(SAID)
    said.length = 0
    await publishWorkspaces(io, siteOf(h), [key], { yes: true })
    expect(said.join('\n')).toContain(SAID)
  }, 90_000)
})

/** The site as the command line reaches it. */
const siteOf = (h: Harness): WorkSite => {
  const call: WorkSite['call'] = (method, path, body) =>
    h.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { cookie: h.cookie(), 'content-type': 'application/json' },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  return {
    kind: 'hosted',
    site: 'live.example',
    environment: 'production',
    link: { name: 'live', address: 'https://live.example', environment: 'production' },
    where: () => 'live.example › production (main)',
    call,
    json: async (method, path, body) => jsonOf(await call(method, path, body)),
    offers: () => true,
    close: async () => {},
  }
}
