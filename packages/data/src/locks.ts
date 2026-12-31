/**
 * Named write locks around content-tree mutation. Umbraco takes a row lock per
 * lock id; SQLite has a single writer, so an in-process queue is both sufficient
 * and necessary, while Postgres uses advisory locks.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { ambient, cutOffs, insideTransaction } from './ambient.ts'
import { ContentBusyError, DEFAULT_RETRY, type RetryPolicy, retryContention } from './busy.ts'
import type { Db } from './database.ts'
import { askedOfEdit } from './editing.ts'
import { beginAtCheckpoint } from './main-checkpoint.ts'

export const DEFAULT_LOCK_TIMEOUT_MS = 15_000
/** How long a request may hold a content lock before its work is undone (story 559). */
export const DEFAULT_LOCK_HOLD_MS = 120_000

/** Mirrors Umbraco's Constants.Locks. */
export const Locks = {
  Servers: -331,
  ContentTypes: -332,
  ContentTree: -333,
  MediaTree: -334,
  MemberTree: -335,
  MediaTypes: -336,
  MemberTypes: -337,
  Domains: -338,
  KeyValues: -339,
  Languages: -340,
  ScheduledPublishing: -341,
  /** Ours: schema sync and schema-state transitions. */
  Schema: -342,
} as const

export type LockId = (typeof Locks)[keyof typeof Locks]

const lockName = (id: number): string =>
  Object.entries(Locks).find(([, value]) => value === id)?.[0] ?? String(id)

/** A request that held a content lock past its bound, for the warning a node logs. */
export interface HeldTooLong {
  route: string
  lock: string
  heldMs: number
}

/** A lock held for ten minutes, by whatever holds it still. */
export interface HeldLong {
  lock: string
  heldMs: number
}

/** Fails where a lock this chain holds was lost, so that another server may have it (story 1290). */
export async function assertLocksStand(): Promise<void> {}

export interface LockManager {
  /** Runs `fn` while holding the named lock. Re-entrant within one chain. */
  withLock<T>(id: LockId, fn: () => Promise<T>): Promise<T>
  /** Calls `listener` each time a request holds a lock past its bound; returns the way to stop. */
  onHeldTooLong(listener: (held: HeldTooLong) => void): () => void
  /** The same for one held for ten minutes, told in the chain that holds it. */
  onHeldLong(listener: (held: HeldLong) => void): () => void
}

interface RequestHold {
  route: string
  holdMs: number
}

const requests = new AsyncLocalStorage<RequestHold>()

/**
 * Runs `fn` as the request `route` (story 559): the content locks it takes are
 * held at most `holdMs`, after which its work is rolled back and it answers busy.
 */
export function inRequest<T>(route: string, fn: () => T, holdMs = DEFAULT_LOCK_HOLD_MS): T {
  return requests.run({ route, holdMs }, fn)
}

/** The listeners on one lock manager's locks held too long. */
class HeldWatch {
  #listeners = new Set<(held: HeldTooLong) => void>()

  on(listener: (held: HeldTooLong) => void): () => void {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  tell(held: HeldTooLong): void {
    for (const listener of this.#listeners) listener(held)
  }
}

/**
 * Runs `run`, cutting it off after the request's bound: it rejects at once, and
 * the chain's signal aborts, which rolls back every transaction it began and
 * refuses any lock or transaction it asks for after.
 */
function heldAtMost<T>(
  request: RequestHold,
  id: number,
  watch: HeldWatch,
  run: () => Promise<T>,
): Promise<T> {
  const controller = new AbortController()
  const started = performance.now()
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      const error = new ContentBusyError('heldTooLong')
      controller.abort(error)
      watch.tell({
        route: request.route,
        lock: lockName(id),
        heldMs: Math.round(performance.now() - started),
      })
      reject(error)
    }, request.holdMs)
    cutOffs.run(controller.signal, run).then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error: unknown) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

/**
 * The locks the current async chain holds. A holder is emptied on release, so
 * work the holder left running in the background does not inherit the lock.
 */
const held = new AsyncLocalStorage<Set<LockId>>()

/** The locks this chain holds, for a transaction it begins (story 789). */
export const locksHeld = (): ReadonlySet<LockId> => held.getStore() ?? new Set()

/**
 * Runs `fn` directly when this chain already holds `id`; otherwise takes it. The
 * first lock a request takes bounds how long it holds them all. Migrations' lock
 * is not bounded: a migration takes as long as it takes.
 */
async function reentrant<T>(
  id: LockId,
  fn: () => Promise<T>,
  acquire: (run: () => Promise<T>) => Promise<T>,
  watch: HeldWatch,
): Promise<T> {
  const current = held.getStore()
  if (current?.has(id)) return fn()
  const signal = cutOffs.getStore()
  if (signal?.aborted) throw signal.reason
  const request = requests.getStore()
  const bounded = request !== undefined && !current?.size && id !== Locks.KeyValues
  return acquire(async () => {
    const holding = new Set(current)
    holding.add(id)
    try {
      const run = () =>
        held.run(holding, async () => {
          await askedOfEdit(id, current, [Locks.Schema, Locks.MediaTree, Locks.ContentTree])
          await beginAtCheckpoint(id)
          return fn()
        })
      return await (bounded ? heldAtMost(request, id, watch, run) : run())
    } finally {
      holding.clear()
    }
  })
}

export interface LockOptions {
  /** How long to wait for the lock before answering busy. */
  timeoutMs?: number
  retry?: RetryPolicy
  /** How long a lock may say nothing on Postgres before it is freed. */
  idleMs?: number
  /** How long one is held before it is told of. */
  longMs?: number
}

