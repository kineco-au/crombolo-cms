/**
 * Story 757: whoever used a preview link sees on every page that it is a preview, with a way out
 * that needs no script. Leaving ends the preview at once, destroys what its visit kept, and goes
 * to the same page on the live site, or its home page. Nobody else sees the label: not the live
 * site's visitors, an editor's own preview, a workspace's site, a part of a page, nor anything
 * that is not a page.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_CHECKOUT, sampleCommerce } from '@crombolo/commerce-sample'
import {
  ACTION_PLACE_FIELD,
  interceptedCard,
  PREVIEW_EXIT_PATH,
  PREVIEW_LABEL_CLASS,
  route,
} from '@crombolo/common'
import { PRODUCT_CATALOGUE_TYPE_KEY } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { labelIn } from '../packages/server/src/preview-label.ts'
import {
  PREVIEW_LINK_COOKIE,
  readPreviewCookie,
  signPreviewCookie,
} from '../packages/server/src/preview-links.ts'
import { previewSigningSecret } from '../packages/server/src/preview-tokens.ts'
import { SCRATCH_COOKIE } from '../packages/server/src/scratch.ts'
import { aboutMain } from './support/about-main.ts'
import { componentRoutes } from './support/component-routes.ts'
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

const LINKS = `${BACKOFFICE}/crombolo/api/preview-link`
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const CLIENT = { id: 'crombolo-back-office-site-code', secret: 'a-site-code-secret-1' }
const LABEL = `<div class="${PREVIEW_LABEL_CLASS}">`
const CARD = '<dialog open class="crombolo-intercepted"'

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const listing = pageType({
  name: 'Listing',
  allowAtRoot: true,
  get allowChildren() {
    return [listing]
  },
  properties: { price: { type: textstring, name: 'Price' } },
})
`

const VIEW = `import { cart, interceptable } from '@crombolo/crombolo/server'
import * as shop from '../actions/shop.ts'

export default async function Listing({ model }) {
  // A page that reads the cart is its visitor's alone, and the home page here is anyone's.
  const current = model.name === 'Home' ? null : await cart().read()
  return (
    <html><body><main>
      <h1>{model.name}</h1>
      <p>{\`Price: \${model.value('price') ?? ''}.\`}</p>
      <p>{\`Checkout: \${current ? current.checkoutUrl : 'none'} .\`}</p>
      <form action={shop.reprice}><input name="price" /></form>
    </main></body></html>
  )
}
`

const SHOP = `import { ok } from '@crombolo/common'
import { cart, interceptable } from '@crombolo/crombolo/server'

export async function send(_form, { preview, workspace }) {
  const sent = await interceptable('Send an email', () => 'sent', { whenIntercepted: () => 'intercepted' })
  return ok({ sent, preview, workspace: workspace ?? null })
}

export const reprice = interceptable(async (form, { site }) => {
  const changed = await site().content.update(String(form.get('key')), { values: { price: String(form.get('price')) } })
  return ok({ ok: changed.isOk() })
})

export async function add(_form, context) {
  const answer = await cart(context).add({ variantId: 'sample:variant:MUG-S', quantity: 1 })
  return ok({ checkout: answer.ok ? answer.cart?.checkoutUrl : null })
}
`

const html = (body: string) =>
  new Response(body, {
    headers: { 'content-type': 'text/html; charset=utf-8', etag: '"a"', 'cache-control': 'public' },
  })

async function site(config: Record<string, unknown> = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'preview-label-'))
  dirs.push(root)
  mkdirSync(join(root, 'css'), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/listing.type.ts': TYPE,
    'components/content-types/listing.tsx': VIEW,
    'components/actions/shop.ts': SHOP,
    'css/site.css': 'body{}\n',
    'public/sandboxed.html': '<html><body>A file</body></html>\n',
    'package.json': '{ "name": "site", "type": "module" }\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      publicDir: join(root, 'public'),
      schemaDir: join(root, 'schema'),
      stylesheetsDir: join(root, 'css'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      sqliteFile: join(root, 'site.sqlite'),
      apiClient: CLIENT,
      content: { actAs: CLIENT.id },
      commerce: sampleCommerce(),
      cache: { maxAge: 60 },
      deliveryApi: { enabled: true, publicAccess: true, apiKey: 'a-delivery-key-1' },
      ...componentRoutes(
        [
          route('/tools/finder', { GET: () => html('<html><body>Finder</body></html>') }),
          route('/tools/part', { GET: () => html('<li>One</li>') }),
          route('/tools/feed', {
            GET: () =>
              new Response('<rss></body></rss>', {
                headers: { 'content-type': 'application/rss+xml' },
              }),
          }),
        ],
        join(root, 'components'),
      ),
      ...config,
    } as never,
  })
  open.push(h)
  const type = (await new ContentTypeRepository(h.server.db).byAlias('listing'))?.key as string
  const inside = (workspace?: string) => ({
    'content-type': 'application/json',
    ...(workspace ? { 'crombolo-workspace': workspace } : {}),
  })
  const values = (name: string, price: string) => ({
    values: [{ alias: 'price', culture: null, segment: null, value: price }],
    variants: [{ culture: null, segment: null, name }],
  })
  const publish = async (key: string) => {
    const published = await h.call(`${V1}/document/${key}/publish`, {
      method: 'PUT',
      headers: inside(),
      body: JSON.stringify({ publishSchedules: [{ culture: null }] }),
    })
    expect(published.status, await published.clone().text()).toBe(200)
  }
  const page = async (
    name: string,
    parent: string | null = null,
    { live = true, workspace, of = type }: { live?: boolean; workspace?: string; of?: string } = {},
  ) => {
    const created = await h.call(`${V1}/document`, {
      method: 'POST',
      headers: inside(workspace),
      body: JSON.stringify({
        ...values(name, '100'),
        ...(of === type ? {} : { values: [] }),
        documentType: { id: of },
        parent: parent ? { id: parent } : null,
      }),
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    if (live && !workspace) await publish(key)
    return key
  }
  const save = async (key: string, name: string, price: string, workspace?: string) => {
    const saved = await h.call(`${V1}/document/${key}`, {
      method: 'PUT',
      headers: inside(workspace),
      body: JSON.stringify(values(name, price)),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
  }
  const opened = async (name: string) => {
    const made = await h.post(WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    return ((await made.json()) as { key: string }).key
  }
  const home = await page('Home')
  const cottage = await page('Cottage', home)
  await save(cottage, 'Cottage', '90')
  const scratch = async () => (await h.server.db.query('SELECT id FROM scratch_record')).length
  return { h, home, cottage, page, publish, save, opened, scratch }
}
type Site = Awaited<ReturnType<typeof site>>

/** A browser of its own, keeping the cookies it is given, that says it is going to a page. */
function browser(s: Site) {
  const jar = new Map<string, string>()
  const fetch = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers({ 'sec-fetch-dest': 'document', accept: 'text/html' })
    for (const [name, value] of new Headers(init.headers)) headers.set(name, value)
    if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await s.h.server.fetch(
      new Request(new URL(url, ORIGIN), { ...init, headers, redirect: 'manual' }),
    )
    for (const set of response.headers.getSetCookie()) {
      const pair = set.split(';')[0] ?? ''
      const name = pair.slice(0, pair.indexOf('='))
      const value = pair.slice(name.length + 1)
      if (value === '' || /Max-Age=0/i.test(set)) jar.delete(name)
      else jar.set(name, value)
    }
    return response
  }
  const text = async (url: string) => (await (await fetch(url)).text()).replaceAll('<!-- -->', '')
  const act = async (action: string, page: string, fields: Record<string, string> = {}) => {
    const place = new RegExp(`name="${ACTION_PLACE_FIELD}" value="([^"]+)"`).exec(
      await text(page),
    )?.[1]
    const body = new FormData()
    for (const [name, value] of Object.entries(fields)) body.append(name, value)
    if (place) body.append(ACTION_PLACE_FIELD, place)
    const response = await fetch(`/crombolo/actions/shop.${action}`, {
      method: 'POST',
      body,
      headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin' },
    })
    expect(response.status, await response.clone().text()).toBe(200)
    return ((await response.json()) as { value: Record<string, unknown> }).value
  }
  /** Posts a label's form, as its button does; from a page, or naming one itself. */
  const leave = async (from: string | { page: string }, headers: Record<string, string> = {}) => {
    let page = typeof from === 'string' ? undefined : from.page
    if (typeof from === 'string') {
      const drawn = await text(from)
      const form = new RegExp(
        `<form method="post" action="${PREVIEW_EXIT_PATH}"><input type="hidden" name="page" value="([^"]*)">`,
      ).exec(drawn)
      if (!form) throw new Error(`${from} has no label`)
      page = (form[1] as string).replaceAll('&amp;', '&')
    }
    const response = await fetch(PREVIEW_EXIT_PATH, {
      method: 'POST',
      body: new URLSearchParams({ page: page as string }),
      headers: { 'sec-fetch-site': 'same-origin', ...headers },
    })
    return { status: response.status, location: response.headers.get('location'), response }
  }
  return { fetch, text, act, leave, jar }
}

