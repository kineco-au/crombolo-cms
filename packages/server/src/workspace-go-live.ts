/**
 * A workspace scheduled (story 788): given a time by someone who may publish it, checked while it
 * waits, and published whole at that time as whoever set it, on the rights they have then. One
 * server claims it; it is published in one transaction with its time, so a restart neither
 * publishes twice nor loses it. docs/workspaces.md, "Scheduled".
 */
import type { Principal } from '@crombolo/api-management/domain'
import type { WorkspaceMergeOutcome } from '@crombolo/content'
import { normaliseUuid, type SchemaWorkflow } from '@crombolo/core'
import {
  ApprovalNoticeRepository,
  ContentBusyError,
  type Db,
  type GoLiveEvent,
  readWorkflows,
  standIn,
  UserRepository,
  WORKSPACE_CANNOT_PUBLISH,
  WORKSPACE_NOT_PUBLISHED,
  WORKSPACE_SCHEDULED,
  WORKSPACE_UNSCHEDULED,
  type Workspace,
  type WorkspaceGoLive,
  WorkspaceGoLiveRepository,
  WorkspaceRepository,
  WorkspaceRequestRepository,
  WriteRejectedError,
  workflowIdentity,
  workspaceHolds,
} from '@crombolo/data'
import { ApprovalRefused, describeTime } from './approvals.ts'
import { logger } from './logging.ts'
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

/** The workflows changed between the check and the merge: looked at again on the next run. */
const AGAIN = 'the workflows changed'

const workflowsNow = async (db: Db): Promise<string> => JSON.stringify(await readWorkflows(db))

/** What a merge met. */
interface Met {
  refusals: string[]
  blockers: string[]
  outcome?: WorkspaceMergeOutcome
}

