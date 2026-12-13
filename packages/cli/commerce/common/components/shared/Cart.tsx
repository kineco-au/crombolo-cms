/**
 * The visitor's cart: its lines, a discount code, the totals and the way to the
 * shop's checkout. Every part is a plain form, so it works without JavaScript.
 * Written by `crombolo commerce add`: yours to change.
 */

import { actionState, type Money, usePage } from '@crombolo/crombolo'
import { cart, SHOP_NOT_ANSWERING } from '@crombolo/crombolo/server'
import * as cartActions from '#actions/cart.ts'

function money(value: Money, culture: string) {
  try {
    return new Intl.NumberFormat(culture || 'en', {
      style: 'currency',
      currency: value.currency,
    }).format(Number(value.amount))
  } catch {
    return `${value.amount} ${value.currency}`
  }
}

export default async function Cart() {
  const culture = usePage().culture ?? ''
  const problem = [cartActions.update, cartActions.remove, cartActions.discount]
    .map((action) => actionState(action))
    .find((state) => state && !state.ok)?.message
  let current: Awaited<ReturnType<ReturnType<typeof cart>['read']>>
  try {
    current = await cart().read()
  } catch {
    return <p class="cart-problem">{SHOP_NOT_ANSWERING}</p>
  }
  if (!current || current.lines.length === 0) return <p class="cart-empty">Your cart is empty.</p>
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
