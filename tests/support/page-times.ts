/**
 * The times pages and Library items had of their own before story 1122, put where a server of
 * 0.117.0 wrote them: nothing sets one now.
 */
import { type Db, DbDate, WorkspaceRepository } from '@crombolo/data'

export interface HadTimes {
  publish?: Date | string
  unpublish?: Date | string
  culture?: string | null
}

async function write(db: Db, workspace: number | null, page: string, times: readonly HadTimes[]) {
  const node = await db.q
    .selectFrom('node')
    .select('id')
    .where('unique_id', '=', page)
    .executeTakeFirstOrThrow()
  if (workspace !== null)
    await db.q
      .insertInto('workspace_schedule')
      .values({ workspace_id: workspace, node_id: Number(node.id), base: '[]' })
      .execute()
  for (const { publish, unpublish, culture = null } of times) {
    const language = culture
      ? await db.q
          .selectFrom('language')
          .select('id')
          .where('iso_code', '=', culture)
          .executeTakeFirstOrThrow()
      : undefined
    for (const [action, at] of [
      ['Release', publish],
      ['Expire', unpublish],
    ] as const)
      if (at)
        await db.q
          .insertInto('content_schedule')
          .values({
            node_id: Number(node.id),
            language_id: language ? Number(language.id) : null,
            action,
            date: DbDate.toDb(new Date(at)),
            workspace_id: workspace,
          })
          .execute()
  }
}

/** Times on an item in Main; `by`, the audit log saying who set them. */
export async function timesInMain(
  db: Db,
  page: string,
  times: HadTimes | readonly HadTimes[],
  by?: { key: string; name: string },
): Promise<void> {
  await write(db, null, page, [times].flat() as HadTimes[])
  if (by)
    await db.q
      .insertInto('audit_entry')
      .values({
        action: 'Schedule',
        detail: 'Unpublishing scheduled',
        category: 'content',
        entity_type: 'Document',
        entity_key: page,
        source: 'request',
        occurred_at: DbDate.toDb(new Date()),
        user_key: by.key,
        user_name: by.name,
      })
      .execute()
}

/** A page's own time in a workspace, as an open one holds it from before story 788. */
export async function timeHeldInWorkspace(
  db: Db,
  workspace: string,
  page: string,
  time: Date | string,
  culture: string | null = null,
  does: 'publish' | 'unpublish' = 'publish',
): Promise<void> {
  const found = await new WorkspaceRepository(db).byKey(workspace)
  if (!found) throw new Error(`There is no workspace ${workspace}.`)
  await write(db, found.id, page, [{ culture, [does]: time }])
}

/** Every time any item has, in Main or in a workspace. */
export const timesLeft = async (db: Db): Promise<number> =>
  (await db.q.selectFrom('content_schedule').select('id').execute()).length +
  (await db.q.selectFrom('workspace_schedule').select('node_id').execute()).length
