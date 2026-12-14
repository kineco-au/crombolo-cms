import type { PageProps } from '@crombolo/crombolo'
import AddToCart from '../../shared/AddToCart.tsx'
import { Layout } from '../../shared/layout.tsx'
import Price from '../../shared/Price.tsx'
import ProductJsonLd from '../../shared/ProductJsonLd.tsx'
import { Eyebrow, Standfirst } from '../../shared/section-intro.tsx'
import { bottlingPages } from '../../shared/shop.tsx'

/**
 * A product's page beneath the Shop (story 576): what the shop says of it, its price
 * and Add to cart. A whisky links on to its bottling's page.
 */
export default function ShopProduct({ model, nav, product }: PageProps) {
  if (!product) return null
  const image = product.images[0]
  const bottling = bottlingPages(nav).get(product.handle)
  return (
    <Layout model={model} nav={nav}>
      <ProductJsonLd product={product} />
      <article class="page-column grid items-start gap-10 pt-12 pb-16 md:grid-cols-[minmax(0,2fr)_3fr] md:gap-12">
        <div class="border border-line bg-foam">
          {image ? <img class="w-full" src={image.url} alt={image.alt ?? ''} /> : null}
        </div>
        <div>
          <Eyebrow>
            <a class="no-underline" href={model.url}>
              {model.name}
            </a>
          </Eyebrow>
          <h1 class="heading-display mt-3 text-5xl leading-none md:text-6xl">{product.title}</h1>
          <Standfirst>{product.description}</Standfirst>
          <p class="mt-6 text-2xl">
            <Price product={product} />
          </p>
          <AddToCart product={product} />
          {bottling ? (
            <p class="mt-10 text-xs font-medium tracking-caps text-brass-deep uppercase">
              <a class="hover:text-ink motion-safe:transition-colors" href={bottling.url}>
                More about {bottling.text('title')}
              </a>
            </p>
          ) : null}
        </div>
      </article>
    </Layout>
  )
}
