/** @jsxImportSource react */
'use client'
import type { ClientAction } from '@crombolo/crombolo/client'
import { useState } from 'react'
/** <AddToCart> in the browser: adds without leaving the page, and tells <CartCount>. */
import type * as cartActions from '../actions/cart.ts'

export default function AddToCartForm({
  add,
  variants,
  label,
}: {
  add: ClientAction<typeof cartActions.add>
  variants: { id: string; title: string }[]
  label: string
}) {
  const [note, setNote] = useState('')
  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setNote('')
    const result = await add(new FormData(event.currentTarget)).catch(() => undefined)
    if (result?.ok) {
      setNote('Added')
      document.dispatchEvent(new CustomEvent('crombolo:cart', { detail: result.value }))
    } else setNote(result?.message ?? 'The shop is not answering. Try again in a moment.')
  }
  return (
    <form className="add-to-cart" onSubmit={submit}>
      {variants.length > 1 ? (
        <label>
          {label}{' '}
          <select name="variant">
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>
                {variant.title}
              </option>
            ))}
          </select>
        </label>
      ) : (
        <input type="hidden" name="variant" value={variants[0]?.id} />
      )}
      <label>
        Quantity <input type="number" name="quantity" min="1" defaultValue="1" />
      </label>
      <button type="submit">Add to cart</button>
      <span className="add-to-cart-note" aria-live="polite">
        {note}
      </span>
    </form>
  )
}
