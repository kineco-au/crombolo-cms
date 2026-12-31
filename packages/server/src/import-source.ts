import { ChangeSourceRepository, type Db, IMPORT_SOURCE } from '@crombolo/data'

export { IMPORT_SOURCE }

/** Whether an import was what a workspace was last staged from. */
export const stagedByImport = async (db: Db, workspaceId: number): Promise<boolean> =>
  (await new ChangeSourceRepository(db).bundleOf(workspaceId)) !== undefined
