import type { ApiListing, ApiProduct } from '@crombolo/next-integration'
import Link from 'next/link'
import { Suspense } from 'react'
import { hrefOf, type Page } from '@/lib/content'
import { crombolo } from '@/lib/crombolo'
import { Eyebrow } from './section-intro'
import { ProductCard } from './shop'

type Query = Promise<Record<string, string | string[] | undefined>>

/** The bottling pages by the product each sells, so a whisky links to its page. */
export async function bottlingHrefs(): Promise<Map<string, string>> {
  const found = await crombolo.content({ filter: 'contentType:expression', take: 100 })
  const hrefs = new Map<string, string>()
  for (const page of found.items) {
    const [ref] = ((page.properties as Record<string, unknown>).product ?? []) as Array<{
      handle?: string
    }>
    if (ref?.handle) hrefs.set(ref.handle, hrefOf(page))
  }
  return hrefs
}

/** The address's choices: each filter's values, the sort and the page. */
function choiceOf(query: Record<string, string | string[] | undefined>) {
  const choice: Record<string, string[]> = {}
  for (const [name, value] of Object.entries(query)) {
    if (name === 'sort' || name === 'after' || value === undefined) continue
    choice[name] = Array.isArray(value) ? value : [value]
  }
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)
  return { choice, sort: one(query.sort), after: one(query.after) }
}

function Filters({ listing, path }: { listing: ApiListing; path: string }) {
  return (
    <form
      className="mt-6 flex flex-wrap items-end gap-x-8 gap-y-4 border-y border-line py-5 text-sm"
      action={path}
      method="get"
    >
      {listing.filters
        .filter((filter) => filter.kind === 'values')
        .map((filter) => (
          <fieldset key={filter.name} className="flex flex-wrap gap-x-4 gap-y-1">
            <legend className="caps mb-1 text-muted">{filter.label}</legend>
            {filter.values?.map((value) => (
              <label key={value.value} className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  name={filter.param}
                  value={value.value}
                  defaultChecked={value.chosen}
                  className="accent-brass-deep"
                />
                {value.label} <span className="text-muted">({value.count})</span>
              </label>
            ))}
          </fieldset>
        ))}
      <label className="grid gap-1">
        <span className="caps text-muted">Sort</span>
        <select name="sort" defaultValue={listing.sort ?? ''} className="form-field py-1.5">
          <option value="">Featured</option>
          <option value="price-ascending">Price, low to high</option>
          <option value="price-descending">Price, high to low</option>
          <option value="title">Name</option>
        </select>
      </label>
      <button className="btn-ink cursor-pointer" type="submit">
        Show
      </button>
    </form>
  )
}

function Products({ products, hrefs }: { products: ApiProduct[]; hrefs: Map<string, string> }) {
  return (
    <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} href={hrefs.get(product.handle)} />
      ))}
    </ul>
  )
}

/** The single malts as the address chooses, read per request and never kept. */
async function Listings({ page, searchParams }: { page: Page; searchParams: Query }) {
  const path = hrefOf(page)
  const { choice, sort, after } = choiceOf(await searchParams)
  const [malts, gifts, hrefs] = await Promise.all([
    crombolo.fresh.client.listing('single-malts', { choice, sort, after, first: 12 }),
    crombolo.fresh.client.listing('gifts', { first: 6 }),
    bottlingHrefs(),
  ])
  return (
    <>
      {malts ? (
        <section className="page-column">
          <h2 className="heading-display mt-6 text-3xl">{malts.collection?.title}</h2>
          <Filters listing={malts} path={path} />
          <Products products={malts.products} hrefs={hrefs} />
          {malts.next ? (
            <p className="caps mt-8 text-right text-brass-deep">
              <Link href={`${path}?after=${encodeURIComponent(malts.next)}`}>More</Link>
            </p>
          ) : null}
        </section>
      ) : null}
      {gifts && gifts.products.length > 0 ? (
        <section className="page-column pb-16">
          <h2 className="heading-display mt-12 text-3xl">{gifts.collection?.title}</h2>
          <Products products={gifts.products} hrefs={hrefs} />
        </section>
      ) : null}
    </>
  )
}

/** The Shop (story 576): the single malts, filtered as the visitor asks, then the gifts. */
export function ShopPage({ page, searchParams }: { page: Page; searchParams: Query }) {
  return (
    <>
      <header className="page-column pt-16 pb-6 md:pt-24">
        <Eyebrow>The shop</Eyebrow>
        <h1 className="heading-display mt-3 text-5xl leading-none md:text-7xl">{page.name}</h1>
      </header>
      <Suspense>
        <Listings page={page} searchParams={searchParams} />
      </Suspense>
    </>
  )
}
