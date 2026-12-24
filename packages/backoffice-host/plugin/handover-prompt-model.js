/**
 * Story 682: what the new-owner prompt decides (`handover-prompt.js`), with nothing of the
 * page itself. A save in the user or group editors that would take rights from someone who
 * owns open workspaces is refused (`operationStatus: 'NeedsNewOwner'`), listing each such
 * person's workspaces and who could take them all over; the save is sent again naming one
 * new owner for each.
 */

export const HANDOVER_WORDS = {
  title: (owner) => `${owner}'s workspaces need a new owner`,
  newOwner: 'New owner',
  search: 'Search people',
  reassign: 'Reassign workspaces',
  cancel: 'Cancel',
}

export const STATE_WORDS = {
  waiting: 'Waiting for approval',
  approved: 'Approved',
  open: 'Open',
  'sent-back': 'Sent back',
}

const HEADER = 'Crombolo-New-Owner'

/** The saves that may take rights away: a user's, a group's, or who is in a group. */
const RIGHTS_WRITES = [
  /\/user\/[^/]+$/,
  /\/user\/disable$/,
  /\/user\/set-user-groups$/,
  /\/user-group\/[^/]+$/,
  /\/user-group\/[^/]+\/users$/,
  /\/user-group$/,
]

/** Whether a request is a save through the Management API that may take rights away. */
export function changesRights(request) {
  if (!request || !['PUT', 'POST', 'DELETE'].includes(request.method)) return false
  if (request.headers?.get?.(HEADER)) return false
  const path = new URL(request.url, globalThis.location?.href ?? 'http://localhost/').pathname
  const at = path.indexOf('/management/api/v1')
  if (at < 0) return false
  const rest = path.slice(at + '/management/api/v1'.length)
  if (request.method === 'POST' && !/\/(disable|set-user-groups)$/.test(rest)) return false
  return RIGHTS_WRITES.some((route) => route.test(rest))
}

/** A refusal's body as the prompt reads it: each owner, or undefined. */
export function ownersOf(status, body) {
  if (status !== 409 || body?.operationStatus !== 'NeedsNewOwner') return undefined
  const owners = Array.isArray(body.owners) ? body.owners : []
  return owners.length > 0 ? owners : undefined
}

/** The workspaces as the prompt lists them: each name, and its state in words. */
export const rowsOf = (stranded) =>
  stranded.workspaces.map((w) => ({
    name: w.name,
    state: STATE_WORDS[w.state] ?? STATE_WORDS.open,
  }))

/** The people found for what is typed: none until something is. */
export function peopleFound(candidates, typed) {
  const text = String(typed ?? '')
    .trim()
    .toLowerCase()
  if (!text) return []
  return candidates.filter(
    (c) => c.name.toLowerCase().includes(text) || (c.email ?? '').toLowerCase().includes(text),
  )
}

/** The header naming each owner's new owner. */
export const newOwnerHeader = (chosen) =>
  [...chosen].map(([owner, person]) => `${owner}=${person}`).join(',')

/**
 * The interceptors: a copy of each save that may take rights away is kept as it goes, so a
 * refusal for the workspaces it would strand can be answered and the save sent again. The
 * answer to that is what the editor sees; Cancel leaves the refusal as it came, so nothing
 * is saved.
 */
export function handoverPrompt({ ask, send }) {
  const copies = new WeakMap()
  let asking = false

  const onRequest = (request) => {
    if (changesRights(request)) copies.set(request, request.clone())
    return request
  }

  const onResponse = async (response, request) => {
    const copy = request ? copies.get(request) : undefined
    if (!copy || response?.status !== 409) return response
    copies.delete(request)
    const body = await response
      .clone()
      .json()
      .catch(() => undefined)
    const owners = ownersOf(response.status, body)
    if (!owners || asking) return response
    asking = true
    try {
      const chosen = new Map()
      for (const stranded of owners) {
        const person = await ask(stranded)
        if (!person) return response
        chosen.set(stranded.owner.key, person)
      }
      copy.headers.set(HEADER, newOwnerHeader(chosen))
      return await send(copy)
    } finally {
      asking = false
    }
  }

  return { onRequest, onResponse }
}
