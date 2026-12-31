/** The recycle bin as the Management API's trees read it: what whoever asks may open. */
import type { Principal } from '@crombolo/api-management/domain'
import type { Page, SkipTake } from '@crombolo/core'
import { type Db, NodeRepository, type NodeRow } from '@crombolo/data'
import { opensInBin } from '../bin-list.ts'
import { readsEverything } from '../openable.ts'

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

const limited = (person: Principal | undefined): person is Principal =>
  person !== undefined && !readsEverything(person)

/** One tree's bin, read by `children` and `siblings`. */
export function createBinTree(
  db: Db,
  children: (parentKey: string | null, skip: number, take: number) => Promise<Page<NodeRow>>,
  siblings: (key: string, before: number, after: number) => Promise<Siblings<NodeRow> | undefined>,
) {
  const theirs = async (person: Principal, rows: readonly NodeRow[]) => {
    const open = await opensInBin(db, person, rows)
    return rows.filter((row) => open.has(row.id))
  }
  return {
    async page(
      parentKey: string | null,
      { skip, take }: SkipTake,
      person: Principal | undefined,
    ): Promise<Page<NodeRow>> {
      if (!limited(person)) return children(parentKey, skip, take)
      const items = await theirs(person, (await children(parentKey, 0, ALL)).items)
      return { total: items.length, items: items.slice(skip, skip + take) }
    },

    async siblings(key: string, before: number, after: number, person: Principal | undefined) {
      if (!limited(person)) return siblings(key, before, after)
      const target = await new NodeRepository(db).byKey(key)
      const all = target && (await siblings(key, ALL, ALL))
      return all && windowOf(await theirs(person, all.items), target.id, before, after)
    },

    /** Whether it is there for them to be told of; what isn't in the bin is for its reader to say. */
    async tells(key: string, person: Principal | undefined): Promise<boolean> {
      if (!limited(person)) return true
      const node = await new NodeRepository(db).byKey(key)
      return !node?.trashed || (await opensInBin(db, person, [node])).has(node.id)
    },
  }
}
