/**
 * Story 738: off the live site, a cart's checkout is Crombolo's own. Following it makes a
 * temporary order from the cart in the visit's scratch store and shows it, in the site's
 * template or on a plain page; an item sold out refuses it. The order is its visit's alone and
 * goes with it, and the shop is never told. On the live site the checkout is the shop's.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SAMPLE_CHECKOUT, type SampleCart, sampleCommerce } from '@crombolo/commerce-sample'
import { ACTION_PLACE_FIELD, SCRATCH_CHECKOUT_PATH, SCRATCH_ORDERS_PATH } from '@crombolo/common'
import {
  type Cart,
  type CartLine,
  COMMERCE_CART_TYPE_KEY,
  type CommerceConnector,
  type TemporaryOrder,
} from '@crombolo/core'
import { ContentTypeRepository, PublicAccessRepository } from '@crombolo/data'
import { createDeliveryClient, type DeliveryClientOptions } from '@crombolo/delivery-client'
import {
  previewSigningSecret,
  previewUser,
  signPreviewToken,
} from '../packages/server/src/preview-tokens.ts'
import {
  isFollowed,
  orderKey,
  orderOf,
  orderWords,
  temporaryOrderPage,
} from '../packages/server/src/scratch-orders.ts'
import { temporaryIn, temporaryRefusal } from '../packages/server/src/scratch-refusals.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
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
const DELIVERY = '/crombolo/delivery/api/v2/commerce/cart'
const CART_COOKIE = '__Host-crombolo-cart'
const MALT = 'sample:variant:MALT-12'
const GIN = 'sample:variant:GIN'
const NOT_PAID = 'Nothing was paid and the shop was not told.'
const TAX = "Tax and shipping are added at the shop's checkout."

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
    {
      handle: 'sea-salt-gin',
      title: 'Sea Salt Gin',
      description: '',
      collection: 'whisky',
      variants: [{ title: 'Default', sku: 'GIN', price: 32 }],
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

const CART_VIEW = `import { cart } from '@crombolo/crombolo/server'
import * as shop from '../actions/shop.ts'
import Till from '../shared/Till.tsx'

export default async function CommerceCart({ model }) {
  const current = await cart().read()
  return (
    <html><body>
      <h1>{model.name}</h1>
      <p id="count">{\`Items: \${current?.quantity ?? 0}.\`}</p>
      {current ? <a id="checkout" href={current.checkoutUrl}>Check out</a> : null}
      {current ? <Till cart={current} /> : null}
      <form action={shop.fill}><button>Fill</button></form>
    </body></html>
  )
}
`

const TILL = `/** @jsxImportSource react */
'use client'
export default function Till({ cart }) {
  return <a href={cart.checkoutUrl}>Pay</a>
}
`

const SHOP = (by: string) => `import { ok } from '@crombolo/common'
import { cart } from '@crombolo/crombolo/server'

export async function fill(form, context) {
  const items = [
    { variantId: '${MALT}', quantity: 1 },
    { variantId: '${GIN}', quantity: 2 },
  ]
  const added = await cart(context).add(form.get('only') ? [items[0]] : items)
  return ok({ by: '${by}', cart: added.ok ? added.cart : null })
}

export async function discount(form, context) {
  const answer = await cart(context).discount(String(form.get('code')))
  return ok({ by: '${by}', cart: answer.ok ? answer.cart : null })
}
`

const TEMPLATE = (by: string) => `import type { PageProps } from '@crombolo/crombolo'

