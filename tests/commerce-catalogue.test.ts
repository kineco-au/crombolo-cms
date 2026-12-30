/**
 * Story 570: every product has a page. Under a published Product catalogue a handle the
 * shop offers renders the catalogue's product template, a page marked with its product
 * takes that address, the sitemap becomes an index of pages and products, and a renamed
 * product or a moved catalogue is redirected. Against the sample shop, on both dialects.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce } from '@crombolo/commerce-sample'
import {
  type CommerceConnector,
  type CommerceRef,
  PRODUCT_CATALOGUE_TYPE_KEY,
} from '@crombolo/core'
import { CommerceHandleRepository, ContentTypeRepository, RedirectRepository } from '@crombolo/data'
import { PRODUCTS_PER_SITEMAP } from '@crombolo/server'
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

const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/data-types/ownProduct.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const ownProduct = dataType({
  name: 'Its product',
  editor: 'Crombolo.Commerce.Products',
  editorUi: 'Crombolo.PropertyEditorUi.CommerceProducts',
  config: { max: 1, ownsAddress: true },
})
`,
  'components/content-types/productPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'
import { ownProduct } from '../data-types/ownProduct.type.ts'

export const productPage = pageType({
  name: 'Product page',
  allowAtRoot: true,
  properties: { product: { type: ownProduct, name: 'Product' } },
})
`,
  'components/content-types/productPage.tsx': `export default async function ProductPage({ model }) {
  const [product] = (await model.value('product')) ?? []
  return <main><h1 class="own">{model.name}: {product?.title}</h1></main>
}
`,
  'components/content-types/productCatalogue.tsx': `export default function Catalogue({ model }) {
  return <main><h1 class="catalogue">{model.name}</h1></main>
}
`,
  'components/content-types/productCatalogue/product.tsx': `import { site } from '@crombolo/crombolo/server'

export default async function Product({ model, product }) {
  const url = await site().commerce.productUrl(product)
  return <main><h1 class="product">{product.title}</h1><p class="in">{model.name}</p><a class="canonical" href={url}>{url}</a></main>
}
`,
}

/** The sample shop, where a product's handle can be renamed. */
function renamingShop() {
  const base = sampleCommerce()
  const renamed = new Map<string, string>()
  const outward = (handle: string) => renamed.get(handle) ?? handle
  const inward = (handle: string) =>
    [...renamed.entries()].find(([, to]) => to === handle)?.[0] ?? handle
  const back = (ref: CommerceRef): CommerceRef =>
    ref.handle ? { ...ref, handle: inward(ref.handle) } : ref
  const connector: CommerceConnector = {
    ...base,
    async handles(kind, paging, call) {
      const page = await base.handles(kind, paging, call)
      return {
        ...page,
        items: page.items.map((item) => ({ ...item, handle: outward(item.handle) })),
      }
    },
    async items(refs, call) {
      return (await base.items(refs.map(back), call)).map((item) => ({
        ...item,
        handle: outward(item.handle),
      }))
    },
    async products(refs, call) {
      return (await base.products(refs.map(back), call)).map((p) => ({
        ...p,
        handle: outward(p.handle),
      }))
    },
  }
  return { connector, rename: (from: string, to: string) => renamed.set(from, to) }
}

async function catalogueSite() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'commerce-catalogue-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const shop = renamingShop()
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      commerce: shop.connector,
      ...(dialectUnderTest === 'sqlite' ? { sqliteFile: join(root, 'site.sqlite') } : {}),
    },
  })
  open.push(h)
  const index = h.server.commerceHandles
  if (!index) throw new Error('no handle index')
  const publish = async (
    typeKey: string,
    name: string,
    parent: string | null = null,
    values: unknown[] = [],
  ) => {
    const made = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: parent ? { id: parent } : null,
      values,
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status, await published.clone().text()).toBe(200)
    return key
  }
  const rename = async (key: string, name: string) => {
    const done = await h.put(`${V1}/document/${key}/update-and-publish`, {
      values: [],
      variants: [{ culture: null, segment: null, name }],
      culturesToPublish: [null],
    })
    expect(done.status, await done.clone().text()).toBe(200)
  }
  const visit = async (path: string) => {
    await h.server.cache.fresh()
    return h.server.fetch(new Request(`${ORIGIN}${path}`, { redirect: 'manual' }))
  }
  const text = async (path: string) => {
    const response = await visit(path)
    return {
      status: response.status,
      html: await response.text(),
      location: response.headers.get('location'),
    }
  }
  // The first page at the root answers at /, so the catalogues go beneath a home page.
  const pageType = (await new ContentTypeRepository(h.server.db).byAlias('productPage'))
    ?.key as string
  const home = await publish(pageType, 'Home')
  const catalogue = (name: string) => publish(PRODUCT_CATALOGUE_TYPE_KEY, name, home)
  return { h, shop, index, publish, rename, visit, text, catalogue, pageType }
}

