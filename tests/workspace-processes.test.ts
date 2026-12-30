/**
 * Story 378: a workspace that changed its views renders in a process of its own.
 * A template that never finishes or that crashes takes only that process with
 * it; the site's own pages go on being served. A process is stopped when idle,
 * over its memory, when its workspace closes, and past the node's limit.
 * Story 396: a process that keeps failing is listed, and logged, whichever node it
 * fails on, without the site looking unhealthy.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, WorkspaceProcessRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const PAGE_TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const enc = encodeURIComponent

async function site(settings: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-processes-'))
  dirs.push(root)
  mkdirSync(join(root, 'scripts'), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx':
      "import Heading from '../parts/heading.tsx'\nexport default () => <main><Heading /></main>\n",
    'components/parts/heading.tsx': 'export default () => <h1>Welcome</h1>\n',
    'css/site.css': 'body { color: black; }\n',
    'package.json': '{ "name": "site" }\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      // A file, so a workspace's process can open the database too.
      sqliteFile: join(root, 'site.sqlite'),
      ...settings,
    },
  })
  open.push(h)
  const db = h.server.db
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const opened = async (name: string) => {
    const response = await send('POST', WORKSPACES, { name })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string }
  }
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const created = await send('POST', `${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  expect(created.status).toBe(201)
  const home = created.headers.get('umb-generated-resource') as string
  expect(
    (await send('PUT', `${V1}/document/${home}/publish`, { publishSchedules: [{ culture: null }] }))
      .status,
  ).toBe(200)
  const sharedPage = async () => (await h.server.fetch(new Request('http://localhost/'))).text()
  const rendered = async (workspace: string) =>
    (await (await send('GET', `${WORKSPACES}/${workspace}/render?path=/`)).json()) as {
      status: string
      html?: string
      views: string
    }
  const saveView = (path: string, content: string, workspace?: string) =>
    send('PUT', `${V1}/partial-view/${enc(path)}`, { content }, workspace)
  return { h, db, root, send, opened, sharedPage, rendered, saveView }
}

const PID_VIEW = 'export default () => <h1>{String(process.pid)}</h1>\n'
const pidIn = (html = '') => Number(/<h1>(\d+)<\/h1>/.exec(html)?.[1])

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}
async function ended(pid: number) {
  for (let n = 0; n < 100 && alive(pid); n++) await Bun.sleep(20)
  return !alive(pid)
}

describe(`a workspace's own process (${dialectUnderTest})`, () => {
  test('a workspace with a changed component renders in a process of its own', async () => {
    const { h, opened, rendered, saveView } = await site()
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', PID_VIEW, sale.key)
    const own = await rendered(sale.key)
    expect(own).toMatchObject({ status: 'ok', views: 'workspace' })
    const pid = pidIn(own.html)
    expect(pid).toBe(h.server.workspaceProcesses?.pidOf(sale.key) as number)
    expect(pid).not.toBe(process.pid)
    // The same process answers again.
    expect(pidIn((await rendered(sale.key)).html)).toBe(pid)
  }, 10_000)

  test('a workspace without changed files starts no process', async () => {
    const { h, opened, rendered } = await site()
    const sale = await opened('Spring sale')
    expect(await rendered(sale.key)).toMatchObject({ status: 'ok', views: 'shared' })
    expect(h.server.workspaceProcesses?.size).toBe(0)
  })

  test('an endless loop times out, naming the workspace, and Main is served throughout', async () => {
    const { h, opened, rendered, saveView, sharedPage } = await site({ workspaceRenderSeconds: 1 })
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', 'export default () => { while (true) {} }\n', sale.key)
    const started = Date.now()
    const hanging = rendered(sale.key)
    await Bun.sleep(100)
    expect(await sharedPage()).toContain('<h1>Welcome</h1>')
    expect(Date.now() - started).toBeLessThan(900)
    const answer = await hanging
    expect(answer.status).toBe('error')
    expect(JSON.stringify(answer)).toContain('Spring sale')
    expect(h.server.workspaceProcesses?.pidOf(sale.key)).toBeUndefined()
  }, 10_000)

  test('a crash is reported against the workspace, and the next request starts it again', async () => {
    const { h, opened, rendered, saveView } = await site()
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', 'export default () => process.exit(1)\n', sale.key)
    const crashed = await rendered(sale.key)
    expect(crashed.status).toBe('error')
    expect(JSON.stringify(crashed)).toContain('Spring sale')
    await saveView('/parts/heading.tsx', PID_VIEW, sale.key)
    const again = await rendered(sale.key)
    expect(again.status).toBe('ok')
    expect(pidIn(again.html)).toBe(h.server.workspaceProcesses?.pidOf(sale.key) as number)
  }, 10_000)

  test('merged or discarded, its process ends', async () => {
    const { h, send, opened, rendered, saveView } = await site()
    for (const close of ['merge', 'discard'] as const) {
      const sale = await opened(`Sale ${close}`)
      // Each its own: the merge makes the first Main's.
      await saveView('/parts/heading.tsx', `${PID_VIEW}// ${close}\n`, sale.key)
      const pid = pidIn((await rendered(sale.key)).html)
      expect(pid).not.toBe(process.pid)
      expect(alive(pid)).toBe(true)
      const closed =
        close === 'merge'
          ? await send('POST', `${WORKSPACES}/${sale.key}/publish`, {})
          : await send('DELETE', `${WORKSPACES}/${sale.key}`)
      expect(closed.status).toBeLessThan(300)
      expect(h.server.workspaceProcesses?.pidOf(sale.key)).toBeUndefined()
      expect(await ended(pid)).toBe(true)
    }
  }, 20_000)

  test('idle, it ends', async () => {
    const { h, opened, rendered, saveView } = await site({ workspaceProcessIdleMinutes: 0.001 })
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', PID_VIEW, sale.key)
    const pid = pidIn((await rendered(sale.key)).html)
    await Bun.sleep(100)
    h.server.workspaceProcesses?.sweep()
    expect(h.server.workspaceProcesses?.pidOf(sale.key)).toBeUndefined()
    expect(await ended(pid)).toBe(true)
  }, 20_000)

  test('over its memory, it ends', async () => {
    const { h, opened, rendered, saveView } = await site({ workspaceProcessMemoryMb: 1 })
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', PID_VIEW, sale.key)
    const pid = pidIn((await rendered(sale.key)).html)
    // It reports its memory every two seconds.
    for (let n = 0; n < 40 && h.server.workspaceProcesses?.pidOf(sale.key); n++) {
      await Bun.sleep(100)
      h.server.workspaceProcesses?.sweep()
    }
    expect(h.server.workspaceProcesses?.pidOf(sale.key)).toBeUndefined()
    expect(await ended(pid)).toBe(true)
  }, 10_000)

  test('over the limit on processes, the least recently used ends', async () => {
    const { h, opened, rendered, saveView } = await site({ workspaceProcesses: 1 })
    const first = await opened('First')
    const second = await opened('Second')
    await saveView('/parts/heading.tsx', PID_VIEW, first.key)
    await saveView('/parts/heading.tsx', PID_VIEW, second.key)
    const pid = pidIn((await rendered(first.key)).html)
    expect((await rendered(second.key)).status).toBe('ok')
    expect(h.server.workspaceProcesses?.pidOf(first.key)).toBeUndefined()
    expect(h.server.workspaceProcesses?.size).toBe(1)
    expect(await ended(pid)).toBe(true)
  }, 10_000)
})

const STUBBORN_VIEW = `process.on('SIGTERM', () => {})\n${PID_VIEW}`

describe(`closing the workspaces' processes (${dialectUnderTest})`, () => {
  test('waits for each, killing together those that ignore being asked, and starts no more', async () => {
    const { h, opened, rendered, saveView } = await site()
    const processes = h.server.workspaceProcesses
    const pids: number[] = []
    const keys: string[] = []
    for (const name of ['First', 'Second', 'Third']) {
      const { key } = await opened(name)
      await saveView('/parts/heading.tsx', STUBBORN_VIEW, key)
      pids.push(pidIn((await rendered(key)).html))
      keys.push(key)
    }
    expect(pids.every(alive)).toBe(true)
    // Asked to end just before, and still ending.
    processes?.stop(keys[0] as string)
    expect(alive(pids[0] as number)).toBe(true)

    const asked = Date.now()
    await Promise.all([processes?.close(), processes?.close()])
    expect(pids.some(alive)).toBe(false)
    expect(Date.now() - asked).toBeLessThan(3_500)

    await processes?.close()
    await processes?.pause(false)
    expect((await rendered(keys[1] as string)).status).toBe('paused')
    expect(processes?.size).toBe(0)
  }, 20_000)

  test('with none running, there is nothing to wait for', async () => {
    const { h } = await site()
    await h.server.workspaceProcesses?.close()
    await h.server.workspaceProcesses?.close()
    expect(h.server.workspaceProcesses?.size).toBe(0)
  })
})

type Listed = {
  key: string
  name: string | null
  owner: { key: string; name: string | null } | null
  nodes: string[]
  running: boolean
  failing: boolean
  failures: number
  lastError: string | null
}

/** The list, once it shows what `until` waits for: failures are recorded as they happen. */
async function listedOnce(h: Harness, until: (items: Listed[]) => boolean) {
  let items: Listed[] = []
  for (let n = 0; n < 50; n++) {
    items = (await h.json<{ items: Listed[] }>(`${WORKSPACES}/processes`)).items
    if (until(items)) break
    await Bun.sleep(50)
  }
  return items
}

