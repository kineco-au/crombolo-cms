/**
 * Story 772: how much of what `after()` was given each server has lost since it started, kept in
 * `key_value` under a key of its own, so any server and the command line can say it. No migration.
 */
import { liveNodes } from './cluster.ts'
import type { Db } from './database.ts'
import { DbDate } from './dialect.ts'
import { writeKeyValue } from './migrations.ts'

export const AFTER_STANDING_PREFIX = 'crombolo:after:'

/** A server not seen within this long is not running, and its count is not told. */
const SEEN_WITHIN_MS = 60_000
/** What a server that has gone left is removed after this long. */
const KEPT_MS = 24 * 60 * 60_000

export interface AfterStanding {
  nodeId: string
  /** How many failed, overran, were dropped, or were cut off as it stopped. */
  lost: number
  /** When the server started. */
  since: string
}

const parsed = (value: unknown): AfterStanding | undefined => {
  try {
    return JSON.parse(String(value)) as AfterStanding
  } catch {
    return undefined
  }
}

/** Writes a server's count, unless one started since under the same name has written its own. */
export async function writeAfterStanding(db: Db, standing: AfterStanding): Promise<void> {
  const key = `${AFTER_STANDING_PREFIX}${standing.nodeId}`
  const row = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', '=', key)
    .executeTakeFirst()
  if (row && (parsed(row.value)?.since ?? '') > standing.since) return
  await writeKeyValue(db, key, JSON.stringify(standing))
}

/** As a server starts: its count is none, and what others left a day ago goes. */
export async function startAfterStanding(db: Db, nodeId: string, now = new Date()): Promise<void> {
  await writeKeyValue(
    db,
    `${AFTER_STANDING_PREFIX}${nodeId}`,
    JSON.stringify({ nodeId, lost: 0, since: now.toISOString() } satisfies AfterStanding),
  )
  await db.q
    .deleteFrom('key_value')
    .where('key', 'like', `${AFTER_STANDING_PREFIX}%`)
    .where('update_date', '<', DbDate.toDb(new Date(now.getTime() - KEPT_MS)))
    .execute()
}

/** The count of each running server that has lost any. */
export async function afterStandings(db: Db): Promise<AfterStanding[]> {
  const rows = await db.q
    .selectFrom('key_value')
    .select('value')
    .where('key', 'like', `${AFTER_STANDING_PREFIX}%`)
    .orderBy('key')
    .execute()
  if (rows.length === 0) return []
  const live = new Set(
    (await liveNodes(db, { seenWithinMs: SEEN_WITHIN_MS })).map((node) => node.nodeId),
  )
  return rows.flatMap((row) => {
    const standing = parsed(row.value)
    return standing && standing.lost > 0 && live.has(standing.nodeId) ? [standing] : []
  })
}