/** A browser that used a preview link for a page, and where it opened. */
async function linked(s: Site, document: string, workspace?: string) {
  const asked = await s.h.post(LINKS, { document, ...(workspace ? { workspace } : {}) })
  expect(asked.status, await asked.clone().text()).toBe(200)
  const b = browser(s)
  const used = await b.fetch(((await asked.json()) as { url: string }).url)
  expect(used.status).toBe(303)
  expect(b.jar.has(PREVIEW_LINK_COOKIE)).toBe(true)
  return { ...b, at: used.headers.get('location') as string }
}

const said = (page: string) => /<span class="said">([^<]*)<\/span>/.exec(page)?.[1]
const checkoutIn = (page: string) => /Checkout: (\S+) \./.exec(page)?.[1]

describe(`the label a preview link's holder sees (${dialectUnderTest})`, () => {
  test('is on every page while the link lasts, with no script, and is kept by nothing', async () => {
    const s = await site()
    const holder = await linked(s, s.cottage)
    for (const [path, status] of [
      [holder.at, 200],
      ['/', 200],
      ['/?from=mail', 200],
      ['/nothing-here', 404],
      ['/tools/finder', 200],
    ] as const) {
      const response = await holder.fetch(path)
      expect(response.headers.get('cache-control'), path).toBe('private, no-store')
      expect(response.headers.get('etag'), path).toBeNull()
      const page = await response.text()
      expect([path, response.status, said(page)]).toEqual([path, status, 'Preview'])
      expect(page.split(LABEL)).toHaveLength(2)
      expect(page).toContain('<button type="submit">Exit preview</button>')
      expect(page.slice(page.indexOf(LABEL))).not.toContain('<script')
      if (page.includes('</body>')) expect(page).toMatch(/<\/div><\/body>/)
    }

    // Its thirty minutes over, the browser still sending the cookie.
    const secret = await previewSigningSecret(s.h.server.db)
    const claims = readPreviewCookie(secret, holder.jar.get(PREVIEW_LINK_COOKIE) as string)
    if (!claims) throw new Error('the cookie does not verify')
    holder.jar.set(
      PREVIEW_LINK_COOKIE,
      signPreviewCookie(secret, { ...claims, expires: Date.now() - 1 }),
    )
    expect(await holder.text('/')).not.toContain(LABEL)
  }, 60_000)

  test("is not in the live site's pages, beside a holder's or after", async () => {
    const s = await site()
    const visitor = browser(s)
    const first = await visitor.fetch('/')
    const etag = first.headers.get('etag') as string
    expect(etag).toBeTruthy()
    const holder = await linked(s, s.cottage)
    // A copy the browser has from before is not answered as unchanged: the page is sent, labelled.
    const asked = await holder.fetch('/', { headers: { 'if-none-match': etag } })
    expect(asked.status).toBe(200)
    expect(await asked.text()).toContain(LABEL)
    const again = await visitor.fetch('/')
    expect(again.headers.get('cache-control')).toContain('max-age=60')
    expect(again.headers.get('etag')).toBe(etag)
    expect(await again.text()).not.toContain(PREVIEW_LABEL_CLASS)
    expect((await visitor.fetch('/', { headers: { 'if-none-match': etag } })).status).toBe(304)
  }, 60_000)

  test('is in nothing but a page: no part, frame, file, feed, sitemap or API answer', async () => {
    const s = await site()
    const holder = await linked(s, s.cottage)
    const without = async (path: string, headers: Record<string, string> = {}) => {
      const response = await holder.fetch(path, { headers })
      expect(await response.text(), path).not.toContain(PREVIEW_LABEL_CLASS)
      return response
    }
    const part = await without('/tools/part', { 'sec-fetch-dest': 'empty' })
    expect(part.headers.get('etag')).toBe('"a"')
    for (const dest of ['iframe', 'frame', 'embed', 'object'])
      await without('/', { 'sec-fetch-dest': dest })
    for (const path of [
      '/tools/feed',
      '/css/site.css',
      '/sitemap.xml',
      '/robots.txt',
      '/sandboxed.html',
      '/crombolo/delivery/api/v2/content',
      '/umbraco/delivery/api/v2/content',
      '/crombolo',
    ])
      await without(path)
    expect((await holder.fetch('/', { method: 'HEAD' })).status).toBe(200)
  }, 60_000)

  test("is not in an editor's preview, nor on a workspace's site opened from the back office", async () => {
    const s = await site()
    const spring = await s.opened('Spring')
    const opening = await s.h.post(`${WORKSPACES}/${spring}/open`, { path: '/' })
    const holder = await linked(s, s.cottage)
    const tester = browser(s)
    await tester.fetch(((await opening.json()) as { url: string }).url)
    tester.jar.set(PREVIEW_LINK_COOKIE, holder.jar.get(PREVIEW_LINK_COOKIE) as string)
    expect(await tester.text('/')).not.toContain(LABEL)

    const entered = await s.h.call(
      `${V1}/document/${s.cottage}/preview-url?providerAlias=umbDocumentUrlProvider`,
    )
    expect(entered.status).toBe(200)
    for (const pair of s.h.cookie().split('; '))
      holder.jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
    const framed = await holder.text(`/${s.cottage}`)
    expect(framed).toContain('Price: 90.')
    expect(framed).not.toContain(LABEL)
  }, 60_000)

  test('names the workspace, whatever it is called, on its pages and once it is gone', async () => {
    aboutMain('1123')
    const s = await site()
    const key = await s.opened('Spring <b>&</b> "sale"')
    const holder = await linked(s, s.cottage, key)
    for (const path of ['/cottage', '/', '/nothing-here'])
      expect(said(await holder.text(path)), path).toBe(
        'Preview of Spring &lt;b&gt;&amp;&lt;/b&gt; &quot;sale&quot;',
      )
    expect((await s.h.call(`${WORKSPACES}/${key}`, { method: 'DELETE' })).status).toBe(204)
    const gone = await holder.fetch('/cottage')
    expect(gone.status).toBe(404)
    expect(said(await gone.text())).toBe('Preview')
    expect((await holder.leave('/cottage')).location).toBe('/cottage')
    expect(await holder.text('/cottage')).toContain('Price: 100.')
  }, 60_000)

  test('is the way out on a closed site, of the one page the link opens', async () => {
    const s = await site({ siteAccess: 'users' })
    const holder = await linked(s, s.cottage)
    const page = await holder.fetch(holder.at)
    expect(page.status).toBe(200)
    expect(said(await page.text())).toBe('Preview')
    expect((await holder.leave(holder.at)).status).toBe(303)
    expect((await holder.fetch(holder.at)).status).not.toBe(200)
  }, 60_000)
})

