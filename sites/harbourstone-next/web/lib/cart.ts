'use server'
/**
 * The cart's server actions (story 576): the site's cart, by the id this app keeps in a
 * cookie of its own; the CMS keeps nothing. Each form posts here, so the cart works
 * without JavaScript.
 */
import type { CartAnswer } from '@crombolo/next-integration'
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { crombolo } from './crombolo'

const COOKIE = 'harbourstone-cart'
const THIRTY_DAYS = 30 * 24 * 60 * 60

/** The cart's id, when this visitor has one. */
export async function cartId(): Promise<string | undefined> {
  return (await cookies()).get(COOKIE)?.value
}

/** Keeps the cart the change answered, or forgets one the shop has. */
async function keep(answer: CartAnswer): Promise<void> {
  if (!answer.ok) return
  const jar = await cookies()
  if (answer.cart)
    jar.set(COOKIE, answer.cart.id, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      maxAge: THIRTY_DAYS,
      path: '/',
    })
  else jar.delete(COOKIE)
}

const field = (form: FormData, name: string) => String(form.get(name) ?? '')
const count = (form: FormData) => Math.max(1, Number.parseInt(field(form, 'quantity'), 10) || 1)

export async function addToCart(form: FormData): Promise<void> {
  const answer = await crombolo.cart.add(await cartId(), [
    { variantId: field(form, 'variant'), quantity: count(form) },
  ])
  await keep(answer)
  redirect(`/cart${answer.ok ? '' : '?problem=1'}`)
}

export async function updateLine(form: FormData): Promise<void> {
  const id = await cartId()
  if (id) {
    const quantity = Math.max(0, Number.parseInt(field(form, 'quantity'), 10) || 0)
    await keep(await crombolo.cart.update(id, [{ id: field(form, 'line'), quantity }]))
  }
  redirect('/cart')
}

export async function removeLine(form: FormData): Promise<void> {
  const id = await cartId()
  if (id) await keep(await crombolo.cart.remove(id, [field(form, 'line')]))
  redirect('/cart')
}

export async function applyCode(form: FormData): Promise<void> {
  const id = await cartId()
  const code = field(form, 'code').trim()
  if (id && code) await keep(await crombolo.cart.discount(id, [code]))
  redirect('/cart')
}
