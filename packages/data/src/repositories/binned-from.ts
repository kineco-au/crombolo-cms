/** What an item in the recycle bin was in when it was binned (story 908). docs/permissions.md, "Recorded changes". */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'

/** The log's words for a move out of the recycle bin, which is no change of its own. */
export const MOVED_OUT_OF_BIN = 'Out of the recycle bin'

/** What an item was moved from: the key of what it was in, null at the top level, or the recycle bin. */
export type MovedFrom = { parentKey: string | null } | 'bin'

/** The same of a move's event, by whether it came out of the bin and what it was in. */
export const movedFrom = (event: {
  fromBin?: boolean | undefined
  parentKey?: string | null | undefined
}): MovedFrom | undefined =>
  event.fromBin ? 'bin' : event.parentKey === undefined ? undefined : { parentKey: event.parentKey }

const FROM = /\nfrom ([0-9a-f-]{36}|top|bin)$/

/** A log entry's detail, ending in what the item was moved from, which `withoutFrom` keeps from people. */
export const withFrom = (detail: string | null, from: MovedFrom): string =>
  `${detail ?? ''}\nfrom ${from === 'bin' ? from : from.parentKey ? normaliseUuid(from.parentKey) : 'top'}`

/** What an entry says an item was moved from; undefined where it says nothing. */
export function fromIn(detail: string | null): MovedFrom | undefined {
  const said = FROM.exec(detail ?? '')?.[1]
  if (said === undefined) return detail?.startsWith(MOVED_OUT_OF_BIN) ? 'bin' : undefined
  return said === 'bin' ? said : { parentKey: said === 'top' ? null : said }
}

/** The detail as people read it. */
export const withoutFrom = (detail: string | null): string | null =>
  detail?.replace(FROM, '') || null

/** The key of what an item in Main's bin was in, null at the top level; undefined where it isn't there, or nothing says. */
export async function binnedFrom(db: Db, key: string): Promise<string | null | undefined> {
  const row = await db.q
    .selectFrom('node as n')
    .leftJoin('document as d', 'd.node_id', 'n.id')
    .leftJoin('node as p', 'p.id', 'n.parent_id')
    .leftJoin('node as was', (join) =>
      join.on((eb) =>
        eb('was.id', '=', eb.fn.coalesce('n.original_parent_id', 'd.original_parent_id')),
      ),
    )
    .select([
      'n.trashed',
      'n.parent_id',
      'n.original_parent_id as folder_from',
      'd.original_parent_id as item_from',
      'n.trashed_date as folder_at',
      'd.trashed_date as item_at',
      'p.unique_id as parent',
      'was.unique_id as was',
    ])
    .where('n.unique_id', '=', normaliseUuid(key))
    .where('n.workspace_id', 'is', null)
    .executeTakeFirst()
  if (!row || !fromDbBool(row.trashed)) return undefined
  // Binned with what it is in.
  if (Number(row.parent_id) > 0) return row.parent ? normaliseUuid(String(row.parent)) : undefined
  if (row.was) return normaliseUuid(String(row.was))
  const deleted = (row.folder_from ?? row.item_from ?? null) !== null
  return deleted || (row.folder_at ?? row.item_at ?? null) === null ? undefined : null
}
