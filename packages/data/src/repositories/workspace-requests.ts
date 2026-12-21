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

/**
 * `waiting` until it is decided: `merged` by its last approval, `sent-back` to whoever
 * works in it, or `withdrawn` by its sender.
 */
export type WorkspaceRequestState = 'waiting' | 'merged' | 'sent-back' | 'withdrawn'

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
  /** Story 696: the extensions' choices answered for its merge, and who changed them last. */
  choices: RequestChoices
}

/**
 * Story 696: the answers given to the extensions' choices, by namespaced key; a choice not
 * answered takes its default at the merge. `changedBy` is whoever changed them since it was sent.
 */
export interface RequestChoices {
  answers: Record<string, string>
  changedBy: { key: string; name: string } | null
  /** Story 704: each choice's default for its sender's user groups, taken at the send. */
  defaults?: Record<string, string>
}

const choicesFrom = (raw: unknown): RequestChoices => {
  if (!raw) return { answers: {}, changedBy: null }
  const parsed = JSON.parse(String(raw)) as Partial<RequestChoices>
  return {
    answers: parsed.answers ?? {},
    changedBy: parsed.changedBy ?? null,
    ...(parsed.defaults ? { defaults: parsed.defaults } : {}),
  }
}

const choicesTo = (choices: RequestChoices | undefined): string | null =>
  choices &&
  (Object.keys(choices.answers).length > 0 ||
    choices.changedBy ||
    Object.keys(choices.defaults ?? {}).length > 0)
    ? JSON.stringify(choices)
    : null

const requestFrom = (row: Record<string, unknown>): WorkspaceRequest => ({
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
  choices: choicesFrom(row.choices),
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
    choices?: RequestChoices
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
        sent_at: DbDate.toDb(new Date()),
        choices: choicesTo(input.choices),
      })
      .execute()
    await inboxChanged(this.#db)
    return (await this.byKey(key)) as WorkspaceRequest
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

  /** Story 696: the choices answered for its merge, changed while it waits. */
  async setChoices(id: number, choices: RequestChoices): Promise<void> {
    await this.#db.q
      .updateTable('workspace_request')
      .set({ choices: choicesTo(choices) })
      .where('id', '=', id)
      .execute()
  }

  /** The request a workspace is waiting on, if any: at most one at a time. */
  async waitingFor(workspaceId: number): Promise<WorkspaceRequest | undefined> {
    const row = await this.#db.q
      .selectFrom('workspace_request')
      .selectAll()
      .where('workspace_id', '=', workspaceId)
      .where('state', '=', 'waiting')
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
      .where('state', '=', 'waiting')
      .orderBy('id')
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

  /** Requests that have ended, newest first. */
  async finished(
    skip: number,
    take: number,
  ): Promise<{ total: number; items: WorkspaceRequest[] }> {
    const counted = await this.#db.q
      .selectFrom('workspace_request')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('state', '!=', 'waiting')
      .executeTakeFirst()
    const rows = await this.#db.q
      .selectFrom('workspace_request')
      .selectAll()
      .where('state', '!=', 'waiting')
      .orderBy('id', 'desc')
      .limit(take)
      .offset(skip)
      .execute()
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

  /** Ends it, saying how; a merge names the change it made. */
  async finish(
    id: number,
    state: Exclude<WorkspaceRequestState, 'waiting'>,
    outcome: string | null,
    changeKey: string | null = null,
  ): Promise<void> {
    await this.#db.q
      .updateTable('workspace_request')
      .set({ state, outcome, change_key: changeKey, finished_at: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .execute()
    await inboxChanged(this.#db)
  }
}
