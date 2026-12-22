/** The header naming the workspace a request works in, read alike by the API and extensions. */
import { MAIN_WORKSPACE_KEY } from '@crombolo/data'

export const WORKSPACE_HEADER = 'crombolo-workspace'

/**
 * The workspace a request's header names: undefined for none, and for `shared`, which is
 * the same as none (story 447).
 */
export function workspaceHeaderOf(request: Request): string | undefined {
  const named = request.headers.get(WORKSPACE_HEADER)?.trim()
  return named && named.toLowerCase() !== MAIN_WORKSPACE_KEY ? named : undefined
}

/**
 * Story 716: beside the workspace header, a page saved into a workspace from Main, which a
 * workspace already changing that page refuses.
 */
export const SAVED_FROM_MAIN_HEADER = 'crombolo-saved-from-main'

/**
 * Story 720: beside it, the item of a kind the save is of, by the name its tree knows it by,
 * URI-encoded as the tree's own name is; a page's is read from the address.
 */
export const SAVED_ITEM_HEADER = 'crombolo-saved-item'

/** Story 716: the page a write from Main is to, by the Management API's path; undefined for a new one. */
export const pageWrittenTo = (request: Request): string | undefined =>
  /\/management\/api\/v1\/document\/([0-9a-f-]{36})(?:\/|$)/i.exec(
    new URL(request.url).pathname,
  )?.[1]
