/**
 * Story 569: Shopify as the first platform. The conformance suite replayed from each
 * recorded version; the mapping; a product by handle where its id is unknown; a
 * throttled call; each webhook topic and a forged one; the version check; the
 * buyer's address only on a visitor's calls; and neither token on a page or in the
 * Delivery API.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type CommerceCall, type CommerceConnector, CommerceError } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { CommerceCache, checkCommerceVersion } from '@crombolo/server'
import {
  contextVariables,
  SHOPIFY_API_VERSION,
  shopify,
  storeDomain,
  supportedUntil,
} from '@crombolo/shopify'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'
import { DOCUMENTED_CATALOGUE, documentedStore } from './support/shopify-documented.ts'
import {
  ADMIN_TOKEN,
  CUSTOMER_TOKEN,
  RECORDED,
  recordedVersions,
  replaying,
  STOREFRONT_TOKEN,
  scrubbed,
  sessionNames,
  shopifySession,
  signedNotice,
  WEBHOOK_SECRET,
} from './support/shopify-replay.ts'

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

const call = (
  context: CommerceCall['context'] = { culture: 'en-AU', country: 'AU' },
): CommerceCall => ({
  context,
  signal: new AbortController().signal,
})

/** A connector over the documented store, its requests kept to look at. */
function documented(extra: Partial<Parameters<typeof shopify>[0]> = {}) {
  const store = documentedStore(SHOPIFY_API_VERSION)
  const requests: Array<{
    url: string
    headers: Headers
    body: { query: string; variables: Record<string, unknown> }
  }> = []
  const spy = (async (input: string | URL | Request, init?: RequestInit) => {
    requests.push({
      url: String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    })
    return store.fetch(input, init)
  }) as typeof fetch
  const connector = shopify({
    store: 'documented-shop',
    storefrontToken: STOREFRONT_TOKEN,
    adminToken: ADMIN_TOKEN,
    webhookSecret: WEBHOOK_SECRET,
    metafields: ['custom.material'],
    fetch: spy,
    ...extra,
  })
  return { connector, requests }
}

/** A connector whose every call is answered by `answer`. */
const answering = (answer: () => Response) =>
  shopify({
    store: 'documented-shop',
    storefrontToken: STOREFRONT_TOKEN,
    adminToken: ADMIN_TOKEN,
    webhookSecret: WEBHOOK_SECRET,
    fetch: (async () => answer()) as unknown as typeof fetch,
  })

describe('Shopify, replayed from its recorded answers', () => {
  const versions = recordedVersions()
  test('the pinned version has been recorded', () => {
    expect(versions).toContain(SHOPIFY_API_VERSION)
  })
  for (const version of versions)
    test(`passes the conformance suite against ${version}, calling no store`, async () => {
      const dir = join(RECORDED, version)
      const replay = replaying(dir)
      const { conformance } = await shopifySession(
        { store: 'recorded-shop', fetch: replay.fetch, apiVersion: version },
        sessionNames(dir),
      )
      expect(conformance.checks.filter((c) => !c.ok)).toEqual([])
      expect(conformance.passed).toBe(true)
      expect(replay.requests.length).toBeGreaterThan(20)
    })
})

