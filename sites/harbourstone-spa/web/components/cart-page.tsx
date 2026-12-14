import type { ApiCart } from '@crombolo/delivery-client'
import { type FormEvent, useEffect, useState } from 'react'
import { applyCode, CART_CHANGED, readCart, removeLine, updateLine } from '@/lib/cart'
import type { Page } from '@/lib/content'
import { PageTitle } from './section-intro'
import { money } from './shop'

/** The visitor's cart (story 576): the shop's, by the id this app keeps, read again on a change. */
export function CartPage({ page }: { page: Page }) {
  const [cart, setCart] = useState<ApiCart | null>()
  const [problem, setProblem] = useState('')
  const [code, setCode] = useState('')
  useEffect(() => {
    const read = () =>
      readCart().then(
        (found) => setCart(found ?? null),
        () => setProblem('The shop is not answering. Try again in a moment.'),
      )
    void read()
    document.addEventListener(CART_CHANGED, read)
    return () => document.removeEventListener(CART_CHANGED, read)
  }, [])
  const said = (answer: { ok: boolean; message?: string }) =>
    setProblem(answer.ok ? '' : (answer.message ?? ''))
  const discount = async (event: FormEvent) => {
    event.preventDefault()
    if (code.trim()) said(await applyCode(code.trim()))
  }
  return (
    <div className="page-column pt-16 pb-16 md:pt-24">
      <PageTitle>{page.name}</PageTitle>
      {problem ? <p className="mt-8 text-wine">{problem}</p> : null}
      {cart === undefined ? null : !cart || cart.lines.length === 0 ? (
        <p className="mt-8 text-muted">Your cart is empty.</p>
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
                <input
                  className="form-field w-16 py-1"
                  type="number"
                  min="0"
                  defaultValue={line.quantity}
                  aria-label={`Quantity of ${line.product.title}`}
                  onBlur={async (event) =>
                    said(await updateLine(line.id, Math.max(0, Number(event.target.value) || 0)))
                  }
                />
                <button
                  className="caps cursor-pointer text-brass-deep"
                  type="button"
                  onClick={async () => said(await removeLine(line.id))}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
          <form className="mt-6 flex gap-2" onSubmit={discount}>
            <input
              className="form-field max-w-60 py-2"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              aria-label="Discount code"
            />
            <button className="btn-ink cursor-pointer" type="submit">
              Apply
            </button>
          </form>
          {cart.discountCodes
            .filter((c) => !c.applicable)
            .map((c) => (
              <p key={c.code} className="mt-2 text-sm text-wine">
                {c.code} does not apply.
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
    </div>
  )
}
