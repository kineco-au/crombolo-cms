/**
 * A link to the Cart page. It renders the same for everyone; <CartCount> asks
 * how many items the cart holds once the page has loaded.
 * Written by `crombolo commerce add --react`: yours to change.
 */

import { clientAction } from '@crombolo/crombolo'
import { site } from '@crombolo/crombolo/server'
import * as cartActions from '#actions/cart.ts'
import CartCount from './CartCount.tsx'

export default async function CartLink() {
  const href = await site().commerce.cartPath()
  if (!href) return null
  return (
    <a class="cart-link" href={href}>
      Cart <CartCount count={clientAction(cartActions.count)} load="idle" />
    </a>
  )
}
