/**
 * Story 578: a catalogue written into a shop. What a catalogue file must hold; the
 * sample's `stock` (added, unchanged, updated, stock set only on a new variant unless
 * reset, a dry run changing nothing); the conformance check; Shopify's writer against
 * the documented store, with the write token alone, read back through the Storefront
 * API; and `crombolo commerce stock`.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce } from '@crombolo/commerce-sample'
import {
  type Catalogue,
  type CatalogueProduct,
  type CommerceCall,
  catalogueProblems,
  commerceConnectorConformance,
  defineCatalogue,
} from '@crombolo/core'
import { SHOPIFY_API_VERSION, shopify } from '@crombolo/shopify'
import { cli, type LocalSite, localSite } from './support/local-site.ts'
import { documentedStore } from './support/shopify-documented.ts'
import { ADMIN_TOKEN, STOREFRONT_TOKEN, WEBHOOK_SECRET } from './support/shopify-replay.ts'

const WRITE_TOKEN = 'shpat_write_only_for_stocking'
const MUTATIONS = new Set([
  'CromboloStockCollectionCreate',
  'CromboloStockCollectionUpdate',
  'CromboloStockCollectionAdd',
  'CromboloStockProductSet',
  'CromboloStockPublish',
  'CromboloStockInventory',
  'CromboloStockUpload',
])
const signal = () => new AbortController().signal
const call = (): CommerceCall => ({ context: { culture: '' }, signal: signal() })

const CATALOGUE = defineCatalogue({
  collections: [
    { handle: 'whisky', title: 'Whisky', description: 'Every bottling.' },
    { handle: 'glassware', title: 'Glassware', description: 'To drink it from.' },
  ],
  products: [
    {
      handle: 'harbour-malt',
      title: 'Harbour Malt',
      description: 'Salt & smoke.',
      collection: 'whisky',
      tags: ['peated'],
      option: 'Size',
      image: 'media/harbour-malt.jpg',
      variants: [
        { title: '700 ml', sku: 'HM-700', price: 89, stock: 12 },
        { title: '200 ml', sku: 'HM-200', price: 34, stock: 0 },
      ],
    },
    {
      handle: 'nosing-glass',
      title: 'Nosing glass',
      description: 'Tulip-shaped.',
      collection: 'glassware',
      variants: [{ title: 'Default', sku: 'GLASS-1', price: 18 }],
    },
  ],
})

const priced = (catalogue: Catalogue, sku: string, price: number): Catalogue => ({
  ...catalogue,
  products: catalogue.products.map((p) => ({
    ...p,
    variants: p.variants.map((v) => (v.sku === sku ? { ...v, price } : v)),
  })),
})
const stocked = (catalogue: Catalogue, sku: string, stock: number): Catalogue => ({
  ...catalogue,
  products: catalogue.products.map((p) => ({
    ...p,
    variants: p.variants.map((v) => (v.sku === sku ? { ...v, stock } : v)),
  })),
})

describe('a catalogue file', () => {
  test('a good one has no problems; each mistake is named by its product', () => {
    expect(catalogueProblems(CATALOGUE)).toEqual([])
    expect(catalogueProblems(null)).toEqual(['it is not a catalogue'])
    expect(catalogueProblems({ collections: [] })).toEqual(['it has no products list'])
    const bad = {
      collections: [{ handle: 'whisky', title: 'Whisky', description: '' }],
      products: [
        {
          handle: 'Bad Handle',
          title: 'x',
          description: '',
          collection: 'whisky',
          variants: [{ title: 'a', sku: 'S', price: 1 }],
        },
        {
          handle: 'two',
          title: 'Two',
          description: '',
          collection: 'nowhere',
          variants: [
            { title: 'a', sku: 'S', price: -1, stock: 1.5 },
            { title: 'a', sku: 'T', price: 2 },
          ],
        },
      ],
    }
    expect(catalogueProblems(bad)).toEqual([
      'product "Bad Handle": its handle is not lower-case words joined by hyphens',
      'product "two" is in "nowhere", which is not a collection here',
      'product "two" has several variants and no option naming what they differ by',
      'product "two": SKU "S" is used twice',
      'product "two": "S" has no price',
      'product "two": "S" has a stock that is not a whole number',
      'product "two": two variants are "a"',
    ])
  })
})

describe('the sample, stocked', () => {
  test('adds, then changes nothing; a price changed is an update; stock is set only on a new variant', async () => {
    const shop = sampleCommerce()
    const stock = shop.stock as NonNullable<typeof shop.stock>
    const first = await stock(CATALOGUE, {}, { signal: signal() })
    expect(first.collections).toEqual([
      { handle: 'whisky', outcome: 'created' },
      { handle: 'glassware', outcome: 'created' },
    ])
    expect(first.products.map((p) => [p.handle, p.outcome])).toEqual([
      ['harbour-malt', 'created'],
      ['nosing-glass', 'created'],
    ])
    expect(first.products[0]?.variants).toEqual([
      { sku: 'HM-700', stock: 'set', file: 12 },
      { sku: 'HM-200', stock: 'set', file: 0 },
    ])
    expect(first.untouched.length).toBeGreaterThan(0)

    const [malt] = await shop.products([{ kind: 'product', handle: 'harbour-malt' }], call())
    expect(malt?.title).toBe('Harbour Malt')
    expect(malt?.variants.map((v) => [v.sku, v.available])).toEqual([
      ['HM-700', true],
      ['HM-200', false],
    ])

    const again = await stock(CATALOGUE, {}, { signal: signal() })
    expect(again.products.every((p) => p.outcome === 'unchanged')).toBe(true)

    const changed = await stock(
      priced(stocked(CATALOGUE, 'HM-700', 3), 'HM-700', 95),
      {},
      {
        signal: signal(),
      },
    )
    expect(changed.products[0]).toMatchObject({ outcome: 'updated', changed: ['price'] })
    expect(changed.products[0]?.variants[0]).toEqual({
      sku: 'HM-700',
      stock: 'differs',
      file: 3,
      shop: 12,
    })

    const reset = await stock(
      stocked(CATALOGUE, 'HM-700', 0),
      { resetStock: true },
      {
        signal: signal(),
      },
    )
    expect(reset.products[0]?.variants[0]).toEqual({ sku: 'HM-700', stock: 'set', file: 0 })
    const [soldOut] = await shop.products([{ kind: 'product', handle: 'harbour-malt' }], call())
    expect(soldOut?.available).toBe(false)
  })

  test('a picture it shows is kept when the file names none, or a file on disk', async () => {
    const [malt, glass] = CATALOGUE.products as [CatalogueProduct, CatalogueProduct]
    const shown = { ...CATALOGUE, products: [malt, glass].map((p) => ({ ...p, image: '/a.jpg' })) }
    const shop = sampleCommerce({ catalogue: shown })
    const report = await shop.stock?.(priced(CATALOGUE, 'HM-700', 95), {}, { signal: signal() })
    expect(report?.products.map((p) => p.changed)).toEqual([['price'], []])
    const pictures = async () =>
      (
        await shop.products(
          [malt, glass].map(({ handle }) => ({ kind: 'product' as const, handle })),
          call(),
        )
      ).map((p) => p.images[0]?.url)
    expect(await pictures()).toEqual(['/a.jpg', '/a.jpg'])
    const moved = { ...CATALOGUE, products: [{ ...malt, image: '/b.jpg' }, glass] }
    const again = await shop.stock?.(moved, {}, { signal: signal() })
    expect(again?.products[0]?.changed).toContain('image')
    expect(await pictures()).toEqual(['/b.jpg', '/a.jpg'])
  })

  test('a dry run says what it would do and changes nothing', async () => {
    const shop = sampleCommerce()
    const report = await shop.stock?.(CATALOGUE, { dryRun: true }, { signal: signal() })
    expect(report?.products.map((p) => p.outcome)).toEqual(['created', 'created'])
    expect(await shop.products([{ kind: 'product', handle: 'harbour-malt' }], call())).toEqual([])
  })

  test('a catalogue with problems is refused, naming them', async () => {
    const shop = sampleCommerce()
    const bad = { ...CATALOGUE, products: [{ ...CATALOGUE.products[1], collection: 'none' }] }
    await expect(shop.stock?.(bad as Catalogue, {}, { signal: signal() })).rejects.toThrow(
      /"nosing-glass" is in "none"/,
    )
  })

  test('passes the stock conformance check', async () => {
    const report = await commerceConnectorConformance({
      connector: sampleCommerce(),
      product: 'house-blend-coffee',
      collection: 'coffee',
      word: 'coffee',
      stock: CATALOGUE,
    })
    const check = report.checks.find((c) => c.name.startsWith('stock:'))
    expect(check?.ok, check?.detail).toBe(true)
  })
})

/** Shopify over the documented store, the catalogue's image file beside it. */
function documentedShop() {
  const store = documentedStore(SHOPIFY_API_VERSION)
  const connector = shopify({
    store: 'documented-shop',
    storefrontToken: STOREFRONT_TOKEN,
    adminToken: ADMIN_TOKEN,
    webhookSecret: WEBHOOK_SECRET,
    fetch: store.fetch,
  })
  return { store, connector }
}