const first = (html: string, cls: string) =>
  new RegExp(`class="${cls}"[^>]*>([^<]*)<`).exec(html)?.[1]

describe(`a page for every product (${dialectUnderTest})`, () => {
  test('under a catalogue, an offered handle renders the product template, and anything else is not found', async () => {
    const s = await catalogueSite()
    expect(await s.index.readAll()).toMatchObject({ removed: 0 })
    await s.catalogue('Shop')
    await s.catalogue('Outlet')

    const shop = await s.text('/shop')
    expect([shop.status, first(shop.html, 'catalogue')]).toEqual([200, 'Shop'])
    const mug = await s.text('/shop/ceramic-mug')
    expect(mug.status).toBe(200)
    expect([first(mug.html, 'product'), first(mug.html, 'in')]).toEqual(['Ceramic mug', 'Shop'])
    expect(first(mug.html, 'canonical')).toBe('/shop/ceramic-mug')
    // A second catalogue answers too, with the first one's address as canonical.
    const outlet = await s.text('/outlet/ceramic-mug')
    expect([outlet.status, first(outlet.html, 'canonical')]).toEqual([200, '/shop/ceramic-mug'])

    expect((await s.visit('/shop/no-such-thing')).status).toBe(404)
    // A draft the storefront does not offer has no address.
    expect((await s.visit('/shop/wholesale-coffee')).status).toBe(404)
    expect((await s.visit('/shop/ceramic-mug/more')).status).toBe(404)
  }, 60_000)

  test("a page marked with its product takes that product's address", async () => {
    const s = await catalogueSite()
    await s.index.readAll()
    const catalogue = await s.catalogue('Shop')
    await s.publish(s.pageType, 'Our mug', catalogue, [
      {
        alias: 'product',
        culture: null,
        segment: null,
        value: [{ handle: 'ceramic-mug', id: 'sample:product:ceramic-mug' }],
      },
    ])
    const own = await s.text('/shop/ceramic-mug')
    expect([own.status, first(own.html, 'own')]).toEqual([200, 'Our mug: Ceramic mug'])
    expect((await s.visit('/shop/our-mug')).status).toBe(404)
    // The rest still render the catalogue's template.
    expect(first((await s.text('/shop/glass-carafe')).html, 'product')).toBe('Glass carafe')
  }, 60_000)

  test('the sitemap becomes an index of pages and products, ten thousand products a file', async () => {
    const s = await catalogueSite()
    await s.index.readAll()
    const offered = await new CommerceHandleRepository(s.h.server.db).count('product')
    expect(offered).toBeGreaterThan(5)
    // Without a catalogue the sitemap is as it was.
    expect((await s.text('/sitemap.xml')).html).toContain('<urlset')
    await s.catalogue('Shop')

    const index = (await s.text('/sitemap.xml')).html
    expect(index).toContain('<sitemapindex')
    expect(index).toContain(`${ORIGIN}/sitemap-pages.xml`)
    expect(index).toContain(`${ORIGIN}/sitemap-products-1.xml`)
    expect(index).not.toContain('sitemap-products-2.xml')
    expect((await s.text('/sitemap-pages.xml')).html).toContain('/shop</loc>')
    const products = (await s.text('/sitemap-products-1.xml')).html
    expect(products.match(/<url>/g)?.length).toBe(offered)
    expect(products).toContain('/shop/ceramic-mug</loc>')
    expect(products).not.toContain('wholesale-coffee')
    expect((await s.visit('/sitemap-products-2.xml')).status).toBe(404)

    // Past ten thousand, a second file, read a page at a time.
    await new CommerceHandleRepository(s.h.server.db).put(
      Array.from({ length: PRODUCTS_PER_SITEMAP }, (_, i) => ({
        kind: 'product' as const,
        id: `many:${i}`,
        handle: `many-${String(i).padStart(5, '0')}`,
      })),
    )
    expect((await s.text('/sitemap.xml')).html).toContain('sitemap-products-2.xml')
    const second = (await s.text('/sitemap-products-2.xml')).html
    expect(second.match(/<url>/g)?.length).toBe(offered)
  }, 180_000)

  test('a page given another product redirects from the address of the one it had (945)', async () => {
    const s = await catalogueSite()
    await s.index.readAll()
    const holding = (handle: string) => [
      {
        alias: 'product',
        culture: null,
        segment: null,
        value: [{ handle, id: `sample:product:${handle}` }],
      },
    ]
    const catalogue = await s.catalogue('Shop')
    const key = await s.publish(s.pageType, 'Ours', catalogue, holding('ceramic-mug'))
    const done = await s.h.put(`${V1}/document/${key}/update-and-publish`, {
      values: holding('glass-carafe'),
      variants: [{ culture: null, segment: null, name: 'Ours' }],
      culturesToPublish: [null],
    })
    expect(done.status, await done.clone().text()).toBe(200)
    const rules = await new RedirectRepository(s.h.server.db).all()
    expect([...new Set(rules.map((rule) => rule.pattern))]).toEqual(['/shop/ceramic-mug'])
  }, 60_000)

  test('a renamed product and a moved catalogue are redirected', async () => {
    const s = await catalogueSite()
    await s.index.readAll()
    const catalogue = await s.catalogue('Shop')

    s.shop.rename('ceramic-mug', 'big-mug')
    await s.index.noticed([{ kind: 'product', id: 'sample:product:ceramic-mug' }])
    expect(await s.text('/shop/ceramic-mug')).toMatchObject({
      status: 301,
      location: '/shop/big-mug',
    })
    expect(first((await s.text('/shop/big-mug')).html, 'product')).toBe('Ceramic mug')

    await s.rename(catalogue, 'Store')
    expect(await s.text('/shop/glass-carafe')).toMatchObject({
      status: 301,
      location: '/store/glass-carafe',
    })
    expect(first((await s.text('/store/glass-carafe')).html, 'product')).toBe('Glass carafe')
  }, 60_000)

  test("a protected catalogue's products are protected with it", async () => {
    const s = await catalogueSite()
    await s.index.readAll()
    const catalogue = await s.catalogue('Shop')
    const login = await s.catalogue('Sign in')
    const group = await s.h.post(`${V1}/member-group`, { name: 'Wholesale' })
    expect(group.status).toBe(201)
    const guarded = await s.h.post(`${V1}/document/${catalogue}/public-access`, {
      memberUserNames: [],
      memberGroupNames: ['Wholesale'],
      loginDocument: { id: login },
      errorDocument: { id: login },
    })
    expect(guarded.status).toBe(201)
    const mug = await s.text('/shop/ceramic-mug')
    expect(first(mug.html, 'product')).toBeUndefined()
    expect(first(mug.html, 'catalogue')).toBe('Sign in')
  }, 60_000)

  test('a product the shop stops offering loses its address', async () => {
    const s = await catalogueSite()
    await s.index.readAll()
    await s.catalogue('Shop')
    expect((await s.visit('/shop/tea-towel')).status).toBe(200)
    const handles = new CommerceHandleRepository(s.h.server.db)
    await handles.remove('product', ['sample:product:tea-towel'])
    expect((await s.visit('/shop/tea-towel')).status).toBe(404)
    // The daily read puts back what the shop offers.
    await s.index.readAll()
    expect((await s.visit('/shop/tea-towel')).status).toBe(200)
  }, 60_000)
})
