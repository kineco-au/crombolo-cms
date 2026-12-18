/**
 * The cart's actions, posted by <AddToCart> and <Cart>, and called by their
 * browser parts. Written by `crombolo commerce add`: yours to change.
 */
import { type ActionContext, Outcome, ok } from '@crombolo/crombolo/routes'
import { type CartResult, cart } from '@crombolo/crombolo/server'

const answer = (result: CartResult) => {
  if (result.ok) return ok({ quantity: result.cart?.quantity ?? 0 })
  return result.status === 403
    ? Outcome.forbidden(result.message)
    : Outcome.badRequest(result.message)
}

const field = (form: FormData, name: string) => String(form.get(name) ?? '').trim()

export async function add(form: FormData, context: ActionContext) {
  const variantId = field(form, 'variant')
  const quantity = Math.max(1, Math.floor(Number(field(form, 'quantity')) || 1))
  if (!variantId)
    return Outcome.unprocessableContent([{ field: 'variant', message: 'Choose one.' }])
  const result = await cart(context).add({ variantId, quantity })
  if (result.ok && !result.cart?.lines.some((line) => line.variant.id === variantId))
    return Outcome.unprocessableContent(
      [{ field: 'variant', message: 'That is no longer available.' }],
      'That is no longer available.',
    )
  return answer(result)
}

export async function update(form: FormData, context: ActionContext) {
  const quantity = Math.max(0, Math.floor(Number(field(form, 'quantity')) || 0))
  return answer(await cart(context).update(field(form, 'line'), quantity))
}

export async function remove(form: FormData, context: ActionContext) {
  return answer(await cart(context).remove(field(form, 'line')))
}

export async function discount(form: FormData, context: ActionContext) {
  return answer(await cart(context).discount(field(form, 'code')))
}

export async function count(_form: FormData, context: ActionContext) {
  return ok({ quantity: await cart(context).count() })
}
