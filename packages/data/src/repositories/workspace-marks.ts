/**
 * Each item of a workspace sent for approval, marked accepted or rejected at a stage of a
 * workflow (story 666): one mark per item per stage, the latest standing, with the version of
 * the item it was made on. The rules are the server's (`workspace-requests.ts`).
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { wordsNow } from '../handles.ts'

export type WorkspaceMarkKind = 'accepted' | 'rejected'

export interface WorkspaceMark {
  workspaceId: number
  /** The workflow's alias. */
  workflow: string
  /** The stage's alias. */
  stage: string
  itemKind: string
  itemKey: string
  /** The item's name as it was when marked, cut to 255 characters. */
  itemName: string
  mark: WorkspaceMarkKind
  note: string | null
  /** Story 849: the comment the note is, in the item's thread. */
  commentId?: string | null
  /** The item as it was when marked. */
  version: string
  /** The request it was made in. */
  requestId: number | null
  markedBy: string
  markedAt: Date
}

const markFrom = (row: Record<string, unknown>): WorkspaceMark => ({
  workspaceId: Number(row.workspace_id),
  workflow: String(row.workflow),
  stage: String(row.stage),
  itemKind: String(row.item_kind),
  itemKey: String(row.item_key),
  itemName: String(row.item_name),
  mark: String(row.mark) as WorkspaceMarkKind,
  note: row.note === null || row.note === undefined ? null : String(row.note),
  commentId: row.comment_id ? String(row.comment_id) : null,
  version: String(row.version),
  requestId:
    row.request_id === null || row.request_id === undefined ? null : Number(row.request_id),
  markedBy: normaliseUuid(String(row.marked_by)),
  markedAt: DbDate.fromDb(row.marked_at) ?? new Date(0),
})

export class WorkspaceMarkRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  /** Every mark standing on a workspace's items. */
  async forWorkspace(workspaceId: number): Promise<WorkspaceMark[]> {
    const rows = await this.#db.q
      .selectFrom('workspace_mark')
      .selectAll()
      .where('workspace_id', '=', workspaceId)
      .orderBy('id')
      .execute()
    const marks = rows.map(markFrom)
    const words = await wordsNow(
      this.#db,
      marks.flatMap((m) => (m.commentId && m.note ? [{ id: m.commentId, text: m.note }] : [])),
    )
    return marks.map((m) => ({ ...m, note: words.get(m.commentId ?? '') ?? m.note }))
  }

  /** Sets an item's mark at a stage, in place of the one it had; null takes it away. */
  async set(
    at: Pick<WorkspaceMark, 'workspaceId' | 'workflow' | 'stage' | 'itemKind' | 'itemKey'>,
    mark: Omit<WorkspaceMark, keyof typeof at | 'markedAt'> | null,
  ): Promise<void> {
    await this.#db.transaction(async (tx) => {
      await tx.q
        .deleteFrom('workspace_mark')
        .where('workspace_id', '=', at.workspaceId)
        .where('workflow', '=', at.workflow)
        .where('stage', '=', at.stage)
        .where('item_kind', '=', at.itemKind)
        .where('item_key', '=', at.itemKey)
        .execute()
      if (!mark) return
      await tx.q
        .insertInto('workspace_mark')
        .values({
          workspace_id: at.workspaceId,
          workflow: at.workflow,
          stage: at.stage,
          item_kind: at.itemKind,
          item_key: at.itemKey,
          item_name: mark.itemName.slice(0, 255),
          mark: mark.mark,
          note: mark.note,
          comment_id: mark.commentId ?? null,
          version: mark.version,
          request_id: mark.requestId,
          marked_by: normaliseUuid(mark.markedBy),
          marked_at: DbDate.toDb(new Date()),
        })
        .execute()
    })
  }
}
