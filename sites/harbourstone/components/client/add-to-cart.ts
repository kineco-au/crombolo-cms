/**
 * <AddToCart>'s browser part: posts the form to the cart without leaving the
 * page, says "Added", and tells <CartLink> the new count.
 */

import { type ClientAction, reviveActions } from '@crombolo/crombolo/client'
import type * as cartActions from '../actions/cart.ts'

export default function mount(element: HTMLElement, props: { add: unknown }) {
  const { add } = reviveActions(props) as { add: ClientAction<typeof cartActions.add> }
  const form = element.querySelector('form')
  const note = element.querySelector('.add-to-cart-note')
  if (!form) return
  const submit = async (event: SubmitEvent) => {
    event.preventDefault()
    if (note) note.textContent = ''
    const result = await add(new FormData(form)).catch(() => undefined)
    if (result?.ok) {
      if (note) note.textContent = 'Added'
      document.dispatchEvent(new CustomEvent('crombolo:cart', { detail: result.value }))
    } else if (note) {
      note.textContent = result?.message ?? 'The shop is not answering. Try again in a moment.'
    }
  }
  form.addEventListener('submit', submit)
  return () => form.removeEventListener('submit', submit)
}
