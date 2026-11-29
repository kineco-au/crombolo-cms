/** The header naming the workspace a request works in, read alike by the API and extensions. */
import { SHARED_WORKSPACE_KEY } from '@crombolo/data'

export const WORKSPACE_HEADER = 'crombolo-workspace'

/** The header's word for a person's own unnamed workspace (story 380). */
export const OWN_WORKSPACE = 'mine'

/**
 * The workspace a request's header names: undefined for none, and for `shared`, which is
 * the same as none (story 447).
 */
export function workspaceHeaderOf(request: Request): string | undefined {
  const named = request.headers.get(WORKSPACE_HEADER)?.trim()
  return named && named.toLowerCase() !== SHARED_WORKSPACE_KEY ? named : undefined
}
