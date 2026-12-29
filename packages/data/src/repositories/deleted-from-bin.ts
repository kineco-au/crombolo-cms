/** What the change that moved an item to the recycle bin keeps once it is deleted there (story 931). */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { ChangeRepository } from './changes.ts'
import type { DocumentRepository, ServedAgain } from './documents.ts'
import { type KeptLimits, keptLimits } from './kept-limits.ts'
import type { NodeRepository, NodeRow } from './nodes.ts'
import {
  binnedIn,
  keptBelow,
  keptVersions,
  type RemovedWith,
  removedWith,
} from './removed-below.ts'
import { TransferRunRepository } from './transfer-runs.ts'

/** The item of the recycle bin's own that this one is, or is below. */
async function topInBin(nodes: NodeRepository, node: NodeRow): Promise<NodeRow | undefined> {
  const top = node.path
    .split(',')
    .map(Number)
    .find((id) => id > 0)
  return top === undefined || top === node.id ? node : nodes.byId(top)
}

/** The change that moved something in the recycle bin there, or moved what it is below. */
export async function changeThatBinned(
  db: Db,
  nodes: NodeRepository,
  node: NodeRow,
): Promise<string | undefined> {
  const top = await topInBin(nodes, node)
  return top && new ChangeRepository(db).binnedBy(top.key)
}

/**
 * As something in the recycle bin is deleted for good, it and what is below it go in the change that
 * moved it there, or moved what it is below, where there is one, so undoing that brings all back.
 */
export async function keepBelowInBin(
  db: Db,
  repo: DocumentRepository,
  node: NodeRow,
): Promise<void> {
  const top = await topInBin(repo.nodes, node)
  if (!top) return
  const changes = new ChangeRepository(db)
  const change = await changes.binnedBy(top.key)
  if (!change) return
  const [topKey, own] = [normaliseUuid(top.key), normaliseUuid(node.key)]
  const kept = await changes.topKept(change, topKey)
  const beyond = kept?.limits && standsOver(kept.limits)
  const binned = binnedIn(await changes.itemsOf(change, { pages: true }))
  const inside = top.id !== node.id

  // The bin takes a branch down and leaves its versions: they are read as they were served.
  const stood: ServedAgain[] = [...binned.values()].filter((item) => !item.was)
  if (!inside && kept?.stood)
    stood.push({
      key: topKey,
      head: kept.stood.head ?? null,
      published: kept.stood.published ?? null,
      served: kept.stood.served,
    })
  // A Library item has a row of its own in the change, in a folder too, not one below the folder.
  const row = (inside ? !binned.has(own) : !kept?.stood) ? await rowOf(db, change, own) : undefined
  if (row)
    stood.push({
      key: own,
      head: row.beforeEventId,
      published: row.beforePublishedEventId,
      served: row.servedBefore ?? [],
    })
  const { below, was, versions } = await repo.readAsServed(node, stood, async () => {
    const limitsOf = async (some: readonly NodeRow[]) => {
      const out = new Map<string, KeptLimits>()
      const rest = some.filter((row) => {
        const item = binned.get(normaliseUuid(row.key))
        if (item?.limits) out.set(normaliseUuid(row.key), item.limits)
        return !item
      })
      // Where the change does not say who might see the one at the top, it can't of those below.
      if (beyond && rest.length > 0)
        for (const [key, each] of await keptLimits(db, rest, { beyond })) out.set(key, each)
      return out
    }
    const below = await keptBelow(db, repo, node, limitsOf)
    const was = inside
      ? await removedWith(repo, own, (await limitsOf([node])).get(own))
      : await repo.asRemoved(own)
    const versions = inside ? [] : await keptVersions(repo, own)
    return { below, was, versions }
  })
  const asKept = (key: string, now: RemovedWith) => {
    const kept = binned.get(key)
    return { key, was: kept?.was ? { ...kept.was, limits: kept.limits } : now }
  }
  const items = below.items.map(({ key, was }) => asKept(key, was))
  if (inside && was) items.unshift(asKept(own, was as RemovedWith))
  // A text it was given in the bin is what comes back, over what was live (story 1060).
  const head = kept?.stood?.head ?? row?.beforeEventId ?? null
  const changed = !inside && head !== null && (await repo.eventMarkers(own))?.head !== head
  await changes.keptWith(
    change,
    topKey,
    { ...below, items },
    inside || !was
      ? {}
      : {
          ...(versions.length > 0 ? { versions } : {}),
          ...(changed ? { values: was.values, variants: was.variants } : {}),
          // Read from the bin, where it is in nothing: it goes back to where it was.
          ...(was.live && kept
            ? { live: { ...was.live, parentKey: kept.parentKey, sortOrder: kept.sortOrder } }
            : {}),
        },
  )
}

const rowOf = async (db: Db, change: string, key: string) =>
  (await new TransferRunRepository(db).changes(change)).find(
    (row) => row.action === 'recycle' && normaliseUuid(row.nodeKey) === key,
  )

/** The rule an item gave what was below it: its own, or the one above. Pure. */
const standsOver = ({ access, media }: KeptLimits): KeptLimits => ({
  ...(access ? { access: { own: null, above: access.own ?? access.above } } : {}),
  ...(media ? { media: { ...media, own: null, above: media.own ?? media.above } } : {}),
})
