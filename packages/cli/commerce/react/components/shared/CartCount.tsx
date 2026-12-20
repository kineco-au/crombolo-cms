/** @jsxImportSource react */
'use client'
import type { ClientAction } from '@crombolo/crombolo/client'
import { useEffect, useState } from 'react'
/** The cart's count in <CartLink>, asked for once the page has loaded. */
import type * as cartActions from '../actions/cart.ts'

export default function CartCount({ count }: { count: ClientAction<typeof cartActions.count> }) {
  const [quantity, setQuantity] = useState(0)
  useEffect(() => {
    const changed = (event: Event) =>
      setQuantity((event as CustomEvent<{ quantity: number }>).detail.quantity)
    document.addEventListener('crombolo:cart', changed)
    count({})
      .then((result) => {
        if (result.ok) setQuantity(result.value.quantity)
      })
      .catch(() => {})
    return () => document.removeEventListener('crombolo:cart', changed)
  }, [count])
  return (
    <span className="cart-link-count" hidden={quantity === 0}>
      {quantity}
    </span>
  )
}
