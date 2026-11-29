/**
 * Story 459: every node runs the site's extensions. On a site with a node serving the
 * back office and another serving the site alone (`web`), the `web` node renders an
 * extension's components, answers its public routes, reads the site through `api`, and
 * writes its tables; its writes to the site's content are refused there.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ComponentRepository, ContentTypeRepository } from '@crombolo/data'
import type { ServerHandle } from '@crombolo/server'
import { siteDeclaring } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import { bootServer, type Harness, signedInServer, V1 } from './support/harness.ts'

const open: Harness[] = []
const servers: ServerHandle[] = []
afterEach(async () => {
  while (servers.length > 0)
    await servers
      .pop()
      ?.close()
      .catch(() => {})
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

const CARD = `export default function Card({ heading }) {
  return <aside class="card">{heading}</aside>
}
`

const SHOP = `import { defineBundleTables, route } from '@crombolo/extension'
import Card from './card.jsx'

export function shop() {
  return {
    id: 'shop',
    section: 'content',
    capabilities: ['api'],
    components: { card: Card },
    tables: defineBundleTables('shop', [
      { name: 'entries', release: '1.0.0', up: (s) => s.createTable('entry', { id: s.uuid().primaryKey(), text: s.text() }) },
    ]),
    routes: [
      route('/shop/page/:key', {
        GET: async (_r, { bundle, params }) => {
          const read = await bundle.api.get('management/api/v1/document/' + params.key)
          const body = read.ok ? await read.json() : null
          return Response.json({ status: read.status, name: body?.variants?.[0]?.name ?? null })
        },
      }),
      route('/shop/entries', {
        GET: async (_r, { bundle }) => Response.json((await bundle.database.selectFrom('entry').select('text').execute()).map((row) => row.text)),
        POST: async (request, { bundle }) => {
          await bundle.database.insertInto('entry').values({ id: crypto.randomUUID(), text: await request.text() }).execute()
          return Response.json({ ok: true })
        },
      }),
      route('/shop/rename/:key', {
        POST: async (_r, { bundle, params }) => {
          const made = await bundle.api.delete('management/api/v1/document/' + params.key)
          return Response.json({ status: made.status, body: await made.text() })
        },
      }),
    ],
  }
}
`

const PAGE_TOML = `[content-type]
alias = "page"
name = "Page"
allow-at-root = true
components = ["page"]
default-component = "page"
`

const PAGE = `import { Extension } from '@crombolo/crombolo'

export default function Page() {
  return <main><Extension use="shop/card" heading="From the extension" /></main>
}
`

describe(`an extension on a node that serves the site alone (${dialectUnderTest})`, () => {
  test('renders its components, answers its routes and writes its tables; refuses its content writes', async () => {
    const dir = siteDeclaring('extension-web-node', {
      '@acme/shop': {
        json: {
          exports: './index.js',
          crombolo: {
            id: 'shop',
            name: 'Shop',
            server: 'shop',
            migrations: 'compatible',
            root: { path: '/shop', type: 'page' },
            permissions: {
              'content.read': 'Shows the pages it sells',
              'content.write': 'Takes down a page',
              'routes.public': 'Answers under /shop',
              'data.tables': 'Keeps what visitors send',
              templates: 'Renders its card into pages',
            },
          },
        },
        files: { 'index.js': SHOP, 'card.jsx': CARD },
      },
    })
    mkdirSync(join(dir, 'schema', 'content-types'), { recursive: true })
    writeFileSync(join(dir, 'schema', 'schema.toml'), '[schema]\nversion = "1.0.0"\n')
    writeFileSync(join(dir, 'schema', 'content-types', 'page.toml'), PAGE_TOML)
    writeFileSync(join(dir, 'components', 'page.tsx'), PAGE)
    const config = {
      siteDir: dir,
      schemaDir: join(dir, 'schema'),
      componentsDir: join(dir, 'components'),
      sqliteFile: join(dir, 'site.sqlite'),
      extensions: {
        shop: {
          grant: ['content.read', 'content.write', 'routes.public', 'data.tables', 'templates'],
        },
      },
    }
    // The node that serves the back office makes and publishes a page, and the tables.
    const h = await signedInServer({ config })
    open.push(h)
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('page'))?.key as string
    const componentKey = (await new ComponentRepository(h.server.db).byAlias('page'))?.key as string
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      template: { id: componentKey },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Home' }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await h.call(`${V1}/document/${key}/publish`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ publishSchedules: [{ culture: null }] }),
    })
    expect(published.status).toBe(200)

    const web = await bootServer({ config: { ...config, role: 'web' }, keepDatabase: true })
    servers.push(web)
    const visit = (path: string, init?: RequestInit) =>
      web.fetch(new Request(`http://localhost${path}`, init))

    // Its component, rendered in its process on the web node.
    const page = await visit('/')
    expect(page.status).toBe(200)
    expect(await page.text()).toContain('<aside class="card">From the extension</aside>')

    // Its public route, reading the site through `api` there.
    expect(await (await visit(`/shop/page/${key}`)).json()).toEqual({ status: 200, name: 'Home' })

    // A visitor's write to its tables, taken on the web node and seen on the other.
    expect(
      (await visit('/shop/entries', { method: 'POST', body: 'from the web node' })).status,
    ).toBe(200)
    const back = await h.server.fetch(new Request('http://localhost/shop/entries'))
    expect(await back.json()).toEqual(['from the web node'])

    // Its write to the site's content is refused where the back office is not.
    const refused = (await (await visit(`/shop/rename/${key}`, { method: 'POST' })).json()) as {
      status: number
      body: string
    }
    expect(refused.status).toBe(409)
    expect(refused.body).toContain('This node serves the site only')
    expect((await h.call(`${V1}/document/${key}`)).status).toBe(200)
  }, 120_000)
})
