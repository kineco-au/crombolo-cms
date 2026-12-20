/** Story 696: the answers a merge's choices are sent with, and the Inbox's line about them. */

/** The Inbox's line under a request's choices once someone changed them. */
export const changedBy = (person) => `Changed by ${person.name}`

/** Each choice at its option where the request holds one, else at its default. Pure. */
export function picksOf(choices) {
  return Object.fromEntries((choices ?? []).map((c) => [c.key, c.option ?? c.default]))
}

/** The answers to send: only when some choice is declared. Pure. */
export const choicesBody = (choices, picks) =>
  choices?.length > 0 ? { choices: { ...picksOf(choices), ...picks } } : {}
