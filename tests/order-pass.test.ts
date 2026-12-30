/**
 * Story 756: someone previewing a shop in an app is let in to the temporary order their cart
 * makes, on Crombolo's own host where their browser previews nothing. The checkout address the
 * app is given carries a pass for that cart, used once and minutes long, which opens its order
 * and nothing else: no draft, no other page and no preview of the site.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_CHECKOUT, type SampleCart, sampleCommerce } from '@crombolo/commerce-sample'
import { ACTION_PLACE_FIELD, SCRATCH_CHECKOUT_PATH } from '@crombolo/common'
import type { CommerceConnector } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { createDeliveryClient, type DeliveryClientOptions } from '@crombolo/delivery-client'
import {
  ORDER_PASS_REFUSED,
  ORDER_VISIT_COOKIE,
  orderVisitCookie,
  readOrderPass,
  readOrderVisit,
  signOrderPass,
  signOrderVisit,
} from '../packages/server/src/order-pass.ts'
import {
  previewSigningSecret,
  previewUser,
  readPreviewToken,
  signPreviewToken,
} from '../packages/server/src/preview-tokens.ts'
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
const KEY = 'a-delivery-key-1'
const APP = 'https://app.example'
const PLACED = 'Nothing was paid and the shop was not told.'
const MALT = 'sample:variant:MALT-12'

const CATALOGUE = {
  collections: [{ handle: 'whisky', title: 'Whisky', description: '' }],
  products: [
    {
      handle: 'harbour-single-malt',
      title: 'Harbour Single Malt',
      description: '',
      collection: 'whisky',
      option: 'Age',
      variants: [{ title: '12 years', sku: 'MALT-12', price: 64 }],
    },
  ],
}

const TYPE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const shopFront = pageType({
  name: 'Shop front',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const VIEW = `import { interceptable } from '@crombolo/crombolo/server'
import * as shop from '../actions/shop.ts'

export default async function ShopFront({ model }) {
  const said = await interceptable('Count a view', () => 'performed', { whenIntercepted: () => 'intercepted' })
  return (
    <html><body>
      <p>{\`Title: \${model.value('title') ?? ''}.\`}</p>
      <p>{\`View: \${said}.\`}</p>
      <form action={shop.send}><button>Send</button></form>
    </body></html>
  )
}
`

const SEND = `import { ok } from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'

export async function send(_form, { preview }) {
  return ok({ preview, sent: await interceptable('Send an email', () => 'sent', { whenIntercepted: () => 'intercepted' }) })
}
`

const TEMPLATE = `import { interceptable } from '@crombolo/crombolo/server'
import * as shop from '../../actions/shop.ts'

export default async function Order({ order }) {
  const said = await interceptable('Count a view', () => 'performed', { whenIntercepted: () => 'intercepted' })
  return (
    <html><body>
      <h1>The site's order</h1>
      <p>{\`View: \${said}.\`}</p>
      <a href={order.shopUrl}>Back</a>
      <form action={shop.send}><button>Send</button></form>
    </body></html>
  )
}
`

async function site(options: { template?: boolean; config?: Record<string, unknown> } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'order-pass-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/shopFront.type.ts': TYPE,
    'components/content-types/shopFront.tsx': VIEW,
    'components/actions/shop.ts': SEND,
    ...(options.template
      ? { 'components/content-types/commerceCart/temporaryOrder.tsx': TEMPLATE }
      : {}),
    'package.json': '{ "name": "site", "type": "module" }\n',
  })
  const carts = new Map<string, SampleCart>()
  const soldOut = new Set<string>()
  const state = { down: false }
  const asked: string[] = []
  const base = sampleCommerce({ carts, soldOut, currency: 'GBP', catalogue: CATALOGUE })
  const shop = new Proxy(base, {
    get(target, name) {
      const value = Reflect.get(target, name)
      if (typeof value !== 'function') return value
      return (...args: unknown[]) => {
        asked.push(String(name))
        if (state.down) throw new Error('the shop is down')
        return value.apply(target, args)
      }
    },
  }) as CommerceConnector
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      links: { maxDays: 30 },
      sqliteFile: join(root, 'site.sqlite'),
      deliveryApi: {
        enabled: true,
        publicAccess: true,
        apiKey: KEY,
        preview: { url: `${APP}/api/crombolo/preview?path={path}&token={token}` },
      },
      commerce: shop,
      ...options.config,
    } as never,
  })
  open.push(h)
  const type = (await new ContentTypeRepository(h.server.db).byAlias('shopFront'))?.key as string
  const page = async (name: string, title: string, live: boolean) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: type },
      parent: null,
      values: [{ alias: 'title', culture: null, segment: null, value: title }],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    if (live)
      expect(
        (await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [{ culture: null }] }))
          .status,
      ).toBe(200)
    return key
  }
  await page('Harbourstone', 'Live', true)
  const draft = await page('Not out yet', 'Secret draft', false)
  const secret = await previewSigningSecret(h.server.db)
  /** An app reading the site from `origin`, as `options` say. */
  const app = (options: Partial<DeliveryClientOptions> = {}, origin = ORIGIN) =>
    createDeliveryClient({
      baseUrl: origin,
      fetch: (url, init) => h.server.fetch(new Request(url, init)),
      ...options,
    }).cart
  /** The checkout address of a new cart of the app's. */
  const checkout = async (cart = app({ apiKey: KEY, preview: () => true })) => {
    const added = await cart.add(undefined, [{ variantId: MALT }])
    if (!added.ok || !added.cart) throw new Error('the cart was not started')
    asked.length = 0
    return { id: added.cart.id, address: added.cart.checkoutUrl }
  }
  /** What is kept for visits: each order, and the workspace it is in. */
  const orders = async () =>
    (
      await h.server.db.query<{ workspace: string }>(
        "SELECT workspace FROM scratch_record WHERE kind = 'order'",
      )
    ).map((row) => row.workspace)
  return { h, carts, soldOut, state, asked, draft, secret, app, checkout, orders }
}
type Site = Awaited<ReturnType<typeof site>>

