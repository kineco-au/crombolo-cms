/**
 * Named write locks around content-tree mutation. Umbraco takes a row lock per
 * lock id; SQLite has a single writer, so an in-process queue is both sufficient
 * and necessary, while Postgres uses advisory locks.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { ambient, cutOffs, holdClock, insideTransaction } from './ambient.ts'
import { ContentBusyError, DEFAULT_RETRY, type RetryPolicy, retryContention } from './busy.ts'
import type { Db } from './database.ts'
import { askedOfEdit } from './editing.ts'
import { beginAtCheckpoint } from './main-checkpoint.ts'

export const DEFAULT_LOCK_TIMEOUT_MS = 15_000
/** How long a request may hold a content lock before its work is undone (story 559). */
export const DEFAULT_LOCK_HOLD_MS = 120_000

/** How long Postgres lets a lock's transaction say nothing before it closes it, and frees the lock. */
const LOCK_IDLE_MS = 60_000
/** How long a lock is held before the log says so, once (story 1290). */
const LONG_HELD_MS = 10 * 60_000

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

/** Work cut off as it held a content lock past its bound, or lost it, for the warning a node logs. */
export interface HeldTooLong {
  route: string
  lock: string
  heldMs: number
  /** The database let go of it: its connection closed. */
  lost?: true
}

/** A lock held for ten minutes, by whatever holds it still. */
export interface HeldLong {
  /** A request's route, a job, or neither. */
  by: string
  lock: string
  heldMs: number
}

export interface LockManager {
  /** How long a lock is waited for before the write is answered busy. */
  readonly timeoutMs: number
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

const jobs = new AsyncLocalStorage<string>()

/** Runs a job under its name, which the log gives as what holds a lock (story 1290). */
export const inJob = <T>(name: string, fn: () => T): T => jobs.run(jobs.getStore() ?? name, fn)

const whose = (): string =>
  requests.getStore()?.route ?? jobs.getStore() ?? 'Work of the server’s own'

/** What listens to one lock manager's locks. */
class HeldWatch {
  #tooLong = new Set<(held: HeldTooLong) => void>()
  #long = new Set<(held: HeldLong) => void>()

  constructor(readonly longMs = LONG_HELD_MS) {}

  on(listener: (held: HeldTooLong) => void): () => void {
    this.#tooLong.add(listener)
    return () => void this.#tooLong.delete(listener)
  }

  onLong(listener: (held: HeldLong) => void): () => void {
    this.#long.add(listener)
    return () => void this.#long.delete(listener)
  }