describe('Shopify, its answers mapped', () => {
  test("a product whole: variants, options, images, prices, its description's markup and the metafields named", async () => {
    const { connector } = documented()
    const [shirt] = await connector.products([{ kind: 'product', handle: 'linen-shirt' }], call())
    expect(shirt).toMatchObject({
      id: 'gid://shopify/Product/1',
      handle: 'linen-shirt',
      title: 'Linen shirt',
      descriptionHtml: '<p>Linen shirt, made to last.</p>',
      options: [{ name: 'Size', values: ['S', 'M'] }],
      priceRange: {
        min: { amount: '89.00', currency: 'AUD' },
        max: { amount: '95.00', currency: 'AUD' },
      },
      available: true,
      status: 'active',
      tags: ['summer', 'linen'],
      extra: { 'custom.material': 'Linen' },
    })
    expect(shirt?.images[0]).toEqual({
      url: 'https://cdn.shopify.com/s/files/1/0000/0001/files/linen-shirt.jpg',
      alt: '',
      width: 1200,
      height: 1500,
    })
    expect(shirt?.variants[1]).toEqual({
      id: 'gid://shopify/ProductVariant/102',
      sku: 'LS-M',
      title: 'M',
      options: { Size: 'M' },
      price: { amount: '95.00', currency: 'AUD' },
      available: false,
    })
  })

  test('a collection, and the picker marks a draft', async () => {
    const { connector } = documented()
    const summer = await connector.collection(
      { kind: 'collection', handle: 'summer' },
      { first: 10 },
      call(),
    )
    expect(summer?.collection).toEqual({
      id: 'gid://shopify/Collection/10',
      handle: 'summer',
      title: 'Summer shirts and more',
      description: 'Summer shirts and more.',
      extra: {},
    })
    expect(summer?.products.items.map((p) => p.handle)).toEqual(['linen-shirt', 'canvas-tote'])
    const found = await connector.search('wool', { first: 10, kinds: ['product'] }, call())
    expect(found.items).toEqual([
      expect.objectContaining({
        handle: 'wool-shirt',
        status: 'draft',
        price: { amount: '150.00', currency: 'AUD' },
      }),
    ])
  })

  test('a product by its handle where this store does not know its id; the id wins where it does', async () => {
    const { connector } = documented()
    const elsewhere = await connector.products(
      [{ kind: 'product', id: 'gid://shopify/Product/9999', handle: 'canvas-tote' }],
      call(),
    )
    expect(elsewhere.map((p) => p.handle)).toEqual(['canvas-tote'])
    const both = await connector.products(
      [{ kind: 'product', id: 'gid://shopify/Product/2', handle: 'canvas-tote' }],
      call(),
    )
    expect(both.map((p) => p.handle)).toEqual(['oxford-shirt'])
    const items = await connector.items(
      [{ kind: 'product', id: 'gid://shopify/Product/9999', handle: 'wool-shirt' }],
      call(),
    )
    expect(items.map((i) => i.handle)).toEqual(['wool-shirt'])
  })

  test('the market and language reach Shopify as @inContext asks', async () => {
    expect(contextVariables({ culture: 'fr-CA', country: 'ca' })).toEqual({
      country: 'CA',
      language: 'FR',
    })
    expect(contextVariables({ culture: 'pt-BR' })).toEqual({ language: 'PT_BR' })
    expect(contextVariables({ culture: '' })).toEqual({})
    const { connector, requests } = documented()
    await connector.products(
      [{ kind: 'product', handle: 'linen-shirt' }],
      call({ culture: 'en-NZ', country: 'NZ' }),
    )
    expect(requests[0]?.body.variables).toMatchObject({ country: 'NZ', language: 'EN' })
    expect(requests[0]?.body.query).toContain('@inContext(country: $country, language: $language)')
  })

  test("the store's address from its name or its domain", () => {
    expect(storeDomain('my-shop')).toBe('my-shop.myshopify.com')
    expect(storeDomain('https://my-shop.myshopify.com/admin')).toBe('my-shop.myshopify.com')
  })

  test('a cart id of another shape is no cart, and Shopify is not asked', async () => {
    const { connector, requests } = documented()
    expect(await connector.cart('nonsense', call())).toBeNull()
    expect(
      await connector.addLines('nonsense', [{ variantId: 'v', quantity: 1 }], call()),
    ).toBeNull()
    expect(requests).toHaveLength(0)
  })

  test('a missing store is refused at start; a missing token is said, not refused', () => {
    expect(() =>
      shopify({ store: '', storefrontToken: 'a', adminToken: 'b', webhookSecret: 'c' }),
    ).toThrow('store is not set')
    expect(
      shopify({ store: 'a', storefrontToken: '', adminToken: 'b', webhookSecret: 'c' }).missing?.(),
    ).toBe('Commerce needs an access token')
  })
})

