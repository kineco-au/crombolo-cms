/** When what a queue could not do is tried again, and what a run of one came to. */

/** Attempts before a run is left for a person to look at. */
export const MAX_ATTEMPTS = 5
/** How long after each failed attempt to try again. */
const BACKOFF_MS = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000]

/** A delivery a node took and never finished is let go after this long: that node died. */
export const DELIVERY_STALE_AFTER_MS = 15 * 60_000

export interface RunReport {
  claimed: number
  done: number
  retrying: number
  failed: number
}

/** When to try again after this many attempts, or undefined to give up. */
export function retryAfter(attempts: number, now: Date): Date | undefined {
  if (attempts >= MAX_ATTEMPTS) return undefined
  const delay = BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)] ?? 60_000
  return new Date(now.getTime() + delay)
}