export default function Order({ model, order }: PageProps) {
  return (
    <html><body>
      <h1>{\`${by}, on \${model.name}\`}</h1>
      <pre id="order">{JSON.stringify(order)}</pre>
    </body></html>
  )
}
`

const ORDER_FILE = 'components/content-types/commerceCart/temporaryOrder.tsx'

async function site(options: { template?: boolean; order?: string } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'temporary-orders-'))
  dirs.push(root)
  for (const dir of ['css', 'scripts']) mkdirSync(join(root, dir), { recursive: true })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/shopFront.type.ts': TYPE,
    'components/content-types/shopFront.tsx':
      'export default ({ model }) => <main>{model.name}</main>\n',
    'components/content-types/commerceCart.tsx': CART_VIEW,
    'components/shared/Till.tsx': TILL,
    'components/actions/shop.ts': SHOP('main'),
    ...(options.template ? { [ORDER_FILE]: TEMPLATE('The site') } : {}),
    ...(options.order ? { [ORDER_FILE]: options.order } : {}),
    'package.json': '{ "name": "site", "type": "module" }\n',
  })
  const carts = new Map<string, SampleCart>()
  const soldOut = new Set<string>()
  const state = { down: false }
  /** Every call made of the shop, by name. */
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
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      componentsCacheDir: join(root, '.cache', 'components'),
      schemaWritable: true,
      workspaces: true,
      workspacesHost: '{workspace}.preview.test',
      sqliteFile: join(root, 'site.sqlite'),
      deliveryApi: { enabled: true, publicAccess: true, apiKey: 'a-delivery-key-1' },
      commerce: shop,
    } as never,
  })
  open.push(h)
  const db = h.server.db
  const page = async (name: string, type: string) => {
    const created = await h.post(`${V1}/document`, {
      documentType: { id: type },
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    return key
  }
  const front = (await new ContentTypeRepository(db).byAlias('shopFront'))?.key as string
  const home = await page('Harbourstone', front)
  const cartPage = await page('Your cart', COMMERCE_CART_TYPE_KEY)
  /** A workspace; with `own`, one whose views and actions are its own, run in its process. */
  const opened = async (name: string, own = false) => {
    const made = await h.post(WORKSPACES, { name })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = ((await made.json()) as { key: string }).key
    const files: Record<string, string> = own
      ? {
          '/actions/shop.ts': SHOP('workspace'),
          ...(options.template
            ? { '/content-types/commerceCart/temporaryOrder.tsx': TEMPLATE('The workspace') }
            : {}),
        }
      : {}
    for (const [path, content] of Object.entries(files)) {
      const saved = await h.call(`${V1}/partial-view/${encodeURIComponent(path)}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
        body: JSON.stringify({ content }),
      })
      expect(saved.status, await saved.clone().text()).toBe(200)
    }
    return key
  }
  const hostOf = (key: string) => `http://${key.replaceAll('-', '')}.preview.test`
  const orders = async () =>
    (await db.query<{ data: string }>("SELECT data FROM scratch_record WHERE kind = 'order'"))
      .length
  return { h, db, carts, soldOut, state, asked, home, cartPage, opened, hostOf, orders }
}
type Site = Awaited<ReturnType<typeof site>>

interface Filled {
  value: { by: string; cart: Cart }
}

/** A browser of its own, on one origin, keeping the cookies it is given. */
function browser(s: Site, origin: string) {
  const jar = new Map<string, string>()
  const fetch = async (url: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (jar.size > 0) headers.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await s.h.server.fetch(
      new Request(new URL(url, origin), { ...init, headers, redirect: 'manual' }),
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
  /** Posts to an action from the Cart page drawn at `page`, and reads its answer. */
  const act = async (
    action: string,
    fields: Record<string, string> = {},
    page = '/your-cart',
  ): Promise<Filled['value']> => {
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
    return ((await response.json()) as Filled).value
  }
  /** The checkout addresses the Cart page at `page` gives: its link's, and its island's. */
  const checkouts = async (page = '/your-cart') => {
    const html = await text(page)
    const link = /id="checkout" href="([^"]+)"/.exec(html)?.[1]?.replaceAll('&amp;', '&')
    const props = /<script type="application\/json"[^>]*>(.*?)<\/script>/s.exec(html)?.[1]
    return {
      page: link,
      island: props && (JSON.parse(props) as { cart: Cart }).cart.checkoutUrl,
    }
  }
  /** Follows a checkout link as a browser does, answering where it was sent. */
  const follow = async (address: string) => {
    const response = await fetch(address, { headers: { 'sec-fetch-mode': 'navigate' } })
    return { response, location: response.headers.get('location') ?? '' }
  }
  return { fetch, text, act, checkouts, follow, jar, origin }
}
type Browser = ReturnType<typeof browser>

async function onSite(s: Site, key: string, who: Harness = s.h): Promise<Browser> {
  const opening = await who.call(`${WORKSPACES}/${key}/open`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ path: '/' }),
  })
  expect(opening.status, await opening.clone().text()).toBe(200)
  const b = browser(s, s.hostOf(key))
  expect((await b.fetch(((await opening.json()) as { url: string }).url)).status).toBe(303)
  return b
}

/** The administrator's browser in a preview at the site's own address: Main's, or a workspace's. */
async function inPreview(s: Site, workspace?: string): Promise<Browser> {
  const entered = await s.h.call(
    `${V1}/document/${s.cartPage}/preview-url?providerAlias=umbDocumentUrlProvider`,
    workspace ? { headers: { 'crombolo-workspace': workspace } } : {},
  )
  expect(entered.status, await entered.clone().text()).toBe(200)
  const b = browser(s, ORIGIN)
  for (const pair of s.h.cookie().split('; '))
    b.jar.set(pair.slice(0, pair.indexOf('=')), pair.slice(pair.indexOf('=') + 1))
  return b
}

const own = (origin: string, cart: string) =>
  `${origin}${SCRATCH_CHECKOUT_PATH}?${new URLSearchParams({ cart })}`

/** An address as an app is given it, without the pass its visitor's browser is let in by (756). */
const unpassed = (address: string | undefined | false) => {
  const url = new URL(address || 'about:blank')
  expect(url.searchParams.get('pass')).toBeTruthy()
  url.searchParams.delete('pass')
  return url.href
}

const given = (html: string) =>
  JSON.parse(
    (/<pre id="order">(.*?)<\/pre>/s.exec(html)?.[1] ?? 'null')
      .replaceAll('&quot;', '"')
      .replaceAll('&amp;', '&'),
  ) as TemporaryOrder

describe(`a cart's checkout address (${dialectUnderTest})`, () => {
  test("is Crombolo's own off the live site, in every place a cart is given, and the shop's on it", async () => {
    const s = await site()
    const spring = await s.opened('Spring')
    const apart = await s.opened('Apart', true)
    for (const [b, page, by] of [
      [await onSite(s, spring), '/your-cart', 'main'],
      // Story 755: drawn in its own process, its island too.
      [await onSite(s, apart), '/your-cart', 'workspace'],
    ] as const) {
      const filled = await b.act('fill', {}, page)
      expect(filled.by).toBe(by)
      const address = own(b.origin, filled.cart.id)
      expect(filled.cart.checkoutUrl).toBe(address)
      expect(await b.checkouts(page)).toEqual({ page: address, island: address })
      const read = await b.fetch(`${DELIVERY}?id=${encodeURIComponent(filled.cart.id)}`)
      expect(((await read.json()) as Cart).checkoutUrl).toBe(address)
      const posted = await b.fetch(`${DELIVERY}/discount`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ id: filled.cart.id, codes: [] }),
      })
      expect(((await posted.json()) as { cart: Cart }).cart.checkoutUrl).toBe(address)
    }

    const live = browser(s, ORIGIN)
    const filled = await live.act('fill')
    const shops = `${SAMPLE_CHECKOUT}${filled.cart.id}`
    expect(filled.cart.checkoutUrl).toBe(shops)
    expect(await live.checkouts()).toEqual({ page: shops, island: shops })
    const id = encodeURIComponent(filled.cart.id)
    const read = await live.fetch(`${DELIVERY}?id=${id}`)
    expect(((await read.json()) as Cart).checkoutUrl).toBe(shops)
    // An app reading drafts is a preview, and its cart's checkout is not the shop's.
    const drafts = await live.fetch(`${DELIVERY}?id=${id}`, {
      headers: { preview: 'true', 'api-key': 'a-delivery-key-1' },
    })
    expect(unpassed(((await drafts.json()) as Cart).checkoutUrl)).toBe(own(ORIGIN, filled.cart.id))
    // And there is nothing at Crombolo's own address on the live site.
    const nowhere = await live.follow(own(ORIGIN, filled.cart.id))
    expect(nowhere.response.status).toBe(404)
    expect(await s.orders()).toBe(0)
  }, 90_000)

  test("is Crombolo's own for an app previewing drafts, on a cart read and on every change", async () => {
    const s = await site()
    const { db } = s.h.server
    const standing = await previewUser(db, {
      key: (await s.h.json<{ id: string }>(`${V1}/user/current`)).id,
    })
    if (!standing) throw new Error('the administrator may not preview')
    const token = signPreviewToken(await previewSigningSecret(db), {
      user: standing.id,
      stamp: standing.stamp,
      expires: Date.now() + 60_000,
    })
    const app = (options: Partial<DeliveryClientOptions>) =>
      createDeliveryClient({
        baseUrl: ORIGIN,
        fetch: (url, init) => s.h.server.fetch(new Request(url, init)),
        ...options,
      }).cart
    const addresses = async (cart: ReturnType<typeof app>) => {
      const added = await cart.add(undefined, [{ variantId: MALT }])
      const id = (added.ok && added.cart?.id) || ''
      const line = (added.ok && added.cart?.lines[0]?.id) || ''
      const changed = [
        added,
        await cart.add(id, [{ variantId: GIN }]),
        await cart.update(id, [{ id: line, quantity: 2 }]),
        await cart.discount(id, ['SAMPLE10']),
        await cart.remove(id, [line]),
      ].map((answer) => answer.ok && answer.cart?.checkoutUrl)
      return { id, all: [...changed, (await cart.read(id))?.checkoutUrl] }
    }
    for (const options of [
      { preview: () => ({ token }) },
      { preview: () => true, apiKey: 'a-delivery-key-1' },
    ]) {
      const { id, all } = await addresses(app(options))
      expect(all.map(unpassed)).toEqual(Array(6).fill(own(ORIGIN, id)))
    }
    const published = await addresses(app({}))
    expect(published.all).toEqual(Array(6).fill(`${SAMPLE_CHECKOUT}${published.id}`))
    // A token that is not one opens nothing, on a change as on a read.
    const forged = app({ preview: () => ({ token: 'nonsense' }) })
    await expect(forged.add(undefined, [{ variantId: MALT }])).rejects.toMatchObject({
      status: 401,
    })
    await expect(forged.read(published.id)).rejects.toMatchObject({ status: 401 })
  }, 60_000)

  test("is Crombolo's own in Main's preview and in a workspace's, beside a live site whose is not", async () => {
    const s = await site()
    const page = `/${s.cartPage}`
    for (const workspace of [undefined, await s.opened('Spring'), await s.opened('Apart', true)]) {
      const editor = await inPreview(s, workspace)
      const filled = await editor.act('fill', {}, page)
      const address = own(ORIGIN, filled.cart.id)
      expect(filled.cart.checkoutUrl).toBe(address)
      expect(await editor.checkouts(page)).toEqual({ page: address, island: address })
      const { response, location } = await editor.follow(address)
      expect(response.status).toBe(303)
      expect(await editor.text(location)).toContain(NOT_PAID)
    }
    expect(await s.orders()).toBe(3)
  }, 90_000)
})

