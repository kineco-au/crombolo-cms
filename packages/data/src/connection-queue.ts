/**
 * Whose turn a SQLite connection is (story 1263, `docs/architecture.md`). A transaction holds the
 * connection from its beginning to its end; what any other async chain asks of it waits, in the
 * order asked, as those on Postgres run on connections of their own.
 */
import { type AmbientTransaction, holdClock, isInside } from './ambient.ts'
import { ContentBusyError } from './busy.ts'

/** What a test hears of the queue; put on the global, as each process has a copy of this module. */
export interface QueueWatch {
  /** A transaction began; what is returned is called at its end. */
  began(): () => void
  /** The open transaction runs a statement. */
  ran?(sql: string): void
  /** A statement, or a transaction where there is none, waits for the one open now. */
  waits(sql: string | undefined): void
  /** What waited gave up: the transaction it waited for had run nothing in all that time. */
  stalled(waiter: Error): void
  /** How long a transaction may run nothing while others wait, where less than the lock's time. */
  idleMs?: number
}
const WATCH = Symbol.for('crombolo.sqlite.queue')
const watch = () => (globalThis as { [WATCH]?: QueueWatch })[WATCH]

interface Open {
  store: AmbientTransaction<unknown>
  /** When it last ran a statement, and which. */
  ran: number
  last: string
  ended: (() => void) | undefined
}

export class ConnectionQueue {
  #tail: Promise<void> = Promise.resolve()
  #open: Open | undefined
  /** How many have the connection or wait for it. */
  #asked = 0
  readonly #idleMs: number

  constructor(idleMs: number) {
    this.#idleMs = idleMs
  }

  /** Before a statement: undefined where this chain may run it now, as almost always. */
  turn(sql: string, own: boolean): Promise<() => void> | undefined {
    const open = this.#open
    if (!open) return undefined
    if (own || isInside(open.store)) {
      open.ran = performance.now()
      open.last = sql
      watch()?.ran?.(sql)
      return undefined
    }
    return this.next(sql)
  }

  /** Waits for the connection; what is returned lets the next at it. */
  async next(sql?: string): Promise<() => void> {
    const previous = this.#tail
    let release!: () => void
    this.#tail = new Promise<void>((resolve) => {
      release = () => {
        this.#asked -= 1
        resolve()
      }
    })
    this.#asked += 1
    if (this.#asked === 1) return release
    if (this.#open) watch()?.waits(sql)
    const counted = holdClock.getStore()?.()
    try {
      await this.#unlessIdle(previous, sql)
    } catch (error) {
      void previous.then(release)
      throw error
    } finally {
      counted?.()
    }
    return release
  }

  began(store: AmbientTransaction<unknown>): void {
    this.#open = { store, ran: performance.now(), last: 'BEGIN', ended: watch()?.began() }
  }

  ended(): void {
    this.#open?.ended?.()
    this.#open = undefined
  }

  /**
   * A transaction that runs nothing for as long as a content lock is waited for may be waiting
   * for the very work that waits here: it is refused as busy, so that neither waits for ever.
   */
  #unlessIdle(previous: Promise<void>, sql: string | undefined): Promise<void> {
    const limit = Math.min(this.#idleMs, watch()?.idleMs ?? this.#idleMs)
    const waiter = new Error(`Waited for a transaction that ran nothing: ${sql ?? 'BEGIN'}`)
    return new Promise<void>((resolve, reject) => {
      const look = () => {
        const left = this.#open ? limit - (performance.now() - this.#open.ran) : limit
        if (left > 0) timer = setTimeout(look, left)
        else {
          waiter.message += `\nThe last it ran: ${this.#open?.last}`
          watch()?.stalled(waiter)
          const busy = new ContentBusyError('lockTimeout')
          busy.cause = waiter
          reject(busy)
        }
      }
      let timer = setTimeout(look, limit)
      void previous.then(() => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
}
