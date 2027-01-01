import type { Db } from '@crombolo/data'

/** Closes the connection that holds a lock, as the database does with one it takes for gone. */
export async function closeLock(db: Db, id: number): Promise<number> {
  const rows = await db.query<{ closed: boolean }>(
    `SELECT pg_terminate_backend(pid) AS closed FROM pg_locks
      WHERE locktype = 'advisory' AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
        AND ((classid::bigint << 32) | objid::bigint) = ?::bigint`,
    [id],
  )
  return rows.length
}
