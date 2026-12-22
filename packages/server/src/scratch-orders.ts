/**
 * A checkout off the live site (story 738): in place of the shop's page, a temporary order made
 * from the cart in the visit's scratch store, or a refusal naming what is sold out, and
 * Crombolo's plain page for either where the site has no template. The shop is asked for the
 * cart and nothing else. docs/commerce.md, "Checking out off the live site".
 */
import { SCRATCH_CHECKOUT_PATH } from '@crombolo/common'
import { type Cart, type CartLine, type Money, type TemporaryOrder, uuidV5 } from '@crombolo/core'
import { escapeHtml } from '@crombolo/render'
import { ORDER_PASS_PARAM } from './order-pass.ts'

/** What the card lists it as. */
export const ORDER_WORDS = 'Place an order'

/** An order as the visit's store holds it; its way back is found as it is drawn. */
export interface HeldOrder {
  made: true
  culture: string | null
  order: Omit<TemporaryOrder, 'shopUrl'>
}

/**
 * Where a cart checks out off the live site: the cart named, with the culture its prices are in
 * and, for an app, the pass that lets its visitor's browser in (story 756).
 */
export function checkoutAddress(
  origin: string,
  cartId: string,
  culture: string,
  pass?: string,
): string {
  const query = new URLSearchParams({
    cart: cartId,
    ...(culture ? { culture } : {}),
    ...(pass ? { [ORDER_PASS_PARAM]: pass } : {}),
  })
  return `${origin.replace(/\/$/, '')}${SCRATCH_CHECKOUT_PATH}?${query}`
}

/** Whether a request is somebody going to the address, not a browser or a script fetching ahead. Pure. */
export function isFollowed(headers: Headers): boolean {
  const purpose = ['sec-purpose', 'purpose', 'x-purpose', 'x-moz']
    .map((name) => headers.get(name) ?? '')
    .join(' ')
  if (/prefetch|prerender|preview/i.test(purpose)) return false
  const mode = headers.get('sec-fetch-mode')
  return mode === null || mode === 'navigate'
}

/** Amounts are decimal text: added as whole ten-thousandths, never as floats. */
const units = (money: Money) => Math.round(Number(money.amount) * 10_000)
const moneyOf = (amount: number, currency: string): Money => ({
  amount: String(amount / 10_000),
  currency,
})
const sum = (amounts: readonly number[]) => amounts.reduce((total, amount) => total + amount, 0)

/** What shops call the one variant of a product that has no options. */
const UNNAMED = /^default(?: title)?$/i

/** "Harbour Single Malt, 12 years"; the product's title alone where its variant has none. Pure. */
export function lineTitle({ product, variant }: Pick<CartLine, 'product' | 'variant'>): string {
  const named = variant.title.trim() !== '' && !UNNAMED.test(variant.title.trim())
  return named ? `${product.title}, ${variant.title}` : product.title
}

/**
 * The order's key, the same for the same cart holding the same things, so following its
 * checkout again finds the order already made. Pure.
 */
export const orderKey = (cart: Cart): string =>
  uuidV5(
    JSON.stringify([
      cart.id,
      cart.lines.map((line) => [line.id, line.variant.id, line.quantity]),
      cart.discountCodes.map((d) => d.code),
      cart.total,
    ]),
    'd6a1f7c2-4b0e-4f38-9a57-1c8e02b7d738',
  )

/** The order a cart would make, from what the shop says of the cart and nothing more. Pure. */
export function orderOf(cart: Cart): Omit<TemporaryOrder, 'shopUrl'> {
  const subtotal = units(cart.subtotal)
  const full = cart.lines.map((line) => units(line.variant.price) * line.quantity)
  // Some shops take a discount off each line as well as the total: the lines then add up to the
  // subtotal only at their full price.
  const atFull =
    sum(cart.lines.map((line) => units(line.cost))) !== subtotal && sum(full) === subtotal
  const off = subtotal - units(cart.total)
  const codes = cart.discountCodes.filter((d) => d.applicable).map((d) => d.code)
  const soldOut = cart.lines.filter((line) => !line.available).map(lineTitle)
  return {
    id: soldOut.length > 0 ? null : orderKey(cart),
    lines: cart.lines.map((line, at) => ({
      title: lineTitle(line),
      quantity: line.quantity,
      price: atFull ? moneyOf(full[at] ?? 0, line.variant.price.currency) : line.cost,
      product: line.product,
      variant: line.variant,
    })),
    quantity: cart.quantity,
    subtotal: cart.subtotal,
    discount:
      codes.length > 0 || off > 0
        ? { codes, amount: off > 0 ? moneyOf(off, cart.subtotal.currency) : null }
        : null,
    total: cart.total,
    soldOut,
  }
}

/** Money as the cart's page shows it. Pure. */
export function moneyWords(money: Money, culture: string | null): string {
  try {
    return new Intl.NumberFormat(culture || 'en', {
      style: 'currency',
      currency: money.currency,
    }).format(Number(money.amount))
  } catch {
    return `${money.amount} ${money.currency}`
  }
}

/** "3 items, £115.20": an order on the card and in the list. Pure. */
export const orderWords = ({ order, culture }: Pick<HeldOrder, 'order' | 'culture'>): string =>
  `${order.quantity} ${order.quantity === 1 ? 'item' : 'items'}, ${moneyWords(order.total, culture)}`

