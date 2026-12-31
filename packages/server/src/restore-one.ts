/** One thing out of the recycle bin, by a change with no workspace (story 1151). docs/changes.md, "Restoring is a change". */
import type { Principal } from '@crombolo/api-management/domain'
import {
  actorName,
  actorUserKey,
  COMMAND_LINE_KEY,
  type MediaActor,
  mayRestore,
  type Refusal,
  type RestoreAsChange,
  type Restored,
  restoreHeld,
} from '@crombolo/content'
import { KNOWN_PERMISSIONS, normaliseUuid, ObjectTypes, ROOT_ACCESS } from '@crombolo/core'
import {
  askedFirst,
  asServer,
  type Db,
  DocumentRepository,
  type DocumentRepositoryOptions,
  isWorkspaceMember,
  NodeRepository,
  type RestoreOf,
  restoreOf,
  treeOf,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
  whyNotOutOfBin,
} from '@crombolo/data'
import { inOneStep } from './change-only.ts'
import { announceRestored } from './content-events.ts'
import type { WorkspaceMerging } from './node-operations.ts'
import type { WebhookService } from './webhooks.ts'

const refuse = (kind: Refusal['kind'], status: number, reason: string): Refusal => ({
  ok: false,
  kind,
  status,
  reason,
})
const NOT_IN_BIN: Record<RestoreOf['kind'], string> = {
  document: 'The document is not in the recycle bin.',
  media: 'The media item is not in the recycle bin.',
  element: 'The element is not in the recycle bin.',
  folder: 'The folder is not in the recycle bin.',
}
const NO_PLACE = 'The restore target does not exist or is in the recycle bin.'

export interface RestoringOptions {
  db: Db
  repository: DocumentRepositoryOptions
  merge(): WorkspaceMerging
  /** The copy of the site's files a change is compared with. */
  snapshot(workspaceId: number, db: Db): Promise<void>
  webhooks?: Pick<WebhookService, 'factsFor'> | undefined
}

/** Nobody signed in: the command line, or the site itself, which acts on what was decided. */
const everyRight = (name: string): Principal =>
  ({
    id: COMMAND_LINE_KEY,
    userName: name,
    name,
    email: '',
    isAdmin: true,
    languageIsoCode: undefined,
    avatarUrls: [],
    allowedSections: [],
    permissions: [],
    groupKeys: [],
    groups: [
      { key: 'admin', alias: 'admin', defaults: [...KNOWN_PERMISSIONS], granular: new Map() },
    ],
    startNodes: {
      document: ROOT_ACCESS,
      media: ROOT_ACCESS,
      element: ROOT_ACCESS,
      blueprint: ROOT_ACCESS,
    },
    hasAccessToAllLanguages: true,
    languages: [],
  }) as unknown as Principal

const principalOf = (actor: MediaActor): Principal =>
  actor.kind === 'user' ? (actor.principal as unknown as Principal) : everyRight(actorName(actor))

/** Why one that an open change or workspace restores already can't be restored by another. */
async function restoredAlready(
  db: Db,
  merge: WorkspaceMerging,
  { node }: RestoreOf,
  principal: Principal,
): Promise<string | undefined> {
  const workspaces = new WorkspaceRepository(db)
  for (const { id, key } of await workspaces.movingOutOfBin(node.id)) {
    const one = await workspaces.byId(id)
    if (!one) continue
    // A change with no workspace is there for anyone who may do all that it does.
    const does = one.changeOnly
      ? await restoreRefusal(db, principal, one, await merge.preview(one))
      : undefined
    const may =
      principal.isAdmin ||
      one.visibility === 'editors' ||
      isWorkspaceMember(one, principal.id, principal.groupKeys ?? []) ||
      (does !== undefined && !does.refusal)
    return may
      ? `"${node.text ?? key}" is restored by "${one.name}" already: publish that, or discard it first.`
      : `"${node.text ?? key}" is restored by another change already.`
  }
  return undefined
}

