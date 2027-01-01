/**
 * How long a request may go without an answer (stories 607, 1237). One from nobody signed in to
 * the site keeps the server's own idle limit, which is there against slow connections.
 * docs/operations.md.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { tellingHeld } from '@crombolo/data'

/** Seconds a signed-in request is waited for before it is held to a limit again. */
export const LONGEST_SECONDS = 3600
/** Seconds it may then go without sending anything, and once it is answered. */
export const IDLE_SECONDS = 30

const waiting = new AsyncLocalStorage<() => void>()

/** Says the request being answered is from somebody signed in to the site. */
export const askedBySignedIn = (): void => waiting.getStore()?.()

/**
 * Answers a request, waited for once it is found to be somebody's; `limit` sets its limit, 0 for
 * none. Whoever it is from, it is waited for while another's transaction holds the database (story
 * 1257); with `onlyHeld`, for that alone.
 */
export async function mayWait<T>(
  limit: (seconds: number) => void,
  answer: () => T | Promise<T>,
  { onlyHeld = false }: { onlyHeld?: boolean } = {},
): Promise<T> {
  let longest: Timer | undefined
  const wait = () => {
    if (longest) return
    // Bun takes no limit past 255 seconds: a longer one is none, with one set again later.
    limit(0)
    longest = setTimeout(limit, LONGEST_SECONDS * 1000, IDLE_SECONDS)
    longest.unref()
  }
  try {
    return await tellingHeld(wait, () => (onlyHeld ? answer() : waiting.run(wait, answer)))
  } finally {
    if (longest) limit(IDLE_SECONDS)
    clearTimeout(longest)
  }
}
