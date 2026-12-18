/**
 * The visitor's cart: its lines, a discount code, the totals and the way to the
 * shop's checkout. Every part is a plain form, so it works without JavaScript.
 * Written by `crombolo commerce add`: yours to change.
 */

import { actionState, usePage } from '@crombolo/crombolo'
import { cart, SHOP_NOT_ANSWERING } from '@crombolo/crombolo/server'
import { money } from './Price.tsx'

export default async function Cart() {
  const culture = usePage().culture ?? ''
  let current: Awaited<ReturnType<ReturnType<typeof cart>['read']>>
  try {
    current = await cart().read()
  } catch {
    return <p class="cart-problem">{SHOP_NOT_ANSWERING}</p>
  }
  if (!current || current.lines.length === 0) return <p class="cart-empty">Your cart is empty.</p>
  // Read once the cart has lines: a site with no shop has no cart's actions.
  const cartActions = await import('../actions/cart.ts')
  const problem = [cartActions.update, cartActions.remove, cartActions.discount]
    .map((action) => actionState(action))
    .find((state) => state && !state.ok)?.message
  return (
    <section class="cart">
      {problem ? <p class="cart-problem">{problem}</p> : null}
      <ul class="cart-lines">
        {current.lines.map((line) => (
          <li class="cart-line">
            <span class="cart-line-title">
              {line.product.title}
              {line.variant.title !== 'Default' ? ` (${line.variant.title})` : ''}
            </span>
            <span class="cart-line-cost">{money(line.cost, culture)}</span>
            {line.available ? null : <span class="cart-line-gone">No longer available</span>}
            <form action={cartActions.update}>
              <input type="hidden" name="line" value={line.id} />
              <label>
                Quantity{' '}
                <input type="number" name="quantity" min="0" value={String(line.quantity)} />
              </label>
              <button type="submit">Update</button>
            </form>
            <form action={cartActions.remove}>
              <input type="hidden" name="line" value={line.id} />
              <button type="submit">Remove</button>
            </form>
          </li>
        ))}
      </ul>
      <form class="cart-discount" action={cartActions.discount}>
        <label>
          Discount code{' '}
          <input name="code" value={current.discountCodes.map((d) => d.code).join(' ')} />
        </label>
        <button type="submit">Apply</button>
        {current.discountCodes
          .filter((d) => !d.applicable)
          .map((d) => (
            <p class="cart-discount-refused">{d.code} does not apply.</p>
          ))}
      </form>
      <dl class="cart-totals">
        <dt>Subtotal</dt>
        <dd>{money(current.subtotal, culture)}</dd>
        <dt>Total</dt>
        <dd>{money(current.total, culture)}</dd>
      </dl>
      <a class="cart-checkout" href={current.checkoutUrl}>
        Check out
      </a>
    </section>
  )
}
