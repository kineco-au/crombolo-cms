/**
 * Asks the site's shop for the pickers, through <backoffice>/crombolo/api/commerce
 * (story 566). The session cookie carries the auth. A busy shop is an error
 * carrying `busy` and `retryAfter`, so the picker can say so and try again.
 */

const base = () => {
  const href = document.querySelector('base')?.getAttribute('href') ?? '/umbraco/'
  return `${href.replace(/\/$/, '')}/crombolo/api/commerce`
}

export class ShopError extends Error {
  constructor(message, { busy = false, retryAfter } = {}) {
    super(message)
    this.busy = busy
    this.retryAfter = retryAfter
  }
}

const call = async (path, init) => {
  let response
  try {
    response = await fetch(`${base()}${path}`, {
      credentials: 'include',
      headers: {
        accept: 'application/json',
        ...(init?.body ? { 'content-type': 'application/json' } : {}),
      },
      ...init,
    })
  } catch {
    throw new ShopError('The site could not be reached.')
  }
  const body = await response.json().catch(() => ({}))
  if (response.ok) return body
  if (response.status === 403) throw new ShopError('You do not have permission for that.')
  throw new ShopError(body.message || 'The shop is not answering.', {
    busy: body.busy === true,
    retryAfter: Number(body.retryAfter),
  })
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
    body: JSON.stringify({ items: refs.map((ref) => ({ kind, ...ref })) }),
  })
  return body.items ?? []
}

/** The pages holding each reference (story 574); an empty answer when it cannot be asked. */
export async function usedOn(kind, refs) {
  if (refs.length === 0) return []
  try {
    const body = await call('/used-on', {
      method: 'POST',
      body: JSON.stringify({ items: refs.map((ref) => ({ kind, ...ref })) }),
    })
    return body.items ?? []
  } catch {
    return []
  }
}
