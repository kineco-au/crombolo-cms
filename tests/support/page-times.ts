/**
 * A page's own time in a workspace, as an open one holds it from before story 788, or one
 * brought from another site does: nothing sets one there now.
 */
import { type Db, DocumentRepository, WorkspaceRepository } from '@crombolo/data'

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
  await new DocumentRepository(db, { workspace: found.id }).setSchedule(page, [
    {
      culture,
      publishTime: does === 'publish' ? new Date(time) : null,
      unpublishTime: does === 'unpublish' ? new Date(time) : null,
    },
  ])
}
