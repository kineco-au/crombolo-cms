/**
 * The workspace a back-office preview shows (story 721): asking for a page's preview
 * in a workspace leaves this cookie beside Umbraco's, naming the person and the
 * workspace, and asking in Main clears it. Signed with a key derived from the preview
 * key for this alone. docs/workspaces.md, "Previews in a workspace".
 */
import { hmac, sameSignature } from './preview-tokens.ts'

export const PREVIEW_WORKSPACE_COOKIE = 'crombolo_preview_workspace'
/** How long one is honoured, at most, within the browser's session. */
export const PREVIEW_WORKSPACE_SECONDS = 12 * 60 * 60

export interface PreviewWorkspaceClaims {
  /** The person's user id. */
  user: number
  /** A digest of their security stamp when it was set. */
  stamp: string
  /** The workspace's key. */
  workspace: string
  /** Milliseconds since the epoch. */
  expires: number
}

const keyOf = (secret: string) => hmac(secret, 'crombolo/preview-workspace')

export function signPreviewWorkspace(secret: string, claims: PreviewWorkspaceClaims): string {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return `${payload}.${hmac(keyOf(secret), payload)}`
}

/** The claims of a cookie signed here and not yet expired; undefined for anything else. */
export function readPreviewWorkspace(
  secret: string,
  value: string,
  now = Date.now(),
): PreviewWorkspaceClaims | undefined {
  const [payload, signature, ...rest] = value.split('.')
  if (!payload || !signature || rest.length > 0) return undefined
  if (!sameSignature(hmac(keyOf(secret), payload), signature)) return undefined
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<
      string,
      unknown
    >
    if (
      typeof claims.user !== 'number' ||
      typeof claims.stamp !== 'string' ||
      typeof claims.workspace !== 'string' ||
      typeof claims.expires !== 'number' ||
      claims.expires <= now
    )
      return undefined
    return claims as unknown as PreviewWorkspaceClaims
  } catch {
    return undefined
  }
}

/** The `Set-Cookie` value naming a workspace, or with none, clearing it. */
export function previewWorkspaceCookie(value: string | null, secure: boolean): string {
  const age = value === null ? '; Max-Age=0' : ''
  return `${PREVIEW_WORKSPACE_COOKIE}=${value ?? ''}; Path=/${age}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
}
