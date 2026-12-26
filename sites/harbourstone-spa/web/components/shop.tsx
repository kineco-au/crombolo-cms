import type { ApiMoney, ApiProduct } from '@crombolo/delivery-client'
import { type FormEvent, useState } from 'react'
import { mediaUrl } from '@/lib/address'
import { addToCart } from '@/lib/cart'
import { AppLink } from './app-link'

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

/** Adds a product to the cart, and says so. */
export function AddToCart({ product }: { product: ApiProduct }) {
  const variants = product.variants.filter((variant) => variant.available)
  const [variant, setVariant] = useState(variants[0]?.id ?? '')
  const [quantity, setQuantity] = useState(1)
  const [said, setSaid] = useState('')
  if (variants.length === 0) return <p className="mt-5 text-sm text-brass-deep">Sold out</p>
  const add = async (event: FormEvent) => {
    event.preventDefault()
    setSaid('')
    const answer = await addToCart(variant, quantity)
    setSaid(answer.ok ? 'Added' : answer.message)
  }
  return (
    <form className="mt-5 flex flex-wrap items-end gap-4" onSubmit={add}>
      {variants.length > 1 ? (
        <label className="caps grid gap-1 text-muted">
          {product.options[0]?.name ?? 'Choose'}
          <select
            className="form-field py-2 normal-case"
            value={variant}
            onChange={(event) => setVariant(event.target.value)}
          >
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.title} — {money(v.price)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="caps grid gap-1 text-muted">
        Quantity
        <input
          className="form-field w-20 py-2"
          type="number"
          min="1"
          value={quantity}
          onChange={(event) => setQuantity(Math.max(1, Number(event.target.value) || 1))}
        />
      </label>
      <button className="btn-ink cursor-pointer" type="submit">
        Add to cart
      </button>
      <span className="text-sm text-brass-deep" aria-live="polite">
        {said}
      </span>
    </form>
  )
}

/** One product in a list: its picture, name and price, and Add to cart where it has no page. */
export function ProductCard({ product, href }: { product: ApiProduct; href?: string }) {
  const image = product.images[0]
  return (
    <li className="flex flex-col border border-line bg-card">
      {image ? (
        // biome-ignore lint/performance/noImgElement: the shop's own pictures, from wherever it keeps them
        <img
          className="aspect-square w-full object-cover"
          src={mediaUrl(image.url)}
          alt={image.alt ?? ''}
        />
      ) : null}
      <div className="p-5">
        <h3 className="heading-display text-2xl leading-tight">
          {href ? (
            <AppLink className="hover:text-brass-deep motion-safe:transition-colors" href={href}>
              {product.title}
            </AppLink>
          ) : (
            product.title
          )}
        </h3>
        <p className="mt-2 text-sm text-muted">{product.description}</p>
        <p className="mt-3 font-medium">
          <Price product={product} />
        </p>
        {href ? null : <AddToCart product={product} />}
      </div>
    </li>
  )
}