/** A browser signed in to nothing, which sends a cookie only below its path, on its own host. */
function browser(s: Site) {
  const jar: Array<{ host: string; name: string; value: string; path: string }> = []
  const fetch = async (address: string, init: RequestInit = {}) => {
    const url = new URL(address, ORIGIN)
    const headers = new Headers({ 'sec-fetch-mode': 'navigate', accept: 'text/html' })
    for (const [name, value] of new Headers(init.headers)) headers.set(name, value)
    const sent = jar.filter((c) => c.host === url.host && url.pathname.startsWith(c.path))
    if (sent.length > 0) headers.set('cookie', sent.map((c) => `${c.name}=${c.value}`).join('; '))
    const response = await s.h.server.fetch(
      new Request(url, { ...init, headers, redirect: 'manual' }),
    )
    for (const set of response.headers.getSetCookie()) {
      const [pair = ''] = set.split(';')
      const name = pair.slice(0, pair.indexOf('='))
      const at = jar.findIndex((c) => c.name === name && c.host === url.host)
      if (at >= 0) jar.splice(at, 1)
      const value = pair.slice(name.length + 1)
      const path = /; Path=([^;]+)/i.exec(set)?.[1] ?? '/'
      if (value !== '' && !/Max-Age=0/i.test(set)) jar.push({ host: url.host, name, value, path })
    }
    return response
  }
  /** Follows an address to the page it ends at, as a person's browser does. */
  const follow = async (address: string) => {
    const first = await fetch(address)
    const location = first.headers.get('location')
    if (!location) return { response: first, at: address }
    const at = new URL(location, address).href
    return { response: await fetch(at), at }
  }
  return { fetch, follow, jar }
}

const refused = async (response: Response) => {
  expect(response.status).toBe(404)
  expect(response.headers.get('cache-control')).toContain('no-store')
  expect(await response.text()).toBe(ORDER_PASS_REFUSED)
}
const plain = (html: string) => html.replaceAll('<!-- -->', '')

