/**
 * What is scheduled and what was published (story 791): releases, and the workspaces that go live
 * on their own, as one list. docs/workspaces.md, "What is listed".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { valueHash } from '@crombolo/content'
import { normaliseUuid } from '@crombolo/core'
import {
  ChangeRepository,
  type Db,
  latestCheckpoint,
  type Workspace,
  type WorkspaceRelease,
  WorkspaceReleaseRepository,
  WorkspaceRepository,
  WorkspaceRequestRepository,
} from '@crombolo/data'
import type { ReleaseView } from './releases.ts'
import { mayOpen } from './scheduled-in-main.ts'

/** The event an open back office hears when a release, or what is scheduled, changed. */
export const RELEASES_CHANGED_EVENT = {
  eventSource: 'Crombolo:Releases',
  eventType: 'Changed',
  key: '00000000-0000-0000-0000-000000000000',
} as const

/** A workspace as the person may know it: its key and name only where they may open it. */
export interface ListedWorkspace {
  key?: string
  name?: string
  owner: string
  ownerKey: string
  changes: number
  /** Story 1148: a change with no workspace. */
  changeOnly?: true
}

export interface ListedRow {
  kind: 'release' | 'workspace'
  /** None for a workspace the person may not open; nor has it a `name`. */
  key?: string
  name?: string
  /** Whose workspace it is. */
  owner?: string
  ownerKey?: string
  /** Story 1149: `for-approval` for a workspace waiting for that, with a time asked for. */
  state: ReleaseView['state'] | 'for-approval'
  changes: number
  /** Story 1149: what a workspace does, of what the person may open. */
  does?: string
  /** Story 1148: a change with no workspace. */
  changeOnly?: true
  /** A release's. */
  workspaces?: ListedWorkspace[]
  /** How many of its workspaces a release waits for. */
  waiting: number
  conflicts: number
  goLive?: { at: string; by: { key: string; name: string }; reason: string | null }
  /** Story 1117: when the pages it puts up come down again, and how many it does. */
  until?: string
  putsUp?: number
  /** Story 1117: how many pages it takes down, as another put them up until then. */
  takesDown?: number
  /** Whether the person may publish it as it stands, or give it a time. */
  mayPublish: boolean
  mayUnschedule: boolean
}

export interface PublishedRow {
  kind: 'release' | 'workspace'
  key?: string
  name?: string
  owner?: string
  ownerKey?: string
  publishedAt: string
  publishedBy: { key: string; name: string } | null
  changes: number
  /** How many workspaces a release held. */
  workspaces?: number
  /** Story 1117: the pages it was to take down that were gone, or down already. */
  passedOver?: string[]
  /** The change a workspace's publish made. */
  change?: string
}

export interface ReleasesListOptions {
  db: Db
  namesOf(keys: readonly string[]): Promise<Map<string, string>>
  /** Whether this person may publish and schedule releases at all. */
  mayManage(principal: Principal): boolean
  /** Whether this person may publish it at all, by who works in it alone. */
  mayPublish(workspace: Workspace, principal: Principal): Promise<boolean>
  /** The same, with their rights to each thing it changes. */
  mayPut(workspace: Workspace, principal: Principal): Promise<boolean>
  covered(workspace: Workspace): Promise<boolean>
  /** What it does, in a few words. */
  does(workspace: Workspace, reader: Principal): Promise<string>
  waiting(workspaces: readonly Workspace[]): Promise<number>
  conflicts(workspaces: readonly Workspace[]): Promise<number>
  releaseReason(release: WorkspaceRelease, reader: Principal): Promise<string | null>
  workspaceReason(workspace: Workspace, reader: Principal): Promise<string | null>
  /** Story 1117: how many pages a workspace puts up. */
  putsUp(workspace: Workspace): Promise<number>
}

type Timed = { at: Date; state: 'scheduled' | 'failed'; reason: string | null; setAt: Date }

const stateOf = (goLive: Timed) =>
  goLive.state === 'failed' ? 'not-published' : goLive.reason ? 'cannot-publish' : 'scheduled'

const isStuck = (goLive: Timed | undefined) =>
  goLive !== undefined && stateOf(goLive) !== 'scheduled'