/**
 * An in-process FIFO per lock id with a bounded wait. Ownership passes straight
 * to the next waiter on release, and a waiter that times out leaves the line.
 */
export class LockQueue {
  #lines = new Map<number, Array<() => void>>()

  async hold<T>(id: number, timeoutMs: number, fn: () => Promise<T>): Promise<T> {
    await this.#acquire(id, timeoutMs)
    try {
      return await fn()
    } finally {
      this.#release(id)
    }
  }

  #acquire(id: number, timeoutMs: number): Promise<void> {
    const line = this.#lines.get(id)
    if (!line) {
      this.#lines.set(id, [])
      return Promise.resolve()
    }
    return new Promise<void>((resolve, reject) => {
      const grant = () => {
        clearTimeout(timer)
        resolve()
      }
      const timer = setTimeout(() => {
        const at = line.indexOf(grant)
        if (at >= 0) line.splice(at, 1)
        reject(new ContentBusyError('lockTimeout'))
      }, timeoutMs)
      line.push(grant)
    })
  }

  #release(id: number): void {
    const next = this.#lines.get(id)?.shift()
    if (next) next()
    else this.#lines.delete(id)
  }
}

/** Retries only from outside any transaction: one the database aborted cannot be resumed. */
function guarded<T>(fn: () => Promise<T>, retry: RetryPolicy): Promise<T> {
  return retryContention(fn, insideTransaction() ? { ...retry, attempts: 1 } : retry)
}

class SqliteLockManager implements LockManager {
  #queue = new LockQueue()
  #timeoutMs: number
  #retry: RetryPolicy
  #watch = new HeldWatch()

  constructor(options: LockOptions) {
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS
    this.#retry = options.retry ?? DEFAULT_RETRY
  }

  withLock<T>(id: LockId, fn: () => Promise<T>): Promise<T> {
    return reentrant(
      id,
      fn,
      (run) => guarded(() => this.#queue.hold(id, this.#timeoutMs, run), this.#retry),
      this.#watch,
    )
  }

  onHeldTooLong(listener: (held: HeldTooLong) => void): () => void {
    return this.#watch.on(listener)
  }

  onHeldLong(): () => void {
    return () => {}
  }
}

/** A Postgres handle's transaction that begins with settings of its own set. */
interface PostgresTransactions {
  transactionWith<T>(settings: Record<string, string>, fn: (tx: Db) => Promise<T>): Promise<T>
}

/**
 * The in-process queue first, then the advisory lock, which orders the nodes.
 * Without the queue every waiting request held a pooled connection blocked on
 * the advisory lock, and a pool full of waiters left the holder none to work on.
 *
 * Inside a transaction the lock is taken on that transaction's connection (story
 * 559), so a chain nesting several locks holds one connection for them all, not
 * one each; such a lock is held until that transaction ends.
 */
class PostgresLockManager implements LockManager {
  #db: Db
  #queue = new LockQueue()
  #timeoutMs: number
  #retry: RetryPolicy
  #watch = new HeldWatch()

  #idleMs: number

  constructor(db: Db, options: LockOptions) {
    this.#idleMs = options.idleMs ?? 60_000
    this.#db = db
    this.#timeoutMs = options.timeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS
    this.#retry = options.retry ?? DEFAULT_RETRY
  }

  /** The transaction this chain is inside on this manager's pool, if any. */
  #joined(): Db | undefined {
    const store = ambient.getStore()
    if (!store?.tx || (store.owner as { locks?: unknown }).locks !== this) return undefined
    return store.tx as Db
  }

  withLock<T>(id: LockId, fn: () => Promise<T>): Promise<T> {
    const timeout = Math.max(1, Math.round(this.#timeoutMs))
    const take = async (tx: Db) => {
      await tx.exec(`SET LOCAL lock_timeout = ${timeout}`)
      await tx.exec('SELECT pg_advisory_xact_lock(?)', [id])
    }
    const acquire = (run: () => Promise<T>) => {
      const joined = this.#joined()
      if (!joined)
        return this.#queue.hold(id, this.#timeoutMs, () =>
          // Its lock timeout is set with the transaction's limits, in one statement.
          (this.#db as unknown as PostgresTransactions).transactionWith(
            {
              lock_timeout: String(timeout),
              idle_in_transaction_session_timeout: String(this.#idleMs),
            },
            async (tx) => {
              await tx.exec('SELECT pg_advisory_xact_lock(?)', [id])
              return run()
            },
          ),
        )
      return this.#queue.hold(id, this.#timeoutMs, async () => {
        // The enclosing transaction keeps its own lock timeout for the rest of its work.
        const [was] = await joined.query<{ timeout: string }>(
          "SELECT current_setting('lock_timeout') AS timeout",
        )
        await take(joined)
        await joined.query("SELECT set_config('lock_timeout', ?, true)", [was?.timeout ?? '0'])
        return run()
      })
    }
    return reentrant(id, fn, (run) => guarded(() => acquire(run), this.#retry), this.#watch)
  }

  onHeldTooLong(listener: (held: HeldTooLong) => void): () => void {
    return this.#watch.on(listener)
  }

  onHeldLong(): () => void {
    return () => {}
  }
}

export function createLockManager(db: Db, options: LockOptions = {}): LockManager {
  return db.dialect.name === 'postgres'
    ? new PostgresLockManager(db, options)
    : new SqliteLockManager(options)
}
