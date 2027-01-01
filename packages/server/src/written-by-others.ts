/**
 * Story 1340: publishing what others wrote in a workspace asks for Publish, as publishing what was
 * saved does (story 993), and not for the right to write it. docs/permissions.md.
 */

import type { ChangeAct } from '@crombolo/api-management'
import type { PageMergePlan } from '@crombolo/content'
import { ChangeSourceRepository, type Db, inChunks, type Workspace } from '@crombolo/data'

/** A version of an item in a workspace: what it was for, and whose, where that is known. */
export interface WorkspaceVersion {
  kind: string | null
  userId: number | null
}

/**
 * Whether an item's versions in a workspace were all written by people known, and none by this
 * one. One that only publishes says nobody, and writes nothing. Pure.
 */
export function othersWrote(
  versions: readonly WorkspaceVersion[],
  userId: number | undefined,
): boolean {
  const written = versions.filter((v) => v.kind !== 'publish' || v.userId !== null)
  return written.length > 0 && written.every((v) => v.userId !== null && v.userId !== userId)
}

/** What publishing an item does, and who wrote it. */
export interface PublishedItem {
  made: boolean
  /** Whether what it says is changed, who may see it aside. */
  written: boolean
  access: boolean
  publishes: boolean
  unpublishes: boolean
  byOthers: boolean
}

/**
 * What publishing an item asks besides Publish and Unpublish. Writing it isn't asked where others
 * wrote it, it goes live or is taken down, and the person holds the right to each. Pure.
 */
export function writingAsked(
  item: PublishedItem,
  may: (act: 'publish' | 'unpublish') => boolean,
): ChangeAct[] {
  const puts = (item.publishes || item.unpublishes) && item.byOthers
  const asReviewer =
    puts && (!item.publishes || may('publish')) && (!item.unpublishes || may('unpublish'))
  return [
    ...(asReviewer
      ? []
      : item.made
        ? ['create' as const]
        : item.written
          ? ['update' as const]
          : []),
    ...(item.access ? ['access' as const] : []),
  ]
}

/** The pages and Library items of a workspace's plan that others wrote, by their nodes. */
export async function writtenByOthers(
  db: Db,
  workspace: Pick<Workspace, 'id' | 'stagedChanges'>,
  pages: readonly PageMergePlan[],
  userId: number | undefined,
): Promise<ReadonlySet<number>> {
  // What came from another site, a file or an undo is asked for as it is where it was brought in.
  if (workspace.stagedChanges || (await new ChangeSourceRepository(db).stagedIn(workspace.id)))
    return new Set()
  const ids = pages.flatMap(({ page }) =>
    page.kind === 'document' || page.kind === 'element' ? [page.nodeId] : [],
  )
  const versions = new Map<number, WorkspaceVersion[]>()
  for (const some of inChunks(new Set(ids)))
    for (const row of await db.q
      .selectFrom('content_version')
      .select(['node_id', 'kind', 'user_id'])
      .where('workspace_id', '=', workspace.id)
      .where('node_id', 'in', some)
      .execute()) {
      const nodeId = Number(row.node_id)
      versions.set(nodeId, [
        ...(versions.get(nodeId) ?? []),
        {
          kind: row.kind === null ? null : String(row.kind),
          userId: row.user_id === null ? null : Number(row.user_id),
        },
      ])
    }
  return new Set(ids.filter((id) => othersWrote(versions.get(id) ?? [], userId)))
}
