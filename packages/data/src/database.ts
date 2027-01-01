/** Driver-agnostic database handle. */

import { Database as BunSqlite } from 'bun:sqlite'
import { AsyncLocalStorage } from 'node:async_hooks'
import { existsSync } from 'node:fs'
import { doAfter } from './after-commit.ts'
import {
  type AmbientTransaction,
  ambient,
  ambientFor,
  beganHere,
  cutOffs,
  untilCutOff,
  writingIn,
} from './ambient.ts'
import { ContentBusyError } from './busy.ts'
import { ConnectionQueue } from './connection-queue.ts'
import { type Dialect, type DialectName, dialectFor } from './dialect.ts'
import {
  assertLocksStand,
  createLockManager,
  DEFAULT_LOCK_TIMEOUT_MS,
  type LockManager,
  locksHeld,
} from './locks.ts'
import { asLook, type Look, lookNow } from './looking.ts'
import { throughCheckpoint } from './main-checkpoint.ts'
import { type Query, queryFor } from './query.ts'
import { assertOpen, toLookAt } from './workspace-open.ts'

export interface Db {
  readonly dialect: Dialect
  readonly locks: LockManager
  /** The query builder over this handle (story 221); inside a transaction, the transaction's. */
  readonly q: Query
  /** Opened to read alone, so nothing may be made in it, a missing table included. */
  readonly readOnly?: boolean
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>
  exec(sql: string, params?: unknown[]): Promise<void>
  /** A statement that changes rows, answering how many it changed (story 426). */
  run(sql: string, params?: unknown[]): Promise<number>
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>
  /**
   * Runs `fn` against one consistent, read-only view of committed data (story
   * 174): it sees every transaction that committed before it began and nothing
   * after, and never another chain's uncommitted writes. It holds no write lock.
   */
  readSnapshot<T>(fn: (reader: Db) => Promise<T>): Promise<T>
  close(): Promise<void>
  /**
   * Postgres only: a handle on the same pool whose every transaction runs as
   * `role` with `search_path` set to `schema`, a statement on its own being a
   * transaction of its own (story 189). Closing it leaves the pool open.
   */
  confine?(role: string, schema: string): Db
  /** Postgres only: calls `onNotify` for each `NOTIFY` on `channel`; resolves to the way to stop. */
  listen?(channel: string, onNotify: (payload: string) => void): Promise<() => Promise<void>>
  /**
   * SQLite only: runs `fn` with foreign keys off on the connection, as SQLite's own table
   * rebuild needs (story 436). Refused inside a transaction, where SQLite ignores it.
   */
  withoutForeignKeys?<T>(fn: () => Promise<T>): Promise<T>
  /**
   * SQLite only, inside a transaction with foreign keys off: `table` rebuilt from its
   * definition as `rewrite` makes it, keeping its rows and indexes, as SQLite's guide to
   * changing a column's constraints does; refused if a reference is left broken.
   */
  rebuildTable?(table: string, rewrite: (definition: string) => string): Promise<void>
}

export interface ConnectOptions {
  dialect?: DialectName
  /** Postgres connection pool size. */
  poolSize?: number
  /** SQLite file path, or ':memory:'. Ignored for Postgres. */
  file?: string
  /** A saved SQLite database (`serialize()`) an in-memory one starts as a copy of. */
  image?: Uint8Array
  /** Postgres connection string. Ignored for SQLite. */
  url?: string
  /** How long a write waits for a content lock; defaults to `CROMBOLO_LOCK_TIMEOUT_SECONDS`, else 15s. */
  lockTimeoutMs?: number
  /**
   * A connection that cannot write (story 156): SQLite opened read-only, an
   * existing file only; on Postgres every statement in a read-only transaction,
   * and no extension created.
   */
  readOnly?: boolean
}

const TRANSACTION_ENDED = 'This transaction has ended.'

/**
 * Set at the start of every Postgres transaction crombolo opens (story 559), not on
 * the connection, so they hold behind any pooler. A transaction left idle is ended by
 * Postgres after a minute; a statement after five, which no query or migration of ours
 * comes near, and migrations lift both for their own steps.
 */
