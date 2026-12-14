import type { PageProps } from '@crombolo/crombolo'
import { site } from '@crombolo/crombolo/server'
import { Layout } from '../shared/layout.tsx'
import Pager from '../shared/Pager.tsx'
import ProductFilters from '../shared/ProductFilters.tsx'
import { Eyebrow } from '../shared/section-intro.tsx'
import { bottlingPages, ProductCard } from '../shared/shop.tsx'

/**
 * The Shop (story 576): the single malts, filtered and sorted as the visitor asks, then
 * the gifts. Each whisky links to its bottling's page; a gift has a page here.
 */
export default async function Shop({ model, nav }: PageProps) {
  const malts = await site().commerce.listing('single-malts', { first: 12 })
  const gifts = await site().commerce.listing('gifts', { first: 6 })
  const pages = bottlingPages(nav)
  return (
    <Layout model={model} nav={nav}>
      <header class="page-column pt-16 pb-6 md:pt-24">
        <Eyebrow>The shop</Eyebrow>
        <h1 class="heading-display mt-3 text-5xl leading-none md:text-7xl">{model.name}</h1>
      </header>
      {malts ? (
        <section class="page-column shop-listing">
          <h2 class="heading-display mt-6 text-3xl">{malts.collection?.title}</h2>
          <ProductFilters listing={malts} />
          <ul class="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {malts.products.map((product) => (
              <ProductCard product={product} pages={pages} />
            ))}
          </ul>
          <Pager listing={malts} />
        </section>
      ) : null}
      {gifts && gifts.products.length > 0 ? (
        <section class="page-column pb-16">
          <h2 class="heading-display mt-12 text-3xl">{gifts.collection?.title}</h2>
          <ul class="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {gifts.products.map((product) => (
              <ProductCard product={product} pages={pages} />
            ))}
          </ul>
        </section>
      ) : null}
    </Layout>
  )
}
