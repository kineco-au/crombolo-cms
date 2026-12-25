/**
 * Story 755: islands on a workspace's site once it changed a component and runs its own code.
 * They are built from its components, in a process that lives for one build, one build at a
 * time, and served inside its own site to someone let into it. Where Vite builds the site's,
 * the workspace uses those until it changes what runs in the browser.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import type { IslandManifest } from '@crombolo/render'
import { type CromboloConfig, configureLogging } from '@crombolo/server'
import { buildWorkspaceIslands, inBuildTurn } from '../packages/server/src/island-builds.ts'
import { changesBrowserCode } from '../packages/server/src/islands.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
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

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`

const page = (main: string, imports = '') => `import { Island } from '@crombolo/crombolo'
${imports}
export default ({ model }) => (
  <html><body><main>${main}</main></body></html>
)
`
const COUNTER_PAGE = page(
  `<Counter start={2} save={notes.save} load="load" fallback={<em>counting</em>} />`,
  `import Counter from '../shared/counter.tsx'\nimport * as notes from '../actions/notes.ts'\n`,
)
const MAP_PAGE = page(`<Island name="map" load="load" fallback={<p>Loading the map</p>} />`)
const BOTH_PAGE = page(
  `<h1>Both</h1><Counter start={2} fallback={<em>counting</em>} /><Island name="map" />`,
  `import Counter from '../shared/counter.tsx'\n`,
)

const COUNTER = `'use client'
import { useState } from 'react'
import { words } from './words.ts'

export default function Counter({ start }: { start: number }) {
  const [count, setCount] = useState(start)
  return <button type="button" onClick={() => setCount(count + 1)}>{words(count)}</button>
}
`
const WORDS = `export const words = (count: number) => 'mains-counter ' + count\n`
const MAP = `export default function mount(element: HTMLElement) {
  element.textContent = 'mains-map'
}
`
const NOTES = (by: string) => `import { ok } from '@crombolo/common'

export async function save(form, { workspace, preview }) {
  return ok({ by: '${by}', workspace: workspace ?? null, preview, pid: process.pid })
}
`

const VITE = { islands: { manifest: 'dist/.vite/manifest.json' } }
const VITE_ADDRESS = '/crombolo/islands/vite/manifest.json'

async function site(options: { memory?: boolean; config?: Partial<CromboloConfig> } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-islands-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': BOTH_PAGE,
    'components/shared/counter.tsx': COUNTER,
    'components/shared/words.ts': WORDS,
    'components/client/map.ts': MAP,
    'components/actions/notes.ts': NOTES('main'),
    'dist/.vite/manifest.json': JSON.stringify({
      'components/shared/counter.tsx': { file: 'assets/counter-1a.js', isEntry: true },
    }),
    'dist/assets/counter-1a.js': 'export default "from Vite"',
    'package.json': '{ "name": "site", "type": "module" }\n',
  })
  const componentsCacheDir = join(root, '.cache', 'components')
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir,
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      links: { maxDays: 30 },
      // A real process: a database file another process opens (story 378).
      ...(options.memory ? {} : { sqliteFile: join(root, 'site.sqlite') }),
      ...options.config,
    },
  })
  open.push(h)
  h.server.jobs.stop()
  const send = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const response = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(response.status, await response.clone().text()).toBeLessThan(300)
    return response
  }
  const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
  const created = await send('POST', `${V1}/document`, {
    documentType: { id: type },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  const home = created.headers.get('umb-generated-resource') as string
  await send('PUT', `${V1}/document/${home}/publish`, { publishSchedules: [{ culture: null }] })

  const save = (workspace: string, path: string, content: string) =>
    send('PUT', `${V1}/partial-view/${encodeURIComponent(path)}`, { content }, workspace)
  /** A workspace with these components changed in it. */
  const opened = async (name: string, files: Record<string, string> = {}) => {
    const { key } = (await (await send('POST', WORKSPACES, { name })).json()) as { key: string }
    for (const [path, content] of Object.entries(files)) await save(key, path, content)
    return key
  }
  /** Let into the workspace's site by a link, its cookie kept. */
  const visitor = async (key: string) => {
    const made = await send('POST', `${WORKSPACES}/${key}/links`, { days: 2 })
    const link = (await made.json()) as { id: number; url: string }
    const b = browser(h)
    expect((await b.get(link.url)).status).toBe(303)
    return { ...b, link: link.id, on: (path: string) => b.get(`${hostOf(key)}${path}`) }
  }
  /** Let into a preview of the workspace's page by a preview link. */
  const previewer = async (key: string) => {
    const made = await send('POST', `${BACKOFFICE}/crombolo/api/preview-link`, {
      document: home,
      workspace: key,
    })
    const b = browser(h)
    expect((await b.get(((await made.json()) as { url: string }).url)).status).toBe(303)
    return b
  }
  return { h, root, componentsCacheDir, send, home, save, opened, visitor, previewer }
}

