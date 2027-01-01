/** Story 1302: what is said where what stands in the way of an undo has been undone itself. */
import type { ChangeNamed } from '@crombolo/data'

/** An item, and a change that touched it after the one to be undone. */
export interface Later {
  name: string
  change: string
  called: string | null
}

/**
 * Those still to be undone first; and where there are none, a sentence for each that is undone
 * already, with its undo. Pure.
 */
export function undoneSince<T extends Later>(
  later: readonly T[],
  undoneBy: ReadonlyMap<string, ChangeNamed>,
): { standing: T[]; undone: string[] } {
  const undos = new Set([...undoneBy.values()].map(({ id }) => id))
  const standing = later.filter(({ change }) => !undos.has(change) && !undoneBy.has(change))
  if (standing.length > 0) return { standing, undone: [] }
  const said = new Set(
    later
      .filter(({ change }) => undoneBy.has(change))
      .map(({ name, change, called }) => {
        const undo = undoneBy.get(change) as ChangeNamed
        return `Nothing to undo: "${called ?? change}" changed "${name}" after this, and "${undo.name ?? undo.id}" has undone that already.`
      }),
  )
  return { standing, undone: [...said] }
}
