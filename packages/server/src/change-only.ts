/**
 * Story 1148: what is done in one step makes a change with no workspace: the one way one is made,
 * and what is said where it is not edited. docs/changes.md, "A change with no workspace".
 */
import {
  type AuditEntryInput,
  asServer,
  type Db,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { openToFill } from './filling-workspaces.ts'
import { runInWorkspace } from './workspaces.ts'

export interface OneStep {
  /** What the change is called; another may have the same name. */
  name: string
  /** Whose it is. */
  owner: { key: string; name: string }
  description?: string | null
  from?: Pick<AuditEntryInput, 'source' | 'ipAddress' | 'forwardedFor'>
}

export interface OneStepDeps {
  /** The database, or the transaction the whole step is one of. */
  db: Db
  /** The copy of the site's files a workspace's own are compared with. */
  snapshot(workspaceId: number, db: Db): Promise<void>
  /** Told of one taken away again, as of a workspace discarded. */
  onClosed?(key: string): void
}

/**
 * Does `work` in a change of its own. It is marked as only a change last, so one marked always
 * holds all of its step, and one stopped partway is left as its owner's workspace. Where the work
 * throws, answers something `refused` says is a refusal, or changes nothing, no change is left.
 */
export async function inOneStep<T>(
  deps: OneStepDeps,
  step: OneStep,
  work: (workspace: Workspace) => Promise<T>,
  refused: (value: T) => boolean = () => false,
): Promise<{ value: T; change?: Workspace }> {
  const { db } = deps
  const workspaces = new WorkspaceRepository(db)
  const opened = await openToFill(db, async (on) =>
    on.open({
      name: await on.freeName(step.name),
      ownerKey: step.owner.key,
      description: step.description ?? null,
      quiet: true,
    }),
  )
  const takeAway = async () => {
    await asServer(() => workspaces.discard(opened.id, step.owner.key, { quiet: true }))
    deps.onClosed?.(opened.key)
  }
  let value: T
  try {
    await deps.snapshot(opened.id, db)
    value = await runInWorkspace(opened, () => work(opened))
  } catch (error) {
    // What stopped it is what is told, and may have ended the caller's transaction.
    await takeAway().catch(() => {})
    throw error
  }
  if (refused(value) || !(await holdsAnything(db, opened.id))) {
    await takeAway()
    return { value }
  }
  await workspaces.makeChangeOnly(opened.id, step.name)
  const change = await workspaces.byId(opened.id)
  if (!change?.changeOnly) throw new Error('The change was closed while it was made.')
  await recordAudit(db, {
    category: 'content',
    action: 'Make change',
    ...(step.from ?? { source: 'request' }),
    userKey: step.owner.key,
    userName: step.owner.name,
    entityType: 'Workspace',
    entityKey: change.key,
    entityName: change.name,
    detail: `Made the change "${change.name}"`,
  })
  return { value, change }
}

/** Whether a workspace holds a change to anything. */
export async function holdsAnything(db: Db, id: number): Promise<boolean> {
  const workspaces = new WorkspaceRepository(db)
  return (
    (await workspaces.changes(id)).length > 0 ||
    (await new WorkspaceFileRepository(db).changes(id)).length > 0 ||
    ((await workspaces.byId(id))?.stagedChanges ?? []).some((c) => c.foldersMade?.length)
  )
}