describe('Shopify, filters (story 571)', () => {
  const operation = (r: { body: { query: string } }) =>
    /(?:query|mutation)\s+(\w+)/.exec(r.body.query)?.[1]

  test("a collection's filters by short names; a value chosen is Shopify's input, read from the plain listing", async () => {
    const { connector, requests } = documented()
    const ref = { kind: 'collection' as const, handle: 'summer' }
    const plain = await connector.collection(ref, { first: 10 }, call())
    const filters = plain?.products.filters ?? []
    expect(filters.map((f) => f.name)).toEqual(['available', 'size', 'tag', 'price'])
    expect(filters.find((f) => f.name === 'size')?.values?.map((v) => v.value)).toEqual([
      's',
      'm',
      'one-size',
    ])
    expect(filters.find((f) => f.name === 'price')).toMatchObject({
      kind: 'range',
      range: { min: 45, max: 89 },
    })
    const before = requests.length
    const small = await connector.collection(ref, { first: 10, filters: { size: ['s'] } }, call())
    expect(small?.products.items.map((p) => p.handle)).toEqual(['linen-shirt'])
    // The plain listing was read already: the choice costs one call.
    expect(requests.length - before).toBe(1)
    expect(requests.at(-1)?.body.variables.filters).toEqual([
      { variantOption: { name: 'Size', value: 'S' } },
    ])
    const cheap = await connector.collection(
      ref,
      { first: 10, filters: { price: ['-50'] } },
      call(),
    )
    expect(cheap?.products.items.map((p) => p.handle)).toEqual(['canvas-tote'])
    const ignored = await connector.collection(
      ref,
      { first: 10, filters: { roast: ['dark'], size: ['xxl'] } },
      call(),
    )
    expect(ignored?.products.items).toHaveLength(2)
    expect(requests.at(-1)?.body.variables.filters).toBeUndefined()
  })

  test('a choice on a listing not read yet asks for its filters once; words are searched, with filters', async () => {
    const { connector, requests } = documented()
    const ref = { kind: 'collection' as const, handle: 'shirts' }
    await connector.collection(ref, { first: 10, filters: { available: ['out-of-stock'] } }, call())
    expect(requests.map(operation)).toEqual(['CromboloCollection', 'CromboloCollection'])
    expect(requests[0]?.body.variables.first).toBe(1)

    const found = await connector.find(
      { text: 'shirt', first: 10, filters: { tag: ['linen'] } },
      call(),
    )
    expect(found.items.map((p) => p.handle)).toEqual(['linen-shirt'])
    expect(found.filters?.map((f) => f.name)).toContain('tag')
    expect(requests.slice(2).map(operation)).toEqual(['CromboloSearch', 'CromboloSearch'])
  })
})

describe('Shopify, throttled', () => {
  test('a THROTTLED answer is busy, for as long as its cost and restore rate say', async () => {
    const connector = answering(
      () =>
        new Response(
          JSON.stringify({
            errors: [{ message: 'Throttled', extensions: { code: 'THROTTLED' } }],
            extensions: {
              cost: {
                requestedQueryCost: 202,
                throttleStatus: { currentlyAvailable: 2, restoreRate: 50 },
              },
            },
          }),
        ),
    )
    const error = await connector.search('shirt', { first: 5 }, call()).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(CommerceError)
    expect((error as CommerceError).busy).toBe(true)
    expect((error as CommerceError).retryAfterMs).toBe(4000)
  })

  test('a 429 is busy for its Retry-After', async () => {
    const connector = answering(
      () => new Response('', { status: 429, headers: { 'retry-after': '2' } }),
    )
    const error = (await connector
      .products([{ kind: 'product', handle: 'x' }], call())
      .catch((e: unknown) => e)) as CommerceError
    expect(error.busy).toBe(true)
    expect(error.retryAfterMs).toBe(2000)
  })

  test('any other failure is a commerce error naming the call', async () => {
    const connector = answering(
      () => new Response(JSON.stringify({ errors: [{ message: 'Access denied' }] })),
    )
    const error = (await connector
      .cart('gid://shopify/Cart/1', call())
      .catch((e: unknown) => e)) as CommerceError
    expect(error.busy).toBe(false)
    expect(error.message).toBe('Shopify: cart failed: Access denied')
  })
})

