/**
 * What was below an item deleted for good (story 931), kept by the change that deleted it, each as
 * an item of its own beside the one at the top. docs/changes.md, "What was below it".
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { inChunks, ReadAhead } from '../read-ahead.ts'
import type { ChangeItemInput } from './changes.ts'
import type { ContentKind, DocumentRepository, KeptVersion, RemovedItem } from './documents.ts'
import { type KeptLimits, keptLimits } from './kept-limits.ts'
import type { NodeRow } from './nodes.ts'
import type { PageMarkers, ServedLanguage } from './served-before.ts'

/** The `class` of a change's item that was below what the change deleted. */
export const REMOVED_BELOW = 'below'

/** An item deleted for good, with what it served. */
export interface RemovedWith extends RemovedItem {
  kind: ContentKind
  served: ServedLanguage[]
  limits?: KeptLimits
  /** A media item's versions, the oldest first (story 943). */
  versions?: KeptVersion[]
  /** Its change made it too (story 959). */
  madeHere?: true
}

/** The item at the top of what was deleted. */
export type RemovedTop = RemovedItem & {
  /** Its change made it too, so an undo has nowhere to bring it back to (story 959). */
  madeHere?: true
  /** What was below it is kept too. A change of an earlier release does not say so. */
  below?: true
  /** What was in the recycle bin already, and came from this item or from below it, by key. */
  inBin?: string[]
  /** Its versions as the recycle bin found it (story 934). */
  stood?: PageMarkers
  /** Kept where its change has no row of what it served. */
  served?: ServedLanguage[]
  /** Who may see it, its hostnames and whether it had a schedule. A change of an earlier release does not say. */
  limits?: KeptLimits
  versions?: KeptVersion[]
}

export interface KeptBelow {
  items: Array<{ key: string; was: RemovedWith }>
  inBin: string[]
}

/** The versions a change keeps of an item it deletes: those of media (story 943). */
export const keptVersions = async (
  repo: DocumentRepository,
  key: string,
): Promise<KeptVersion[]> => (repo.kind === 'media' ? repo.versionsKept(key) : [])

/** An item as it is, to be put back once it is deleted. */
export async function removedWith(
  repo: DocumentRepository,
  key: string,
  limits: KeptLimits | undefined,
): Promise<RemovedWith | undefined> {
  const was = await repo.asRemoved(key)
  const versions = was ? await keptVersions(repo, key) : []
  return (
    was && {
      ...was,
      isTrashed: false,
      kind: repo.kind,
      served: (await repo.eventMarkers(key))?.served ?? [],
      ...(limits ? { limits } : {}),
      ...(versions.length > 0 ? { versions } : {}),
    }
  )
}

/** Items of Main's as they are, by key, in their order. */
export async function removedAll(
  repo: DocumentRepository,
  rows: readonly NodeRow[],
  limits: (rows: readonly NodeRow[]) => Promise<ReadonlyMap<string, KeptLimits>>,
): Promise<KeptBelow['items']> {
  const items: KeptBelow['items'] = []
  for (const some of inChunks(rows)) {
    const pages = new ReadAhead()
    pages.expect(
      'id',
      some.map((row) => row.id),
    )
    pages.expect(
      'key',
      some.map((row) => normaliseUuid(row.key)),
    )
    const reader = repo.reading({ pages })
    const limited = await limits(some)
    for (const row of some) {
      const key = normaliseUuid(row.key)
      const was = await removedWith(reader, key, limited.get(key))
      if (was) items.push({ key, was })
    }
  }
  return items
}

/** A folder of the Library or of the blueprints as the change that took it keeps it. */
export const asRemovedFolder = (folder: {
  key: string
  name: string
  parentKey: string | null
}) => ({
  key: folder.key,
  parentKey: folder.parentKey,
  isTrashed: false,
  variants: [{ culture: null, segment: null, name: folder.name }],
  values: [],
})

/** The item a change keeps of a folder it takes. */
export const keptFolder = (folder: Parameters<typeof asRemovedFolder>[0]): ChangeItemInput => ({
  path: `pages/${normaliseUuid(folder.key)}`,
  kind: 'page',
  class: 'none',
  before: JSON.stringify(asRemovedFolder(folder)),
  after: null,
})

/** What is in the recycle bin from an item, or from below it, by key. */
export async function inBinFrom(db: Db, node: NodeRow): Promise<string[]> {
  const binned = await db.q
    .selectFrom('document as d')
    .innerJoin('node as n', 'n.id', 'd.node_id')
    .innerJoin('node as from', 'from.id', 'd.original_parent_id')
    .select('n.unique_id')
    .where('n.trashed', '=', db.dialect.boolValue(true) as boolean)
    .where('n.workspace_id', 'is', null)
    .where('n.node_object_type', '=', node.objectType)
    .where('n.path', 'not like', `${node.path},%`)
    .where((eb) => eb.or([eb('from.id', '=', node.id), eb('from.path', 'like', `${node.path},%`)]))
    .where('n.id', '<>', node.id)
    .orderBy('n.id')
    .execute()
  return binned.map((row) => normaliseUuid(String(row.unique_id)))
}

