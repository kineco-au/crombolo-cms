import { type Db, DocumentRepository, followingState, WorkspaceRepository } from '@crombolo/data'

type Kind = 'document' | 'media' | 'element'

async function repository(db: Db, kind: Kind, key?: string) {
  const workspace = key ? (await new WorkspaceRepository(db).byKey(key))?.id : undefined
  if (key && workspace === undefined) throw new Error('no such workspace')
  return new DocumentRepository(db, { kind, workspace, nodeState: await followingState(db) })
}

/**
 * An item taken out of the recycle bin below the operations, as an import does, or with a workspace
 * as one opened on 0.117.0 kept it: no operation does since story 1150.
 */
export async function takenOut(
  db: Db,
  kind: Kind,
  key: string,
  target: string | null,
  workspace?: string,
): Promise<void> {
  const moved = await (await repository(db, kind, workspace)).move(key, target)
  if (moved !== 'moved') throw new Error(`not taken out: ${moved}`)
}

/** An item given a name and the same words where it is in the bin, as 0.117.0 let a person do. */
export async function changedInTheBin(
  db: Db,
  kind: Kind,
  key: string,
  words: string,
  workspace?: string,
): Promise<void> {
  const repo = await repository(db, kind, workspace)
  const now = await repo.byKey(key)
  if (!now) throw new Error('no such item')
  await repo.update({
    key,
    contentTypeKey: now.contentTypeKey,
    parentKey: now.parentKey,
    values: now.values.map((value) => ({ ...value, value: words })),
    variants: now.variants.map((variant) => ({ ...variant, name: words })),
  })
}

/** An item deleted for good by itself out of what is in the bin, or by a workspace, as 0.117.0 let a person do. */
export async function deletedOut(
  db: Db,
  kind: Kind,
  key: string,
  workspace?: string,
): Promise<void> {
  if (!(await (await repository(db, kind, workspace)).delete(key))) throw new Error('not deleted')
}
