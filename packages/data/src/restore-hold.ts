/**
 * Who keeps a site's database to themselves while a backup is put back on it (story 1144): one
 * restore, or any number of servers that are starting. docs/operations.md, "Backing up and restoring".
 */
import { Database as BunSqlite } from 'bun:sqlite'
import { existsSync, rmSync } from 'node:fs'
import type { Db } from './database.ts'

/** A restore under way, by what its connection says of itself. */
export interface RestoreHolder {
  backup: string
  at: Date
}

export type Hold =
  | { release(): Promise<void> }
  /** Kept by a restore, or where that is null by a server that is starting. */
  | { heldBy: RestoreHolder | null }

/** Two numbers, so that it is none of the locks in locks.ts, which are one. */
const CLASS = 0x43726f6d
const LOCK = 1144
const SAID = 'restore:'

const HOLDER = `SELECT a.application_name AS said, a.xact_start AS at
  FROM pg_locks l JOIN pg_stat_activity a ON a.pid = l.pid
  WHERE l.locktype = 'advisory' AND l.granted AND l.mode = 'ExclusiveLock'
    AND l.classid = ${CLASS}::oid AND l.objid = ${LOCK}::oid AND l.objsubid = 2
    AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())`

const holderIn = (rows: ReadonlyArray<{ said: string; at: string | Date }>) =>
  rows[0] && { backup: rows[0].said.replace(SAID, ''), at: new Date(rows[0].at) }

/** The restore that has this Postgres database now, wherever it runs. */
export async function restoreHolder(db: Db): Promise<RestoreHolder | undefined> {
  return db.dialect.name === 'postgres' ? holderIn(await db.query(HOLDER)) : undefined
}

/**
 * Keeps a Postgres database for a restore of `backup`, or without one for a server that starts, in
 * a transaction of a connection of its own: `pg_restore` replaces every table, so no row would last,
 * and it is let go where the process is killed. A restore waits for servers that are starting.
 */
export async function holdPostgres(
  url: string,
  { backup, waitMs = 0 }: { backup?: string; waitMs?: number } = {},
): Promise<Hold> {
  const { SQL } = await import('bun')
  const pool = new SQL({ url, max: 1, idleTimeout: 0, maxLifetime: 0 })
  let own: Awaited<ReturnType<typeof pool.reserve>> | undefined
  // Refers to the connection too: Bun closes a reserved one that nothing does, as garbage.
  const release = async () => {
    own?.release()
    own = undefined
    await pool.close({ timeout: 0 })
  }
  try {
    own = await pool.reserve()
    await own.unsafe('BEGIN')
    await own.unsafe('SET LOCAL idle_in_transaction_session_timeout = 0')
    await own.unsafe(
      "SELECT set_config(name, '0', true) FROM pg_settings WHERE name = 'transaction_timeout'",
    )
    if (backup !== undefined)
      await own.unsafe("SELECT set_config('application_name', $1, true)", [
        `${SAID}${backup}`.slice(0, 63),
      ])
    const take = `pg_try_advisory_xact_lock${backup === undefined ? '_shared' : ''}`
    for (const until = Date.now() + waitMs; ; await Bun.sleep(200)) {
      const [row] = await own.unsafe(`SELECT ${take}(${CLASS}, ${LOCK}) AS held`)
      if (row?.held === true) return { release }
      const heldBy = holderIn(await own.unsafe(HOLDER)) ?? null
      if (heldBy === null && Date.now() < until) continue
      await release()
      return { heldBy }
    }
  } catch (error) {
    await release()
    throw error
  }
}

/** Takes a lock file for as long as the process lives; undefined where another has it. */
export function holdFile(file: string): (() => void) | undefined {
  const sqlite = new BunSqlite(file, { create: true })
  try {
    sqlite.exec('PRAGMA busy_timeout = 0')
    sqlite.exec('BEGIN EXCLUSIVE')
  } catch (error) {
    sqlite.close()
    if (/locked|busy/i.test(String(error))) return undefined
    throw error
  }
  return () => {
    rmSync(file, { force: true })
    sqlite.close()
  }
}

/** Whether a process has the lock file. */
export function fileHeld(file: string): boolean {
  if (!existsSync(file)) return false
  const release = holdFile(file)
  release?.()
  return release === undefined
}
