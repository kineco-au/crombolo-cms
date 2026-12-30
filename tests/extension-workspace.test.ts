/**
 * Story 459: an extension's writes are the person's, in their workspace. A write through
 * `api` from a back-office route lands in the workspace the back office named, in the
 * person's own with `mine`, is refused in one they may not use, and on a site requiring
 * workspaces is never refused for naming none. Its public routes, on a workspace's address,
 * read that workspace's content and take no visitor's write.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { join } from 'node:path'
import { USER_DELEGATE } from '@crombolo/backoffice-host'
import { typeTemplateKey } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { linkedDependencies, siteDeclaring } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

const PAGE_TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

/** Makes a page through `api` from a back-office route, as the person calling it. */
const WRITER = `import { notice, route, screen } from '@crombolo/extension'

export function writer() {
  return {
    id: 'writer',
    section: 'site',
    capabilities: ['api'],
    routes: [
      route('make', {
        POST: async (request, { bundle }) => {
          const made = await bundle.api.post('management/api/v1/document', await request.json())
          return Response.json({ status: made.status, key: made.headers.get('umb-generated-resource'), body: await made.text() })
        },
      }, { audience: 'backoffice' }),
      route('copy', {
        POST: async (request, { bundle }) => {
          const { key } = await request.json()
          const made = await bundle.api.post('management/api/v1/document-type/' + key + '/copy', { target: null })
          return Response.json({ status: made.status, key: made.headers.get('umb-generated-resource'), body: await made.text() })
        },
      }, { audience: 'backoffice' }),
    ],
    screens: {
      maker: {
        view: () => screen('Maker', []),
        actions: {
          make: async ({ bundle, input }) => {
            const made = await bundle.api.post('management/api/v1/document', input.page)
            return { screen: screen('Maker', [notice(String(made.status))]), state: { key: made.headers.get('umb-generated-resource') } }
          },
        },
      },
    },
  }
}
`

