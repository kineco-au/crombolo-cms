/**
 * What a request writes to a workspace is written only while the workspace is open (story 1330):
 * each transaction that writes to one looks again first, under the lock a publish takes.
 * docs/workspaces.md, "Once it is published".
 */
import { AsyncLocalStorage } from 'node:async_hooks'
import { sql } from 'kysely'
import type { Db } from './database.ts'
import { type RowLock, rowLock } from './query.ts'

/** Said of a write to a workspace that has been published. */
export const PUBLISHED_ALREADY = 'This workspace was published already.'

/** Thrown in the transaction of such a write, which then writes nothing. */
export class WorkspacePublishedError extends Error {
  constructor(readonly workspaceId: number) {
    super(PUBLISHED_ALREADY)
    this.name = 'WorkspacePublishedError'
  }
}

/** The tables that hold what a workspace is, and what is in it. */
export const OF_WORKSPACES: ReadonlySet<string> = new Set([
  'change_source_staged',
  'content_schedule',
  'content_type',
  'content_version',
  'content_version_record',
  'data_type',
  'linked_workspace',
  'node',
  'page_comment',
  'page_comment_thread',
  'property_value',
  'translation_job',
  'workspace',
  'workspace_conflict_raised',
  'workspace_document',
  'workspace_document_culture',
  'workspace_file',
  'workspace_group',
  'workspace_handover',
  'workspace_link',
  'workspace_mark',
  'workspace_member',
  'workspace_pending',
  'workspace_request',
  'workspace_schedule',
])

const WRITTEN = /\b(?:insert\s+into|update|delete\s+from)\s+["`]?(\w+)/gi

/** Whether a statement writes to what a workspace is or holds. Pure. */
export const writesToWorkspaces = (sql: string): boolean =>
  [...sql.matchAll(WRITTEN)].some(([, table]) => OF_WORKSPACES.has((table ?? '').toLowerCase()))

const works = new AsyncLocalStorage<Set<number>>()
/** By a transaction's handle, the workspaces it holds open until it ends. */
const held = new WeakMap<Db, Set<number>>()

/** Runs a request, which may name the workspaces it writes to with `namesWorkspace`. */
export const namingWorkspaces = <T>(work: () => T): T => works.run(new Set(), work)

/** From here on, what this request writes to workspaces is written only while this one is open. */
export function namesWorkspace(id: number): void {
  works.getStore()?.add(id)
}

/** The request publishes or deletes it itself, and has looked. */
export function namesNoLonger(id: number): void {
  works.getStore()?.delete(id)
}

/** Runs what a workspace may have done to it even once it is published, and what follows a commit. */
export const evenPublished = <T>(work: () => T): T => works.run(new Set(), work)

/** The workspaces to look at before `tx` runs a statement; none where it holds them already. */
export function toLookAt(sql: string, tx?: Db): number[] {
  const named = works.getStore()
  if (!named || named.size === 0 || !writesToWorkspaces(sql)) return []
  const has = tx && held.get(tx)
  return [...named].filter((id) => !has?.has(id)).sort((a, b) => a - b)
}

const stateOf = async (db: Db, id: number, lock?: RowLock) => {
  const query = db.q.selectFrom('workspace').select('state').where('id', '=', id)
  return (await (lock ? query.$call(rowLock(db, lock)) : query).executeTakeFirst())?.state
}

/** The state of one held so, for which the publish that has it is waited as long as for a lock. */
async function heldState(tx: Db, id: number, lock: 'update' | 'key share') {
  if (tx.dialect.name !== 'postgres') return stateOf(tx, id)
  if (lock === 'key share') {
    const free = await stateOf(tx, id, 'key share skip locked')
    if (free !== undefined) return free
  }
  const was = await tx.q
    .selectNoFrom(sql<string>`current_setting('lock_timeout')`.as('timeout'))
    .executeTakeFirst()
  const wait = (time: string) =>
    tx.q.selectNoFrom(sql`set_config('lock_timeout', ${time}, true)`.as('timeout')).execute()
  await wait(String(tx.locks.timeoutMs))
  const state = await stateOf(tx, id, lock)
  await wait(was?.timeout ?? '0')
  return state
}

/**
 * Refuses one that has been published. In a transaction they stay open until it ends: others may
 * write to them beside it, and whoever publishes or deletes one waits. `update` is for deleting it.
 */
export async function assertOpen(
  db: Db,
  ids: readonly number[],
  lock: 'update' | 'key share' | 'none' = 'key share',
): Promise<void> {
  for (const id of ids) {
    const state = lock === 'none' ? await stateOf(db, id) : await heldState(db, id, lock)
    if (state === 'merged') throw new WorkspacePublishedError(id)
  }
  if (lock === 'none') return
  const has = held.get(db) ?? new Set()
  for (const id of ids) has.add(id)
  held.set(db, has)
}
