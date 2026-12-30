/**
 * Story 725: an operation a template wraps in `interceptable` is performed when the live site
 * renders the page, and intercepted when Main's preview, a workspace's site or its preview
 * does, in a workspace's own process too. The page lists what was not performed, is never
 * kept or shared, and each operation is one line of the log.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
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
const enc = encodeURIComponent
const CARD = 'Intercepted, not performed'
const PRIVATE = 'private, no-store'

const TYPE = `import { pageType } from '@crombolo/crombolo/schema'

export const contentPage = pageType({ name: 'Page', allowAtRoot: true })
`

/** A template that counts its views: performed on the live site, intercepted elsewhere. */
const view = (by: string) => `import { interceptable } from '@crombolo/crombolo/server'

export default async function Page() {
  const said = await interceptable('Count a page view', async () => {
    ;(globalThis.__viewed ??= []).push('${by}')
    return 'performed'
  }, {
    shows: 'the home page',
    whenIntercepted: ({ preview, workspace }) => 'intercepted ' + preview + ' ' + (workspace ?? 'main'),
  })
  return <main><p id="said">${by} {said}</p></main>
}
`

const viewed = () => ((globalThis as { __viewed?: string[] }).__viewed ??= [])

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'interceptable-pages-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': TYPE,
    'components/content-types/contentPage.tsx': view('main'),
    'package.json': '{ "name": "site", "type": "module" }\n',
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
      logsDir: join(root, 'logs'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      sqliteFile: join(root, 'site.sqlite'),
    } as never,
  })
  open.push(h)
  h.server.jobs.stop()
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const created = await send('POST', `${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  expect(created.status, await created.clone().text()).toBe(201)
  const home = created.headers.get('umb-generated-resource') as string
  await send('PUT', `${V1}/document/${home}/publish`, { publishSchedules: [{ culture: null }] })

  /** A workspace; `change` gives it its own template, so its pages render in its process. */
  const opened = async (name: string, change: boolean) => {
    const made = await send('POST', WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = ((await made.json()) as { key: string }).key
    if (change) {
      const saved = await send(
        'PUT',
        `${V1}/partial-view/${enc('/content-types/contentPage.tsx')}`,
        { content: view('workspace') },
        key,
      )
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    return key
  }
  const enterPreview = async (workspace?: string) => {
    const entered = await send(
      'GET',
      `${V1}/document/${home}/preview-url?providerAlias=umbDocumentUrlProvider`,
      undefined,
      workspace,
    )
    expect(entered.status).toBe(200)
  }
  /** A cookie-less browser let into a workspace's site through its open handoff. */
  const onSite = async (key: string) => {
    const opening = await send('POST', `${WORKSPACES}/${key}/open`, { path: '/' })
    expect(opening.status, await opening.clone().text()).toBe(200)
    const handoff = await h.server.fetch(
      new Request(((await opening.json()) as { url: string }).url, { redirect: 'manual' }),
    )
    expect(handoff.status).toBe(303)
    const cookie = handoff.headers
      .getSetCookie()
      .map((set) => set.split(';')[0])
      .join('; ')
    const host = `http://${key.replaceAll('-', '')}.preview.test`
    return (path: string) =>
      h.server.fetch(new Request(`${host}${path}`, { headers: { cookie }, redirect: 'manual' }))
  }
  const logged = () =>
    readdirSync(join(root, 'logs'))
      .flatMap((file) => readFileSync(join(root, 'logs', file), 'utf8').split('\n'))
      .filter((line) => line.includes('"SourceContext":"crombolo.intercepted"'))
      .map((line) => JSON.parse(line) as Record<string, unknown>)
  viewed().length = 0
  return { h, home, opened, enterPreview, onSite, logged }
}

const said = (html: string) => /<p id="said">(.*?)<\/p>/.exec(html)?.[1]?.replaceAll('<!-- -->', '')

/** The page as it was answered, and that it lists the view as not performed, unkept. */
async function intercepted(response: Response) {
  expect(response.status).toBe(200)
  const html = await response.text()
  expect(html).toContain(CARD)
  expect(html).toContain('Count a page view')
  expect(html).toContain('the home page')
  expect(response.headers.get('cache-control')).toBe(PRIVATE)
  expect(response.headers.get('etag')).toBeNull()
  return said(html)
}

describe(`an operation a template wraps (story 725, ${dialectUnderTest})`, () => {
  test('on the live site it is performed, and the page is as it was', async () => {
    const s = await site()
    const page = await s.h.server.fetch(new Request(`${ORIGIN}/`))
    expect(page.status).toBe(200)
    const html = await page.text()
    expect(said(html)).toBe('main performed')
    expect(html).not.toContain(CARD)
    expect(page.headers.get('cache-control') ?? '').not.toContain('private')
    expect(viewed()).toEqual(['main'])
    expect(s.logged()).toEqual([])
  })

  test("in Main's preview it is intercepted, listed on the page and logged", async () => {
    const s = await site()
    await s.enterPreview()
    expect(await intercepted(await s.h.call(`/${s.home}`))).toBe('main intercepted true main')
    expect(viewed()).toEqual([])
    expect(s.logged()).toHaveLength(1)
    expect(s.logged()[0]).toMatchObject({
      does: 'Count a page view',
      place: "Main's preview",
      from: `the page /${s.home}`,
    })
    expect(JSON.stringify(s.logged())).not.toContain('the home page')
  })

  test("on a workspace's site, where it changed no template, it is intercepted", async () => {
    const s = await site()
    const key = await s.opened('Untouched', false)
    const get = await s.onSite(key)
    expect(await intercepted(await get('/'))).toBe('main intercepted false Untouched')
    expect(viewed()).toEqual([])
    expect(s.logged()[0]).toMatchObject({ place: 'the workspace "Untouched"', from: 'the page /' })
  })

  test("on a workspace's site and in its preview, its own template in its process intercepts it", async () => {
    const s = await site()
    const key = await s.opened('Spring sale', true)
    const get = await s.onSite(key)
    expect(await intercepted(await get('/'))).toBe('workspace intercepted false Spring sale')
    expect(s.h.server.workspaceProcesses?.pidOf(key)).toBeDefined()

    await s.enterPreview(key)
    expect(await intercepted(await s.h.call(`/${s.home}`))).toBe(
      'workspace intercepted true Spring sale',
    )
    // Logged here, by the node, as the page it rendered.
    expect(s.logged().map((line) => [line.place, line.from])).toEqual([
      ['the workspace "Spring sale"', 'the page /'],
      ['the preview of the workspace "Spring sale"', `the page /${s.home}`],
    ])
    expect(viewed()).toEqual([])
  })
})
