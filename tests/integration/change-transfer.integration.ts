/**
 * Story 383 end to end: two copies of a site, each run with `crombolo start`. A
 * change made in a workspace on the first is taken over the remote protocol,
 * staged on the second, looked at there while its live site serves what it did,
 * and applied by the staged workspace's merge. A later change, to a page the
 * second copy has edited since, is refused naming the field, and the second
 * copy's page is as it was.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: it spawns
 * processes and boots servers. `bun run test:integration` runs it, and CI does.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { parseCookies } from '@crombolo/auth'
import { DEFAULT_BACKOFFICE_PATH, managementApiPath } from '@crombolo/core'
import { publishedBeside } from '../support/published.ts'
import {
  copySiteDatabase,
  dropSiteDatabases,
  onPostgres,
  postgresEnv,
  type SiteDatabase,
  siteDatabase,
} from './support/database.ts'

const ROOT = resolve(import.meta.dir, '..', '..')
const CLI = join(ROOT, 'packages/cli/bin/crombolo.ts')
const PASSWORD = 'integration-password'
const API = managementApiPath(DEFAULT_BACKOFFICE_PATH)
const SECURITY = `${API}/security/back-office`
const WORKSPACES = `${DEFAULT_BACKOFFICE_PATH}/crombolo/api/workspaces`
const REMOTE = '/crombolo/remote/v1/environments/production'

const TEMPLATE = `import type { PageProps } from '@crombolo/crombolo'

export default function Page({ model }: PageProps) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
      </body>
    </html>
  )
}
`

let dir: string

/** Each copy's database on Postgres, by its folder; on SQLite each has its own file. */
const databases = new Map<string, SiteDatabase>()
function environment(root?: string): Record<string, string> {
  const inherited = { ...(process.env as Record<string, string>) }
  for (const name of [
    'CROMBOLO_SQLITE_FILE',
    'CROMBOLO_COMPONENTS_DIR',
    'CROMBOLO_SCHEMA_DIR',
    'CROMBOLO_MEDIA_DIR',
    'CROMBOLO_CSS_DIR',
    'CROMBOLO_SCRIPTS_DIR',
    'CROMBOLO_SITE_NAME',
    'CROMBOLO_PROFILE',
    'CROMBOLO_PROFILE_URL',
  ])
    delete inherited[name]
  return {
    ...inherited,
    CROMBOLO_DB: 'sqlite',
    ...postgresEnv(root ? databases.get(root) : undefined),
    CROMBOLO_LOGS_DIR: join(dir, 'logs'),
    CROMBOLO_LOG_TO_CONSOLE: 'false',
    CROMBOLO_ADMIN_PASSWORD: PASSWORD,
    CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
    CROMBOLO_CLI_ACCESS: 'open',
  }
}

