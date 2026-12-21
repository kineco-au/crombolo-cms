/**
 * Story 717: a workspace that changed its views renders in a process of its own, and its
 * pages there reach the site's services as Main's do: queries, members, media, jobs,
 * content, the shop and the visitor's cart, as the same visitor.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce } from '@crombolo/commerce-sample'
import { Outcome, ok } from '@crombolo/core'
import { ContentTypeRepository, DocumentRepository, defineSiteTables } from '@crombolo/data'
import type { QueryCaller } from '@crombolo/render'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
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
const IMAGE_TYPE = 'cc07b313-0843-4aa8-bbda-871c8da728c8'
const MUG = 'sample:variant:MUG-S'

const siteTables = defineSiteTables([
  {
    name: 'species',
    release: '1.0.0',
    up: (s) => s.createTable('species', { id: s.integer().primaryKey(), name: s.text() }),
  },
])

const species = {
  // biome-ignore lint/suspicious/noExplicitAny: the test's own table
  async count(db: any, _caller: QueryCaller, more: number) {
    const rows = await db.selectFrom('species').selectAll().execute()
    return ok(rows.length + more)
  },
  async asker(_db: unknown, caller: QueryCaller) {
    return ok((await caller.member())?.name ?? 'a visitor')
  },
  async hidden() {
    return Outcome.notFound('no such species')
  },
  async broken() {
    throw new Error('the table is gone')
  },
  async odd() {
    return ok({ describe: () => 'a function' })
  },
}

/** A page whose layout-like part runs `code`, and prints what it answers. */
const part = (code: string) => `import { cart, site } from '@crombolo/crombolo/server'
void cart
export default async () => {
  const value = await (async () => { ${code} })()
  return <output>{JSON.stringify(value)}</output>
}
`

