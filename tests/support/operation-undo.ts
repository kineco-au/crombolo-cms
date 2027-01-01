/**
 * Story 1119: an undo in Main makes a change that waits, and its publish is an operation of its own,
 * so that others may come between the two.
 */

/** Asks for the undo, and leaves what that makes to be published by a later step. */
export const LEAVE_UNDO = 'ask to undo'
/** Publishes the undo that an earlier step asked for of the same step. */
export const PUBLISH_UNDO = 'publish the undo of'

/** One seed in three leaves an undo of Main's to be published some steps later. */
export const leavesUndoIn = (seed: number) => seed % 3 === 1

interface Undoing {
  id: number
  place: string
  operation: string
  undoes?: number
}

/** The first undo in Main asked for where it was, and published `later` steps after it. */
export function withUndoLeft<S extends { steps: Undoing[] }>(sequence: S, later: number): S {
  const at = sequence.steps.findIndex((s) => s.operation === 'undo' && s.place === 'published')
  if (at < 0) return sequence
  const undo = sequence.steps[at] as Undoing
  const steps = sequence.steps.with(at, { ...undo, operation: LEAVE_UNDO })
  steps.splice(at + 1 + later, 0, { ...undo, id: 1119, operation: PUBLISH_UNDO })
  return { ...sequence, steps }
}