async function ran(cwd: string, args: string[]) {
  const proc = Bun.spawn(['bun', CLI, ...args], {
    cwd,
    env: environment(cwd),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  return { code: await proc.exited, out, err }
}

async function ok(cwd: string, ...args: string[]) {
  const { code, out, err } = await publishedBeside(args, (each) => ran(cwd, each))
  expect(code, `crombolo ${args.join(' ')}\n${out}${err}`).toBe(0)
}

/** One copy of the site, running, with a signed-in administrator's session. */
class Site {
  origin = ''
  proc: ReturnType<typeof Bun.spawn> | undefined
  #cookies = new Map<string, string>()

  constructor(readonly root: string) {}

  async start() {
    const proc = Bun.spawn(['bun', CLI, 'start'], {
      cwd: this.root,
      env: {
        ...environment(this.root),
        NODE_ENV: 'production',
        PORT: '0',
        CROMBOLO_WORKSPACES: 'true',
        CROMBOLO_SCHEMA_WRITABLE: 'true',
        CROMBOLO_REMOTE_ACCESS: 'all',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    this.proc = proc
    const decoder = new TextDecoder()
    let banner = ''
    for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
      banner += decoder.decode(chunk)
      if (banner.includes('└─')) break
    }
    const url = /site\s+(http:\/\/\S+)/.exec(banner)?.[1] ?? ''
    if (!url) throw new Error(`the site did not start:\n${banner}`)
    void (async () => {
      for await (const _ of proc.stdout as ReadableStream<Uint8Array>);
    })().catch(() => {})
    this.origin = new URL(url).origin
    await this.signIn()
  }

  async send(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    if (this.#cookies.size > 0)
      headers.set(
        'cookie',
        [...this.#cookies].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '),
      )
    const response = await fetch(`${this.origin}${path}`, { ...init, headers, redirect: 'manual' })
    for (const header of response.headers.getSetCookie())
      for (const [name, value] of parseCookies(header.split(';')[0] ?? ''))
        if (value === '') this.#cookies.delete(name)
        else this.#cookies.set(name, value)
    return response
  }

  /** A call as the administrator, in a workspace when one is named; a page's save names its revision. */
  async call(method: string, path: string, body?: unknown, workspace?: string) {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...(workspace ? { 'crombolo-workspace': workspace } : {}),
    }
    if (/\/document\/[0-9a-f-]{36}$/.test(path) && method === 'PUT') {
      const etag = (await this.send(path, { headers })).headers.get('etag')
      if (etag) headers['if-match'] = etag
    }
    return this.send(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  }

  async signIn() {
    const login = await this.send(`${SECURITY}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin@crombolo.local', password: PASSWORD }),
    })
    expect(login.status).toBe(200)
  }

  live = async (path = '/') => (await fetch(`${this.origin}${path}`)).text()

  async liveSays(text: string) {
    for (let n = 0; n < 60; n++) {
      if ((await this.live()).includes(text)) return
      await Bun.sleep(500)
    }
    expect(await this.live()).toContain(text)
  }

  async home() {
    const roots = (await (
      await this.call('GET', `${API}/tree/document/root?skip=0&take=10`)
    ).json()) as { items: Array<{ id: string }> }
    return roots.items[0]?.id as string
  }

  /** Sets Home's title, in a workspace when one is named, or published in Main. */
  async title(value: string, workspace?: string) {
    const home = await this.home()
    const document = (await (
      await this.call('GET', `${API}/document/${home}`, undefined, workspace)
    ).json()) as Record<string, unknown> & { values: Array<{ alias: string }> }
    const saved = await this.call(
      'PUT',
      `${API}/document/${home}`,
      {
        ...document,
        values: document.values.map((v) => (v.alias === 'title' ? { ...v, value } : v)),
      },
      workspace,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    if (!workspace) await this.publish(home)
  }

  /** A change made in a workspace and merged here, taken over the remote protocol. */
  async changeMade(name: string, title: string) {
    return this.changeOf(name, (workspace) => this.title(title, workspace))
  }

  /** A new page at the top, its title set, in a workspace; its key. */
  async newPage(name: string, title: string, workspace: string): Promise<string> {
    const roots = (await (
      await this.call(
        'GET',
        `${API}/document-type/allowed-at-root?skip=0&take=10`,
        undefined,
        workspace,
      )
    ).json()) as { items: Array<{ id: string }> }
    const key = crypto.randomUUID()
    // The template Home has, so the page renders.
    const home = (await (
      await this.call('GET', `${API}/document/${await this.home()}`, undefined, workspace)
    ).json()) as { template: { id: string } | null }
    const made = await this.call(
      'POST',
      `${API}/document`,
      {
        id: key,
        documentType: { id: roots.items[0]?.id },
        template: home.template,
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: title }],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
    expect(made.status, await made.clone().text()).toBe(201)
    return key
  }

  /** A page's title set, in a workspace when one is named, or published in Main. */
  async retitle(key: string, value: string, workspace?: string) {
    await this.draft(key, value, workspace)
    if (!workspace) await this.publish(key)
  }

  /** A page's title set and left unpublished, in a workspace when one is named. */
  async draft(key: string, value: string, workspace?: string) {
    const document = (await (
      await this.call('GET', `${API}/document/${key}`, undefined, workspace)
    ).json()) as Record<string, unknown> & { values: Array<{ alias: string }> }
    const saved = await this.call(
      'PUT',
      `${API}/document/${key}`,
      {
        ...document,
        values: document.values.map((v) => (v.alias === 'title' ? { ...v, value } : v)),
      },
      workspace,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
  }

  async publish(key: string) {
    const published = await this.call('PUT', `${API}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
  }

  async unpublish(key: string, workspace: string) {
    const down = await this.call(
      'PUT',
      `${API}/document/${key}/unpublish`,
      { cultures: null },
      workspace,
    )
    expect(down.status, await down.clone().text()).toBe(200)
  }

  async bringBack(key: string, workspace: string) {
    const back = await this.call(
      'POST',
      `${DEFAULT_BACKOFFICE_PATH}/crombolo/api/publishing/bring-back`,
      { page: key },
      workspace,
    )
    expect(await back.json()).toMatchObject({ outcome: 'done' })
  }

  /** Whatever `work` does in a workspace, merged here and taken as a change. */
  async changeOf(
    name: string,
    work: (workspace: string) => Promise<unknown>,
    accept: string[] = [],
  ) {
    const workspace = (await (await this.call('POST', WORKSPACES, { name })).json()) as {
      key: string
    }
    await work(workspace.key)
    const merged = await this.call('POST', `${WORKSPACES}/${workspace.key}/publish`, { accept })
    expect(merged.status, await merged.clone().text()).toBe(200)
    const list = (await (await this.send(`${REMOTE}/changes`)).json()) as {
      items: Array<{ id: string; key: string; name: string }>
    }
    const change = list.items.find((c) => c.name === name) as { id: string; key: string }
    const taken = await this.send(`${REMOTE}/changes/${change.id}/bundle`)
    expect(taken.status).toBe(200)
    return {
      key: change.key,
      bytes: new Uint8Array(await taken.arrayBuffer()),
      sha: taken.headers.get('crombolo-sha256') as string,
    }
  }

  put(change: { bytes: Uint8Array; sha: string }, query = '') {
    return this.send(`${REMOTE}/changes${query}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/gzip', 'crombolo-sha256': change.sha },
      body: change.bytes as Uint8Array<ArrayBuffer>,
    })
  }

  async stop() {
    this.proc?.kill()
    await this.proc?.exited
  }
}

let made: Site
let served: Site

beforeAll(async () => {
  mkdirSync(join(ROOT, 'output'), { recursive: true })
  dir = mkdtempSync(join(ROOT, 'output', 'change-transfer-'))
  const first = join(dir, 'made')
  mkdirSync(first)
  databases.set(first, await siteDatabase(dir, 'made'))
  await ok(first, 'init', '--name', 'Harbour', '--empty')
  await ok(first, 'types', 'new', 'content-type', 'textPage', '--name', 'Text page', '--at-root')
  writeFileSync(join(first, 'components', 'content-types', 'textPage.tsx'), TEMPLATE)
  await ok(first, 'content', 'new', '/Home', '--type', 'textPage', '--set', 'title=Home')
  // The second copy begins as the first, its pages and their keys alike.
  cpSync(first, join(dir, 'served'), { recursive: true })
  if (onPostgres)
    databases.set(
      join(dir, 'served'),
      await copySiteDatabase(databases.get(first) as SiteDatabase, 'served'),
    )
  made = new Site(first)
  served = new Site(join(dir, 'served'))
  await Promise.all([made.start(), served.start()])
}, 180_000)

afterAll(async () => {
  await Promise.all([made?.stop(), served?.stop()])
  if (dir) rmSync(dir, { recursive: true, force: true })
  await dropSiteDatabases()
})

describe('a change moved between two running copies of a site', () => {
  test('staged, looked at, applied; then refused where the copy moved on', async () => {
    const sale = await made.changeMade('Spring sale', 'Spring sale')
    await made.liveSays('Spring sale')

    const staged = await served.put(sale, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    expect(await served.live()).toContain('Home')
    const looked = (await (
      await served.call('GET', `${WORKSPACES}/${workspace}/render?path=/`)
    ).json()) as { html?: string }
    expect(looked.html).toContain('Spring sale')
    expect(await served.live()).not.toContain('Spring sale')

    const merged = await served.call('POST', `${WORKSPACES}/${workspace}/publish`, { accept: [] })
    expect(merged.status, await merged.clone().text()).toBe(200)
    await served.liveSays('Spring sale')
    const held = (await (await served.send(`${REMOTE}/changes/held?keys=${sale.key}`)).json()) as {
      held: string[]
    }
    expect(held.held).toEqual([sale.key])

    // The served copy edits its own page; the next change from the first meets it.
    await served.title('Ours')
    await served.liveSays('Ours')
    const summer = await made.changeMade('Summer', 'Summer')
    const refused = await served.put(summer)
    expect(refused.status).toBe(409)
    const said = (await refused.json()) as { workspace: string }
    expect(JSON.stringify(said)).toContain('title')
    expect(await served.live()).toContain('Ours')

    // Story 439: the conflict waits with both values, is answered for the change, and applies.
    const home = await served.home()
    const plan = (await (
      await served.call('GET', `${WORKSPACES}/${said.workspace}/publish`)
    ).json()) as { conflicts: Array<{ field: string; mine: unknown; theirs: unknown }> }
    expect(plan.conflicts).toMatchObject([{ field: 'title||', mine: 'Summer', theirs: 'Ours' }])
    // Story 457: a staged change is settled only once opened to work in.
    const opened = await served.call('POST', `${WORKSPACES}/${said.workspace}/editable`)
    expect(opened.status, await opened.clone().text()).toBe(200)
    const answered = await served.call('POST', `${WORKSPACES}/${said.workspace}/conflicts`, {
      page: home,
      answers: { 'title||': 'mine' },
    })
    expect(answered.status, await answered.clone().text()).toBe(200)
    const applied = await served.call('POST', `${WORKSPACES}/${said.workspace}/publish`, {
      accept: [],
    })
    expect(applied.status, await applied.clone().text()).toBe(200)
    await served.liveSays('Summer')
    const summerHeld = (await (
      await served.send(`${REMOTE}/changes/held?keys=${summer.key}`)
    ).json()) as { held: string[] }
    expect(summerHeld.held).toEqual([summer.key])
  }, 120_000)

  test('story 434: a change staged after another, into the same workspace, builds on it', async () => {
    let offers = ''
    const made1 = await made.changeOf('Offers', async (w) => {
      offers = await made.newPage('Offers', 'Offers', w)
    })
    const made2 = await made.changeOf('Half price', (w) => made.retitle(offers, 'Half price', w))
    const first = await served.put(made1, '?stage=true')
    expect(first.status, await first.clone().text()).toBe(200)
    const { workspace } = (await first.json()) as { workspace: string }
    const second = await served.put(made2, `?stage=true&into=${workspace}`)
    expect(second.status, await second.clone().text()).toBe(200)
    expect((await served.live('/offers/')).includes('Half price')).toBe(false)
    const merged = await served.call('POST', `${WORKSPACES}/${workspace}/publish`, { accept: [] })
    expect(merged.status, await merged.clone().text()).toBe(200)
    for (let n = 0; n < 60 && !(await served.live('/offers/')).includes('Half price'); n++)
      await Bun.sleep(500)
    expect(await served.live('/offers/')).toContain('Half price')
  }, 120_000)

  test('story 436: two workspaces making the same new page each merge, and it is made once', async () => {
    const events = await made.changeOf('Events', (w) => made.newPage('Events', 'Events', w))
    const stagings: string[] = []
    for (let i = 0; i < 2; i++) {
      const staged = await served.put(events, '?stage=true')
      expect(staged.status, await staged.clone().text()).toBe(200)
      const workspace = ((await staged.json()) as { workspace: string }).workspace
      stagings.push(workspace)
      // Story 729: an open workspace's name is refused, so each is renamed before the next.
      const renamed = await served.call('PATCH', `${WORKSPACES}/${workspace}`, {
        name: `Events ${i + 1}`,
      })
      expect(renamed.status, await renamed.clone().text()).toBe(200)
    }
    expect(new Set(stagings).size).toBe(2)
    for (const workspace of stagings) {
      const merged = await served.call('POST', `${WORKSPACES}/${workspace}/publish`, { accept: [] })
      expect(merged.status, await merged.clone().text()).toBe(200)
    }
    const roots = (await (
      await served.call('GET', `${API}/tree/document/root?skip=0&take=50`)
    ).json()) as { items: Array<{ variants: Array<{ name: string }> }> }
    expect(roots.items.filter((i) => i.variants[0]?.name === 'Events')).toHaveLength(1)
    for (let n = 0; n < 60 && !(await served.live('/events/')).includes('Events'); n++)
      await Bun.sleep(500)
    expect(await served.live('/events/')).toContain('Events')
  }, 120_000)

  test('story 782: a change that only publishes a page publishes it, and is told to have', async () => {
    let news = ''
    const live = await made.changeOf('News', async (w) => {
      news = await made.newPage('News', 'News', w)
    })
    expect((await served.put(live)).status).toBe(200)
    const down = await made.changeOf('News down', (w) => made.unpublish(news, w))
    expect((await served.put(down)).status).toBe(200)
    const drafted = await made.changeOf('News drafted', (w) => made.draft(news, 'Latest', w))
    expect((await served.put(drafted)).status).toBe(200)
    const finding = `publishes-shared-draft:${news}`
    const change = await made.changeOf('News live', (w) => made.bringBack(news, w), [finding])
    expect(await served.live('/news/')).not.toContain('Latest')

    const staged = await served.put(change, '?stage=true')
    expect(staged.status, await staged.clone().text()).toBe(200)
    const { workspace } = (await staged.json()) as { workspace: string }
    const merge = (accept: string[]) =>
      served.send(`${REMOTE}/workspaces/${workspace}/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ accept }),
      })
    expect((await merge([])).status).toBe(409)
    const merged = await merge([finding])
    expect(merged.status, await merged.clone().text()).toBe(200)
    expect(await merged.json()).toMatchObject({
      published: [{ key: news, name: 'News', published: true }],
    })
    for (let n = 0; n < 60 && !(await served.live('/news/')).includes('Latest'); n++)
      await Bun.sleep(500)
    expect(await served.live('/news/')).toContain('Latest')
  }, 120_000)
})
