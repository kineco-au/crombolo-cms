import type { ApiMoney, ApiProduct } from '@crombolo/next-integration'
import Link from 'next/link'
import { addToCart } from '@/lib/cart'

/** Money as the visitor reads it: A$89.00. */
export function money(value: ApiMoney): string {
  try {
    return new Intl.NumberFormat('en-AU', { style: 'currency', currency: value.currency }).format(
      Number(value.amount),
    )
  } catch {
    return `${value.amount} ${value.currency}`
  }
}

/** A product's price: "From" where its variants differ. */
export function Price({ product }: { product: ApiProduct }) {
  const { min, max } = product.priceRange
  return (
    <span className="price">
      {min.amount !== max.amount ? 'From ' : ''}
      {money(min)}
    </span>
  )
}

/** The form that adds a product to the cart, then shows the cart. */
export function AddToCart({ product }: { product: ApiProduct }) {
  const variants = product.variants.filter((variant) => variant.available)
  const only = variants[0]
  if (!only) return <p className="mt-5 text-sm text-brass-deep">Sold out</p>
  return (
    <form className="add-to-cart mt-5 flex flex-wrap items-end gap-4" action={addToCart}>
      {variants.length > 1 ? (
        <label className="caps grid gap-1 text-muted">
          {product.options[0]?.name ?? 'Choose'}
          <select name="variant" className="form-field py-2 normal-case">
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.title} — {money(variant.price)}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <input type="hidden" name="variant" value={only.id} />
      )}
      <label className="caps grid gap-1 text-muted">
        Quantity
        <input
          type="number"
          name="quantity"
          min="1"
          defaultValue="1"
          className="form-field w-20 py-2"
        />
      </label>
      <button className="btn-ink cursor-pointer" type="submit">
        Add to cart
      </button>
    </form>
  )
}

/** One product in a list: its picture, name and price, and Add to cart where it has no page. */
export function ProductCard({ product, href }: { product: ApiProduct; href?: string }) {
  const image = product.images[0]
  const title = href ? (
    <Link className="hover:text-brass-deep motion-safe:transition-colors" href={href}>
      {product.title}
    </Link>
  ) : (
    product.title
  )
  return (
    <li className="flex flex-col border border-line bg-card">
      {image ? (
        // biome-ignore lint/performance/noImgElement: the shop's own pictures, from wherever it keeps them
        <img className="aspect-square w-full object-cover" src={image.url} alt={image.alt ?? ''} />
      ) : null}
      <div className="p-5">
        <h3 className="heading-display text-2xl leading-tight">{title}</h3>
        <p className="mt-2 text-sm text-muted">{product.description}</p>
        <p className="mt-3 font-medium">
          <Price product={product} />
        </p>
        {href ? null : <AddToCart product={product} />}
      </div>
    </li>
  )
}
