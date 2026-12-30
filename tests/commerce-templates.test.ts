/**
 * Story 567: a template reads a page's products. A picker's value read as the
 * products it names, typed from the type's file; one call to the shop for a page
 * and its blocks; markets from the culture; the shop's markup made safe; what is
 * not for sale left out; `references()`; the Delivery API both ways; and the
 * kit's `<ProductJsonLd>`.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce } from '@crombolo/commerce-sample'
import {
  type CollectionReference,
  type CollectionWithProducts,
  type CommerceConnector,
  marketOf,
  type PageProps,
  type Product,
  type ProductReference,
} from '@crombolo/crombolo'
import { dataType, pageType } from '@crombolo/crombolo/schema'
import { ContentTypeRepository } from '@crombolo/data'
import { kitFiles } from '../packages/cli/src/support/commerce-kit.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, signedInServer, V1 } from './support/harness.ts'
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

// Checked by the compiler: an unused `@ts-expect-error` fails `bun run check`.
const featured = dataType({
  name: 'Featured',
  editor: 'Crombolo.Commerce.Products',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceProducts',
})
const shelf = dataType({
  name: 'Shelf',
  editor: 'Crombolo.Commerce.Collection',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceCollection',
})
const typedShop = pageType({
  name: 'Shop',
  properties: { featured: { type: featured, name: 'F' }, shelf: { type: shelf, name: 'S' } },
})
export async function TypedShop({ model }: PageProps<typeof typedShop>) {
  const products: Product[] = (await model.value('featured')) ?? []
  const listing: CollectionWithProducts | null = (await model.value('shelf')) ?? null
  const refs: ProductReference[] = model.references('featured')
  const chosen: CollectionReference | null = model.references('shelf')
  // @ts-expect-error: the products are read as the page is drawn, so they are awaited
  const stored: ProductReference[] = model.value('featured')
  // @ts-expect-error: a collection picker holds one reference
  const many: ProductReference[] = model.references('shelf')
  return [products, listing, refs, chosen, stored, many].length
}

const FEATURED = `import { dataType } from '@crombolo/crombolo/schema'

export const featured = dataType({
  name: 'Featured products',
  editor: 'Crombolo.Commerce.Products',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceProducts',
})
`

const SHELF = `import { dataType } from '@crombolo/crombolo/schema'

export const shelf = dataType({
  name: 'Shelf',
  editor: 'Crombolo.Commerce.Collection',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceCollection',
})
`

const PICKS = `import { blockType } from '@crombolo/crombolo/schema'
import { featured } from '../data-types/featured.type.ts'

export const picks = blockType({
  name: 'Picks',
  properties: { products: { type: featured, name: 'Products' } },
})
`

const BLOCKS = `import { dataType } from '@crombolo/crombolo/schema'
import { picks } from '../content-types/picks.type.ts'

export const blocks = dataType({
  name: 'Blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  config: {},
  blocks: [{ element: picks }],
})
`

const PAGE_TYPE = `import { pageType } from '@crombolo/crombolo/schema'
import { blocks } from '../data-types/blocks.type.ts'
import { featured } from '../data-types/featured.type.ts'
import { shelf } from '../data-types/shelf.type.ts'

export const shopPage = pageType({
  name: 'Shop page',
  allowAtRoot: true,
  properties: {
    featured: { type: featured, name: 'Featured' },
    shelf: { type: shelf, name: 'Shelf' },
    blocks: { type: blocks, name: 'Blocks' },
  },
})
`

const TEMPLATE = `import Price from '../shared/Price.tsx'
import ProductJsonLd from '../shared/ProductJsonLd.tsx'

export default async function ShopPage({ model }) {
  const products = (await model.value('featured')) ?? []
  const listing = await model.value('shelf')
  const inBlocks = await Promise.all(
    (model.value('blocks') ?? []).map(async (block) => (await block.content.value('products')) ?? []),
  )
  const [first] = products
  return (
    <html>
      <head>{first ? <ProductJsonLd product={first} url="https://shop.example/mug" /> : null}</head>
      <body>
        <p id="refs">{model.references('featured').length}</p>
        <ul id="page">{products.map((p) => <li>{p.handle} <Price product={p} /></li>)}</ul>
        <ul id="blocks">{inBlocks.flat().map((p) => <li>{p.handle}</li>)}</ul>
        <p id="shelf">{listing ? listing.collection.handle + ' ' + listing.products.items.length : 'none'}</p>
        {first?.descriptionHtml ? <div id="about" dangerouslySetInnerHTML={{ __html: first.descriptionHtml }} /> : null}
      </body>
    </html>
  )
}
`

const ref = (handle: string) => ({ handle, id: `sample:product:${handle}` })

/** The sample shop, counting its product calls, its first product's description replaceable. */
function countedShop(options: { markets?: boolean; description?: string } = {}) {
  const base = sampleCommerce(
    options.markets ? { markets: { NZ: { currency: 'NZD', rate: 1.1 } } } : {},
  )
  const state = { calls: 0, asked: 0 }
  const connector: CommerceConnector = {
    ...base,
    async products(refs, call) {
      state.calls += 1
      state.asked = refs.length
      const found = await base.products(refs, call)
      return options.description
        ? found.map((p, i) => (i === 0 ? { ...p, descriptionHtml: options.description } : p))
        : found
    },
  }
  return { connector, state }
}

