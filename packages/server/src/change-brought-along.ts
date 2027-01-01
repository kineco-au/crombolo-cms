/** Story 1279: what came out of the recycle bin below an item a change took out, which the change names and keeps no row of. */
import { normaliseUuid } from '@crombolo/core'
import type { PagePlace, TransferChange } from '@crombolo/data'

export interface Brought {
  key: string
  kind: string
  /** The item it came out with. */
  top: string
}

/** What came out with each item the change took out of the bin, parents first, but for what has a row of its own. */
export function broughtAlong(
  rows: ReadonlyArray<Pick<TransferChange, 'nodeKey' | 'kind'>>,
  places: ReadonlyMap<string, { before: PagePlace; after: PagePlace }>,
): Brought[] {
  const seen = new Set(rows.map(({ nodeKey }) => normaliseUuid(nodeKey)))
  const out: Brought[] = []
  for (const { nodeKey, kind } of rows) {
    const top = normaliseUuid(nodeKey)
    const place = places.get(top)
    if (!place?.before.trashed || place.after.trashed) continue
    for (const key of (place.before.along ?? []).map(normaliseUuid)) {
      if (seen.has(key)) continue
      seen.add(key)
      out.push({ key, kind, top })
    }
  }
  return out
}

/** A change's rows, and after each what came out with it, as the version it had then. */
export function withAlong(
  rows: readonly TransferChange[],
  came: readonly Brought[],
  versions: ReadonlyMap<string, number>,
): TransferChange[] {
  const under = Map.groupBy(came, ({ top }) => top)
  return rows.flatMap((row) => [
    row,
    ...(under.get(normaliseUuid(row.nodeKey)) ?? []).map(({ key, kind }): TransferChange => {
      const version = versions.get(key) ?? null
      return {
        id: row.id,
        runId: row.runId,
        nodeKey: key,
        kind,
        action: 'unrecycle',
        beforeEventId: version,
        beforePublishedEventId: null,
        eventId: version,
      }
    }),
  ])
}
