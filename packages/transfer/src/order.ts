/** Story 947: the order a bundle gives siblings, by the one rule its check and its import go by. */
import { normaliseUuid } from '@crombolo/core'
import type { NodeRow } from '@crombolo/data'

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
