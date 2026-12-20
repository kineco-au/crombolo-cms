/**
 * A product's form to add it to the cart. Without JavaScript the form below
 * posts and comes back to the page; with it, <AddToCartForm> takes over. It
 * reads nothing of the visitor, so the page stays cacheable.
 * Written by `crombolo commerce add --react`: yours to change.
 */

import { clientAction, type Product } from '@crombolo/crombolo'
import * as cartActions from '../actions/cart.ts'
import AddToCartForm from './AddToCartForm.tsx'

export default function AddToCart({ product }: { product: Product }) {
  const variants = product.variants
    .filter((variant) => variant.available)
    .map((variant) => ({ id: variant.id, title: variant.title }))
  const only = variants[0]
  if (!only) return <p class="add-to-cart-sold-out">Sold out</p>
  const label = product.options[0]?.name ?? 'Choose'
  return (
    <AddToCartForm add={clientAction(cartActions.add)} variants={variants} label={label}>
      <form class="add-to-cart" action={cartActions.add}>
        {variants.length > 1 ? (
          <label>
            {label}{' '}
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
      </form>
    </AddToCartForm>
  )
}
