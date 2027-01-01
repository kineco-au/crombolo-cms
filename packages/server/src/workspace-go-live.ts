/**
 * A workspace scheduled (story 788): given a time by someone who may publish it, checked while it
 * waits, and published whole at that time as whoever set it, on the rights they have then. One
 * server claims it; it is published in one transaction with its time, so a restart neither
 * publishes twice nor loses it. docs/workspaces.md, "Scheduled".
 */

import { AsyncLocalStorage } from 'node:async_hooks'
import type { Principal } from '@crombolo/api-management/domain'
import {
  acceptedAgain,
  inReleaseWords,
  type ScheduledConflict,
  type Touches,
  valueHash,
  type WorkspaceMergeOutcome,
} from '@crombolo/content'
import { normaliseUuid, type SchemaWorkflow } from '@crombolo/core'
import {
  ApprovalNoticeRepository,
  asMainWriter,
  asTimed,
  ContentBusyError,
  type Db,
  ensureKeyValue,
  type GoLiveEvent,
  InTheWayError,
  mainStamps,
  PublishRequestRepository,
  readWorkflows,
  type ScheduledAnswer,
  type ScheduledChange,
  standIn,
  UserRepository,
  WORKSPACE_CANNOT_PUBLISH,
  WORKSPACE_NOT_PUBLISHED,
  WORKSPACE_SCHEDULED,
  WORKSPACE_UNSCHEDULED,
  type Workspace,
  WorkspaceFileRepository,
  type WorkspaceGoLive,
  WorkspaceGoLiveRepository,
  WorkspaceReleaseRepository,
  WorkspaceRepository,
  WorkspaceRequestRepository,
  type WorkspaceUntil,
  WriteRejectedError,
  workflowIdentity,
  workspaceHolds,
} from '@crombolo/data'
import { ApprovalRefused, describeTime } from './approvals.ts'
import { logger } from './logging.ts'
import { triedAgain } from './package-trial.ts'
import type { AskerTold } from './publish-requests.ts'
import {
  ACCEPT_SCHEDULED,
  answerTo,
  betweenScheduled,
  changeFor,
  fieldLabels,
  mainSince,
  mainThen,
  mayOpen,
  touchesIn,
  waysWords,
} from './scheduled-in-main.ts'
import { createTrialsBeside, turnOf } from './trials-beside.ts'
import {
  RequestRefused,
  type ScheduledApproval,
  type WorkspaceRequests,
} from './workspace-requests.ts'

/** Looked at every few minutes while it waits: within five of something coming in its way. */
export const CHECK_EVERY_MS = 3.5 * 60_000
/** The whole of it is tried out this long before its time. */
export const TRIED_BEFORE_MS = 60 * 60_000
/** Published this late at most, once a server is back. */
export const LATE_AT_MOST_MS = 60 * 60_000
/** A claim a server took and never finished is another's after this long: that server died. */
export const CLAIM_STALE_MS = 5 * 60_000

/** Renews a claim each minute while `work` goes on (story 962). */
export async function keepingClaim<T>(
  renew: () => Promise<void>,
  work: () => Promise<T>,
): Promise<T> {
  const timer = setInterval(() => void renew().catch(() => {}), 60_000)
  try {
    return await work()
  } finally {
    clearInterval(timer)
  }
}

export const GO_LIVE_SAID = {
  readOnly: 'Scheduled, so it can’t be changed.',
  past: 'Pick a time in the future.',
  none: 'This workspace is not scheduled.',
  mayNot: 'You may not schedule this workspace.',
  mayNotTakeOff: 'You may not take its time off.',
  signedIn: 'Only someone who signs in here can schedule a workspace.',
  published: 'This workspace was published already.',
  cannot: 'It cannot be published as it is.',
  notEvery: 'You may not make every change it holds.',
  meanwhile: 'It was changed meanwhile: try again.',
} as const

/** Why a scheduled one can't be, or was not, published. */
export const GO_LIVE_REASONS = {
  siteDown: 'the site was down',
  changed: 'it was changed after it was scheduled',
  changedApproved: 'it was changed after it was approved',
  failed: 'something went wrong',
  locked: 'content is locked on this site',
  signIn: (name: string) => `${name} can’t sign in`,
  rights: (name: string) => `${name} can’t publish it`,
  covered: (workflow: string) => `it now needs approval through ${workflow}`,
  main: (items: readonly string[]) => `Main has changed ${listedShort(items)} since`,
  // Story 789: `who` is the workspace, or whoever scheduled it to someone who may not open it.
  before: (who: string, items: readonly string[]) =>
    `${who} changes ${listedShort(items)} before it`,
  notBefore: (who: string, items: readonly string[]) =>
    `${who} no longer changes ${listedShort(items)} before it`,
  address: (who: string, page: string) =>
    `"${page}" is at the address of a page ${who} changes: rename one of them first.`,
} as const

/** "Prices", "Prices and News", "Prices, News and 3 more". Pure. */
export function listedShort(names: readonly string[], most = 3): string {
  const shown = names.slice(0, names.length > most ? most - 1 : most)
  const last =
    names.length > shown.length ? `${names.length - shown.length} more` : (shown.pop() ?? '')
  return shown.length > 0 ? `${shown.join(', ')} and ${last}` : last
}

/** What a person may not do, said of them to someone else: "You can’t publish News". Pure. */
export function saidOf(name: string, refusal: string): string {
  const own = /^You (can’t|may not) (.+?)\.?$/.exec(refusal)
  if (own) return `${name} ${own[1]} ${own[2]}`
  const item = /"([^"]+)"/.exec(refusal)?.[1]
  return item ? `${name} can’t publish ${item}` : GO_LIVE_REASONS.rights(name)
}

/** A refusal in a merge's words, as a reason after a colon. Pure. */
const asReason = (blocker: string) => blocker.replace(/\.\s*$/, '')

/** How late it was published, in words; undefined for on time. Pure. */
export function lateBy(at: Date, now: Date): string | undefined {
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000)
  return minutes < 2 ? undefined : `${minutes} minutes late`
}

/** What the audit log says of one published at its time. */
export function scheduledSaid(at: Date, now: Date): string {
  const late = lateBy(at, now)
  return `scheduled for ${describeTime(at)}${late ? `, ${late}` : ''}`
}

/** The workflows changed between the check and the merge: looked at again on the next run. */
const AGAIN = 'the workflows changed'

const workflowsNow = async (db: Db): Promise<string> => JSON.stringify(await readWorkflows(db))