describe(`a previewing app's checkout (${dialectUnderTest})`, () => {
  test('makes and shows a temporary order in a browser that previews nothing', async () => {
    const s = await site()
    const { id, address } = await s.checkout()
    const visitor = browser(s)
    const first = await visitor.fetch(address)
    expect(first.status).toBe(303)
    expect(first.headers.get('referrer-policy')).toBe('no-referrer')
    const location = first.headers.get('location') as string
    expect(location).toMatch(/^\/crombolo\/scratch\/orders\/[0-9a-f-]{36}$/)
    // The shop is asked for the cart and nothing else, and the app's own cart stays full.
    expect(s.asked).toEqual(['cart'])
    expect(s.carts.get(id)?.lines.length).toBe(1)

    const shown = await visitor.fetch(location)
    expect(shown.status).toBe(200)
    expect(shown.headers.get('cache-control')).toContain('no-store')
    const html = await shown.text()
    expect(html).toContain(PLACED)
    expect(html).toContain('<td>Harbour Single Malt, 12 years</td><td>1</td><td>£64.00</td>')
    expect(html).toContain('Place an order')
    expect(html).toContain(`<a href="${APP}/">Back to the shop</a>`)

    // A reload shows it, and following the same address again finds it, still the one order.
    expect(await (await visitor.fetch(location)).text()).toContain(PLACED)
    expect((await visitor.follow(address)).at).toBe(`${ORIGIN}${location}`)
    expect(await s.orders()).toEqual([''])

    // A second checkout in that browser is an order beside the first.
    const again = await visitor.follow((await s.checkout()).address)
    expect(await again.response.text()).toContain(PLACED)
    expect((await visitor.fetch(location)).status).toBe(200)
    expect(await s.orders()).toEqual(['', ''])

    // Until the visit ends.
    await s.h.server.db.q.deleteFrom('scratch_record').execute()
    expect((await visitor.fetch(location)).status).toBe(404)
  }, 60_000)

  test("carries the pass for an editor's token as for the key, and never for the live site", async () => {
    const s = await site()
    const { db } = s.h.server
    const standing = await previewUser(db, {
      key: (await s.h.json<{ id: string }>(`${V1}/user/current`)).id,
    })
    if (!standing) throw new Error('the administrator may not preview')
    const token = signPreviewToken(s.secret, {
      user: standing.id,
      stamp: standing.stamp,
      expires: Date.now() + 60_000,
    })
    const { address } = await s.checkout(s.app({ preview: () => ({ token }) }))
    expect(await (await browser(s).follow(address)).response.text()).toContain(PLACED)

    const live = await s.checkout(s.app())
    expect(live.address).toBe(`${SAMPLE_CHECKOUT}${live.id}`)
    const own = `${SCRATCH_CHECKOUT_PATH}?${new URLSearchParams({ cart: live.id })}`
    expect((await browser(s).fetch(own)).status).toBe(404)
    await expect(
      s.checkout(s.app({ preview: () => ({ token: 'nonsense' }) })),
    ).rejects.toMatchObject({ status: 401 })
  }, 60_000)

  test('is refused with a pass that is changed, used, run out or for another cart', async () => {
    const s = await site()
    const { id, address } = await s.checkout()
    const other = await s.checkout()
    const passOf = (from: string) => new URL(from).searchParams.get('pass') as string
    const withPass = (pass: string, cart = id) =>
      `${SCRATCH_CHECKOUT_PATH}?${new URLSearchParams({ cart, pass })}`

    const [payload = '', signature = ''] = passOf(address).split('.')
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as object
    const altered = Buffer.from(JSON.stringify({ ...claims, cart: other.id })).toString('base64url')
    await refused(await browser(s).fetch(withPass(`${altered}.${signature}`, other.id)))
    for (const pass of [`${payload}.x${signature.slice(1)}`, payload, 'nonsense', ''])
      await refused(await browser(s).fetch(withPass(pass)))

    // Another cart's.
    await refused(await browser(s).fetch(withPass(passOf(address), other.id)))
    await refused(await browser(s).fetch(`${SCRATCH_CHECKOUT_PATH}?pass=${passOf(address)}`))

    // Run out.
    const good = { cart: id, id: crypto.randomUUID() }
    const late = signOrderPass(s.secret, { ...good, expires: Date.now() - 1 })
    await refused(await browser(s).fetch(withPass(late)))
    expect(await s.orders()).toEqual([])

    // Used: in another browser it opens nothing, the order's own page included.
    const { at } = await browser(s).follow(address)
    const stranger = browser(s)
    await refused(await stranger.fetch(address))
    expect((await stranger.fetch(at)).status).toBe(404)
    expect(await s.orders()).toEqual([''])
  }, 60_000)

  test('leaves the pass unspent when read ahead, refused for an item sold out or the shop down', async () => {
    const s = await site()
    const { address } = await s.checkout()
    const visitor = browser(s)
    for (const headers of [
      { 'sec-purpose': 'prefetch' },
      { 'sec-purpose': 'prefetch;prerender' },
      { purpose: 'prefetch' },
      { 'sec-fetch-mode': 'cors' },
    ] as Record<string, string>[])
      expect((await visitor.fetch(address, { headers })).status).toBe(503)
    for (const method of ['HEAD', 'POST'])
      expect((await visitor.fetch(address, { method })).status).toBe(405)

    s.soldOut.add('MALT-12')
    const soldOut = await visitor.fetch(address)
    expect(soldOut.status).toBe(409)
    expect(soldOut.headers.get('referrer-policy')).toBe('no-referrer')
    const html = await soldOut.text()
    expect(html).toContain('Harbour Single Malt, 12 years is sold out.')
    expect(html).toContain(`<a href="${APP}/">Back to the shop</a>`)
    s.soldOut.clear()

    s.state.down = true
    const down = await visitor.fetch(address)
    expect(down.status).toBe(503)
    expect(await down.text()).toContain('The shop is not answering. Try again in a moment.')
    s.state.down = false
    expect(visitor.jar).toEqual([])
    expect(await s.orders()).toEqual([])

    expect(await (await visitor.follow(address)).response.text()).toContain(PLACED)
    expect(await s.orders()).toEqual([''])

    // A cart the shop has forgotten goes back to the app.
    const gone = await s.checkout()
    s.carts.delete(gone.id)
    expect((await visitor.fetch(gone.address)).headers.get('location')).toBe(`${APP}/`)
  }, 60_000)

  test('opens its order and nothing else: no draft, no preview, no other page', async () => {
    const s = await site({ template: true })
    const visitor = browser(s)
    const { response } = await visitor.follow((await s.checkout()).address)
    const html = plain(await response.text())
    // The site's template, its wrapped operation held back there.
    expect(html).toContain("The site's order".replace("'", '&#39;'))
    expect(html).toContain('View: intercepted.')
    expect(html).toContain(`href="${APP}/"`)

    // The cookie is sent to nothing else, and says nothing where it is.
    const [cookie] = visitor.jar
    expect(visitor.jar.map((c) => [c.name, c.path])).toEqual([
      [ORDER_VISIT_COOKIE, '/crombolo/scratch/'],
    ])
    const carrying = (path: string, init: RequestInit = {}) =>
      visitor.fetch(path, {
        ...init,
        headers: { ...(init.headers as object), 'x-any': '1' },
      })
    ;(cookie as { path: string }).path = '/'
    const home = await carrying('/')
    const live = plain(await home.text())
    expect(live).toContain('View: performed.')
    expect(live).toContain('Title: Live.')
    expect(live).not.toContain(ACTION_PLACE_FIELD)
    expect(home.headers.get('cache-control') ?? '').not.toContain('private')
    expect((await carrying(`/${s.draft}`)).status).toBe(404)
    const sent = await carrying('/crombolo/actions/shop.send', {
      method: 'POST',
      body: new FormData(),
      headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin' },
    })
    expect(await sent.json()).toMatchObject({ value: { preview: false, sent: 'sent' } })
    const cart = (await s.checkout(s.app())).id
    expect((await carrying(`${SCRATCH_CHECKOUT_PATH}?cart=${cart}`)).status).toBe(404)
    expect((await carrying(`/crombolo/scratch/orders/${crypto.randomUUID()}`)).status).toBe(404)

    // A form on the order's own page is a preview's.
    const place = new RegExp(`name="${ACTION_PLACE_FIELD}" value="([^"]+)"`).exec(html)?.[1]
    const form = new FormData()
    form.append(ACTION_PLACE_FIELD, place as string)
    const posted = await visitor.fetch('/crombolo/actions/shop.send', {
      method: 'POST',
      body: form,
      headers: { accept: 'application/json', 'sec-fetch-site': 'same-origin' },
    })
    expect(await posted.json()).toMatchObject({ value: { preview: true, sent: 'intercepted' } })
  }, 60_000)

  test("shows the order on a closed site, on Crombolo's page, and leaves the site closed", async () => {
    const s = await site({ template: true, config: { siteAccess: 'users' } })
    const visitor = browser(s)
    const { response } = await visitor.follow((await s.checkout()).address)
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain(PLACED)
    expect(html).not.toContain('View:')
    const home = await visitor.fetch('/')
    expect(home.status).not.toBe(200)
    expect(await home.text()).not.toContain('Title: Live')
  }, 60_000)

  test("has no way back where the app's address is not set and the site is not open to it", async () => {
    const deliveryApi = { enabled: true, publicAccess: true, apiKey: KEY }
    const s = await site({ config: { deliveryApi } })
    const main = await browser(s).follow((await s.checkout()).address)
    expect(await main.response.text()).toContain('<a href="/">Back to the shop</a>')
    const closed = await site({ config: { deliveryApi, siteAccess: 'users' } })
    const { response } = await browser(closed).follow((await closed.checkout()).address)
    const html = await response.text()
    expect(html).toContain(PLACED)
    expect(html).not.toContain('Back to the shop')
  }, 60_000)
})