describe('Shopify, webhooks', () => {
  const signal = new AbortController().signal
  test('each topic names what it changed', async () => {
    const { connector } = documented()
    const read = async (topic: string, payload: object) =>
      (await connector.verifyWebhook(signedNotice(topic, payload), { signal }))?.items
    expect(
      await read('products/update', {
        id: 1,
        handle: 'linen-shirt',
        admin_graphql_api_id: 'gid://shopify/Product/1',
      }),
    ).toEqual([{ kind: 'product', id: 'gid://shopify/Product/1', handle: 'linen-shirt' }])
    expect(await read('products/delete', { id: 2 })).toEqual([
      { kind: 'product', id: 'gid://shopify/Product/2' },
    ])
    expect(await read('collections/update', { id: 10, handle: 'summer' })).toEqual([
      { kind: 'collection', id: 'gid://shopify/Collection/10', handle: 'summer' },
    ])
    expect(await read('collections/delete', { id: 11 })).toEqual([
      { kind: 'collection', id: 'gid://shopify/Collection/11' },
    ])
    expect(await read('inventory_levels/update', { inventory_item_id: 301, available: 0 })).toEqual(
      [{ kind: 'product', id: 'gid://shopify/Product/3', handle: 'canvas-tote' }],
    )
  })

  test('a stock change whose product cannot be found drops every product', async () => {
    const { connector } = documented()
    const notice = await connector.verifyWebhook(
      signedNotice('inventory_levels/update', { inventory_item_id: 404, available: 0 }),
      { signal },
    )
    expect(notice?.items).toEqual([{ kind: 'product' }])
    const failing = answering(() => new Response('', { status: 500 }))
    const lost = await failing.verifyWebhook(
      signedNotice('inventory_levels/update', { inventory_item_id: 301 }),
      { signal },
    )
    expect(lost?.items).toEqual([{ kind: 'product' }])
  })

  test('the delivery id and topic are kept; a wrong signature or secret is refused', async () => {
    const { connector } = documented()
    const notice = signedNotice('products/delete', { id: 2 })
    expect(await connector.verifyWebhook(notice, { signal })).toMatchObject({
      topic: 'products/delete',
      deliveryId: 'delivery-products/delete',
    })
    expect(await connector.verifyWebhook({ ...notice, body: '{"id":3}' }, { signal })).toBeNull()
    expect(
      await connector.verifyWebhook(signedNotice('products/delete', { id: 2 }, 'another'), {
        signal,
      }),
    ).toBeNull()
    const unsigned = new Headers(notice.headers)
    unsigned.delete('x-shopify-hmac-sha256')
    expect(
      await connector.verifyWebhook({ headers: unsigned, body: notice.body }, { signal }),
    ).toBeNull()
  })

  test('every product dropped from the cache, by a notice naming none', async () => {
    const { connector } = documented()
    const cache = new CommerceCache(connector as CommerceConnector, {
      freshMs: 60_000,
      entries: 100,
    })
    const context = { culture: 'en-AU' }
    await cache.products([{ kind: 'product', handle: 'linen-shirt' }], context)
    await cache.products([{ kind: 'product', handle: 'oxford-shirt' }], context)
    const tags = cache.expire([{ kind: 'product' }])
    expect(tags.sort()).toEqual([
      'commerce-product:gid://shopify/Product/1',
      'commerce-product:gid://shopify/Product/2',
    ])
  })

  test('the topics a site needs are subscribed in one call', async () => {
    const { connector, requests } = documented()
    const topics = await connector.subscribeWebhooks?.(
      'https://shop.example/umbraco/commerce/webhook',
      { signal },
    )
    expect(topics).toEqual([
      'products/update',
      'products/delete',
      'collections/update',
      'collections/delete',
      'inventory_levels/update',
    ])
    expect(requests).toHaveLength(1)
    expect(requests[0]?.url).toContain('/admin/api/')
  })

  test('the notices it sends, and where, read back from the Admin API', async () => {
    const { connector } = documented()
    const address = 'https://shop.example/crombolo/commerce/webhooks'
    expect((await connector.webhooks?.({ signal }))?.subscribed).toEqual([])
    await connector.subscribeWebhooks?.(address, { signal })
    const hooks = await connector.webhooks?.({ signal })
    expect(hooks?.needed).toContain('inventory_levels/update')
    expect(hooks?.subscribed).toContainEqual({ topic: 'inventory_levels/update', address })
    expect(hooks?.subscribed).toHaveLength(5)
  })
})

