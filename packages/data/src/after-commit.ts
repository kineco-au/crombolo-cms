/** Work left until the transaction it is asked for in has committed (story 924). */
import { ambient } from './ambient.ts'
import type { Db } from './database.ts'

/**
 * Runs `work` on the site's database once the transaction this chain is in has committed, before
 * that transaction answers; now where there is none. Undone work asks for nothing, and what fails
 * after the commit undoes nothing: it is left for the next that asks.
 */
export async function afterCommit(db: Db, work: (db: Db) => Promise<void>): Promise<void> {
  const store = ambient.getStore()
  const tx = store?.tx as Db | undefined
  if (!store || !tx || store.lockOnly || tx.locks !== db.locks) return work(db)
  store.after ??= new Set()
  store.after.add(work as (db: unknown) => Promise<void>)
}

/** Does what was asked for in a transaction that has committed. */
export async function doAfter(
  db: Db,
  after: ReadonlySet<(db: unknown) => Promise<void>> | undefined,
): Promise<void> {
  for (const work of after ?? []) await work(db).catch(() => {})
}
