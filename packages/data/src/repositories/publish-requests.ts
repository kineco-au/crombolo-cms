/**
 * A workspace asked to be published by someone who may not (story 1138): the request while it
 * waits, and the groups each person leaves out when they ask. The rules are the server's
 * (`packages/server/src/publish-requests.ts`). docs/workspaces.md, "Request to publish".
 */
import { normaliseUuid } from '@crombolo/core'
import { inboxChanged } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { requestFrom, type WorkspaceRequest } from './workspace-requests.ts'
import { type WorkspaceUntil, WorkspaceUntilRepository } from './workspace-until.ts'

export class PublishRequestRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  #waiting() {
    return this.#db.q
      .selectFrom('workspace_request')
      .selectAll()
      .where('asks', '=', 'publish')
      .where('state', '=', 'waiting')
  }

  /** Asks these groups; the workspace's row is locked, and nothing else waits on it. */
  async create(input: {
    workspaceId: number
    askedBy: string
    groups: readonly string[]
    note: string | null
    publishAt: Date | null
    until: WorkspaceUntil | null
  }): Promise<WorkspaceRequest> {
    const key = crypto.randomUUID()
    await this.#db.q
      .insertInto('workspace_request')
      .values({
        key,
        workspace_id: input.workspaceId,
        sent_by: normaliseUuid(input.askedBy),
        note: input.note,
        publish_at: input.publishAt ? DbDate.toDb(input.publishAt) : null,
        state: 'waiting',
        asks: 'publish',
        told: JSON.stringify(input.groups.map(normaliseUuid)),
        sent_at: DbDate.toDb(new Date()),
      })
      .execute()
    if (input.until)
      await new WorkspaceUntilRepository(this.#db).set(input.workspaceId, input.until, key)
    await inboxChanged(this.#db)
    return (await this.waitingOn(input.workspaceId)) as WorkspaceRequest
  }

  /** The one a workspace waits on. */
  async waitingOn(workspaceId: number): Promise<WorkspaceRequest | undefined> {
    const row = await this.#waiting().where('workspace_id', '=', workspaceId).executeTakeFirst()
    return row ? requestFrom(row) : undefined
  }

  /** Every one waiting, newest first. */
  async waiting(): Promise<WorkspaceRequest[]> {
    return (await this.#waiting().orderBy('id', 'desc').execute()).map(requestFrom)
  }

  /** The groups this person left out when they last asked. */
  async leftOut(userId: number): Promise<string[]> {
    const row = await this.#db.q
      .selectFrom('publish_request_choice')
      .select('left_out')
      .where('user_id', '=', userId)
      .executeTakeFirst()
    return row ? (JSON.parse(String(row.left_out)) as string[]) : []
  }

  async leaveOut(userId: number, groups: readonly string[]): Promise<void> {
    const left_out = JSON.stringify([...new Set(groups.map(normaliseUuid))])
    await this.#db.q
      .insertInto('publish_request_choice')
      .values({ user_id: userId, left_out })
      .onConflict((c) => c.column('user_id').doUpdateSet({ left_out }))
      .execute()
  }
}
