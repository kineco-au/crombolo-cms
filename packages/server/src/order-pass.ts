/**
 * Story 756: what lets the browser of someone previewing in an app in to the temporary order its
 * cart makes (story 738), which is on Crombolo's own host, where that browser is previewing
 * nothing. The checkout address the app is given carries a pass: signed for one cart and one
 * place, minutes long, and used once. Using it leaves a cookie sent to the checkout and the
 * orders alone, naming a visit that holds the orders this browser made and nothing else.
 * docs/commerce.md, "From an app".
 */
import { SCRATCH_CHECKOUT_PATH } from '@crombolo/common'
import { hmac, sameSignature } from './preview-tokens.ts'

/** The query parameter a checkout address carries its pass in. */
export const ORDER_PASS_PARAM = 'pass'
/** How long a pass waits for its one use. */
export const ORDER_PASS_SECONDS = 10 * 60
/** The issuer a pass's id is used under, among single-use tokens. */
export const ORDER_PASS_ISSUER = 'crombolo:order-pass'
/** The cookie a used pass leaves. */
export const ORDER_VISIT_COOKIE = 'crombolo_order_visit'
/** What someone following a pass that opens nothing is told, whatever is wrong with it. */
export const ORDER_PASS_REFUSED = 'This checkout link has run out. Check out again from the shop.'

export interface OrderPass {
  /** The one cart it checks out. */
  cart: string
  /** The key of the workspace the app is previewing; absent, Main. */
  workspace?: string
  /** Its single-use id. */
  id: string
  /** Milliseconds since the epoch. */
  expires: number
}

/** The visit a used pass opened: whose orders are shown, and in which workspace. */
export interface OrderVisit {
  visit: string
  workspace?: string
}

/** A key for each purpose, so a pass, its cookie and a preview's tokens never verify as one another. */
const keyFor = (secret: string, purpose: 'pass' | 'visit') =>
  hmac(secret, `crombolo/order-${purpose}`)

const sign = (secret: string, purpose: 'pass' | 'visit', claims: object) => {
  const payload = Buffer.from(JSON.stringify(claims)).toString('base64url')
  return `${payload}.${hmac(keyFor(secret, purpose), payload)}`
}

function read(secret: string, purpose: 'pass' | 'visit', token: string) {
  const [payload, signature, ...rest] = token.split('.')
  if (!payload || !signature || rest.length > 0) return undefined
  if (!sameSignature(hmac(keyFor(secret, purpose), payload), signature)) return undefined
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString()) as Record<
      string,
      unknown
    >
    return claims.workspace === undefined || typeof claims.workspace === 'string'
      ? claims
      : undefined
  } catch {
    return undefined
  }
}

export const signOrderPass = (secret: string, pass: OrderPass): string => sign(secret, 'pass', pass)

/** The pass a token is; undefined for one that is changed or has run out. */
export function readOrderPass(
  secret: string,
  token: string,
  now = Date.now(),
): OrderPass | undefined {
  const claims = read(secret, 'pass', token)
  return typeof claims?.cart === 'string' &&
    typeof claims.id === 'string' &&
    typeof claims.expires === 'number' &&
    claims.expires > now
    ? (claims as unknown as OrderPass)
    : undefined
}

export const signOrderVisit = (secret: string, visit: OrderVisit): string =>
  sign(secret, 'visit', visit)

export function readOrderVisit(secret: string, value: string): OrderVisit | undefined {
  const claims = read(secret, 'visit', value)
  return typeof claims?.visit === 'string' ? (claims as unknown as OrderVisit) : undefined
}

/** The `Set-Cookie` value, for the browser's session: what the visit holds says when it ends. */
export const orderVisitCookie = (value: string, secure: boolean): string =>
  `${ORDER_VISIT_COOKIE}=${value}; Path=${SCRATCH_CHECKOUT_PATH.slice(0, SCRATCH_CHECKOUT_PATH.lastIndexOf('/') + 1)}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`
