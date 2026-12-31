/** The recycle bin as the Management API's trees read it: what whoever asks may open. */
import type { Principal } from '@crombolo/api-management/domain'
import type { Page, SkipTake } from '@crombolo/core'
import { type Db, NodeRepository, type NodeRow } from '@crombolo/data/store'

export interface Siblings<T> {
  items: T[]
  totalBefore: number
  totalAfter: number
}

const ALL = Number.MAX_SAFE_INTEGER

/** So many before one and after it, with how many more there are; undefined where it isn't among them. Pure. */
export function windowOf<T extends { id: number }>(
  rows: readonly T[],
  id: number,
  before: number,
  after: number,
): Siblings<T> | undefined {
  const at = rows.findIndex((row) => row.id === id)
  if (at < 0) return undefined
  const [start, end] = [Math.max(0, at - before), Math.min(rows.length, at + after + 1)]
  return { items: rows.slice(start, end), totalBefore: start, totalAfter: rows.length - end }
}

/** What says what a person may open is loaded for the first who asks: a workspace's process has none. */
async function opening(db: Db, person: Principal | undefined) {
  if (person === undefined) return undefined
  const { opensInBin, readsEverything } = await import('../openable.ts')
  if (readsEverything(person)) return undefined
  return (rows: readonly NodeRow[]) => opensInBin(db, person, rows)
}

/** One tree's bin, read by `children` and `siblings`. */
export function createBinTree(
  db: Db,
  children: (parentKey: string | null, skip: number, take: number) => Promise<Page<NodeRow>>,
  siblings: (key: string, before: number, after: number) => Promise<Siblings<NodeRow> | undefined>,
) {
  const theirs = async (
    opens: (rows: readonly NodeRow[]) => Promise<ReadonlySet<number>>,
    rows: readonly NodeRow[],
  ) => {
    const open = await opens(rows)
    return rows.filter((row) => open.has(row.id))
  }
  return {
    async page(
      parentKey: string | null,
      { skip, take }: SkipTake,
      person: Principal | undefined,
    ): Promise<Page<NodeRow>> {
      const opens = await opening(db, person)
      if (!opens) return children(parentKey, skip, take)
      const items = await theirs(opens, (await children(parentKey, 0, ALL)).items)
      return { total: items.length, items: items.slice(skip, skip + take) }
    },

    async siblings(key: string, before: number, after: number, person: Principal | undefined) {
      const opens = await opening(db, person)
      if (!opens) return siblings(key, before, after)
      const target = await new NodeRepository(db).byKey(key)
      const all = target && (await siblings(key, ALL, ALL))
      return all && windowOf(await theirs(opens, all.items), target.id, before, after)
    },

    /** Whether it is there for them to be told of; what isn't in the bin is for its reader to say. */
    async tells(key: string, person: Principal | undefined): Promise<boolean> {
      const opens = await opening(db, person)
      if (!opens) return true
      const node = await new NodeRepository(db).byKey(key)
      return !node?.trashed || (await opens([node])).has(node.id)
    },
  }
}
