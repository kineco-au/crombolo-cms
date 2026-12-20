/**
 * A link to the Cart page. It renders the same for everyone; <CartCount> asks
 * how many items the cart holds once the page has loaded.
 * Written by `crombolo commerce add --react`: yours to change.
 */

import { clientAction } from '@crombolo/crombolo'
import { site } from '@crombolo/crombolo/server'
import CartCount from './CartCount.tsx'

export default async function CartLink() {
  const href = await site().commerce.cartPath()
  if (!href) return null
  // Read once there is a cart to link to: a site with no shop has no cart's actions.
  const cartActions = await import('../actions/cart.ts')
  return (
    <a class="cart-link" href={href}>
      Cart <CartCount count={clientAction(cartActions.count)} load="idle" />
    </a>
  )
}
