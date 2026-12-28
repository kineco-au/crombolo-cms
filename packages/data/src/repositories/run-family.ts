/**
 * Story 957: a run, its reverts, their reverts and so on, and which of them stand. docs/changes.md,
 * "Undoing an undo".
 */
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'

export interface FamilyRun {
  id: string
  /** 0 for the run nothing else is a revert of, 1 for its reverts, 2 for theirs. */
  depth: number
  kind: string | null
  status: string
  madeBy: string | null
  startedAt: Date
}

const members = (db: Db) =>
  db.q
    .selectFrom('content_transfer_run')
    .select(['id', 'reverts_run_id', 'change_kind', 'status', 'made_by', 'started_at'])

/** A run's whole family, the first of it first, each before its reverts. */
export async function familyOf(db: Db, id: string): Promise<FamilyRun[]> {
  let first = id
  for (const seen = new Set([id]); ; seen.add(first)) {
    const row = await members(db).where('id', '=', first).executeTakeFirst()
    const above = row?.reverts_run_id ? String(row.reverts_run_id) : undefined
    if (!above || seen.has(above)) break
    first = above
  }
  const out = new Map<string, FamilyRun>()
  let rows = await members(db).where('id', '=', first).execute()
  for (let depth = 0; rows.length > 0; depth++) {
    const ids: string[] = []
    for (const row of rows) {
      const own = String(row.id)
      if (out.has(own)) continue
      ids.push(own)
      out.set(own, {
        id: own,
        depth,
        kind: row.change_kind === null ? null : String(row.change_kind),
        status: String(row.status),
        madeBy: row.made_by === null ? null : String(row.made_by),
        startedAt: DbDate.fromDb(row.started_at) ?? new Date(0),
      })
    }
    rows = []
    for (const some of inChunks(ids))
      rows.push(...(await members(db).where('reverts_run_id', 'in', some).execute()))
  }
  return [...out.values()]
}

/** A people file's import can't be put back: who it had made is gone for good. */
const PEOPLE = ['members', 'users']

/**
 * Says which of a family stand, once `newest` has undone one of them. The content is as the first
 * of them left it or as it was before that, turn about: each run that ends in the one it is in now stands.
 */
export async function settleStanding(db: Db, newest: string): Promise<void> {
  const family = await familyOf(db, newest)
  const depth = family.find((run) => run.id === newest)?.depth ?? 0
  const people = PEOPLE.includes(family[0]?.kind ?? '')
  for (const { id, status, depth: at } of family) {
    const now = at % 2 === depth % 2 ? 'applied' : 'reverted'
    if (status === now || (status !== 'applied' && status !== 'reverted')) continue
    if (people && now === 'applied') continue
    await db.q
      .updateTable('content_transfer_run')
      .set({ status: now })
      .where('id', '=', id)
      .execute()
  }
}

/** The run that undid this one last, where it is undone. */
export async function undoneLastBy(db: Db, id: string): Promise<FamilyRun | undefined> {
  const family = await familyOf(db, id)
  const own = family.find((run) => run.id === id)
  if (own?.status !== 'reverted') return undefined
  return family
    .filter((run) => run.status === 'applied' && run.depth % 2 !== own.depth % 2)
    .sort((a, b) => b.startedAt.getTime() - a.startedAt.getTime() || b.depth - a.depth)[0]
}
