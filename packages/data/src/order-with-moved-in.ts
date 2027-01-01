/** Story 1301: an order made in a workspace, with what the workspace moves or restores there. docs/workspaces.md, "How it is stored". */

/** One below a parent, in the order a workspace leaves them. */
export interface Below {
  key: string
  /** The workspace moves it there, or brings it out of the recycle bin. */
  moved: boolean
  /** None for one moved there that goes last. */
  at: number | null
}

/**
 * All that is below a parent, numbered from 0 as `named` orders them. One moved there that isn't
 * named goes after the one it follows in `below`, and one that goes last has no number still. One
 * named comes before another at its number. Pure.
 */
export function orderWithMovedIn(
  below: readonly Below[],
  named: ReadonlyMap<string, number>,
): Array<{ key: string; sortOrder: number }> {
  const here = new Set(below.map(({ key }) => key))
  const own = below.filter(({ key, moved }) => !moved || named.has(key)).map(({ key }) => key)
  const placed = new Map(below.map(({ key, at }) => [key, at]))
  const placeOf = (key: string) => named.get(key) ?? placed.get(key) ?? Number.MAX_SAFE_INTEGER
  // One it moves away is listed below its parent still, so an order names it.
  const order = [...own, ...[...named.keys()].filter((key) => !here.has(key))].sort(
    (a, b) => placeOf(a) - placeOf(b) || Number(named.has(b)) - Number(named.has(a)),
  )
  for (const [n, { key, moved, at }] of below.entries())
    if (moved && at !== null && !named.has(key)) {
      const before = below[n - 1]
      order.splice(before ? order.indexOf(before.key) + 1 : 0, 0, key)
    }
  return order.map((key, sortOrder) => ({ key, sortOrder }))
}
