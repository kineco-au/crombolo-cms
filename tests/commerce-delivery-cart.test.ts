/**
 * Story 576: a cart for a front end built apart, through `v2/commerce/cart` and the
 * delivery client's `cart`. The app keeps the cart's id; the site keeps nothing.
 * Also the sample connector's `catalogue` option.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type SampleCart, type SampleCatalogue, sampleCommerce } from '@crombolo/commerce-sample'
import { commerceConnectorConformance } from '@crombolo/core'
import { createDeliveryClient } from '@crombolo/delivery-client'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer } from './support/harness.ts'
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

const API = `${ORIGIN}/crombolo/delivery/api/v2/commerce/cart`
const MUG = 'sample:variant:MUG-S'

async function cartSite(options: { busy?: () => number | undefined; apiKey?: string } = {}) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'delivery-cart-'))
  dirs.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS })
  const carts = new Map<string, SampleCart>()
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      commerce: sampleCommerce({ carts, ...(options.busy ? { busy: options.busy } : {}) }),
      ...(options.apiKey
        ? { deliveryApi: { enabled: true, publicAccess: false, apiKey: options.apiKey } }
        : {}),
      ...(dialectUnderTest === 'sqlite' ? { sqliteFile: join(root, 'site.sqlite') } : {}),
    },
  })
  open.push(h)
  const send = (path: string, init: RequestInit = {}) =>
    h.server.fetch(new Request(`${API}${path}`, init))
  const post = (action: string, body: unknown, headers: Record<string, string> = {}) =>
    send(`/${action}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    })
  const client = createDeliveryClient({
    baseUrl: `${ORIGIN}/`,
    fetch: (url, init) => h.server.fetch(new Request(url, init)),
  })
  return { h, carts, send, post, client }
}

describe(`a cart through the Delivery API (${dialectUnderTest})`, () => {
  test('is started, read, changed and discounted by the id the app keeps, and never kept', async () => {
    const s = await cartSite()
    const added = await s.post('add', { lines: [{ variantId: MUG, quantity: 2 }] })
    expect(added.status).toBe(200)
    expect(added.headers.get('cache-control')).toBe('no-store')
    expect(added.headers.getSetCookie()).toEqual([])
    const { cart } = (await added.json()) as { cart: { id: string; quantity: number } }
    expect(cart.quantity).toBe(2)

    const read = await s.send(`?id=${encodeURIComponent(cart.id)}`)
    expect(read.status).toBe(200)
    expect(read.headers.get('cache-control')).toBe('no-store')

    const again = await s.client.cart.add(cart.id, [{ variantId: MUG }])
    expect(again).toMatchObject({ ok: true, cart: { id: cart.id, quantity: 3 } })
    const line = again.ok ? (again.cart?.lines[0]?.id as string) : ''
    expect(await s.client.cart.update(cart.id, [{ id: line, quantity: 1 }])).toMatchObject({
      ok: true,
      cart: { quantity: 1 },
    })
    const discounted = await s.client.cart.discount(cart.id, ['SAMPLE10'])
    expect(discounted.ok && discounted.cart?.discountCodes[0]).toEqual({
      code: 'SAMPLE10',
      applicable: true,
    })
    expect(await s.client.cart.remove(cart.id, [line])).toMatchObject({
      ok: true,
      cart: { quantity: 0 },
    })
    expect((await s.client.cart.read(cart.id))?.id).toBe(cart.id)
  }, 60_000)

  test('a forgotten cart is none, and adding to it starts another', async () => {
    const s = await cartSite()
    const first = await s.client.cart.add(undefined, [{ variantId: MUG }])
    const id = first.ok ? (first.cart?.id as string) : ''
    s.carts.delete(id)
    expect(await s.client.cart.read(id)).toBeUndefined()
    expect((await s.send(`?id=${encodeURIComponent(id)}`)).status).toBe(404)
    const next = await s.client.cart.add(id, [{ variantId: MUG }])
    expect(next.ok && next.cart?.id).not.toBe(id)
    expect(next.ok && next.cart?.quantity).toBe(1)
  }, 60_000)

  test('refuses what is not a change, a read by post, and a shop not answering in words', async () => {
    let busy: number | undefined
    const s = await cartSite({ busy: () => busy })
    expect((await s.post('add', { lines: [] })).status).toBe(400)
    expect((await s.post('add', { lines: [{ variantId: MUG, quantity: -1 }] })).status).toBe(400)
    expect((await s.post('update', { lines: [{ id: 'l', quantity: 1 }] })).status).toBe(400)
    expect((await s.post('remove', { id: 'c', lineIds: 'l' })).status).toBe(400)
    expect((await s.post('empty', { id: 'c' })).status).toBe(404)
    expect((await s.send('', { method: 'POST' })).status).toBe(405)
    expect((await s.send('/add')).status).toBe(405)
    expect((await s.send('?id=')).status).toBe(400)
    busy = 1000
    const down = await s.post('add', { lines: [{ variantId: MUG }] })
    expect(down.status).toBe(503)
    expect(await down.json()).toEqual({
      message: 'The shop is not answering. Try again in a moment.',
    })
    expect(await s.client.cart.add(undefined, [{ variantId: MUG }])).toEqual({
      ok: false,
      status: 503,
      message: 'The shop is not answering. Try again in a moment.',
    })
  }, 60_000)

  test('asks for the API key where the API is not public', async () => {
    const s = await cartSite({ apiKey: 'a-delivery-key' })
    expect((await s.post('add', { lines: [{ variantId: MUG }] })).status).toBe(401)
    expect(
      (await s.post('add', { lines: [{ variantId: MUG }] }, { 'api-key': 'a-delivery-key' }))
        .status,
    ).toBe(200)
  }, 60_000)
})

describe('the sample shop with a catalogue of its own', () => {
  const catalogue: SampleCatalogue = {
    collections: [{ handle: 'drams', title: 'Drams', description: 'Whisky.' }],
    products: [
      {
        handle: 'haar',
        title: 'Haar single malt',
        description: 'Peated.',
        collection: 'drams',
        tags: ['peated'],
        option: 'Size',
        variants: [
          { title: '700 ml', sku: 'HAAR-700', price: 89 },
          { title: '200 ml', sku: 'HAAR-200', price: 34 },
        ],
        image: '/media/haar.jpg',
        created: 1,
      },
      {
        handle: 'skerry',
        title: 'Skerry single malt',
        description: 'Sixteen years.',
        collection: 'drams',
        tags: ['house-malt'],
        variants: [{ title: '700 ml', sku: 'SKERRY-700', price: 135 }],
        created: 2,
      },
    ],
  }

  test('sells it in place of the coffee, and passes the conformance suite', async () => {
    const shop = sampleCommerce({ catalogue })
    const call = { context: { culture: '' }, signal: new AbortController().signal }
    const [haar] = await shop.products([{ kind: 'product', handle: 'haar' }], call)
    expect(haar?.images[0]?.url).toBe('/media/haar.jpg')
    expect(await shop.products([{ kind: 'product', handle: 'ceramic-mug' }], call)).toEqual([])
    const report = await commerceConnectorConformance({
      connector: shop,
      product: 'haar',
      collection: 'drams',
      word: 'single',
      cart: { variant: 'sample:variant:HAAR-700' },
    })
    expect(report.checks.filter((c) => !c.ok)).toEqual([])
  })
})
