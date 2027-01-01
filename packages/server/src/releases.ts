/**
 * Releases (story 790): workspaces that go live together, in one publish or not at all. Each keeps
 * its own people, review and approvals; the release says what it waits for, is published or
 * scheduled once every one of them could be, and holds each from being published alone.
 * docs/workspaces.md, "Releases".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import {
  type AskedInTurn,
  acceptedAgain,
  inReleaseWords,
  type ScheduledConflict,
  type WorkspaceMergeOutcome,
} from '@crombolo/content'
import { normaliseUuid, type SchemaWorkflow } from '@crombolo/core'
import {
  ApprovalNoticeRepository,
  type ChangeApproval,
  ChangeRepository,
  type Db,
  type DocumentRepositoryOptions,
  InTheWayError,
  Locks,
  mainStamps,
  PublishRequestRepository,
  RELEASE_CANNOT_PUBLISH,
  RELEASE_CHANGED,
  RELEASE_MADE,
  RELEASE_NOT_PUBLISHED,
  RELEASE_PUBLISHED,
  RELEASE_SCHEDULED,
  RELEASE_UNSCHEDULED,
  type ReleaseReason,
  readWorkflows,
  type ScheduledAnswer,
  type ScheduledChange,
  standIn,
  UserRepository,
  WORKSPACE_UNSCHEDULED,
  type Workspace,
  WorkspaceFileRepository,
  WorkspaceGoLiveRepository,
  type WorkspaceRelease,
  WorkspaceReleaseRepository,
  WorkspaceRepository,
  WorkspaceRequestRepository,
  WorkspaceUntilRepository,
  workspaceHolds,
} from '@crombolo/data'
import { ApprovalRefused, describeTime } from './approvals.ts'
import { readHeld } from './change-does.ts'
import { logger } from './logging.ts'
import { triedAgain } from './package-trial.ts'
import { ASKED_SAID } from './publish-requests.ts'
import { createReleasesList } from './releases-list.ts'
import {
  ACCEPT_SCHEDULED,
  answerTo,
  betweenScheduled,
  fieldLabels,
  mainSince,
  mainThen,
  mayOpen,
  touchesIn,
  waysWords,
} from './scheduled-in-main.ts'
import {
  acceptedWith,
  agreedNow,
  type Loss,
  lossesOf,
  shownLoss,
  withoutAccept,
} from './workspace-acceptance.ts'
import { approverIn } from './workspace-approvers.ts'
import { giveValue } from './workspace-give.ts'
import {
  type AskedConflict,
  CHECK_EVERY_MS,
  CLAIM_STALE_MS,
  ConflictsWithScheduled,
  conflictIds,
  GO_LIVE_REASONS,
  GO_LIVE_SAID,
  type GoLiveTold,
  isBusy,
  keepingClaim,
  type ReleaseTimer,
  saidOf,
  scheduledSaid,
  TRIED_BEFORE_MS,
  type WorkspaceGoLiveService,
} from './workspace-go-live.ts'
import {
  type ApprovedTogether,
  RequestRefused,
  type ScheduledApproval,
  type WorkspaceRequests,
} from './workspace-requests.ts'
import type { WorkspaceSchema } from './workspace-schema.ts'

export const RELEASE_SAID = {
  none: 'There is no such release.',
  notYours: "This needs the Releases section, which your groups don't give you.",
  noWorkspace: 'There is no such workspace.',
  name: 'A release needs a name of up to 255 characters.',
  used: (name: string) => `${name} is already used`,
  published: 'This release was published already.',
  empty: 'No workspaces',
  cannot: 'It cannot be published as it is.',
  scheduled: GO_LIVE_SAID.readOnly,
  notIn: 'That workspace is not in this release.',
  notScheduled: 'This release is not scheduled.',
  mayNot: (name: string) => `You may not publish "${name}".`,
  mayNotChange: (name: string) => `You may not change "${name}".`,
  waiting: (n: number) => `Waiting for ${n} workspace${n === 1 ? '' : 's'}`,
  conflicts: (n: number) => `${n} conflict${n === 1 ? '' : 's'}`,
  both: (one: string, other: string, what: string) => `${one} and ${other} both change ${what}`,
  whose: (owner: string) => `${owner}’s workspace`,
  timed: (name: string, at: Date) => `${name} is scheduled for ${describeTime(at)}.`,
  notSettled: (what: string) => `${what} can’t be settled here.`,
} as const

/** What a workspace is asked only because of those published before it. */
const lossesInTurn = ({ plan, files }: AskedInTurn) =>
  lossesOf(
    plan,
    files.map((file) => ({
      ...file.counts,
      ...file,
      says: withoutAccept(file.says),
      accept: true,
    })),
  )

/** A release refused until what its workspaces do to each other is accepted (story 1027). */
class AsksInTurn extends RequestRefused {
  constructor(
    message: string,
    status: number,
    items: string[],
    readonly toAccept: Array<Loss & { workspace: string; accepted?: boolean }>,
  ) {
    super(message, status, items)
  }
}

/** Where a workspace in a release stands. */
export type MemberState = 'approved' | 'waiting' | 'sent-back' | 'needs-approval' | 'no-approval'

/** A workspace in a release: whose it is to everyone, and which only to someone who may open it. */
export interface MemberView {
  key?: string
  name?: string
  owner: string
  ownerKey: string
  /** Its number of changes. */
  changes: number
  state: MemberState
  /** The stages it waits at. */
  waitsFor: string[]
  mayTakeOut: boolean
}

/** One of the two values a conflict is between, and what taking it does. */
export interface ConflictSide {
  workspace?: { key: string; name: string }
  owner: string
  value?: unknown
  /** Story 902: an item they may not open there, so its value is not given. */
  hidden?: true
  /** Whether the person asking may give the other workspace this value. */
  mayTake: boolean
  /** Whether the other workspace needs approval again if they do. */
  again: boolean
}

export interface ReleaseConflict {
  /** Names both values, so one changed since is asked again. */
  id: string
  kind: string
  key: string
  name: string
  field: string
  /** The field in words; none for the whole of an item. */
  what?: string
  sides: [ConflictSide, ConflictSide]
}

export interface ReleaseView {
  key: string
  name: string
  state:
    | 'empty'
    | 'waiting'
    | 'conflict'
    | 'ready'
    | 'scheduled'
    | 'cannot-publish'
    | 'not-published'
    | 'published'
  /** How many of its workspaces it waits for. */
  waiting: number
  /** What it waits for, a line each. */
  says: string[]
  createdBy: { key: string; name: string }
  createdAt: string
  publishedAt: string | null
  publishedBy: { key: string; name: string } | null
  change: string | null
  goLive?: {
    at: string
    by: { key: string; name: string }
    reason: string | null
    mayUnschedule: boolean
  }
  mayPublish: boolean
  workspaces: MemberView[]
  conflicts: ReleaseConflict[]
}

/** A workspace that could be put in a release, by someone who may publish it. */
export interface ReleaseCandidate extends MemberView {
  key: string
  name: string
  release?: { key: string; name: string }
}

export interface ReleaseAsked {
  /** The workspace whose value is taken, by each conflict's id. */
  settle?: Readonly<Record<string, string>>
  /** The times these were scheduled for, or sent with, taken off. */
  dropTimes?: boolean
}

/** Story 790: asked before a workspace's own time goes with its release. */
export class TimesInTheWay extends ApprovalRefused {
  constructor(readonly times: Array<{ workspace: { key: string; name: string }; at: string }>) {
    super(times.map((t) => RELEASE_SAID.timed(t.workspace.name, new Date(t.at))).join(' '), 409)
  }
}

/** Story 856: whether someone may make, rename, delete, publish and schedule releases. */
export const mayManageReleases = (principal: Principal): boolean =>
  principal.isAdmin || hasSection(principal, 'releases')

/** Asked of whoever asks, never of whoever a release scheduled before goes live as. */
const needsReleases = (principal: Principal): void => {
  if (!mayManageReleases(principal)) throw new ApprovalRefused(RELEASE_SAID.notYours, 403)
}

interface Outcome {
  refusals: string[]
  blockers: string[]
  outcome?: WorkspaceMergeOutcome
  inTurn?: AskedInTurn[]
}

export interface ReleasesOptions {
  db: Db
  requests: WorkspaceRequests
  goLive(): WorkspaceGoLiveService
  repository(): DocumentRepositoryOptions
  schema(): WorkspaceSchema | undefined
  /** Whether this person may publish it at all: works in it, or is an administrator. */
  mayPublish(workspace: Workspace, principal: Principal): Promise<boolean>
  refusals(
    workspace: Workspace,
    principal: Principal,
    approval: ScheduledApproval | undefined,
  ): Promise<string[]>
  rightsRefusals(workspace: Workspace, principal: Principal): Promise<string[]>
  covering(workspace: Workspace): Promise<SchemaWorkflow[]>
  /** Why this person may not change what the conflict is about in that workspace; none if they may. */
  mayNotChange(
    workspace: Workspace,
    principal: Principal,
    conflict: Pick<ScheduledConflict, 'kind' | 'key' | 'field' | 'name' | 'mine' | 'theirs'>,
  ): Promise<string | undefined>
  /** Those of these items whose values this person is not given in that workspace. */
  hiddenIn(
    workspace: Workspace,
    reader: Principal,
    keys: readonly string[],
  ): Promise<ReadonlySet<string>>
  /** Story 842: what was accepted for one, as its time keeps it: no more than it loses now. */
  agreed(workspace: Workspace, accepted: readonly string[]): Promise<string[]>
  /** Why a workspace can't be published at all as it stands: files left behind, a locked site. */
  heldBack(workspace: Workspace): Promise<string | undefined>
  /** All of them in one publish, or tried out. */
  publish(
    workspaces: readonly Workspace[],
    principal: Principal,
    run: {
      release: { id: number; name: string }
      accepted: readonly string[]
      rehearse: boolean
      answers: ReadonlyMap<number, readonly ScheduledAnswer[]>
      still?(tx: Db): Promise<string | undefined>
      closing?(tx: Db, change: { id: string; key: string }): Promise<void>
      scheduledFor?: Date
      goesAhead?: boolean
      /** Story 920: who is told why it is refused; null where it is kept for more than one. */
      told: Principal | null
      /** What follows it at once, before its packages are installed. */
      made?(outcome: Extract<WorkspaceMergeOutcome, { ok: true }>): Promise<void>
    },
  ): Promise<Outcome>
  /** What follows a publish's commit, for each. */
  closed(workspace: Workspace): void
  /** The same for one whose server stopped there. */
  settle(workspace: Workspace): Promise<void>
  audit(
    by: { id: string; name: string } | undefined,
    action: string,
    subject: { key: string; name: string; workspace?: true },
    detail: string,
    timer?: boolean,
  ): Promise<void>
  tell(told: GoLiveTold): Promise<void>
  nudge(): void
}

