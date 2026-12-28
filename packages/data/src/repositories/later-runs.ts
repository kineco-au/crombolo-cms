/**
 * What stands in the way of undoing a run (stories 956 and 957): the runs that have changed the same
 * items since and still count, and whether an item is as the run left it. docs/changes.md,
 * "One after the other".
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { type FamilyRun, familyOf } from './run-family.ts'

const byTime = (a: FamilyRun, b: FamilyRun) =>
  a.startedAt.getTime() - b.startedAt.getTime() || a.depth - b.depth

/**
 * The later runs that count, by item, each its family's newest that stands. One undone since does
 * not, nor does what undid it: together they changed nothing. So a run and its reverts count only
 * where what the first of them did is here now and was not when this run began, or the other way.
 */
export async function laterRuns(db: Db, runId: string): Promise<Map<string, Set<string>>> {
  const own = await familyOf(db, runId)
  const self = own.find((run) => run.id === runId)
  const out = new Map<string, Set<string>>()
  if (!self) return out
  const rows = await db.q
    .selectFrom('content_transfer_change as mine')
    .innerJoin('content_transfer_change as theirs', 'theirs.node_key', 'mine.node_key')
    .innerJoin('content_transfer_run as later', 'later.id', 'theirs.run_id')
    .innerJoin('content_transfer_run as self', 'self.id', 'mine.run_id')
    .select(['later.id', 'mine.node_key'])
    .distinct()
    .where('mine.run_id', '=', runId)
    .whereRef('theirs.run_id', '<>', 'mine.run_id')
    .whereRef('later.started_at', '>=', 'self.started_at')
    .where('later.status', '=', 'applied')
    .execute()
  const known = new Map<string, string | undefined>(own.map((run) => [run.id, undefined]))
  for (const { id, node_key } of rows) {
    const later = String(id)
    if (!known.has(later)) {
      const family = await familyOf(db, later)
      const counts = countsSince(family, self)
      for (const run of family) known.set(run.id, counts)
    }
    const counts = known.get(later)
    if (!counts) continue
    const key = normaliseUuid(String(node_key))
    out.set(key, (out.get(key) ?? new Set()).add(counts))
  }
  return out
}

/** The run of a family that stands in the way of one begun at some time in it, if any does. Pure. */
export function countsSince(
  family: readonly FamilyRun[],
  self: Pick<FamilyRun, 'startedAt'>,
): string | undefined {
  const here = (runs: readonly FamilyRun[]) => {
    const last = [...runs].sort(byTime).at(-1)
    return last !== undefined && last.depth % 2 === 0
  }
  const done = family.filter((run) => run.status === 'applied' || run.status === 'reverted')
  const then = here(done.filter((run) => run.startedAt.getTime() < self.startedAt.getTime()))
  if (then === here(done)) return undefined
  return done
    .filter((run) => run.status === 'applied')
    .sort(byTime)
    .at(-1)?.id
}

/**
 * Whether an item at version `head` is as a run left it, at `left`: that version, or one a revert
 * wrote in putting it back to that. A save by hand is neither.
 */
export async function isAsLeft(
  db: Db,
  nodeKey: string,
  head: number,
  left: number,
): Promise<boolean> {
  const rows = await db.q
    .selectFrom('content_transfer_change as c')
    .innerJoin('content_transfer_run as r', 'r.id', 'c.run_id')
    .select(['c.run_id', 'c.event_id', 'c.before_event_id', 'r.reverts_run_id'])
    .where('c.node_key', '=', normaliseUuid(nodeKey))
    .orderBy('c.id', 'desc')
    .execute()
  const seen = new Set<number>()
  for (let at: number | null = head; at !== null && !seen.has(at); ) {
    if (at === left) return true
    seen.add(at)
    const revert = rows.find((row) => row.reverts_run_id !== null && Number(row.event_id) === at)
    if (!revert) return false
    const undone = rows.find((row) => row.run_id === revert.reverts_run_id) ?? revert
    at = undone.before_event_id === null ? null : Number(undone.before_event_id)
  }
  return false
}
