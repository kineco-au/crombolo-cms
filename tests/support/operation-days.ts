/**
 * Story 1152: the days of the recycle bin pass on a site, as a step of a sequence: what is in the
 * bin then goes, and nothing else is as it was not.
 */
import type { State } from './operation-rules.ts'
import type { OperationsSite } from './workspace-operations.ts'

const DAY = 86_400_000

/** The step, as it is printed and kept: `Main: the days pass`. */
export const DAYS_PASS = 'the days pass'

/** Has them pass; what is said is what was due and stayed. */
export async function daysPass(s: OperationsSite): Promise<string[]> {
  const { passed } = await s.h.server.jobs.runBinExpiry(new Date(Date.now() + 31 * DAY))
  return passed.map((key) => `${key} stayed in the bin past its days`)
}

/** Main as it is to be after it. Pure. */
export const emptied = (state: State): State =>
  new Map([...state].filter(([, item]) => !item.binned))
