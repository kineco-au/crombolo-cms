/**
 * Story 571: visitors browse and search the shop. The address's filters, sort and
 * cursor; the sample's filters and counts; `listing()` and `search()` in a template,
 * shared when the address chooses nothing and personal when it does; the Delivery
 * routes and the client.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { sampleCommerce } from '@crombolo/commerce-sample'
import type { CommerceCall, CommerceFilter } from '@crombolo/core'
import { ContentTypeRepository } from '@crombolo/data'
import { createDeliveryClient } from '@crombolo/delivery-client'
import { filterParam, listingHref, readListingAddress } from '@crombolo/render'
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

const call = (): CommerceCall => ({
  context: { culture: '' },
  signal: new AbortController().signal,
})

describe('a listing in the address', () => {
  const filters: CommerceFilter[] = [
    { name: 'size', label: 'Size', kind: 'values', values: [] },
    { name: 'sort', label: 'Sort order', kind: 'values', values: [] },
    { name: 'price', label: 'Price', kind: 'range', range: { min: 0, max: 100 } },
  ]

  test('reads values, the sort and the cursor; a filter named as Crombolo names one takes a prefix', () => {
    expect(filterParam('sort')).toBe('filter-sort')
    expect(filterParam('page')).toBe('filter-page')
    expect(filterParam('size')).toBe('size')
    const read = readListingAddress(
      new URLSearchParams(
        'size=250-g&size=1-kg&filter-sort=x&sort=title&after=4&price=10-&other=1',
      ),
      filters,
    )
    expect(read).toEqual({
      choice: { size: ['250-g', '1-kg'], sort: ['x'], price: ['10-'] },
      sort: 'title',
      after: '4',
      chosen: true,
    })
    expect(readListingAddress(new URLSearchParams('other=1&sort=nonsense'), filters)).toEqual({
      choice: {},
      chosen: false,
    })
  })

  test('each change has one address, and any but a page drops the cursor', () => {
    const at = 'http://site.test/coffee?size=250-g&after=4&utm=x'
    expect(listingHref(at, filters, { filter: 'size', value: '1-kg' })).toBe(
      '/coffee?utm=x&size=250-g&size=1-kg',
    )
    expect(listingHref(at, filters, { filter: 'size', value: '250-g' })).toBe('/coffee?utm=x')
    expect(listingHref(at, filters, { filter: 'price', value: '10-50' })).toBe(
      '/coffee?size=250-g&utm=x&price=10-50',
    )
    expect(listingHref(at, filters, { sort: 'newest' })).toBe(
      '/coffee?size=250-g&utm=x&sort=newest',
    )
    expect(listingHref(at, filters, { after: '8' })).toBe('/coffee?size=250-g&after=8&utm=x')
    expect(listingHref(at, filters, { clear: true })).toBe('/coffee?utm=x')
  })
})

describe('the sample shop’s filters', () => {
  test('availability, each option and price, counted; a value chosen keeps its count; an unknown one is ignored', async () => {
    const shop = sampleCommerce()
    const ref = { kind: 'collection' as const, handle: 'coffee' }
    const all = await shop.collection(ref, { first: 100 }, call())
    const filters = all?.products.filters ?? []
    expect(filters.map((f) => f.name)).toEqual(['available', 'size', 'price'])
    const size = filters.find((f) => f.name === 'size')
    const kilo = size?.values?.find((v) => v.value === '1-kg')
    expect(kilo?.label).toBe('1 kg')
    const narrowed = await shop.collection(ref, { first: 100, filters: { size: ['1-kg'] } }, call())
    expect(narrowed?.products.items.length).toBe(kilo?.count as number)
    const cheap = await shop.collection(ref, { first: 100, filters: { price: ['-20'] } }, call())
    expect(cheap?.products.items.every((p) => Number(p.priceRange.min.amount) <= 20)).toBe(true)
    expect(cheap?.products.items.length).toBeLessThan(all?.products.items.length as number)
    const unknown = await shop.collection(
      ref,
      { first: 100, filters: { roast: ['dark'], size: ['nothing'] } },
      call(),
    )
    expect(unknown?.products.items.length).toBe(all?.products.items.length as number)
    const found = await shop.find(
      { text: 'coffee', first: 100, filters: { available: ['in-stock'] } },
      call(),
    )
    expect(found.filters?.map((f) => f.name)).toContain('available')
  })
})

const LISTING_TEMPLATE = `import { site } from '@crombolo/crombolo/server'

export default async function ListingPage() {
  const listing = await site().commerce.listing('coffee', { first: 2 })
  const other = await site().commerce.listing('kitchen', { first: 1 })
  if (!listing) return <main>none</main>
  return (
    <main>
      <ul>{listing.products.map((p) => <li class="product">{p.handle}</li>)}</ul>
      {listing.filters.map((f) => (
        <p class="filter">{f.param}:{(f.values ?? []).map((v) => \`\${v.value}=\${v.count}\${v.chosen ? '*' : ''}\`).join(',')}</p>
      ))}
      <p class="sort">{listing.sort ?? ''}</p>
      <a class="next" href={listing.next ? listing.href({ after: listing.next }) : '#'}>more</a>
      <a class="kilo" href={listing.href({ filter: 'size', value: '1-kg' })}>1 kg</a>
      <p class="other">{other?.products.map((p) => p.handle).join(',')}</p>
    </main>
  )
}
`

const SEARCH_TEMPLATE = `import { site } from '@crombolo/crombolo/server'

export default async function SearchPage() {
  const found = await site().commerce.search()
  return (
    <main>
      <p class="text">{found.text ?? ''}</p>
      <ul>{found.products.map((p) => <li class="product">{p.handle}</li>)}</ul>
      {found.filters.map((f) => <p class="filter">{f.param}</p>)}
    </main>
  )
}
`

const pageType = (
  alias: string,
  root: boolean,
) => `import { pageType } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({ name: '${alias}', allowAtRoot: ${root} })
`

async function listingSite() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'commerce-listing-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/listingPage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'
import { searchPage } from './searchPage.type.ts'

export const listingPage = pageType({
  name: 'listingPage',
  allowAtRoot: true,
  get allowChildren() {
    return [searchPage]
  },
})
`,
    'components/content-types/listingPage.tsx': LISTING_TEMPLATE,
    'components/content-types/searchPage.type.ts': pageType('searchPage', true),
    'components/content-types/searchPage.tsx': SEARCH_TEMPLATE,
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      commerce: sampleCommerce(),
      cache: { tagHeader: 'Surrogate-Key' },
      ...(dialectUnderTest === 'sqlite' ? { sqliteFile: join(root, 'site.sqlite') } : {}),
    },
  })
  open.push(h)
  const publish = async (alias: string, name: string, parent: string | null = null) => {
    const typeKey = (await new ContentTypeRepository(h.server.db).byAlias(alias))?.key as string
    const made = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: parent ? { id: parent } : null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    const key = made.headers.get('umb-generated-resource') as string
    const published = await h.put(`${V1}/document/${key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(published.status).toBe(200)
    return key
  }
  const home = await publish('listingPage', 'Coffee')
  await publish('searchPage', 'Search', home)
  const visit = async (path: string) => {
    const response = await h.server.fetch(new Request(`${ORIGIN}${path}`))
    const html = await response.text()
    const all = (cls: string) =>
      [...html.matchAll(new RegExp(`class="${cls}"[^>]*>([^<]*)<`, 'g'))].map((m) =>
        (m[1] ?? '').replace(/&amp;/g, '&'),
      )
    const href = (cls: string) =>
      new RegExp(`class="${cls}" href="([^"]*)"`).exec(html)?.[1]?.replace(/&amp;/g, '&')
    return {
      response,
      html,
      all,
      href,
      shared: !(response.headers.get('cache-control') ?? '').includes('no-store'),
    }
  }
  return { h, visit }
}

describe(`a listing in a template (${dialectUnderTest})`, () => {
  test('a first page with its filters, shared and purged by its collection; a choice narrows it, privately', async () => {
    const s = await listingSite()
    const coffee = await sampleCommerce().collection(
      { kind: 'collection', handle: 'coffee' },
      { first: 100 },
      call(),
    )
    const kilo = coffee?.products.filters
      ?.find((f) => f.name === 'size')
      ?.values?.find((v) => v.value === '1-kg')

    const first = await s.visit('/')
    expect(first.response.status).toBe(200)
    expect(first.all('product')).toHaveLength(2)
    expect(first.all('filter').map((f) => f.split(':')[0])).toEqual(['available', 'size', 'price'])
    expect(first.all('filter').find((f) => f.startsWith('size:'))).toContain(`1-kg=${kilo?.count}`)
    expect(first.shared).toBe(true)
    expect(first.response.headers.get('surrogate-key')).toContain(
      'commerce-collection:sample:collection:coffee',
    )
    // The second listing on the page shows its first page.
    expect(first.all('other')[0]).toBe('pour-over-dripper')

    const kiloPath = first.href('kilo') as string
    expect(kiloPath).toBe('/?size=1-kg')
    const narrowed = await s.visit(`${kiloPath}`)
    expect(narrowed.shared).toBe(false)
    expect(narrowed.all('filter').find((f) => f.startsWith('size:'))).toContain('1-kg=')
    expect(narrowed.all('filter').find((f) => f.startsWith('size:'))).toContain('*')

    // Every page of the narrowed listing, by its own next address, holds the count.
    const seen: string[] = []
    let path: string | undefined = kiloPath
    while (path && path !== '#') {
      const page = await s.visit(path)
      seen.push(...page.all('product'))
      path = page.href('next')
    }
    expect(seen.length).toBe(kilo?.count as number)
    expect(new Set(seen).size).toBe(seen.length)

    const sorted = await s.visit('/?sort=title')
    expect(sorted.shared).toBe(false)
    expect(sorted.all('sort')[0]).toBe('title')
    const titles = (coffee?.products.items ?? [])
      .filter((p) => p.status === 'active')
      .sort((a, b) => a.title.localeCompare(b.title))
      .map((p) => p.handle)
    expect(sorted.all('product')).toEqual(titles.slice(0, 2))
    expect(sorted.href('next')).toContain('sort=title')

    // A parameter that is not the listing's leaves the page shared.
    expect((await s.visit('/?utm_source=mail')).shared).toBe(true)
  }, 60_000)

  test('search reads its words from the address, with the same filters, privately', async () => {
    const s = await listingSite()
    const empty = await s.visit('/search')
    expect(empty.all('product')).toEqual([])
    const found = await s.visit('/search?q=coffee')
    expect(found.shared).toBe(false)
    expect(found.all('text')[0]).toBe('coffee')
    expect(found.all('product').length).toBeGreaterThan(1)
    expect(found.all('filter')).toContain('available')
    const inStock = await s.visit('/search?q=coffee&available=out-of-stock')
    expect(inStock.all('product').length).toBeLessThan(found.all('product').length)
  }, 60_000)

  test('the Delivery API answers a listing and a search, unkept; the client reads them', async () => {
    const s = await listingSite()
    const api = `${ORIGIN}/umbraco/delivery/api/v2/commerce`
    const listing = await s.h.server.fetch(
      new Request(`${api}/listing?collection=coffee&size=1-kg&first=50`),
    )
    expect(listing.status).toBe(200)
    expect(listing.headers.get('cache-control')).toBe('no-store')
    const body = (await listing.json()) as {
      collection: { handle: string }
      products: Array<{ handle: string }>
      filters: Array<{ name: string; values?: Array<{ value: string; chosen: boolean }> }>
    }
    expect(body.collection.handle).toBe('coffee')
    expect(
      body.filters.find((f) => f.name === 'size')?.values?.find((v) => v.value === '1-kg')?.chosen,
    ).toBe(true)
    expect(
      (await s.h.server.fetch(new Request(`${api}/listing?collection=nothing-by-that-name`)))
        .status,
    ).toBe(404)
    const searched = await s.h.server.fetch(new Request(`${api}/search?q=mug`))
    expect(
      ((await searched.json()) as { products: Array<{ handle: string }> }).products[0]?.handle,
    ).toBe('ceramic-mug')

    const client = createDeliveryClient({
      baseUrl: `${ORIGIN}/`,
      fetch: (url, init) => s.h.server.fetch(new Request(url, init)),
    })
    const read = await client.listing('coffee', { choice: { size: ['1-kg'] }, first: 50 })
    expect(read?.products.map((p) => p.handle)).toEqual(body.products.map((p) => p.handle))
    expect(await client.listing('nothing-by-that-name')).toBeUndefined()
    expect((await client.productSearch('mug'))?.products[0]?.handle).toBe('ceramic-mug')
  }, 60_000)
})