async function shopSite(
  shop = countedShop(),
  config: Record<string, unknown> = {},
): Promise<{ h: Harness; state: { calls: number; asked: number }; publish: Publish }> {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'commerce-templates-'))
  dirs.push(root)
  const kit = kitFiles('plain')
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/data-types/featured.type.ts': FEATURED,
    'components/data-types/shelf.type.ts': SHELF,
    'components/data-types/blocks.type.ts': BLOCKS,
    'components/content-types/picks.type.ts': PICKS,
    'components/content-types/shopPage.type.ts': PAGE_TYPE,
    'components/content-types/shopPage.tsx': TEMPLATE,
    'components/shared/Price.tsx': kit.get('components/shared/Price.tsx') as string,
    'components/shared/ProductJsonLd.tsx': kit.get('components/shared/ProductJsonLd.tsx') as string,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      commerce: shop.connector,
      ...(dialectUnderTest === 'sqlite' ? { sqliteFile: join(root, 'site.sqlite') } : {}),
      ...config,
    },
  })
  open.push(h)
  const types = new ContentTypeRepository(h.server.db)
  const typeKey = (await types.byAlias('shopPage'))?.key as string
  const picksKey = (await types.byAlias('picks'))?.key as string
  const publish: Publish = async (values) => {
    const block = (refs: unknown[]) => {
      const key = crypto.randomUUID()
      return {
        key,
        data: {
          key,
          contentTypeKey: picksKey,
          values: [
            {
              alias: 'products',
              editorAlias: 'Crombolo.Commerce.Products',
              culture: null,
              segment: null,
              value: refs,
            },
          ],
        },
      }
    }
    const made = (values.blocks ?? []).map(block)
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [
        { alias: 'featured', culture: null, segment: null, value: values.featured ?? [] },
        ...(values.shelf
          ? [{ alias: 'shelf', culture: null, segment: null, value: values.shelf }]
          : []),
        {
          alias: 'blocks',
          culture: null,
          segment: null,
          value: {
            layout: { 'Umbraco.BlockList': made.map((b) => ({ contentKey: b.key })) },
            contentData: made.map((b) => b.data),
            settingsData: [],
            expose: made.map((b) => ({ contentKey: b.key, culture: null, segment: null })),
          },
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
    return key
  }
  return { h, state: shop.state, publish }
}

type Publish = (values: {
  featured?: unknown[]
  shelf?: unknown
  blocks?: unknown[][]
}) => Promise<string>

const listed = (html: string, id: string) =>
  [
    ...(new RegExp(`<ul id="${id}">([\\s\\S]*?)</ul>`).exec(html)?.[1] ?? '').matchAll(
      /<li>([a-z-]+)/g,
    ),
  ].map((m) => m[1])

describe(`a page's products (${dialectUnderTest})`, () => {
  test('twenty references across a page and its blocks are one call; what is not for sale is left out', async () => {
    const s = await shopSite()
    await s.publish({
      featured: [
        'house-blend-coffee',
        'colombia-coffee',
        'ethiopia-coffee',
        'decaf-coffee',
        'espresso-blend-coffee',
        'cold-brew-coffee',
        'seasonal-blend-coffee',
        'wholesale-coffee',
      ].map(ref),
      shelf: { handle: 'kitchen', id: 'sample:collection:kitchen' },
      blocks: [
        ['pour-over-dripper', 'ceramic-mug', 'glass-carafe', 'burr-grinder', 'long-gone'].map(ref),
        ['gooseneck-kettle', 'tea-towel', 'ceramic-mug', 'house-blend-coffee'].map(ref),
        [ref('also-gone'), { handle: 'decaf-coffee' }, ref('glass-carafe')],
      ],
    })
    const page = await s.h.server.fetch(new Request(`${ORIGIN}/`))
    const html = await page.text()
    expect(page.status).toBe(200)
    expect(s.state.calls).toBe(1)
    // Sixteen products, and decaf named by its handle alone, which is asked for as written.
    expect(s.state.asked).toBe(17)
    expect(listed(html, 'page')).toEqual([
      'house-blend-coffee',
      'colombia-coffee',
      'ethiopia-coffee',
      'decaf-coffee',
      'espresso-blend-coffee',
      'cold-brew-coffee',
    ])
    expect(listed(html, 'blocks')).toEqual([
      'pour-over-dripper',
      'ceramic-mug',
      'glass-carafe',
      'burr-grinder',
      'gooseneck-kettle',
      'tea-towel',
      'ceramic-mug',
      'house-blend-coffee',
      'decaf-coffee',
      'glass-carafe',
    ])
    expect(html).toContain('<p id="refs">8</p>')
    expect(html).toMatch(/<p id="shelf">kitchen \d+<\/p>/)
  })

  test("prices are in the culture's country, or the one the site maps it to", async () => {
    const plain = await shopSite(countedShop({ markets: true }))
    await plain.publish({ featured: [ref('ceramic-mug')] })
    expect(await (await plain.h.server.fetch(new Request(`${ORIGIN}/`))).text()).toContain(
      'A$32.00',
    )

    const mapped = await shopSite(countedShop({ markets: true }), {
      commerceMarkets: { 'en-US': 'NZ' },
    })
    await mapped.publish({ featured: [ref('ceramic-mug')] })
    expect(await (await mapped.h.server.fetch(new Request(`${ORIGIN}/`))).text()).toContain(
      'NZ$35.20',
    )

    expect(marketOf('es-ES')).toBe('ES')
    expect(marketOf('en', { en: 'au' })).toBe('AU')
    expect(marketOf('en-GB', { en: 'AU' })).toBe('AU')
    expect(marketOf('en')).toBeUndefined()
    expect(marketOf(null)).toBeUndefined()
  })

  test("the shop's description cannot carry script into the page", async () => {
    const s = await shopSite(
      countedShop({
        description:
          '<p onclick="steal()">Hand thrown<script>steal()</script><img src=x onerror="steal()"></p>',
      }),
    )
    await s.publish({ featured: [ref('ceramic-mug')] })
    const html = await (await s.h.server.fetch(new Request(`${ORIGIN}/`))).text()
    const about = /<div id="about">([\s\S]*?)<\/div>/.exec(html)?.[1] ?? ''
    expect(about).toContain('Hand thrown')
    expect(about).not.toContain('steal()')
    expect(about).not.toContain('<script')
  })

  test('puts the product in the head as structured data', async () => {
    const s = await shopSite()
    await s.publish({ featured: [ref('ceramic-mug')] })
    const html = await (await s.h.server.fetch(new Request(`${ORIGIN}/`))).text()
    const head = /<head>([\s\S]*?)<\/head>/.exec(html)?.[1] ?? ''
    const json = /<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(head)?.[1]
    const data = JSON.parse(json as string)
    expect(data).toMatchObject({
      '@type': 'Product',
      name: 'Ceramic mug',
      url: 'https://shop.example/mug',
      offers: [
        {
          sku: 'MUG-S',
          price: '32.00',
          priceCurrency: 'AUD',
          availability: 'https://schema.org/InStock',
        },
        { sku: 'MUG-G', availability: 'https://schema.org/OutOfStock' },
      ],
    })
  })
})

describe(`the Delivery API (${dialectUnderTest})`, () => {
  test('answers the references, or the products when expand names the property', async () => {
    const s = await shopSite()
    const key = await s.publish({
      featured: [ref('tea-towel'), ref('seasonal-blend-coffee'), ref('ceramic-mug')],
      shelf: { handle: 'kitchen', id: 'sample:collection:kitchen' },
    })
    const item = (query = '') =>
      s.h.server.fetch(new Request(`${ORIGIN}/umbraco/delivery/api/v2/content/item/${key}${query}`))
    const plain = await item()
    const stored = ((await plain.json()) as { properties: Record<string, unknown> }).properties
    expect(stored.featured).toEqual([
      ref('tea-towel'),
      ref('seasonal-blend-coffee'),
      ref('ceramic-mug'),
    ])
    expect(stored.shelf).toEqual({ handle: 'kitchen', id: 'sample:collection:kitchen' })
    expect(plain.headers.get('cache-control') ?? '').not.toContain('no-store')

    const expanded = await item('?expand=properties[featured,shelf]')
    const read = ((await expanded.json()) as { properties: Record<string, unknown> }).properties
    expect((read.featured as Product[]).map((p) => p.handle)).toEqual(['tea-towel', 'ceramic-mug'])
    expect((read.featured as Product[])[1]?.priceRange.min).toEqual({
      amount: '32.00',
      currency: 'AUD',
    })
    expect((read.shelf as CollectionWithProducts).collection.handle).toBe('kitchen')
    expect(expanded.headers.get('cache-control')).toBe('no-store')
  })
})
