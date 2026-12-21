/**
 * Story 699: how each server stands against its memory limit, kept in `key_value` under a key of
 * its own, so any server and the command line can say it; and when a server of the site last
 * restarted itself for want of memory. No migration.
 */
import { liveNodes } from './cluster.ts'
import type { Db } from './database.ts'
import { DbDate } from './dialect.ts'
import { deleteKeyValue, writeKeyValue } from './migrations.ts'
import { now as dbNow } from './query.ts'

export const MEMORY_STANDING_PREFIX = 'crombolo:memory:'
export const MEMORY_RESTART_KEY = 'crombolo:memory-restart'

/** A server not seen within this long is not running, and its standing is not told. */
const SEEN_WITHIN_MS = 60_000
/** What a server that stopped without a word left is removed after this long. */
const KEPT_MS = 24 * 60 * 60_000

/**
 * ok; close: past the warning; short: past the limit it sheds at, and shedding; held: still short
 * with all given up, and a restart held back as it would not help.
 */
export type MemoryState = 'ok' | 'close' | 'short' | 'held'

export interface MemoryStanding {
  nodeId: string
  state: MemoryState
  limitMb: number
  usedMb: number
  /** When it came to this state. */
  since: string
  /** What is off until it recovers. */
  paused: string[]
}

export async function writeMemoryStanding(db: Db, standing: MemoryStanding): Promise<void> {
  await writeKeyValue(db, `${MEMORY_STANDING_PREFIX}${standing.nodeId}`, JSON.stringify(standing))
}

export async function forgetMemoryStanding(db: Db, nodeId: string): Promise<void> {
  await deleteKeyValue(db, `${MEMORY_STANDING_PREFIX}${nodeId}`)
}

/** Removes what servers that never said they stopped left behind. */
export async function pruneMemoryStandings(db: Db, now = new Date()): Promise<void> {
  await db.q
    .deleteFrom('key_value')
    .where('key', 'like', `${MEMORY_STANDING_PREFIX}%`)
    .where('update_date', '<', DbDate.toDb(new Date(now.getTime() - KEPT_MS)))
    .execute()
}

/** The standing of each running server that knows its limit. */
export async function memoryStandings(db: Db): Promise<MemoryStanding[]> {
  const rows = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', 'like', `${MEMORY_STANDING_PREFIX}%`)
    .orderBy('key')
    .execute()
  if (rows.length === 0) return []
  const live = new Set(
    (await liveNodes(db, { seenWithinMs: SEEN_WITHIN_MS })).map((node) => node.nodeId),
  )
  return rows.flatMap((row) => {
    try {
      const standing = JSON.parse(String(row.value)) as MemoryStanding
      return live.has(standing.nodeId) ? [standing] : []
    } catch {
      return []
    }
  })
}

const WORST: readonly MemoryState[] = ['held', 'short', 'close', 'ok']

/** The worst of several servers' states; undefined of none. Pure. */
export const worstMemoryState = (
  standings: readonly Pick<MemoryStanding, 'state'>[],
): MemoryState | undefined =>
  WORST.find((state) => standings.some((standing) => standing.state === state))

/**
 * Takes the site's turn to restart a server for want of memory: false when one was taken within
 * `everyMs`. One turn for the whole site, as a server's name may not outlive its restart.
 */
export async function claimMemoryRestart(
  db: Db,
  everyMs: number,
  now = new Date(),
): Promise<boolean> {
  const value = now.toISOString()
  const taken = await db.q
    .updateTable('key_value')
    .set({ value, update_date: dbNow(db) })
    .where('key', '=', MEMORY_RESTART_KEY)
    .where('value', '<=', new Date(now.getTime() - everyMs).toISOString())
    .returning('key')
    .execute()
  if (taken.length > 0) return true
  const first = await db.q
    .insertInto('key_value')
    .values({ key: MEMORY_RESTART_KEY, value, update_date: dbNow(db) })
    .onConflict((oc) => oc.column('key').doNothing())
    .returning('key')
    .execute()
  return first.length > 0
}