const hostOf = (key: string) => `http://${key.replaceAll('-', '')}.preview.test`

/** A browser of its own, keeping the cookies it is given. */
function browser(h: Harness) {
  const jar = new Map<string, string>()
  const ask = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await h.server.fetch(
      new Request(new URL(url, ORIGIN), { ...init, headers, redirect: 'manual' }),
    )
    for (const set of response.headers.getSetCookie()) {
      const pair = set.split(';')[0] ?? ''
      jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
    }
    return response
  }
  return { ask, get: (url: string) => ask(url) }
}

type Get = (path: string) => Promise<Response>

/** The page's HTML and where it says its islands' browser code is. */
async function drawn(get: Get, path = '/') {
  const response = await get(path)
  const html = await response.text()
  expect(response.status, html).toBe(200)
  const manifest = /<meta name="crombolo-islands" content="([^"]+)"/.exec(html)?.[1] as string
  return { html, manifest }
}

/** An island's browser code with every chunk it shares, as a browser would load them. */
async function codeOf(get: Get, manifest: string, module: string): Promise<string> {
  const answered = await get(manifest)
  expect(answered.status, manifest).toBe(200)
  const { modules } = (await answered.json()) as IslandManifest
  const texts: string[] = []
  const seen = new Set<string>()
  const read = async (address: string) => {
    if (seen.has(address)) return
    seen.add(address)
    const response = await get(address)
    expect(response.status, address).toBe(200)
    expect(response.headers.get('content-type')).toContain('javascript')
    const text = await response.text()
    texts.push(text)
    for (const [, chunk] of text.matchAll(/from\s*"(\.[^"]+)"/g))
      await read(new URL(chunk as string, `http://x${address}`).pathname)
  }
  await read(modules[module] as string)
  return texts.join('\n')
}

const linesIn = (dir: string) =>
  readdirSync(dir)
    .flatMap((file) => readFileSync(join(dir, file), 'utf8').split('\n'))
    .filter((line) => line.includes('did not build'))
    .map((line) => JSON.parse(line) as Record<string, unknown>)