describe('Shopify, its version', () => {
  test('the version asked for is reported with its last supported day', async () => {
    const { connector } = documented()
    expect(await connector.about?.({ signal: new AbortController().signal })).toEqual({
      version: SHOPIFY_API_VERSION,
      supportedUntil: supportedUntil(SHOPIFY_API_VERSION),
    })
    expect(supportedUntil('2026-10')).toBe('2027-10-01')
  })

  test('a version Shopify no longer serves is reported as the one it answered with', async () => {
    const connector = shopify({
      store: 'documented-shop',
      storefrontToken: STOREFRONT_TOKEN,
      adminToken: ADMIN_TOKEN,
      webhookSecret: WEBHOOK_SECRET,
      apiVersion: '2024-01',
      fetch: documentedStore('2025-01').fetch,
    })
    expect(await connector.about?.({ signal: new AbortController().signal })).toEqual({
      version: '2024-01',
      served: '2025-01',
      supportedUntil: '2025-01-01',
    })
  })
})

describe('the version check at start', () => {
  test('logs a version Shopify no longer serves, and says nothing of one it does', async () => {
    const warnings: Array<Record<string, unknown>> = []
    const log = {
      warning: (_: string, properties: Record<string, unknown>) => warnings.push(properties),
    }
    const old = shopify({
      store: 'documented-shop',
      storefrontToken: STOREFRONT_TOKEN,
      adminToken: ADMIN_TOKEN,
      webhookSecret: WEBHOOK_SECRET,
      apiVersion: '2024-01',
      fetch: documentedStore('2025-01').fetch,
    })
    expect(await checkCommerceVersion(old, log)).toMatchObject({ served: '2025-01' })
    expect(warnings).toEqual([{ platform: 'Shopify', version: '2024-01', served: '2025-01' }])
    expect(await checkCommerceVersion(documented().connector, log)).toMatchObject({
      version: SHOPIFY_API_VERSION,
    })
    expect(
      await checkCommerceVersion(
        answering(() => new Response('', { status: 500 })),
        log,
      ),
    ).toBeNull()
    expect(warnings).toHaveLength(1)
  })
})

describe("Shopify, the visitor's address", () => {
  test("goes with a visitor's own calls, and not with the catalogue's", async () => {
    const { connector, requests } = documented()
    const visitor = call({ culture: 'en-AU', country: 'AU', buyerIp: '203.0.113.9' })
    const made = await connector.createCart(
      [{ variantId: DOCUMENTED_CATALOGUE.variant, quantity: 1 }],
      visitor,
    )
    await connector.cart(made.id, visitor)
    await connector.products([{ kind: 'product', handle: 'linen-shirt' }], call())
    await connector.find({ text: 'shirt', first: 5 }, call())
    const sent = requests.map((r) => r.headers.get('shopify-storefront-buyer-ip'))
    expect(sent).toEqual(['203.0.113.9', '203.0.113.9', null, null])
    for (const r of requests) {
      expect(r.headers.get('shopify-storefront-private-token')).toBe(STOREFRONT_TOKEN)
      expect(r.headers.get('x-shopify-access-token')).toBeNull()
    }
  })

  test('the Admin token goes only to the Admin API', async () => {
    const { connector, requests } = documented()
    await connector.search('shirt', { first: 5 }, call())
    expect(requests.every((r) => r.url.includes('/admin/api/2026-10/graphql.json'))).toBe(true)
    expect(requests.every((r) => r.headers.get('x-shopify-access-token') === ADMIN_TOKEN)).toBe(
      true,
    )
    expect(requests.every((r) => r.headers.get('shopify-storefront-private-token') === null)).toBe(
      true,
    )
  })
})

const FEATURED = `import { dataType } from '@crombolo/crombolo/schema'

export const featured = dataType({
  name: 'Featured products',
  editor: 'Crombolo.Commerce.Products',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceProducts',
})
`

const PAGE_TYPE = `import { pageType } from '@crombolo/crombolo/schema'
import { featured } from '../data-types/featured.type.ts'

export const shopPage = pageType({
  name: 'Shop page',
  allowAtRoot: true,
  properties: { featured: { type: featured, name: 'Featured' } },
})
`

const TEMPLATE = `export default async function ShopPage({ model }) {
  const products = (await model.value('featured')) ?? []
  return (
    <html>
      <body>
        <ul>{products.map((p) => <li>{p.title} {p.priceRange.min.amount}</li>)}</ul>
        <script type="application/json" dangerouslySetInnerHTML={{ __html: JSON.stringify(products) }} />
      </body>
    </html>
  )
}
`

