/**
 * A workspace sent for approval (story 664): one row per send, with who sent it, their
 * note, the time it publishes at, and how it ended. Each covering workflow's part is an
 * `approval_request` beneath it (`workspace_request_id`). What the rules decide is the
 * server's (`packages/server/src/workspace-requests.ts`); this only keeps the record.
 * docs/workflows.md, "A workspace sent for approval".
 */
import { normaliseUuid } from '@crombolo/core'
import { inboxChanged } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { rowLock } from '../query.ts'
import { ApprovalRepository, written } from './approvals.ts'
import { standIn, workspaceHolds } from './workspace-go-live.ts'
import { type WorkspaceUntil, WorkspaceUntilRepository } from './workspace-until.ts'

/**
 * `waiting` until it is decided: `merged` by its last approval, `sent-back` to whoever
 * works in it, or `withdrawn` by its sender. Story 787: `approved` and not merged yet, where
 * it was held or its time had passed. Story 1138: `scheduled` for one asked to be published that
 * whoever was asked gave a time.
 */
export type WorkspaceRequestState =
  | 'waiting'
  | 'approved'
  | 'merged'
  | 'sent-back'
  | 'withdrawn'
  | 'scheduled'

/** The states of a request that has not ended: its workspace is read only. */
export const OPEN_REQUEST_STATES = [
  'waiting',
  'approved',
] as const satisfies readonly WorkspaceRequestState[]

/** Whether a request has not ended: waiting for approval, or approved and not merged. Pure. */
export const requestOpen = (request: { state: WorkspaceRequestState }): boolean =>
  request.state === 'waiting' || request.state === 'approved'

export interface WorkspaceRequest {
  id: number
  key: string
  workspaceId: number
  /** The sender's key. */
  sentBy: string
  note: string | null
  /** When the pages its merge publishes or takes down go live; null for at the merge. */
  publishAt: Date | null
  /** The findings accepted as it was sent, which its merge accepts again. */
  accepted: string[]
  state: WorkspaceRequestState
  /** How it ended, in words: who sent it back and why, or what the last rehearsal found. */
  outcome: string | null
  /** The change its merge made. */
  changeKey: string | null
  sentAt: Date
  finishedAt: Date | null
  /** Story 787: who asked for it to be held once approved; null where it merges by itself. */
  heldBy: string | null
  /** When its last approval came, for one that waited to be merged. */
  approvedAt: Date | null
  /** The time it was to go live at, where that passed before it was approved. */
  passedAt: Date | null
  /** Story 788: what the workspace held as it was approved (`workspaceHolds`). */
  approvedHolds: string | null
  /**
   * Story 1138: asked of the people who may publish it, not sent for approval. Kept by
   * `PublishRequestRepository`: every reader here but `byKey`, `byId` and `locked` passes it over.
   */
  asks: 'publish' | null
  /** The keys of the groups asked. */
  told: string[]
}

/** Whom requests are listed for: a person, and the groups they are in. */
export interface RequestReader {
  key: string
  groupKeys?: readonly string[]
}

export const requestFrom = (row: Record<string, unknown>): WorkspaceRequest => ({
  id: Number(row.id),
  key: normaliseUuid(String(row.key)),
  workspaceId: Number(row.workspace_id),
  sentBy: normaliseUuid(String(row.sent_by)),
  note: row.note === null || row.note === undefined ? null : String(row.note),
  publishAt: DbDate.fromDb(row.publish_at) ?? null,
  accepted: row.accepted ? (JSON.parse(String(row.accepted)) as string[]) : [],
  state: String(row.state) as WorkspaceRequestState,
  outcome: row.outcome === null || row.outcome === undefined ? null : String(row.outcome),
  changeKey: row.change_key ? String(row.change_key) : null,
  sentAt: DbDate.fromDb(row.sent_at) ?? new Date(0),
  finishedAt: DbDate.fromDb(row.finished_at) ?? null,
  heldBy: row.held_by ? normaliseUuid(String(row.held_by)) : null,
  approvedAt: DbDate.fromDb(row.approved_at) ?? null,
  passedAt: DbDate.fromDb(row.passed_at) ?? null,
  approvedHolds: row.approved_holds ? String(row.approved_holds) : null,
  asks: row.asks ? 'publish' : null,
  told: row.told ? (JSON.parse(String(row.told)) as string[]).map(normaliseUuid) : [],
})