export function createReleasesList(options: ReleasesListOptions) {
  const { db } = options
  const releases = new WorkspaceReleaseRepository(db)
  const workspaces = new WorkspaceRepository(db)

  const known = new Map<string, boolean>()

  /**
   * Whether someone may publish all of these. Their rights are asked by reading what each holds, so
   * for a scheduled release, which takes no change, they are asked again only once its time, Main
   * or the person's rights have changed.
   */
  const mayAll = async (
    members: readonly Workspace[],
    reader: Principal,
    release: WorkspaceRelease,
  ): Promise<boolean> => {
    if (members.length === 0 || !options.mayManage(reader)) return false
    for (const one of members) if (!(await options.mayPublish(one, reader))) return false
    if (reader.isAdmin) return true
    const key =
      release.goLive?.state === 'scheduled'
        ? valueHash(
            JSON.stringify(
              [release.goLive.token, release.workspaceIds, await latestCheckpoint(db), reader],
              (_, value) => (value instanceof Map ? [...value] : value),
            ),
          )
        : undefined
    const held = key ? known.get(key) : undefined
    if (held !== undefined) return held
    let may = true
    for (const one of members) may &&= await options.mayPut(one, reader)
    if (key) {
      if (known.size >= 1000) known.clear()
      known.set(key, may)
    }
    return may
  }

  /** A workflow that came to cover one leaves it to be sent for approval; its reason says so. */
  const mayAlone = async (workspace: Workspace, reader: Principal): Promise<boolean> =>
    (await options.mayPublish(workspace, reader)) &&
    (!isStuck(workspace.goLive) || !!workspace.approvedAt || !(await options.covered(workspace)))

  /** Those waiting for approval outside a release with a time asked for, each with who asked. */
  const askedFor = async () => {
    const asked = (await new WorkspaceRequestRepository(db).waiting()).filter((r) => r.publishAt)
    const byId = new Map(
      (await workspaces.byIds(asked.map((r) => r.workspaceId))).map((w) => [w.id, w]),
    )
    return asked.flatMap((request) => {
      const one = byId.get(request.workspaceId)
      return one?.state === 'open' && !one.release && !one.goLive && request.publishAt
        ? [{ one, at: request.publishAt, by: request.sentBy, setAt: request.sentAt }]
        : []
    })
  }

  const membersOf = async (list: readonly WorkspaceRelease[]) => {
    const byId = new Map(
      (await workspaces.byIds(list.flatMap((release) => release.workspaceIds))).map((w) => [
        w.id,
        w,
      ]),
    )
    return (release: WorkspaceRelease) =>
      release.workspaceIds.flatMap((id) => {
        const one = byId.get(id)
        return one ? [one] : []
      })
  }

  /** Not published or can't be first, then by time, then what has none by name. */
  const placed = (rows: Array<{ row: ListedRow; goLive?: Timed | undefined }>): ListedRow[] =>
    rows
      .sort((a, b) => {
        const group = (one: typeof a) => (!one.goLive ? 2 : isStuck(one.goLive) ? 0 : 1)
        return (
          group(a) - group(b) ||
          (a.goLive?.at.getTime() ?? 0) - (b.goLive?.at.getTime() ?? 0) ||
          (a.goLive?.setAt.getTime() ?? 0) - (b.goLive?.setAt.getTime() ?? 0) ||
          (a.row.name ?? '').localeCompare(b.row.name ?? '')
        )
      })
      .map((one) => one.row)

  return {
    /** What is scheduled, and the releases that are not yet, in the order they are shown. */
    async comingUp(reader: Principal): Promise<{ items: ListedRow[] }> {
      const open = await releases.list('open')
      const alone = await workspaces.timed()
      const asked = await askedFor()
      const members = await membersOf(open)
      const every = [...open.flatMap(members), ...alone, ...asked.map(({ one }) => one)]
      const counts = await workspaces.changeCounts(every.map((w) => w.id))
      const people = await options.namesOf([
        ...every.map((w) => w.ownerKey),
        ...asked.map(({ by }) => by),
        ...[...open, ...alone].flatMap((one) => (one.goLive ? [one.goLive.by] : [])),
      ])
      const listed = async (one: Workspace): Promise<ListedWorkspace> => ({
        ...((await mayOpen(db, one, reader)) ? { key: one.key, name: one.name } : {}),
        owner: people.get(one.ownerKey) ?? 'Its owner',
        ownerKey: one.ownerKey,
        changes: counts.get(one.id) ?? 0,
        ...(one.changeOnly ? { changeOnly: true as const } : {}),
      })
      const timeOf = (goLive: { at: Date; by: string }, reason: string | null) => ({
        at: goLive.at.toISOString(),
        by: { key: goLive.by, name: people.get(goLive.by) ?? 'Its scheduler' },
        reason,
      })

      const ofRelease = async (release: WorkspaceRelease): Promise<ListedRow> => {
        const its = members(release)
        const { goLive } = release
        // A scheduled one was ready, takes no change, and is looked at by the timer as it waits.
        const timed = goLive?.state === 'scheduled'
        const waiting = timed ? 0 : await options.waiting(its)
        const conflicts = timed || waiting > 0 ? 0 : await options.conflicts(its)
        const state = goLive
          ? stateOf(goLive)
          : its.length === 0
            ? 'empty'
            : waiting > 0
              ? 'waiting'
              : conflicts > 0
                ? 'conflict'
                : 'ready'
        const settled = waiting === 0 && conflicts === 0
        const may = (goLive !== undefined || settled) && (await mayAll(its, reader, release))
        const list: ListedWorkspace[] = []
        for (const one of its) list.push(await listed(one))
        return {
          kind: 'release',
          key: release.key,
          name: release.name,
          state,
          changes: list.reduce((sum, one) => sum + one.changes, 0),
          workspaces: list,
          waiting,
          conflicts,
          ...(goLive
            ? { goLive: timeOf(goLive, await options.releaseReason(release, reader)) }
            : {}),
          mayPublish: may && settled,
          mayUnschedule: goLive !== undefined && (reader.isAdmin || may),
        }
      }

      const doing = async (one: Workspace) => {
        const does = await options.does(one, reader)
        return does ? { does } : {}
      }

      const ofAsked = async ({ one, ...goLive }: Awaited<ReturnType<typeof askedFor>>[number]) => ({
        kind: 'workspace' as const,
        ...(await listed(one)),
        ...(await doing(one)),
        state: 'for-approval' as const,
        waiting: 0,
        conflicts: 0,
        goLive: timeOf(goLive, null),
        mayPublish: false,
        mayUnschedule: false,
      })

      const ofWorkspace = async (one: Workspace): Promise<ListedRow> => {
        const goLive = one.goLive as NonNullable<Workspace['goLive']>
        const known = await listed(one)
        return {
          kind: 'workspace',
          ...known,
          ...(await doing(one)),
          state: stateOf(goLive),
          waiting: 0,
          conflicts: 0,
          ...(one.until
            ? { until: one.until.at.toISOString(), putsUp: await options.putsUp(one) }
            : {}),
          ...(one.changeOnly && one.takesDown ? { takesDown: counts.get(one.id) ?? 0 } : {}),
          // What is in its way names what it changes.
          goLive: timeOf(goLive, known.key ? await options.workspaceReason(one, reader) : null),
          mayPublish: await mayAlone(one, reader),
          mayUnschedule: reader.isAdmin || (await options.mayPublish(one, reader)),
        }
      }

      const rows: Parameters<typeof placed>[0] = []
      for (const one of open) rows.push({ row: await ofRelease(one), goLive: one.goLive })
      for (const one of alone) rows.push({ row: await ofWorkspace(one), goLive: one.goLive })
      for (const one of asked)
        rows.push({
          row: await ofAsked(one),
          goLive: { at: one.at, setAt: one.setAt, state: 'scheduled', reason: null },
        })
      return { items: placed(rows) }
    },

    /** How many can't be, or were not, published, of those this person may do something about. */
    async stuck(reader: Principal): Promise<{ total: number }> {
      const alone = await workspaces.timed({ stuck: true })
      let total = 0
      for (const one of alone)
        if (reader.isAdmin || (await options.mayPublish(one, reader))) total += 1
      const open = (await releases.list('open')).filter((one) => isStuck(one.goLive))
      const members = await membersOf(open)
      for (const one of open)
        if (reader.isAdmin || (await mayAll(members(one), reader, one))) total += 1
      return { total }
    },

    /** The releases published, and the workspaces that went live at their time alone, newest first. */
    async published(
      reader: Principal,
      skip: number,
      take: number,
    ): Promise<{ total: number; items: PublishedRow[] }> {
      const page = await releases.publishedPage(skip, take)
      const idsOf = (kind: 'release' | 'workspace') =>
        page.items.flatMap((one) => (one.kind === kind ? [one.id] : []))
      const those = new Map((await releases.byIds(idsOf('release'))).map((r) => [r.id, r]))
      const alone = new Map((await workspaces.byIds(idsOf('workspace'))).map((w) => [w.id, w]))
      const made = await new ChangeRepository(db).published({
        workspaces: [...alone.values()].map((w) => w.key),
        changes: [...those.values()].flatMap((r) => (r.changeKey ? [r.changeKey] : [])),
      })
      const people = await options.namesOf([
        ...[...those.values()].flatMap((r) => (r.publishedBy ? [r.publishedBy] : [])),
        ...[...alone.values()].flatMap((w) => [w.ownerKey, ...(w.mergedBy ? [w.mergedBy] : [])]),
      ])
      const by = (key: string | null) => (key ? { key, name: people.get(key) ?? '' } : null)
      const items: PublishedRow[] = []
      for (const { kind, id } of page.items) {
        const release = kind === 'release' ? those.get(id) : undefined
        const one = kind === 'workspace' ? alone.get(id) : undefined
        if (release)
          items.push({
            kind,
            key: release.key,
            name: release.name,
            publishedAt: (release.publishedAt ?? release.createdAt).toISOString(),
            publishedBy: by(release.publishedBy),
            changes: made.get(normaliseUuid(release.changeKey ?? ''))?.changes ?? 0,
            workspaces: release.workspaceIds.length,
          })
        if (one) {
          const sees = await mayOpen(db, one, reader)
          const change = made.get(one.key)
          items.push({
            kind,
            ...(sees ? { key: one.key, name: one.name } : {}),
            owner: people.get(one.ownerKey) ?? 'Its owner',
            ownerKey: one.ownerKey,
            publishedAt: (one.mergedAt ?? one.updatedAt).toISOString(),
            publishedBy: by(one.mergedBy),
            changes: change?.changes ?? 0,
            ...(sees && one.takesDown?.over?.length ? { passedOver: one.takesDown.over } : {}),
            ...(sees && change ? { change: change.id } : {}),
          })
        }
      }
      return { total: page.total, items }
    },
  }
}
