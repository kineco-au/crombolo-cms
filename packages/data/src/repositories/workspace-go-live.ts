/**
 * When a workspace goes live (story 788): the time it is scheduled for, who set it, what it held
 * then, and how it stands. The rules are the server's (`packages/server/src/workspace-go-live.ts`);
 * every write here names the `token` of the time it is about, so one about a time since changed
 * does nothing. docs/workspaces.md, "Scheduled".
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { rowLock } from '../query.ts'
import { WorkspaceFileRepository } from './workspace-files.ts'

/** `failed` is one not published at its time, which waits for a person. */
export type GoLiveState = 'scheduled' | 'failed' | 'published'

export interface WorkspaceGoLive {
  at: Date
  state: 'scheduled' | 'failed'
  /** The key of whoever set the time, whose rights it is published on. */
  by: string
  setAt: Date
  /** Of this time: a new time has another. */
  token: string
  /** What the workspace held as the time was set, by `workspaceHolds`. */
  holds: string
  /** The findings accepted as it was scheduled, by id. */
  accepted: string[]
  /** Why it can't be published, or was not. */
  reason: string | null
  /** The reason its scheduler was last told, so each is told once. */
  told: string | null
  /** How the last whole try-out went: null before the first. */
  trial: 'passed' | 'failed' | null
}

type Row = Record<string, unknown>

/** A workspace's time from its row, while it waits or was not published; undefined for none. Pure. */
export function goLiveOf(row: Row): WorkspaceGoLive | undefined {
  const at = DbDate.fromDb(row.go_live_at)
  if (!at || (row.go_live_state !== 'scheduled' && row.go_live_state !== 'failed')) return undefined
  return {
    at,
    state: row.go_live_state,
    by: normaliseUuid(String(row.go_live_by)),
    setAt: DbDate.fromDb(row.go_live_set_at) ?? at,
    token: String(row.go_live_token),
    holds: String(row.go_live_holds ?? ''),
    accepted: row.go_live_accepted ? (JSON.parse(String(row.go_live_accepted)) as string[]) : [],
    reason: row.go_live_reason ? String(row.go_live_reason) : null,
    told: row.go_live_told ? String(row.go_live_told) : null,
    trial:
      row.go_live_trial === 'passed' || row.go_live_trial === 'failed' ? row.go_live_trial : null,
  }
}

/** The time a published workspace was scheduled for, and who set it; undefined for one published by hand. Pure. */
export function wentLiveOf(row: Row): { at: Date; by: string } | undefined {
  const at = DbDate.fromDb(row.go_live_at)
  return at && row.go_live_state === 'published'
    ? { at, by: normaliseUuid(String(row.go_live_by)) }
    : undefined
}

/**
 * A fingerprint of everything a workspace changes, from its own rows alone: Main changing does
 * not move it, and any write in the workspace does, whichever release made it.
 */
export async function workspaceHolds(db: Db, id: number): Promise<string> {
  const hash = new Bun.CryptoHasher('sha256')
  const take = (rows: unknown) => hash.update(`${JSON.stringify(rows)}\n`)
  take(
    await db.q
      .selectFrom('content_version')
      .select(['id', 'node_id', 'text', 'version_date'])
      .where('workspace_id', '=', id)
      .orderBy('id')
      .execute(),
  )
  take(
    await db.q
      .selectFrom('property_value as v')
      .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
      .select([
        'v.event_id',
        'p.alias',
        'v.language_id',
        'v.segment',
        'v.environment',
        'v.varchar_value',
        'v.text_value',
        'v.int_value',
        'v.decimal_value',
        'v.date_value',
      ])
      .where('v.workspace_id', '=', id)
      .orderBy('v.id')
      .execute(),
  )
  take(
    await db.q
      .selectFrom('node')
      .select(['id', 'parent_id', 'text', 'trashed'])
      .where('workspace_id', '=', id)
      .where('id', 'not in', (eb) =>
        eb.selectFrom('content_type').select('node_id').where('workspace_id', '=', id),
      )
      .where('id', 'not in', (eb) =>
        eb.selectFrom('data_type').select('node_id').where('workspace_id', '=', id),
      )
      .orderBy('id')
      .execute(),
  )
  take(
    await db.q
      .selectFrom('workspace_document')
      .select(['node_id', 'created', 'edited', 'published', 'published_event_id', 'access'])
      .where('workspace_id', '=', id)
      .orderBy('node_id')
      .execute(),
  )
  take(
    await db.q
      .selectFrom('workspace_document_culture')
      .select(['node_id', 'language_id', 'name', 'available', 'edited', 'published'])
      .where('workspace_id', '=', id)
      .orderBy('node_id')
      .orderBy('language_id')
      .execute(),
  )
  take(
    await db.q
      .selectFrom('workspace_pending')
      .select(['id', 'node_id', 'kind', 'target_parent_id', 'sort_order'])
      .where('workspace_id', '=', id)
      .orderBy('id')
      .execute(),
  )
  take(
    await db.q
      .selectFrom('content_schedule')
      .select(['node_id', 'language_id', 'action', 'date'])
      .where('workspace_id', '=', id)
      .orderBy('id')
      .execute(),
  )
  // By what each file says now: a definition it has not changed follows Main's (story 558).
  take(
    (await new WorkspaceFileRepository(db).changes(id)).map((change) => [change.path, change.now]),
  )
  const row = await db.q
    .selectFrom('workspace')
    .select('staged_changes')
    .where('id', '=', id)
    .executeTakeFirst()
  take(row?.staged_changes ?? null)
  return hash.digest('hex').slice(0, 32)
}