  tell(held: HeldTooLong): void {
    for (const listener of this.#tooLong) listener(held)
  }

  /** Tells of a lock held from now on, once it has been for long; returns the way to stop. */
  holds(id: number): () => void {
    const started = performance.now()
    const timer = setTimeout(() => {
      const held = {
        by: whose(),
        lock: lockName(id),
        heldMs: Math.round(performance.now() - started),
      }
      for (const listener of this.#long) listener(held)
    }, this.longMs)
    timer.unref?.()
    return () => clearTimeout(timer)
  }
}

/** `signal`, and what cuts this chain off already. */
function alsoCutOff(signal: AbortSignal): AbortSignal {
  const already = cutOffs.getStore()
  return already ? AbortSignal.any([already, signal]) : signal
}

/** Calls `over` once `ms` have gone by, the time that it was stopped for not counted (story 1263). */
function clockOf(ms: number, over: () => void) {
  let left = ms
  let since = 0
  let stops = 0
  let ended = false
  let timer: Timer | undefined
  const start = () => {
    since = performance.now()
    timer = setTimeout(over, left)
  }
  start()
  return {
    stop(): () => void {
      if (stops++ === 0) {
        clearTimeout(timer)
        left = Math.max(0, left - (performance.now() - since))
      }
      return () => {
        if (--stops === 0 && !ended) start()
      }
    },
    end(): void {
      ended = true
      clearTimeout(timer)
    },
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
    const clock = clockOf(request.holdMs, () => {
      const error = new ContentBusyError('heldTooLong')
      controller.abort(error)
      watch.tell({
        route: request.route,
        lock: lockName(id),
        heldMs: Math.round(performance.now() - started),
      })
      reject(error)
    })
    const held = () => holdClock.run(clock.stop, run)
    cutOffs.run(alsoCutOff(controller.signal), held).finally(clock.end).then(resolve, reject)
  })
}

/** A lock's own transaction, asked whether the database has it still; fails where it hasn't. */
interface OwnLock {
  stands(): Promise<void>
}
const ownLock = new AsyncLocalStorage<OwnLock>()

/**
 * Fails where a lock this chain holds was lost, so that another server may have it (story 1290).
 * Asked before every commit, and by work that puts files in place, or takes them away, just before.
 */
export async function assertLocksStand(): Promise<void> {
  await ownLock.getStore()?.stands()
}

/** Cuts the work under a lock off once: its transactions are rolled back, and it begins no more. */
class Lost {
  readonly #controller = new AbortController()
  readonly signal = alsoCutOff(this.#controller.signal)
  readonly #started = performance.now()

  constructor(
    readonly id: number,
    readonly watch: HeldWatch,
  ) {}

  now(): void {
    if (this.#controller.signal.aborted) return
    this.#controller.abort(new ContentBusyError('heldTooLong'))
    this.watch.tell({
      route: whose(),
      lock: lockName(this.id),
      heldMs: Math.round(performance.now() - this.#started),
      lost: true,
    })
  }
}

/**
 * Runs work under the lock `tx` holds, saying something on its connection often enough that Postgres
 * doesn't take it for gone. A server that stood still for too long, or lost the connection, has lost
 * the lock.
 */
async function keptAlive<T>(
  tx: Db,
  lost: Lost,
  { everyMs, answerMs }: { everyMs: number; answerMs: number },
  run: () => Promise<T>,
): Promise<T> {
  const within = ownLock.getStore()
  let over = false
  const ask = async () => {
    let timer: Timer | undefined
    const late = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('The lock did not answer.')), answerMs)
    })
    try {
      await Promise.race([tx.query('SELECT 1'), late])
    } catch {
      if (!over) lost.now()
    } finally {
      clearTimeout(timer)
    }
  }
  const stands = async () => {
    await within?.stands()
    if (!over) await ask()
    lost.signal.throwIfAborted()
  }
  const alive = setInterval(() => void ask(), everyMs)
  try {
    return await ownLock.run({ stands }, () => cutOffs.run(lost.signal, run))
  } finally {
    over = true
    clearInterval(alive)
  }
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
    const told = current?.size ? undefined : watch.holds(id)
    try {
      const run = () =>
        held.run(holding, async () => {
          await askedOfEdit(id, current, [Locks.Schema, Locks.MediaTree, Locks.ContentTree])
          await beginAtCheckpoint(id)
          return fn()
        })
      return await (bounded ? heldAtMost(request, id, watch, run) : run())
    } finally {
      told?.()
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
  readonly timeoutMs: number
  #retry: RetryPolicy
  #watch: HeldWatch

  constructor(options: LockOptions) {
    this.#watch = new HeldWatch(options.longMs)
    this.timeoutMs = options.timeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS
    this.#retry = options.retry ?? DEFAULT_RETRY
  }

  withLock<T>(id: LockId, fn: () => Promise<T>): Promise<T> {
    return reentrant(
      id,
      fn,
      (run) => guarded(() => this.#queue.hold(id, this.timeoutMs, run), this.#retry),
      this.#watch,
    )
  }

  onHeldTooLong(listener: (held: HeldTooLong) => void): () => void {
    return this.#watch.on(listener)
  }

  onHeldLong(listener: (held: HeldLong) => void): () => void {
    return this.#watch.onLong(listener)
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
  readonly timeoutMs: number
  #retry: RetryPolicy
  #watch: HeldWatch

  #idleMs: number

  constructor(db: Db, options: LockOptions) {
    this.#watch = new HeldWatch(options.longMs)
    this.#idleMs = options.idleMs ?? LOCK_IDLE_MS
    this.#db = db
    this.timeoutMs = options.timeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS
    this.#retry = options.retry ?? DEFAULT_RETRY
  }

  /** The transaction this chain is inside on this manager's pool, if any. */
  #joined(): Db | undefined {
    const store = ambient.getStore()
    if (!store?.tx || (store.owner as { locks?: unknown }).locks !== this) return undefined
    return store.tx as Db
  }

  /** Runs work under a lock in a transaction of the lock's own. How it ends is how the work ended. */
  async #inOwn<T>(id: LockId, timeout: number, run: () => Promise<T>): Promise<T> {
    const lost = new Lost(id, this.#watch)
    let working: Promise<T> | undefined
    let ended = false
    try {
      // Its limits are set with the transaction's own, in one statement.
      return await (this.#db as unknown as PostgresTransactions).transactionWith(
        {
          lock_timeout: String(timeout),
          idle_in_transaction_session_timeout: String(this.#idleMs),
        },
        async (tx) => {
          await tx.exec('SELECT pg_advisory_xact_lock(?)', [id])
          const every = { everyMs: this.#idleMs / 4, answerMs: this.timeoutMs + 5000 }
          working = keptAlive(tx, lost, every, run).finally(() => {
            ended = true
          })
          return working
        },
      )
    } catch (error) {
      if (!working) throw error
      // Its connection closed, and the work under it may go on still.
      if (!ended) lost.now()
      return working
    }
  }

  withLock<T>(id: LockId, fn: () => Promise<T>): Promise<T> {
    const timeout = Math.max(1, Math.round(this.timeoutMs))
    const take = async (tx: Db) => {
      await tx.exec(`SET LOCAL lock_timeout = ${timeout}`)
      await tx.exec('SELECT pg_advisory_xact_lock(?)', [id])
    }
    const acquire = (run: () => Promise<T>) => {
      const joined = this.#joined()
      if (!joined) return this.#queue.hold(id, this.timeoutMs, () => this.#inOwn(id, timeout, run))
      return this.#queue.hold(id, this.timeoutMs, async () => {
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

  onHeldLong(listener: (held: HeldLong) => void): () => void {
    return this.#watch.onLong(listener)
  }
}

export function createLockManager(db: Db, options: LockOptions = {}): LockManager {
  return db.dialect.name === 'postgres'
    ? new PostgresLockManager(db, options)
    : new SqliteLockManager(options)
}
