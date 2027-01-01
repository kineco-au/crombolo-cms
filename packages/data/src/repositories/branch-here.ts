/** The shape and order of a branch as a workspace has it, from what was read (story 1265). */

/** Those that are below `top` through others of `rows`, by what each is directly in. */
export function childrenByParent<T extends { id: number; ids: readonly number[] }>(
  top: number,
  rows: readonly T[],
): Map<number, T[]> {
  // One moved into what Main has since moved into it is named twice: it is where Main has it.
  const all = Map.groupBy(rows, ({ id, ids }) => ids[ids.indexOf(id) - 1])
  const inside = new Map<number, T[]>()
  const left = [top]
  for (let parent = left.pop(); parent !== undefined; parent = left.pop()) {
    const items = all.get(parent)
    if (!items || inside.has(parent)) continue
    inside.set(parent, items)
    left.push(...items.map(({ id }) => id))
  }
  return inside
}

/** `items` by the numbers `placed` gives them: one moved there without a number goes last. */
export function inPlacedOrder<T extends { id: number; parentId: number; sortOrder: number }>(
  items: readonly T[],
  placed: ReadonlyArray<{ id: number; sortOrder: number }>,
  parentId: number,
): T[] {
  const given = new Map(placed.map(({ id, sortOrder }) => [id, sortOrder]))
  const at = (item: T) =>
    given.get(item.id) ?? (item.parentId === parentId ? item.sortOrder : Number.MAX_SAFE_INTEGER)
  return [...items].sort((a, b) => at(a) - at(b) || a.id - b.id)
}