describe(`islands on a workspace's site (story 755, ${dialectUnderTest})`, () => {
  test("a page with a 'use client' component is drawn, with the workspace's version of it", async () => {
    const s = await site()
    const key = await s.opened('Spring sale', {
      '/content-types/contentPage.tsx': COUNTER_PAGE,
      '/shared/words.ts': WORDS.replace('mains-counter', 'sale-counter'),
    })
    const { on } = await s.visitor(key)
    const { html, manifest } = await drawn(on)
    expect(html).toContain('data-module="shared/counter.tsx"')
    expect(html).toContain('<em>counting</em>')
    const code = await codeOf(on, manifest, 'shared/counter.tsx')
    expect(code).toContain('sale-counter')
    expect(code).not.toContain('mains-counter')

    // Main's page and its islands are as they were.
    const main = await drawn(browser(s.h).get)
    expect(await codeOf(browser(s.h).get, main.manifest, 'shared/counter.tsx')).toContain(
      'mains-counter',
    )
  }, 30_000)

  test("a page with only an <Island> finds its browser code, the workspace's version", async () => {
    const s = await site()
    const key = await s.opened('Spring sale', {
      '/content-types/contentPage.tsx': MAP_PAGE,
      '/client/map.ts': MAP.replace('mains-map', 'sale-map'),
    })
    const { on } = await s.visitor(key)
    const { html, manifest } = await drawn(on)
    expect(html).toContain('data-module="client/map"')
    expect(await codeOf(on, manifest, 'client/map')).toContain('sale-map')
    const loader = /src="(\/crombolo\/islands\.[^"]+)"/.exec(html)?.[1] as string
    expect((await on(loader)).status).toBe(200)
  }, 30_000)

  test('each save is a generation of its own, its islands built with it', async () => {
    const s = await site()
    const key = await s.opened('Spring sale', { '/shared/words.ts': WORDS.replace('mains', 'one') })
    const { on } = await s.visitor(key)
    const first = await drawn(on)
    await s.save(key, '/shared/words.ts', WORDS.replace('mains', 'two'))
    // Several pages asked for at once wait for the one build, and name it.
    const pages = await Promise.all([drawn(on), drawn(on), drawn(on)])
    const second = pages[0].manifest
    expect(new Set(pages.map((one) => one.manifest)).size).toBe(1)
    expect(second).not.toBe(first.manifest)
    expect(await codeOf(on, second, 'shared/counter.tsx')).toContain('two-counter')
    // A page still open from before the save keeps its own.
    expect(await codeOf(on, first.manifest, 'shared/counter.tsx')).toContain('one-counter')
  }, 30_000)

  test('in its preview and through its preview link', async () => {
    const s = await site()
    const key = await s.opened('Spring sale', {
      '/shared/words.ts': WORDS.replace('mains', 'sale'),
    })
    const entered = await s.h.call(
      `${V1}/document/${s.home}/preview-url?providerAlias=umbDocumentUrlProvider`,
      { headers: { 'crombolo-workspace': key } },
    )
    expect(entered.status).toBe(200)
    const editor = (path: string) =>
      s.h.server.fetch(new Request(`${ORIGIN}${path}`, { headers: { cookie: s.h.cookie() } }))
    const linked = await s.previewer(key)
    for (const get of [editor, linked.get]) {
      const { html, manifest } = await drawn(get, `/${s.home}`)
      expect(html).toContain('data-module="shared/counter.tsx"')
      expect(await codeOf(get, manifest, 'shared/counter.tsx')).toContain('sale-counter')
    }
  }, 30_000)

  test('its files are inside its own site only, to someone let into it', async () => {
    const s = await site()
    const key = await s.opened('Spring sale', { '/shared/words.ts': WORDS.replace('mains', 'a') })
    const other = await s.opened('Autumn', { '/shared/words.ts': WORDS.replace('mains', 'b') })
    const mine = await s.visitor(key)
    const theirs = await s.visitor(other)
    const { manifest } = await drawn(mine.on)
    const { manifest: another } = await drawn(theirs.on)
    const answered = await mine.on(manifest)
    expect(answered.status).toBe(200)
    expect(answered.headers.get('cache-control')).toBe('private, no-store')
    const { modules } = (await answered.json()) as IslandManifest
    const script = modules['shared/counter.tsx'] as string

    // Not on the live site, nor another workspace's, nor to someone not let in.
    for (const path of [manifest, script]) {
      expect((await browser(s.h).get(path)).status).toBe(404)
      expect((await mine.get(path)).status).toBe(404)
      expect((await theirs.on(path)).status).toBe(404)
      expect((await browser(s.h).get(`${hostOf(key)}${path}`)).status).toBe(404)
    }
    expect((await mine.on(another)).status).toBe(404)

    // No address leaves the generation's built files.
    const hash = manifest.split('/')[3] as string
    for (const path of [
      `/crombolo/islands/${hash}/..%2f..%2fcontent-types%2fcontentPage.tsx`,
      `/crombolo/islands/${hash}/%2e%2e/%2e%2e/src/shared/words.ts`,
      `/crombolo/islands/${hash}/..\\..\\shared\\words.ts`,
      `/crombolo/islands/..%2f${other}%2fgen%2f${another.split('/')[3]}/manifest.json`,
      `/crombolo/islands/src/shared/words.ts`,
      `/crombolo/islands/${'0'.repeat(16)}/manifest.json`,
    ])
      expect((await mine.on(path)).status, path).toBe(404)

    // A link withdrawn lets its holder in no longer.
    await s.send('DELETE', `${WORKSPACES}/${key}/links/${mine.link}`)
    expect((await mine.on(manifest)).status).toBe(404)
  }, 30_000)

  test('on a closed site, whoever is let into the workspace has them, and nobody else', async () => {
    const s = await site({ config: { siteAccess: 'users' } as Partial<CromboloConfig> })
    const key = await s.opened('Spring sale', { '/shared/words.ts': WORDS.replace('mains', 'c') })
    const { on } = await s.visitor(key)
    const linked = await s.previewer(key)
    for (const [get, path] of [
      [on, '/'],
      [linked.get, `/${s.home}`],
    ] as const) {
      const { html, manifest } = await drawn(get, path)
      expect(await codeOf(get, manifest, 'shared/counter.tsx')).toContain('c-counter')
      const loader = /src="(\/crombolo\/islands\.[^"]+)"/.exec(html)?.[1] as string
      expect((await get(loader)).status).toBe(200)
      for (const at of [ORIGIN, hostOf(key)])
        expect((await browser(s.h).get(`${at}${manifest}`)).status).not.toBe(200)
    }
  }, 30_000)

  test('on a closed site, the scripts a page’s forms and deferred parts need come with it (story 758)', async () => {
    const s = await site({ config: { siteAccess: 'users' } as Partial<CromboloConfig> })
    const key = await s.opened('Spring sale', { '/shared/words.ts': WORDS })
    const { on, ask } = await s.visitor(key)
    const stranger = browser(s.h)
    for (const script of ['forms', 'deferred', 'bundle']) {
      const plain = `/crombolo/${script}.js`
      const answered = await on(plain)
      expect(answered.status, plain).toBe(200)
      expect(answered.headers.get('content-type'), plain).toContain('javascript')
      for (const at of [ORIGIN, hostOf(key)])
        expect((await stranger.get(`${at}${plain}`)).status, `${at}${plain}`).not.toBe(200)
    }
    // What those scripts ask for is answered by the site, not refused at its door: a part
    // it does not have, and a form drawn before 0.109.0 (story 751).
    const part = await on('/crombolo/deferred')
    expect([part.status, await part.text()]).toEqual([404, ''])
    const post = (get: typeof ask) =>
      get(`${hostOf(key)}/crombolo/forms/${crypto.randomUUID()}`, {
        method: 'POST',
        headers: { accept: 'application/json' },
        body: new URLSearchParams({ a: 'b' }),
      })
    const sent = await post(ask)
    expect(await sent.json()).toMatchObject({
      errors: [{ message: expect.stringContaining('This page has changed') }],
    })
    expect(await (await post(stranger.ask)).text()).not.toContain('This page has changed')
  }, 30_000)

  test('a node that did not draw the page builds them when asked', async () => {
    const s = await site()
    const key = await s.opened('Spring sale', { '/shared/words.ts': WORDS.replace('mains', 'x') })
    const { on } = await s.visitor(key)
    const { manifest } = await drawn(on)
    // As another node is: none of the workspace's files, and no process.
    s.h.server.workspaceProcesses?.stop(key)
    rmSync(`${s.componentsCacheDir}-workspaces`, { recursive: true, force: true })
    expect(await codeOf(on, manifest, 'shared/counter.tsx')).toContain('x-counter')
  }, 30_000)

  test("an island's action runs in the workspace, from its site and its preview", async () => {
    const s = await site()
    const key = await s.opened('Spring sale', {
      '/content-types/contentPage.tsx': COUNTER_PAGE,
      '/actions/notes.ts': NOTES('workspace'),
    })
    const b = await s.visitor(key)
    const linked = await s.previewer(key)
    const { reviveActions } = await import('@crombolo/common')
    const real = globalThis.fetch
    for (const [ask, origin, path, preview] of [
      [b.ask, hostOf(key), '/', false],
      [linked.ask, ORIGIN, `/${s.home}`, true],
    ] as const) {
      const { html } = await drawn((at) => ask(`${origin}${at}`), path)
      const props = JSON.parse(
        /<script type="application\/json">(.*?)<\/script>/s.exec(html)?.[1] as string,
      ) as { save: { $action: string; $place: string } }
      expect(props.save.$action).toBe('notes.save')
      // As the browser posts a revived action: its place in the form (story 724).
      globalThis.fetch = ((at: string, init: RequestInit) =>
        ask(`${origin}${at}`, {
          ...init,
          headers: { ...(init.headers as object), 'sec-fetch-site': 'same-origin' },
        })) as unknown as typeof fetch
      try {
        const { save } = reviveActions(props) as unknown as {
          save: (fields: object) => Promise<{ value: Record<string, unknown> }>
        }
        expect(await save({})).toMatchObject({
          ok: true,
          value: {
            by: 'workspace',
            workspace: 'Spring sale',
            preview,
            pid: s.h.server.workspaceProcesses?.pidOf(key) as number,
          },
        })
      } finally {
        globalThis.fetch = real
      }
    }
  }, 30_000)

  test('a build that fails leaves the page drawn with its fallbacks, and the log says which and why', async () => {
    const s = await site()
    const logs = join(s.root, 'said')
    configureLogging({ logsDir: logs, level: 'info', console: false })
    const key = await s.opened('Spring sale', {
      '/content-types/contentPage.tsx': COUNTER_PAGE,
      '/shared/counter.tsx': COUNTER.replace("'./words.ts'", "'virtual:words'"),
    })
    const { on } = await s.visitor(key)
    const { html, manifest } = await drawn(on)
    expect(html).toContain('<em>counting</em>')
    expect((await on(manifest)).status).toBe(404)
    const lines = linesIn(logs)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ '@l': 'Error', workspace: 'Spring sale' })
    expect(lines[0]?.problems).toContain('components/shared/counter.tsx')
    expect(lines[0]?.problems).toContain('virtual:words')

    // Put right, its islands are built.
    await s.save(key, '/shared/counter.tsx', COUNTER)
    expect(await codeOf(on, (await drawn(on)).manifest, 'shared/counter.tsx')).toContain('counter')
  }, 30_000)

  test.skipIf(dialectUnderTest !== 'sqlite')(
    'with no process, as a database in memory has, they are built and served the same',
    async () => {
      const s = await site({ memory: true })
      const key = await s.opened('Spring sale', { '/shared/words.ts': WORDS.replace('mains', 'm') })
      const { on } = await s.visitor(key)
      expect(s.h.server.workspaceProcesses).toBeUndefined()
      const { manifest } = await drawn(on)
      expect(await codeOf(on, manifest, 'shared/counter.tsx')).toContain('m-counter')
    },
    30_000,
  )
})