/** Story 789: a conflict with one scheduled before, as whoever settles it is asked. */
export interface AskedConflict {
  /** Answered by this: it names the other's value, so one changed since is asked again. */
  id: string
  kind: string
  key: string
  name: string
  field: string
  /** The field in words; none for the whole of an item. */
  what?: string
  with: { at: string; by: string; workspace?: { key: string; name: string } }
  /** Neither value is given of an item they may not open (story 902). */
  mine?: unknown
  /** Only to someone who may open the other. */
  theirs?: unknown
  hidden?: true
}

/** Story 789: not scheduled until each is settled. */
export class ConflictsWithScheduled extends RequestRefused {
  constructor(readonly conflicts: readonly AskedConflict[]) {
    const who = conflicts[0]?.with
    super(
      `${conflicts.length} conflict${conflicts.length === 1 ? '' : 's'} with ${who?.workspace?.name ?? who?.by}`,
      409,
      conflicts.map((c) => (c.what ? `${c.name}: ${c.what}` : c.name)),
    )
  }
}

/** Another scheduled, and what it changes. */
interface Other {
  workspace: Workspace
  touches: Touches
}

/**
 * What names a conflict to whoever answers it. It is told to someone not given the values, so
 * they are mixed with a key this database keeps, and a guess can't be checked against it.
 */
export async function conflictIds(db: Db) {
  const key = await ensureKeyValue(db, 'Crombolo.ConflictIds', () => crypto.randomUUID())
  const sealed = (value: string, length: number) =>
    new Bun.CryptoHasher('sha256', key).update(value).digest('hex').slice(0, length)
  return {
    of: (c: ScheduledConflict) => `${c.key}|${c.field}|${sealed(valueHash(c.theirs), 12)}`,
    between: (c: ScheduledConflict, first: Workspace, later: Workspace) =>
      sealed(
        JSON.stringify([
          c.key,
          c.field,
          first.key,
          valueHash(c.theirs),
          later.key,
          valueHash(c.mine),
        ]),
        16,
      ),
  }
}

/** What a merge met. */
interface Met {
  refusals: string[]
  blockers: string[]
  outcome?: WorkspaceMergeOutcome
}

export interface GoLiveOptions {
  db: Db
  requests: Pick<WorkspaceRequests, 'approvalOf' | 'senderOf' | 'finishLeft'>
  /** Those of these items whose values this person is not given in that workspace. */
  hiddenIn(
    workspace: Workspace,
    reader: Principal,
    keys: readonly string[],
  ): Promise<ReadonlySet<string>>
  /** Whether this person may publish it at all: works in it, or is an administrator. */
  mayPublish(workspace: Workspace, principal: Principal): Promise<boolean>
  /** What of it they may not change; `approval` is what lets them past a workflow's own pages. */
  refusals(
    workspace: Workspace,
    principal: Principal,
    approval: ScheduledApproval | undefined,
  ): Promise<string[]>
  /** The same with every workflow covering it taken as approved: their rights alone. */
  rightsRefusals(workspace: Workspace, principal: Principal): Promise<string[]>
  /** The workflows covering it now. */
  covering(workspace: Workspace): Promise<SchemaWorkflow[]>
  /** The names of what Main changed since that is in its way. */
  changedInMain(workspace: Workspace): Promise<string[]>
  /** What else stands in its way without trying it: a finding nobody accepted, a file that breaks. */
  inItsWay(workspace: Workspace, accepted: readonly string[]): Promise<string[]>
  /** Story 817: what is accepted, as its time keeps it: each draft of Main's agreed to as it is now. */
  named(workspace: Workspace, accepted: readonly string[]): Promise<string[]>
  /** Tries all of it out, and writes nothing. */
  rehearse(
    workspace: Workspace,
    principal: Principal,
    accepted: readonly string[],
    approval: ScheduledApproval | undefined,
    /** Story 920: who is told what it meets, that person by default; null where it is kept. */
    told?: Principal | null,
  ): Promise<Met>
  /** Story 1220: the packages these change, together: whether they do, and why they can't be installed. */
  packages: {
    changed(those: readonly Workspace[]): Promise<boolean>
    refused(those: readonly Workspace[]): Promise<string | undefined>
  }
  /** Story 789: tried after those going live before it, all undone; what stands in its way. */
  rehearseAfter(
    before: readonly Workspace[],
    /** One, or those of a release (story 790), each with what it settled. */
    those: ReadonlyArray<{ workspace: Workspace; answers: readonly ScheduledAnswer[] }>,
    principal: Principal,
    accepted: readonly string[],
    /** Who is told what it meets, that person by default; null where it is kept. */
    told?: Principal | null,
  ): Promise<string[]>
  /** Story 789: ends an approval, its time with it, as settling the workspace changes what it does. */
  reopen(principal: Principal, workspace: Workspace): Promise<unknown>
  /** Story 1138: the request to publish it that its time answers. */
  asked: {
    still(tx: Db, request: { id: number }): Promise<string | undefined>
    end(
      tx: Db,
      workspace: Workspace,
      by: Principal,
      how: { at: Date; note: string | null },
    ): Promise<AskerTold | undefined>
    mail(told: AskerTold | undefined): Promise<void>
  }
  /** Publishes one no workflow covers, as this person. */
  merge(
    workspace: Workspace,
    principal: Principal,
    run: {
      accepted: readonly string[]
      scheduled: { at: Date; said: () => string }
      still(tx: Db): Promise<string | undefined>
      closing(tx: Db): Promise<void>
    },
  ): Promise<{ ok: true } | { ok: false; refusals: string[]; blockers: string[] }>
  /** What follows a commit, for one whose server stopped there. */
  settle(workspace: Workspace): Promise<void>
  audit(
    by: { id: string; name: string } | undefined,
    action: string,
    workspace: Workspace,
    detail: string,
  ): Promise<void>
  /** Told in the back office and by e-mail. */
  tell(told: GoLiveTold): Promise<void>
  /** The files of a publish some server stopped in, put where the database says it got to. */
  recover(): Promise<void>
  nudge(): void
  /** Story 790: the releases, which go live as their workspaces' time does. */
  releases?(): ReleaseTimer | undefined
  /** Story 1117: makes the changes that take down what was published with a time to unpublish. */
  untils(): Promise<void>
}

/** Story 790: a release's part in the timer's run, by its id. */
export interface ReleaseTimer {
  /** What follows one published by a server that stopped there. */
  settle(stale: Date): Promise<void>
  publish(
    id: number,
    now: Date,
  ): Promise<{ key: string; reason?: string; trying?: true } | undefined>
  /** `soon` looks at it however lately it was. */
  check(id: number, now: Date, soon: boolean): Promise<void>
  /** Those scheduled with no workspace left in them. */
  emptied(): Promise<void>
}

