/** A Library folder deleted with what is in it, by a change with no workspace (story 1273). docs/changes.md, "Deleting a Library folder is a change". */
import type { Principal } from '@crombolo/api-management/domain'
import {
  actorName,
  actorUserKey,
  type DeleteFolderAsChange,
  folderHolds,
  folderInUse,
  itemsInUse,
  type Refusal,
} from '@crombolo/content'
import { normaliseUuid } from '@crombolo/core'
import {
  askedFirst,
  asServer,
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  isWorkspaceMember,
  WorkspaceRepository,
} from '@crombolo/data'
import { inOneStep } from './change-only.ts'
import type { WorkspaceMerging } from './node-operations.ts'
import { readableIds } from './openable.ts'
import { principalOf, userIdOf } from './restore-one.ts'
import { workspaceCoverage } from './workspace-requests.ts'
import { mergeRefusals } from './workspaces.ts'

export interface DeletingFolderOptions {
  db: Db
  repository: DocumentRepositoryOptions
  merge(): WorkspaceMerging
  /** The copy of the site's files a change is compared with. */
  snapshot(workspaceId: number, db: Db): Promise<void>
}

const refuse = (kind: Refusal['kind'], status: number, reason: string): Refusal => ({
  ok: false,
  kind,
  status,
  reason,
})

/** What a deletion made here is asked to accept: what goes, which was asked for. */
const ACCEPTED = ['page-deleted']

/** Why one that a change waits to delete already can't be deleted by another. */
async function deletedAlready(
  db: Db,
  folder: { id: number; text: string | null },
  principal: Principal,
): Promise<string | undefined> {
  const [first] = await new WorkspaceRepository(db).binningFolder(folder.id)
  if (!first) return undefined
  const theirs =
    principal.isAdmin ||
    first.visibility === 'editors' ||
    isWorkspaceMember(first, principal.id, principal.groupKeys ?? [])
  return theirs
    ? `"${folder.text}" is deleted by "${first.name}" already: publish that, or discard it first.`
    : `"${folder.text}" is deleted by another change already.`
}

/** Makes the change and publishes it, unless a workflow covers the Library: then it waits. */
export function createDeletingFolder(options: DeletingFolderOptions): DeleteFolderAsChange {
  const { db, repository } = options
  const workspaces = new WorkspaceRepository(db)

  return async (actor, key, run = {}) => {
    const held = await folderHolds(db, key)
    if (!held) return refuse('notFound', 404, 'The folder could not be found.')
    const { folder, folders, items } = held
    const principal = principalOf(actor)
    const inUse = await itemsInUse(
      db,
      items.map(({ id, key, text }) => ({ id, key, name: text ?? key })),
    )
    const ids = inUse.flatMap((item) => [item.id, ...item.by.map(({ id }) => id)])
    const why = folderInUse(inUse, await readableIds(db, principal, ids))
    if (why) return refuse('conflict', 409, why)
    const already = await deletedAlready(db, folder, principal)
    if (already) return refuse('conflict', 409, already)
    if (run.check) return { ok: true }

    await askedFirst()
    const owner = { key: actorUserKey(actor) ?? principal.id, name: actorName(actor) }
    const { value: made, change } = await inOneStep(
      { db, snapshot: options.snapshot },
      { name: `Delete ${folder.text ?? folder.key}`, owner },
      async (workspace) => {
        const own = new DocumentRepository(db, { ...repository, workspace: workspace.id }).ofKind(
          'element',
        )
        for (const item of items)
          if (!(await own.moveToRecycleBin(item.key, { accessChecked: true }))) return false
        for (const each of folders) await workspaces.binsFolder(workspace.id, each)
        return true
      },
      (done) => !done,
    )
    if (!made || !change) return refuse('conflict', 409, 'The folder was changed. Try again.')
    const named = { key: normaliseUuid(change.key), name: change.name }
    let kept = false
    try {
      const plan = await options.merge().preview(change, principal)
      const [refusal] = await mergeRefusals(db, principal, plan, change)
      if (refusal) return refuse('forbidden', 403, refusal)
      if ((await workspaceCoverage(db, change, plan)).workflows.length > 0) {
        kept = true
        return { ok: true, change: named, waits: true }
      }
      const outcome = await options.merge().run(change, principal, {
        accepted: ACCEPTED,
        changeKey: change.key,
        origin: actor.origin,
        ...(await userIdOf(db, owner.key)),
      })
      if (!outcome.ok) return refuse('conflict', 409, outcome.blockers.join(' '))
      kept = true
      const { changeId, warnings } = outcome
      return {
        ok: true,
        change: { ...(changeId ? { id: changeId } : {}), ...named },
        ...(warnings ? { warnings } : {}),
      }
    } finally {
      if (!kept && (await workspaces.byId(change.id).catch(() => undefined))?.state === 'open')
        await asServer(() => workspaces.discard(change.id, owner.key, { quiet: true }))
    }
  }
}