describe(`previews while the site is short of memory (${dialectUnderTest})`, () => {
  test('are all stopped, and none started until it recovers', async () => {
    const { h, opened, rendered, saveView, sharedPage } = await site()
    const processes = h.server.workspaceProcesses
    const first = await opened('First')
    const second = await opened('Second')
    await saveView('/parts/heading.tsx', PID_VIEW, first.key)
    await saveView('/parts/heading.tsx', PID_VIEW, second.key)
    const pid = pidIn((await rendered(first.key)).html)
    await rendered(second.key)

    await processes?.pause(true)
    expect(alive(pid)).toBe(false)
    expect((await rendered(second.key)).status).toBe('paused')
    expect((await rendered(first.key)).status).toBe('paused')
    expect(processes?.size).toBe(0)

    // Editing goes on.
    expect((await saveView('/parts/heading.tsx', PID_VIEW, first.key)).status).toBeLessThan(300)
    expect(await sharedPage()).toContain('<h1>Welcome</h1>')
    expect(await listedOnce(h, (list) => list.length === 0)).toEqual([])

    await processes?.pause(false)
    expect((await rendered(first.key)).status).toBe('ok')
  }, 20_000)

  test('its page says previews are off, and Main is served', async () => {
    const { h, opened, saveView, send, sharedPage } = await site({
      workspacesHost: '{workspace}.preview.test',
    })
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', PID_VIEW, sale.key)
    const { url } = (await (
      await send('POST', `${WORKSPACES}/${sale.key}/open`, { path: '/' })
    ).json()) as { url: string }
    const visit = (address: string, cookie = '') =>
      h.server.fetch(new Request(address, { headers: { cookie }, redirect: 'manual' }))
    const cookie = (await visit(url)).headers.getSetCookie()[0]?.split(';')[0]
    const page = () => visit(new URL('/', url).href, cookie)
    h.server.workspaceProcesses?.pause(true)
    const off = await page()
    expect(off.status).toBe(503)
    expect(off.headers.get('cache-control')).toBe('private, no-store')
    expect(await off.text()).toContain('<h1>Previews are off for now</h1>')
    expect(await sharedPage()).toContain('<h1>Welcome</h1>')
    h.server.workspaceProcesses?.pause(false)
    expect((await page()).status).toBe(200)
  }, 20_000)
})

