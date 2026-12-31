/** The transaction the current async chain is inside, shared by the drivers and the lock managers. */
import { AsyncLocalStorage } from 'node:async_hooks'

/** Cleared when its transaction ends, so work left running afterwards falls back to the pool. */
export interface AmbientTransaction<T> {
  owner: object
  tx: T | undefined
  /** A lock's own transaction, or one confined to an owner's tables: nothing of Main's is written in it (story 789). */
  lockOnly?: boolean
  /** What to do once it has committed, given the site's database. */
  after?: Set<(db: unknown) => Promise<void>>
}

export const ambient = new AsyncLocalStorage<AmbientTransaction<unknown>>()

/** The open transaction this chain holds on `owner`'s connection, if any. */
export function ambientFor<T>(owner: object): T | undefined {
  const store = ambient.getStore()
  return store?.owner === owner ? (store.tx as T | undefined) : undefined
}

export function insideTransaction(): boolean {
  return ambient.getStore()?.tx !== undefined
}

/**
 * The transaction this chain is writing in on `db`'s connections, which a lock's own on Postgres is
 * not: what is done under that alone commits by itself.
 */
export function writingIn(db: { locks: unknown }): AmbientTransaction<unknown> | undefined {
  const store = ambient.getStore()
  const tx = store?.tx as { locks: unknown } | undefined
  return store && tx && !store.lockOnly && tx.locks === db.locks ? store : undefined
}

/** Aborted when the lock this chain holds was held past its bound (story 559). */
export const cutOffs = new AsyncLocalStorage<AbortSignal>()

/**
 * Runs `work`, giving up the moment the chain is cut off: a transaction it began
 * is then rolled back rather than left open for whatever the work waits on.
 */
export function untilCutOff<T>(work: () => Promise<T>, signal = cutOffs.getStore()): Promise<T> {
  if (!signal) return work()
  if (signal.aborted) return Promise.reject(signal.reason)
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    work().then(
      (value) => {
        signal.removeEventListener('abort', stop)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', stop)
        reject(error)
      },
    )
  })
}
