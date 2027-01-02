/** Work that takes long while its transaction is open, at a stop point of it. */
import type { Db } from '@crombolo/data'

/**
 * Takes `ms`, asking something of the database throughout as long work does: a transaction that
 * runs nothing for that long is taken for stuck on SQLite (story 1263). Less where `over` says so.
 */
export async function workingFor(db: Db, ms: number, over = () => false): Promise<void> {
  const until = Date.now() + ms
  while (Date.now() < until && !over()) {
    await db.transaction((tx) => tx.query('SELECT 1'))
    await Bun.sleep(100)
  }
}