/** Reads a page's name through \`api\`, and keeps what visitors send, under /shop. */
const SHOP = `import { defineBundleTables, route } from '@crombolo/extension'

export function shop() {
  return {
    id: 'shop',
    section: 'site',
    capabilities: ['api'],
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
    ],
  }
}
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

/** The site with both extensions, workspaces on, `writer` granted user.delegate and booted again. */
async function site() {
  const dir = siteDeclaring('extension-workspace', {
    '@acme/writer': {
      json: {
        exports: './index.js',
        crombolo: {
          id: 'writer',
          name: 'Writer',
          server: 'writer',
          permissions: { 'user.delegate': 'Makes pages for the person using it' },
        },
      },
      files: { 'index.js': WRITER },
    },
    '@acme/shop': {
      json: {
        exports: './index.js',
        crombolo: {
          id: 'shop',
          name: 'Shop',
          server: 'shop',
          migrations: 'compatible',
          root: { path: '/shop', type: 'contentPage' },
          permissions: {
            'content.read': 'Shows the pages it sells',
            'routes.public': 'Answers under /shop',
            'data.tables': 'Keeps what visitors send',
          },
        },
      },
      files: { 'index.js': SHOP },
    },
  })
  linkedDependencies(dir)
  writeFiles(dir, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const config = {
    siteDir: dir,
    schemaDir: join(dir, 'schema'),
    componentsDir: join(dir, 'components'),
    sqliteFile: join(dir, 'site.sqlite'),
    workspaces: true,
    extensions: {
      shop: { grant: ['content.read', 'routes.public', 'data.tables'] },
    },
  }
  const first = await signedInServer({ eachPublished: true, config })
  const granted = await first.post(`${BACKOFFICE}/crombolo/api/bundles/grant`, {
    id: 'writer',
    grant: [USER_DELEGATE],
  })
  expect(granted.status, await granted.clone().text()).toBe(200)
  await first.db.close()
  const h = await signedInServer({ eachPublished: true, config, keepDatabase: true })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const componentKey = typeTemplateKey(typeKey)
  const pageBody = (name: string) => ({
    documentType: { id: typeKey },
    template: { id: componentKey },
    parent: null,
    values: [{ alias: 'title', culture: null, segment: null, value: name }],
    variants: [{ culture: null, segment: null, name }],
  })
  /** The extension's route, called from the back office in a workspace when one is named. */
  const make = async (who: Harness, name: string, workspace?: string) =>
    (await (
      await who.call(`${BACKOFFICE}/crombolo/api/bundle/writer/make`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...(workspace ? { 'crombolo-workspace': workspace } : {}),
        },
        body: JSON.stringify(pageBody(name)),
      })
    ).json()) as { status: number; key: string | null; body: string }
  const status = async (key: string, workspace?: string) =>
    (
      await h.call(`${V1}/document/${key}`, {
        headers: workspace ? { 'crombolo-workspace': workspace } : {},
      })
    ).status
  const opened = async (who: Harness, name: string) => {
    const response = await who.call(WORKSPACES, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    })
    expect(response.status).toBe(201)
    return (await response.json()) as { key: string }
  }
  return { h, make, status, opened, pageBody, typeKey }
}

describe(`an extension's writes are the person's, in their workspace (${dialectUnderTest})`, () => {
  test('a write from its route lands in the workspace the back office names', async () => {
    const { h, make, status, opened } = await site()
    const sale = await opened(h, 'Spring sale')
    const made = await make(h, 'Sale page', sale.key)
    expect(made.status, made.body).toBe(201)
    expect(await status(made.key as string, sale.key)).toBe(200)
    expect(await status(made.key as string)).toBe(404)

    // With none named, as before, it is Main's.
    const shared = await make(h, 'Main page')
    expect(shared.status, shared.body).toBe(201)
    expect(await status(shared.key as string)).toBe(200)
  }, 90_000)

  test('it copies a type there, which Main then has no copy of (story 906)', async () => {
    const { h, opened, typeKey } = await site()
    const sale = await opened(h, 'Spring sale')
    const inSale = { 'content-type': 'application/json', 'crombolo-workspace': sale.key }
    const answered = await h.call(`${BACKOFFICE}/crombolo/api/bundle/writer/copy`, {
      method: 'POST',
      headers: inSale,
      body: JSON.stringify({ key: typeKey }),
    })
    const copied = (await answered.json()) as { status: number; key: string; body: string }
    expect(copied.status, copied.body).toBe(201)
    const at = `${V1}/document-type/${copied.key}`
    expect((await h.call(at, { headers: inSale })).status).toBe(200)
    expect((await h.call(at)).status).toBe(404)
  }, 90_000)

  test('a write from its screen lands there too', async () => {
    const { h, status, opened, pageBody } = await site()
    const sale = await opened(h, 'Spring sale')
    const answered = await h.call(`${BACKOFFICE}/crombolo/api/bundle/writer/_screen/maker`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': sale.key },
      body: JSON.stringify({ action: 'make', input: { page: pageBody('Screen page') } }),
    })
    const body = (await answered.json()) as { state?: { key?: string }; problem?: string }
    expect(body.problem).toBeUndefined()
    const key = body.state?.key as string
    expect(await status(key, sale.key)).toBe(200)
    expect(await status(key)).toBe(404)
  }, 90_000)

  test('in one they may not use, refused as the API refuses', async () => {
    const { h, make, opened } = await site()
    const writer = await signInAsGroup(h, 'admin', 'someone-else@example.com')
    const theirs = await opened(writer, 'Theirs')
    const refused = await make(h, 'Not here', theirs.key)
    expect(refused.status).toBe(404)
    expect(refused.body).toContain('There is no such workspace.')
  }, 90_000)
})

describe(`its public routes on a workspace's address (${dialectUnderTest})`, () => {
  test('read the workspace’s content and refuse a visitor’s write (409)', async () => {
    const { h, opened, pageBody } = await site()
    const created = await h.post(`${V1}/document`, pageBody('Main name'))
    expect(created.status).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const sale = await opened(h, 'Spring sale')
    const inSale = { 'content-type': 'application/json', 'crombolo-workspace': sale.key }
    const document = (await (
      await h.call(`${V1}/document/${key}`, { headers: inSale })
    ).json()) as Record<string, unknown>
    const renamed = await h.call(`${V1}/document/${key}`, {
      method: 'PUT',
      headers: inSale,
      body: JSON.stringify({
        ...document,
        variants: [{ culture: null, segment: null, name: 'Sale name' }],
      }),
    })
    expect(renamed.status, await renamed.clone().text()).toBe(200)

    // On the site itself: Main's content, and the write is taken.
    const visit = (path: string, init: RequestInit = {}, cookie = '') =>
      h.server.fetch(
        new Request(`http://localhost${path}`, {
          ...init,
          headers: { ...(cookie ? { cookie } : {}), ...(init.headers ?? {}) },
          redirect: 'manual',
        }),
      )
    expect(await (await visit(`/shop/page/${key}`)).json()).toEqual({
      status: 200,
      name: 'Main name',
    })
    expect((await visit('/shop/entries', { method: 'POST', body: 'real' })).status).toBe(200)

    // On the workspace's address, through the link a member is given.
    const opening = (await (
      await h.call(`${WORKSPACES}/${sale.key}/open`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ path: '/shop/entries' }),
      })
    ).json()) as { url: string }
    const followed = await h.server.fetch(new Request(opening.url, { redirect: 'manual' }))
    const cookie = (followed.headers.getSetCookie()[0] ?? '').split(';')[0] as string
    expect(cookie).not.toBe('')
    expect(await (await visit(`/shop/page/${key}`, {}, cookie)).json()).toEqual({
      status: 200,
      name: 'Sale name',
    })
    const write = await visit('/shop/entries', { method: 'POST', body: 'test' }, cookie)
    expect(write.status).toBe(409)
    expect(((await write.json()) as { title: string }).title).toBe("This is a workspace's preview")
    expect(await (await visit('/shop/entries')).json()).toEqual(['real'])
  }, 90_000)
})
