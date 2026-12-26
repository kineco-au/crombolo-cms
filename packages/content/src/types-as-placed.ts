import { ContentTypeRepository, type Db, WorkspaceRepository } from '@crombolo/data'

/**
 * Story 912: the types that say where an item may go: a workspace's own as it has them, or
 * Main's, where there is no workspace or it is not opened yet. One not found is looked for again.
 */
export function typesAsPlaced(
  db: Db,
  kind: 'document' | 'media',
  workspaceId: number | undefined,
): () => Promise<ContentTypeRepository> {
  const main = new ContentTypeRepository(db, { kind })
  let own: ContentTypeRepository | undefined
  return async () => {
    if (!workspaceId) return main
    if (own) return own
    const workspace = await new WorkspaceRepository(db).byId(workspaceId)
    if (!workspace) return main
    own = new ContentTypeRepository(db, { kind, workspace })
    return own
  }
}