export const POSTGRES_TRANSACTION_LIMITS: Readonly<Record<string, string>> = {
  statement_timeout: '5min',
  idle_in_transaction_session_timeout: '60s',
}

/** One statement setting each of `settings` for the rest of the transaction. */
function setLocal(settings: Readonly<Record<string, string>>): string {
  const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`
  return `SELECT ${Object.entries(settings)
    .map(([name, value]) => `set_config(${quoted(name)}, ${quoted(value)}, true)`)
    .join(', ')}`
}

export function resolveLockTimeoutMs(options: ConnectOptions = {}): number {
  if (options.lockTimeoutMs !== undefined) return options.lockTimeoutMs
  const seconds = Number(Bun.env.CROMBOLO_LOCK_TIMEOUT_SECONDS)
  return Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : DEFAULT_LOCK_TIMEOUT_MS
}

/** Handles opened read-only, which cannot take the write lock a transaction begins with. */
const readOnlyHandles = new WeakSet<BunSqlite>()

/** How long a look waits for the file, which is held only as it is opened for the first time. */
const LOOK_WAITS_MS = 2000

class SqliteDb implements Db {
  readonly dialect = dialectFor('sqlite')
  get readOnly(): boolean {
    return readOnlyHandles.has(this.#db)
  }
  readonly locks: LockManager
  get q(): Query {
    return queryFor(this.#looking ?? this)
  }
  #db: BunSqlite
  #inTransaction: boolean
  #queue: ConnectionQueue
  /** The database file, for a read-only connection beside this one; absent in memory. */
  #file: string | undefined
  #reader: { db: BunSqlite; queue: ConnectionQueue } | undefined
  /** A transaction's handle refuses statements once it has ended (story 559). */
  #ended: { ended: boolean } | undefined
  /** What looks have still to write (`looking.ts`). */
  readonly #pending: Look['pending'] = new Map()

  constructor(
    db: BunSqlite,
    locks?: LockManager,
    inTransaction = false,
    queue?: ConnectionQueue,
    lockTimeoutMs?: number,
    file?: string,
  ) {
    this.#db = db
    this.locks = locks ?? createLockManager(this, { timeoutMs: lockTimeoutMs })
    this.#inTransaction = inTransaction
    this.#queue = queue ?? new ConnectionQueue(lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS)
    this.#file = file
  }

  /** Where a look reads: a connection of its own (story 1257). */
  get #looking(): Db | undefined {
    const look = this.#inTransaction ? undefined : lookNow()
    return look?.owner === this.#db ? look.reader : undefined
  }

  /** Runs what only looks. In memory there is no second connection, so it waits like the rest. */
  async look<T>(run: () => Promise<T>, failed: Look['failed']): Promise<T> {
    if (this.#inTransaction || !this.#file || this.#file === ':memory:' || lookNow()) return run()
    const connection = new BunSqlite(this.#file, { readonly: true })
    readOnlyHandles.add(connection)
    const look: Look = {
      owner: this.#db,
      reader: new SqliteDb(connection, this.locks),
      over: false,
      later: [],
      pending: this.#pending,
      failed,
    }
    try {
      connection.exec(`PRAGMA busy_timeout = ${LOOK_WAITS_MS}`)
      return await asLook(look, run)
    } finally {
      look.over = true
      connection.close()
      for (const write of look.later) setImmediate(write)
    }
  }

  /** Runs what writes to a workspace once that is seen to be open; undefined where nothing is to be seen to. */
  #looked<T>(sql: string, run: (db: Db) => Promise<T>): Promise<T> | undefined {
    const tx = this.#inTransaction ? this : ambientFor<Db>(this.#db)
    const ids = toLookAt(sql, tx)
    if (ids.length === 0) return undefined
    return tx ? assertOpen(tx, ids).then(() => run(tx)) : this.transaction(run)
  }

  /** Runs one statement once the connection is this chain's: at once, unless another's is open. */
  async #alone<T>(sql: string, run: () => T): Promise<T> {
    const given = this.#queue.turns.before()
    if (given) await given
    if (this.#ended?.ended) throw new Error(TRANSACTION_ENDED)
    const turn = this.#queue.turn(sql, this.#inTransaction)
    if (!turn) return run()
    const release = await turn
    try {
      const signal = cutOffs.getStore()
      if (signal?.aborted) throw signal.reason
      return run()
    } finally {
      release()
    }
  }

  query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    const looking = this.#looking
    if (looking) return looking.query<T>(sql, params)
    const looked = this.#looked(sql, (db) => db.query<T>(sql, params))
    if (looked) return looked
    return this.#alone(
      sql,
      () => this.#db.query(this.dialect.render(sql)).all(...(params as never[])) as T[],
    )
  }

  async rebuildTable(table: string, rewrite: (definition: string) => string): Promise<void> {
    if (!/^[a-z_]+$/.test(table)) throw new Error(`"${table}" is not a table name.`)
    const [found] = await this.query<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?",
      [table],
    )
    if (!found) throw new Error(`There is no ${table} table to rebuild.`)
    const indexes = await this.query<{ sql: string }>(
      "SELECT sql FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL",
      [table],
    )
    const definition = rewrite(found.sql)
    if (definition === found.sql) throw new Error(`The ${table} table is not as expected.`)
    const rebuilt = `${table}_rebuilt`
    await this.exec(
      definition.replace(
        new RegExp(`^CREATE TABLE\\s+"?${table}"?`, 'i'),
        `CREATE TABLE ${rebuilt}`,
      ),
    )
    await this.exec(`INSERT INTO ${rebuilt} SELECT * FROM ${table}`)
    await this.exec(`DROP TABLE ${table}`)
    await this.exec(`ALTER TABLE ${rebuilt} RENAME TO ${table}`)
    for (const index of indexes) await this.exec(index.sql)
    const broken = await this.query('PRAGMA foreign_key_check')
    if (broken.length > 0)
      throw new Error(`Rebuilding ${table} left ${broken.length} reference(s) broken.`)
  }

  async withoutForeignKeys<T>(fn: () => Promise<T>): Promise<T> {
    if (this.#inTransaction)
      throw new Error('Foreign keys are turned off only outside a transaction.')
    // In somebody's transaction SQLite would ignore it, and say nothing.
    const set = (to: 'ON' | 'OFF') => {
      const sql = `PRAGMA foreign_keys = ${to}`
      return this.#alone(sql, () => this.#db.exec(sql))
    }
    await set('OFF')
    try {
      return await fn()
    } finally {
      await set('ON')
    }
  }

  exec(sql: string, params: unknown[] = []): Promise<void> {
    const looking = this.#looking
    if (looking) return looking.exec(sql, params)
    const looked = this.#looked(sql, (db) => db.exec(sql, params))
    if (looked) return looked
    return this.#alone(sql, () => {
      this.#db.query(this.dialect.render(sql)).run(...(params as never[]))
    })
  }

  run(sql: string, params: unknown[] = []): Promise<number> {
    const looking = this.#looking
    if (looking) return looking.run(sql, params)
    const looked = this.#looked(sql, (db) => db.run(sql, params))
    if (looked) return looked
    return this.#alone(
      sql,
      () => this.#db.query(this.dialect.render(sql)).run(...(params as never[])).changes,
    )
  }

  async transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    if (this.#inTransaction) return fn(this)
    const looking = this.#looking
    if (looking) return looking.transaction(fn)
    const joined = ambientFor<Db>(this.#db)
    if (joined) return fn(joined)
    const signal = cutOffs.getStore()
    if (signal?.aborted) throw signal.reason
    const tx = new SqliteDb(this.#db, this.locks, true, this.#queue)
    const ended = { ended: false }
    tx.#ended = ended
    const began = beganHere()
    const given = this.#queue.turns.before()
    if (given) await given
    const release = await this.#queue.next()
    const store: AmbientTransaction<unknown> = {
      owner: this.#db,
      tx,
      within: ambient.getStore(),
      began,
    }
    let value: T
    try {
      // IMMEDIATE takes the write lock at the start, waiting out busy_timeout for it. A deferred
      // BEGIN reads first and upgrades later, and an upgrade after another process (a running
      // site beside a command) has committed fails at once with SQLITE_BUSY, no wait.
      this.#db.exec(readOnlyHandles.has(this.#db) ? 'BEGIN' : 'BEGIN IMMEDIATE')
      this.#queue.began(store)
      try {
        const done = await untilCutOff(
          () => ambient.run(store, () => throughCheckpoint(tx, locksHeld(), () => fn(tx))),
          signal,
        )
        this.#db.exec('COMMIT')
        done.committed()
        value = done.value
      } catch (error) {
        // SQLite ends the transaction itself on some failures, a full disk among them: what
        // failed is what is said, not that there was nothing left to roll back.
        if (this.#db.inTransaction) this.#db.exec('ROLLBACK')
        throw error
      } finally {
        store.tx = undefined
        ended.ended = true
        this.#queue.ended()
      }
    } finally {
      release()
    }
    await doAfter(this, store.after)
    return value
  }

  /**
   * On a file, a read-only connection of its own in one read transaction: WAL
   * gives it a snapshot as of its first read, writers carry on, and nothing this
   * connection has not committed is visible. In memory there is no second
   * connection to open, so it reads inside a transaction on this one, which at
   * least keeps other chains' writes out until it ends.
   */
  async readSnapshot<T>(fn: (reader: Db) => Promise<T>): Promise<T> {
    if (this.#inTransaction || !this.#file || this.#file === ':memory:') return this.transaction(fn)
    this.#reader ??= {
      db: new BunSqlite(this.#file, { readonly: true }),
      queue: new ConnectionQueue(DEFAULT_LOCK_TIMEOUT_MS),
    }
    const reader = this.#reader
    const release = await reader.queue.next()
    try {
      reader.db.exec('BEGIN')
      try {
        return await fn(new SqliteDb(reader.db, this.locks, true, reader.queue))
      } finally {
        reader.db.exec('COMMIT')
      }
    } finally {
      release()
    }
  }

  async close(): Promise<void> {
    await Promise.all(this.#pending.values())
    this.#reader?.db.close()
    this.#db.close()
  }
}

interface SqlTag {
  unsafe(sql: string, params?: unknown[]): Promise<unknown>
  begin<T>(fn: (tx: SqlTag) => Promise<T>): Promise<T>
  close(): Promise<void>
  listen(
    channel: string,
    onNotify: (payload: string) => void,
  ): Promise<{ unlisten(): Promise<void> }>
  reserve(options?: { signal?: AbortSignal }): Promise<SqlTag & { release(): void }>
}

/**
 * Postgres refuses a statement it prepared before a table of its was made again or changed, as a
 * restore or an upgrade beside a running server does (story 1073), or before a type of its
 * parameters was. It says so before the statement runs, so nothing of it was done.
 */
const isStale = (error: unknown): boolean => {
  const { routine, message } = (error ?? {}) as { routine?: unknown; message?: unknown }
  return (
    routine === 'RevalidateCachedQuery' ||
    /^(cached plan must not change result type|cache lookup failed for type \d+|type with OID \d+ does not exist)$/.test(
      String(message),
    )
  )
}

/** How often what was refused so is asked again: a restore may still be making tables. */
const STALE_TRIES = 5

/** Every statement of a pool, written another way once one was stale, so each is prepared again. */
class Prepared {
  #times = 0

  written(sql: string): string {
    return this.#times === 0 ? sql : `${sql}\n/* ${this.#times} */`
  }

  /** Runs `ask` again, on fresh statements, while it is refused as stale and `may` be. */
  async fresh<T>(ask: () => Promise<T>, may: () => boolean = () => true): Promise<T> {
    for (let tries = 1; ; tries++) {
      const from = this.#times
      try {
        return await ask()
      } catch (error) {
        if (!isStale(error)) throw error
        if (this.#times === from) this.#times += 1
        if (tries === STALE_TRIES || !may()) throw error
      }
    }
  }
}

/** Whether what the async chain runs has only read, for a transaction and each it is in. */
interface Reading {
  only: boolean
  within?: Reading
}
const reading = new AsyncLocalStorage<Reading>()

/** A statement that may write; one that locks rows counts as one. */
const mayWrite = (sql: string): boolean =>
  !/^\s*(select|with|show|set)\b/i.test(sql) || /\b(insert|update|delete|merge|share)\b/i.test(sql)

function noted(sql: string): void {
  // Where the innermost has written, those it is in are marked too.
  if (!reading.getStore()?.only || !mayWrite(sql)) return
  for (let at = reading.getStore(); at; at = at.within) at.only = false
}

class PostgresDb implements Db {
  readonly dialect = dialectFor('postgres')
  readonly locks: LockManager
  get q(): Query {
    return queryFor(this)
  }
  #sql: SqlTag
  #inTransaction: boolean

  #readOnly: boolean
  /** What every transaction begins with; a confined handle's role and search path. */
  #prelude: readonly string[]
  /** A confined handle borrows the pool, so closing it closes nothing. */
  #borrowed: boolean
  /** How long to wait for a pooled connection before answering busy, as for a content lock. */
  #waitMs: number
  #prepared: Prepared

  constructor(
    sql: SqlTag,
    locks?: LockManager,
    inTransaction = false,
    lockTimeoutMs?: number,
    readOnly = false,
    prelude: readonly string[] = [],
    prepared = new Prepared(),
  ) {
    this.#sql = sql
    this.#prepared = prepared
    this.#waitMs = lockTimeoutMs ?? DEFAULT_LOCK_TIMEOUT_MS
    this.locks = locks ?? createLockManager(this, { timeoutMs: lockTimeoutMs })
    this.#inTransaction = inTransaction
    this.#readOnly = readOnly
    this.#prelude = prelude
    this.#borrowed = prelude.length > 0
  }

  get readOnly(): boolean {
    return this.#readOnly
  }

  /** A statement outside a transaction that needs one: read-only, or confined. */
  get #wraps(): boolean {
    return !this.#inTransaction && (this.#readOnly || this.#prelude.length > 0)
  }

  /**
   * Sees to it that a workspace is open before it is written to, or answers that the statement
   * needs a transaction to hold it so. Beside a transaction of this chain's it is only looked at,
   * as it can't wait for what that holds.
   */
  async #standsAlone(sql: string): Promise<boolean> {
    const ids = toLookAt(sql, this)
    if (ids.length === 0) return false
    if (!this.#inTransaction && !writingIn(this)) return true
    await assertOpen(this, ids, this.#inTransaction ? 'key share' : 'none')
    return false
  }

  /**
   * Runs `work` on a connection of the pool's own (story 559): one waited for at most
   * `#waitMs`, then answered busy, rather than queued for as long as the pool stays full.
   * Inside a transaction, on the transaction's.
   */
  async #connected<T>(work: (sql: SqlTag) => Promise<T>): Promise<T> {
    if (this.#inTransaction) return work(this.#sql)
    let connection: SqlTag & { release(): void }
    try {
      connection = await this.#sql.reserve({ signal: AbortSignal.timeout(this.#waitMs) })
    } catch (error) {
      if ((error as { name?: unknown } | null)?.name === 'TimeoutError')
        throw new ContentBusyError('pool')
      throw error
    }
    try {
      return await work(connection)
    } finally {
      connection.release()
    }
  }

  /** One statement; outside a transaction, asked again where it was stale. */
  async #asked(sql: string, params: unknown[]): Promise<unknown> {
    noted(sql)
    const rendered = this.dialect.render(sql)
    const ask = () => this.#connected((c) => c.unsafe(this.#prepared.written(rendered), params))
    return this.#inTransaction ? ask() : this.#prepared.fresh(ask)
  }

  async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
    if (this.#wraps || (await this.#standsAlone(sql)))
      return this.transaction((tx) => tx.query<T>(sql, params))
    return (await this.#asked(sql, params)) as T[]
  }

  async exec(sql: string, params: unknown[] = []): Promise<void> {
    if (this.#wraps || (await this.#standsAlone(sql)))
      return this.transaction((tx) => tx.exec(sql, params))
    await this.#asked(sql, params)
  }

  async run(sql: string, params: unknown[] = []): Promise<number> {
    if (this.#wraps || (await this.#standsAlone(sql)))
      return this.transaction((tx) => tx.run(sql, params))
    const result = (await this.#asked(sql, params)) as { count?: number }
    return Number(result.count ?? 0)
  }

  confine(role: string, schema: string): Db {
    const q = (id: string) => this.dialect.quote(id)
    const prelude = [`SET LOCAL ROLE ${q(role)}`, `SET LOCAL search_path TO ${q(schema)}`]
    return new PostgresDb(
      this.#sql,
      this.locks,
      false,
      this.#waitMs,
      this.#readOnly,
      prelude,
      this.#prepared,
    )
  }

  /**
   * Nested calls join the enclosing transaction, as they do on SQLite. The
   * chain is marked as inside one, so a deadlock is not retried into a
   * transaction Postgres has already aborted.
   */
  transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T> {
    return this.#begun({}, false, fn)
  }

  /**
   * A lock's own transaction, begun with `settings` set in the same statement as its limits:
   * what is written under the lock is written, and looked at, in another (story 789).
   */
  transactionWith<T>(
    settings: Readonly<Record<string, string>>,
    fn: (tx: Db) => Promise<T>,
  ): Promise<T> {
    return this.#begun(settings, true, fn)
  }

  /**
   * A transaction with a stale statement in it is over, and what it did is taken back. Where it and
   * all it ran only read, it is run again; a lock's own is not, as what ran under it may have committed.
   */
  #begun<T>(
    settings: Readonly<Record<string, string>>,
    lockOnly: boolean,
    fn: (tx: Db) => Promise<T>,
  ): Promise<T> {
    if (this.#inTransaction) return fn(this)
    return this.#again(!lockOnly, () => this.#beginOnce(settings, lockOnly, fn))
  }

  #again<T>(may: boolean, begin: () => Promise<T>): Promise<T> {
    let ran: Reading = { only: true }
    return this.#prepared.fresh(
      () => {
        ran = { only: true, within: reading.getStore() }
        return reading.run(ran, begin)
      },
      () => may && ran.only,
    )
  }

  async #beginOnce<T>(
    settings: Readonly<Record<string, string>>,
    lockOnly: boolean,
    fn: (tx: Db) => Promise<T>,
  ): Promise<T> {
    const signal = cutOffs.getStore()
    if (signal?.aborted) throw signal.reason
    let committed = () => {}
    let after: AmbientTransaction<unknown>['after']
    const began = beganHere()
    const value = await this.#connected((connection) =>
      connection.begin(async (sql) => {
        if (this.#readOnly) await sql.unsafe('SET TRANSACTION READ ONLY')
        await sql.unsafe(setLocal({ ...POSTGRES_TRANSACTION_LIMITS, ...settings }))
        for (const statement of this.#prelude) await sql.unsafe(statement)
        const tx = this.#within(sql, this.#readOnly)
        // A confined one sees an owner's tables alone, and writes nothing of Main's.
        const store: AmbientTransaction<unknown> = {
          owner: this,
          tx,
          lockOnly: lockOnly || this.#prelude.length > 0,
          began,
        }
        try {
          const done = await untilCutOff(
            () => ambient.run(store, () => throughCheckpoint(tx, locksHeld(), () => fn(tx))),
            signal,
          )
          committed = done.committed
          after = store.after
          // Last before the commit: what was read under a lock lost since may be another's by now.
          if (!lockOnly && !reading.getStore()?.only) await assertLocksStand()
          return done.value
        } finally {
          store.tx = undefined
        }
      }),
    )
    committed()
    await doAfter(this, after)
    return value
  }

  /** A `REPEATABLE READ, READ ONLY` transaction: one snapshot for every statement in it. */
  async readSnapshot<T>(fn: (reader: Db) => Promise<T>): Promise<T> {
    if (this.#inTransaction) return fn(this)
    return this.#again(true, () =>
      this.#connected((connection) =>
        connection.begin(async (sql) => {
          await sql.unsafe('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
          await sql.unsafe(setLocal(POSTGRES_TRANSACTION_LIMITS))
          for (const statement of this.#prelude) await sql.unsafe(statement)
          return fn(this.#within(sql, false))
        }),
      ),
    )
  }

  /** The handle of a transaction on `sql`. */
  #within(sql: SqlTag, readOnly: boolean): PostgresDb {
    return new PostgresDb(sql, this.locks, true, undefined, readOnly, [], this.#prepared)
  }

  async close(): Promise<void> {
    if (!this.#borrowed) await this.#sql.close()
  }

  async listen(channel: string, onNotify: (payload: string) => void): Promise<() => Promise<void>> {
    if (this.#inTransaction) throw new Error('A transaction cannot listen.')
    const subscription = await this.#sql.listen(channel, onNotify)
    return () => subscription.unlisten()
  }
}

export function resolveDialectName(options: ConnectOptions = {}): DialectName {
  return options.dialect ?? (Bun.env.CROMBOLO_DB as DialectName | undefined) ?? 'sqlite'
}

export async function connect(options: ConnectOptions = {}): Promise<Db> {
  if (resolveDialectName(options) === 'postgres') {
    const url = options.url ?? Bun.env.CROMBOLO_POSTGRES_URL ?? Bun.env.DATABASE_URL
    if (!url) throw new Error('Postgres selected but no connection string was provided.')
    const { SQL } = await import('bun')
    // A modest pool: many short-lived connections exhaust Postgres' client limit,
    // and a single process does not need more.
    const sql = new SQL({ url, max: options.poolSize ?? 5 }) as unknown as SqlTag
    const db = new PostgresDb(
      sql,
      undefined,
      false,
      resolveLockTimeoutMs(options),
      options.readOnly === true,
    )
    if (!options.readOnly) await db.exec('CREATE EXTENSION IF NOT EXISTS citext')
    return db
  }
  if (options.readOnly) {
    const file = options.file
    if (!file || file === ':memory:' || !existsSync(file))
      throw new Error(`There is no database at ${file ?? '(none configured)'}.`)
    const sqlite = new BunSqlite(file, { readonly: true })
    readOnlyHandles.add(sqlite)
    sqlite.exec(`PRAGMA busy_timeout = ${resolveLockTimeoutMs(options)}`)
    return new SqliteDb(sqlite, undefined, false, undefined, resolveLockTimeoutMs(options))
  }
  const inMemory = (options.file ?? ':memory:') === ':memory:'
  const sqlite =
    options.image && inMemory
      ? BunSqlite.deserialize(options.image)
      : new BunSqlite(options.file ?? ':memory:', { create: true })
  // A write waits for the lock as long as a content lock is waited for on Postgres (15s by
  // default), so a command run beside a busy server waits for it rather than failing. Said first,
  // as the last connection to close holds the file while another opens it.
  sqlite.exec(`PRAGMA busy_timeout = ${resolveLockTimeoutMs(options)}`)
  sqlite.exec('PRAGMA journal_mode = WAL')
  sqlite.exec('PRAGMA foreign_keys = ON')
  return new SqliteDb(
    sqlite,
    undefined,
    false,
    undefined,
    resolveLockTimeoutMs(options),
    options.file,
  )
}

/**
 * Runs what only looks at the site, which a long write on SQLite doesn't hold up (`looking.ts`).
 * On Postgres it runs as it is.
 */
export const onlyLooking = <T>(
  db: Db,
  run: () => Promise<T>,
  failed: (error: unknown) => void,
): Promise<T> => (db instanceof SqliteDb ? db.look(run, failed) : run())

/**
 * Makes the SQLite database at `to` what `from` holds, in one transaction (story 1001), so that
 * who has it open reads the one or the other: replacing its file beneath them would damage it.
 */
export function putBackSqlite(from: string, to: string): void {
  const sqlite = new BunSqlite(to, { readwrite: true, create: false })
  const named = (name: string) => `"${name.replaceAll('"', '""')}"`
  const held = (schema: string) =>
    sqlite
      .query(`SELECT type, name, sql FROM ${schema}.sqlite_master ORDER BY rowid`)
      .all() as Array<{ type: string; name: string; sql: string | null }>
  /** Every row, under the id it had. */
  const copy = (table: string) => {
    const columns = sqlite
      .query('SELECT name FROM pragma_table_xinfo(?, ?) WHERE hidden = 0')
      .all(table, 'put_back') as Array<{ name: string }>
    const { wr } = sqlite
      .query("SELECT wr FROM pragma_table_list WHERE schema = 'put_back' AND name = ?")
      .get(table) as { wr: number }
    const all = [...(wr ? [] : ['rowid']), ...columns.map(({ name }) => named(name))].join(', ')
    sqlite.exec(
      `INSERT INTO main.${named(table)} (${all}) SELECT ${all} FROM put_back.${named(table)}`,
    )
  }
  const virtual = ({ sql }: { sql: string | null }) => /^create virtual/i.test(sql ?? '')
  try {
    sqlite.exec(`PRAGMA busy_timeout = ${resolveLockTimeoutMs()}`)
    sqlite.exec('PRAGMA foreign_keys = OFF')
    sqlite.run('ATTACH ? AS put_back', [from])
    sqlite.exec('BEGIN IMMEDIATE')
    try {
      const here = held('main')
      for (const one of [...here.filter(virtual), ...here.filter((one) => !virtual(one))])
        if (one.type === 'table' || one.type === 'view')
          if (!one.name.startsWith('sqlite_'))
            sqlite.exec(`DROP ${one.type} IF EXISTS main.${named(one.name)}`)
      const there = held('put_back').filter(({ sql }) => sql !== null)
      const tables = there.filter(({ type }) => type === 'table')
      const full = tables.filter(virtual)
      for (const { sql } of full) sqlite.exec(sql as string)
      // A full-text table makes tables of its own, which only it may write.
      const its = new Set(held('main').map(({ name }) => name))
      const plain = tables.filter(({ name }) => !its.has(name) && !name.startsWith('sqlite_'))
      for (const { sql } of plain) sqlite.exec(sql as string)
      for (const { name } of plain) copy(name)
      for (const { name, sql } of full)
        if (/[(,]\s*content\s*=/i.test(sql as string))
          sqlite.exec(`INSERT INTO main.${named(name)} (${named(name)}) VALUES ('rebuild')`)
        else copy(name)
      if (tables.some(({ name }) => name === 'sqlite_sequence')) {
        sqlite.exec('DELETE FROM main.sqlite_sequence')
        copy('sqlite_sequence')
      }
      for (const { type, sql } of there) if (type !== 'table') sqlite.exec(sql as string)
      const { user_version } = sqlite.query('PRAGMA put_back.user_version').get() as {
        user_version: number
      }
      sqlite.exec(`PRAGMA main.user_version = ${user_version}`)
      sqlite.exec('COMMIT')
    } catch (error) {
      if (sqlite.inTransaction) sqlite.exec('ROLLBACK')
      throw error
    }
  } finally {
    sqlite.close()
  }
}

/**
 * Waits out whoever is writing to a SQLite file, and throws where they hold it longer than a wait
 * may last. One that can't be read as a database has nobody writing to it.
 */
export function assertNotLocked(file: string): void {
  let sqlite: BunSqlite | undefined
  try {
    sqlite = new BunSqlite(file, { readwrite: true, create: false })
    sqlite.exec(`PRAGMA busy_timeout = ${resolveLockTimeoutMs()}`)
    sqlite.exec('BEGIN IMMEDIATE')
    sqlite.exec('ROLLBACK')
  } catch (error) {
    if (/locked|busy/i.test(String(error))) throw error
  } finally {
    sqlite?.close()
  }
}

/** Whether anything else has this SQLite file open, at work in it or not (story 1111). */
export function openElsewhere(file: string): boolean {
  let sqlite: BunSqlite | undefined
  try {
    sqlite = new BunSqlite(file, { readwrite: true, create: false })
    // Each connection to a file with a write-ahead log keeps a shared lock on it while it is open.
    sqlite.exec('PRAGMA locking_mode = EXCLUSIVE')
    sqlite.exec('BEGIN IMMEDIATE')
    sqlite.exec('ROLLBACK')
    return false
  } catch (error) {
    return /locked|busy/i.test(String(error))
  } finally {
    sqlite?.close()
  }
}

/**
 * A copy of a SQLite file as its readers see it, write-ahead log included: a plain
 * file copy leaves out whatever is committed but not yet checkpointed.
 */
export function copySqliteFile(from: string, to: string): void {
  const sqlite = new BunSqlite(from, { readwrite: true, create: false })
  try {
    sqlite.exec(`PRAGMA busy_timeout = ${resolveLockTimeoutMs()}`)
    sqlite.run('VACUUM INTO ?', [to])
  } finally {
    sqlite.close()
  }
}
