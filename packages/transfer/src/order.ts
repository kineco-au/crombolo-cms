/** Story 947: the order a bundle gives siblings, by the one rule its check and its import go by. */
import { normaliseUuid } from '@crombolo/core'
import type { DocumentRepository, NodeRow } from '@crombolo/data'

/** Rows in the order they are shown. Pure. */
export const asShown = (rows: readonly NodeRow[]): NodeRow[] =>
  [...rows].sort((a, b) => a.sortOrder - b.sortOrder || a.id - b.id)

/** `rows` in the bundle's order: two it gives one place stay as they stand here. Pure. */
export function inBundleOrder(
  rows: readonly NodeRow[],
  nodes: ReadonlyArray<{ key: string; sortOrder: number }>,
): NodeRow[] {
  const at = new Map(nodes.map((node) => [normaliseUuid(node.key), node.sortOrder]))
  const place = (row: NodeRow) => at.get(normaliseUuid(row.key)) ?? 0
  return asShown(rows).sort((a, b) => place(a) - place(b))
}

/**
 * Story 425: `now` with a key put where it stands among its siblings: after the nearest one before
 * it in `wanted` that is there, else before the nearest after it; undefined where none is. Pure.
 */
export function placedIn(
  now: readonly string[],
  key: string,
  wanted: readonly string[],
): string[] | undefined {
  const at = wanted.indexOf(key)
  const rest = now.filter((k) => k !== key)
  const before = wanted
    .slice(0, at)
    .reverse()
    .find((k) => rest.includes(k))
  const after = before ? undefined : wanted.slice(at + 1).find((k) => rest.includes(k))
  if (!before && !after) return undefined
  const index = before ? rest.indexOf(before) + 1 : rest.indexOf(after as string)
  return [...rest.slice(0, index), key, ...rest.slice(index)]
}

/** `now` with those `wanted` names in its order, in the places they hold; the rest stay. Pure. */
export function reordered(now: readonly string[], wanted: readonly string[]): string[] {
  const there = new Set(now)
  const next = wanted.filter((key) => there.has(key))
  const named = new Set(next)
  let at = 0
  return now.map((key) => (named.has(key) ? (next[at++] as string) : key))
}

/** `wanted` in the places `rows` hold, each after the one before it. Pure. */
export function inTheirPlaces(
  rows: readonly NodeRow[],
  wanted: readonly NodeRow[],
): Array<{ key: string; sortOrder: number }> {
  let last = Number.NEGATIVE_INFINITY
  const places = asShown(rows).map((row) => {
    last = Math.max(row.sortOrder, last + 1)
    return last
  })
  return wanted.map((row, index) => ({ key: row.key, sortOrder: places[index] as number }))
}

/**
 * `items` with those going back, `at` their numbers, each at its own among the rest: what has taken
 * that number since comes after it (story 1059). Undefined where nothing has. Pure.
 */
export function givingWay<T extends { key: string; sortOrder: number }>(
  items: readonly T[],
  at: ReadonlyMap<string, number>,
): Array<{ item: T; sortOrder: number }> | undefined {
  const back = (item: T) => at.has(normaliseUuid(item.key))
  const taken = new Set(at.values())
  if (!items.some((item) => !back(item) && taken.has(item.sortOrder))) return undefined
  const place = (item: T) => at.get(normaliseUuid(item.key)) ?? item.sortOrder
  let last = Number.NEGATIVE_INFINITY
  return [...items]
    .sort((a, b) => place(a) - place(b) || Number(back(b)) - Number(back(a)))
    .map((item) => {
      last = Math.max(place(item), last + 1)
      return { item, sortOrder: last }
    })
}

/** Puts what a revert brings back at its own numbers beneath a parent, the rest giving way to it. */
export async function sortedBack(
  repo: DocumentRepository,
  parentKey: string | null,
  places: ReadonlyArray<{ key: string; sortOrder: number }>,
): Promise<void> {
  // One that is not there keeps none of the others from its place.
  if ((await repo.sort(parentKey, places)) === 'notFound')
    for (const place of places) await repo.sort(parentKey, [place])
  const { items } = await repo.children(parentKey, 0, 1_000_000)
  const order = givingWay(
    items,
    new Map(places.map(({ key, sortOrder }) => [normaliseUuid(key), sortOrder])),
  )
  if (order)
    await repo.sort(
      parentKey,
      order.map(({ item, sortOrder }) => ({ key: item.key, sortOrder })),
    )
}
