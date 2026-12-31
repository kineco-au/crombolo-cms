/**
 * Story 1147: the changes not published yet, each a workspace's, as the changes routes answer them:
 * only to who may open the workspace, and of what it holds only what they may open. docs/changes.md.
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import {
  type Change,
  ChangeRepository,
  ChangeSourceRepository,
  type ChangeState,
  changeKeyOf,
  changeStateOf,
  changesOfWorkspaces,
  type Db,
  goesWith,
  inChunks,
  textIfKept,
  UNDO_SOURCE,
  UserRepository,
  type Workspace,
  WorkspaceRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import { changedActions } from './action-modules.ts'
import { pathsOf, readHeld } from './change-does.ts'
import { IMPORT_SOURCE } from './import-source.ts'
import { mayOpenAmong, mayUse } from './workspaces.ts'

/** The states a change not published yet is listed by. */
export const WAITING_STATES = ['open', 'scheduled', 'not-published'] as const
export type WaitingState = (typeof WAITING_STATES)[number]

/** Story 1149: how a change stands, as a list says it: its state, and what it waits for. */
export type ChangeStands = ChangeState | 'staged' | 'waiting' | 'approved' | 'cannot-publish'

const timeOf = (workspace: Workspace) => workspace.release?.goLive ?? workspace.goLive

const standsOf = (workspace: Workspace): ChangeStands => {
  const state = changeStateOf(workspace)
  if (state === 'scheduled')
    return workspace.goLive?.reason && !workspace.release ? 'cannot-publish' : state
  if (state !== 'open') return state
  if (workspace.approvedAt) return 'approved'
  if (workspace.sent) return 'waiting'
  return workspace.stagedAsCame ? 'staged' : state
}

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

  /** Whether all it holds is told to them, whatever they may open of it. */
  const seesWhole = async (principal: Principal, workspace: Workspace) =>
    principal.isAdmin || (await options.looksRound(principal, workspace))

  const held = async (principal: Principal, workspace: Workspace) =>
    readHeld(db, principal, workspace, await seesWhole(principal, workspace))

  const ownersOf = async (list: readonly Workspace[]) =>
    new Map(
      (await new UserRepository(db).byKeys([...new Set(list.map((w) => w.ownerKey))])).map((u) => [
        normaliseUuid(u.key),
        { key: normaliseUuid(u.key), name: u.name },
      ]),
    )

  /** When one waiting for approval was asked to be published. */
  const askedOf = async (workspace: Workspace) => {
    if (!workspace.sent || workspace.approvedAt) return {}
    const at = (await new WorkspaceRequestRepository(db).waitingFor(workspace.id))?.publishAt
    return at ? { asked: { at } } : {}
  }

  /** The site a change came from, where it was one that sent it. */
  const fromOf = async (workspace: Workspace) => {
    if (!workspace.stagedAsCame) return {}
    const source = (await new ChangeSourceRepository(db).stagedIn(workspace.id))?.source
    return source && !source.startsWith(IMPORT_SOURCE) && !source.startsWith(UNDO_SOURCE)
      ? { from: source }
      : {}
  }

  const row = (
    workspace: Workspace,
    id: string,
    state: ChangeState,
    { changes, held: files, does }: Awaited<ReturnType<typeof held>>,
    owner: { key: string; name: string } | undefined,
    more: { asked?: { at: Date }; from?: string },
  ) => {
    const time = timeOf(workspace)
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
      pages: new Set(changes.map(({ key }) => key)).size,
      state,
      stands: standsOf(workspace),
      does,
      owner: owner ?? null,
      ...more,
      // Story 1148: one with no workspace names none.
      ...(workspace.changeOnly
        ? { changeOnly: true as const }
        : { workspace: { key: workspace.key, name: workspace.name } }),
      ...(time ? { goLive: { at: time.at } } : {}),
      ...(workspace.until ? { until: workspace.until.at } : {}),
    }
  }

  /** What is said of one that is not opened: whose it is, what it does and its time. */
  const limited = (
    workspace: Workspace,
    state: ChangeState,
    does: string,
    owner: { key: string; name: string } | undefined,
  ) => {
    const time = timeOf(workspace)
    return {
      state,
      stands: standsOf(workspace),
      does,
      owner: owner ?? null,
      ...(workspace.changeOnly ? { changeOnly: true as const } : {}),
      ...(time ? { goLive: { at: time.at } } : {}),
    }
  }

  return {
    /**
     * Those that stand so and `principal` may open: newest first, or soonest for those with a
     * time. With `others`, those they may not, as `limited` says them, where they do anything
     * `principal` may open.
     */
    async list(
      principal: Principal,
      state: WaitingState,
      skip: number,
      take: number,
      others = false,
    ) {
      const found: Array<{ one: Workspace; opens: boolean; does?: string }> = []
      for (const one of await open()) {
        if (changeStateOf(one) !== state) continue
        if (await mayOpen(principal, one)) found.push({ one, opens: true })
        else if (others && hasSection(principal, 'site')) {
          const { does } = await readHeld(db, principal, one, false)
          if (does) found.push({ one, opens: false, does })
        }
      }
      const at = ({ one }: { one: Workspace }) => timeOf(one)?.at.getTime() ?? 0
      if (state !== 'open') found.sort((a, b) => at(a) - at(b))
      const page = found.slice(skip, skip + take)
      const said = await changesOfWorkspaces(
        db,
        page.flatMap(({ one, opens }) => (opens ? [one] : [])),
      )
      const owners = await ownersOf(page.map(({ one }) => one))
      const items = []
      for (const { one, opens, does = '' } of page) {
        const owner = owners.get(one.ownerKey)
        items.push(
          opens
            ? row(one, said.get(one.id)?.id ?? one.key, state, await held(principal, one), owner, {
                ...(await askedOf(one)),
                ...(await fromOf(one)),
              })
            : limited(one, state, does, owner),
        )
      }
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
        const all = await held(principal, workspace)
        const { items } = all
        const keys = items.map((item) => item.key)
        const live = await liveAmong(db, keys)
        const paths = await pathsOf(
          db,
          keys,
          (above) => mayOpenAmong(db, principal, above),
          workspace.id,
        )
        const pending = await workspaces.pending(workspace.id)
        const gone = await goesWith(db, workspace.id, pending)
        const below = new Map(
          pending.flatMap((p) => (p.key ? [[p.key, gone.get(p.nodeId)?.length ?? 0]] : [])),
        )
        const files = all.files.map((file) => ({
          path: file.path,
          kind: file.path.startsWith('schema/') ? 'definition' : 'file',
          class: file.class ?? 'none',
          before: textIfKept(file, 'base') ?? null,
          after: textIfKept(file, 'now') ?? null,
        }))
        return {
          ...row(
            workspace,
            id,
            changeStateOf(workspace),
            all,
            (await ownersOf([workspace])).get(workspace.ownerKey),
            { ...(await askedOf(workspace)), ...(await fromOf(workspace)) },
          ),
          ...(workspace.takesDown ? { passedOver: await options.passedOver(workspace) } : {}),
          publishedBy: null,
          files,
          actions: changedActions(files),
          pageChanges: items.map(({ key, name, kind, action, did, forGood }) => ({
            key,
            action,
            kind,
            name,
            did,
            path: paths.get(key) ?? [],
            ...(forGood ? { forGood } : {}),
            ...(did === 'deleted' && below.get(key) ? { below: below.get(key) } : {}),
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