describe(`checking out off the live site (${dialectUnderTest})`, () => {
  test('makes one order from the cart, shows it with its money, and leaves the cart empty', async () => {
    const s = await site()
    const tester = await onSite(s, await s.opened('Spring'))
    await tester.act('fill')
    const { cart } = await tester.act('discount', { code: 'SAMPLE10' })
    s.asked.length = 0
    const { response, location } = await tester.follow(cart.checkoutUrl)
    expect(response.status).toBe(303)
    expect(location).toStartWith(`${SCRATCH_ORDERS_PATH}/`)
    // The shop is asked for the cart, and nothing else.
    expect(s.asked).toEqual(['cart'])
    expect(tester.jar.has(CART_COOKIE)).toBe(false)
    expect(s.carts.get(cart.id)?.lines.length).toBe(2)

    const shown = await tester.fetch(location)
    expect(shown.status).toBe(200)
    expect(shown.headers.get('cache-control')).toContain('no-store')
    const html = await shown.text()
    for (const said of [
      'Temporary order',
      '<h1>Order not placed</h1>',
      NOT_PAID,
      'Back to the shop',
    ])
      expect(html).toContain(said)
    expect(html.replaceAll('&#39;', "'")).toContain(TAX)
    expect(html).toContain('<td>Harbour Single Malt, 12 years</td><td>1</td><td>£64.00</td>')
    expect(html).toContain('<td>Sea Salt Gin</td><td>2</td><td>£64.00</td>')
    const row = (label: string, amount: string) =>
      expect(html).toContain(`<tr><th scope="row" colspan="2">${label}</th><td>${amount}</td></tr>`)
    row('Subtotal', '£128.00')
    row('Discount SAMPLE10', '−£12.80')
    row('Total', '£115.20')
    // The card, once.
    expect(html).toContain('Intercepted, not performed')
    expect(html).toContain(
      '<span class="does">Place an order</span><span class="shows">3 items, £115.20</span>',
    )
    const again = await tester.text(location)
    expect(again).toContain(NOT_PAID)
    expect(again).not.toContain('Intercepted, not performed')
    expect(await tester.text('/your-cart')).toContain('Items: 0.')

    // Followed again, the same cart finds the order it made.
    expect((await tester.follow(cart.checkoutUrl)).location).toBe(location)
    expect(await s.orders()).toBe(1)
  }, 90_000)

  test('is not drawn on a members-only cart page for somebody who may not see it (story 989)', async () => {
    const s = await site({ template: true })
    const tester = await onSite(s, await s.opened('Spring'))
    const { cart } = await tester.act('fill')
    const { location } = await tester.follow(cart.checkoutUrl)
    expect(await tester.text(location)).toContain('The site, on Your cart')
    await new PublicAccessRepository(s.h.server.db).save({
      nodeKey: s.cartPage,
      loginNodeKey: s.home,
      errorNodeKey: s.home,
      memberGroupNames: [],
      memberUserNames: ['ada@example.test'],
    })
    const closed = await tester.text(location)
    expect(closed).toContain(NOT_PAID)
    expect(closed).not.toContain('Your cart')
  }, 60_000)

  test('makes nothing when a browser or a script reads ahead, or for another method', async () => {
    const s = await site()
    const tester = await onSite(s, await s.opened('Spring'))
    const { cart } = await tester.act('fill')
    const ahead: Record<string, string>[] = [
      { 'sec-purpose': 'prefetch' },
      { 'sec-purpose': 'prefetch;prerender', 'sec-fetch-mode': 'navigate' },
      { purpose: 'prefetch' },
      { 'sec-fetch-mode': 'cors' },
      { 'sec-fetch-mode': 'no-cors' },
    ]
    for (const headers of ahead)
      expect((await tester.fetch(cart.checkoutUrl, { headers })).status).toBe(503)
    for (const method of ['HEAD', 'POST'])
      expect((await tester.fetch(cart.checkoutUrl, { method })).status).toBe(405)
    expect(await s.orders()).toBe(0)
    expect(tester.jar.has(CART_COOKIE)).toBe(true)
  }, 60_000)

  test("draws the site's template, handed the order, from the site and in a workspace's process", async () => {
    const s = await site({ template: true })
    for (const [key, by] of [
      [await s.opened('Spring'), 'The site'],
      [await s.opened('Apart', true), 'The workspace'],
    ] as const) {
      const tester = await onSite(s, key)
      await tester.act('fill')
      const { cart } = await tester.act('discount', { code: 'SAMPLE10' })
      const { location } = await tester.follow(cart.checkoutUrl)
      const shown = await tester.fetch(location)
      expect(shown.status).toBe(200)
      const html = await shown.text()
      expect(html).toContain(`<h1>${by}, on Your cart</h1>`)
      expect(html).toContain('Place an order')
      expect(given(html)).toMatchObject({
        id: location.split('/').at(-1),
        lines: [
          { title: 'Harbour Single Malt, 12 years', quantity: 1, price: { amount: '64' } },
          { title: 'Sea Salt Gin', quantity: 2, price: { amount: '64' } },
        ],
        quantity: 3,
        subtotal: { amount: '128.00', currency: 'GBP' },
        discount: { codes: ['SAMPLE10'], amount: { amount: '12.8', currency: 'GBP' } },
        total: { amount: '115.20', currency: 'GBP' },
        soldOut: [],
        shopUrl: '/',
      })

      await tester.act('fill')
      s.soldOut.add('GIN')
      const { cart: gone } = await tester.act('discount', { code: '' })
      const { response } = await tester.follow(gone.checkoutUrl)
      expect(given(await response.text())).toMatchObject({
        id: null,
        soldOut: ['Sea Salt Gin'],
        shopUrl: '/your-cart',
      })
      s.soldOut.clear()
    }
  }, 120_000)

  test("falls back to Crombolo's plain page where the site's template fails", async () => {
    const s = await site({ order: "export default () => { throw new Error('unfinished') }\n" })
    const tester = await onSite(s, await s.opened('Spring'))
    const { cart } = await tester.act('fill')
    const { location } = await tester.follow(cart.checkoutUrl)
    const shown = await tester.fetch(location)
    expect(shown.status).toBe(200)
    expect(await shown.text()).toContain(NOT_PAID)
  }, 60_000)

  test('is refused for an item sold out since it was added, naming it, and no order is made', async () => {
    const s = await site()
    const tester = await onSite(s, await s.opened('Spring'))
    const { cart } = await tester.act('fill')
    s.soldOut.add('GIN')
    const { response } = await tester.follow(cart.checkoutUrl)
    expect(response.status).toBe(409)
    const html = await response.text()
    expect(html).toContain('Sea Salt Gin is sold out. Take it out of your cart to check out.')
    expect(html).toContain('<h1>Order not placed</h1>')
    expect(html).not.toContain(NOT_PAID)
    expect(html).not.toContain('Harbour Single Malt')
    expect(html).not.toContain('Intercepted, not performed')
    expect(await s.orders()).toBe(0)
    expect(tester.jar.has(CART_COOKIE)).toBe(true)

    // Back in stock, the same cart checks out.
    s.soldOut.clear()
    expect((await tester.follow(cart.checkoutUrl)).response.status).toBe(303)
    expect(await s.orders()).toBe(1)
  }, 60_000)

  test('of a cart that is empty or gone goes to the cart; a shop that is down says so', async () => {
    const s = await site()
    const tester = await onSite(s, await s.opened('Spring'))
    const { cart } = await tester.act('fill')
    s.state.down = true
    const down = await tester.follow(cart.checkoutUrl)
    expect(down.response.status).toBe(503)
    expect(await down.response.text()).toContain(
      'The shop is not answering. Try again in a moment.',
    )
    s.state.down = false
    s.carts.delete(cart.id)
    for (const address of [cart.checkoutUrl, SCRATCH_CHECKOUT_PATH])
      expect((await tester.follow(address)).location).toBe('/your-cart')
    expect(await s.orders()).toBe(0)
  }, 60_000)
})