export interface GoLiveOptions {
  db: Db
  requests: Pick<WorkspaceRequests, 'approvalOf' | 'senderOf' | 'finishLeft'>
  /** Whether this person may publish it at all: works in it, or is an administrator. */
  mayPublish(workspace: Workspace, principal: Principal): boolean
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
  /** Tries all of it out, and writes nothing. */
  rehearse(
    workspace: Workspace,
    principal: Principal,
    accepted: readonly string[],
    approval: ScheduledApproval | undefined,
  ): Promise<Met>
  /** Publishes one no workflow covers, as this person. */
  merge(
    workspace: Workspace,
    principal: Principal,
    run: {
      accepted: readonly string[]
      scheduled: { at: Date; said: string }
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
}

export interface GoLiveTold {
  kind: 'cannot-publish' | 'not-published'
  workspace: { key: string; name: string }
  at: Date
  reason: string
  to: { key: string; name: string }
}

/** What a run of the timer did, by workspace key. */
export interface GoLiveRun {
  published: string[]
  failed: Array<{ key: string; reason: string }>
  checked: Array<{ key: string; reason: string | null }>
}

/** Nothing wrong with the workspace: the site was too busy, so it is asked again. */
const busy = (error: unknown) =>
  error instanceof ContentBusyError || error instanceof WriteRejectedError

export function createWorkspaceGoLive(options: GoLiveOptions) {
  const { db, requests } = options
  const times = (tx: Db = db) => new WorkspaceGoLiveRepository(tx)
  const workspaces = new WorkspaceRepository(db)
  const log = logger('go-live')

  const nameOf = async (key: string): Promise<string> =>
    (await new UserRepository(db).byKeys([key]))[0]?.name ?? 'Its scheduler'

  /** The workflows covering it now that did not approve it, as a reason. */
  const comeToCover = async (
    workspace: Workspace,
    approval: ScheduledApproval | undefined,
  ): Promise<string | undefined> => {
    const approvedIt = new Set(approval?.approvedBy.map((w) => workflowIdentity(w.workflow)))
    const come = (await options.covering(workspace)).filter(
      (w) => !approvedIt.has(workflowIdentity(w)),
    )
    return come.length > 0
      ? GO_LIVE_REASONS.covered(listedShort(come.map((w) => w.name)))
      : undefined
  }

  /** Why it can't be published as this person now, or null; `whole` tries all of it out too. */
  const wrongWith = async (
    workspace: Workspace,
    goLive: WorkspaceGoLive,
    whole: boolean,
  ): Promise<{ reason: string | null; setter?: Principal; approval?: ScheduledApproval }> => {
    const name = await nameOf(goLive.by)
    const setter = await requests.senderOf(goLive.by)
    if (!setter) return { reason: GO_LIVE_REASONS.signIn(name) }
    if (!options.mayPublish(workspace, setter)) return { reason: GO_LIVE_REASONS.rights(name) }
    const approval = await requests.approvalOf(workspace)
    const refused = await options.refusals(workspace, setter, approval)
    if (refused[0]) return { reason: saidOf(name, refused[0]) }
    const come = await comeToCover(workspace, approval)
    if (come) return { reason: come }
    const changed = await options.changedInMain(workspace)
    if (changed.length > 0) return { reason: GO_LIVE_REASONS.main(changed) }
    const holds = await workspaceHolds(db, workspace.id)
    if (approval?.holds && approval.holds !== holds)
      return { reason: GO_LIVE_REASONS.changedApproved }
    if (goLive.holds !== holds) return { reason: GO_LIVE_REASONS.changed }
    const accepted = approval ? approval.accepted : goLive.accepted
    const blocker = (await options.inItsWay(workspace, accepted))[0]
    if (blocker) return { reason: asReason(blocker) }
    if (whole) {
      const met = await options.rehearse(workspace, setter, accepted, approval)
      if (met.refusals[0]) return { reason: saidOf(name, met.refusals[0]) }
      if (met.blockers[0]) return { reason: asReason(met.blockers[0]) }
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
  ) => {
    await options.tell({
      kind,
      workspace: { key: workspace.key, name: workspace.name },
      at: goLive.at,
      reason,
      to: { key: goLive.by, name: await nameOf(goLive.by) },
    })
    options.nudge()
  }

  /** Looks at one that waits, and says what it found; its scheduler hears of each new reason once. */
  const check = async (workspace: Workspace, now: Date): Promise<string | null> => {
    const goLive = workspace.goLive
    if (goLive?.state !== 'scheduled') return null
    await db.transaction((tx) => standIn(tx, workspace.id))
    const near = goLive.at.getTime() - now.getTime() <= TRIED_BEFORE_MS
    const whole = near && goLive.trial !== 'passed'
    const { reason } = await wrongWith(workspace, goLive, whole)
    const trial = !whole ? undefined : reason === null ? 'passed' : 'failed'
    const news = await db.transaction(async (tx) => {
      const fresh = await times(tx).found(workspace.id, goLive.token, reason, trial)
      if (fresh && reason) await raise(WORKSPACE_CANNOT_PUBLISH, workspace, goLive, { reason, tx })
      return fresh
    })
    if (news && reason) await tell('cannot-publish', workspace, goLive, reason)
    if (reason === null && goLive.told)
      await new ApprovalNoticeRepository(db).goLiveSettled(workspace.key)
    return reason
  }

  const notPublished = async (
    workspace: Workspace,
    goLive: WorkspaceGoLive,
    claim: string,
    reason: string,
  ): Promise<boolean> => {
    const failed = await db.transaction(async (tx) => {
      if (!(await times(tx).failed(workspace.id, claim, reason))) return false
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
    await tell('not-published', workspace, goLive, reason)
    return true
  }

  /** Publishes one that is due, or says why not; undefined where another server has it. */
  const publish = async (
    workspace: Workspace,
    now: Date,
  ): Promise<{ published: true } | { reason: string } | undefined> => {
    const goLive = workspace.goLive
    if (goLive?.state !== 'scheduled') return undefined
    const claim = await times().claim(
      workspace.id,
      goLive.token,
      new Date(Date.now() - CLAIM_STALE_MS),
    )
    if (!claim) return undefined
    const failed = async (reason: string) =>
      (await notPublished(workspace, goLive, claim, reason)) ? { reason } : undefined
    try {
      if (now.getTime() - goLive.at.getTime() > LATE_AT_MOST_MS)
        return await failed(GO_LIVE_REASONS.siteDown)
      const workflows = await workflowsNow(db)
      const { reason, setter, approval } = await wrongWith(workspace, goLive, true)
      if (reason !== null || !setter) return await failed(reason ?? GO_LIVE_REASONS.failed)
      const late = lateBy(goLive.at, now)
      const scheduled = {
        at: goLive.at,
        said: `scheduled for ${describeTime(goLive.at)}${late ? `, ${late}` : ''}`,
      }
      const run = {
        scheduled,
        still: async (tx: Db) => {
          if (!(await times(tx).claimed(workspace.id, claim))) return GO_LIVE_REASONS.failed
          if ((await workspaceHolds(tx, workspace.id)) !== goLive.holds)
            return GO_LIVE_REASONS.changed
          return (await workflowsNow(tx)) === workflows ? undefined : AGAIN
        },
        closing: (tx: Db) => times(tx).published(workspace.id, claim),
      }
      const merged = approval
        ? await approval.merge(setter, run)
        : await options.merge(workspace, setter, { accepted: goLive.accepted, ...run })
      if (!merged.ok) {
        if (merged.blockers.includes(AGAIN)) {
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
      await times().settled(workspace.id)
      return { published: true }
    } catch (error) {
      // Published, and only what follows failed: the next run finishes that.
      if ((await workspaces.byId(workspace.id))?.state === 'merged') {
        log.error('What follows publishing "{name}" failed', { name: workspace.name, error })
        return { published: true }
      }
      if (busy(error)) {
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
    const run: GoLiveRun = { published: [], failed: [], checked: [] }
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
    for (const request of await new WorkspaceRequestRepository(db).approved())
      await each('Checking', request.key, () =>
        db.transaction((tx) => standIn(tx, request.workspaceId)),
      )
    for (const id of await times().scheduled(now)) {
      const workspace = await workspaces.byId(id)
      if (!workspace) continue
      await each('Publishing', workspace.name, async () => {
        const done = await publish(workspace, now)
        if (done && 'published' in done) run.published.push(workspace.key)
        else if (done) run.failed.push({ key: workspace.key, reason: done.reason })
      })
    }
    for (const id of await times().scheduled()) {
      const workspace = await workspaces.byId(id)
      if (!workspace?.goLive || workspace.goLive.at.getTime() <= now.getTime()) continue
      const { token } = workspace.goLive
      await each('Checking', workspace.name, async () => {
        const before = new Date(now.getTime() - CHECK_EVERY_MS)
        if (!(await times().takeCheck(id, token, before))) return
        run.checked.push({ key: workspace.key, reason: await check(workspace, now) })
      })
    }
    return run
  }

  /** Whether this person may take its time off: an administrator, or whoever may publish it. */
  const mayTakeOff = async (principal: Principal, workspace: Workspace): Promise<boolean> =>
    principal.isAdmin ||
    (options.mayPublish(workspace, principal) &&
      (await options.rightsRefusals(workspace, principal)).length === 0)

  return {
    mayTakeOff,

    /**
     * Gives it a time, or another one, as this person, by the checks publishing it now would
     * make: anything in its way is said and nothing is scheduled. With `rehearse`, only asked.
     */
    async schedule(
      principal: Principal,
      workspace: Workspace,
      asked: { at: Date; accept?: readonly string[]; rehearse?: boolean },
    ): Promise<WorkspaceMergeOutcome | undefined> {
      if (workspace.state !== 'open') throw new ApprovalRefused(GO_LIVE_SAID.published, 409)
      const now = new Date()
      if (Number.isNaN(asked.at.getTime()) || asked.at.getTime() <= now.getTime())
        throw new ApprovalRefused(GO_LIVE_SAID.past, 400)
      if (!options.mayPublish(workspace, principal))
        throw new ApprovalRefused(GO_LIVE_SAID.mayNot, 403)
      // As it is published: as the person their account makes them, not as this session is.
      const setter = principal.ci ? undefined : await requests.senderOf(principal.id)
      if (!setter) throw new ApprovalRefused(GO_LIVE_SAID.signedIn, 403)
      const approval = await requests.approvalOf(workspace)
      const holds = await workspaceHolds(db, workspace.id)
      if (approval?.holds && approval.holds !== holds)
        throw new RequestRefused(GO_LIVE_SAID.cannot, 409, [
          'It was changed after it was approved: open it to change, and send it again.',
        ])
      const accepted = approval
        ? approval.accepted
        : [...new Set([...(workspace.goLive?.accepted ?? []), ...(asked.accept ?? [])])]
      for (const person of [principal, setter]) {
        const refused = await options.refusals(workspace, person, approval)
        if (refused.length > 0) throw new RequestRefused(GO_LIVE_SAID.notEvery, 403, refused)
      }
      const met = await options.rehearse(workspace, setter, accepted, approval)
      if (met.refusals.length > 0)
        throw new RequestRefused(GO_LIVE_SAID.notEvery, 403, met.refusals)
      if (met.blockers.length > 0) throw new RequestRefused(GO_LIVE_SAID.cannot, 409, met.blockers)
      if (asked.rehearse) return met.outcome
      await db.transaction(async (tx) => {
        if (approval) {
          const request = await new WorkspaceRequestRepository(tx).locked(approval.requestId)
          if (request?.state !== 'approved') throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
        }
        const found = await times(tx).locked(workspace.id)
        const sent = await new WorkspaceRequestRepository(tx).waitingFor(workspace.id)
        if (
          !found.open ||
          sent ||
          found.goLive?.token !== workspace.goLive?.token ||
          (await workspaceHolds(tx, workspace.id)) !== holds
        )
          throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
        await times(tx).set(workspace.id, {
          at: asked.at,
          by: principal.id,
          holds,
          accepted,
          tried: asked.at.getTime() - now.getTime() <= TRIED_BEFORE_MS,
        })
        const notices = new ApprovalNoticeRepository(tx)
        await notices.goLiveSettled(workspace.key)
        await notices.noLongerReady(workspace.key)
        await raise(WORKSPACE_SCHEDULED, workspace, { at: asked.at, by: principal.id }, { tx })
      })
      options.nudge()
      await options.audit(
        principal,
        workspace.goLive ? 'Changed its time' : 'Scheduled',
        workspace,
        `Scheduled "${workspace.name}" for ${describeTime(asked.at)}${workspace.goLive ? `, in place of ${describeTime(workspace.goLive.at)}` : ''}`,
      )
      return met.outcome
    },

    /** Takes its time off: open as it was, or approved and waiting where it was approved. */
    async unschedule(principal: Principal, workspace: Workspace): Promise<void> {
      const { goLive } = workspace
      if (workspace.state !== 'open') throw new ApprovalRefused(GO_LIVE_SAID.published, 409)
      if (!goLive) throw new ApprovalRefused(GO_LIVE_SAID.none, 409)
      if (!(await mayTakeOff(principal, workspace)))
        throw new ApprovalRefused(GO_LIVE_SAID.mayNotTakeOff, 403)
      await db.transaction(async (tx) => {
        const found = await times(tx).locked(workspace.id)
        if (!found.open) throw new ApprovalRefused(GO_LIVE_SAID.published, 409)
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
    },

    /** Checks one now, however lately it was: as it is scheduled on its approval. */
    async checkNow(workspaceId: number): Promise<void> {
      const workspace = await workspaces.byId(workspaceId)
      if (workspace) await check(workspace, new Date())
    },

    /** The timer's run: publishes what is due, in the order it was scheduled, then checks the rest. */
    run(now = new Date()): Promise<GoLiveRun> {
      running ??= runOnce(now).finally(() => {
        running = undefined
      })
      return running
    },
  }
}

export type WorkspaceGoLiveService = ReturnType<typeof createWorkspaceGoLive>