describe(`on a site that builds its islands with Vite (story 755, ${dialectUnderTest})`, () => {
  const generations = (s: Awaited<ReturnType<typeof site>>, key: string) => {
    const dir = join(`${s.componentsCacheDir}-workspaces`, key, 'gen')
    return existsSync(dir) ? readdirSync(dir).map((hash) => join(dir, hash, '.islands', 'out')) : []
  }

  test("a workspace that changed no browser component uses Main's files, and builds none", async () => {
    const s = await site({ config: VITE })
    const none = await s.visitor(await s.opened('Nothing'))
    expect((await drawn(none.on)).manifest).toBe(VITE_ADDRESS)

    const key = await s.opened('Spring sale', {
      '/content-types/contentPage.tsx': BOTH_PAGE.replace('Both', 'Changed'),
    })
    const { on } = await s.visitor(key)
    const { html, manifest } = await drawn(on)
    expect(html).toContain('<h1>Changed</h1>')
    expect(manifest).toBe(VITE_ADDRESS)
    const { modules } = (await (await on(manifest)).json()) as IslandManifest
    expect(await (await on(modules['shared/counter.tsx'] as string)).text()).toContain('from Vite')
    expect(generations(s, key).filter(existsSync)).toEqual([])
  }, 30_000)

  test('one that changed what an island imports has all its islands built by Crombolo', async () => {
    const s = await site({ config: VITE })
    const key = await s.opened('Spring sale', {
      '/shared/words.ts': WORDS.replace('mains', 'sale'),
    })
    const { on } = await s.visitor(key)
    const { manifest } = await drawn(on)
    expect(manifest).toMatch(/^\/crombolo\/islands\/[0-9a-f]{16}\/manifest\.json$/)
    expect(await codeOf(on, manifest, 'shared/counter.tsx')).toContain('sale-counter')
    // One it did not change is built too, from the same code, and never by Vite.
    expect(await codeOf(on, manifest, 'client/map')).toContain('mains-map')
    expect((await drawn(browser(s.h).get)).manifest).toBe(VITE_ADDRESS)
  }, 30_000)

  test("the same holds where Main's come from Vite's own server, in development", async () => {
    const s = await site({
      config: { development: true, islands: { devServer: 'http://localhost:5173' } },
    })
    const dev = '/crombolo/islands/dev/manifest.json'
    const key = await s.opened('Spring sale', {
      '/content-types/contentPage.tsx': BOTH_PAGE.replace('Both', 'Changed'),
    })
    const { on } = await s.visitor(key)
    expect((await drawn(on)).manifest).toBe(dev)
    await s.save(key, '/client/map.ts', MAP.replace('mains', 'sale'))
    const { manifest } = await drawn(on)
    expect(manifest).not.toBe(dev)
    expect(await codeOf(on, manifest, 'client/map')).toContain('sale-map')
  }, 30_000)
})

