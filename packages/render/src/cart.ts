/**
 * `cart()` (story 572): the visitor's cart on the site's shop. Crombolo holds only
 * its id, in one host-only cookie; everything else is the platform's, asked for
 * each time and never cached. An action passes its context, so a change can set
 * the cookie; a page reads only, and reading makes it private.
 * docs/commerce.md, "The cart".
 */
import { afterAnswer, refuseAfterAnswer } from '@crombolo/common'
import type { Cart, CartLineInput } from '@crombolo/core'
import { currentRequest, currentSite, requestValues } from './context.ts'
import type { SiteCarts, SiteServices } from './site.ts'

/** How long the cookie lasts: thirty days. */
export const CART_COOKIE_DAYS = 30
export const SHOP_NOT_ANSWERING = 'The shop is not answering. Try again in a moment.'

/** What a change answered: the cart, or why not, in words for the visitor. */
export type CartResult =
  | { ok: true; cart: Cart | null }
  | { ok: false; status: 403 | 404 | 503; message: string }

/** What an action's context gives `cart()`: the request's cookies, and setting one. */
export interface CartContext {
  cookies: { get(name: string): { value: string } | undefined }
  setCookie(
    name: string,
    value: string,
    options?: { maxAge?: number; secure?: boolean; httpOnly?: boolean; sameSite?: string },
  ): void
}

export interface VisitorCart {
  /** The cart, or null when there is none, or the platform no longer has it. */
  read(): Promise<Cart | null>
  /** How many items it holds; 0 when there is none, or the shop does not answer. */
  count(): Promise<number>
  add(lines: CartLineInput | CartLineInput[]): Promise<CartResult>
  update(lineId: string, quantity: number): Promise<CartResult>
  remove(lineId: string): Promise<CartResult>
  discount(codes: string | string[]): Promise<CartResult>
}

const failed = (status: 403 | 404 | 503, message: string): CartResult => ({
  ok: false,
  status,
  message,
})

/** A change posted from a page of another site: its Origin or Sec-Fetch-Site says so. */
function fromElsewhere(headers: Headers, requested?: string): boolean {
  const site = headers.get('sec-fetch-site')
  if (site === 'cross-site' || site === 'same-site') return true
  const origin = headers.get('origin')
  const host = headers.get('x-forwarded-host') ?? headers.get('host') ?? requested
  if (!origin || origin === 'null' || !host) return origin === 'null'
  try {
    return new URL(origin).host !== host
  } catch {
    return true
  }
}

function cookieOf(header: string | null, name: string): string | undefined {
  for (const part of (header ?? '').split(';')) {
    const at = part.indexOf('=')
    if (at > 0 && part.slice(0, at).trim() === name) {
      try {
        return decodeURIComponent(part.slice(at + 1).trim())
      } catch {
        return undefined
      }
    }
  }
  return undefined
}

/** The visitor's cart; pass an action's context to change it. */
export function cart(context?: CartContext): VisitorCart {
  const carts = (currentSite('cart()') as SiteServices).commerce.carts
  const headers = context
    ? (requestValues()?.headers ?? new Headers())
    : currentRequest('cart()').headers
  const name = carts?.cookie.name ?? ''
  const id = () =>
    context ? context.cookies.get(name)?.value : cookieOf(headers.get('cookie'), name)
  const keep = (value: string, maxAge: number) =>
    context?.setCookie(name, value, {
      maxAge,
      secure: carts?.cookie.secure ?? true,
      httpOnly: true,
      sameSite: 'Lax',
    })

  /** Reads, forgetting a cart the platform no longer has. */
  const read = async (shop: SiteCarts): Promise<Cart | null> => {
    const held = id()
    if (!held) return null
    const found = await shop.get(held)
    if (!found && !afterAnswer()) keep('', 0)
    return found
  }

  const change = async (
    work: (shop: SiteCarts, held: string | undefined) => Promise<Cart | null>,
  ): Promise<CartResult> => {
    if (!carts) return failed(404, 'This site has no shop.')
    if (!context) throw new Error('cart() changes the cart only in an action: pass its context.')
    refuseAfterAnswer('A change to cart()')
    if (fromElsewhere(headers, requestValues()?.host))
      return failed(403, 'This came from another site.')
    try {
      const held = id()
      const answer = await work(carts, held)
      if (answer) keep(answer.id, CART_COOKIE_DAYS * 24 * 60 * 60)
      else if (held) keep('', 0)
      return { ok: true, cart: answer }
    } catch {
      return failed(503, SHOP_NOT_ANSWERING)
    }
  }

  return {
    async read() {
      if (!carts) return null
      return read(carts)
    },
    async count() {
      if (!carts) return 0
      try {
        return (await read(carts))?.quantity ?? 0
      } catch {
        return 0
      }
    },
    add(lines) {
      const list = Array.isArray(lines) ? lines : [lines]
      return change(async (shop, held) => {
        // A cart the platform has forgotten is dropped, and another started.
        const added = held ? await shop.add(held, list) : null
        return added ?? shop.create(list)
      })
    },
    update(lineId, quantity) {
      return change(async (shop, held) =>
        held ? shop.update(held, [{ id: lineId, quantity: Math.max(0, quantity) }]) : null,
      )
    },
    remove(lineId) {
      return change(async (shop, held) => (held ? shop.remove(held, [lineId]) : null))
    },
    discount(codes) {
      const list = (Array.isArray(codes) ? codes : [codes]).map((c) => c.trim()).filter(Boolean)
      return change(async (shop, held) => (held ? shop.discount(held, list) : null))
    },
  }
}
