import { ChangeSourceRepository, type Db } from '@crombolo/data'

/** What the source of a workspace an import opened begins with; the rest is the import's own id. */
export const IMPORT_SOURCE = 'import:'

/** Whether an import was what a workspace was last staged from. */
export const stagedByImport = async (db: Db, workspaceId: number): Promise<boolean> =>
  (await new ChangeSourceRepository(db).stagedIn(workspaceId))?.source.startsWith(IMPORT_SOURCE) ===
  true
