/** What restoring something from the recycle bin brings back, and where to (story 1151). docs/changes.md, "Restoring is a change". */
import { normaliseUuid, ObjectTypes, SystemNodes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { ChangeRepository } from './changes.ts'
import { changeThatBinned } from './deleted-from-bin.ts'
import type { ContentKind } from './documents.ts'
import type { KeptLimits } from './kept-limits.ts'
import type { ComingBack } from './limits-back.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { binnedIn } from './removed-below.ts'

export type RestoredKind = 'document' | 'media' | 'element' | 'folder'

const KINDS: Readonly<Record<string, RestoredKind>> = {
  [ObjectTypes.Document]: 'document',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.Element]: 'element',
  [ObjectTypes.ElementContainer]: 'folder',
}

/** What an item's place, order and versions are kept by: a folder has none of its own. */
export const treeOf = (kind: RestoredKind): ContentKind => (kind === 'folder' ? 'element' : kind)

export interface RestoreOf {
  node: NodeRow
  kind: RestoredKind
  /** Where it goes, null for the top level; undefined where what it was in is gone, and no place is named. */
  to: string | null | undefined
  /** It goes back to where it was. */
  back: boolean
  /** Its place among the others there, as the change that deleted it kept it. */
  sortOrder?: number
  /** The change that deleted it; none where no change says. */
  change?: string
  /** It, then all below it, with what that change keeps of who might see each. */
  items: ComingBack[]
}

/** What it was in as it was deleted: null for the top level, undefined where that is gone. */
async function wasIn(db: Db, node: NodeRow): Promise<string | null | undefined> {
  const row = await db.q
    .selectFrom('node as n')
    .leftJoin('document as d', 'd.node_id', 'n.id')
    .select(['n.original_parent_id as folder_from', 'd.original_parent_id as item_from'])
    .where('n.id', '=', node.id)
    .executeTakeFirst()
  const from = row?.folder_from ?? row?.item_from ?? null
  if (from === null) return null
  const parent = await new NodeRepository(db).byId(Number(from))
  return parent && normaliseUuid(parent.key)
}

/** In another place an item is under that place's rules, with its own. */
const ownLimits = (limits: KeptLimits | undefined): KeptLimits | undefined =>
  limits && {
    ...limits,
    ...(limits.access ? { access: { ...limits.access, above: null } } : {}),
    ...(limits.media ? { media: { ...limits.media, above: null } } : {}),
  }

/**
 * Something at the top of the recycle bin as a restore brings it back, to where it was or, with
 * `target`, to a place that is named; undefined for one that is not there.
 */
export async function restoreOf(
  db: Db,
  key: string,
  target: string | null | undefined,
): Promise<RestoreOf | undefined> {
  const nodes = new NodeRepository(db)
  const node = await nodes.byKey(key)
  const kind = node?.trashed && node.workspaceId === null ? KINDS[node.objectType ?? ''] : undefined
  if (!node || !kind) return undefined
  const from = await wasIn(db, node)
  const to = target === undefined ? from : target && normaliseUuid(target)
  const changes = new ChangeRepository(db)
  const change = await changeThatBinned(db, nodes, node)
  const kept = change === undefined ? undefined : await changes.topKept(change, node.key)
  // What it was in may be there again under its key, made again by a revert.
  const was = from === undefined && kept?.parentKey ? normaliseUuid(kept.parentKey) : from
  const back = was !== undefined && to === was
  const binned =
    change === undefined ? undefined : binnedIn(await changes.itemsOf(change, { pages: true }))
  const own = normaliseUuid(node.key)
  const limitsOf = (each: string) => {
    const limits = each === own ? kept?.limits : binned?.get(each)?.limits
    return back ? limits : ownLimits(limits)
  }
  const items: ComingBack[] = []
  if (kind === 'document' || kind === 'media') {
    const below = await nodes.below(node, [node.objectType as string])
    const keyOf = new Map([node, ...below].map((row) => [row.id, normaliseUuid(row.key)]))
    const types = await typesOf(db, node)
    for (const row of [node, ...below]) {
      const each = normaliseUuid(row.key)
      items.push({
        key: each,
        kind,
        contentTypeKey: types.get(row.id),
        parentKey: row === node ? (to ?? null) : (keyOf.get(row.parentId) ?? null),
        limits: limitsOf(each),
        madeAgain: false,
        ...(row === node ? {} : { below: true }),
      })
    }
  }
  return {
    node,
    kind,
    to,
    back,
    ...(back && kept?.sortOrder !== undefined && kind !== 'folder'
      ? { sortOrder: kept.sortOrder }
      : {}),
    ...(change === undefined ? {} : { change }),
    items,
  }
}

/** The type of an item and of each below it, by the item's id. */
async function typesOf(db: Db, node: NodeRow): Promise<Map<number, string>> {
  const rows = await db.q
    .selectFrom('content as c')
    .innerJoin('node as n', 'n.id', 'c.node_id')
    .innerJoin('node as t', 't.id', 'c.content_type_id')
    .select(['c.node_id', 't.unique_id'])
    .where((eb) => eb.or([eb('n.id', '=', node.id), eb('n.path', 'like', `${node.path},%`)]))
    .execute()
  return new Map(rows.map((row) => [Number(row.node_id), normaliseUuid(String(row.unique_id))]))
}

export const BINS: readonly number[] = [
  SystemNodes.ContentRecycleBin,
  SystemNodes.MediaRecycleBin,
  SystemNodes.ElementRecycleBin,
]