/** What a time's row is cleared to. */
const NONE = {
  go_live_at: null,
  go_live_state: null,
  go_live_by: null,
  go_live_set_at: null,
  go_live_token: null,
  go_live_holds: null,
  go_live_accepted: null,
  go_live_reason: null,
  go_live_told: null,
  go_live_trial: null,
  go_live_checked_at: null,
  go_live_claim: null,
  go_live_claimed_at: null,
} as const

/**
 * Story 788: a workspace scheduled, or approved and waiting, has a request that `stands_in`,
 * waiting on no workflow: a server on 0.110.0 running beside this one reads any waiting request
 * as a workspace to leave alone, and knows neither state. Nothing of this release lists it.
 */
export async function standIn(db: Db, workspaceId: number): Promise<void> {
  const open = await db.q
    .selectFrom('workspace')
    .select(['state', 'go_live_state', 'go_live_by', 'owner_key'])
    .where('id', '=', workspaceId)
    .executeTakeFirst()
  const approved = await db.q
    .selectFrom('workspace_request')
    .select('sent_by')
    .where('workspace_id', '=', workspaceId)
    .where('state', '=', 'approved')
    .executeTakeFirst()
  const scheduled = open?.go_live_state === 'scheduled' || open?.go_live_state === 'failed'
  const wanted = open?.state === 'open' && (scheduled || approved !== undefined)
  const standing = await db.q
    .selectFrom('workspace_request')
    .select(['id', 'state'])
    .where('workspace_id', '=', workspaceId)
    .where('stands_in', 'is not', null)
    .execute()
  if (wanted && standing.length === 1 && standing[0]?.state === 'waiting') return
  if (standing.length > 0)
    await db.q
      .deleteFrom('workspace_request')
      .where('workspace_id', '=', workspaceId)
      .where('stands_in', 'is not', null)
      .execute()
  if (!wanted) return
  await db.q
    .insertInto('workspace_request')
    .values({
      key: crypto.randomUUID(),
      workspace_id: workspaceId,
      sent_by: String(open.go_live_by ?? approved?.sent_by ?? open.owner_key),
      note: null,
      publish_at: null,
      accepted: null,
      state: 'waiting',
      stands_in: 'waiting',
      sent_at: DbDate.toDb(new Date()),
    })
    .execute()
}

