/** Who may take what was changed since a time (stories 908, 986): it must be theirs to open where it is, and where it was. */
import type { ChangeKind, Principal } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import {
  binnedFrom,
  type ChangedSince,
  type Db,
  inChunks,
  NodeRepository,
  type NodeRow,
} from '@crombolo/data'
import { closedAmong, KIND_OF, mayOpenAt } from './workspaces.ts'

/** What of it someone may not open, by name. */
export async function closedSince(
  db: Db,
  principal: Principal,
  touched: Iterable<string>,
  {
    stood,
    deleted,
    logged,
    logReaches,
    at,
  }: Pick<ChangedSince, 'stood' | 'deleted' | 'logged' | 'logReaches' | 'at'>,
): Promise<string[]> {
  if (principal.isAdmin) return []
  const keys = [...new Set([...touched].map(normaliseUuid))]
  const nodes = new NodeRepository(db)
  const byKey = new Map<string, NodeRow | undefined>()
  const byId = new Map<number, NodeRow>()
  const learn = (rows: readonly NodeRow[]) => {
    for (const row of rows) {
      byKey.set(normaliseUuid(row.key), row)
      byId.set(row.id, row)
    }
  }
  for (const some of inChunks(new Set(keys))) learn(await nodes.byKeys(some))
  const above = new Set([...byId.values()].flatMap((row) => row.path.split(',').map(Number)))
  for (const some of inChunks([...above].filter((id) => id > 0 && !byId.has(id))))
    learn(await nodes.byIds(some))
  const rowOf = async (key: string) => {
    if (!byKey.has(key)) {
      byKey.set(key, undefined)
      learn(await nodes.byKeys([key]))
    }
    return byKey.get(key)
  }

  const kindThen = (key: string, row: NodeRow | undefined): ChangeKind =>
    (row?.objectType
      ? KIND_OF[row.objectType]
      : (deleted.get(key)?.kind as ChangeKind | undefined)) ?? 'document'
  /** What an item was in then: null at the top level, undefined where nothing says. */
  const parentThen = async (key: string): Promise<string | null | undefined> => {
    const then = stood.get(key)
    if (then?.movedFrom) return then.movedFrom.parentKey
    const row = await rowOf(key)
    // The log alone says that media or a Library item was moved by hand (story 1067).
    const made = row?.createDate !== undefined && row.createDate > at
    if (!logReaches && !made && kindThen(key, row) !== 'document') return undefined
    if (then && !then.trashed && then.parentKey !== undefined) return then.parentKey
    if (!row) return deleted.get(key)?.parentKey
    const log = logged.get(key)
    // Out of the bin by itself since, not with what it was in.
    if (then?.trashed && (log?.restored || then.parentKey !== undefined)) return then.binnedFrom
    if (!row.trashed) {
      const parent = byId.get(row.parentId) ?? (await nodes.byId(row.parentId))
      return row.parentId > 0 && parent ? normaliseUuid(parent.key) : null
    }
    // Binned more than once since, or moved first, what it was in last isn't what it was in then.
    return log?.moved || log?.restored ? undefined : binnedFrom(db, key)
  }
  const chains = new Map<string, readonly string[] | undefined>()
  /** The keys of what an item was in then, and its own last; undefined where nothing says. */
  const chainThen = async (key: string): Promise<readonly string[] | undefined> => {
    if (chains.has(key)) return chains.get(key)
    chains.set(key, undefined)
    const parent = await parentThen(key)
    const over = parent ? await chainThen(normaliseUuid(parent)) : []
    const chain = parent === undefined || !over ? undefined : [...over, key]
    chains.set(key, chain)
    return chain
  }

  const placed = new Map<string, readonly string[]>()
  const away: string[] = []
  for (const key of keys) {
    const row = await rowOf(key)
    const kept = deleted.get(key)
    const then = stood.get(key)
    // Deleted since, nothing is given of one that nothing was kept of, or that was in the bin.
    if (!row && (then?.trashed || (!kept && then?.parentKey === undefined))) continue
    const kind = kindThen(key, row)
    const known = await chainThen(key)
    const chain = known && [...known]
    if (chain) placed.set(key, chain)
    // In the bin now, the bin is asked of below.
    else if (row?.trashed) continue
    if (!mayOpenAt(principal, { kind, chain: chain ?? [key], trashed: !chain }))
      away.push(row?.text || kept?.variants[0]?.name || logged.get(key)?.name || key)
  }
  return [...new Set([...(await closedAmong(db, principal, keys, placed)), ...away])]
}