type Between = {
  id: string
  conflict: ScheduledConflict
  /** Whose `mine` and `theirs` of the conflict are. */
  mine: Workspace
  theirs: Workspace
}

/** A workspace in a release, with what it is published on. */
interface Ready {
  workspace: Workspace
  approval: ScheduledApproval | undefined
}

/** What it was looked at with changed before the publish: looked at again on the next run. */
const AGAIN = 'it changed as it was published'

export function createReleases(options: ReleasesOptions) {
  const { db, requests } = options
  const releases = (tx: Db = db) => new WorkspaceReleaseRepository(tx)
  const times = (tx: Db = db) => new WorkspaceGoLiveRepository(tx)
  const workspaces = new WorkspaceRepository(db)
  const log = logger('releases')
  const parts = () => options.goLive().parts

  const namesOf = async (keys: readonly string[]) =>
    new Map(
      (await new UserRepository(db).byKeys([...new Set(keys)])).map((u) => [
        normaliseUuid(u.key),
        u.name,
      ]),
    )

  const membersOf = async (release: WorkspaceRelease): Promise<Workspace[]> => {
    const out: Workspace[] = []
    for (const id of release.workspaceIds) {
      const one = await workspaces.byId(id)
      if (one) out.push(one)
    }
    return out
  }

  /** A workspace as `reader` may know it: by name, or by whose it is. */
  const nameTo = async (workspace: Workspace, reader: Principal | undefined): Promise<string> =>
    (await mayOpen(db, workspace, reader))
      ? workspace.name
      : RELEASE_SAID.whose((await namesOf([workspace.ownerKey])).get(workspace.ownerKey) ?? '')

  /** Whoever may publish a workspace puts it in a release and takes it out; an administrator always. */
  const mayPut = async (workspace: Workspace, principal: Principal): Promise<boolean> =>
    principal.isAdmin ||
    ((await options.mayPublish(workspace, principal)) &&
      (await options.rightsRefusals(workspace, principal)).length === 0)

  const stands = async (
    workspace: Workspace,
  ): Promise<{ state: MemberState; waitsFor: string[] }> => {
    if (workspace.state === 'merged' || workspace.approvedAt)
      return { state: workspace.approvedAt ? 'approved' : 'no-approval', waitsFor: [] }
    if (workspace.sent && !workspace.goLive) {
      const { waitsFor } = await requests.standsAt(workspace)
      return { state: 'waiting', waitsFor }
    }
    if ((await options.covering(workspace)).length === 0)
      return { state: 'no-approval', waitsFor: [] }
    const { sentBack } = await requests.standsAt(workspace)
    return { state: sentBack ? 'sent-back' : 'needs-approval', waitsFor: [] }
  }

  const isReady = (state: MemberState) => state === 'approved' || state === 'no-approval'

  /** What the workspaces of a release change apart, pair by pair. */
  const between = async (
    members: readonly Workspace[],
    handle: Db = db,
  ): Promise<{
    conflicts: Between[]
    addresses: Array<{ first: Workspace; later: Workspace; page: string }>
  }> => {
    const conflicts: Between[] = []
    const addresses: Array<{ first: Workspace; later: Workspace; page: string }> = []
    const held: Array<{ workspace: Workspace; touches: Awaited<ReturnType<typeof touchesIn>> }> = []
    if (members.length < 2) return { conflicts, addresses }
    const ids = await conflictIds(handle)
    for (const workspace of members) {
      const later = { workspace, touches: await touchesIn(handle, workspace) }
      for (const first of held) {
        const found = await betweenScheduled(handle, first, later, true)
        for (const conflict of found.conflicts)
          conflicts.push({
            id: ids.between(conflict, first.workspace, workspace),
            conflict,
            mine: workspace,
            theirs: first.workspace,
          })
        for (const page of found.addresses)
          addresses.push({ first: first.workspace, later: workspace, page })
      }
      held.push(later)
    }
    return { conflicts, addresses }
  }

  const askedOf = async (
    found: readonly Between[],
    reader: Principal,
  ): Promise<ReleaseConflict[]> => {
    if (found.length === 0) return []
    const labels = await fieldLabels(
      db,
      found.map((f) => f.conflict),
    )
    const places = await mainStamps(
      db,
      found.flatMap(({ conflict: c }) =>
        c.field === '@place' ? [Number(c.mine), Number(c.theirs)] : [],
      ),
    )
    const said = (field: string, value: unknown) =>
      field === '@place' ? (places.get(Number(value))?.name ?? '') : (value ?? null)
    const owners = await namesOf(found.flatMap((f) => [f.mine.ownerKey, f.theirs.ownerKey]))
    const side = async (
      own: Workspace,
      other: Workspace,
      conflict: ScheduledConflict,
      value: unknown,
    ): Promise<ConflictSide> => {
      const sees = await mayOpen(db, own, reader)
      const hidden = sees && (await options.hiddenIn(own, reader, [conflict.key])).size > 0
      return {
        ...(sees ? { workspace: { key: own.key, name: own.name } } : {}),
        owner: owners.get(own.ownerKey) ?? '',
        ...(hidden
          ? { hidden: true as const }
          : sees
            ? { value: said(conflict.field, value) }
            : {}),
        mayTake: sees && (await options.mayNotChange(other, reader, conflict)) === undefined,
        again: other.approvedAt !== undefined || other.sent === true,
      }
    }
    const out: ReleaseConflict[] = []
    for (const { id, conflict, mine, theirs } of found) {
      const what = labels.get(conflict.field)
      out.push({
        id,
        kind: conflict.kind,
        key: conflict.key,
        name: conflict.name,
        field: conflict.field,
        ...(what ? { what } : {}),
        sides: [
          await side(theirs, mine, conflict, conflict.theirs),
          await side(mine, theirs, conflict, conflict.mine),
        ],
      })
    }
    return out
  }

  const itemWords = (c: { name: string; what?: string }) =>
    c.what ? `${c.name}: ${c.what}` : c.name

  const standing = async (members: readonly Workspace[]) => {
    const states = new Map<number, Awaited<ReturnType<typeof stands>>>()
    for (const one of members) states.set(one.id, await stands(one))
    return states
  }

  /** What a release waits for, a line each, as `reader` may know it. */
  const waitsFor = async (
    members: readonly Workspace[],
    states: Awaited<ReturnType<typeof standing>>,
    found: Awaited<ReturnType<typeof between>>,
    reader: Principal | undefined,
  ): Promise<string[]> => {
    const out: string[] = []
    for (const one of members) {
      const at = states.get(one.id)
      if (!at || isReady(at.state)) continue
      const words =
        at.state === 'waiting'
          ? `waiting for ${at.waitsFor.length > 0 ? at.waitsFor.join(', ') : 'approval'}`
          : at.state === 'sent-back'
            ? 'sent back'
            : 'needs approval'
      out.push(`${await nameTo(one, reader)}: ${words}`)
    }
    const labels = await fieldLabels(
      db,
      found.conflicts.map((c) => c.conflict),
    )
    for (const { conflict, mine, theirs } of found.conflicts) {
      const what = labels.get(conflict.field)
      out.push(
        RELEASE_SAID.both(
          await nameTo(theirs, reader),
          await nameTo(mine, reader),
          itemWords({ name: conflict.name, ...(what ? { what } : {}) }),
        ),
      )
    }
    for (const { first, page } of found.addresses)
      out.push(GO_LIVE_REASONS.address(await nameTo(first, reader), page))
    return out
  }

  const notReady = async (
    members: readonly Workspace[],
    reader: Principal,
  ): Promise<RequestRefused | undefined> => {
    if (members.length === 0) return new RequestRefused(RELEASE_SAID.empty, 409)
    const states = await standing(members)
    const found = await between(members)
    const says = await waitsFor(members, states, found, reader)
    if (says.length === 0) return undefined
    const waiting = [...states.values()].filter((s) => !isReady(s.state)).length
    return new RequestRefused(
      waiting > 0
        ? RELEASE_SAID.waiting(waiting)
        : RELEASE_SAID.conflicts(found.conflicts.length + found.addresses.length),
      409,
      says,
    )
  }

  const reasonTo = async (
    reason: string | null,
    about: ReleaseReason | null,
    reader: Principal | 'operator' | undefined,
  ): Promise<string | null> => {
    const one = about ? await workspaces.byKey(about.workspace) : undefined
    if (!about || !one || !(await mayOpen(db, one, reader))) return reason
    const other = about.other ? await workspaces.byKey(about.other.workspace) : undefined
    const says =
      about.other && other && (await mayOpen(db, other, reader)) ? about.other.reason : about.reason
    return `${one.name}: ${says}`
  }

  const changesOf = async (workspace: Workspace): Promise<number> =>
    (await workspaces.changes(workspace.id)).length +
    (await new WorkspaceFileRepository(db).changes(workspace.id)).length

  const view = async (release: WorkspaceRelease, reader: Principal): Promise<ReleaseView> => {
    const members = await membersOf(release)
    const open = release.state === 'open'
    const states = open ? await standing(members) : new Map()
    const found = open ? await between(members) : { conflicts: [], addresses: [] }
    const people = await namesOf([
      release.createdBy,
      ...(release.publishedBy ? [release.publishedBy] : []),
      ...(release.goLive ? [release.goLive.by] : []),
      ...members.map((w) => w.ownerKey),
    ])
    const person = (key: string) => ({ key, name: people.get(key) ?? '' })
    const list: MemberView[] = []
    let mayAll = members.length > 0 && mayManageReleases(reader)
    for (const one of members) {
      const sees = await mayOpen(db, one, reader)
      const may = open && (await mayPut(one, reader))
      if (!may || !(await options.mayPublish(one, reader))) mayAll = false
      const at = states.get(one.id) ?? { state: 'no-approval', waitsFor: [] }
      list.push({
        ...(sees ? { key: one.key, name: one.name } : {}),
        owner: people.get(one.ownerKey) ?? '',
        ownerKey: one.ownerKey,
        changes: open ? await changesOf(one) : 0,
        state: at.state,
        waitsFor: at.waitsFor,
        mayTakeOut: may && sees,
      })
    }
    const waiting = [...states.values()].filter((s) => !isReady(s.state)).length
    const { goLive } = release
    const state = (): ReleaseView['state'] => {
      if (!open) return 'published'
      if (goLive?.state === 'scheduled') return goLive.reason ? 'cannot-publish' : 'scheduled'
      if (goLive?.state === 'failed') return 'not-published'
      if (members.length === 0) return 'empty'
      if (waiting > 0) return 'waiting'
      return found.conflicts.length + found.addresses.length > 0 ? 'conflict' : 'ready'
    }
    return {
      key: release.key,
      name: release.name,
      state: state(),
      waiting,
      says: await waitsFor(members, states, found, reader),
      createdBy: person(release.createdBy),
      createdAt: release.createdAt.toISOString(),
      publishedAt: release.publishedAt?.toISOString() ?? null,
      publishedBy: release.publishedBy ? person(release.publishedBy) : null,
      change: release.changeKey,
      ...(goLive
        ? {
            goLive: {
              at: goLive.at.toISOString(),
              by: person(goLive.by),
              reason: await reasonTo(goLive.reason, goLive.about, reader),
              mayUnschedule: reader.isAdmin || mayAll,
            },
          }
        : {}),
      mayPublish: mayAll,
      workspaces: list,
      conflicts: await askedOf(found.conflicts, reader),
    }
  }

  const found = async (key: string): Promise<WorkspaceRelease> => {
    const release = await releases().byKey(key)
    if (!release) throw new ApprovalRefused(RELEASE_SAID.none, 404)
    return release
  }

  const openOne = async (key: string): Promise<WorkspaceRelease> => {
    const release = await found(key)
    if (release.state !== 'open') throw new ApprovalRefused(RELEASE_SAID.published, 409)
    return release
  }

  const nameAsked = (name: string): string => {
    const asked = name.trim()
    if (!asked || asked.length > 255) throw new ApprovalRefused(RELEASE_SAID.name, 400)
    return asked
  }

  /** The locks everything that writes Main or a workspace takes, in their order. */
  const underTrees = <T>(work: () => Promise<T>): Promise<T> =>
    db.locks.withLock(Locks.Schema, () =>
      db.locks.withLock(Locks.MediaTree, () => db.locks.withLock(Locks.ContentTree, work)),
    )

  /** The rows of these workspaces and their requests, in the order both are taken in everywhere. */
  const lockRows = async (tx: Db, list: readonly Workspace[]) => {
    const sorted = [...list].sort((a, b) => a.id - b.id)
    const records = new WorkspaceRequestRepository(tx)
    for (const one of sorted) {
      const request = await records.openFor(one.id)
      if (request) await records.locked(request.id)
    }
    for (const one of sorted)
      if (!(await times(tx).locked(one.id)).open)
        throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
  }

  /** The workspaces named, each one this person may put in the release. */
  const chosenOf = async (
    keys: readonly string[],
    principal: Principal,
    into: WorkspaceRelease | undefined,
  ): Promise<Workspace[]> => {
    const chosen: Workspace[] = []
    for (const key of new Set(keys.map(normaliseUuid))) {
      const one = await workspaces.byKey(key)
      if (!one || !(await mayOpen(db, one, principal)))
        throw new ApprovalRefused(RELEASE_SAID.noWorkspace, 404)
      if (one.state !== 'open')
        throw new ApprovalRefused(`"${one.name}" was published already.`, 409)
      if (one.release) {
        if (one.release.id === into?.id) continue
        throw new ApprovalRefused(`"${one.name}": ${inReleaseWords(one.release)}`, 409)
      }
      if (!(await mayPut(one, principal)))
        throw new ApprovalRefused(RELEASE_SAID.mayNot(one.name), 403)
      chosen.push(one)
    }
    return chosen
  }

  const timesOf = async (chosen: readonly Workspace[]) => {
    const out: Array<{ workspace: { key: string; name: string }; at: string }> = []
    for (const one of chosen) {
      const request = await new WorkspaceRequestRepository(db).openFor(one.id)
      const at =
        one.goLive?.at ?? (request?.state === 'waiting' ? request.publishAt : null) ?? undefined
      if (at) out.push({ workspace: { key: one.key, name: one.name }, at: at.toISOString() })
    }
    return out
  }

  /** Each conflict answered with the value to take, checked against what this person may change. */
  const picksOf = async (
    conflicts: readonly Between[],
    settle: ReleaseAsked['settle'],
    principal: Principal,
  ) => {
    const picks: Array<{ from: Workspace; to: Workspace; conflict: ScheduledConflict }> = []
    for (const [id, take] of Object.entries(settle ?? {})) {
      const met = conflicts.find((c) => c.id === id)
      // Settled by another answer, or changed since: what is left is asked again.
      if (!met) continue
      const taken = normaliseUuid(take)
      const [from, to] =
        met.mine.key === taken
          ? [met.mine, met.theirs]
          : met.theirs.key === taken
            ? [met.theirs, met.mine]
            : []
      if (!from || !to || !(await mayOpen(db, from, principal)))
        throw new ApprovalRefused(RELEASE_SAID.noWorkspace, 404)
      const refused = await options.mayNotChange(to, principal, met.conflict)
      if (refused) throw new ApprovalRefused(refused, 403)
      picks.push({ from, to, conflict: met.conflict })
    }
    return picks
  }

  type Pick = Awaited<ReturnType<typeof picksOf>>[number]
  /** One whose approval no longer stands, and whether it starts again as it waits. */
  type Again = { workspace: Workspace; restarted: boolean; tell?: () => Promise<void> }

  /** Writes each picked value into the other workspace, whose approval no longer stands. */
  const give = async (tx: Db, principal: Principal, picks: readonly Pick[]): Promise<Again[]> => {
    const again: Again[] = []
    for (const { from, to, conflict } of picks) {
      const schema = options.schema()
      const done = await giveValue(
        tx,
        { repository: options.repository(), ...(schema ? { schema } : {}) },
        from,
        to,
        conflict,
      )
      const left = done
        ? (await between([from, to], tx)).conflicts.some(
            (c) => c.conflict.key === conflict.key && c.conflict.field === conflict.field,
          )
        : true
      if (left) {
        const what = (await fieldLabels(tx, [conflict])).get(conflict.field)
        throw new ApprovalRefused(
          RELEASE_SAID.notSettled(itemWords({ name: conflict.name, ...(what ? { what } : {}) })),
          409,
        )
      }
      if ((to.approvedAt || to.sent) && !again.some((one) => one.workspace.id === to.id)) {
        const settled = await requests.settledWith(tx, principal, to)
        if (settled) again.push({ workspace: to, ...settled })
      }
    }
    return again
  }

  const settledAudit = async (
    principal: Principal,
    picks: readonly Pick[],
    again: readonly Again[],
  ) => {
    for (const { from, to, conflict } of picks)
      await options.audit(
        principal,
        'Settled',
        { ...to, workspace: true },
        `"${conflict.name}" in "${to.name}" takes the value of "${from.name}"`,
      )
    for (const { workspace: one, restarted, tell } of again) {
      await options.audit(
        principal,
        restarted ? 'Approval started again' : 'Opened to change',
        { ...one, workspace: true },
        restarted
          ? `Changed "${one.name}" while it waited, so its approval starts again`
          : `Opened "${one.name}" to change, which takes its approvals away`,
      )
      await tell?.()
    }
  }

  /** Puts them in on this transaction, their own times gone; refused whole where one no longer can be. */
  const put = async (
    tx: Db,
    principal: Principal,
    release: WorkspaceRelease,
    chosen: readonly Workspace[],
    /** The times that were asked about, by workspace key. */
    asked: ReadonlyMap<string, string>,
  ) => {
    const records = new WorkspaceRequestRepository(tx)
    const notices = new ApprovalNoticeRepository(tx)
    for (const one of chosen) {
      const now = (await times(tx).locked(one.id)).goLive
      if (one.asks || (await new PublishRequestRepository(tx).waitingOn(one.id)))
        throw new ApprovalRefused(ASKED_SAID.alone(one.name), 409)
      const request = await records.openFor(one.id)
      const sentFor = request?.state === 'waiting' ? request.publishAt : null
      const at = now?.at ?? sentFor
      if (at && asked.get(one.key) !== at.toISOString())
        throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
      if (now) {
        await times(tx).clear(one.id)
        await notices.goLiveSettled(one.key)
        await new WorkspaceRepository(tx).announceGoLive(
          one.id,
          WORKSPACE_UNSCHEDULED,
          { at: now.at.toISOString() },
          normaliseUuid(principal.id),
        )
      }
      if (sentFor && request) await records.dropTime(request.id)
      await new WorkspaceUntilRepository(tx).clear(one.id)
      if (await releases(tx).add(release.id, one.id)) continue
      const held = (await releases(tx).openFor([one.id])).get(one.id)
      throw new ApprovalRefused(
        held ? `"${one.name}": ${inReleaseWords(held)}` : GO_LIVE_SAID.meanwhile,
        409,
      )
    }
  }

  /** The times of these asked about, unless told they go. */
  const dropping = async (chosen: readonly Workspace[], asks: ReleaseAsked) => {
    const held = await timesOf(chosen)
    if (held.length > 0 && !asks.dropTimes) throw new TimesInTheWay(held)
    return new Map(held.map((t) => [t.workspace.key, t.at]))
  }

  const mayUnschedule = async (chosen: readonly Workspace[], principal: Principal) => {
    for (const one of chosen)
      if (one.goLive && !(await options.goLive().mayTakeOff(principal, one)))
        throw new ApprovalRefused(GO_LIVE_SAID.mayNotTakeOff, 403)
  }

  const setterOf = async (principal: Principal): Promise<Principal> => {
    const setter = principal.ci ? undefined : await requests.senderOf(principal.id)
    if (!setter) throw new ApprovalRefused(GO_LIVE_SAID.signedIn, 403)
    return setter
  }

  /**
   * Each with the approval it is published on, refused where one of these people may not, in
   * words the first of them may read.
   */
  const readied = async (
    members: readonly Workspace[],
    people: readonly Principal[],
  ): Promise<Ready[]> => {
    const out: Ready[] = []
    for (const workspace of members) {
      const approval = await requests.approvalOf(workspace)
      const told = async (reasons: readonly string[]) =>
        (await mayOpen(db, workspace, people[0]))
          ? reasons.map((reason) => `${workspace.name}: ${reason}`)
          : [await cannotWords(workspace)]
      for (const person of people) {
        if (!(await options.mayPublish(workspace, person)))
          throw new ApprovalRefused(RELEASE_SAID.mayNot(await nameTo(workspace, people[0])), 403)
        const refused = await options.refusals(workspace, person, approval)
        if (refused.length > 0)
          throw new RequestRefused(GO_LIVE_SAID.notEvery, 403, await told(refused))
      }
      const lost = await new WorkspaceFileRepository(db).lostIn(workspace.id)
      if (lost.length > 0)
        throw new RequestRefused(RELEASE_SAID.cannot, 409, await told(lost.map((e) => e.message)))
      const holds = await workspaceHolds(db, workspace.id)
      if (approval?.holds && approval.holds !== holds)
        throw new RequestRefused(
          RELEASE_SAID.cannot,
          409,
          await told([
            'It was changed after it was approved: open it to change, and send it again.',
          ]),
        )
      const held = await options.heldBack(workspace)
      if (held) throw new RequestRefused(RELEASE_SAID.cannot, 409, await told([held]))
      out.push({ workspace, approval })
    }
    return out
  }

  // Story 817: a draft agreed to again is agreed to as it is now.
  const acceptedOf = (ready: readonly Ready[], more: readonly string[]) =>
    acceptedAgain(
      ready.flatMap((r) => [
        ...(r.approval?.accepted ?? []),
        ...(r.workspace.goLive?.accepted ?? []),
      ]),
      more,
    )

  /** Story 1027: refused, with what comes of the others to accept; for who may open them all. */
  const cannotGo = async (
    met: Outcome,
    members: readonly Workspace[],
    accepted: readonly string[],
    reader: Principal,
  ) => {
    const blockers = await blockerWords(met.blockers, members, reader)
    const seen = await Promise.all(members.map((one) => mayOpen(db, one, reader)))
    const toAccept = seen.every(Boolean)
      ? (met.inTurn ?? []).flatMap((turn) =>
          lossesInTurn(turn).map((loss) => {
            const shown = shownLoss(loss)
            return {
              ...shown,
              title: `In "${turn.workspace.name}", once ${turn.once}: ${shown.title.replace(/^The /, 'the ')}`,
              workspace: turn.workspace.key,
              ...(acceptedWith(loss, accepted) ? { accepted: true } : {}),
            }
          }),
        )
      : []
    return toAccept.length > 0
      ? new AsksInTurn(RELEASE_SAID.cannot, 409, blockers, toAccept)
      : new RequestRefused(RELEASE_SAID.cannot, 409, blockers)
  }

  const answersOf = async (members: readonly Workspace[]) =>
    new Map(
      await Promise.all(members.map(async (w) => [w.id, await times().answers(w.id)] as const)),
    )

  /** A refusal of theirs in words of a release: `In "Spring sale": …` as `Spring sale: …`. */
  const blockerWords = async (
    blockers: readonly string[],
    members: readonly Workspace[],
    reader: Principal | undefined,
  ): Promise<string[]> => {
    const out: string[] = []
    for (const blocker of blockers) {
      let said = blocker
      let hidden: Workspace | undefined
      for (const one of members) {
        const start = `In "${one.name}": `
        const sees = await mayOpen(db, one, reader)
        if (said.startsWith(start)) {
          if (!sees) hidden = one
          said = `${one.name}: ${said.slice(start.length)}`
        }
        if (!sees && said.includes(one.name)) hidden = one
      }
      out.push(hidden ? await cannotWords(hidden) : said)
    }
    return [...new Set(out)]
  }

  /** What is said of one to someone who may not open it. */
  const cannotWords = async (workspace: Workspace): Promise<string> =>
    `${await nameTo(workspace, undefined)} can’t be published`

  /** One workspace's refusal alone, or one of a blocker that names none, about the first. */
  const reasonOf = async (
    blocker: string,
    members: readonly Workspace[],
  ): Promise<{ reason: string; about: ReleaseReason | null }> => {
    const named =
      members.find((w) => blocker.startsWith(`In "${w.name}": `)) ??
      members.find((w) => blocker.includes(`"${w.name}"`)) ??
      members[0]
    if (!named) return { reason: GO_LIVE_REASONS.failed, about: null }
    const start = `In "${named.name}": `
    const says = (blocker.startsWith(start) ? blocker.slice(start.length) : blocker).replace(
      /\.\s*$/,
      '',
    )
    const other = members.find((w) => w !== named && says.includes(`"${w.name}"`))
    return {
      reason: await cannotWords(named),
      about: {
        workspace: named.key,
        reason: other ? says.replaceAll(`"${other.name}"`, await nameTo(other, undefined)) : says,
        ...(other ? { other: { workspace: other.key, reason: says } } : {}),
      },
    }
  }

  const closingOf = async (
    release: WorkspaceRelease,
    ready: readonly Ready[],
    principal: Principal,
    scheduled: boolean,
  ) => {
    const together: Array<{ workspace: Workspace } & ApprovedTogether> = []
    for (const { workspace, approval } of ready)
      if (approval) together.push({ workspace, ...(await approval.together(principal)) })
    const approvals = joined(together.flatMap((t) => t.approvals))
    return {
      together,
      approvals,
      async closing(tx: Db, change: { id: string; key: string }) {
        if (approvals.length > 0) await new ChangeRepository(tx).setApprovals(change.id, approvals)
        for (const one of together) await one.closing(tx, change)
        await releases(tx).published(release.id, principal.id, change.key, scheduled)
        if (scheduled) await times(tx).publishedTogether(ready.map((r) => r.workspace.id))
        await new ApprovalNoticeRepository(tx).goLiveSettled(release.key)
        await releases(tx).announce(RELEASE_PUBLISHED, release.id, principal.id, {
          change: { key: change.key, name: release.name },
          ...(release.goLive && scheduled
            ? { goLive: { at: release.goLive.at.toISOString() } }
            : {}),
        })
      },
    }
  }

  const workflowsNow = async (handle: Db): Promise<string> =>
    JSON.stringify(await readWorkflows(handle))

  const sameMembers = (release: WorkspaceRelease | undefined, ready: readonly Ready[]) =>
    release?.state === 'open' &&
    release.workspaceIds.length === ready.length &&
    ready.every((r) => release.workspaceIds.includes(r.workspace.id))

  /** Asked on the publish's transaction: that it is what was looked at, under every row's lock. */
  const stillReady = async (
    tx: Db,
    release: WorkspaceRelease,
    ready: readonly Ready[],
    closing: Awaited<ReturnType<typeof closingOf>>,
    holds: ReadonlyMap<number, string>,
    workflows: string,
  ): Promise<string | undefined> => {
    if (!sameMembers(await releases(tx).locked(release.id), ready)) return AGAIN
    for (const one of closing.together) {
      const stopped = await one.still(tx)
      if (stopped) return `In "${one.workspace.name}": ${stopped}`
    }
    await lockRows(
      tx,
      ready.map((r) => r.workspace),
    )
    for (const { workspace } of ready)
      if ((await workspaceHolds(tx, workspace.id)) !== holds.get(workspace.id))
        return `In "${workspace.name}": ${GO_LIVE_REASONS.changed}`
    if ((await workflowsNow(tx)) !== workflows) return AGAIN
    return undefined
  }

  const holdsOf = async (members: readonly Workspace[]) =>
    new Map(
      await Promise.all(members.map(async (w) => [w.id, await workspaceHolds(db, w.id)] as const)),
    )

  const publishedAudit = async (
    principal: Principal,
    release: WorkspaceRelease,
    ready: readonly Ready[],
    outcome: WorkspaceMergeOutcome | undefined,
    timer?: string,
  ) => {
    const done =
      outcome?.ok === true
        ? `: ${outcome.merged.length} page(s), ${outcome.done.length} move(s) or delete(s)`
        : ''
    await options.audit(
      principal,
      'Publish',
      release,
      `Published the release "${release.name}", with ${ready.map((r) => `"${r.workspace.name}"`).join(', ')}${done}${timer ? `, ${timer}` : ''}`,
      timer !== undefined,
    )
    for (const { workspace } of ready)
      await options.audit(
        principal,
        'Publish',
        { key: workspace.key, name: workspace.name, workspace: true },
        `Published "${workspace.name}" with the release "${release.name}"${timer ? `, ${timer}` : ''}`,
        timer !== undefined,
      )
  }

  const recheck = (release?: number) =>
    void options
      .goLive()
      .recheckOthers(release)
      .catch(() => {})

  /** Looked at at once, its workspaces having changed; the timer looks soon, whatever stops this. */
  const checkNow = (id: number) =>
    parts().outside(
      () =>
        void parts()
          .quietly(() => check(id, new Date(), true))
          .catch(() => {}),
    )

  /** Why it can't be published at its time now, or null; `whole` tries all of it out too. */
  const wrongWith = async (
    release: WorkspaceRelease,
    members: readonly Workspace[],
    whole: boolean,
  ): Promise<{
    reason: string | null
    about: ReleaseReason | null
    ready: Ready[]
    setter?: Principal
  }> => {
    const goLive = release.goLive as NonNullable<WorkspaceRelease['goLive']>
    const no = (reason: string, about: ReleaseReason | null = null) => ({
      reason,
      about,
      ready: [],
    })
    if (members.length === 0) return no(RELEASE_SAID.empty)
    const setter = await requests.senderOf(goLive.by)
    if (!setter) return no(GO_LIVE_REASONS.signIn(await parts().nameOf(goLive.by)))
    const ready: Ready[] = []
    for (const workspace of members) {
      if (!workspace.goLive) return no(GO_LIVE_REASONS.failed)
      const { reason, about, approval } = await parts().wrongWith(
        workspace,
        workspace.goLive,
        false,
      )
      if (reason !== null)
        return no(await cannotWords(workspace), {
          workspace: workspace.key,
          reason,
          ...(about ? { other: about } : {}),
        })
      ready.push({ workspace, approval })
    }
    const apart = await between(members)
    const [conflict] = apart.conflicts
    if (conflict)
      return no(await cannotWords(conflict.mine), {
        workspace: conflict.mine.key,
        reason: RELEASE_SAID.both(
          await nameTo(conflict.theirs, undefined),
          await nameTo(conflict.mine, undefined),
          conflict.conflict.name,
        ),
        other: {
          workspace: conflict.theirs.key,
          reason: RELEASE_SAID.both(
            conflict.theirs.name,
            conflict.mine.name,
            conflict.conflict.name,
          ),
        },
      })
    if (whole) {
      const accepted = acceptedOf(ready, [])
      const answers = await answersOf(members)
      const met = await options.publish(members, setter, {
        told: null,
        release,
        accepted,
        rehearse: true,
        answers,
        goesAhead: true,
      })
      const stopped = met.refusals[0] ?? met.blockers[0]
      if (stopped) {
        const { reason, about } = await reasonOf(stopped, members)
        return no(reason, about)
      }
      const { before } = await parts().othersOf(members[0] as Workspace, goLive.at, goLive.setAt)
      const after = await parts().triedAfter(
        members.map((workspace) => ({ workspace, answers: answers.get(workspace.id) ?? [] })),
        before,
        setter,
        accepted,
        null,
      )
      if (after) {
        const { reason, about } = await reasonOf(after, members)
        return no(reason, about)
      }
    }
    return { reason: null, about: null, ready, setter }
  }

  const tell = async (
    kind: GoLiveTold['kind'],
    release: WorkspaceRelease,
    reason: string,
    about: ReleaseReason | null,
  ) => {
    const goLive = release.goLive as NonNullable<WorkspaceRelease['goLive']>
    const reader = await requests.senderOf(goLive.by)
    await options.tell({
      kind,
      workspace: { key: release.key, name: release.name, release: true },
      at: goLive.at,
      reason: (await reasonTo(reason, about, reader)) ?? reason,
      to: { key: goLive.by, name: await parts().nameOf(goLive.by) },
    })
    options.nudge()
  }

  const check = async (id: number, now: Date, soon: boolean): Promise<void> => {
    const release = await releases().byId(id)
    const goLive = release?.goLive
    if (release?.state !== 'open' || goLive?.state !== 'scheduled') return
    const before = new Date(now.getTime() - (soon ? 0 : CHECK_EVERY_MS))
    if (!soon && !(await releases().takeCheck(id, goLive.token, before))) return
    const members = await membersOf(release)
    for (const one of members) await db.transaction((tx) => standIn(tx, one.id))
    const whole =
      goLive.at.getTime() - now.getTime() <= TRIED_BEFORE_MS && goLive.trial !== 'passed'
    const { reason, about } = await wrongWith(release, members, whole)
    if (whole && reason === null && (await parts().packages.changed(members))) {
      parts().beside(`check:${release.key}`, 'Trying', release.name, async () => {
        const why = await parts().packages.refused(members)
        if (!why || !triedAgain([why]))
          await keepFound({ ...release, goLive }, members, await packagesReason(why, members), true)
      })
      return
    }
    await keepFound({ ...release, goLive }, members, { reason, about }, whole)
  }

  const packagesReason = async (why: string | undefined, members: readonly Workspace[]) =>
    why ? reasonOf(why, members) : { reason: null, about: null }

  /** Keeps what a look at one found, and tells its scheduler what is new. */
  const keepFound = async (
    release: WorkspaceRelease & { goLive: NonNullable<WorkspaceRelease['goLive']> },
    members: readonly Workspace[],
    { reason, about }: { reason: string | null; about: ReleaseReason | null },
    whole: boolean,
  ): Promise<void> => {
    const { id, goLive } = release
    const trial = !whole ? undefined : reason === null ? 'passed' : 'failed'
    const news = await db.transaction(async (tx) => {
      const fresh = await releases(tx).found(id, goLive.token, reason, trial, about)
      if (fresh && reason)
        await releases(tx).announce(RELEASE_CANNOT_PUBLISH, id, goLive.by, {
          goLive: { at: goLive.at.toISOString(), reason },
        })
      return fresh
    })
    for (const one of members)
      if (one.goLive)
        await times().found(
          one.id,
          one.goLive.token,
          about?.workspace === one.key ? about.reason : null,
          undefined,
          about?.workspace === one.key ? (about.other ?? null) : null,
        )
    if (news && reason) await tell('cannot-publish', release, reason, about)
    if (reason === null && goLive.told)
      await new ApprovalNoticeRepository(db).goLiveSettled(release.key)
  }

  const notPublished = async (
    release: WorkspaceRelease,
    claim: string,
    reason: string,
    about: ReleaseReason | null,
  ): Promise<{ key: string; reason: string } | undefined> => {
    const goLive = release.goLive as NonNullable<WorkspaceRelease['goLive']>
    const failed = await db.transaction(async (tx) => {
      const now = await releases(tx).locked(release.id)
      if (!(await releases(tx).failed(release.id, claim, reason, about))) return false
      // Each is as it was before, to be put right; only the release says it was missed.
      for (const id of now?.workspaceIds ?? []) await times(tx).clear(id)
      await new ApprovalNoticeRepository(tx).goLiveSettled(release.key)
      await releases(tx).announce(RELEASE_NOT_PUBLISHED, release.id, goLive.by, {
        goLive: { at: goLive.at.toISOString(), reason },
      })
      return true
    })
    if (!failed) return undefined
    await options.audit(
      { id: goLive.by, name: await parts().nameOf(goLive.by) },
      'Not published',
      release,
      `The release "${release.name}" was not published at ${describeTime(goLive.at)}: ${(await reasonTo(reason, about, 'operator')) ?? reason}`,
      true,
    )
    await tell('not-published', release, reason, about)
    await parts().recheckOthers()
    return { key: release.key, reason }
  }

  const publishDue = async (id: number, now: Date): ReturnType<ReleaseTimer['publish']> => {
    const release = await releases().byId(id)
    const goLive = release?.goLive
    if (release?.state !== 'open' || goLive?.state !== 'scheduled') return undefined
    const { trials } = parts()
    const trying = `publish:${release.key}`
    if (trials.has(trying)) return undefined
    if (goLive.at.getTime() > now.getTime()) return undefined
    const members = await membersOf(release)
    const [first] = members
    const before = first
      ? (await parts().othersOf(first, goLive.at, goLive.setAt)).before
      : ([] as Workspace[])
    const { turn, heldUp } = await parts().turnFor(members, before)
    if (turn === 'waits') {
      if (heldUp) trials.heldUp(release.key, goLive.at, now)
      return undefined
    }
    const claim = await releases().claim(id, goLive.token, new Date(Date.now() - CLAIM_STALE_MS))
    if (!claim) return undefined
    const work = () =>
      keepingClaim(
        () => releases().renew(id, claim),
        () => publishClaimed({ ...release, goLive }, claim, members, now, turn === 'passes'),
      )
    if (!(await parts().packages.changed(members))) return work()
    parts().beside(trying, 'Publishing', release.name, async () => void (await work()))
    return { key: release.key, trying: true }
  }

  const publishClaimed = async (
    release: WorkspaceRelease & { goLive: NonNullable<WorkspaceRelease['goLive']> },
    claim: string,
    members: Awaited<ReturnType<typeof membersOf>>,
    now: Date,
    /** Ahead of those due before it: what stops it may be that they aren't live yet, so it waits. */
    passes: boolean,
  ): Promise<{ key: string; reason?: string } | undefined> => {
    const { id, goLive } = release
    const { trials } = parts()
    const started = Date.now()
    const failed = async (reason: string, about: ReleaseReason | null = null) => {
      if (!passes) return notPublished(release, claim, reason, about)
      trials.heldUp(release.key, goLive.at, now)
      await releases().release(id, claim)
      return undefined
    }
    try {
      if (trials.missed(release.key, goLive.at, now))
        return await notPublished(release, claim, GO_LIVE_REASONS.siteDown, null)
      const workflows = await workflowsNow(db)
      const { reason, about, ready, setter } = await wrongWith(release, members, true)
      if (reason !== null || !setter) return await failed(reason ?? GO_LIVE_REASONS.failed, about)
      const holds = new Map(members.map((w) => [w.id, w.goLive?.holds ?? '']))
      const closing = await closingOf(release, ready, setter, true)
      const met = await options.publish(members, setter, {
        told: null,
        release,
        accepted: acceptedOf(ready, []),
        rehearse: false,
        answers: await answersOf(members),
        scheduledFor: goLive.at,
        goesAhead: true,
        still: async (tx) => {
          if (!(await releases(tx).claimed(id, claim))) return GO_LIVE_REASONS.failed
          const stopped = await stillReady(tx, release, ready, closing, holds, workflows)
          if (stopped) return stopped
          for (const { workspace } of ready) {
            const { main } = (await times(tx).locked(workspace.id)).goLive ?? {}
            const moved = main ? await mainSince(tx, await touchesIn(tx, workspace), main) : []
            if (moved.length > 0) return `In "${workspace.name}": ${GO_LIVE_REASONS.main(moved)}`
          }
          return undefined
        },
        closing: closing.closing,
        made: async (made) => {
          for (const one of members) options.closed(one)
          await publishedAudit(
            setter,
            release,
            ready,
            made,
            scheduledSaid(goLive.at, new Date(now.getTime() + Date.now() - started)),
          )
        },
      })
      const refusal = met.refusals[0]
      const blocker = met.blockers[0]
      if (blocker === AGAIN || triedAgain(met.blockers)) {
        await releases().release(id, claim)
        return undefined
      }
      if (refusal || blocker) {
        const why = await reasonOf(
          refusal ? saidOf(setter.name, refusal) : (blocker as string),
          members,
        )
        return await failed(why.reason, why.about)
      }
      options.nudge()
      trials.over(release.key)
      await releases().settled(id)
      return { key: release.key }
    } catch (error) {
      if ((await releases().byId(id))?.state === 'published') {
        log.error('What follows publishing the release "{name}" failed', {
          name: release.name,
          error,
        })
        return { key: release.key }
      }
      if (isBusy(error)) {
        await releases().release(id, claim)
        return undefined
      }
      log.error('Publishing the release "{name}" at its time failed', { name: release.name, error })
      return await failed(GO_LIVE_REASONS.failed)
    }
  }

  const timer: ReleaseTimer = {
    async settle(stale) {
      for (const id of await releases().unsettled(stale)) {
        const release = await releases().byId(id)
        if (!release) continue
        for (const one of await membersOf(release)) await options.settle(one)
        await releases().settled(id)
      }
    },
    publish: publishDue,
    check,
    async emptied() {
      for (const id of await releases().scheduled()) {
        await db.transaction(async (tx) => {
          const release = await releases(tx).locked(id)
          if (release?.goLive?.state !== 'scheduled' || release.workspaceIds.length > 0) return
          await unscheduleOn(tx, release, release.goLive.by)
        })
      }
    },
  }

  const unscheduleOn = async (tx: Db, release: WorkspaceRelease, by: string) => {
    for (const id of release.workspaceIds) await times(tx).clear(id)
    await releases(tx).clearTime(release.id)
    await new ApprovalNoticeRepository(tx).goLiveSettled(release.key)
    if (release.goLive)
      await releases(tx).announce(RELEASE_UNSCHEDULED, release.id, normaliseUuid(by), {
        goLive: { at: release.goLive.at.toISOString() },
      })
  }

  /**
   * What stands between a scheduled release, or one about to be, and the others scheduled: each
   * conflict asked once however many of its workspaces meet it.
   */
  const clashesWithOthers = async (
    members: readonly Workspace[],
    at: Date,
    given: Readonly<Record<string, 'mine' | 'theirs'>>,
    principal: Principal,
    setAt?: Date,
  ) => {
    const ids = await conflictIds(db)
    const answers = new Map<number, ScheduledAnswer[]>()
    const unsettled: AskedConflict[] = []
    const addresses: string[] = []
    const settled = new Set<number>()
    const inTheWay: ScheduledChange[] = []
    let before: Workspace[] = []
    for (const workspace of members) {
      const others = await parts().othersOf(workspace, at, setAt)
      before = others.before
      const kept = await times().answers(workspace.id)
      const met = await parts().clashesBefore(workspace, others.before, kept)
      for (const { other, page } of met.addresses)
        addresses.push(GO_LIVE_REASONS.address(await parts().saidTo(other, principal), page))
      const taken = met.open.flatMap(({ other, conflict }) => {
        const take = given[ids.of(conflict)]
        return take ? [{ conflict, answer: answerTo(conflict, other, take) }] : []
      })
      if (taken.length > 0) settled.add(workspace.id)
      unsettled.push(
        ...(await parts().askedOf(
          workspace,
          met.open.filter((o) => !taken.some((t) => t.conflict === o.conflict)),
          principal,
        )),
      )
      const own = [
        ...kept.filter(
          (a) =>
            !met.stale.includes(a) &&
            !taken.some((t) => t.answer.key === a.key && t.answer.field === a.field),
        ),
        ...taken.map((t) => t.answer),
      ]
      answers.set(workspace.id, own)
      inTheWay.push(
        ...(await parts().clashesAfter(
          { workspace, touches: await touchesIn(db, workspace, own) },
          others.after,
          principal,
        )),
      )
    }
    return {
      answers,
      settled,
      addresses,
      inTheWay,
      before,
      unsettled: [...new Map(unsettled.map((c) => [c.id, c])).values()],
    }
  }

  /** Tried out whole as it would be published, and after those going before it; refused by it. */
  const tryOut = async (
    release: { id: number; name: string },
    ready: readonly Ready[],
    setter: Principal,
    accepted: readonly string[],
    answers: ReadonlyMap<number, readonly ScheduledAnswer[]>,
    before: readonly Workspace[],
    reader: Principal,
  ): Promise<WorkspaceMergeOutcome | undefined> => {
    const members = ready.map((r) => r.workspace)
    const met = await options.publish(members, setter, {
      told: reader,
      release,
      accepted,
      rehearse: true,
      answers,
      goesAhead: true,
    })
    if (met.refusals.length > 0)
      throw new RequestRefused(
        GO_LIVE_SAID.notEvery,
        403,
        await blockerWords(met.refusals, members, reader),
      )
    if (met.blockers.length > 0) throw await cannotGo(met, members, accepted, reader)
    const together = await parts().triedAfter(
      members.map((workspace) => ({ workspace, answers: answers.get(workspace.id) ?? [] })),
      before,
      setter,
      accepted,
      reader,
    )
    if (together)
      throw new RequestRefused(
        RELEASE_SAID.cannot,
        409,
        await blockerWords([together], members, reader),
      )
    return met.outcome
  }

  const listing = createReleasesList({
    db,
    namesOf,
    mayManage: mayManageReleases,
    mayPublish: options.mayPublish,
    mayPut,
    covered: async (one) => (await options.covering(one)).length > 0,
    does: async (one, reader) =>
      (await readHeld(db, reader, one, reader.isAdmin || (await approverIn(db, one, reader)))).does,
    waiting: async (members) =>
      [...(await standing(members)).values()].filter((s) => !isReady(s.state)).length,
    conflicts: async (members) => {
      const found = await between(members)
      return found.conflicts.length + found.addresses.length
    },
    releaseReason: async ({ goLive }, reader) =>
      goLive ? reasonTo(goLive.reason, goLive.about, reader) : null,
    workspaceReason: (one, reader) => options.goLive().reasonFor(one, reader),
  })

  return {
    timer,
    view,
    listing,

    async list(reader: Principal, limit?: number) {
      const open: ReleaseView[] = []
      for (const one of await releases().list('open')) open.push(await view(one, reader))
      const published: ReleaseView[] = []
      for (const one of await releases().list('published', limit))
        published.push(await view(one, reader))
      return { items: open, published, mayMake: mayManageReleases(reader) }
    },

    async show(key: string, reader: Principal): Promise<ReleaseView> {
      return view(await found(key), reader)
    },

    /** The workspaces this person may put in a release, those in one already among them. */
    async candidates(reader: Principal): Promise<ReleaseCandidate[]> {
      const out: ReleaseCandidate[] = []
      const open = (await workspaces.all()).filter((w) => w.state === 'open')
      const people = await namesOf(open.map((w) => w.ownerKey))
      for (const one of open) {
        if (!(await mayPut(one, reader))) continue
        const at = await stands(one)
        out.push({
          key: one.key,
          name: one.name,
          owner: people.get(one.ownerKey) ?? '',
          ownerKey: one.ownerKey,
          changes: await changesOf(one),
          state: at.state,
          waitsFor: at.waitsFor,
          mayTakeOut: false,
          ...(one.release ? { release: { key: one.release.key, name: one.release.name } } : {}),
        })
      }
      return out.sort((a, b) => a.name.localeCompare(b.name))
    },

    /**
     * What making one with these, or adding them to `into`, would meet: each conflict between them,
     * and each time of their own that would go. Writes nothing.
     */
    async look(
      principal: Principal,
      asks: { name?: string; workspaces: readonly string[]; into?: string },
    ): Promise<{
      conflicts: ReleaseConflict[]
      times: Array<{ workspace: { key: string; name: string }; at: string }>
    }> {
      const into = asks.into ? await openOne(asks.into) : undefined
      if (asks.name !== undefined) {
        needsReleases(principal)
        const name = nameAsked(asks.name)
        if (await releases().openNamed(name))
          throw new ApprovalRefused(RELEASE_SAID.used(name), 409)
      }
      const chosen = await chosenOf(asks.workspaces, principal, into)
      const members = [...(into ? await membersOf(into) : []), ...chosen]
      return {
        conflicts: await askedOf((await between(members)).conflicts, principal),
        times: await timesOf(chosen),
      }
    },

    /** Makes one, with its workspaces and what is settled between them: all of it or none. */
    async create(
      principal: Principal,
      asks: ReleaseAsked & { name: string; workspaces?: readonly string[] },
    ): Promise<ReleaseView> {
      needsReleases(principal)
      const name = nameAsked(asks.name)
      if (await releases().openNamed(name)) throw new ApprovalRefused(RELEASE_SAID.used(name), 409)
      const chosen = await chosenOf(asks.workspaces ?? [], principal, undefined)
      const dropped = await dropping(chosen, asks)
      await mayUnschedule(chosen, principal)
      const picks = asks.settle
        ? await picksOf((await between(chosen)).conflicts, asks.settle, principal)
        : []
      let again: Again[] = []
      const write = () =>
        db.transaction(async (tx) => {
          const made = await releases(tx).create(name, principal.id)
          if (!made) throw new ApprovalRefused(RELEASE_SAID.used(name), 409)
          await lockRows(tx, chosen)
          await put(tx, principal, made, chosen, dropped)
          again = await give(tx, principal, picks)
          await releases(tx).announce(RELEASE_MADE, made.id, principal.id)
          return made
        })
      const made = await (picks.length > 0 ? underTrees(write) : write())
      options.nudge()
      await options.audit(
        principal,
        'Made',
        made,
        `Made the release "${made.name}"${chosen.length > 0 ? ` with ${chosen.map((w) => `"${w.name}"`).join(', ')}` : ''}`,
      )
      await settledAudit(principal, picks, again)
      if (chosen.some((w) => w.goLive)) recheck()
      return view(await found(made.key), principal)
    },

    async rename(principal: Principal, key: string, asks: string): Promise<ReleaseView> {
      needsReleases(principal)
      const release = await openOne(key)
      const name = nameAsked(asks)
      await db.transaction(async (tx) => {
        const now = await releases(tx).locked(release.id)
        if (now?.state !== 'open') throw new ApprovalRefused(RELEASE_SAID.published, 409)
        if (!(await releases(tx).rename(release.id, name)))
          throw new ApprovalRefused(RELEASE_SAID.used(name), 409)
        await releases(tx).announce(RELEASE_CHANGED, release.id, principal.id, { did: 'renamed' })
      })
      options.nudge()
      await options.audit(
        principal,
        'Rename',
        { key: release.key, name },
        `Renamed the release "${release.name}" to "${name}"`,
      )
      return view(await found(key), principal)
    },

    /** Its workspaces are left as they are. */
    async delete(principal: Principal, key: string): Promise<void> {
      needsReleases(principal)
      const release = await openOne(key)
      await db.transaction(async (tx) => {
        const now = await releases(tx).locked(release.id)
        if (now?.state !== 'open') throw new ApprovalRefused(RELEASE_SAID.published, 409)
        if (now.goLive?.state === 'scheduled')
          throw new ApprovalRefused(RELEASE_SAID.scheduled, 409)
        await releases(tx).announce(RELEASE_CHANGED, release.id, principal.id, { did: 'deleted' })
        await new ApprovalNoticeRepository(tx).goLiveSettled(release.key)
        await releases(tx).delete(release.id)
      })
      options.nudge()
      await options.audit(principal, 'Delete', release, `Deleted the release "${release.name}"`)
    },

    /** Puts workspaces in it; into a scheduled one only what could be published with it now. */
    async add(
      principal: Principal,
      key: string,
      asks: ReleaseAsked & { workspaces: readonly string[] },
    ): Promise<ReleaseView> {
      const release = await openOne(key)
      const chosen = await chosenOf(asks.workspaces, principal, release)
      if (chosen.length === 0) return view(release, principal)
      const dropped = await dropping(chosen, asks)
      await mayUnschedule(chosen, principal)
      const members = [...(await membersOf(release)), ...chosen]
      const scheduled = release.goLive?.state === 'scheduled' ? release.goLive : undefined
      const picks =
        asks.settle && !scheduled
          ? await picksOf((await between(members)).conflicts, asks.settle, principal)
          : []
      let time: Awaited<ReturnType<typeof timed>> | undefined
      const timed = async (at: NonNullable<typeof scheduled>) => {
        const held = await notReady(members, principal)
        if (held) throw held
        const setter = await requests.senderOf(at.by)
        if (!setter)
          throw new RequestRefused(RELEASE_SAID.cannot, 409, [
            GO_LIVE_REASONS.signIn(await parts().nameOf(at.by)),
          ])
        for (const one of chosen)
          if (
            !(await options.mayPublish(one, setter)) ||
            (await options.refusals(one, setter, await requests.approvalOf(one))).length > 0
          )
            throw new RequestRefused(RELEASE_SAID.cannot, 409, [
              `${one.name}: ${GO_LIVE_REASONS.rights(setter.name)}`,
            ])
        const ready: Ready[] = []
        for (const one of members)
          ready.push({ workspace: one, approval: await requests.approvalOf(one) })
        // Each stands where the release does among the others scheduled.
        const placed = chosen.map((w) => ({ ...w, release }))
        const clashes = await clashesWithOthers(placed, at.at, {}, principal, at.setAt)
        if (clashes.addresses.length > 0)
          throw new RequestRefused(RELEASE_SAID.cannot, 409, clashes.addresses)
        if (clashes.unsettled.length > 0) throw new ConflictsWithScheduled(clashes.unsettled)
        if (clashes.inTheWay.length > 0)
          throw new InTheWayError(waysWords(clashes.inTheWay), clashes.inTheWay)
        const answers = await answersOf(members)
        for (const [id, own] of clashes.answers) answers.set(id, own)
        const accepted = acceptedOf(ready, [])
        await tryOut(release, ready, setter, accepted, answers, clashes.before, principal)
        return { ready, answers: clashes.answers, holds: await holdsOf(chosen) }
      }
      if (scheduled) time = await timed(scheduled)
      let again: Again[] = []
      const write = () =>
        db.transaction(async (tx) => {
          const now = await releases(tx).locked(release.id)
          if (now?.state !== 'open') throw new ApprovalRefused(RELEASE_SAID.published, 409)
          if (
            (now.goLive?.state === 'scheduled' ? now.goLive.token : undefined) !== scheduled?.token
          )
            throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
          await lockRows(tx, picks.length > 0 ? members : chosen)
          await put(tx, principal, release, chosen, dropped)
          again = await give(tx, principal, picks)
          if (scheduled && time)
            for (const one of chosen) {
              const holds = await workspaceHolds(tx, one.id)
              if (holds !== time.holds.get(one.id))
                throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
              const own = time.answers.get(one.id) ?? []
              await times(tx).set(one.id, {
                at: scheduled.at,
                by: scheduled.by,
                setAt: scheduled.setAt,
                holds,
                accepted: acceptedOf(
                  time.ready.filter((r) => r.workspace.id === one.id),
                  [],
                ),
                tried: false,
                main: await mainThen(tx, await touchesIn(tx, one, own)),
              })
              await times(tx).answer(one.id, own)
              await new ApprovalNoticeRepository(tx).noLongerReady(one.key)
            }
          if (scheduled) await releases(tx).checkSoon(release.id)
          await releases(tx).announce(RELEASE_CHANGED, release.id, principal.id, { did: 'added' })
        })
      await (picks.length > 0 ? underTrees(write) : write())
      options.nudge()
      for (const one of chosen)
        await options.audit(
          principal,
          'Added to a release',
          { ...one, workspace: true },
          `Added "${one.name}" to the release "${release.name}"`,
        )
      await settledAudit(principal, picks, again)
      if (scheduled) checkNow(release.id)
      if (scheduled || chosen.some((w) => w.goLive)) recheck(release.id)
      return view(await found(key), principal)
    },

    /** Takes one out: as it was, with the rest left as they are, scheduled if they were. */
    async remove(principal: Principal, key: string, workspaceKey: string): Promise<ReleaseView> {
      const release = await openOne(key)
      const one = await workspaces.byKey(workspaceKey)
      if (!one || one.release?.id !== release.id || !(await mayOpen(db, one, principal)))
        throw new ApprovalRefused(RELEASE_SAID.notIn, 404)
      if (!(await mayPut(one, principal)))
        throw new ApprovalRefused(RELEASE_SAID.mayNot(one.name), 403)
      let scheduled = false
      await db.transaction(async (tx) => {
        const now = await releases(tx).locked(release.id)
        if (now?.state !== 'open') throw new ApprovalRefused(RELEASE_SAID.published, 409)
        await lockRows(tx, [one])
        if (!(await releases(tx).remove(release.id, one.id)))
          throw new ApprovalRefused(RELEASE_SAID.notIn, 404)
        scheduled = now.goLive?.state === 'scheduled'
        if (scheduled) await times(tx).clear(one.id)
        await releases(tx).announce(RELEASE_CHANGED, release.id, principal.id, { did: 'removed' })
        const left = await releases(tx).byId(release.id)
        if (!scheduled || !left) return
        if (left.workspaceIds.length === 0) await unscheduleOn(tx, left, principal.id)
        else await releases(tx).checkSoon(release.id)
      })
      options.nudge()
      await options.audit(
        principal,
        'Taken out of a release',
        { ...one, workspace: true },
        `Took "${one.name}" out of the release "${release.name}"`,
      )
      if (scheduled) {
        checkNow(release.id)
        recheck(release.id)
      }
      return view(await found(key), principal)
    },

    /** Settles conflicts between its workspaces, each by the workspace whose value is taken. */
    async settle(
      principal: Principal,
      key: string,
      settle: Readonly<Record<string, string>>,
    ): Promise<ReleaseView> {
      const release = await openOne(key)
      if (release.goLive?.state === 'scheduled')
        throw new ApprovalRefused(RELEASE_SAID.scheduled, 409)
      const members = await membersOf(release)
      const picks = await picksOf((await between(members)).conflicts, settle, principal)
      let again: Again[] = []
      if (picks.length > 0) {
        await underTrees(() =>
          db.transaction(async (tx) => {
            const now = await releases(tx).locked(release.id)
            if (now?.state !== 'open') throw new ApprovalRefused(RELEASE_SAID.published, 409)
            if (now.goLive?.state === 'scheduled')
              throw new ApprovalRefused(RELEASE_SAID.scheduled, 409)
            if (
              picks.some((p) => ![p.from.id, p.to.id].every((id) => now.workspaceIds.includes(id)))
            )
              throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
            await lockRows(tx, members)
            again = await give(tx, principal, picks)
            await releases(tx).announce(RELEASE_CHANGED, release.id, principal.id, {
              did: 'settled',
            })
          }),
        )
        options.nudge()
        await settledAudit(principal, picks, again)
      }
      return view(await found(key), principal)
    },

    /** Publishes all of it as this person, or tries it out: one change, all or none. */
    async publish(
      principal: Principal,
      key: string,
      asks: { accept?: readonly string[]; rehearse?: boolean } = {},
    ): Promise<WorkspaceMergeOutcome | undefined> {
      needsReleases(principal)
      const release = await openOne(key)
      const members = await membersOf(release)
      const workflows = await workflowsNow(db)
      const holds = await holdsOf(members)
      const held = await notReady(members, principal)
      if (held) throw held
      const ready = await readied(members, [principal])
      const closing = await closingOf(release, ready, principal, false)
      const accepted = acceptedOf(ready, asks.accept ?? [])
      const met = await options.publish(members, principal, {
        told: principal,
        release,
        accepted,
        rehearse: asks.rehearse === true,
        answers: await answersOf(members),
        ...(asks.accept?.includes(ACCEPT_SCHEDULED) ? { goesAhead: true } : {}),
        still: async (tx) => {
          const stopped = await stillReady(tx, release, ready, closing, holds, workflows)
          return stopped === AGAIN ? GO_LIVE_SAID.meanwhile : stopped
        },
        closing: closing.closing,
        made: async (made) => {
          for (const one of members) options.closed(one)
          options.nudge()
          await publishedAudit(principal, release, ready, made)
        },
      })
      if (met.refusals.length > 0)
        throw new RequestRefused(
          GO_LIVE_SAID.notEvery,
          403,
          await blockerWords(met.refusals, members, principal),
        )
      if (met.blockers.length > 0) throw await cannotGo(met, members, accepted, principal)
      if (asks.rehearse) return met.outcome
      recheck()
      return met.outcome
    },

    /** Gives it a time, or another one, by the checks publishing it now would make. */
    async schedule(
      principal: Principal,
      key: string,
      asks: {
        at: Date
        accept?: readonly string[]
        rehearse?: boolean
        answers?: Readonly<Record<string, 'mine' | 'theirs'>>
      },
    ): Promise<{ outcome: WorkspaceMergeOutcome | undefined; reopened?: string[] }> {
      needsReleases(principal)
      const release = await openOne(key)
      const now = new Date()
      if (Number.isNaN(asks.at.getTime()) || asks.at.getTime() <= now.getTime())
        throw new ApprovalRefused(GO_LIVE_SAID.past, 400)
      const members = await membersOf(release)
      const holds = await holdsOf(members)
      const held = await notReady(members, principal)
      if (held) throw held
      const setter = await setterOf(principal)
      const ready = await readied(members, [principal, setter])
      const clashes = await clashesWithOthers(members, asks.at, asks.answers ?? {}, principal)
      if (clashes.addresses.length > 0)
        throw new RequestRefused(RELEASE_SAID.cannot, 409, clashes.addresses)
      if (clashes.unsettled.length > 0) throw new ConflictsWithScheduled(clashes.unsettled)
      if (!asks.accept?.includes(ACCEPT_SCHEDULED) && clashes.inTheWay.length > 0)
        throw new InTheWayError(waysWords(clashes.inTheWay), clashes.inTheWay)
      const accepted = acceptedOf(ready, asks.accept ?? [])
      const main = new Map(
        await Promise.all(
          members.map(
            async (w) =>
              [
                w.id,
                await mainThen(db, await touchesIn(db, w, clashes.answers.get(w.id))),
              ] as const,
          ),
        ),
      )
      const outcome = await tryOut(
        release,
        ready,
        setter,
        accepted,
        clashes.answers,
        clashes.before,
        principal,
      )
      if (asks.rehearse) return { outcome }
      const agreed = new Map<number, string[]>()
      for (const { workspace } of ready)
        agreed.set(workspace.id, await options.agreed(workspace, accepted))
      // Story 1027: what comes of the others is agreed to as it is with them, not as it is alone.
      for (const turn of (outcome?.ok && outcome.inTurn) || [])
        agreed.set(turn.workspace.id, [
          ...new Set([
            ...(agreed.get(turn.workspace.id) ?? []),
            ...agreedNow(lossesInTurn(turn), accepted),
          ]),
        ])
      // Settled, an approved one is not what was approved.
      const again = ready.filter((r) => r.approval && clashes.settled.has(r.workspace.id))
      if (again.length > 0) {
        let reopened: Again[] = []
        await db.transaction(async (tx) => {
          const open = await releases(tx).locked(release.id)
          if (open?.goLive?.state === 'scheduled') await unscheduleOn(tx, open, principal.id)
          await lockRows(tx, members)
          reopened = []
          for (const { workspace } of again) {
            const settled = await requests.settledWith(tx, principal, workspace)
            if (settled) reopened.push({ workspace, ...settled })
          }
          for (const [id, own] of clashes.answers) await times(tx).answer(id, own)
        })
        await settledAudit(principal, [], reopened)
        options.nudge()
        return { outcome, reopened: again.map((r) => r.workspace.name) }
      }
      const unpacked = await parts().packages.refused(members)
      if (unpacked)
        throw new RequestRefused(
          RELEASE_SAID.cannot,
          409,
          await blockerWords([unpacked], members, principal),
        )
      await db.transaction(async (tx) => {
        const open = await releases(tx).locked(release.id)
        if (!sameMembers(open, ready) || open?.goLive?.token !== release.goLive?.token)
          throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
        await lockRows(tx, members)
        for (const { workspace, approval } of ready) {
          const request = await new WorkspaceRequestRepository(tx).openFor(workspace.id)
          if (
            request?.id !== approval?.requestId ||
            (request && request.state !== 'approved') ||
            (await workspaceHolds(tx, workspace.id)) !== holds.get(workspace.id)
          )
            throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
        }
        const tried = asks.at.getTime() - now.getTime() <= TRIED_BEFORE_MS
        const time = { at: asks.at, by: principal.id, tried, setAt: now }
        await releases(tx).setTime(release.id, time)
        const notices = new ApprovalNoticeRepository(tx)
        for (const { workspace } of ready) {
          await times(tx).set(workspace.id, {
            ...time,
            holds: holds.get(workspace.id) as string,
            accepted: agreed.get(workspace.id) ?? [],
            main: main.get(workspace.id) as Awaited<ReturnType<typeof mainThen>>,
          })
          await times(tx).answer(workspace.id, clashes.answers.get(workspace.id) ?? [])
          await notices.noLongerReady(workspace.key)
        }
        await notices.goLiveSettled(release.key)
        await releases(tx).announce(RELEASE_SCHEDULED, release.id, principal.id, {
          goLive: { at: asks.at.toISOString() },
        })
      })
      options.nudge()
      await options.audit(
        principal,
        release.goLive ? 'Changed its time' : 'Scheduled',
        release,
        `Scheduled the release "${release.name}" for ${describeTime(asks.at)}${release.goLive ? `, in place of ${describeTime(release.goLive.at)}` : ''}`,
      )
      recheck(release.id)
      return { outcome }
    },

    /** Takes its time off: each of its workspaces is open, or approved and waiting, as it was. */
    async unschedule(principal: Principal, key: string): Promise<ReleaseView> {
      needsReleases(principal)
      const release = await openOne(key)
      if (!release.goLive) throw new ApprovalRefused(RELEASE_SAID.notScheduled, 409)
      for (const one of await membersOf(release))
        if (!(await mayPut(one, principal)))
          throw new ApprovalRefused(GO_LIVE_SAID.mayNotTakeOff, 403)
      await db.transaction(async (tx) => {
        const now = await releases(tx).locked(release.id)
        if (now?.state !== 'open') throw new ApprovalRefused(RELEASE_SAID.published, 409)
        if (!now.goLive) throw new ApprovalRefused(RELEASE_SAID.notScheduled, 409)
        await unscheduleOn(tx, now, principal.id)
      })
      options.nudge()
      await options.audit(
        principal,
        'Unscheduled',
        release,
        `Took the release "${release.name}" off its time, ${describeTime(release.goLive.at)}`,
      )
      recheck(release.id)
      return view(await found(key), principal)
    },
  }
}

/** Each workflow once, with everyone who approved it in any of the workspaces. Pure. */
export function joined(approvals: readonly ChangeApproval[]): ChangeApproval[] {
  const out = new Map<string, ChangeApproval>()
  for (const one of approvals) {
    const held = out.get(one.workflow)
    if (!held) {
      out.set(one.workflow, { ...one, approvedBy: [...one.approvedBy] })
      continue
    }
    for (const person of one.approvedBy)
      if (!held.approvedBy.some((p) => p.key === person.key)) held.approvedBy.push(person)
    if (one.skippedBy) held.skippedBy ??= one.skippedBy
    if (one.notApproved) held.notApproved ??= one.notApproved
  }
  return [...out.values()]
}

export type ReleasesService = ReturnType<typeof createReleases>
