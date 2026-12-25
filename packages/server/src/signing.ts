/**
 * What the site signs for its visitors: where an action's answer waits out a redirect, in a
 * cookie, and an address kept as a salted hash. Synchronous, with `Bun.CryptoHasher`, as a
 * form is signed while its page renders.
 */
import { type Db, ensureKeyValue } from '@crombolo/data/store'

/** Long enough to survive the redirect, short enough not to linger. */
const FLASH_SECONDS = 60
const SIGNING_KEY = 'crombolo/formTokenKey'
/** A payload larger than this keeps the messages and drops the typed values. */
const MAX_FLASH_BYTES = 3500

function hmac(secret: string, payload: string): string {
  const hasher = new Bun.CryptoHasher('sha256', secret)
  hasher.update(payload)
  return hasher.digest('base64url')
}

/** Constant-time comparison of two base64url digests of one size. */
function sameSignature(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let difference = 0
  for (let i = 0; i < a.length; i++) difference |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return difference === 0
}

/** The per-site signing key, created once and kept so it survives a restart. */
export async function formSigningSecret(db: Db): Promise<string> {
  return ensureKeyValue(db, SIGNING_KEY, () => crypto.randomUUID())
}

/**
 * A signed, timestamped flash cookie's value, trimmed by each of `fallbacks`
 * in turn while it is over the size a cookie can safely hold (story 219).
 */
export function writeSignedFlash(
  secret: string,
  payload: object,
  fallbacks: readonly object[] = [],
): string {
  let current = { ...payload, at: Date.now() }
  let json = JSON.stringify(current)
  for (const trim of fallbacks) {
    if (json.length <= MAX_FLASH_BYTES) break
    current = { ...current, ...trim }
    json = JSON.stringify(current)
  }
  const body = Buffer.from(json).toString('base64url')
  return `${body}.${hmac(secret, body)}`
}

/** A flash cookie's payload when its signature holds and it is fresh. */
export function readSignedFlash<T>(secret: string, cookie: string | undefined): T | undefined {
  if (!cookie) return undefined
  const [body, signature] = cookie.split('.')
  if (!body || !signature) return undefined
  if (!sameSignature(hmac(secret, body), signature)) return undefined
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T & { at: number }
    if (Date.now() - parsed.at > FLASH_SECONDS * 1000) return undefined
    return parsed
  } catch {
    return undefined
  }
}

/** A salted hash, never an address: enough to rate-limit, not a liability. */
export function hashIp(secret: string, ip: string | undefined): string | null {
  if (!ip) return null
  return hmac(secret, `ip|${ip}`).slice(0, 32)
}

/** Whether the caller wants JSON rather than a redirect back to the page. */
export function wantsJson(request: Request): boolean {
  if (request.headers.get('x-requested-with') === 'fetch') return true
  const accept = request.headers.get('accept') ?? ''
  // `text/html` anywhere means a browser navigation, whatever else it will take.
  return accept.includes('application/json') && !accept.includes('text/html')
}
