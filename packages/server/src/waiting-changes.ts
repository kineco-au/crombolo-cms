/**
 * Story 1147: the changes not published yet, each a workspace's, as the changes routes answer them:
 * only to who may open the workspace, and of what it holds only what they may open. docs/changes.md.
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import {
  type Change,
  ChangeRepository,
  type ChangeState,
  changeKeyOf,
  changeStateOf,
  changesOfWorkspaces,
  type Db,
  inChunks,
  textIfKept,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { changedActions } from './action-modules.ts'
import { fileRefusals, itemsChanged, mayUse } from './workspaces.ts'

/** The states a change not published yet is listed by. */
export const WAITING_STATES = ['open', 'scheduled', 'not-published'] as const
export type WaitingState = (typeof WAITING_STATES)[number]

/** Which of these are live in Main. */
export async function liveAmong(db: Db, keys: readonly string[]): Promise<Set<string>> {
  const out = new Set<string>()
  for (const some of inChunks(new Set(keys)))
    for (const row of await db.q
      .selectFrom('node as n')
      .innerJoin('document as d', 'd.node_id', 'n.id')
      .select(['n.unique_id'])
      .where('n.unique_id', 'in', some)
      .where('n.workspace_id', 'is', null)
      .where('d.published', '=', db.dialect.boolValue(true) as boolean)
      .execute())
      out.add(normaliseUuid(String(row.unique_id)))
  return out
}

export interface WaitingChangesOptions {
  /** Whether someone looks round a workspace they are not in, as who decides its request does. */
  looksRound(principal: Principal, workspace: Workspace): Promise<boolean>
  /** Story 1117: the pages a change that takes some down passes over. */
  passedOver(workspace: Workspace): Promise<string[]>
  /** Story 1148: whether someone not in a change with no workspace may do all it does. */
  mayAct(principal: Principal, workspace: Workspace): Promise<boolean>
}

export function createWaitingChanges(db: Db, options: WaitingChangesOptions) {
  const workspaces = new WorkspaceRepository(db)

  /** Whether they open it as its own routes let them, whoever decides its request aside. */
  const opens = (principal: Principal, workspace: Workspace) =>
    hasSection(principal, 'site') &&
    (principal.isAdmin || mayUse(workspace, principal) || workspace.visibility === 'editors')

  const mayOpen = async (principal: Principal, workspace: Workspace) =>
    opens(principal, workspace) ||
    (hasSection(principal, 'site') &&
      ((await options.looksRound(principal, workspace)) ||
        (await options.mayAct(principal, workspace))))

  const open = async () => (await workspaces.all()).filter((one) => one.state === 'open')

  /** What it holds: as many items as its trees mark, and as many files. */
  const held = async (workspace: Workspace) => ({
    items: await workspaces.changes(workspace.id),
    files: await new WorkspaceFileRepository(db).changes(workspace.id),
  })

  const row = (
    workspace: Workspace,
    id: string,
    state: ChangeState,
    { items, files }: Awaited<ReturnType<typeof held>>,
  ) => {
    const time = workspace.release?.goLive ?? workspace.goLive
    return {
      id,
      kind: 'workspace' as const,
      name: workspace.name,
      key: changeKeyOf(workspace),
      madeBy: workspace.ownerKey,
      appliedBy: null,
      workspaceKey: workspace.key,
      revertsId: null,
      status: state,
      startedAt: workspace.createdAt,
      finishedAt: null,
      closedAt: null,
      items: files.length,
      pages: new Set(items.map(({ key }) => key)).size,
      state,
      // Story 1148: one with no workspace names none.
      ...(workspace.changeOnly
        ? { changeOnly: true as const }
        : { workspace: { key: workspace.key, name: workspace.name } }),
      ...(time ? { goLive: { at: time.at } } : {}),
      ...(workspace.until ? { until: workspace.until.at } : {}),
    }
  }

  return {
    /** Those that stand so and `principal` may open: newest first, or soonest for those with a time. */
    async list(principal: Principal, state: WaitingState, skip: number, take: number) {
      const found: Workspace[] = []
      for (const one of await open())
        if (changeStateOf(one) === state && (await mayOpen(principal, one))) found.push(one)
      const at = (one: Workspace) => (one.release?.goLive ?? one.goLive)?.at.getTime() ?? 0
      if (state !== 'open') found.sort((a, b) => at(a) - at(b))
      const page = found.slice(skip, skip + take)
      const said = await changesOfWorkspaces(db, page)
      const items = []
      for (const one of page)
        items.push(row(one, said.get(one.id)?.id ?? one.key, state, await held(one)))
      return { total: found.length, items }
    },

    /** One by its id, or its workspace's, with what of it `principal` may open; undefined for none of theirs. */
    async one(principal: Principal, key: string) {
      const named = await workspaces.byKey(key)
      const candidates =
        named?.state === 'open' ? [named] : (await open()).filter((w) => changeKeyOf(w) === key)
      for (const workspace of candidates) {
        if (!(await mayOpen(principal, workspace))) continue
        const id = (await changesOfWorkspaces(db, [workspace])).get(workspace.id)?.id ?? key
        const all = await held(workspace)
        const whole = principal.isAdmin || (await options.looksRound(principal, workspace))
        const items = await itemsChanged(db, principal, workspace, all.items, whole)
        const live = await liveAmong(
          db,
          items.map((item) => item.key),
        )
        const files = all.files
          .filter(
            ({ path }) =>
              whole ||
              mayUse(workspace, principal) ||
              fileRefusals(principal, { [path]: true }).length === 0,
          )
          .map((file) => ({
            path: file.path,
            kind: file.path.startsWith('schema/') ? 'definition' : 'file',
            class: file.class ?? 'none',
            before: textIfKept(file, 'base') ?? null,
            after: textIfKept(file, 'now') ?? null,
          }))
        return {
          ...row(workspace, id, changeStateOf(workspace), all),
          ...(workspace.takesDown ? { passedOver: await options.passedOver(workspace) } : {}),
          publishedBy: null,
          files,
          actions: changedActions(files),
          pageChanges: items.map(({ key, name, kind, action }) => ({
            key,
            action,
            kind,
            name,
            live: live.has(key),
            wasLive: live.has(key),
          })),
          leftOut: [],
        }
      }
      return undefined
    },

    /** The recorded change a workspace, or a change taken here from another site, was published in. */
    async heldIn(key: string): Promise<string | undefined> {
      const workspace = await workspaces.byKey(key)
      if (workspace?.state === 'merged')
        return (await changesOfWorkspaces(db, [workspace])).get(workspace.id)?.id
      return new ChangeRepository(db).appliedIn(key)
    },

    /** The workspace each of these recorded changes is, by the change's id: those `principal` may open. */
    async workspacesOf(
      principal: Principal,
      changes: readonly Pick<Change, 'id' | 'key' | 'workspaceKey'>[],
    ): Promise<Map<string, { key: string; name: string }>> {
      const byKey = new Map(
        (await workspaces.byKeys(changes.flatMap((c) => c.workspaceKey ?? []))).map((w) => [
          w.key,
          w,
        ]),
      )
      const out = new Map<string, { key: string; name: string }>()
      for (const change of changes) {
        const one = change.workspaceKey && byKey.get(normaliseUuid(change.workspaceKey))
        // One that holds several is none of theirs.
        if (!one || (change.key !== one.key && change.key !== changeKeyOf(one))) continue
        if (!one.changeOnly && opens(principal, one))
          out.set(change.id, { key: one.key, name: one.name })
      }
      return out
    },
  }
}

export type WaitingChanges = ReturnType<typeof createWaitingChanges>
