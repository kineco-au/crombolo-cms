/**
 * Story 1010: who may see a copy: those who may see what it was copied from. docs/permissions.md,
 * "Who may see a copy".
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { type NodePlace, nodePlaces } from '../node-places.ts'
import type { KeptMediaRule } from './kept-limits.ts'
import { noWiderAccess, noWiderMedia } from './limits-back.ts'
import { type OwnMediaLimits, ownMediaLimits } from './limits-opened.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { accessOfEntry, type PageAccess, PublicAccessRepository } from './public-access.ts'

/** An item and what it is in, the nearest first; one in the recycle bin is in what it was in. */
async function chainOf(db: Db, node: NodeRow, workspace?: number): Promise<string[]> {
  const nodes = new NodeRepository(db)
  const above: string[] = []
  const seen = new Set<number>()
  for (let at: NodeRow | undefined = node; at && !seen.has(at.id); ) {
    seen.add(at.id)
    const place: NodePlace | undefined = (
      await nodePlaces(db, [at], workspace, { asMoved: true })
    ).get(at.id)
    above.push(...[...(place?.chain ?? [])].reverse())
    const top: string | undefined = place?.chain[0]
    if (!place?.trashed || top === undefined) break
    const from = await binnedFrom(db, top)
    at = from === undefined ? undefined : await nodes.byId(from)
  }
  return above
}

/** What an item in Main's recycle bin was in, by its node. */
async function binnedFrom(db: Db, key: string): Promise<number | undefined> {
  const row = await db.q
    .selectFrom('document as d')
    .innerJoin('node as n', 'n.id', 'd.node_id')
    .select('d.original_parent_id')
    .where('n.unique_id', '=', key)
    .where('n.workspace_id', 'is', null)
    .executeTakeFirst()
  return row?.original_parent_id ? Number(row.original_parent_id) : undefined
}

/**
 * The rule a copy needs of its own, if any. Where a workspace moves what is copied, or what it is
 * copied into, Main's place counts as well: the move may yet be dropped.
 */
async function needed<T>(
  db: Db,
  { from, to, workspace }: { from: NodeRow; to: NodeRow; workspace?: number },
  own: (key: string) => Promise<T | null>,
  noWider: (now: T | null, was: T) => boolean,
): Promise<T | null> {
  const nearest = async (node: NodeRow, view: number | undefined) => {
    for (const key of await chainOf(db, node, view)) {
      const rule = await own(key)
      if (rule !== null) return { key, rule }
    }
    return undefined
  }
  const views = workspace === undefined ? [undefined] : [workspace, undefined]
  let source: { key: string; rule: T } | undefined
  for (const view of views) source ??= await nearest(from, view)
  if (!source) return null
  if (source.key === normaliseUuid(from.key)) return source.rule
  for (const view of views)
    if (!noWider((await nearest(to, view))?.rule ?? null, source.rule)) return source.rule
  return null
}

/** The rule to put on a page, or a blueprint, just made from another. */
export const pageRuleOfCopy = (
  db: Db,
  copied: { from: NodeRow; to: NodeRow; workspace?: number },
): Promise<PageAccess | null> => {
  const access = new PublicAccessRepository(db)
  return needed(
    db,
    copied,
    async (key) => {
      const entry = await access.byNodeKey(key, copied.workspace)
      return entry ? accessOfEntry(entry) : null
    },
    noWiderAccess,
  )
}

/** What a media item just copied from another says of who may see and change it. */
export async function mediaLimitsOfCopy(
  db: Db,
  copied: { from: NodeRow; to: NodeRow },
): Promise<OwnMediaLimits | undefined> {
  const own = await ownMediaLimits(db, copied.from.key)
  if (!own) return undefined
  const rule = await needed<KeptMediaRule>(
    db,
    copied,
    async (key) => (await ownMediaLimits(db, key))?.rule ?? null,
    noWiderMedia,
  )
  return { ...own, rule }
}
