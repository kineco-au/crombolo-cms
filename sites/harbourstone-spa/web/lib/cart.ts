import type { CartAnswer } from '@crombolo/delivery-client'
import { cms } from './cms'

/**
 * The visitor's cart (story 576): the site's, by the id this app keeps in a cookie of its
 * own origin; the CMS keeps nothing. A change tells the header, by an event.
 */
const COOKIE = 'harbourstone-cart'
export const CART_CHANGED = 'harbourstone:cart'

export function cartId(): string | undefined {
  const found = document.cookie.split('; ').find((part) => part.startsWith(`${COOKIE}=`))
  return found ? decodeURIComponent(found.slice(COOKIE.length + 1)) : undefined
}

/** Keeps the cart a change answered, or forgets one the shop no longer has. */
function keep(answer: CartAnswer): CartAnswer {
  if (!answer.ok) return answer
  const secure = location.protocol === 'https:' ? '; Secure' : ''
  // biome-ignore lint/suspicious/noDocumentCookie: the app's own cookie, read where the Cookie Store API is not
  document.cookie = answer.cart
    ? `${COOKIE}=${encodeURIComponent(answer.cart.id)}; Path=/; Max-Age=${30 * 24 * 60 * 60}; SameSite=Lax${secure}`
    : `${COOKIE}=; Path=/; Max-Age=0`
  document.dispatchEvent(new CustomEvent(CART_CHANGED, { detail: answer.cart?.quantity ?? 0 }))
  return answer
}

const refused = (): CartAnswer => ({
  ok: false,
  status: 503,
  message: 'The shop is not answering. Try again in a moment.',
})

const guarded = async (change: () => Promise<CartAnswer>) => {
  try {
    return keep(await change())
  } catch {
    return refused()
  }
}

export const readCart = async () => {
  const id = cartId()
  return id ? cms.cart.read(id) : undefined
}
export const addToCart = (variantId: string, quantity: number) =>
  guarded(() => cms.cart.add(cartId(), [{ variantId, quantity }]))
export const updateLine = (line: string, quantity: number) =>
  guarded(() => cms.cart.update(cartId() ?? '', [{ id: line, quantity }]))
export const removeLine = (line: string) => guarded(() => cms.cart.remove(cartId() ?? '', [line]))
export const applyCode = (code: string) => guarded(() => cms.cart.discount(cartId() ?? '', [code]))