test('what runs in the browser: client modules, those an <Island> mounts, and what either imports', () => {
  const files = new Map([
    ['content-types/page.tsx', "import Counter from '../shared/counter.tsx'\nexport default 1"],
    ['shared/counter.tsx', "'use client'\nimport { a } from './deep'\nexport default a"],
    ['shared/deep/index.ts', "import './style.css'\nexport { b as a } from '../b.js'"],
    ['shared/b.js', 'export const b = 1'],
    ['shared/style-less.ts', 'export {}'],
    ['client/map.ts', "import type { T } from '../shared/types.ts'\nexport default 1"],
    ['shared/types.ts', 'export type T = string'],
  ])
  const touches = (path: string, before: string | null = files.get(path) ?? null) =>
    changesBrowserCode(files, new Map([[path, before]]))
  expect(touches('shared/counter.tsx')).toBe(true)
  expect(touches('client/map.ts')).toBe(true)
  expect(touches('shared/deep/index.ts')).toBe(true)
  expect(touches('shared/b.js')).toBe(true)
  expect(touches('shared/deep/style.css')).toBe(true)
  // Taken away: an island, one only an island imported, and one that is a client module no more.
  expect(touches('client/gone.ts', 'export default 1')).toBe(true)
  expect(touches('shared/deep.tsx', 'export const a = 1')).toBe(true)
  expect(touches('content-types/page.tsx', "'use client'\nexport default 1")).toBe(true)

  expect(touches('content-types/page.tsx')).toBe(false)
  expect(touches('shared/style-less.ts')).toBe(false)
  expect(touches('shared/types.ts')).toBe(false)
  expect(changesBrowserCode(files, new Map())).toBe(false)
})

