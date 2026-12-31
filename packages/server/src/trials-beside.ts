/**
 * Story 1220: the trials of packages that go on beside the timer's loop, and who due after them
 * goes live meanwhile. docs/workspaces.md, "The site's own code".
 */

/** What is known of one that is due and those due before it. */
export interface Turn {
  /** How many are due before it. */
  before: number
  /** Whether any of them changes packages. */
  packagesBefore: boolean
  /** Whether it changes packages itself. */
  packages: boolean
  /** Whether it changes anything one of them does. */
  inCommon: boolean
}

/** Whether it goes live now, past those before it, or after them. */
export function turnOf(turn: Turn): 'now' | 'passes' | 'waits' {
  if (turn.before === 0) return 'now'
  return turn.packagesBefore && !turn.packages && !turn.inCommon ? 'passes' : 'waits'
}

/** When it was last held up by a trial, or its time: what it is late from, for a site that was down. */
export const dueSince = (at: Date, waited: Date | undefined): Date =>
  waited && waited > at ? waited : at

/** The trials this server has going, each once by its key; `lateMs` late, one was missed. */
export function createTrialsBeside(lateMs: number) {
  const going = new Map<string, Promise<void>>()
  const waited = new Map<string, Date>()
  const missed = (key: string, at: Date, now: Date) =>
    now.getTime() - dueSince(at, waited.get(key)).getTime() > lateMs
  return {
    missed,
    has: (key: string) => going.has(key),
    /** Starts one, unless it is going. */
    start(key: string, work: () => Promise<void>): void {
      if (going.has(key)) return
      const done = work().finally(() => going.delete(key))
      going.set(key, done)
    },
    /** Says one that is due waited behind a trial at this time, unless it was missed already. */
    heldUp(key: string, at: Date, now: Date): void {
      if (!missed(key, at, now)) waited.set(key, now)
    },
    over: (key: string) => void waited.delete(key),
    /** Once each going now has ended. */
    settled: async () => void (await Promise.allSettled(going.values())),
  }
}

export type TrialsBeside = ReturnType<typeof createTrialsBeside>