describe(`a temporary order (${dialectUnderTest})`, () => {
  test("is its visit's alone: another visit, another workspace and the live site have no such page", async () => {
    const s = await site()
    const [spring, summer] = [await s.opened('Spring'), await s.opened('Summer')]
    const tester = await onSite(s, spring)
    const first = await tester.act('fill')
    const { location } = await tester.follow(first.cart.checkoutUrl)
    const visit = tester.jar.get('crombolo-scratch') as string

    const other = await onSite(s, spring)
    expect((await other.fetch(location)).status).toBe(404)
    for (const elsewhere of [await onSite(s, summer), browser(s, ORIGIN)]) {
      elsewhere.jar.set('crombolo-scratch', visit)
      expect((await elsewhere.fetch(location)).status).toBe(404)
    }

    // A real record is never made to refer to it.
    const place = { visit: visit.split('.')[0] as string, workspace: spring }
    const named = await temporaryIn(s.db, place, { order: location.split('/').at(-1) })
    expect(temporaryRefusal(named ?? '')).toBe(
      "The order is a temporary record and can't be saved outside this preview.",
    )

    // A second checkout of the visit's makes a second order, and the first is still there.
    const second = await tester.act('fill', { only: '1' })
    const next = await tester.follow(second.cart.checkoutUrl)
    expect(next.location).not.toBe(location)
    expect(await s.orders()).toBe(2)
    for (const page of [location, next.location])
      expect((await tester.fetch(page)).status).toBe(200)
  }, 60_000)

  test("is on the workspace's Temporary records, the tester's own, and goes when they are cleared", async () => {
    const s = await site()
    const key = await s.opened('Spring')
    const tester = await onSite(s, key)
    // A kind the site knows before there is one, as it has a shop.
    const records = async (who = s.h, kind = '') => {
      const answer = await who.call(`${WORKSPACES}/${key}/records${kind && `?kind=${kind}`}`)
      return { status: answer.status, body: await answer.json() }
    }
    expect(await records(s.h, 'order')).toMatchObject({ status: 200, body: { total: 0 } })
    const { cart } = await tester.act('fill')
    const { location } = await tester.follow(cart.checkoutUrl)
    expect(await records(s.h, 'order')).toMatchObject({
      status: 200,
      body: {
        total: 1,
        kinds: [{ kind: 'order', count: 1 }],
        items: [{ kind: 'order', name: '3 items, £128.00', detail: null, state: 'made' }],
      },
    })
    const colleague = await signInAsGroup(s.h, 'admin')
    expect((await records(colleague)).body).toMatchObject({ total: 0 })

    const cleared = await s.h.call(`${WORKSPACES}/${key}/records`, { method: 'DELETE' })
    expect(await cleared.json()).toEqual({ cleared: 1 })
    expect((await tester.fetch(location)).status).toBe(404)
  }, 60_000)

  test('goes at Exit preview', async () => {
    const s = await site()
    const editor = await inPreview(s)
    const { cart } = await editor.act('fill', {}, `/${s.cartPage}`)
    const { location } = await editor.follow(cart.checkoutUrl)
    expect((await editor.fetch(location)).status).toBe(200)
    expect((await editor.fetch(`${V1}/preview`, { method: 'DELETE' })).status).toBe(200)
    expect(await s.orders()).toBe(0)
    expect((await editor.fetch(location)).status).toBe(404)
  }, 60_000)
})