describe(`a workspace process that keeps failing (${dialectUnderTest})`, () => {
  test('three crashes in an hour list it, logged each time, and the site stays healthy', async () => {
    const { h, opened, rendered, saveView } = await site()
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', 'export default () => process.exit(1)\n', sale.key)
    for (let n = 0; n < 3; n++) expect((await rendered(sale.key)).status).toBe('error')
    const items = await listedOnce(h, (list) => list.some((i) => i.failures >= 3))
    const listed = items.find((i) => i.key === sale.key)
    expect(listed).toMatchObject({
      name: 'Spring sale',
      failing: true,
      failures: 3,
      lastError: expect.stringContaining('stopped on its own'),
    })
    expect(listed?.owner?.key).toBeTruthy()

    const health = await h.server.fetch(new Request('http://localhost/health'))
    expect(health.status).toBe(200)
    expect(((await health.json()) as { workspaces: unknown }).workspaces).toEqual({ failing: 1 })

    const logged = await h.json<{ items: Array<{ renderedMessage: string }> }>(
      `${V1}/log-viewer/log?skip=0&take=100&filterExpression=${enc('workspace.process.failed')}`,
    )
    expect(
      logged.items.filter((i) => i.renderedMessage.includes(sale.key)).length,
    ).toBeGreaterThanOrEqual(3)
  }, 20_000)

  test('a running process is listed; a render over its time counts as a failure', async () => {
    const { h, db, opened, rendered, saveView } = await site({ workspaceRenderSeconds: 1 })
    const sale = await opened('Spring sale')
    await saveView('/parts/heading.tsx', PID_VIEW, sale.key)
    expect((await rendered(sale.key)).status).toBe('ok')
    const running = await listedOnce(h, (list) => list.some((i) => i.running))
    expect(running.find((i) => i.key === sale.key)).toMatchObject({
      running: true,
      failing: false,
      failures: 0,
    })
    await saveView('/parts/heading.tsx', 'export default () => { while (true) {} }\n', sale.key)
    expect((await rendered(sale.key)).status).toBe('error')
    // Once, it is not listed: it is neither running nor failing three times.
    const rows = new WorkspaceProcessRepository(db)
    let counted: Awaited<ReturnType<typeof rows.report>> = []
    for (let n = 0; n < 50; n++) {
      counted = await rows.report({ seenWithinMs: 60_000 })
      if (counted.some((r) => r.key === sale.key && r.failures === 1)) break
      await Bun.sleep(50)
    }
    expect(counted.find((r) => r.key === sale.key)?.lastError).toContain('longer than 1 seconds')
    expect(await listedOnce(h, (list) => list.length === 0)).toEqual([])
  }, 20_000)

  test('stopped for idling, memory or room, a process is not counted as failing', async () => {
    const { h, db, opened, rendered, saveView } = await site({
      workspaceProcesses: 1,
      workspaceProcessIdleMinutes: 0.001,
    })
    const first = await opened('First')
    const second = await opened('Second')
    await saveView('/parts/heading.tsx', PID_VIEW, first.key)
    await saveView('/parts/heading.tsx', PID_VIEW, second.key)
    expect((await rendered(first.key)).status).toBe('ok')
    expect((await rendered(second.key)).status).toBe('ok')
    await Bun.sleep(100)
    h.server.workspaceProcesses?.sweep()
    expect(h.server.workspaceProcesses?.size).toBe(0)
    await Bun.sleep(200)
    expect(await new WorkspaceProcessRepository(db).failing(1)).toBe(0)
    expect(await listedOnce(h, (list) => list.length === 0)).toEqual([])
  }, 20_000)

  test('failures on another node are listed here; a node gone quiet runs nothing', async () => {
    const { h, db, opened } = await site()
    const sale = await opened('Spring sale')
    const rows = new WorkspaceProcessRepository(db)
    for (let n = 0; n < 3; n++) await rows.failed('node-b', sale.key, `boom ${n}`)
    await rows.started('node-gone', sale.key)
    const listed = (await h.json<{ items: Listed[] }>(`${WORKSPACES}/processes`)).items
    expect(listed).toEqual([
      expect.objectContaining({
        key: sale.key,
        nodes: [],
        running: false,
        failing: true,
        failures: 3,
        lastError: 'boom 2',
      }),
    ])
    const writer = await signInAsGroup(h, 'writer')
    expect((await writer.call(`${WORKSPACES}/processes`)).status).toBe(403)
  }, 20_000)
})
