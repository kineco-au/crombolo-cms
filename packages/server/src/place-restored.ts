/** Story 1298: the number an item has as a workspace restores it. docs/changes.md, "Restoring is a change". */

/** One below a parent, as a workspace leaves it. */
export interface Stands {
  key: string
  /** Whether the workspace gives it its place. One of Main's makes way at the publish, for one it gives. */
  given: boolean
  /** None for one the workspace moves there with no place: the publish puts it last. */
  at: number | null
}

/**
 * The numbers to give so that a publish leaves `wanted` in its order, `restored` straight after the
 * one before it. Those that stand right already keep theirs. Nothing where it goes last. Pure.
 */
export function numbersAround(
  wanted: readonly Stands[],
  restored: string,
  /** Numbers given to what is listed apart from these, as media folders are from files. */
  taken: ReadonlySet<number> = new Set(),
): Array<{ key: string; at: number }> {
  const own = wanted.findIndex(({ key }) => key === restored)
  if (own < 0 || own === wanted.length - 1) return []
  const lastNumbered = Math.max(
    own,
    wanted.findLastIndex(({ at }) => at !== null),
  )
  const numbers: Array<{ key: string; at: number }> = []
  let last = -1
  for (const { key, given, at } of wanted.slice(0, lastNumbered + 1)) {
    const stays =
      key !== restored && at !== null && (given ? at > last && !taken.has(at) : at >= last)
    if (stays) last = at
    else {
      do last += 1
      while (taken.has(last))
      numbers.push({ key, at: last })
    }
  }
  return numbers
}
