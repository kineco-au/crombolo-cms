/** Story 1302: what an undo leaves in the recycle bin, decided from what was read of each item. Pure. */
import type { NodeRow } from '@crombolo/data'

/** What is read of an item the change touched. */
export interface Touched {
  key: string
  row: { action: string }
  node: Pick<NodeRow, 'id' | 'path' | 'trashed'> | undefined
  /** It goes back to where it was, outside what the undo leaves in the bin. */
  backTo?: unknown
  /** Deleted for good, and made again. */
  remake?: unknown
  /** It was in the recycle bin before the change. */
  wasInBin: boolean
  /** Deleted for good by the undo. */
  forGood?: true
}

const inside = (node: Pick<NodeRow, 'id' | 'path'>, of: ReadonlySet<number>): boolean =>
  node.path.split(',').some((id) => Number(id) !== node.id && of.has(Number(id)))

/** Those that come out of the recycle bin by themselves, by node, with what is in them. */
const comingOut = (items: readonly Touched[]): Set<number> =>
  new Set(
    items.flatMap(({ row, node, backTo, wasInBin }) =>
      row.action === 'recycle' && !wasInBin && backTo && node?.trashed ? [node.id] : [],
    ),
  )

/**
 * Those that would come out of the bin only with what they are in: what the change made there, and
 * what it took there out of the bin. Each goes to the bin by itself.
 */
export function binnedApart(items: readonly Touched[]): Set<string> {
  const out = comingOut(items)
  return new Set(
    items.flatMap(({ key, row, node, remake, wasInBin, forGood }) =>
      node?.trashed &&
      !remake &&
      !forGood &&
      (row.action === 'create' || wasInBin) &&
      inside(node, out)
        ? [key]
        : [],
    ),
  )
}

/**
 * Of what is below one that comes out of the bin, parents first, what stays in there with those of
 * `apart`: all below them, but what was put in them from elsewhere (`movedIn`), with what is in that.
 */
export function stayingIn(
  below: ReadonlyArray<Pick<NodeRow, 'id' | 'parentId'>>,
  apart: ReadonlySet<number>,
  movedIn: (id: number) => boolean,
): Set<number> {
  const stays = new Set(apart)
  for (const { id, parentId } of below) if (stays.has(parentId) && !movedIn(id)) stays.add(id)
  return stays
}

/** Whether undoing it only puts things back within the recycle bin: there is nothing to publish. */
export function onlyWithinBin(items: readonly Touched[]): boolean {
  const apart = binnedApart(items)
  return (
    items.length > 0 &&
    items.every(
      ({ key, row, node, remake, wasInBin }) =>
        wasInBin &&
        (remake !== undefined ||
          (row.action === 'update' && node?.trashed === true && !apart.has(key))),
    )
  )
}

/**
 * Those an undo put back in the recycle bin, which undoing it deletes from there again: `back`, those
 * that the change before it deleted from the bin, and what went with them.
 */
export function goneAgain(items: readonly Touched[], back: ReadonlySet<string>): Set<string> {
  const made = items.filter(({ row, node }) => row.action === 'create' && node?.trashed)
  const tops = new Set(made.flatMap(({ key, node }) => (node && back.has(key) ? [node.id] : [])))
  return new Set(
    made.flatMap(({ key, node }) =>
      node && (tops.has(node.id) || inside(node, tops)) ? [key] : [],
    ),
  )
}

/** Those of them that are in none of the others. */
export function outermost<T extends Pick<Touched, 'node'>>(items: readonly T[]): T[] {
  const ids = new Set(items.flatMap(({ node }) => (node ? [node.id] : [])))
  return items.filter(({ node }) => !node || !inside(node, ids))
}
