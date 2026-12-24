/**
 * A page's own time in a workspace, as an open one holds it from before story 788, or one
 * brought from another site does: nothing sets one there now.
 */
import { type Db, DocumentRepository, WorkspaceRepository } from '@crombolo/data'

export async function timeHeldInWorkspace(
  db: Db,
  workspace: string,
  page: string,
  publishTime: Date | string,
  culture: string | null = null,
): Promise<void> {
  const found = await new WorkspaceRepository(db).byKey(workspace)
  if (!found) throw new Error(`There is no workspace ${workspace}.`)
  await new DocumentRepository(db, { workspace: found.id }).setSchedule(page, [
    { culture, publishTime: new Date(publishTime), unpublishTime: null },
  ])
}
