/**
 * An administrator's publish without approval, told to each approver it passed over (story
 * 672), and a workspace approved and ready to merge, told to its sender and whoever held it
 * (story 787): one row per person, in their Inbox until they read it. The rules are the server's
 * (`without-approval.ts`).
 */
import { normaliseUuid } from '@crombolo/core'
import { inboxChanged } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'

export interface ApprovalNotice {
  id: number
  /** Null for a publish without approval; `ready` for a workspace approved and waiting. */
  kind: 'ready' | null
  /**
   * What went ahead: a workspace merged, a page written in Main, or (story 684) an item of a
   * kind a workflow covers, a media or Library item or a file, written there.
   */
  subject: { kind: 'workspace' | 'page' | 'item'; key: string; name: string }
  /** The workflows it went ahead without, by name. */
  workflows: string[]
  reason: string
  by: { key: string; name: string }
  to: string
  at: Date
  readAt: Date | null
}

export interface ApprovalNoticeInput {
  kind?: 'ready'
  subject: ApprovalNotice['subject']
  workflows: readonly string[]
  reason: string
  by: { key: string; name: string }
}

export class ApprovalNoticeRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  /**
   * Tells each of these people, once: someone already told the same thing, unread, is not
   * told again. Answers those newly told.
   */
  async tell(to: readonly string[], input: ApprovalNoticeInput): Promise<string[]> {
    const told: string[] = []
    for (const person of [...new Set(to.map(normaliseUuid))]) {
      const already = await this.#db.q
        .selectFrom('approval_notice')
        .select('id')
        .where('to_key', '=', person)
        .where('subject_key', '=', normaliseUuid(input.subject.key))
        .where('by_key', '=', normaliseUuid(input.by.key))
        .where('reason', '=', input.reason)
        .where('kind', input.kind ? '=' : 'is', input.kind ?? null)
        .where('read_at', 'is', null)
        .executeTakeFirst()
      if (already) continue
      await this.#db.q
        .insertInto('approval_notice')
        .values({
          to_key: person,
          kind: input.kind ?? null,
          subject_kind: input.subject.kind,
          subject_key: normaliseUuid(input.subject.key),
          subject_name: input.subject.name.slice(0, 255),
          workflows: JSON.stringify(input.workflows),
          reason: input.reason,
          by_key: normaliseUuid(input.by.key),
          by_name: input.by.name.slice(0, 255),
          noticed_at: DbDate.toDb(new Date()),
        })
        .execute()
      told.push(person)
    }
    if (told.length > 0) await inboxChanged(this.#db)
    return told
  }

  /** Those told to someone, newest first: all, or only what they have or have not read. */
  async toldTo(userKey: string, which: 'all' | 'read' | 'unread'): Promise<ApprovalNotice[]> {
    const rows = await this.#db.q
      .selectFrom('approval_notice')
      .selectAll()
      .where('to_key', '=', normaliseUuid(userKey))
      .$if(which === 'unread', (q) => q.where('read_at', 'is', null))
      .$if(which === 'read', (q) => q.where('read_at', 'is not', null))
      .orderBy('noticed_at', 'desc')
      .orderBy('id', 'desc')
      .execute()
    return rows.map((row) => ({
      id: Number(row.id),
      kind: row.kind === 'ready' ? 'ready' : null,
      subject: {
        kind:
          row.subject_kind === 'page' || row.subject_kind === 'item'
            ? row.subject_kind
            : 'workspace',
        key: normaliseUuid(String(row.subject_key)),
        name: String(row.subject_name),
      },
      workflows: JSON.parse(String(row.workflows)) as string[],
      reason: String(row.reason),
      by: { key: normaliseUuid(String(row.by_key)), name: String(row.by_name) },
      to: normaliseUuid(String(row.to_key)),
      at: DbDate.fromDb(row.noticed_at) ?? new Date(0),
      readAt: DbDate.fromDb(row.read_at) ?? null,
    }))
  }

  /** Story 787: a workspace no longer approved and waiting is ready for nobody. */
  async noLongerReady(workspaceKey: string): Promise<void> {
    const changed = await this.#db.q
      .updateTable('approval_notice')
      .set({ read_at: DbDate.toDb(new Date()) })
      .where('kind', '=', 'ready')
      .where('subject_key', '=', normaliseUuid(workspaceKey))
      .where('read_at', 'is', null)
      .executeTakeFirst()
    if (Number(changed.numUpdatedRows ?? 0) > 0) await inboxChanged(this.#db)
  }

  /** Marks one read by whom it was told to; false when it is not theirs. */
  async markRead(id: number, userKey: string): Promise<boolean> {
    const changed = await this.#db.q
      .updateTable('approval_notice')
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