describe(`Exit preview, for a link's holder (${dialectUnderTest})`, () => {
  // An action's change to a page is kept for the visit in a workspace, and refused in Main.
  for (const [of, price, before, records] of [
    ['a workspace', '80', '90', 2],
    ['Main', '90', '100', 1],
  ] as const)
    test(`goes to the same page live, and ends a preview of ${of} with what its visit kept`, async () => {
      if (of === 'Main') aboutMain('1123')
      const s = await site()
      const holder = await linked(
        s,
        s.cottage,
        of === 'Main' ? undefined : await s.opened('Spring'),
      )
      expect(await holder.act('send', '/cottage')).toMatchObject({ sent: 'intercepted' })
      await holder.act('reprice', '/cottage', { key: s.cottage, price: '80' })
      await holder.act('add', '/cottage')
      expect(await holder.text('/cottage')).toContain(`Price: ${price}.`)
      const order = (
        await holder.fetch(checkoutIn(await holder.text('/cottage')) as string)
      ).headers.get('location') as string
      expect(await holder.text(order)).toContain(LABEL)
      await holder.act('add', '/cottage')
      expect(await s.scratch()).toBeGreaterThanOrEqual(records)

      const left = await holder.leave('/cottage?room=2&bed=1')
      expect(left.status).toBe(303)
      expect(left.location).toBe('/cottage?room=2&bed=1')
      expect(left.response.headers.get('cache-control')).toBe('private, no-store')
      expect(holder.jar.has(PREVIEW_LINK_COOKIE)).toBe(false)
      expect(holder.jar.has(SCRATCH_COOKIE)).toBe(false)
      expect(await s.scratch()).toBe(0)

      // The live site: its page, its forms and its checkout.
      const live = await holder.text('/cottage')
      expect(live).toContain(`Price: ${before}.`)
      expect(live).not.toContain(LABEL)
      expect(live).not.toContain(ACTION_PLACE_FIELD)
      expect(checkoutIn(live)).toStartWith(SAMPLE_CHECKOUT)
      expect(await holder.act('send', '/cottage')).toEqual({
        sent: 'sent',
        preview: false,
        workspace: null,
      })
      expect((await holder.fetch(order)).status).toBe(404)
    }, 60_000)

  test('is a post from the site itself: no address and no other site ends a preview', async () => {
    const s = await site()
    const holder = await linked(s, s.cottage)
    for (const method of ['GET', 'HEAD', 'PUT']) {
      const answer = await holder.fetch(PREVIEW_EXIT_PATH, { method })
      expect([method, answer.status, answer.headers.get('allow')]).toEqual([method, 405, 'POST'])
      expect(answer.headers.getSetCookie()).toEqual([])
    }
    const evil: Record<string, string>[] = [
      { 'sec-fetch-site': 'cross-site' },
      { 'sec-fetch-site': 'same-site' },
      { 'sec-fetch-site': '', origin: 'https://evil.example' },
    ]
    for (const headers of evil) {
      const { status, response } = await holder.leave({ page: '/' }, headers)
      expect(status).toBe(403)
      expect(response.headers.getSetCookie()).toEqual([])
    }
    expect(await holder.text('/cottage')).toContain('Price: 90.')
  }, 60_000)

  test('never leaves the site, and goes home from a page the live site has not', async () => {
    aboutMain('1123')
    const s = await site()
    const draft = await s.page('Annexe', s.home, { live: false })
    const holder = await linked(s, draft)
    expect(holder.at).toBe(`/${draft}`)
    const cookies = new Map(holder.jar)
    const from = async (page: string) => {
      for (const [name, value] of cookies) holder.jar.set(name, value)
      return (await holder.leave({ page })).location
    }
    for (const page of [
      `/${draft}`,
      '/nothing-here',
      '/crombolo/scratch/orders/one',
      '//evil.example/',
      '/.//evil.example/',
      '/\\evil.example',
      'https://evil.example/',
      'javascript:alert(1)',
      '',
    ])
      expect([page, await from(page)]).toEqual([page, '/'])
    // A page by its key goes to its address; what a route or a file answers is there live too.
    expect(await from(`/${s.cottage}`)).toMatch(/\/cottage\/?$/)
    await s.page('Shop', null, { of: PRODUCT_CATALOGUE_TYPE_KEY })
    await s.h.server.commerceHandles?.readAll()
    for (const page of ['/', '/tools/finder?a=1', '/sandboxed.html', '/shop/colombia-coffee'])
      expect(await from(page)).toBe(page)
    expect(await from('/shop/no-such-product')).toBe('/')
  }, 60_000)

  test("leaves a workspace for the page's live address, and other access as it was", async () => {
    const s = await site()
    const [spring, summer] = [await s.opened('Spring'), await s.opened('Summer')]
    await s.save(s.cottage, 'Lodge', '70', spring)
    const made = await s.page('Marquee', s.home, { workspace: spring })

    const holder = await linked(s, s.cottage, spring)
    expect(await holder.text('/lodge')).toContain('Price: 70.')
    // The same browser is let into another workspace, and signed in to the back office.
    const opening = await s.h.post(`${WORKSPACES}/${summer}/open`, { path: '/' })
    const other = browser(s)
    await other.fetch(((await opening.json()) as { url: string }).url)
    for (const [name, value] of other.jar) holder.jar.set(name, value)
    const session = s.h.cookie().split('; ')
    for (const pair of session)
      holder.jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
    expect(await holder.act('send', '/')).toMatchObject({ workspace: 'Spring' })
    await holder.act('reprice', '/lodge', { key: s.cottage, price: '60' })
    expect(await s.scratch()).toBeGreaterThan(0)

    const before = new Map(holder.jar)
    expect((await holder.leave('/lodge')).location).toMatch(/\/cottage\/?$/)
    expect(await s.scratch()).toBe(0)
    before.delete(PREVIEW_LINK_COOKIE)
    before.delete(SCRATCH_COOKIE)
    expect(new Map(holder.jar)).toEqual(before)
    expect(await holder.act('send', '/')).toMatchObject({ workspace: 'Summer' })
    expect((await holder.fetch(`${V1}/user/current`)).status).toBe(200)

    // A page only the workspace has.
    const maker = await linked(s, made, spring)
    expect((await maker.leave(maker.at)).location).toBe('/')
    expect(await maker.act('send', '/')).toMatchObject({ workspace: null, sent: 'sent' })
  }, 90_000)

  test("the back office's own Exit preview ends a link into a workspace too", async () => {
    const s = await site()
    const holder = await linked(s, s.cottage, await s.opened('Spring'))
    for (const pair of s.h.cookie().split('; '))
      holder.jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
    expect((await holder.fetch(`${V1}/preview`, { method: 'DELETE' })).status).toBe(200)
    expect(holder.jar.has(PREVIEW_LINK_COOKIE)).toBe(false)
  }, 60_000)
})

describe('the label in a page', () => {
  test('holds the card, so that one is above the other', () => {
    const card = interceptedCard([{ does: 'Send </dialog> an email' }])
    const page = labelIn(`<html><body><p>Hi</p>${card}</body></html>`, { page: '/a?b=1&c="' })
    expect(page.split(CARD)).toHaveLength(2)
    expect(page).toContain(`<p>Hi</p>${LABEL}`)
    expect(page).toEndWith(`</form></div>${card}</div></body></html>`)
    expect(page).toContain('value="/a?b=1&amp;c=&quot;"')
    expect(page).not.toContain('style="')
  })

  test('is at the end of a page that closes no body', () => {
    expect(labelIn('<p>Hi</p>', { page: '/' })).toMatch(/^<p>Hi<\/p><div class="crombolo-preview">/)
  })
})