export interface GoLiveTold {
  kind: 'cannot-publish' | 'not-published'
  /** The workspace, or (story 790) the release. */
  workspace: { key: string; name: string; release?: true }
  at: Date
  reason: string
  to: { key: string; name: string }
}

/** What a run of the timer did, by workspace key. */
export interface GoLiveRun {
  published: string[]
  /** Those whose packages are being tried, to be published once they have been (story 1220). */
  trying: string[]
  failed: Array<{ key: string; reason: string }>
  checked: Array<{ key: string; reason: string | null }>
}

/** Story 1117: one that takes down what another put up passes over what is gone, or changed, since. Pure. */
const passesOver = (workspace: Workspace): boolean =>
  workspace.changeOnly && workspace.takesDown !== undefined

/** Story 789: what it tries and publishes, it has checked against the others itself. */
const quietly = <T>(work: () => Promise<T>): Promise<T> =>
  asMainWriter({ goesAhead: true, silent: true, since: new Date() }, work)

/** Nothing wrong with the workspace: the site was too busy, so it is asked again. */
export const isBusy = (error: unknown) =>
  error instanceof ContentBusyError || error instanceof WriteRejectedError

export function createWorkspaceGoLive(options: GoLiveOptions) {
  const { db, requests } = options
  const times = (tx: Db = db) => new WorkspaceGoLiveRepository(tx)
  const workspaces = new WorkspaceRepository(db)
  const log = logger('go-live')
  // What follows a request is not cut off with it, nor holds its locks.
  const outside = AsyncLocalStorage.snapshot()

  const trials = createTrialsBeside(LATE_AT_MOST_MS)

  /** Story 1220: done beside the timer's loop, with nothing of what started it, and once at a time. */
  const beside = (key: string, what: string, name: string, work: () => Promise<void>): void =>
    outside(() => trials.start(key, () => quietly(() => each(what, name, work))))

  /** Story 1220: whether these go live now, past those due before them, or wait; `heldUp` by a trial. */
  const turnFor = async (those: readonly Workspace[], before: readonly Workspace[]) => {
    const heldUp = before.length > 0 && (await options.packages.changed(before))
    const packages = heldUp && (await options.packages.changed(those))
    let inCommon = false
    if (heldUp && !packages)
      for (const one of those) {
        const { open, addresses } = await clashesBefore(one, before, [])
        inCommon ||= open.length > 0 || addresses.length > 0
      }
    const turn = turnOf({ before: before.length, packagesBefore: heldUp, packages, inCommon })
    return { turn, heldUp }
  }

  const nameOf = async (key: string): Promise<string> =>
    (await new UserRepository(db).byKeys([key]))[0]?.name ?? 'Its scheduler'

  /** The workflows covering it now that did not approve it, as a reason. */
  const comeToCover = async (
    workspace: Workspace,
    approval: ScheduledApproval | undefined,
  ): Promise<string | undefined> => {
    // Story 1122: as the time its page had would have done.
    if (asTimed(workspace)) return undefined
    const approvedIt = new Set(approval?.approvedBy.map((w) => workflowIdentity(w.workflow)))
    const come = (await options.covering(workspace)).filter(
      (w) => !approvedIt.has(workflowIdentity(w)),
    )
    return come.length > 0
      ? GO_LIVE_REASONS.covered(listedShort(come.map((w) => w.name)))
      : undefined
  }

  /** Story 789: the others scheduled, in the order they go live, before and after this time. Story
   * 790: those of its own release go live with it, and a release's keep together among others. */
  const othersOf = async (
    workspace: Workspace,
    at: Date,
    setAt?: Date,
  ): Promise<{ before: Workspace[]; after: Workspace[] }> => {
    const before: Workspace[] = []
    const after: Workspace[] = []
    const others: Workspace[] = []
    for (const id of await times().scheduled()) {
      const other = id === workspace.id ? workspace : await workspaces.byId(id)
      if (other?.goLive?.state === 'scheduled') others.push(other)
    }
    const place = (one: Workspace) =>
      one.release
        ? Math.min(
            one.id,
            ...others.flatMap((o) => (o.release?.id === one.release?.id ? [o.id] : [])),
          )
        : one.id
    for (const other of others) {
      if (other.id === workspace.id || !other.goLive) continue
      if (other.release && other.release.id === workspace.release?.id) continue
      const apart =
        other.goLive.at.getTime() - at.getTime() ||
        // A time just set is the last of its minute.
        (setAt
          ? other.goLive.setAt.getTime() - setAt.getTime() || place(other) - place(workspace)
          : -1)
      ;(apart < 0 ? before : after).push(other)
    }
    return { before, after }
  }

  /** Story 789: `workspace` as `reader` may know it: by name, or by who scheduled it. */
  const saidTo = async (other: Workspace, reader: Principal | undefined): Promise<string> =>
    (await mayOpen(db, other, reader))
      ? other.name
      : await nameOf(other.goLive?.by ?? other.ownerKey)

  /**
   * Story 789: what a workspace and those going before it change apart, the last of them to change
   * a field being the one it meets, less what is settled for the value the other still has; and
   * what was settled with one that no longer does it.
   */
  const clashesBefore = async (
    workspace: Workspace,
    before: readonly Workspace[],
    answers: readonly ScheduledAnswer[],
  ) => {
    const met = new Map<string, { other: Workspace; conflict: ScheduledConflict }>()
    const addresses: Array<{ other: Workspace; page: string }> = []
    if (before.length > 0) {
      const own: Other = { workspace, touches: await touchesIn(db, workspace, []) }
      for (const other of before) {
        const found = await betweenScheduled(
          db,
          { workspace: other, touches: await touchesIn(db, other) },
          own,
        )
        for (const conflict of found.conflicts)
          met.set(`${conflict.key}|${conflict.field}`, { other, conflict })
        for (const page of found.addresses) addresses.push({ other, page })
      }
    }
    const answered = new Set<ScheduledAnswer>()
    const open: Array<{ other: Workspace; conflict: ScheduledConflict }> = []
    for (const each of met.values()) {
      const answer = answers.find(
        (a) =>
          a.key === each.conflict.key &&
          a.field === each.conflict.field &&
          a.with === each.other.key &&
          a.theirs === valueHash(each.conflict.theirs),
      )
      if (answer) answered.add(answer)
      else open.push(each)
    }
    const stale: ScheduledAnswer[] = []
    for (const answer of answers) {
      if (answered.has(answer) || met.has(`${answer.key}|${answer.field}`)) continue
      const other = await workspaces.byKey(answer.with)
      // Published before it: Main has the value it was settled for, which its merge asks of.
      if (other?.state !== 'merged') stale.push(answer)
    }
    return { open, addresses, stale, answered: [...answered] }
  }

  /** Story 789: what one scheduled before it does, as a reason, and as someone who may open that one reads it. */
  const reasonBefore = async (
    workspace: Workspace,
    before: readonly Workspace[],
    answers: readonly ScheduledAnswer[],
  ): Promise<{ reason: string; about: WorkspaceGoLive['about'] } | undefined> => {
    const { open, addresses, stale } = await clashesBefore(workspace, before, answers)
    const about = async (other: Workspace, words: (who: string) => string) => ({
      reason: words(await saidTo(other, undefined)),
      about: { workspace: other.key, reason: words(other.name) },
    })
    const first = open[0]
    if (first) {
      const names = open.filter((o) => o.other.id === first.other.id).map((o) => o.conflict.name)
      return about(first.other, (who) => GO_LIVE_REASONS.before(who, [...new Set(names)]))
    }
    const address = addresses[0]
    if (address)
      return about(address.other, (who) => asReason(GO_LIVE_REASONS.address(who, address.page)))
    const gone = stale[0]
    if (!gone) return undefined
    const names = [...new Set(stale.filter((a) => a.with === gone.with).map((a) => a.name))]
    const other = await workspaces.byKey(gone.with)
    if (other) return about(other, (who) => GO_LIVE_REASONS.notBefore(who, names))
    return { reason: GO_LIVE_REASONS.notBefore(await nameOf(gone.by), names), about: null }
  }

  /** Story 789: tried after those going before it, where none of them changes a file. */
  const triedAfter = async (
    those: ReadonlyArray<{ workspace: Workspace; answers: readonly ScheduledAnswer[] }>,
    before: readonly Workspace[],
    setter: Principal,
    accepted: readonly string[],
    told?: Principal | null,
  ): Promise<string | undefined> => {
    const ready = before.filter((b) => b.goLive?.reason === null)
    if (ready.length === 0) return undefined
    const files = new WorkspaceFileRepository(db)
    for (const one of [...ready, ...those.map((t) => t.workspace)])
      if ((await files.changes(one.id)).length > 0) return undefined
    const all = [...new Set([...ready.flatMap((b) => b.goLive?.accepted ?? []), ...accepted])]
    return (await options.rehearseAfter(ready, those, setter, all, told))[0]
  }

  /** Why it can't be published as this person now, or null; `whole` tries all of it out too. */
  const wrongWith = async (
    workspace: Workspace,
    goLive: WorkspaceGoLive,
    whole: boolean,
  ): Promise<{
    reason: string | null
    about?: WorkspaceGoLive['about']
    setter?: Principal
    approval?: ScheduledApproval
  }> => {
    const name = await nameOf(goLive.by)
    const setter = await requests.senderOf(goLive.by)
    if (!setter) return { reason: GO_LIVE_REASONS.signIn(name) }
    if (!(await options.mayPublish(workspace, setter)))
      return { reason: GO_LIVE_REASONS.rights(name) }
    const approval = await requests.approvalOf(workspace)
    const refused = await options.refusals(workspace, setter, approval)
    if (refused[0]) return { reason: saidOf(name, refused[0]) }
    const come = await comeToCover(workspace, approval)
    if (come) return { reason: come }
    const changed = await options.changedInMain(workspace)
    if (changed.length > 0) return { reason: GO_LIVE_REASONS.main(changed) }
    const [lost] = await new WorkspaceFileRepository(db).lostIn(workspace.id)
    if (lost) return { reason: asReason(lost.message) }
    const holds = await workspaceHolds(db, workspace.id)
    if (approval?.holds && approval.holds !== holds)
      return { reason: GO_LIVE_REASONS.changedApproved }
    const passes = passesOver(workspace)
    if (goLive.holds !== holds && !passes) return { reason: GO_LIVE_REASONS.changed }
    const answers = await times().answers(workspace.id)
    if (goLive.main && !passes) {
      const moved = await mainSince(db, await touchesIn(db, workspace, answers), goLive.main)
      if (moved.length > 0) return { reason: GO_LIVE_REASONS.main(moved) }
    }
    const { before } = await othersOf(workspace, goLive.at, goLive.setAt)
    const inFront = passes ? undefined : await reasonBefore(workspace, before, answers)
    if (inFront) return inFront
    const accepted = approval ? approval.accepted : goLive.accepted
    const blocker = (await options.inItsWay(workspace, accepted))[0]
    if (blocker) return { reason: asReason(blocker) }
    if (whole) {
      const met = await options.rehearse(workspace, setter, accepted, approval, null)
      if (met.refusals[0]) return { reason: saidOf(name, met.refusals[0]) }
      if (met.blockers[0]) return { reason: asReason(met.blockers[0]) }
      const after = await triedAfter([{ workspace, answers }], before, setter, accepted, null)
      if (after) return { reason: asReason(after) }
    }
    return { reason: null, setter, ...(approval ? { approval } : {}) }
  }

  const raise = (
    alias: GoLiveEvent,
    workspace: Workspace,
    goLive: { at: Date; by: string },
    more: { reason?: string; tx?: Db; by?: string } = {},
  ) =>
    new WorkspaceRepository(more.tx ?? db).announceGoLive(
      workspace.id,
      alias,
      { at: goLive.at.toISOString(), ...(more.reason ? { reason: more.reason } : {}) },
      more.by ?? goLive.by,
    )

  const tell = async (
    kind: GoLiveTold['kind'],
    workspace: Workspace,
    goLive: WorkspaceGoLive,
    reason: string,
    about: WorkspaceGoLive['about'] = null,
  ) => {
    const other = about ? await workspaces.byKey(about.workspace) : undefined
    const reader = other ? await requests.senderOf(goLive.by) : undefined
    await options.tell({
      kind,
      workspace: { key: workspace.key, name: workspace.name },
      at: goLive.at,
      reason: about && other && (await mayOpen(db, other, reader)) ? about.reason : reason,
      to: { key: goLive.by, name: await nameOf(goLive.by) },
    })
    options.nudge()
  }

  /** Looks at one that waits, and says what it found; its scheduler hears of each new reason once. */
  const check = async (workspace: Workspace, now: Date): Promise<string | null> => {
    const goLive = workspace.goLive
    if (goLive?.state !== 'scheduled') return null
    if (workspace.release) {
      await options.releases?.()?.check(workspace.release.id, now, true)
      return null
    }
    await db.transaction((tx) => standIn(tx, workspace.id))
    const near = goLive.at.getTime() - now.getTime() <= TRIED_BEFORE_MS
    const whole = near && goLive.trial !== 'passed'
    const { reason, about = null } = await wrongWith(workspace, goLive, whole)
    if (whole && reason === null && (await options.packages.changed([workspace]))) {
      beside(`check:${workspace.key}`, 'Trying', workspace.name, async () => {
        const why = await options.packages.refused([workspace])
        if (!why || !triedAgain([why]))
          await found(workspace, goLive, why ? asReason(why) : null, true)
      })
      return goLive.reason
    }
    return found(workspace, goLive, reason, whole, about)
  }

  /** Keeps what a look at one found, and tells its scheduler what is new. */
  const found = async (
    workspace: Workspace,
    goLive: WorkspaceGoLive,
    reason: string | null,
    whole: boolean,
    about: WorkspaceGoLive['about'] = null,
  ): Promise<string | null> => {
    const trial = !whole ? undefined : reason === null ? 'passed' : 'failed'
    const news = await db.transaction(async (tx) => {
      const fresh = await times(tx).found(workspace.id, goLive.token, reason, trial, about)
      if (fresh && reason) await raise(WORKSPACE_CANNOT_PUBLISH, workspace, goLive, { reason, tx })
      return fresh
    })
    if (news && reason) await tell('cannot-publish', workspace, goLive, reason, about)
    if (reason === null && goLive.told)
      await new ApprovalNoticeRepository(db).goLiveSettled(workspace.key)
    return reason
  }

  const notPublished = async (
    workspace: Workspace,
    goLive: WorkspaceGoLive,
    claim: string,
    reason: string,
    about: WorkspaceGoLive['about'] = null,
  ): Promise<boolean> => {
    const failed = await db.transaction(async (tx) => {
      if (!(await times(tx).failed(workspace.id, claim, reason, about))) return false
      await new ApprovalNoticeRepository(tx).goLiveSettled(workspace.key)
      await raise(WORKSPACE_NOT_PUBLISHED, workspace, goLive, { reason, tx })
      return true
    })
    if (!failed) return false
    await options.audit(
      { id: goLive.by, name: await nameOf(goLive.by) },
      'Not published',
      workspace,
      `"${workspace.name}" was not published at ${describeTime(goLive.at)}: ${reason}`,
    )
    await tell('not-published', workspace, goLive, reason, about)
    await recheckOthers(workspace.id)
    return true
  }

  /** Story 789: the others scheduled, looked at again now one of them has changed its time or gone. */
  const recheckOthers = async (id?: number, release?: number): Promise<void> => {
    const looked = new Set<number>(release === undefined ? [] : [release])
    for (const other of await times().scheduled()) {
      if (other === id) continue
      const workspace = await workspaces.byId(other)
      if (workspace?.release && looked.has(workspace.release.id)) continue
      if (workspace?.release) looked.add(workspace.release.id)
      if (workspace)
        await each(
          'Checking',
          workspace.name,
          async () => void (await check(workspace, new Date())),
        )
    }
  }

  /** Publishes one that is due, or says why not; undefined where another server has it. */
  const publish = async (
    workspace: Workspace,
    now: Date,
  ): Promise<Awaited<ReturnType<typeof publishClaimed>> | { trying: true }> => {
    const goLive = workspace.goLive
    const trying = `publish:${workspace.key}`
    if (goLive?.state !== 'scheduled' || trials.has(trying)) return undefined
    // Story 789: after those due before it, which another server may be publishing now.
    const { before } = await othersOf(workspace, goLive.at, goLive.setAt)
    const { turn, heldUp } = await turnFor([workspace], before)
    if (turn === 'waits') {
      if (heldUp) trials.heldUp(workspace.key, goLive.at, now)
      return undefined
    }
    const claim = await times().claim(
      workspace.id,
      goLive.token,
      new Date(Date.now() - CLAIM_STALE_MS),
    )
    if (!claim) return undefined
    const work = () =>
      keepingClaim(
        () => times().renew(workspace.id, claim),
        () => publishClaimed(workspace, goLive, claim, now, turn === 'passes'),
      )
    if (!(await options.packages.changed([workspace]))) return work()
    beside(trying, 'Publishing', workspace.name, async () => {
      const done = await work()
      if (done && 'published' in done) await options.untils()
    })
    return { trying: true }
  }

  const publishClaimed = async (
    workspace: Workspace,
    goLive: WorkspaceGoLive,
    claim: string,
    now: Date,
    /** Ahead of those due before it: what stops it may be that they aren't live yet, so it waits. */
    passes: boolean,
  ): Promise<{ published: true } | { reason: string } | undefined> => {
    const started = Date.now()
    const failed = async (reason: string, about?: WorkspaceGoLive['about']) => {
      if (passes) {
        trials.heldUp(workspace.key, goLive.at, now)
        await times().release(workspace.id, claim)
        return undefined
      }
      return (await notPublished(workspace, goLive, claim, reason, about)) ? { reason } : undefined
    }
    try {
      if (trials.missed(workspace.key, goLive.at, now)) {
        const reason = GO_LIVE_REASONS.siteDown
        return (await notPublished(workspace, goLive, claim, reason)) ? { reason } : undefined
      }
      const workflows = await workflowsNow(db)
      const { reason, about, setter, approval } = await wrongWith(workspace, goLive, true)
      if (reason !== null || !setter) return await failed(reason ?? GO_LIVE_REASONS.failed, about)
      const scheduled = {
        at: goLive.at,
        said: () => scheduledSaid(goLive.at, new Date(now.getTime() + Date.now() - started)),
      }
      const run = {
        scheduled,
        still: async (tx: Db) => {
          if (!(await times(tx).claimed(workspace.id, claim))) return GO_LIVE_REASONS.failed
          // Read again: a member group renamed since moves what it held with it (story 850).
          const now = await times(tx).locked(workspace.id)
          if (passesOver(workspace))
            return (await workflowsNow(tx)) === workflows ? undefined : AGAIN
          if ((await workspaceHolds(tx, workspace.id)) !== now.goLive?.holds)
            return GO_LIVE_REASONS.changed
          // Story 789: moved, deleted or taken down in Main between the check and here.
          const moved = now.goLive?.main
            ? await mainSince(tx, await touchesIn(tx, workspace), now.goLive.main)
            : []
          if (moved.length > 0) return GO_LIVE_REASONS.main(moved)
          return (await workflowsNow(tx)) === workflows ? undefined : AGAIN
        },
        closing: (tx: Db) => times(tx).published(workspace.id, claim),
      }
      const merged = approval
        ? await approval.merge(setter, run)
        : await options.merge(workspace, setter, { accepted: goLive.accepted, ...run })
      if (!merged.ok) {
        if (merged.blockers.includes(AGAIN) || triedAgain(merged.blockers)) {
          await times().release(workspace.id, claim)
          return undefined
        }
        const refusal = merged.refusals[0]
        return await failed(
          refusal
            ? saidOf(setter.name, refusal)
            : asReason(merged.blockers[0] ?? GO_LIVE_REASONS.failed),
        )
      }
      options.nudge()
      trials.over(workspace.key)
      await times().settled(workspace.id)
      return { published: true }
    } catch (error) {
      // Published, and only what follows failed: the next run finishes that.
      if ((await workspaces.byId(workspace.id))?.state === 'merged') {
        log.error('What follows publishing "{name}" failed', { name: workspace.name, error })
        return { published: true }
      }
      if (isBusy(error)) {
        await times().release(workspace.id, claim)
        return undefined
      }
      log.error('Publishing "{name}" at its time failed', { name: workspace.name, error })
      return await failed(GO_LIVE_REASONS.failed)
    }
  }

  const each = async (what: string, name: string, work: () => Promise<void>) => {
    try {
      await work()
    } catch (error) {
      log.error('{what} "{name}" failed', { what, name, error })
    }
  }

  let running: Promise<GoLiveRun> | undefined

  const runOnce = async (now: Date): Promise<GoLiveRun> => {
    const run: GoLiveRun = { published: [], trying: [], failed: [], checked: [] }
    const stale = new Date(Date.now() - CLAIM_STALE_MS)
    await each('Recovering', 'publishes', () => options.recover())
    for (const id of await times().unsettled(stale)) {
      const workspace = await workspaces.byId(id)
      if (!workspace) continue
      await each('Finishing', workspace.name, async () => {
        await options.settle(workspace)
        await times().settled(id)
      })
    }
    await each('Finishing', 'requests', () =>
      requests.finishLeft(new Date(now.getTime() - 120_000)),
    )
    await each('Making', 'what takes pages down', () => options.untils())
    const releases = options.releases?.()
    await each('Finishing', 'releases', async () => releases?.settle(stale))
    await each('Looking at', 'releases', async () => releases?.emptied())
    for (const request of await new WorkspaceRequestRepository(db).approved())
      await each('Checking', request.key, () =>
        db.transaction((tx) => standIn(tx, request.workspaceId)),
      )
    const seen = new Set<number>()
    for (const id of await times().scheduled(now)) {
      const workspace = await workspaces.byId(id)
      if (!workspace) continue
      if (workspace.release) {
        const { id: release, name } = workspace.release
        if (seen.has(release)) continue
        seen.add(release)
        await each('Publishing', name, async () => {
          const done = await releases?.publish(release, now)
          if (done?.trying) run.trying.push(done.key)
          else if (done?.reason) run.failed.push({ key: done.key, reason: done.reason })
          else if (done) run.published.push(done.key)
        })
        continue
      }
      await each('Publishing', workspace.name, async () => {
        const done = await publish(workspace, now)
        if (done && 'trying' in done) run.trying.push(workspace.key)
        else if (done && 'published' in done) run.published.push(workspace.key)
        else if (done) run.failed.push({ key: workspace.key, reason: done.reason })
      })
    }
    if (run.published.length > 0)
      await each('Making', 'what takes pages down', () => options.untils())
    for (const id of await times().scheduled()) {
      const workspace = await workspaces.byId(id)
      if (!workspace?.goLive || workspace.goLive.at.getTime() <= now.getTime()) continue
      if (workspace.release) {
        const { id: release, name } = workspace.release
        if (seen.has(release)) continue
        seen.add(release)
        await each('Checking', name, async () => releases?.check(release, now, false))
        continue
      }
      const { token } = workspace.goLive
      await each('Checking', workspace.name, async () => {
        const before = new Date(now.getTime() - CHECK_EVERY_MS)
        if (!(await times().takeCheck(id, token, before))) return
        run.checked.push({ key: workspace.key, reason: await check(workspace, now) })
      })
    }
    return run
  }

  /** Story 789: conflicts as `reader` is asked of them. */
  const askedOf = async (
    workspace: Workspace,
    open: ReadonlyArray<{ other: Workspace; conflict: ScheduledConflict }>,
    reader: Principal,
  ): Promise<AskedConflict[]> => {
    const labels = await fieldLabels(
      db,
      open.map((o) => o.conflict),
    )
    // A place is told by its page's name, not where the database keeps it.
    const places = await mainStamps(
      db,
      open.flatMap(({ conflict: c }) =>
        c.field === '@place' ? [Number(c.mine), Number(c.theirs)] : [],
      ),
    )
    const said = (field: string, value: unknown) =>
      field === '@place' ? (places.get(Number(value))?.name ?? '') : (value ?? null)
    const ids = await conflictIds(db)
    const out: AskedConflict[] = []
    for (const { other, conflict } of open) {
      const sees = await mayOpen(db, other, reader)
      const time = other.goLive as WorkspaceGoLive
      const what = labels.get(conflict.field)
      const hidden = new Set([
        ...(await options.hiddenIn(workspace, reader, [conflict.key])),
        ...(sees ? await options.hiddenIn(other, reader, [conflict.key]) : []),
      ])
      out.push({
        id: ids.of(conflict),
        kind: conflict.kind,
        key: conflict.key,
        name: conflict.name,
        field: conflict.field,
        ...(what ? { what } : {}),
        with: {
          at: time.at.toISOString(),
          by: await nameOf(time.by),
          ...(sees ? { workspace: { key: other.key, name: other.name } } : {}),
        },
        ...(hidden.has(conflict.key)
          ? { hidden: true as const }
          : {
              mine: said(conflict.field, conflict.mine),
              ...(sees ? { theirs: said(conflict.field, conflict.theirs) } : {}),
            }),
      })
    }
    return out
  }

  /** Story 789: those going live after this one that it would leave to be settled. */
  const clashesAfter = async (
    own: Other,
    after: readonly Workspace[],
    reader: Principal,
  ): Promise<ScheduledChange[]> => {
    const out: ScheduledChange[] = []
    for (const other of after) {
      const found = await betweenScheduled(db, own, {
        workspace: other,
        touches: await touchesIn(db, other, []),
      })
      const settled = await times().answers(other.id)
      const open = found.conflicts.filter(
        (c) =>
          !settled.some(
            (a) =>
              a.key === c.key &&
              a.field === c.field &&
              a.with === own.workspace.key &&
              a.theirs === valueHash(c.theirs),
          ),
      )
      const items = [
        ...open,
        ...found.addresses.map((name) => ({ kind: 'document', key: '', name, field: '@address' })),
      ]
      if (items.length > 0) out.push(await changeFor(db, other, items, reader))
    }
    return out
  }

  /** Whether this person may take its time off: an administrator, or whoever may publish it. */
  const mayTakeOff = async (principal: Principal, workspace: Workspace): Promise<boolean> =>
    principal.isAdmin ||
    ((await options.mayPublish(workspace, principal)) &&
      (await options.rightsRefusals(workspace, principal)).length === 0)

  return {
    /** Story 790: what a release's time is checked and set with, workspace by workspace. */
    parts: {
      othersOf,
      saidTo,
      clashesBefore,
      clashesAfter,
      askedOf,
      triedAfter,
      wrongWith,
      nameOf,
      recheckOthers,
      outside,
      quietly,
      packages: options.packages,
      beside,
      turnFor,
      trials,
    },

    /** Story 1220: once the packages being tried here have been, or were given up. */
    trialsSettled: () => trials.settled(),

    mayTakeOff,

    /**
     * Gives it a time, or another one, as this person, by the checks publishing it now would
     * make: anything in its way is said and nothing is scheduled. With `rehearse`, only asked.
     */
    async schedule(
      principal: Principal,
      workspace: Workspace,
      asked: {
        at: Date
        accept?: readonly string[]
        rehearse?: boolean
        /** Story 789: each conflict with one scheduled before it, by its id. */
        answers?: Readonly<Record<string, 'mine' | 'theirs'>>
        /** Story 1117: when what it puts up comes down again; null for never, as it has it otherwise. */
        until?: WorkspaceUntil | null | undefined
        /** Story 1138: said to whoever asked for it. */
        note?: string | null
      },
    ): Promise<{ outcome: WorkspaceMergeOutcome | undefined; reopened?: true }> {
      if (workspace.state !== 'open') throw new ApprovalRefused(GO_LIVE_SAID.published, 409)
      if (workspace.release) throw new ApprovalRefused(inReleaseWords(workspace.release), 409)
      const now = new Date()
      if (Number.isNaN(asked.at.getTime()) || asked.at.getTime() <= now.getTime())
        throw new ApprovalRefused(GO_LIVE_SAID.past, 400)
      if (!(await options.mayPublish(workspace, principal)))
        throw new ApprovalRefused(GO_LIVE_SAID.mayNot, 403)
      // As it is published: as the person their account makes them, not as this session is.
      const setter = principal.ci ? undefined : await requests.senderOf(principal.id)
      if (!setter) throw new ApprovalRefused(GO_LIVE_SAID.signedIn, 403)
      const approval = await requests.approvalOf(workspace)
      // Story 1122: with no approval at the time its page had, and at no other.
      const come =
        asTimed(workspace) && asked.at.getTime() !== workspace.goLive?.at.getTime()
          ? await comeToCover({ ...workspace, movedFromMain: undefined }, approval)
          : undefined
      if (come) throw new RequestRefused(GO_LIVE_SAID.cannot, 409, [`${come}.`])
      const lost = await new WorkspaceFileRepository(db).lostIn(workspace.id)
      if (lost.length > 0)
        throw new RequestRefused(
          GO_LIVE_SAID.cannot,
          409,
          lost.map((error) => error.message),
        )
      const holds = await workspaceHolds(db, workspace.id)
      if (approval?.holds && approval.holds !== holds)
        throw new RequestRefused(GO_LIVE_SAID.cannot, 409, [
          'It was changed after it was approved: open it to change, and send it again.',
        ])
      // Story 817: a draft agreed to again is agreed to as it is now.
      const accepted = approval
        ? approval.agreed
        : acceptedAgain(workspace.goLive?.accepted ?? [], asked.accept ?? [])
      for (const person of [principal, setter]) {
        const refused = await options.refusals(workspace, person, approval)
        if (refused.length > 0) throw new RequestRefused(GO_LIVE_SAID.notEvery, 403, refused)
      }
      // Story 789: what others scheduled change, before it and after.
      const others = await othersOf(workspace, asked.at)
      const { after } = others
      const before = passesOver(workspace) ? [] : others.before
      const kept = await times().answers(workspace.id)
      const clashes = await clashesBefore(workspace, before, kept)
      if (clashes.addresses.length > 0)
        throw new RequestRefused(
          GO_LIVE_SAID.cannot,
          409,
          await Promise.all(
            clashes.addresses.map(async ({ other, page }) =>
              GO_LIVE_REASONS.address(await saidTo(other, principal), page),
            ),
          ),
        )
      const ids = await conflictIds(db)
      const given = clashes.open.flatMap(({ other, conflict }) => {
        const take = asked.answers?.[ids.of(conflict)]
        return take ? [{ conflict, answer: answerTo(conflict, other, take) }] : []
      })
      const unsettled = clashes.open.filter((o) => !given.some((g) => g.conflict === o.conflict))
      if (unsettled.length > 0)
        throw new ConflictsWithScheduled(await askedOf(workspace, unsettled, principal))
      const settledWithMain = kept.filter((a) => !clashes.stale.includes(a))
      const answers = [
        ...settledWithMain.filter(
          (a) => !given.some((g) => g.answer.key === a.key && g.answer.field === a.field),
        ),
        ...given.map((g) => g.answer),
      ]
      const touches = await touchesIn(db, workspace, answers)
      if (!asked.accept?.includes(ACCEPT_SCHEDULED)) {
        const inTheWay = await clashesAfter({ workspace, touches }, after, principal)
        if (inTheWay.length > 0) throw new InTheWayError(waysWords(inTheWay), inTheWay)
      }
      const main = await mainThen(db, touches)
      const met = await options.rehearse(workspace, setter, accepted, approval)
      if (met.refusals.length > 0)
        throw new RequestRefused(GO_LIVE_SAID.notEvery, 403, met.refusals)
      if (met.blockers.length > 0) throw new RequestRefused(GO_LIVE_SAID.cannot, 409, met.blockers)
      const together = await triedAfter([{ workspace, answers }], before, setter, accepted)
      if (together) throw new RequestRefused(GO_LIVE_SAID.cannot, 409, [together])
      if (asked.rehearse) return { outcome: met.outcome }
      const agreed = await options.named(workspace, accepted)
      // Settled, it is not what was approved.
      if (approval && given.length > 0) {
        await options.reopen(principal, workspace)
        await times().answer(workspace.id, answers)
        await recheckOthers(workspace.id)
        return { outcome: met.outcome, reopened: true }
      }
      const unpacked = await options.packages.refused([workspace])
      if (unpacked) throw new RequestRefused(GO_LIVE_SAID.cannot, 409, [unpacked])
      const asker = await db.transaction(async (tx) => {
        const ended = workspace.asks && (await options.asked.still(tx, workspace.asks))
        if (ended) throw new ApprovalRefused(ended, 409)
        if (approval) {
          const request = await new WorkspaceRequestRepository(tx).locked(approval.requestId)
          if (request?.state !== 'approved') throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
        }
        const found = await times(tx).locked(workspace.id)
        const sent = await new WorkspaceRequestRepository(tx).waitingFor(workspace.id)
        const asks = await new PublishRequestRepository(tx).waitingOn(workspace.id)
        if (
          !found.open ||
          sent ||
          asks?.id !== workspace.asks?.id ||
          (await new WorkspaceReleaseRepository(tx).openFor([workspace.id])).size > 0 ||
          found.goLive?.token !== workspace.goLive?.token ||
          (await workspaceHolds(tx, workspace.id)) !== holds
        )
          throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
        const told = await options.asked.end(tx, workspace, principal, {
          at: asked.at,
          note: asked.note ?? null,
        })
        await times(tx).set(workspace.id, {
          at: asked.at,
          by: principal.id,
          holds,
          accepted: agreed,
          tried: asked.at.getTime() - now.getTime() <= TRIED_BEFORE_MS,
          main,
          until: asked.until === undefined ? workspace.until : asked.until,
        })
        await times(tx).answer(workspace.id, answers)
        const notices = new ApprovalNoticeRepository(tx)
        await notices.goLiveSettled(workspace.key)
        await notices.noLongerReady(workspace.key)
        await raise(WORKSPACE_SCHEDULED, workspace, { at: asked.at, by: principal.id }, { tx })
        return told
      })
      await options.asked.mail(asker)
      options.nudge()
      await options.audit(
        principal,
        workspace.goLive ? 'Changed its time' : 'Scheduled',
        workspace,
        `Scheduled "${workspace.name}" for ${describeTime(asked.at)}${workspace.goLive ? `, in place of ${describeTime(workspace.goLive.at)}` : ''}`,
      )
      await recheckOthers(workspace.id)
      return { outcome: met.outcome }
    },

    /** Takes its time off: open as it was, or approved and waiting where it was approved. */
    async unschedule(principal: Principal, workspace: Workspace): Promise<void> {
      const { goLive } = workspace
      if (workspace.state !== 'open') throw new ApprovalRefused(GO_LIVE_SAID.published, 409)
      if (!goLive) throw new ApprovalRefused(GO_LIVE_SAID.none, 409)
      if (workspace.release) throw new ApprovalRefused(inReleaseWords(workspace.release), 409)
      if (!(await mayTakeOff(principal, workspace)))
        throw new ApprovalRefused(GO_LIVE_SAID.mayNotTakeOff, 403)
      await db.transaction(async (tx) => {
        const found = await times(tx).locked(workspace.id)
        if (!found.open) throw new ApprovalRefused(GO_LIVE_SAID.published, 409)
        if ((await new WorkspaceReleaseRepository(tx).openFor([workspace.id])).size > 0)
          throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
        if (!(await times(tx).clear(workspace.id)))
          throw new ApprovalRefused(GO_LIVE_SAID.none, 409)
        await new ApprovalNoticeRepository(tx).goLiveSettled(workspace.key)
        await raise(WORKSPACE_UNSCHEDULED, workspace, goLive, {
          tx,
          by: normaliseUuid(principal.id),
        })
      })
      options.nudge()
      await options.audit(
        principal,
        'Unscheduled',
        workspace,
        `Took "${workspace.name}" off its time, ${describeTime(goLive.at)}`,
      )
      await recheckOthers(workspace.id)
    },

    /**
     * Story 789: looks again at every one scheduled, one having been published by hand. Nobody
     * waits for it: where a command has ended and closed its database, the timer looks instead.
     */
    recheckOthers: (release?: number): Promise<void> =>
      outside(() =>
        quietly(() => recheckOthers(undefined, release)).catch((error) =>
          log.debug('Looking again at what is scheduled stopped: {error}', { error }),
        ),
      ),

    /** Story 789: tells the schedulers of these what has just come in their way. */
    tellNow: (ids: readonly number[]): void =>
      outside(
        () =>
          void quietly(async () => {
            for (const id of ids) {
              const workspace = await workspaces.byId(id)
              if (workspace)
                await each(
                  'Checking',
                  workspace.name,
                  async () => void (await check(workspace, new Date())),
                )
            }
            // The timer looks at them soon, whatever stopped this.
          }).catch(() => {}),
      ),

    /** Story 789: refuses an approval that would give it a time before one it clashes with. */
    async inTheWayAt(workspace: Workspace, at: Date, reader: Principal): Promise<void> {
      const { after } = await othersOf(workspace, at)
      const touches = await touchesIn(db, workspace)
      const inTheWay = await clashesAfter({ workspace, touches }, after, reader)
      if (inTheWay.length > 0) throw new InTheWayError(waysWords(inTheWay), inTheWay)
    },

    /**
     * Story 789: what each scheduled one is in the way of, or waits on, as `reader` may know it: a
     * reason naming a workspace only to someone who may open it.
     */
    async reasonFor(workspace: Workspace, reader: Principal | 'operator'): Promise<string | null> {
      const { reason = null, about } = workspace.goLive ?? {}
      const other = about ? await workspaces.byKey(about.workspace) : undefined
      return about && other && (await mayOpen(db, other, reader)) ? about.reason : reason
    },

    /** Story 789: whether what is in its way is settled with another scheduled one, on its screen. */
    async unsettled(workspace: Workspace): Promise<boolean> {
      const { goLive } = workspace
      if (goLive?.state !== 'scheduled' || !goLive.reason) return false
      const answers = await times().answers(workspace.id)
      const { before } = await othersOf(workspace, goLive.at, goLive.setAt)
      const { open, stale } = await clashesBefore(workspace, before, answers)
      return open.length > 0 || stale.length > 0
    },

    /** Checks one now, however lately it was: as it is scheduled on its approval. */
    async checkNow(workspaceId: number): Promise<void> {
      const workspace = await workspaces.byId(workspaceId)
      if (workspace) await check(workspace, new Date())
    },

    /** The timer's run: publishes what is due, in the order it was scheduled, then checks the rest. */
    run(now = new Date()): Promise<GoLiveRun> {
      running ??= quietly(() => runOnce(now)).finally(() => {
        running = undefined
      })
      return running
    },
  }
}

export type WorkspaceGoLiveService = ReturnType<typeof createWorkspaceGoLive>
