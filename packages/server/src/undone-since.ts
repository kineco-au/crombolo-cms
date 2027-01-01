/** Story 1302: what is said where what stands in the way of an undo has been undone itself. */
import type { Difference } from '@crombolo/data'

/** An item, and a change that touched it after the one to be undone. */
export interface Later {
  key: string
  name: string
  change: string
}

/**
 * Those still to be undone first; and where there are none, those whose later change is undone
 * already, each item once: it isn't as it was all the same. Pure.
 */
export function undoneSince<T extends Later>(
  later: readonly T[],
  undoneBy: ReadonlyMap<string, { id: string }>,
): { standing: T[]; undone: T[] } {
  const undos = new Set([...undoneBy.values()].map(({ id }) => id))
  const standing = later.filter(({ change }) => !undos.has(change) && !undoneBy.has(change))
  if (standing.length > 0) return { standing, undone: [] }
  const undone = new Map(
    later.filter(({ change }) => undoneBy.has(change)).map((one) => [one.key, one]),
  )
  return { standing, undone: [...undone.values()] }
}

const SAYS: Record<Difference, (name: string) => string> = {
  access: (name) => `who can see "${name}" has changed since. Put that back first, then revert.`,
  name: (name) => `the name of "${name}" has changed since. Put it back first, then revert.`,
  place: (name) => `"${name}" has been moved since. Move it back first, then revert.`,
  unpublished: (name) =>
    `"${name}" has been unpublished since. Publish it again first, then revert.`,
  published: (name) => `"${name}" has been published since. Unpublish it first, then revert.`,
  text: (name) => `"${name}" has changed since. Put it back first, then revert.`,
}

/** A sentence for each thing that is different. Pure. */
export const cannotBeReverted = (name: string, differs: readonly Difference[]): string[] =>
  differs.map((what) => `Can't be reverted: ${SAYS[what](name)}`)