/** How something is restored: every way of restoring in Main asks this, once the rights are asked. */
export function createRestoring(options: RestoringOptions): RestoreAsChange {
  const { db, repository } = options
  const workspaces = new WorkspaceRepository(db)
  const nodes = new NodeRepository(db)

  const takesIt = async (found: RestoreOf): Promise<boolean> => {
    if (found.to === undefined) return false
    if (found.to === null) return true
    const target = await nodes.byKey(found.to)
    if (!target || target.trashed || target.workspaceId !== null) return false
    if (`${target.path},`.startsWith(`${found.node.path},`)) return false
    return found.kind === 'element' || found.kind === 'folder'
      ? target.objectType === ObjectTypes.ElementContainer
      : target.objectType === found.node.objectType
  }

  return async (actor, asked, run = {}) => {
    const was = await restoreOf(db, asked.key, asked.target)
    const found = was?.to === undefined && asked.orTop ? await restoreOf(db, asked.key, null) : was
    if (!found || found.kind !== asked.kind) return refuse('notFound', 404, NOT_IN_BIN[asked.kind])
    const { node, kind, to } = found
    if (to === undefined || !(await takesIt(found))) return refuse('invalid', 400, NO_PLACE)
    const typeGone = await whyNotOutOfBin(db, node)
    if (typeGone) return refuse('conflict', 409, typeGone)
    const documents = new DocumentRepository(db, repository)
    if (kind === 'document') await documents.assertAccess('restore', [node.key])
    const principal = principalOf(actor)
    const already = await restoredAlready(db, options.merge(), found, principal)
    if (already) return refuse('conflict', 409, already)

    await askedFirst()
    const owner = { key: actorUserKey(actor) ?? COMMAND_LINE_KEY, name: actorName(actor) }
    const { value: moved, change } = await inOneStep(
      { db, snapshot: options.snapshot },
      { name: `Restore ${node.text ?? node.key}`, owner },
      async (workspace) => {
        if (kind === 'folder') {
          await workspaces.restoresFolder(workspace.id, node, to)
          return 'moved' as const
        }
        return new DocumentRepository(db, { ...repository, workspace: workspace.id })
          .ofKind(treeOf(kind))
          .move(node.key, to, {
            keepNames: true,
            accessChecked: true,
            ...(found.sortOrder === undefined ? {} : { sortOrder: found.sortOrder }),
          })
      },
      (done) => done !== 'moved',
    )
    if (moved !== 'moved' || !change) return refuse('invalid', 400, NO_PLACE)
    const made = { key: normaliseUuid(change.key), name: change.name }
    if (run.wait) return { ok: true, change: made }

    let published = false
    try {
      const outcome = await options.merge().run(change, principal, {
        accepted: [],
        changeKey: change.key,
        origin: actor.origin,
        closing: (tx, { key }) =>
          announceRestored(
            tx,
            { kind, key: node.key },
            { key, name: change.name },
            options.webhooks,
            actor,
          ),
        ...(await userIdOf(db, owner.key)),
      })
      if (!outcome.ok) return refuse('conflict', 409, outcome.blockers.join(' '))
      published = true
      const { changeId, named, warnings } = outcome
      const done: Restored = {
        change: { ...(changeId ? { id: changeId } : {}), ...made },
        ...(named ? { named } : {}),
        ...(warnings ? { warnings } : {}),
      }
      return { ok: true, ...done }
    } finally {
      if (!published) {
        const now = await workspaces.byId(change.id).catch(() => undefined)
        if (now?.state === 'open')
          await asServer(() => workspaces.discard(change.id, owner.key, { quiet: true }))
      }
    }
  }
}

async function userIdOf(db: Db, key: string): Promise<{ userId?: number }> {
  const row = await db.q
    .selectFrom('user_account')
    .select('id')
    .where('key', '=', normaliseUuid(key))
    .executeTakeFirst()
  return row ? { userId: Number(row.id) } : {}
}

/** Whether a change holds a restore and nothing else: no file, no time and no other item. */
export async function onlyRestores(
  db: Db,
  workspace: Pick<Workspace, 'id'> & Partial<Workspace>,
  plan: Parameters<typeof restoreHeld>[1],
) {
  const held = restoreHeld(workspace, plan)
  if (!held?.key) return undefined
  const files = new WorkspaceFileRepository(db)
  const more =
    (await files.changes(workspace.id)).length +
    (await files.leftBehind(workspace.id)).length +
    (await new WorkspaceRepository(db).scheduled(workspace.id)).length
  return more > 0 ? undefined : { ...held, key: held.key }
}

/** Why a person may not publish a change that only restores; undefined for any other change, or where they may. */
export async function restoreRefusal(
  db: Db,
  principal: Principal,
  workspace: Pick<Workspace, 'id'> & Partial<Workspace>,
  plan: Parameters<typeof restoreHeld>[1],
): Promise<{ refusal?: string } | undefined> {
  const held = await onlyRestores(db, workspace, plan)
  if (!held) return undefined
  const nodes = new NodeRepository(db)
  const target = held.targetParentId ? await nodes.byId(held.targetParentId) : undefined
  const into = target && target.id > 0 ? normaliseUuid(target.key) : null
  const found = await restoreOf(db, held.key, into)
  // Taken out since, which the publish says.
  if (!found) return {}
  const chain = target
    ? (
        await nodes.byIds(
          target.path
            .split(',')
            .map(Number)
            .filter((id) => id > 0),
        )
      )
        .sort((a, b) => a.level - b.level)
        .map((node) => normaliseUuid(node.key))
    : []
  return mayRestore(principal as never, found.kind, into === null ? 'root' : chain, found.back)
    ? {}
    : { refusal: `You may not restore "${held.name}".` }
}