async function services(code: string) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-services-'))
  dirs.push(root)
  for (const dir of ['scripts', 'css']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts':
      "import { pageType } from '@crombolo/crombolo/schema'\n\nexport const contentPage = pageType({ name: 'Page', allowAtRoot: true })\n",
    'components/content-types/contentPage.tsx':
      "import Heading from '../parts/heading.tsx'\nimport Asks from '../parts/asks.tsx'\nexport default () => <main><Heading /><Asks /></main>\n",
    'components/parts/heading.tsx': 'export default () => <h1>Welcome</h1>\n',
    'components/parts/asks.tsx': part(code),
    'package.json': '{ "name": "site" }\n',
  })
  const carts = new Map()
  const connector = sampleCommerce({ carts })
  const h = await signedInServer({
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      sqliteFile: join(root, 'site.sqlite'),
      database: { tables: siteTables },
      queries: { species },
      commerce: connector,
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
  const typeKey = (await new ContentTypeRepository(db).byAlias('contentPage'))?.key as string
  const created = await send('POST', `${V1}/document`, {
    documentType: { id: typeKey },
    parent: null,
    values: [],
    variants: [{ culture: null, segment: null, name: 'Home' }],
  })
  const home = created.headers.get('umb-generated-resource') as string
  await send('PUT', `${V1}/document/${home}/publish`, { publishSchedules: [{ culture: null }] })

  const made = (await (await send('POST', WORKSPACES, { name: 'Spring sale' })).json()) as {
    key: string
  }
  const saved = await send(
    'PUT',
    `${V1}/partial-view/${encodeURIComponent('/parts/heading.tsx')}`,
    { content: 'export default () => <h1>Sale {String(process.pid)}</h1>\n' },
    made.key,
  )
  expect(saved.status).toBe(200)

  const host = `http://${made.key.replaceAll('-', '')}.preview.test`
  let entry = ''
  /** The page on the workspace's own address, as someone who opened it. */
  const visit = async (cookie = '') => {
    if (!entry) {
      const opening = (await (
        await send('POST', `${WORKSPACES}/${made.key}/open`, { path: '/' })
      ).json()) as { url: string }
      const first = await h.server.fetch(new Request(opening.url, { redirect: 'manual' }))
      entry = first.headers.getSetCookie()[0]?.split(';')[0] ?? ''
    }
    return h.server.fetch(
      new Request(`${host}/`, { headers: { cookie: [entry, cookie].filter(Boolean).join('; ') } }),
    )
  }
  const main = (cookie = '') =>
    h.server.fetch(new Request('http://localhost/', { headers: cookie ? { cookie } : {} }))
  const checked = async () =>
    (await (await send('GET', `${WORKSPACES}/${made.key}/render?path=/`)).json()) as {
      status: string
      html?: string
      error?: string
    }
  return { h, db, carts, connector, home, workspace: made.key, visit, main, checked }
}

const printed = (html: string) => {
  const found = /<output>(.*?)<\/output>/s.exec(html)?.[1]
  return found === undefined
    ? html
    : JSON.parse(found.replaceAll('&quot;', '"').replaceAll('&#34;', '"').replaceAll('&amp;', '&'))
}

describe(`the site's services in a workspace's own process (${dialectUnderTest})`, () => {
  test('queries, members, jobs, content and the shop answer as they do in Main', async () => {
    const s = await services(`
      const all = site()
      const listing = await all.commerce.search('mug')
      return {
        count: (await all.queries.species.count(2)).unwrap(),
        asker: (await all.queries.species.asker()).unwrap(),
        hidden: (await all.queries.species.hidden()).match({ ok: () => 'ok', outcome: (o) => [o.status, o.message] }),
        me: (await all.members.me()).match({ ok: () => 'ok', outcome: (o) => o.status }),
        job: (await all.jobs.status('00000000-0000-4000-8000-000000000001')) ?? null,
        write: (await all.content.delete('00000000-0000-4000-8000-000000000001')).match({ ok: () => 'ok', outcome: (o) => [o.status, o.message] }),
        products: listing.products.map((p) => p.title),
        more: listing.href({ sort: 'price' }),
        customer: await all.commerce.customer(),
        cart: await cart().count(),
      }`)
    const main = printed(await (await s.main()).text())
    expect(main).toMatchObject({ count: 2, asker: 'a visitor', hidden: [404, 'no such species'] })
    expect(main.products.length).toBeGreaterThan(0)
    expect(main.write[0]).toBe(403)

    const response = await s.visit()
    const html = await response.text()
    expect(html).toContain('<h1>Sale ')
    expect(html).not.toContain(`Sale ${process.pid}<`)
    expect(printed(html)).toEqual(main)
    expect(s.h.server.workspaceProcesses?.pidOf(s.workspace)).toBeGreaterThan(0)

    // The workspace's own check of the page renders it with them too.
    const checked = await s.checked()
    expect(checked.status).toBe('ok')
    expect(printed(checked.html ?? '')).toEqual(main)
  })

  test("the visitor's cart is theirs, and media is read by key", async () => {
    const s = await services(`
      const picture = await site().media.get('00000000-0000-4000-8000-000000000717')
      return {
        cart: await cart().count(),
        picture: picture.match({ ok: (m) => [m.name, m.url], outcome: (o) => o.status }),
      }`)
    const media = new DocumentRepository(s.db, {
      kind: 'media',
      nodeState: s.h.server.schema.nodeState,
    })
    await media.create({
      key: '00000000-0000-4000-8000-000000000717',
      contentTypeKey: IMAGE_TYPE,
      parentKey: null,
      variants: [{ culture: null, segment: null, name: 'Harbour' }],
      values: [
        {
          alias: 'umbracoFile',
          culture: null,
          segment: null,
          value: { src: '/media/abc/harbour.jpg' },
        },
      ],
    })
    const made = await s.connector.createCart([{ variantId: MUG, quantity: 3 } as never], {
      context: { culture: '' },
      signal: new AbortController().signal,
    })
    const cookie = `__Host-crombolo-cart=${encodeURIComponent(made.id)}`
    const main = printed(await (await s.main(cookie)).text())
    expect(main).toEqual({ cart: 3, picture: ['Harbour', '/media/abc/harbour.jpg'] })
    const response = await s.visit(cookie)
    expect(printed(await response.text())).toEqual(main)
    expect(response.headers.get('cache-control')).toContain('private')
    expect(printed(await (await s.visit()).text())).toMatchObject({ cart: 0 })
  })

  test("a refusal unwrapped is the page's answer, and the process goes on", async () => {
    const s = await services('return (await site().queries.species.hidden()).unwrap()')
    expect((await s.main()).status).toBe(404)
    expect((await s.visit()).status).toBe(404)
    const pid = s.h.server.workspaceProcesses?.pidOf(s.workspace)
    expect((await s.visit()).status).toBe(404)
    expect(s.h.server.workspaceProcesses?.pidOf(s.workspace)).toBe(pid as number)
  })

  test("a query that fails is the page's error, in its own words", async () => {
    const s = await services('return (await site().queries.species.broken()).unwrap()')
    expect(await s.checked()).toMatchObject({
      status: 'error',
      error: 'site().queries.species.broken failed: the table is gone',
    })
    expect(s.h.server.workspaceProcesses?.pidOf(s.workspace)).toBeGreaterThan(0)
  })

  test('what cannot cross between the two is said, not waited for', async () => {
    const answered = await services('return (await site().queries.species.odd()).unwrap()')
    expect((await answered.checked()).error).toContain(
      'site().queries.species.odd answered something other than plain values',
    )
    const given = await services('return (await site().queries.species.count(() => 1)).unwrap()')
    expect((await given.checked()).error).toContain(
      'site().queries.species.count was given something other than plain values',
    )
  })
})
