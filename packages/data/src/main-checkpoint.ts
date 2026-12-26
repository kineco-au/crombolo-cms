/**
 * One checkpoint for content written to Main (story 789): what holds a tree's lock in a
 * transaction is looked at as it begins and again before it commits, whoever writes. Kept by the
 * database's lock manager, which its every transaction shares. docs/workspaces.md, "In the way".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { ambient } from './ambient.ts'
import type { Db } from './database.ts'
import { type LockId, type LockManager, Locks } from './locks.ts'

export type ContentTree = 'content' | 'media'

export interface MainCheckpoint {
  /** Main as it stands before a write under `tree`'s lock; undefined where there is nothing to hold it to. */
  begin(tx: Db, tree: ContentTree): Promise<MainWatch | undefined>
  /** Asks now of branches a job will write once the request has answered. */
  ahead?(db: Db, roots: ReadonlyArray<{ id: number; path: string }>, moved: boolean): Promise<void>
}

export interface MainWatch {
  /** Looks again before the commit; what it throws undoes the write. */
  beforeCommit(tx: Db): Promise<void>
  afterCommit?(): void
}

const checkpoints = new WeakMap<LockManager, MainCheckpoint>()
const watches = new WeakMap<object, Map<ContentTree, MainWatch>>()

/** Puts `checkpoint` on every write to this database's content; one put there before gives way. */
export function setMainCheckpoint(db: Db, checkpoint: MainCheckpoint): void {
  checkpoints.set(db.locks, checkpoint)
}

// Asked when used: `locks.ts` and this module import each other.
const treeOf = (lock: LockId): ContentTree | undefined =>
  lock === Locks.ContentTree ? 'content' : lock === Locks.MediaTree ? 'media' : undefined

/** Looks at Main under `lock`, where this chain is in a transaction; once for each tree. */
export async function beginAtCheckpoint(lock: LockId): Promise<void> {
  const tree = treeOf(lock)
  const store = ambient.getStore()
  if (!tree || !store?.tx || store.lockOnly) return
  const tx = store.tx as Db
  const checkpoint = checkpoints.get(tx.locks)
  if (!checkpoint) return
  const held = watches.get(store) ?? new Map<ContentTree, MainWatch>()
  if (held.has(tree)) return
  const watch = await checkpoint.begin(tx, tree)
  if (!watch) return
  held.set(tree, watch)
  watches.set(store, held)
}

/** Runs a transaction's `fn` between the two looks; the answer is what to do once it commits. */
export async function throughCheckpoint<T>(
  tx: Db,
  locks: ReadonlySet<LockId>,
  fn: () => Promise<T>,
): Promise<{ value: T; committed(): void }> {
  for (const lock of locks) await beginAtCheckpoint(lock)
  const value = await fn()
  const store = ambient.getStore()
  const held = store ? [...(watches.get(store)?.values() ?? [])] : []
  for (const watch of held) await watch.beforeCommit(tx)
  return {
    value,
    committed: () => {
      for (const watch of held) watch.afterCommit?.()
    },
  }
}

/** Asks of branches handed to a job: taken away, or `moved`. */
export const askAhead = async (
  db: Db,
  roots: ReadonlyArray<{ id: number; path: string }>,
  moved = false,
): Promise<void> => checkpoints.get(db.locks)?.ahead?.(db, roots, moved)

/** Looks now, for a write about to be undone on purpose: a rehearsal. */
export async function lookAtCheckpoint(): Promise<void> {
  const store = ambient.getStore()
  if (!store?.tx) return
  for (const watch of watches.get(store)?.values() ?? []) await watch.beforeCommit(store.tx as Db)
}

/** A change of a scheduled workspace's that a write to Main is in the way of, as its reader may know it. */
export interface ScheduledChange {
  at: string
  /** Who scheduled it. */
  by: string
  /** Only to someone who may open it. */
  workspace?: { key: string; name: string }
  items: Array<{ kind: string; key: string; name: string; field?: string; what?: string }>
  /** Published while the write waited: it would have written over it. */
  published?: true
}

/** A write to Main in the way of a scheduled workspace, which nobody has said to go ahead with. */
export class InTheWayError extends Error {
  constructor(
    message: string,
    readonly changes: readonly ScheduledChange[],
  ) {
    super(message)
    this.name = 'InTheWayError'
  }
}

/** Who writes to Main, as the checkpoint asks. */
export interface MainWriter<P = unknown> {
  /** The person or program asked: a principal, or `operator` for the command line on the box. */
  asked?: P | 'operator'
  /** Story 854: an extension asks by itself or for someone outside the Sensitive data group. */
  keepsSensitiveFields?: true
  /** Told what is in the way already, or told to go ahead whatever is. */
  goesAhead: boolean
  /** When the request began: what was published since, it has not seen. */
  since: Date
  /** The timer publishing a scheduled one, which looks at what the others settled itself. */
  silent?: true
  /** Story 817: the items it saves to publish in a second step, by key: the draft it leaves goes. */
  serving?: Set<string>
  /** What to do once it has answered: the schedulers it is in the way of are told. */
  after?: Array<() => void>
}

const writers = new AsyncLocalStorage<MainWriter>()
let everyone: MainWriter | undefined

/** Runs `work` as this writer; what no writer is given for is the site's own code. */
export const asMainWriter = <T>(writer: MainWriter, work: () => T): T => writers.run(writer, work)

export const mainWriter = (): MainWriter | undefined => writers.getStore() ?? everyone

/** The writer of a process that is one: a command. Undefined for a server. */
export function setProcessWriter(writer: MainWriter | undefined): void {
  everyone = writer
}

/** Runs `work` as told to go ahead: asked already, or only tried out. */
export const goingAhead = <T>(work: () => T): T =>
  writers.run({ since: new Date(), ...mainWriter(), goesAhead: true }, work)

/** Does `work` once the write being made is answered, or shortly where nothing says it is. */
export function afterWrite(work: () => void): void {
  const after = mainWriter()?.after
  if (after) after.push(work)
  else setTimeout(work, 1000).unref?.()
}

/** Runs `work` as the site's own code, which nobody can be asked for. */
export const asSiteCode = <T>(work: () => T): T =>
  writers.run({ goesAhead: true, since: new Date() }, work)