describe('an order from what the shop says of a cart', () => {
  const money = (amount: string) => ({ amount, currency: 'GBP' })
  const line = (title: string, quantity: number, price: string, cost: string): CartLine => ({
    id: `line-${title}`,
    quantity,
    product: { id: title, handle: title, title },
    variant: { id: `v-${title}`, title: 'Default Title', options: {}, price: money(price) },
    cost: money(cost),
    available: true,
  })
  const cart = (change: Partial<Cart>): Cart => ({
    id: 'c',
    lines: [line('Gin', 2, '89.0', '178.0')],
    quantity: 2,
    subtotal: money('178.0'),
    total: money('178.0'),
    discountCodes: [],
    checkoutUrl: 'https://shop.example/checkout',
    ...change,
  })
  const code = (name: string, applicable = true) => ({ code: name, applicable })

  test('says what the codes took together, never a guess at each', () => {
    const both = orderOf(
      cart({
        total: money('160.2'),
        discountCodes: [code('TEN'), code('GIFT'), code('OLD', false)],
      }),
    )
    expect(both.discount).toEqual({ codes: ['TEN', 'GIFT'], amount: money('17.8') })
    expect(both.lines[0]?.price).toEqual(money('178.0'))
    const page = temporaryOrderPage({ ...both, shopUrl: '/' }, null)
    expect(page).toContain('Discount TEN, GIFT</th><td>−£17.80</td>')
    expect(page).not.toContain('OLD')
  })

  test('names a code whose part the totals do not show, with no amount', () => {
    // As a shop that takes a product's discount off its line and the subtotal both.
    const order = orderOf(
      cart({
        lines: [line('Gin', 2, '89.0', '160.2')],
        subtotal: money('160.2'),
        total: money('160.2'),
        discountCodes: [code('TEN')],
      }),
    )
    expect(order.discount).toEqual({ codes: ['TEN'], amount: null })
    expect(order.lines[0]?.price).toEqual(money('160.2'))
    expect(temporaryOrderPage({ ...order, shopUrl: '/' }, null)).toContain(
      'Discount TEN</th><td></td>',
    )
  })

  test('shows a discount no code gave, and none where nothing was taken off', () => {
    expect(orderOf(cart({ total: money('170.0') })).discount).toEqual({
      codes: [],
      amount: money('8'),
    })
    expect(orderOf(cart({ discountCodes: [code('OLD', false)] })).discount).toBeNull()
  })

  test('is one order for one cart holding the same things', () => {
    const key = orderKey(cart({}))
    expect(orderKey(cart({ checkoutUrl: 'https://elsewhere.example' }))).toBe(key)
    expect(orderKey(cart({ id: 'd' }))).not.toBe(key)
    expect(orderKey(cart({ lines: [line('Gin', 3, '89.0', '267.0')] }))).not.toBe(key)
  })

  test('is said by how many items and what they come to', () => {
    const order = orderOf(cart({ quantity: 1, total: money('64') }))
    expect(orderWords({ order, culture: null })).toBe('1 item, £64.00')
    expect(orderWords({ order: { ...order, quantity: 3 }, culture: 'de-DE' })).toBe(
      '3 items, 64,00\u00a0£',
    )
  })

  test('escapes what the shop calls its products', () => {
    const page = temporaryOrderPage(
      { ...orderOf(cart({ lines: [line('<b>Gin</b>', 2, '89.0', '178.0')] })), shopUrl: '/' },
      null,
    )
    expect(page).toContain('&lt;b&gt;Gin&lt;/b&gt;')
    expect(page).not.toContain('<b>')
  })

  test('is made by a link followed, which a request saying nothing of itself may be', () => {
    expect(isFollowed(new Headers())).toBe(true)
    expect(isFollowed(new Headers({ 'sec-fetch-mode': 'navigate' }))).toBe(true)
    expect(isFollowed(new Headers({ 'x-moz': 'prefetch' }))).toBe(false)
  })
})
