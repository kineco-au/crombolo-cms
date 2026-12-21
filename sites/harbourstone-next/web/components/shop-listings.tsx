'use client'
import type { ApiListing, ApiProduct } from '@crombolo/next-integration'
import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import type { ShopAnswer } from '@/lib/answers'
import { useAnswer } from '@/lib/use-answer'
import { ProductCard } from './shop'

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

function Products({ products, hrefs }: { products: ApiProduct[]; hrefs: Record<string, string> }) {
  return (
    <ul className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} href={hrefs[product.handle]} />
      ))}
    </ul>
  )
}

/**
 * The single malts as the address chooses, then the gifts: asked for in the browser, never kept,
 * so the page around them is built ahead.
 */
export function ShopListings({ path, hrefs }: { path: string; hrefs: Record<string, string> }) {
  const query = useSearchParams().toString()
  const answer = useAnswer<ShopAnswer>(`/api/shop${query ? `?${query}` : ''}`)
  if (!answer) return null
  const { malts, gifts } = answer
  return (
    <>
      {malts ? (
        <section className="page-column">
          <h2 className="heading-display mt-6 text-3xl">{malts.collection?.title}</h2>
          <Filters key={query} listing={malts} path={path} />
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
