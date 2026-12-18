/**
 * A product's form to add it to the cart. Without JavaScript it posts and comes
 * back to the page; with it, its browser part says "Added" and updates
 * <CartLink>. It reads nothing of the visitor, so the page stays cacheable.
 * Written by `crombolo commerce add`: yours to change.
 */

import { Island, type Product } from '@crombolo/crombolo'
import * as cartActions from '../actions/cart.ts'

export default function AddToCart({ product }: { product: Product }) {
  const variants = product.variants.filter((variant) => variant.available)
  const only = variants[0]
  if (!only) return <p class="add-to-cart-sold-out">Sold out</p>
  return (
    <Island name="add-to-cart" props={{ add: cartActions.add }}>
      <form class="add-to-cart" action={cartActions.add}>
        {variants.length > 1 ? (
          <label>
            {product.options[0]?.name ?? 'Choose'}{' '}
            <select name="variant">
              {variants.map((variant) => (
                <option value={variant.id}>{variant.title}</option>
              ))}
            </select>
          </label>
        ) : (
          <input type="hidden" name="variant" value={only.id} />
        )}
        <label>
          Quantity <input type="number" name="quantity" min="1" value="1" />
        </label>
        <button type="submit">Add to cart</button>
        <span class="add-to-cart-note" aria-live="polite" />
      </form>
    </Island>
  )
}
