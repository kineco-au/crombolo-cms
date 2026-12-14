import type { ApiListing, ApiProduct } from '@crombolo/delivery-client'
import { useSearchParams } from 'next/navigation'
import { cms } from '@/lib/cms'
import { hrefOf, type Page } from '@/lib/content'
import { useLoad } from '@/lib/use-load'
import { AppLink } from './app-link'
import { Eyebrow, PageTitle } from './section-intro'
import { ProductCard } from './shop'

/** The bottling pages by the product each sells, so a whisky links to its page. */
export async function bottlingHrefs(): Promise<Map<string, string>> {
  const found = await cms.content({ filter: 'contentType:expression', take: 100 })
  const hrefs = new Map<string, string>()
  for (const page of found.items) {
    if (page.contentType !== 'expression') continue
    const ref = page.properties.product?.[0]
    if (ref?.handle) hrefs.set(ref.handle, hrefOf(page))
  }
  return hrefs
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

/** The Shop (story 576): the single malts, filtered as the address asks, then the gifts. */
export function ShopPage({ page }: { page: Page }) {
  const params = useSearchParams()
  const path = hrefOf(page)
  const choice: Record<string, string[]> = {}
  for (const name of new Set(params.keys()))
    if (name !== 'sort' && name !== 'after') choice[name] = params.getAll(name)
  const sort = params.get('sort') ?? undefined
  const after = params.get('after') ?? undefined
  const shown = useLoad(`${path}?${params.toString()}`, async () => {
    const [malts, gifts, hrefs] = await Promise.all([
      cms.listing('single-malts', { choice, sort, after, first: 12 }),
      cms.listing('gifts', { first: 6 }),
      bottlingHrefs(),
    ])
    return { malts, gifts, hrefs }
  })
  return (
    <>
      <header className="page-column pt-16 pb-6 md:pt-24">
        <Eyebrow>The shop</Eyebrow>
        <PageTitle>{page.name}</PageTitle>
      </header>
      {shown?.malts ? (
        <section className="page-column">
          <h2 className="heading-display mt-6 text-3xl">{shown.malts.collection?.title}</h2>
          <Filters listing={shown.malts} path={path} />
          <Products products={shown.malts.products} hrefs={shown.hrefs} />
          {shown.malts.next ? (
            <p className="caps mt-8 text-right text-brass-deep">
              <AppLink href={`${path}?after=${encodeURIComponent(shown.malts.next)}`}>More</AppLink>
            </p>
          ) : null}
        </section>
      ) : null}
      {shown?.gifts && shown.gifts.products.length > 0 ? (
        <section className="page-column pb-16">
          <h2 className="heading-display mt-12 text-3xl">{shown.gifts.collection?.title}</h2>
          <Products products={shown.gifts.products} hrefs={shown.hrefs} />
        </section>
      ) : null}
    </>
  )
}