const dirs: string[] = []
const sites: LocalSite[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
  while (sites.length > 0) rmSync(sites.pop()?.dir as string, { recursive: true, force: true })
})

function imageDir() {
  const site = localSite('commerce-stock-images')
  sites.push(site)
  writeFileSync(join(site.dir, 'media', 'harbour-malt.jpg'), new Uint8Array([0xff, 0xd8, 0xff]))
  return site.dir
}

describe('Shopify, stocked (documented store)', () => {
  test('refuses with no write token, and never writes with the site’s', async () => {
    const { store, connector } = documentedShop()
    await expect(connector.stock?.(CATALOGUE, {}, { signal: signal() })).rejects.toThrow(
      /SHOPIFY_ADMIN_WRITE_TOKEN/,
    )
    expect(store.writes).toEqual([])
  })

  test('writes the catalogue with the write token, reads it back, and changes nothing the second time', async () => {
    const { store, connector } = documentedShop()
    const baseDir = imageDir()
    const options = { token: WRITE_TOKEN, baseDir }
    const first = await connector.stock?.(CATALOGUE, options, { signal: signal() })
    expect(first?.collections.map((c) => c.outcome)).toEqual(['created', 'created'])
    expect(first?.products.map((p) => [p.handle, p.outcome, p.image])).toEqual([
      ['harbour-malt', 'created', 'uploaded'],
      ['nosing-glass', 'created', undefined],
    ])
    expect(first?.untouched.map((p) => p.handle)).toContain('linen-shirt')
    expect(first?.shop).toBe('documented-shop.myshopify.com')
    expect(first?.inMemory).toBeUndefined()
    expect(store.writes.length).toBeGreaterThan(0)
    expect(store.writes.every((w) => w.token === WRITE_TOKEN)).toBe(true)
    expect(store.uploads).toEqual(['tmp/harbour-malt.jpg'])
    expect(store.writes.filter((w) => w.operation === 'CromboloStockInventory')).toHaveLength(0)

    const [malt] = await connector.products([{ kind: 'product', handle: 'harbour-malt' }], call())
    expect(malt?.title).toBe('Harbour Malt')
    expect(malt?.description).toBe('Salt & smoke.')
    expect(malt?.variants.map((v) => [v.sku, v.price.amount, v.available])).toEqual([
      ['HM-700', '89.00', true],
      ['HM-200', '34.00', false],
    ])
    expect(malt?.images[0]?.url).toEndWith('/harbour-malt.jpg')

    const before = store.writes.length
    const again = await connector.stock?.(CATALOGUE, options, { signal: signal() })
    expect(again?.products.map((p) => [p.outcome, p.changed, p.image])).toEqual([
      ['unchanged', [], 'kept'],
      ['unchanged', [], undefined],
    ])
    expect(store.writes.slice(before).filter((w) => MUTATIONS.has(w.operation))).toEqual([])
    expect(store.uploads).toHaveLength(1)
  })

  test('writes with a token asked for with the writing app, not the site’s', async () => {
    const store = documentedStore(SHOPIFY_API_VERSION)
    const asked: Array<string | null> = []
    const connector = shopify({
      store: 'documented-shop',
      storefrontToken: STOREFRONT_TOKEN,
      app: { clientId: 'site', clientSecret: 'site-secret' },
      fetch: (async (input: string | URL | Request, init?: RequestInit) => {
        if (!String(input).includes('/admin/oauth/')) return store.fetch(input, init)
        const id = new URLSearchParams(String(init?.body)).get('client_id')
        asked.push(id)
        return Response.json({ access_token: `token-of-${id}`, expires_in: 86399 })
      }) as typeof fetch,
    })
    const app = { clientId: 'stocking', clientSecret: 'stocking-secret' }
    await connector.stock?.(CATALOGUE, { app, baseDir: imageDir() }, { signal: signal() })
    expect(asked).toEqual(['stocking'])
    expect(store.writes.length).toBeGreaterThan(0)
    expect(store.writes.every((w) => w.token === 'token-of-stocking')).toBe(true)
  })

  test('a run stopped partway leaves no product without its stock', async () => {
    const store = documentedStore(SHOPIFY_API_VERSION)
    let stopped = false
    const connector = shopify({
      store: 'documented-shop',
      storefrontToken: STOREFRONT_TOKEN,
      adminToken: ADMIN_TOKEN,
      webhookSecret: WEBHOOK_SECRET,
      fetch: (async (input: string | URL | Request, init?: RequestInit) => {
        const answer = await store.fetch(input, init)
        if (stopped || !String(init?.body).includes('CromboloStockProductSet')) return answer
        stopped = true
        throw new Error('the line dropped')
      }) as typeof fetch,
    })
    const options = { token: WRITE_TOKEN, baseDir: imageDir() }
    await expect(connector.stock?.(CATALOGUE, options, { signal: signal() })).rejects.toThrow(
      'the line dropped',
    )
    const again = await connector.stock?.(CATALOGUE, options, { signal: signal() })
    expect(again?.products[0]?.variants[0]).toEqual({ sku: 'HM-700', stock: 'kept', shop: 12 })
  })

  test('a changed price updates; stock the shop holds is kept unless reset', async () => {
    const { store, connector } = documentedShop()
    const options = { token: WRITE_TOKEN, baseDir: imageDir() }
    await connector.stock?.(CATALOGUE, options, { signal: signal() })
    const changed = await connector.stock?.(
      priced(stocked(CATALOGUE, 'HM-700', 4), 'HM-700', 95),
      options,
      { signal: signal() },
    )
    expect(changed?.products[0]).toMatchObject({ outcome: 'updated', changed: ['price'] })
    expect(changed?.products[0]?.variants[0]).toEqual({
      sku: 'HM-700',
      stock: 'differs',
      file: 4,
      shop: 12,
    })
    const inventory = () =>
      store.writes.filter((w) => w.operation === 'CromboloStockInventory').length
    expect(inventory()).toBe(0)
    await connector.stock?.(
      stocked(CATALOGUE, 'HM-700', 4),
      { ...options, resetStock: true },
      {
        signal: signal(),
      },
    )
    expect(inventory()).toBe(1)
  })

  test('a token missing a scope is refused, naming it, before anything is written', async () => {
    const store = documentedStore(SHOPIFY_API_VERSION)
    const fetch = (async (input: string | URL | Request, init?: RequestInit) =>
      String(init?.body).includes('CromboloStockScopes')
        ? Response.json({
            data: {
              currentAppInstallation: { accessScopes: [{ handle: 'write_products' }] },
            },
          })
        : store.fetch(input, init)) as typeof globalThis.fetch
    const connector = shopify({
      store: 'documented-shop',
      storefrontToken: STOREFRONT_TOKEN,
      adminToken: ADMIN_TOKEN,
      webhookSecret: WEBHOOK_SECRET,
      fetch,
    })
    await expect(
      connector.stock?.(CATALOGUE, { token: WRITE_TOKEN }, { signal: signal() }),
    ).rejects.toThrow('the token is missing the scopes write_inventory, write_publications')
    expect(store.writes.filter((w) => MUTATIONS.has(w.operation))).toEqual([])
  })

  test('a dry run reads and writes nothing', async () => {
    const { store, connector } = documentedShop()
    const report = await connector.stock?.(
      CATALOGUE,
      { token: WRITE_TOKEN, dryRun: true, baseDir: imageDir() },
      { signal: signal() },
    )
    expect(report?.products.map((p) => p.outcome)).toEqual(['created', 'created'])
    expect(store.writes.filter((w) => MUTATIONS.has(w.operation))).toEqual([])
    expect(store.uploads).toEqual([])
  })

  test('passes the stock conformance check', async () => {
    const { connector } = documentedShop()
    const writing = {
      ...connector,
      stock: (c: Catalogue, o: object, s: { signal: AbortSignal }) =>
        connector.stock?.(c, { ...o, token: WRITE_TOKEN, baseDir: imageDir() }, s),
    }
    const report = await commerceConnectorConformance({
      connector: writing as typeof connector,
      product: 'linen-shirt',
      collection: 'summer',
      word: 'shirt',
      stock: CATALOGUE,
    })
    const check = report.checks.find((c) => c.name.startsWith('stock:'))
    expect(check?.ok, check?.detail).toBe(true)
  })
})

