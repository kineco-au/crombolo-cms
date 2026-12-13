/**
 * The Cart page an editor places (the built-in Cart type): its name, then the
 * cart. Always private. Written by `crombolo commerce add`: yours to change.
 */
import type { PageProps } from '@crombolo/crombolo'
import Cart from '../shared/Cart.tsx'

export default function CommerceCart({ model }: PageProps) {
  return (
    <main class="cart-page">
      <h1>{model.name}</h1>
      <Cart />
    </main>
  )
}
