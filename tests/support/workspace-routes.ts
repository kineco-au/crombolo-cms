/** Story 769: a site with a route of its own, and workspaces whose routes differ from it. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { BACKOFFICE, type Harness, ORIGIN, signedInServer, V1 } from './harness.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

export const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
export const ROUTES = `${BACKOFFICE}/crombolo/api/routes`
const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }

const TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
})
`

export const MAIN_ROUTES = `import { ok, route } from '@crombolo/crombolo/routes'

export const hello = route('/api/hello', { GET: () => ok({ by: 'main', pid: process.pid }) })
export const gone = route('/api/gone', { GET: () => ok({ by: 'main' }) })
`

const opened: Harness[] = []
const dirs: string[] = []

export async function closeSites(): Promise<void> {
  for (const h of opened.splice(0)) await h.db.close().catch(() => {})
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true })
}

export async function until(what: () => boolean | Promise<boolean>, ms = 10_000): Promise<void> {
  const end = Date.now() + ms
  while (!(await what())) {
    if (Date.now() > end) throw new Error('It did not happen in time.')
    await Bun.sleep(20)
  }
}

export async function routesSite(
  options: {
    files?: Record<string, string> | ((root: string) => Record<string, string>)
    config?: Record<string, unknown>
    /** A site's folder already made, its package.json kept. */
    made?: string
    /** A database in memory, whose workspaces' views run on the node. */
    memory?: boolean
  } = {},
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = options.made ?? mkdtempSync(join(process.cwd(), 'output', 'workspace-routes-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx':
      'export default ({ content }) => <main>{content.name}</main>\n',
    'components/routes/hello.ts': MAIN_ROUTES,
    ...(options.made ? {} : { 'package.json': '{ "name": "site", "type": "module" }\n' }),
    ...(typeof options.files === 'function' ? options.files(root) : options.files),
  })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      logsDir: join(root, 'logs'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      links: { maxDays: 30 },
      ...(options.memory ? {} : { sqliteFile: join(root, 'site.sqlite') }),
      apiClient: CLIENT,
      content: { actAs: CLIENT.id },
      runJobs: false,
      ...options.config,
    } as never,
  })
  opened.push(h)
  const db = h.server.db
  const send = (method: string, path: string, body?: unknown, workspace?: string, who = h) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const need = async (answer: Promise<Response>) => {
    const response = await answer
    if (!response.ok) throw new Error(`${response.status}: ${await response.text()}`)
    return response
  }
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const page = async (name: string, parent: string | null) => {
    const created = await need(
      send('POST', `${V1}/document`, {
        documentType: { id: typeKey },
        parent: parent ? { id: parent } : null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      }),
    )
    const key = created.headers.get('umb-generated-resource') as string
    await need(
      send('PUT', `${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] }),
    )
    return key
  }
  const home = await page('Home', null)

  const file = (path: string) => `${V1}/partial-view/${encodeURIComponent(path)}`
  /** Makes or changes one component, in Main or a workspace. */
  const save = async (path: string, content: string, workspace?: string, who = h) => {
    const changed = await send('PUT', file(path), { content }, workspace, who)
    if (changed.status !== 404) return changed
    const at = path.lastIndexOf('/')
    return send(
      'POST',
      `${V1}/partial-view`,
      { name: path.slice(at + 1), parent: { path: path.slice(0, at) }, content },
      workspace,
      who,
    )
  }
  const workspace = async (name: string, files: Record<string, string> = {}, who = h) => {
    const made = await need(send('POST', WORKSPACES, { name }, undefined, who))
    const { key } = (await made.json()) as { key: string }
    for (const [path, content] of Object.entries(files)) await need(save(path, content, key))
    return key
  }
  const hostOf = (key: string) => `${key.replaceAll('-', '')}.preview.test`

  /** A browser let into a workspace's site, or with none, one on the live site. */
  const browser = async (key?: string) => {
    const jar = new Map<string, string>()
    const cookie = () => [...jar].map(([k, v]) => `${k}=${v}`).join('; ')
    const origin = key ? `http://${hostOf(key)}` : ORIGIN
    const fetch = async (path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers)
      const all = [cookie(), headers.get('cookie')].filter(Boolean).join('; ')
      if (all) headers.set('cookie', all)
      const response = await h.server.fetch(
        new Request(path.startsWith('/') ? `${origin}${path}` : path, {
          ...init,
          headers,
          redirect: 'manual',
        }),
      )
      for (const set of response.headers.getSetCookie()) {
        const [pair = ''] = set.split(';')
        jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
      }
      return response
    }
    if (key) {
      const opening = await need(send('POST', `${WORKSPACES}/${key}/open`, { path: '/' }))
      const let_in = await fetch(((await opening.json()) as { url: string }).url)
      if (let_in.status !== 303) throw new Error(`Not let in: ${let_in.status}`)
    }
    return { fetch, cookie, origin }
  }
  const log = join(root, 'said.jsonl')
  /** What the routes under test wrote as they ran. */
  const said = (): string[] =>
    existsSync(log) ? readFileSync(log, 'utf8').split('\n').filter(Boolean) : []
  return { h, db, root, log, said, home, page, send, need, save, workspace, browser, hostOf, file }
}

export type RoutesSite = Awaited<ReturnType<typeof routesSite>>
