/**
 * A link to the Cart page. It renders the same for everyone; its browser part
 * asks how many items the cart holds once the page has loaded.
 * Written by `crombolo commerce add`: yours to change.
 */

import { Island } from '@crombolo/crombolo'
import { site } from '@crombolo/crombolo/server'
import * as cartActions from '#actions/cart.ts'

export default async function CartLink() {
  const href = await site().commerce.cartPath()
  if (!href) return null
  return (
    <Island name="cart-link" props={{ count: cartActions.count }} load="idle">
      <a class="cart-link" href={href}>
        Cart <span class="cart-link-count" hidden />
      </a>
    </Island>
  )
}
