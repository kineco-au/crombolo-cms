/**
 * How the person using this page signed in, asked for each time a session starts and kept in
 * memory alone, for the dialog shown when it ends (story 809). Undefined when not known.
 */
import { askSignedInWith } from './requests.js'

let known
let asked = 0

export const signedInWith = () => known

/** Follows the client's `isAuthorized`: what was known goes when a session starts, not when one ends. */
export async function sessionChanged(authorized, ask = askSignedInWith) {
  if (!authorized) return
  asked += 1
  const mine = asked
  known = undefined
  const answer = await ask()
  if (mine === asked) known = answer
}

/**
 * What the dialog asks for first: the password, a provider's button, or the button that opens the
 * sign-in page, where there was no session or how it was signed in is not known.
 *
 * @returns {'password' | 'provider' | 'page'}
 */
export function asksFor({ timedOut, means, userName }) {
  if (!timedOut) return 'page'
  if (means?.password && userName) return 'password'
  return means?.provider ? 'provider' : 'page'
}