describe(`an app previewing a workspace's site (${dialectUnderTest})`, () => {
  const opened = async (s: Site, name: string) => {
    const made = await s.h.post(WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    const { key } = (await made.json()) as { key: string }
    const link = await s.h.post(`${WORKSPACES}/${key}/links`, { days: 1 })
    expect(link.status, await link.clone().text()).toBe(201)
    const { secret } = (await link.json()) as { secret: string }
    return { key, secret, origin: `http://${key.replaceAll('-', '')}.preview.test` }
  }

  test('gets an order in that workspace, on its host alone', async () => {
    const s = await site({ template: true })
    const [spring, summer] = [await opened(s, 'Spring'), await opened(s, 'Summer')]
    const cart = s.app({ headers: { 'crombolo-workspace-link': spring.secret } }, spring.origin)
    const { id, address } = await s.checkout(cart)
    expect(address).toStartWith(`${spring.origin}${SCRATCH_CHECKOUT_PATH}?`)

    const query = new URL(address).search
    for (const elsewhere of [ORIGIN, summer.origin])
      await refused(await browser(s).fetch(`${elsewhere}${SCRATCH_CHECKOUT_PATH}${query}`))
    const mains = await s.checkout()
    await refused(
      await browser(s).fetch(
        `${spring.origin}${SCRATCH_CHECKOUT_PATH}${new URL(mains.address).search}`,
      ),
    )
    expect(await s.orders()).toEqual([])

    const visitor = browser(s)
    const { response, at } = await visitor.follow(address)
    expect(response.status).toBe(200)
    const html = await response.text()
    expect(html).toContain(PLACED)
    expect(html).toContain(`<a href="${APP}/">Back to the shop</a>`)
    expect(await s.orders()).toEqual([spring.key])
    expect(s.carts.get(id)?.lines.length).toBe(1)

    // Its pages stay closed to that browser, and the order goes with the workspace.
    for (const cookie of visitor.jar) cookie.path = '/'
    expect((await visitor.fetch(`${spring.origin}/`)).status).toBe(404)
    const late = await s.checkout(cart)
    expect((await s.h.call(`${WORKSPACES}/${spring.key}`, { method: 'DELETE' })).ok).toBe(true)
    expect((await visitor.fetch(at)).status).toBe(404)
    await refused(await browser(s).fetch(late.address))
  }, 90_000)

  test("does so at the site's own address, where workspaces have no host", async () => {
    const s = await site({ config: { workspacesHost: undefined } })
    const spring = await opened(s, 'Spring')
    const { address } = await s.checkout(
      s.app({ headers: { 'crombolo-workspace-link': spring.secret } }),
    )
    const visitor = browser(s)
    const { response, at } = await visitor.follow(address)
    expect(await response.text()).toContain(PLACED)
    expect(await s.orders()).toEqual([spring.key])
    expect((await visitor.fetch(at)).status).toBe(200)
    // Main's page, not the workspace's site, for everything else.
    const home = plain(await (await visitor.fetch('/')).text())
    expect(home).toContain('View: performed.')
  }, 60_000)
})

describe('a pass, and the cookie it leaves', () => {
  const pass = { cart: 'c', id: 'i', expires: 2_000 }

  test('verify as nothing else, and only as signed', () => {
    const signed = signOrderPass('secret', pass)
    expect(readOrderPass('secret', signed, 1_000)).toEqual(pass)
    expect(readOrderPass('secret', signed, 2_000)).toBeUndefined()
    expect(readOrderPass('another', signed, 1_000)).toBeUndefined()
    expect(readOrderVisit('secret', signed)).toBeUndefined()
    expect(readPreviewToken('secret', signed, 1_000)).toBeUndefined()
    const visit = signOrderVisit('secret', { visit: 'v', workspace: 'w' })
    expect(readOrderVisit('secret', visit)).toEqual({ visit: 'v', workspace: 'w' })
    expect(readOrderPass('secret', visit, 1_000)).toBeUndefined()
  })

  test('the cookie is sent to the checkout and the orders alone', () => {
    expect(orderVisitCookie('v', true)).toBe(
      `${ORDER_VISIT_COOKIE}=v; Path=/crombolo/scratch/; HttpOnly; SameSite=Lax; Secure`,
    )
  })
})
