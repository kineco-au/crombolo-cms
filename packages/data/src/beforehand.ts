/**
 * What a write finds it needs that no transaction may wait for, as a file copied in the store
 * (story 1314): done once its transaction is undone and its locks are free, and the write run again.
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { insideTransaction } from './ambient.ts'
import { ContentBusyError } from './busy.ts'
import { locksHeld } from './locks.ts'

/** How often a write is run in all: once it has what it asked for, it asks again only if what it reads has changed. */
export const TIMES_RUN = 4

interface Done {
  value: unknown
  undo: () => Promise<unknown>
  used: boolean
}

class Running {
  readonly done = new Map<string, Done>()
  readonly keys: string[] = []
  keysGiven = 0
  over = false

  again(): void {
    this.keysGiven = 0
    for (const each of this.done.values()) each.used = false
  }
}

class NeededBeforehand extends Error {
  constructor(
    readonly running: Running,
    readonly key: string,
    readonly work: () => Promise<unknown>,
    readonly undo: () => Promise<unknown>,
  ) {
    super('This is done before the transaction it is asked for in.')
  }
}

const running = new AsyncLocalStorage<Running>()

const current = (): Running | undefined => {
  const at = running.getStore()
  return at?.over ? undefined : at
}

/**
 * Runs a write, and again from its start after each thing it asks for with `beforehand`, so
 * `write` must leave nothing behind when it fails. What was done for one that doesn't stand, or
 * that it came not to use, is undone. Inside another, a transaction or a lock it is only run.
 */
export async function withBeforehand<T>(
  write: () => Promise<T>,
  stands: (answer: T) => boolean = () => true,
): Promise<T> {
  if (current() || insideTransaction() || locksHeld().size > 0) return write()
  const at = new Running()
  let stood = false
  try {
    for (let time = 1; ; time += 1) {
      at.again()
      try {
        const answer = await running.run(at, write)
        stood = stands(answer)
        return answer
      } catch (error) {
        if (!(error instanceof NeededBeforehand) || error.running !== at) throw error
        if (time === TIMES_RUN) throw new ContentBusyError('busy')
        at.done.set(error.key, { value: await error.work(), undo: error.undo, used: false })
      }
    }
  } finally {
    at.over = true
    for (const { undo, used } of at.done.values())
      if (!stood || !used) await undo().catch(() => undefined)
  }
}

/**
 * What `work` answers, done before the write this is in begins; now where nothing can run that
 * again, and then `undo` is the caller's to see to.
 */
export async function beforehand<T>(
  key: string,
  work: () => Promise<T>,
  undo: (done: T) => Promise<unknown> = async () => undefined,
): Promise<T> {
  const at = insideTransaction() ? current() : undefined
  if (!at) return work()
  const done = at.done.get(key)
  if (!done) {
    let value: T
    throw new NeededBeforehand(
      at,
      key,
      async () => {
        value = await work()
        return value
      },
      () => undo(value),
    )
  }
  done.used = true
  return done.value as T
}

/** A new item's key, the same each time the write that makes it is run. */
export function keyMade(): string {
  const at = current()
  if (!at) return crypto.randomUUID()
  const nth = at.keysGiven
  at.keysGiven += 1
  at.keys[nth] ??= crypto.randomUUID()
  return at.keys[nth] as string
}
