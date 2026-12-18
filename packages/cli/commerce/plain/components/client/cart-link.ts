/** <CartLink>'s browser part: the cart's count, asked for once the page has loaded. */

import { type ClientAction, reviveActions } from '@crombolo/crombolo/client'
import type * as cartActions from '../actions/cart.ts'

export default function mount(element: HTMLElement, props: { count: unknown }) {
  const { count } = reviveActions(props) as { count: ClientAction<typeof cartActions.count> }
  const shown = element.querySelector<HTMLElement>('.cart-link-count')
  const show = (quantity: number) => {
    if (!shown) return
    shown.textContent = String(quantity)
    shown.hidden = quantity === 0
  }
  const changed = (event: Event) =>
    show((event as CustomEvent<{ quantity: number }>).detail.quantity)
  document.addEventListener('crombolo:cart', changed)
  count({})
    .then((result) => {
      if (result.ok) show(result.value.quantity)
    })
    .catch(() => {})
  return () => document.removeEventListener('crombolo:cart', changed)
}
