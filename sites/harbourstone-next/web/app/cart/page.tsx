import type { Metadata } from 'next'
import { Suspense } from 'react'
import { money } from '@/components/shop'
import { applyCode, cartId, removeLine, updateLine } from '@/lib/cart'
import { crombolo } from '@/lib/crombolo'

export const metadata: Metadata = { title: 'Cart', robots: { index: false } }

type Query = Promise<Record<string, string | string[] | undefined>>

/**
 * The visitor's cart (story 576): the shop's, read by the id this app keeps, never kept.
 * Every change is a form posting to a server action.
 */
export default function CartPage({ searchParams }: { searchParams: Query }) {
  return (
    <div className="page-column pt-16 pb-16 md:pt-24">
      <h1 className="heading-display text-5xl leading-none">Cart</h1>
      <Suspense>
        <Lines searchParams={searchParams} />
      </Suspense>
    </div>
  )
}

/** The cart's lines, read per request: the cookie names the cart. */
async function Lines({ searchParams }: { searchParams: Query }) {
  const problem = (await searchParams).problem !== undefined
  const id = await cartId()
  let cart: Awaited<ReturnType<typeof crombolo.cart.read>>
  let down = false
  try {
    cart = id ? await crombolo.cart.read(id) : undefined
  } catch {
    down = true
  }
  return (
    <>
      {down || problem ? (
        <p className="mt-8 text-wine">The shop is not answering. Try again in a moment.</p>
      ) : null}
      {!cart || cart.lines.length === 0 ? (
        down ? null : (
          <p className="mt-8 text-muted">Your cart is empty.</p>
        )
      ) : (
        <section className="mt-10 max-w-2xl">
          <ul className="divide-y divide-line border-y border-line">
            {cart.lines.map((line) => (
              <li key={line.id} className="flex flex-wrap items-center gap-x-6 gap-y-2 py-5">
                <span className="flex-1 font-medium">
                  {line.product.title}
                  {line.variant.title !== 'Default' ? ` (${line.variant.title})` : ''}
                </span>
                <span>{money(line.cost)}</span>
                {line.available ? null : (
                  <span className="text-sm text-wine">No longer available</span>
                )}
                <form className="flex items-end gap-2" action={updateLine}>
                  <input type="hidden" name="line" value={line.id} />
                  <input
                    className="form-field w-16 py-1"
                    type="number"
                    name="quantity"
                    min="0"
                    defaultValue={line.quantity}
                    aria-label={`Quantity of ${line.product.title}`}
                  />
                  <button className="caps cursor-pointer text-brass-deep" type="submit">
                    Update
                  </button>
                </form>
                <form action={removeLine}>
                  <input type="hidden" name="line" value={line.id} />
                  <button className="caps cursor-pointer text-brass-deep" type="submit">
                    Remove
                  </button>
                </form>
              </li>
            ))}
          </ul>
          <form className="mt-6 flex gap-2" action={applyCode}>
            <input className="form-field max-w-60 py-2" name="code" aria-label="Discount code" />
            <button className="btn-ink cursor-pointer" type="submit">
              Apply
            </button>
          </form>
          {cart.discountCodes
            .filter((code) => !code.applicable)
            .map((code) => (
              <p key={code.code} className="mt-2 text-sm text-wine">
                {code.code} does not apply.
              </p>
            ))}
          <dl className="mt-6 grid max-w-xs grid-cols-2 gap-1">
            <dt>Subtotal</dt>
            <dd>{money(cart.subtotal)}</dd>
            <dt>Total</dt>
            <dd>{money(cart.total)}</dd>
          </dl>
          <a className="btn-ink mt-8" href={cart.checkoutUrl}>
            Check out
          </a>
        </section>
      )}
    </>
  )
}
