/**
 * Story 705, Postgres: a row held from a connection of its own, as another decision would
 * hold it, so a test can start decisions at the same moment and see them wait their turn.
 */
import { connect, type Db } from '@crombolo/data'

/** Runs `sql` (a `SELECT … FOR …`) in a transaction on a second connection, holding it until let go. */
export async function holdRow(
  sql: string,
  params: unknown[],
): Promise<{ letGo: () => Promise<void> }> {
  const other = await connect()
  let release!: () => void
  let held!: () => void
  const holding = new Promise<void>((resolve) => (held = resolve))
  const done = other.transaction(async (tx) => {
    await tx.query(sql, params)
    held()
    await new Promise<void>((resolve) => (release = resolve))
  })
  await holding
  let gone: Promise<void> | undefined
  return {
    letGo: () => {
      gone ??= (async () => {
        release()
        await done
        await other.close()
      })()
      return gone
    },
  }
}

/** Statements on this database waiting for a lock. */
const lockWaits = async (db: Db) =>
  Number(
    (
      await db.query<{ n: unknown }>(
        `SELECT count(*) AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'`,
      )
    )[0]?.n,
  )

/** Whether each of `work` comes to wait for a lock, none finishing first, within ten seconds. */
export async function allWaitingOnLocks(
  db: Db,
  work: readonly Promise<unknown>[],
): Promise<boolean> {
  let finished = false
  for (const w of work)
    w.then(
      () => (finished = true),
      () => (finished = true),
    )
  for (let i = 0; i < 100 && !finished; i++) {
    if ((await lockWaits(db)) >= work.length) return !finished
    await Bun.sleep(100)
  }
  return false
}
