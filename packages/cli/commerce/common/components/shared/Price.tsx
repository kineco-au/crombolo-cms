/**
 * A product's or variant's price in the page's culture: "From" where a product's
 * variants differ, and the price it was beside it on sale.
 * Written by `crombolo commerce add`: yours to change.
 */
import { type Money, type Product, usePage, type Variant } from '@crombolo/crombolo'

/** Money in a culture's format: A$32.00 in en-AU. */
export function money(value: Money, culture: string): string {
  try {
    return new Intl.NumberFormat(culture || 'en', {
      style: 'currency',
      currency: value.currency,
    }).format(Number(value.amount))
  } catch {
    return `${value.amount} ${value.currency}`
  }
}

export default function Price({ product, variant }: { product?: Product; variant?: Variant }) {
  const culture = usePage().culture ?? ''
  const price = variant?.price ?? product?.priceRange.min
  if (!price) return null
  const priced = variant ?? product?.variants.find((v) => v.price.amount === price.amount)
  const was =
    priced?.compareAtPrice && Number(priced.compareAtPrice.amount) > Number(price.amount)
      ? priced.compareAtPrice
      : undefined
  const from =
    !variant &&
    product !== undefined &&
    product.priceRange.min.amount !== product.priceRange.max.amount
  return (
    <span class="price">
      {from ? 'From ' : ''}
      {was ? <s class="price-was">{money(was, culture)}</s> : null}
      {was ? ' ' : ''}
      <span class="price-now">{money(price, culture)}</span>
    </span>
  )
}
