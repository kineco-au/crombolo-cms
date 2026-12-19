/**
 * Workspaces given a new owner when their owner's rights were taken away (story 682): the
 * record of each, which is also what tells the new owner in their Inbox until they read it.
 * The rules are the server's (`workspace-handover.ts`).
 */
import { normaliseUuid } from '@crombolo/core'
import { inboxChanged } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'

export interface WorkspaceHandover {
  id: number
  workspace: { id: number; key: string; name: string }
  from: { key: string; name: string }
  to: string
  by: { key: string; name: string } | null
  at: Date
  readAt: Date | null
}

export class WorkspaceHandoverRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  async record(input: {
    workspaceId: number
    from: { key: string; name: string }
    to: string
    by: { key: string; name: string } | null
  }): Promise<void> {
    await this.#db.q
      .insertInto('workspace_handover')
      .values({
        workspace_id: input.workspaceId,
        from_key: normaliseUuid(input.from.key),
        from_name: input.from.name.slice(0, 255),
        to_key: normaliseUuid(input.to),
        by_key: input.by ? normaliseUuid(input.by.key) : null,
        by_name: input.by ? input.by.name.slice(0, 255) : null,
        handed_at: DbDate.toDb(new Date()),
      })
      .execute()
    await inboxChanged(this.#db)
  }

  /** Those handed to someone, newest first: all, or only what they have or have not read. */
  async toldTo(userKey: string, which: 'all' | 'read' | 'unread'): Promise<WorkspaceHandover[]> {
    const rows = await this.#db.q
      .selectFrom('workspace_handover as h')
      .innerJoin('workspace as w', 'w.id', 'h.workspace_id')
      .select([
        'h.id',
        'h.workspace_id',
        'h.from_key',
        'h.from_name',
        'h.to_key',
        'h.by_key',
        'h.by_name',
        'h.handed_at',
        'h.read_at',
        'w.key as workspace_key',
        'w.name as workspace_name',
      ])
      .where('h.to_key', '=', normaliseUuid(userKey))
      .$if(which === 'unread', (q) => q.where('h.read_at', 'is', null))
      .$if(which === 'read', (q) => q.where('h.read_at', 'is not', null))
      .orderBy('h.handed_at', 'desc')
      .orderBy('h.id', 'desc')
      .execute()
    return rows.map((row) => ({
      id: Number(row.id),
      workspace: {
        id: Number(row.workspace_id),
        key: normaliseUuid(String(row.workspace_key)),
        name: String(row.workspace_name),
      },
      from: { key: normaliseUuid(String(row.from_key)), name: String(row.from_name) },
      to: normaliseUuid(String(row.to_key)),
      by: row.by_key
        ? { key: normaliseUuid(String(row.by_key)), name: String(row.by_name ?? '') }
        : null,
      at: DbDate.fromDb(row.handed_at) ?? new Date(0),
      readAt: DbDate.fromDb(row.read_at) ?? null,
    }))
  }

  /** Marks one read by whom it was handed to; false when it is not theirs. */
  async markRead(id: number, userKey: string): Promise<boolean> {
    const changed = await this.#db.q
      .updateTable('workspace_handover')
      .set({ read_at: DbDate.toDb(new Date()) })
      .where('id', '=', id)
      .where('to_key', '=', normaliseUuid(userKey))
      .where('read_at', 'is', null)
      .executeTakeFirst()
    const done = Number(changed.numUpdatedRows ?? 0) > 0
    if (done) await inboxChanged(this.#db)
    return done
  }
}
