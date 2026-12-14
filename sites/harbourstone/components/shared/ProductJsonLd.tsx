/**
 * A product's structured data for search engines, as schema.org's Product with an
 * offer for each variant. Place it in the page's head, beside <SeoHead>.
 * Written by `crombolo commerce add`: yours to change.
 */
import type { Product } from '@crombolo/crombolo'

const IN_STOCK = 'https://schema.org/InStock'
const OUT_OF_STOCK = 'https://schema.org/OutOfStock'

/** JSON that cannot close the script tag it sits in. */
const scriptSafe = (data: unknown) =>
  JSON.stringify(data)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll(' ', '\\u2028')
    .replaceAll(' ', '\\u2029')

export default function ProductJsonLd({ product, url }: { product: Product; url?: string }) {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'Product',
    name: product.title,
    description: product.description,
    ...(url ? { url } : {}),
    image: product.images.map((image) => image.url),
    offers: product.variants.map((variant) => ({
      '@type': 'Offer',
      ...(variant.sku ? { sku: variant.sku } : {}),
      price: variant.price.amount,
      priceCurrency: variant.price.currency,
      availability: variant.available ? IN_STOCK : OUT_OF_STOCK,
    })),
  }
  return (
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: scriptSafe(data) }} />
  )
}
