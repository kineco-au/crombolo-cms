/**
 * What the sign-in page and the dialog shown when a session ends ask the server, and the words
 * for each refusal. It runs before anyone is signed in, so it imports nothing.
 */
const SECURITY = '/umbraco/management/api/v1/security/back-office'

export const NOT_RECOGNISED = 'Those credentials were not recognised.'
export const WRONG_CODE = 'That code is not right. Try the next one.'
const LOCKED = 'This account is locked or not approved.'
const UNREACHABLE = 'Could not reach the server.'

const post = (action, body) =>
  fetch(`${SECURITY}/${action}`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })

/**
 * Signs in with a password.
 *
 * @returns {Promise<{ signedIn?: true, twoFactor?: { provider?: string }, refused?: string }>}
 *   `twoFactor` when a code is wanted next
 */
export async function sendPassword(username, password) {
  try {
    const response = await post('login', { username, password })
    if (response.ok) return { signedIn: true }
    if (response.status === 402) {
      const challenge = await response.json().catch(() => ({}))
      return { twoFactor: { provider: challenge.enabledTwoFactorProviderNames?.[0] } }
    }
    if (response.status === 403) return { refused: LOCKED }
    if (response.status === 401) return { refused: NOT_RECOGNISED }
    return { refused: 'Sign-in failed. Please try again.' }
  } catch {
    return { refused: UNREACHABLE }
  }
}

/**
 * Sends the code a password was answered with a wish for.
 *
 * @returns {Promise<{ signedIn?: true, refused?: string, startOver?: true }>}
 *   `startOver` when the password has to be given again
 */
export async function sendCode(provider, code) {
  try {
    const response = await post('verify-2fa', { provider, code })
    if (response.ok) return { signedIn: true }
    if (response.status === 401)
      return { refused: 'That took too long. Sign in again.', startOver: true }
    if (response.status === 403) return { refused: LOCKED, startOver: true }
    return { refused: WRONG_CODE }
  } catch {
    return { refused: UNREACHABLE }
  }
}

/**
 * How the person signed in, which the server says only while their session lasts.
 *
 * @returns {Promise<{ password: boolean, provider: { id: string, name: string } | null } | undefined>}
 */
export async function askSignedInWith() {
  try {
    const response = await fetch(`${SECURITY}/signed-in-with`, { credentials: 'include' })
    return response.ok ? await response.json() : undefined
  } catch {
    return undefined
  }
}