/** Code run as an island is built, which never ends. */
const FOREVER = 'export const forever = () => { while (true) {} }\n'
const FOREVER_MAP = `import { forever } from '../shared/forever.ts' with { type: 'macro' }
export default forever()
`

const gone = (pid: number) => {
  try {
    process.kill(pid, 0)
    return false
  } catch {
    return true
  }
}

test('closing the workspaces’ processes ends a build of their islands, and waits for it', async () => {
  const s = await site()
  const key = await s.opened('Spring sale', {
    '/content-types/contentPage.tsx': MAP_PAGE,
    '/shared/forever.ts': FOREVER,
    '/client/map.ts': FOREVER_MAP,
  })
  const processes = s.h.server.workspaceProcesses
  const drawing = s.h.call(`${WORKSPACES}/${key}/render?path=/`)
  for (let n = 0; n < 500 && (processes?.pids().length ?? 0) < 2; n++) await Bun.sleep(20)
  const pids = processes?.pids() ?? []
  expect(pids).toHaveLength(2)
  await processes?.close()
  expect(pids.map(gone)).toEqual([true, true])
  expect(processes?.pids()).toEqual([])
  await drawing
}, 30_000)

describe('a build of a workspace’s islands', () => {
  test('waits for the one before it, and Main’s goes before the workspaces’ that wait', async () => {
    const order: string[] = []
    let running = 0
    const build = (name: string, first = false) =>
      inBuildTurn(async () => {
        expect(++running).toBe(1)
        order.push(name)
        await Bun.sleep(5)
        running--
        if (name === 'broken') throw new Error('broken')
      }, first)
    const all = [build('spring'), build('broken'), build('autumn'), build('main', true)]
    const settled = await Promise.allSettled(all)
    expect(order).toEqual(['spring', 'main', 'broken', 'autumn'])
    expect(settled.map((one) => one.status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
      'fulfilled',
    ])
    await build('later')
    expect(order.at(-1)).toBe('later')
  })

  test('ends at its time, or with the workspace’s process, leaving nothing running', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'island-builds-'))
    dirs.push(root)
    const logs = join(root, 'logs')
    configureLogging({ logsDir: logs, level: 'info', console: false })
    const dir = join(root, '0123456789abcdef')
    mkdirSync(join(dir, 'client'), { recursive: true })
    writeFileSync(join(dir, 'forever.ts'), FOREVER)
    writeFileSync(
      join(dir, 'client', 'map.ts'),
      "import { forever } from '../forever.ts' with { type: 'macro' }\nexport default forever()\n",
    )
    const pids: number[] = []
    const build = (limitMs: number, signal?: AbortSignal) =>
      buildWorkspaceIslands({
        workspace: { key: 'k', name: 'Spring sale' },
        dir,
        development: false,
        limitMs,
        ...(signal ? { signal } : {}),
        onStarted: ({ pid }) => pids.push(pid),
      })
    await build(1_000)
    expect(pids).toEqual([expect.any(Number)])
    expect(gone(pids[0] as number)).toBe(true)
    expect(linesIn(logs)).toHaveLength(1)
    expect(linesIn(logs)[0]).toMatchObject({
      workspace: 'Spring sale',
      problems: 'It took longer than 1 seconds.',
    })

    // Its workspace's process stopped: nobody waits for it, and nothing is logged.
    const stopped = new AbortController()
    const building = build(20_000, stopped.signal)
    setTimeout(() => stopped.abort(), 300)
    await building
    expect(pids).toHaveLength(2)
    expect(gone(pids[1] as number)).toBe(true)
    expect(linesIn(logs)).toHaveLength(1)
  }, 20_000)
})