const CATALOGUE_FILE = `import { defineCatalogue } from '@crombolo/crombolo'

export default defineCatalogue(${JSON.stringify({ ...CATALOGUE, products: CATALOGUE.products.map(({ image: _, ...p }) => p) })})
`

describe('crombolo commerce stock', () => {
  const site = (config: string) => {
    const s = localSite('commerce-stock')
    sites.push(s)
    writeFileSync(join(s.dir, 'crombolo.config.ts'), config)
    writeFileSync(join(s.dir, 'catalogue.ts'), CATALOGUE_FILE)
    return s
  }
  const SAMPLE = `import { sampleCommerce } from '@crombolo/commerce-sample'\nexport default { commerce: sampleCommerce() }\n`

  test('says what it adds, and reports as JSON', () => {
    const s = site(SAMPLE)
    const run = cli(s, ['commerce', 'stock', 'catalogue.ts'])
    expect(run.code, run.err).toBe(0)
    expect(run.out).toContain('created    collection whisky')
    expect(run.out).toContain('created    Harbour Malt')
    expect(run.out).toContain('HM-700: stock set to 12')
    expect(run.out).toContain('2 products: 2 created, 0 updated, 0 unchanged.')
    expect(run.out.split('\n')[0]).toBe(
      'Sample, held in memory: nothing is kept once this command ends.',
    )
    const json = cli(s, ['commerce', 'stock', 'catalogue.ts', '--dry-run', '-o', 'json'])
    expect(json.code, json.err).toBe(0)
    expect(
      (JSON.parse(json.out) as { products: Array<{ outcome: string }> }).products.map(
        (p) => p.outcome,
      ),
    ).toEqual(['created', 'created'])
    expect((JSON.parse(json.out) as { inMemory?: boolean }).inMemory).toBe(true)
  })

  test('names the store it wrote to', () => {
    const s = site(
      `import { sampleCommerce } from '@crombolo/commerce-sample'
export default {
  commerce: {
    ...sampleCommerce(),
    name: 'Shopify',
    stock: async () => ({ shop: 'my-shop.myshopify.com', products: [], collections: [], untouched: [] }),
  },
}
`,
    )
    const run = cli(s, ['commerce', 'stock', 'catalogue.ts'])
    expect(run.code, run.err).toBe(0)
    expect(run.out.split('\n')[0]).toBe('Shopify my-shop.myshopify.com:')
    expect(run.out).not.toContain('held in memory')
  })

  test('refuses half an app to write with, and an app beside a token', () => {
    const s = site(SAMPLE)
    const stock = ['commerce', 'stock', 'catalogue.ts']
    const half = cli(s, [...stock, '--client-id', 'i'])
    expect(half.code).not.toBe(0)
    expect(half.err).toContain('The app to write with needs its secret too.')
    const both = cli(s, [...stock, '--client-id', 'i', '--client-secret', 's', '--token', 't'])
    expect(both.code).not.toBe(0)
    expect(both.err).toContain('not both')
  })

  test('refuses a file that is not a catalogue, one that is not there, and a site with no shop', () => {
    const s = site(SAMPLE)
    writeFileSync(
      join(s.dir, 'bad.ts'),
      'export default { collections: [], products: [{ handle: "x" }] }\n',
    )
    const bad = cli(s, ['commerce', 'stock', 'bad.ts'])
    expect(bad.code).not.toBe(0)
    expect(bad.err).toContain('bad.ts is not a catalogue')
    expect(bad.err).toContain('product "x" has no title')
    const missing = cli(s, ['commerce', 'stock', 'nowhere.ts'])
    expect(missing.code).not.toBe(0)
    expect(missing.err).toContain('There is no file nowhere.ts.')
    const unstocked = site(
      `import { sampleCommerce } from '@crombolo/commerce-sample'\nconst { stock: _, ...shop } = sampleCommerce()\nexport default { commerce: shop }\n`,
    )
    const cannot = cli(unstocked, ['commerce', 'stock', 'catalogue.ts'])
    expect(cannot.code).not.toBe(0)
    expect(cannot.err).toContain('Sample cannot be stocked from a file.')
    const none = site('export default {}\n')
    const refused = cli(none, ['commerce', 'stock', 'catalogue.ts'])
    expect(refused.code).not.toBe(0)
    expect(refused.err).toContain('This site names no shop.')
  })
})
