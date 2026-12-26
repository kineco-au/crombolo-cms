/** The threads the notes on rejections start (story 849), for the migration and at run time. */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from './database.ts'
import { DbDate } from './dialect.ts'

/** A page's node, or 0 for an item that is no page: the workspace's own copy, else Main's. */
export async function nodeOfItem(
  db: Db,
  item: { kind: string; key: string },
  workspaceId: number,
): Promise<number> {
  if (item.kind !== 'page' || !/^[0-9a-f-]{32,36}$/i.test(item.key)) return 0
  const rows = await db.q
    .selectFrom('node')
    .select(['id', 'workspace_id'])
    .where('unique_id', '=', normaliseUuid(item.key))
    .where((eb) => eb.or([eb('workspace_id', 'is', null), eb('workspace_id', '=', workspaceId)]))
    .execute()
  return Number((rows.find((row) => row.workspace_id !== null) ?? rows[0])?.id ?? 0)
}

/**
 * Starts the thread of each rejection whose note is in none: those from before the upgrade, and
 * those a server of the release before writes beside this one. In one workspace, or all.
 */
export async function threadNotes(db: Db, workspaceId?: number): Promise<void> {
  const notes = await db.q
    .selectFrom('workspace_mark as m')
    .innerJoin('workspace as w', 'w.id', 'm.workspace_id')
    .selectAll('m')
    .select(['w.key as workspace_key', 'w.state', 'w.merged_at', 'w.merged_by'])
    .where('m.mark', '=', 'rejected')
    .where('m.note', 'is not', null)
    .where('m.comment_id', 'is', null)
    .$if(workspaceId !== undefined, (q) => q.where('m.workspace_id', '=', workspaceId as number))
    .orderBy('m.marked_at')
    .orderBy('m.id')
    .execute()
  if (notes.length === 0) return
  await db.transaction(async (tx) => {
    /** What one person said of an item at several stages is said once. */
    const said = new Map<string, string>()
    for (const note of notes) {
      const by = normaliseUuid(String(note.marked_by))
      const item = { kind: String(note.item_kind), key: String(note.item_key) }
      const workspace = Number(note.workspace_id)
      const id = JSON.stringify([workspace, item, by, note.note])
      const comment = said.get(id) ?? crypto.randomUUID()
      // Claimed first, so two servers reading it at once start one comment.
      const claimed = await tx.q
        .updateTable('workspace_mark')
        .set({ comment_id: comment })
        .where('id', '=', Number(note.id))
        .where('comment_id', 'is', null)
        .returning('id')
        .execute()
      if (claimed.length === 0 || said.has(id)) continue
      said.set(id, comment)
      const at = DbDate.toDb(DbDate.fromDb(note.marked_at) ?? new Date(0))
      const merged = note.state === 'merged'
      const change = merged
        ? await tx.q
            .selectFrom('content_transfer_run')
            .select('id')
            .where('workspace_key', '=', String(note.workspace_key))
            .where('change_kind', '=', 'merge')
            .orderBy('started_at', 'desc')
            .executeTakeFirst()
        : undefined
      await tx.q
        .insertInto('page_comment_thread')
        .values({
          id: crypto.randomUUID(),
          node_id: await nodeOfItem(tx, item, workspace),
          workspace_id: workspace,
          property_alias: null,
          language_id: null,
          item_kind: item.kind,
          item_key: item.key,
          item_name: String(note.item_name),
          created_at: at,
          resolved_at: merged ? DbDate.toDb(DbDate.fromDb(note.merged_at) ?? new Date()) : null,
          resolved_by: merged && note.merged_by ? normaliseUuid(String(note.merged_by)) : null,
          change_id: change ? String(change.id) : null,
        })
        .onConflict((oc) => oc.columns(['workspace_id', 'item_kind', 'item_key']).doNothing())
        .execute()
      const thread = await tx.q
        .selectFrom('page_comment_thread')
        .select('id')
        .where('workspace_id', '=', workspace)
        .where('item_kind', '=', item.kind)
        .where('item_key', '=', item.key)
        .executeTakeFirstOrThrow()
      const author = await tx.q
        .selectFrom('user_account')
        .select('user_name')
        .where('key', '=', by)
        .executeTakeFirst()
      await tx.q
        .insertInto('page_comment')
        .values({
          id: comment,
          thread_id: String(thread.id),
          author_key: by,
          author_name: String(author?.user_name ?? 'Someone').slice(0, 255),
          text: String(note.note),
          created_at: at,
          edited_at: null,
        })
        .execute()
    }
  })
}