/**
 * Everything of Main's below an item, parents first, and what is in the bin from there. `limits`
 * answers who may see some of them, read before anything was taken from them.
 */
export async function keptBelow(
  db: Db,
  repo: DocumentRepository,
  node: NodeRow,
  limits: (rows: readonly NodeRow[]) => Promise<ReadonlyMap<string, KeptLimits>> = (some) =>
    keptLimits(db, some),
): Promise<KeptBelow> {
  const rows = await repo.nodes.below(node, [node.objectType as string])
  return { items: await removedAll(repo, rows, limits), inBin: await inBinFrom(db, node) }
}

/** The `class` of a change's item that went to the recycle bin below what the change moved there. */
export const BINNED_BELOW = 'binned'

/** An item as the recycle bin found it (story 934): its versions stay, so they are named. */
export interface BinnedWith {
  key: string
  kind: ContentKind
  parentKey: string | null
  sortOrder: number
  variants: Array<{ culture: null; name: string }>
  head: number | null
  published: number | null
  served: ServedLanguage[]
  limits?: KeptLimits
  /** It whole, where the change did more to it than move it there. */
  was?: Omit<RemovedWith, 'limits'>
}

/** Items of Main's as they are, about to go to the recycle bin with what is above them. */
export async function binnedWith(
  db: Db,
  repo: DocumentRepository,
  rows: readonly NodeRow[],
  limits: (rows: readonly NodeRow[]) => Promise<ReadonlyMap<string, KeptLimits>> = (some) =>
    keptLimits(db, some),
): Promise<BinnedWith[]> {
  const out: BinnedWith[] = []
  for (const some of inChunks(rows)) {
    const keys = new Map<number, string>()
    for (const parent of await repo.nodes.byIds([...new Set(some.map((row) => row.parentId))]))
      keys.set(parent.id, normaliseUuid(parent.key))
    const pages = new ReadAhead()
    pages.expect(
      'id',
      some.map((row) => row.id),
    )
    pages.expect(
      'key',
      some.map((row) => normaliseUuid(row.key)),
    )
    const reader = repo.reading({ pages })
    const limited = await limits(some)
    for (const row of some) {
      const key = normaliseUuid(row.key)
      const at = await reader.eventMarkers(key)
      const limit = limited.get(key)
      out.push({
        key,
        kind: repo.kind,
        parentKey: row.parentId > 0 ? (keys.get(row.parentId) ?? null) : null,
        sortOrder: row.sortOrder,
        variants: [{ culture: null, name: row.text ?? key }],
        head: at?.head ?? null,
        published: at?.published ?? null,
        served: at?.served ?? [],
        ...(limit ? { limits: limit } : {}),
      })
    }
  }
  return out
}

/** All that is below one about to go to the recycle bin, parents first. */
export const binnedBelow = async (
  db: Db,
  repo: DocumentRepository,
  node: NodeRow,
  limits?: Parameters<typeof binnedWith>[3],
): Promise<BinnedWith[]> =>
  node.trashed
    ? []
    : binnedWith(db, repo, await repo.nodes.below(node, [node.objectType as string]), limits)

/** A change's items for them. */
export const binnedItems = (items: readonly BinnedWith[]): ChangeItemInput[] =>
  items.map((item) => ({
    path: `pages/${item.key}`,
    kind: 'page',
    class: BINNED_BELOW,
    before: JSON.stringify(item),
    after: null,
  }))

/** What a change keeps of what went to the bin below what it moved there, by key. */
export const binnedIn = (
  items: ReadonlyArray<{ path: string; class: string; before: string | null }>,
): Map<string, BinnedWith> =>
  new Map(
    items.flatMap((item) => {
      if (item.class !== BINNED_BELOW || !item.before) return []
      const kept = JSON.parse(item.before) as BinnedWith
      return [[normaliseUuid(kept.key), kept] as const]
    }),
  )

/** A change's items for them. */
export const belowItems = ({ items }: Pick<KeptBelow, 'items'>): ChangeItemInput[] =>
  items.map(({ key, was }) => ({
    path: `pages/${key}`,
    kind: 'page',
    class: REMOVED_BELOW,
    before: JSON.stringify(was),
    after: null,
  }))

/** What the item at the top says of them. */
export const keptAbove = ({
  inBin,
}: Pick<KeptBelow, 'inBin'>): Pick<RemovedTop, 'below' | 'inBin'> => ({
  below: true,
  ...(inBin.length > 0 ? { inBin } : {}),
})

/** What a change keeps of an item it is about to move to the recycle bin, and of all below it. */
export async function keptBinned(
  db: Db,
  repo: DocumentRepository,
  key: string,
): Promise<ChangeItemInput[]> {
  const node = await repo.nodes.byKey(key)
  const was = node && (await repo.asRemoved(key))
  if (!node || !was) return []
  const limits = (await keptLimits(db, [node])).get(normaliseUuid(key))
  return [
    {
      path: `pages/${normaliseUuid(key)}`,
      kind: 'page',
      class: 'none',
      before: JSON.stringify({ ...was, ...(limits ? { limits } : {}) }),
      after: null,
    },
    ...binnedItems(await binnedBelow(db, repo, node)),
  ]
}
