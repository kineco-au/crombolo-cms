/**
 * Asks the site's shop for the pickers, through <backoffice>/crombolo/api/commerce
 * (story 566). The session cookie carries the auth. A busy shop is an error
 * carrying `busy` and `retryAfter`, so the picker can say so and try again.
 */
import { callerOf } from '../api.js'

export class ShopError extends Error {
  constructor(message, { busy = false, retryAfter } = {}) {
    super(message)
    this.busy = busy
    this.retryAfter = retryAfter
  }
}

const ask = callerOf('commerce', { otherwise: 'The shop is not answering.' })

const call = async (path, init) => {
  try {
    return await ask(path, init)
  } catch (error) {
    const { status, body } = error
    if (status === undefined) throw new ShopError('The site could not be reached.')
    const words = status === 403 ? 'You do not have permission for that.' : error.message
    const busy = { busy: body?.busy === true, retryAfter: Number(body?.retryAfter) }
    throw Object.assign(new ShopError(words, status === 403 ? {} : busy), { status, body })
  }
}

/** A page of products or collections whose title matches. */
export function searchShop(query, { kind, collection, after } = {}) {
  const params = new URLSearchParams({ q: query })
  if (kind) params.set('kind', kind)
  if (collection) params.set('collection', collection)
  if (after) params.set('after', after)
  return call(`/search?${params}`)
}

/** What the shop has for each reference, in their order; one it no longer has left out. */
export async function shopItems(kind, refs) {
  if (refs.length === 0) return []
  const body = await call('/items', {
    method: 'POST',
    body: { items: refs.map((ref) => ({ kind, ...ref })) },
  })
  return body.items ?? []
}

/** The pages holding each reference (story 574); an empty answer when it cannot be asked. */
export async function usedOn(kind, refs) {
  if (refs.length === 0) return []
  try {
    const body = await call('/used-on', {
      method: 'POST',
      body: { items: refs.map((ref) => ({ kind, ...ref })) },
    })
    return body.items ?? []
  } catch {
    return []
  }
}
