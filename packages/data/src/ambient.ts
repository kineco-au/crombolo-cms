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
  /** The transaction this one was begun in, on another database's connection. */
  within?: AmbientTransaction<unknown> | undefined
  /** Where it began, while a test watches (`StoreWatch`). */
  began?: Error | undefined
}

export const ambient = new AsyncLocalStorage<AmbientTransaction<unknown>>()

/** The open transaction this chain holds on `owner`'s connection, if any. */
export function ambientFor<T>(owner: object): T | undefined {
  for (let at = ambient.getStore(); at; at = at.within)
    if (at.owner === owner && at.tx) return at.tx as T
  return undefined
}

/** Whether this chain is in `transaction`, whatever others it has begun since. */
export function isInside(transaction: AmbientTransaction<unknown>): boolean {
  for (let at = ambient.getStore(); at; at = at.within) if (at === transaction) return true
  return false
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

/** What a test hears of a file store asked while a transaction is open (story 1314); on the global, as `QueueWatch` is. */
export interface StoreWatch {
  asked(call: Error, began: Error | undefined): void
}
const WATCH = Symbol.for('crombolo.store.transactions')
const storeWatch = () => (globalThis as { [WATCH]?: StoreWatch })[WATCH]

/** Where a transaction that begins now begins, for the watch. */
export const beganHere = (): Error | undefined =>
  storeWatch() && new Error('The transaction began here')

/** Said by a file store before it does anything: what it does is never to be waited for by a transaction. */
export function storeAsked(call: string): void {
  const watch = storeWatch()
  if (!watch) return
  for (let at = ambient.getStore(); at; at = at.within)
    if (at.tx && !at.lockOnly) {
      watch.asked(new Error(`The store was asked ${call}`), at.began)
      return
    }
}

/** Aborted when the lock this chain holds was held past its bound (story 559). */
export const cutOffs = new AsyncLocalStorage<AbortSignal>()

/** Stops the clock on that bound while this chain waits for SQLite's connection; answers what starts it again. */
export const holdClock = new AsyncLocalStorage<() => () => void>()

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
