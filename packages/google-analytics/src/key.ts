/**
 * A service account's key (story 625), read from Google's JSON or that JSON as base64, and the
 * access tokens it is traded for. docs/analytics.md, "Setting up Google Analytics".
 */
import { type AnalyticsCall, AnalyticsError } from '@crombolo/core'
import { importPKCS8, SignJWT } from 'jose'

export const NAME = 'Google Analytics'
export const GOOGLE_TOKEN_ADDRESS = 'https://oauth2.googleapis.com/token'
/** Reading figures and nothing else. */
export const GOOGLE_ANALYTICS_SCOPE = 'https://www.googleapis.com/auth/analytics.readonly'

/** How long before a token runs out it is asked for again. */
const EARLY_MS = 5 * 60_000

export interface ServiceAccountKey {
  email: string
  privateKey: string
  keyId?: string
}

const refusedKey = (message: string) => new AnalyticsError(NAME, 'key', message)

/** The key given, as Google's JSON or as base64 of it. Pure; its errors never hold the key. */
export function serviceAccountKey(given: string): ServiceAccountKey {
  const json = given.trim().startsWith('{') ? given : Buffer.from(given, 'base64').toString('utf8')
  let found: Record<string, unknown> | null
  try {
    found = JSON.parse(json)
  } catch {
    throw refusedKey('The service account key is not the JSON Google gives.')
  }
  const { type, client_email: email, private_key: privateKey, private_key_id: keyId } = found ?? {}
  if (type !== 'service_account' || typeof email !== 'string' || typeof privateKey !== 'string')
    throw refusedKey('The key is not a service account’s.')
  return { email, privateKey, ...(typeof keyId === 'string' ? { keyId } : {}) }
}

async function assertion(key: ServiceAccountKey, now: number): Promise<string> {
  const at = Math.floor(now / 1000)
  try {
    return await new SignJWT({ scope: GOOGLE_ANALYTICS_SCOPE })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT', ...(key.keyId ? { kid: key.keyId } : {}) })
      .setIssuer(key.email)
      .setAudience(GOOGLE_TOKEN_ADDRESS)
      .setIssuedAt(at)
      .setExpirationTime(at + 3600)
      .sign(await importPKCS8(key.privateKey, 'RS256'))
  } catch {
    throw refusedKey('The key is not a service account’s.')
  }
}

/** Sends a request to Google, saying plainly when it could not be reached. */
export async function ask(
  call: AnalyticsCall,
  address: string,
  init: RequestInit,
): Promise<{ response: Response; body: Record<string, unknown> }> {
  let response: Response
  try {
    response = await call.fetch(address, { ...init, signal: call.signal })
  } catch (error) {
    if (call.signal.aborted) throw error
    throw new AnalyticsError(NAME, 'down', `${NAME} could not be reached.`)
  }
  const body = ((await response.json().catch(() => null)) ?? {}) as Record<string, unknown>
  if (response.status === 429)
    throw new AnalyticsError(NAME, 'busy', `${NAME} has had too many requests.`)
  if (response.status >= 500) throw new AnalyticsError(NAME, 'down', `${NAME} is not answering.`)
  return { response, body }
}

/** Access tokens for a key, each kept until shortly before it runs out. */
export function accessTokens(given: string, address: string) {
  let kept: { token: string; until: number } | undefined
  return {
    forget() {
      kept = undefined
    },
    async token(call: AnalyticsCall): Promise<string> {
      if (kept && Date.now() < kept.until) return kept.token
      const { response, body } = await ask(call, address, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
          assertion: await assertion(serviceAccountKey(given), Date.now()),
        }).toString(),
      })
      if (response.ok && typeof body.access_token === 'string') {
        const lasts = Number(body.expires_in ?? 0) * 1000
        kept = { token: body.access_token, until: Date.now() + lasts - EARLY_MS }
        return body.access_token
      }
      if (/\biat\b|\bexp\b|timeframe/i.test(String(body.error_description ?? '')))
        throw refusedKey('Google refused the service account key: the server’s clock is wrong.')
      throw refusedKey(
        'Google refused the service account key. It may be disabled or deleted, or blocked by your organisation.',
      )
    },
  }
}