export class WorkspaceRequestRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  async create(input: {
    workspaceId: number
    sentBy: string
    note: string | null
    publishAt: Date | null
    accepted: readonly string[]
    heldBy?: string | null
    /** Story 1117: when the pages it puts up come down again. */
    until?: WorkspaceUntil | null | undefined
  }): Promise<WorkspaceRequest> {
    const key = crypto.randomUUID()
    await this.#db.q
      .insertInto('workspace_request')
      .values({
        key,
        workspace_id: input.workspaceId,
        sent_by: normaliseUuid(input.sentBy),
        note: input.note,
        publish_at: input.publishAt ? DbDate.toDb(input.publishAt) : null,
        accepted: input.accepted.length > 0 ? JSON.stringify(input.accepted) : null,
        state: 'waiting',
        held_by: input.heldBy ? normaliseUuid(input.heldBy) : null,
        sent_at: DbDate.toDb(new Date()),
      })
      .execute()
    const made = (await this.byKey(key)) as WorkspaceRequest
    if (input.until)
      await new WorkspaceUntilRepository(this.#db).set(input.workspaceId, input.until, made.key)
    const released = await this.#db.q
      .selectFrom('workspace')
      .select('release_id')
      .where('id', '=', input.workspaceId)
      .where('release_id', 'is not', null)
      .executeTakeFirst()
    if (made.publishAt || released) await new ApprovalRepository(this.#db).holdForItsTime(made)
    // Story 790: what stood in for a release gives way to the request itself.
    if (released) await standIn(this.#db, input.workspaceId)
    await inboxChanged(this.#db)
    return made
  }

  async byKey(key: string): Promise<WorkspaceRequest | undefined> {
    const row = await this.#db.q
      .selectFrom('workspace_request')
      .selectAll()
      .where('key', '=', normaliseUuid(key))
      .executeTakeFirst()
    return row ? requestFrom(row) : undefined
  }

  async byId(id: number): Promise<WorkspaceRequest | undefined> {
    const row = await this.#db.q
      .selectFrom('workspace_request')
      .selectAll()
      .where('id', '=', id)
      .executeTakeFirst()
    return row ? requestFrom(row) : undefined
  }

  /** Story 705: a request read under its row's lock, taken before any of its parts' rows. */
  async locked(id: number): Promise<WorkspaceRequest | undefined> {
    const row = await this.#db.q
      .selectFrom('workspace_request')
      .selectAll()
      .where('id', '=', id)
      .$call(rowLock(this.#db, 'update'))
      .executeTakeFirst()
    return row ? requestFrom(row) : undefined
  }

  /** The request a workspace is waiting on, if any: at most one at a time. */
  async waitingFor(workspaceId: number): Promise<WorkspaceRequest | undefined> {
    const row = await this.#db.q
      .selectFrom('workspace_request')
      .selectAll()
      .where('stands_in', 'is', null)
      .where('asks', 'is', null)
      .where('workspace_id', '=', workspaceId)
      .where('state', '=', 'waiting')
      .orderBy('id', 'desc')
      .executeTakeFirst()
    return row ? requestFrom(row) : undefined
  }

  /** Story 787: the request a workspace is in that has not ended: waiting, or approved. */
  async openFor(workspaceId: number): Promise<WorkspaceRequest | undefined> {
    const row = await this.#db.q
      .selectFrom('workspace_request')
      .selectAll()
      .where('stands_in', 'is', null)
      .where('asks', 'is', null)
      .where('workspace_id', '=', workspaceId)
      .where('state', 'in', [...OPEN_REQUEST_STATES])
      .orderBy('id', 'desc')
      .executeTakeFirst()
    return row ? requestFrom(row) : undefined
  }

  /** Which of these workspaces are waiting for approval, asked for all of them at once. */
  async waitingAmong(workspaceIds: readonly number[]): Promise<Set<number>> {
    if (workspaceIds.length === 0) return new Set()
    const rows = await this.#db.q
      .selectFrom('workspace_request')
      .select('workspace_id')
      .where('stands_in', 'is', null)
      .where('asks', 'is', null)
      .where('workspace_id', 'in', [...new Set(workspaceIds)])
      .where('state', '=', 'waiting')
      .execute()
    return new Set(rows.map((row) => Number(row.workspace_id)))
  }

  /** A workspace's requests, newest first. */
  async forWorkspace(workspaceId: number, limit = 20): Promise<WorkspaceRequest[]> {
    const rows = await this.#db.q
      .selectFrom('workspace_request')
      .selectAll()
      .where('stands_in', 'is', null)
      .where('asks', 'is', null)
      .where('workspace_id', '=', workspaceId)
      .orderBy('id', 'desc')
      .limit(limit)
      .execute()
    return rows.map(requestFrom)
  }

  /** Every request still waiting, oldest first. */
  async waiting(): Promise<WorkspaceRequest[]> {
    const rows = await this.#db.q
      .selectFrom('workspace_request')
      .selectAll()
      .where('stands_in', 'is', null)
      .where('asks', 'is', null)
      .where('state', '=', 'waiting')
      .orderBy('id')
      .execute()
    return rows.map(requestFrom)
  }

  /** Story 787: every request approved whose workspace is not merged yet, oldest first. */
  async approved(): Promise<WorkspaceRequest[]> {
    const rows = await this.#db.q
      .selectFrom('workspace_request as r')
      .innerJoin('workspace as w', 'w.id', 'r.workspace_id')
      .selectAll('r')
      .where('r.state', '=', 'approved')
      .where('w.state', '=', 'open')
      .orderBy('r.id')
      .execute()
    return rows.map(requestFrom)
  }

  /** Story 693: requests merged on approval whose pages go live after `now`, oldest first. */
  async scheduledAfter(now: Date): Promise<WorkspaceRequest[]> {
    const rows = await this.#db.q
      .selectFrom('workspace_request')
      .selectAll()
      .where('state', '=', 'merged')
      .where('publish_at', 'is not', null)
      .orderBy('id')
      .execute()
    return rows
      .map(requestFrom)
      .filter((r) => r.publishAt !== null && r.publishAt.getTime() > now.getTime())
  }

  /** Story 854: the requests this person sent, decided or marked, or whose workspace they work in. */
  #involving(who: RequestReader) {
    const user = normaliseUuid(who.key)
    const groups = [...new Set((who.groupKeys ?? []).map(normaliseUuid))]
    return this.#db.q
      .selectFrom('workspace_request')
      .where('stands_in', 'is', null)
      .where('asks', 'is', null)
      .where((eb) =>
        eb.or([
          eb('sent_by', '=', user),
          eb(
            'id',
            'in',
            eb
              .selectFrom('approval_request as a')
              .innerJoin('approval_history as h', 'h.request_id', 'a.id')
              .select('a.workspace_request_id')
              .where('a.workspace_request_id', 'is not', null)
              .where('h.kind', '!=', 'sent')
              .where('h.user_key', '=', user),
          ),
          eb(
            'workspace_id',
            'in',
            eb.selectFrom('workspace').select('id').where('owner_key', '=', user),
          ),
          eb(
            'workspace_id',
            'in',
            eb.selectFrom('workspace_member').select('workspace_id').where('user_key', '=', user),
          ),
          ...(groups.length > 0
            ? [
                eb(
                  'workspace_id',
                  'in',
                  eb
                    .selectFrom('workspace_group')
                    .select('workspace_id')
                    .where('group_key', 'in', groups),
                ),
              ]
            : []),
        ]),
      )
  }

  /** Story 854: whether any request, waiting or ended, is one of this person's. */
  async involves(who: RequestReader): Promise<boolean> {
    return (await this.#involving(who).select('id').limit(1).executeTakeFirst()) !== undefined
  }

  /** Requests that have ended, newest first; those involving `who` alone, where given. */
  async finished(
    skip: number,
    take: number,
    who?: RequestReader,
  ): Promise<{ total: number; items: WorkspaceRequest[] }> {
    const ended = () =>
      (who
        ? this.#involving(who)
        : this.#db.q
            .selectFrom('workspace_request')
            .where('stands_in', 'is', null)
            .where('asks', 'is', null)
      ).where('state', 'not in', [...OPEN_REQUEST_STATES])
    const counted = await ended()
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirst()
    const rows = await ended().selectAll().orderBy('id', 'desc').limit(take).offset(skip).execute()
    return { total: Number(counted?.n ?? 0), items: rows.map(requestFrom) }
  }

  /** Story 682: a waiting request's sender, whose rights its merge uses, given to someone else. */
  async setSender(id: number, userKey: string): Promise<void> {
    await this.#db.q
      .updateTable('workspace_request')
      .set({ sent_by: normaliseUuid(userKey) })
      .where('id', '=', id)
      .execute()
    await inboxChanged(this.#db)
  }

  /** Story 787: holds it once approved; whoever asked first is kept. */
  async hold(id: number, userKey: string): Promise<void> {
    await this.#db.q
      .updateTable('workspace_request')
      .set({ held_by: normaliseUuid(userKey) })
      .where('id', '=', id)
      .where('held_by', 'is', null)
      .execute()
    await inboxChanged(this.#db)
  }

  /** Story 842: what was accepted of it, by its sender and its approvers, kept as it is approved. */
  async setAccepted(id: number, accepted: readonly string[]): Promise<void> {
    await this.#db.q
      .updateTable('workspace_request')
      .set({ accepted: JSON.stringify(accepted) })
      .where('id', '=', id)
      .execute()
  }

  /** Story 790: the time it was sent with taken off, as it goes live with its release. */
  async dropTime(id: number): Promise<void> {
    await this.#db.q
      .updateTable('workspace_request')
      .set({ publish_at: null })
      .where('id', '=', id)
      .execute()
    await inboxChanged(this.#db)
  }

  /**
   * Story 787: approved and waiting to be merged; a time of its own that `passed` is taken off,
   * and one its workspace is now `scheduled` for (story 788) is the workspace's.
   */
  async approve(
    request: Pick<WorkspaceRequest, 'id' | 'workspaceId'>,
    passed: Date | null,
    scheduled = false,
  ): Promise<void> {
    await this.#db.q
      .updateTable('workspace_request')
      .set({
        state: 'approved',
        approved_at: DbDate.toDb(new Date()),
        approved_holds: await workspaceHolds(this.#db, request.workspaceId),
        ...(passed ? { publish_at: null, passed_at: DbDate.toDb(passed) } : {}),
        ...(scheduled ? { publish_at: null } : {}),
      })
      .where('id', '=', request.id)
      .execute()
    await new ApprovalRepository(this.#db).noLongerHeldForItsTime(request.id)
    await standIn(this.#db, request.workspaceId)
    await inboxChanged(this.#db)
  }

  /**
   * Story 1117: the change that takes down what a workspace put up is approved as that was: with
   * its request, each workflow's part and what each said, sent by whoever set the time.
   */
  async approvedAs(from: number, to: number, sentBy: string): Promise<void> {
    const q = this.#db.q
    const held = await q
      .selectFrom('workspace_request')
      .selectAll()
      .where('workspace_id', '=', from)
      .where('stands_in', 'is', null)
      .where('asks', 'is', null)
      .where('state', 'in', [...OPEN_REQUEST_STATES, 'merged'])
      .orderBy('id', 'desc')
      .executeTakeFirst()
    if (!held) return
    const { id: _, ...request } = held
    const key = crypto.randomUUID()
    await q
      .insertInto('workspace_request')
      .values({
        ...written(request),
        key,
        workspace_id: to,
        sent_by: normaliseUuid(sentBy),
        state: 'approved',
        note: null,
        publish_at: null,
        accepted: null,
        outcome: null,
        change_key: null,
        finished_at: null,
        held_by: null,
        approved_at: written(request).approved_at ?? DbDate.toDb(new Date()),
        passed_at: null,
        // Its pages may go in Main before then, and are passed over.
        approved_holds: null,
      })
      .execute()
    const made = (await this.byKey(key)) as WorkspaceRequest
    for (const part of await new ApprovalRepository(this.#db).ofWorkspaceRequest(Number(held.id)))
      await new ApprovalRepository(this.#db).copyPart(part.id, made.id)
  }

  /** Ends it, saying how; a merge names the change it made. */
  async finish(
    id: number,
    state: Exclude<WorkspaceRequestState, 'waiting' | 'approved'>,
    outcome: string | null,
    changeKey: string | null = null,
  ): Promise<void> {
    await this.#db.q
      .updateTable('workspace_request')
      .set({
        state,
        outcome,
        change_key: changeKey,
        finished_at: DbDate.toDb(new Date()),
        // Story 788: published whole, so nothing of it waits for the time it was sent with.
        ...(state === 'merged' ? { publish_at: null } : {}),
      })
      .where('id', '=', id)
      .execute()
    await new ApprovalRepository(this.#db).noLongerHeldForItsTime(id)
    const ended = await this.byId(id)
    if (ended && state !== 'merged')
      await new WorkspaceUntilRepository(this.#db).clear(ended.workspaceId, ended.key)
    if (ended) await standIn(this.#db, ended.workspaceId)
    await inboxChanged(this.#db)
  }
}
