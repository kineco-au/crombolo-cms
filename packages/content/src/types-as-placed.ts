import { ContentTypeRepository, type Db, WorkspaceRepository } from '@crombolo/data'

/**
 * Story 912: the types that say where an item may go: a workspace's own as it has them, or
 * Main's, where there is no workspace or it is not opened yet.
 */
export function typesAsPlaced(
  db: Db,
  kind: 'document' | 'media',
  workspaceId: number | undefined,
): () => Promise<ContentTypeRepository> {
  let read: Promise<ContentTypeRepository> | undefined
  const types = async () => {
    const workspace = workspaceId ? await new WorkspaceRepository(db).byId(workspaceId) : undefined
    return new ContentTypeRepository(db, { kind, ...(workspace ? { workspace } : {}) })
  }
  return () => {
    read ??= types()
    return read
  }
}