const STYLE = `body{margin:0;background:#fff;color:#222;font:16px/1.5 system-ui,sans-serif}
main{max-width:640px;padding:56px;display:flex;flex-direction:column;gap:18px;box-sizing:content-box}
.tag{align-self:flex-start;font-size:13px;font-weight:700;padding:3px 12px;border-radius:999px;background:#fdebd4;color:#54321f}
h1{margin:0;font-size:40px;line-height:1.15}
p{margin:0;font-size:17px}
table{width:100%;border-collapse:collapse}
th,td{padding:12px 0;text-align:right;font-weight:400}
th:first-child,td:first-child{text-align:left}
thead th{padding:8px 0;border-bottom:2px solid #222;font-weight:700}
tbody td{border-bottom:1px solid #ddd}
tfoot th,tfoot td{padding:4px 0}
tfoot tr:first-child>*{padding-top:12px}
tfoot tr:last-child>*{padding-top:8px;border-top:1px solid #ddd;font-weight:700}
.note{font-size:14px;color:#555}
a{color:#222;font-weight:700}
@media(max-width:720px){main{padding:32px 16px}}`

/** The order, or the refusal, for a site whose components have no template for it. Pure. */
export function temporaryOrderPage(order: TemporaryOrder, culture: string | null): string {
  const text = escapeHtml
  const money = (value: Money) => text(moneyWords(value, culture))
  const row = (label: string, value: string) =>
    `<tr><th scope="row" colspan="2">${text(label)}</th><td>${value}</td></tr>`
  const { discount } = order
  const parts =
    order.soldOut.length > 0
      ? order.soldOut
          .map(
            (item) =>
              `<p>${text(`${item} is sold out. Take it out of your cart to check out.`)}</p>`,
          )
          .join('')
      : `<p>Nothing was paid and the shop was not told.</p><table><thead><tr><th scope="col">Item</th><th scope="col">Quantity</th><th scope="col">Price</th></tr></thead><tbody>${order.lines
          .map(
            (line) =>
              `<tr><td>${text(line.title)}</td><td>${line.quantity}</td><td>${money(line.price)}</td></tr>`,
          )
          .join('')}</tbody><tfoot>${row('Subtotal', money(order.subtotal))}${
          discount
            ? row(
                `Discount ${discount.codes.join(', ')}`.trim(),
                discount.amount ? `−${money(discount.amount)}` : '',
              )
            : ''
        }${row('Total', money(order.total))}</tfoot></table><p class="note">Tax and shipping are added at the shop's checkout.</p>`
  return `<!DOCTYPE html><html lang="${text(culture || 'en')}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Order not placed</title><style>${STYLE}</style></head><body><main><span class="tag">Temporary order</span><h1>Order not placed</h1>${parts}${order.shopUrl ? `<div><a href="${text(order.shopUrl)}">Back to the shop</a></div>` : ''}</main></body></html>`
}

/** What `crombolo components new` writes for the order's template: Crombolo's page, the site's to change. */
export function temporaryOrderScaffold(): string {
  return `import type { Money, PageProps } from '@crombolo/crombolo'

/** What checking out shows anywhere but the live site: the order that was not placed. */
export default function TemporaryOrder({ order, culture }: PageProps) {
  if (!order) return null
  const money = ({ amount, currency }: Money) =>
    new Intl.NumberFormat(culture || 'en', { style: 'currency', currency }).format(Number(amount))
  const { discount } = order
  return (
    <html lang={culture || 'en'}>
      <head>
        <meta charset="utf-8" />
        <title>Order not placed</title>
      </head>
      <body>
        <main>
          <p>Temporary order</p>
          <h1>Order not placed</h1>
          {order.soldOut.length > 0 ? (
            order.soldOut.map((item) => (
              <p>{item} is sold out. Take it out of your cart to check out.</p>
            ))
          ) : (
            <>
              <p>Nothing was paid and the shop was not told.</p>
              <table>
                <thead>
                  <tr>
                    <th scope="col">Item</th>
                    <th scope="col">Quantity</th>
                    <th scope="col">Price</th>
                  </tr>
                </thead>
                <tbody>
                  {order.lines.map((line) => (
                    <tr>
                      <td>{line.title}</td>
                      <td>{line.quantity}</td>
                      <td>{money(line.price)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <th scope="row" colspan="2">
                      Subtotal
                    </th>
                    <td>{money(order.subtotal)}</td>
                  </tr>
                  {discount ? (
                    <tr>
                      <th scope="row" colspan="2">
                        Discount {discount.codes.join(', ')}
                      </th>
                      <td>{discount.amount ? \`−\${money(discount.amount)}\` : null}</td>
                    </tr>
                  ) : null}
                  <tr>
                    <th scope="row" colspan="2">
                      Total
                    </th>
                    <td>{money(order.total)}</td>
                  </tr>
                </tfoot>
              </table>
              <p>Tax and shipping are added at the shop's checkout.</p>
            </>
          )}
          <a href={order.shopUrl}>Back to the shop</a>
        </main>
      </body>
    </html>
  )
}
`
}