export class WorkspaceGoLiveRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  /** A workspace's time, read under its row's lock. */
  async locked(id: number): Promise<{ open: boolean; goLive: WorkspaceGoLive | undefined }> {
    const row = await this.#db.q
      .selectFrom('workspace')
      .selectAll()
      .where('id', '=', id)
      .$call(rowLock(this.#db, 'update'))
      .executeTakeFirst()
    return { open: row?.state === 'open', goLive: row ? goLiveOf(row) : undefined }
  }

  /** Gives it a time, in place of any it had. */
  async set(
    id: number,
    time: { at: Date; by: string; holds: string; accepted: readonly string[]; tried: boolean },
  ): Promise<string> {
    const token = crypto.randomUUID()
    const now = DbDate.toDb(new Date())
    await this.#db.q
      .updateTable('workspace')
      .set({
        ...NONE,
        go_live_at: DbDate.toDb(time.at),
        go_live_state: 'scheduled',
        go_live_by: normaliseUuid(time.by),
        go_live_set_at: now,
        go_live_token: token,
        go_live_holds: time.holds,
        go_live_accepted: time.accepted.length > 0 ? JSON.stringify(time.accepted) : null,
        go_live_trial: time.tried ? 'passed' : null,
        go_live_checked_at: now,
      })
      .where('id', '=', id)
      .where('state', '=', 'open')
      .execute()
    await standIn(this.#db, id)
    return token
  }

  /** Takes its time off; false when it has none. */
  async clear(id: number): Promise<boolean> {
    const cleared = await this.#db.q
      .updateTable('workspace')
      .set(NONE)
      .where('id', '=', id)
      .where('state', '=', 'open')
      .where('go_live_state', 'is not', null)
      .executeTakeFirst()
    await standIn(this.#db, id)
    return Number(cleared.numUpdatedRows ?? 0) > 0
  }

  /** The open workspaces scheduled, by their time and then in the order they were scheduled. */
  async scheduled(before?: Date): Promise<number[]> {
    const rows = await this.#db.q
      .selectFrom('workspace')
      .select('id')
      .where('go_live_state', '=', 'scheduled')
      .where('state', '=', 'open')
      .$if(before !== undefined, (q) => q.where('go_live_at', '<=', DbDate.toDb(before as Date)))
      .orderBy('go_live_at')
      .orderBy('go_live_set_at')
      .orderBy('id')
      .execute()
    return rows.map((row) => Number(row.id))
  }

  /**
   * Takes a scheduled workspace to publish, for one server: undefined when another has it, unless
   * that one took it before `staleBefore` and has not finished, so its time is not lost with it.
   */
  async claim(id: number, token: string, staleBefore: Date): Promise<string | undefined> {
    const claim = crypto.randomUUID()
    const taken = await this.#db.q
      .updateTable('workspace')
      .set({ go_live_claim: claim, go_live_claimed_at: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .where('state', '=', 'open')
      .where('go_live_state', '=', 'scheduled')
      .where('go_live_token', '=', token)
      .where((eb) =>
        eb.or([
          eb('go_live_claimed_at', 'is', null),
          eb('go_live_claimed_at', '<', DbDate.toDb(staleBefore)),
        ]),
      )
      .executeTakeFirst()
    return Number(taken.numUpdatedRows ?? 0) > 0 ? claim : undefined
  }

  /** Gives a claim back, for the next run to take. */
  async release(id: number, claim: string): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({ go_live_claim: null, go_live_claimed_at: null })
      .where('id', '=', id)
      .where('go_live_state', '=', 'scheduled')
      .where('go_live_claim', '=', claim)
      .execute()
  }

  /** Whether `claim` still holds it, on the transaction that publishes it. */
  async claimed(id: number, claim: string): Promise<boolean> {
    const row = await this.#db.q
      .selectFrom('workspace')
      .select(['go_live_claim', 'go_live_state', 'state'])
      .where('id', '=', id)
      .$call(rowLock(this.#db, 'update'))
      .executeTakeFirst()
    return row?.state === 'open' && row.go_live_state === 'scheduled' && row.go_live_claim === claim
  }

  /** Takes a check of one last checked before `before`, for one server. */
  async takeCheck(id: number, token: string, before: Date): Promise<boolean> {
    const taken = await this.#db.q
      .updateTable('workspace')
      .set({ go_live_checked_at: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .where('go_live_state', '=', 'scheduled')
      .where('go_live_token', '=', token)
      .where((eb) =>
        eb.or([
          eb('go_live_checked_at', 'is', null),
          eb('go_live_checked_at', '<', DbDate.toDb(before)),
        ]),
      )
      .executeTakeFirst()
    return Number(taken.numUpdatedRows ?? 0) > 0
  }

  /** What a check found: why it can't be published, or null; true when that is new to its scheduler. */
  async found(
    id: number,
    token: string,
    reason: string | null,
    trial?: 'passed' | 'failed',
  ): Promise<boolean> {
    const news =
      reason === null
        ? false
        : Number(
            (
              await this.#db.q
                .updateTable('workspace')
                .set({ go_live_told: reason })
                .where('id', '=', id)
                .where('go_live_state', '=', 'scheduled')
                .where('go_live_token', '=', token)
                .where((eb) =>
                  eb.or([eb('go_live_told', 'is', null), eb('go_live_told', '!=', reason)]),
                )
                .executeTakeFirst()
            ).numUpdatedRows ?? 0,
          ) > 0
    await this.#db.q
      .updateTable('workspace')
      .set({
        go_live_reason: reason,
        ...(reason === null ? { go_live_told: null } : {}),
        ...(trial ? { go_live_trial: trial } : {}),
      })
      .where('id', '=', id)
      .where('go_live_state', '=', 'scheduled')
      .where('go_live_token', '=', token)
      .execute()
    return news
  }

  /** Not published at its time, and why: it waits for a person. False when the claim is another's. */
  async failed(id: number, claim: string, reason: string): Promise<boolean> {
    const done = await this.#db.q
      .updateTable('workspace')
      .set({
        go_live_state: 'failed',
        go_live_reason: reason,
        go_live_claim: null,
        go_live_claimed_at: null,
      })
      .where('id', '=', id)
      .where('state', '=', 'open')
      .where('go_live_state', '=', 'scheduled')
      .where('go_live_claim', '=', claim)
      .executeTakeFirst()
    return Number(done.numUpdatedRows ?? 0) > 0
  }

  /**
   * Published at its time, on the transaction that published it. Its claim stays until what
   * follows the commit is done, so a server stopped between leaves it to the next.
   */
  async published(id: number, claim: string): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({ go_live_state: 'published', go_live_reason: null, go_live_told: null })
      .where('id', '=', id)
      .where('go_live_claim', '=', claim)
      .execute()
  }

  /** Those published whose follow-up a server took before `staleBefore` and never finished. */
  async unsettled(staleBefore: Date): Promise<number[]> {
    const rows = await this.#db.q
      .selectFrom('workspace')
      .select('id')
      .where('go_live_state', '=', 'published')
      .where('go_live_claimed_at', '<', DbDate.toDb(staleBefore))
      .execute()
    return rows.map((row) => Number(row.id))
  }

  async settled(id: number): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({ go_live_claim: null, go_live_claimed_at: null })
      .where('id', '=', id)
      .where('go_live_state', '=', 'published')
      .execute()
  }
}