describe(`Shopify on a site (${dialectUnderTest})`, () => {
  test('neither token reaches a page or the Delivery API', async () => {
    mkdirSync(join(process.cwd(), 'output'), { recursive: true })
    const root = mkdtempSync(join(process.cwd(), 'output', 'shopify-site-'))
    dirs.push(root)
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/data-types/featured.type.ts': FEATURED,
      'components/content-types/shopPage.type.ts': PAGE_TYPE,
      'components/content-types/shopPage.tsx': TEMPLATE,
    })
    const { connector } = documented()
    const h = await signedInServer({
      eachPublished: true,
      config: {
        schemaDir: join(root, 'schema'),
        componentsDir: join(root, 'components'),
        commerce: connector,
        ...(dialectUnderTest === 'sqlite' ? { sqliteFile: join(root, 'site.sqlite') } : {}),
      },
    })
    open.push(h)
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('shopPage'))
      ?.key as string
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [
        {
          alias: 'featured',
          culture: null,
          segment: null,
          value: [{ id: 'gid://shopify/Product/1', handle: 'linen-shirt' }],
        },
      ],
      variants: [{ culture: null, segment: null, name: 'Shop' }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)

    const page = await (await h.server.fetch(new Request(`${ORIGIN}/`))).text()
    expect(page).toContain('Linen shirt 89.00')
    const delivered = await (
      await h.server.fetch(
        new Request(
          `${ORIGIN}/umbraco/delivery/api/v2/content/item/${key}?expand=properties[featured]`,
        ),
      )
    ).text()
    expect(delivered).toContain('linen-shirt')
    for (const text of [page, delivered]) {
      expect(text).not.toContain(STOREFRONT_TOKEN)
      expect(text).not.toContain(ADMIN_TOKEN)
      expect(text).not.toContain(WEBHOOK_SECRET)
    }
  })
})

describe('what is kept of a recording', () => {
  const token = 'shcat_a-real-customer-token'
  const customer = (token: string) => ({
    api: 'storefront' as const,
    variables: { token, checkout: 'https://real-shop-1a2b.myshopify.com/cart/c/1?key=abc-123' },
    version: SHOPIFY_API_VERSION,
    answer: {
      customer: {
        id: 'gid://shopify/Customer/998877',
        firstName: 'Real',
        lastName: 'Person',
        emailAddress: { emailAddress: 'real.person@example.org' },
        addresses: [{ id: 'gid://shopify/CustomerAddress/55', address1: '1 Real Street' }],
        orders: [{ statusPageUrl: 'https://real-shop-1a2b.myshopify.com/orders/secret' }],
      },
    },
  })
  const cart = {
    api: 'storefront' as const,
    variables: { id: 'gid://shopify/Cart/1?key=abc-123' },
    version: SHOPIFY_API_VERSION,
    answer: {
      checkoutUrl:
        'https://real-shop-1a2b.myshopify.com/cart/c/1?key=abc-123&_s=session-one&_y=visitor-one',
    },
  }

  test('names no customer, store, token, cart key or visitor, and is alike wherever it stood', () => {
    const { files, session } = scrubbed(
      new Map([
        ['CromboloCustomer', [customer(token)]],
        ['CromboloCart', [cart]],
      ]),
      {
        product: 'haar',
        collection: 'single-malts',
        word: 'haar',
        variant: 'gid://shopify/ProductVariant/1',
        inventoryItem: '1',
        shopId: '83420000',
        customerToken: token,
        customerClientId: 'a-real-client',
      },
      'real-shop-1a2b.myshopify.com',
    )
    const all = JSON.stringify([...files, session])
    for (const real of [
      token,
      'real-shop',
      'Real',
      'Person',
      'real.person',
      '998877',
      'abc-123',
      'session-one',
      'visitor-one',
      '83420000',
      'a-real-client',
    ])
      expect(all, real).not.toContain(real)
    expect(session.customerToken).toBe(CUSTOMER_TOKEN)
    expect(all.match(/key=recorded-1/g)).toHaveLength(3)
    expect(all.match(/key=recorded-\d+/g)).toHaveLength(3)
  })
})
