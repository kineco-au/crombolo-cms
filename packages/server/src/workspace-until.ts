/**
 * Story 1117: the time a workspace's pages come down again: whether it may be given, and the second
 * change, made once as the first is published, which takes down what that put up. Its time, its
 * rights and its publish are then any scheduled change's. docs/workspaces.md, "Until a time".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { inReleaseWords, type MergePlan, putUpBy, takingDown } from '@crombolo/content'
import { normaliseUuid } from '@crombolo/core'
import {
  type Db,
  Locks,
  type PutUp,
  UserRepository,
  WORKSPACE_SCHEDULED,
  type Workspace,
  WorkspaceGoLiveRepository,
  WorkspaceRepository,
  WorkspaceRequestRepository,
  type WorkspaceUntil,
  WorkspaceUntilRepository,
  workspaceHolds,
} from '@crombolo/data'
import { ApprovalRefused, describeTime } from './approvals.ts'
import type { OneStep } from './change-only.ts'
import { logger } from './logging.ts'
import { GO_LIVE_SAID, type GoLiveTold } from './workspace-go-live.ts'
import { RequestRefused } from './workspace-requests.ts'

export const UNTIL_SAID = {
  past: 'Pick a time to unpublish in the future.',
  before: 'Pick a time to unpublish after the time to publish.',
  nothing: 'It puts no page up, so there is nothing to unpublish.',
  approval: 'A time to unpublish needs a new approval: open it to change, and send it again.',
  earlier:
    'An earlier time to unpublish needs a new approval: open it to change, and send it again.',
  upgraded: (name: string) =>
    `Crombolo was being upgraded as "${name}" was published, so unpublish its pages yourself`,
} as const

/** What the change that takes a workspace's pages down is called. Pure. */
export const untilName = (name: string): string => `${name}, until`

export interface UntilOptions {
  db: Db
  preview(workspace: Workspace): Promise<MergePlan>
  /** What of taking these down this person may not do. */
  refusals(workspace: Workspace, principal: Principal, down: MergePlan): Promise<string[]>
  /** Whether a workflow covers taking these down that did not approve the workspace. */
  covered(workspace: Workspace, down: MergePlan): Promise<string | undefined>
  /** Whoever a time is set by, as their account makes them. */
  senderOf(key: string): Promise<Principal | undefined>
  inOneStep(
    step: OneStep,
    work: (workspace: Workspace) => Promise<unknown>,
    within: Db,
  ): Promise<{ change?: Workspace }>
  /** Takes pages down in a workspace, as *Unpublish* does there. */
  takeDown(
    tx: Db,
    workspace: Workspace,
    pages: readonly PutUp[],
    by: { id: string; name: string },
  ): Promise<void>
  audit(by: { id: string; name: string }, workspace: Workspace, detail: string): Promise<void>
  tell(told: GoLiveTold): Promise<void>
  nudge(): void
}

export function createWorkspaceUntil(options: UntilOptions) {
  const { db } = options
  const log = logger('go-live')

  const make = async (id: number): Promise<void> => {
    const told = await db.locks.withLock(Locks.ContentTree, () =>
      db.transaction(async (tx) => {
        const untils = new WorkspaceUntilRepository(tx)
        const first = await untils.locked(id)
        if (!first) return undefined
        const { at, by } = first.until
        const name = (await new UserRepository(tx).byKeys([by]))[0]?.name ?? 'Its scheduler'
        if (!first.pages) {
          await untils.clear(id)
          return { first, name }
        }
        const { pages } = first
        const { change } = await options.inOneStep(
          { name: untilName(first.name), owner: { key: by, name }, from: { source: 'job' } },
          (workspace) => options.takeDown(tx, workspace, pages, { id: by, name }),
          tx,
        )
        await untils.made(first, change && { id: change.id, key: change.key, pages })
        if (!change) return undefined
        await new WorkspaceRequestRepository(tx).approvedAs(first.id, change.id, by)
        const workspaces = new WorkspaceRepository(tx)
        // Story 1122: made of a page's times, neither asks for approval, and its owner knows of both.
        const { movedFromMain: moved, ownerKey } = (await workspaces.byId(first.id)) ?? {}
        if (moved?.what === 'times')
          await workspaces.movedFrom(change.id, { ...moved, told: ownerKey ? [ownerKey] : [], at })
        await new WorkspaceGoLiveRepository(tx).set(change.id, {
          at,
          by,
          holds: await workspaceHolds(tx, change.id),
          accepted: [],
          tried: false,
        })
        await workspaces.announceGoLive(
          change.id,
          WORKSPACE_SCHEDULED,
          { at: at.toISOString() },
          by,
        )
        return { change, first, name }
      }),
    )
    if (!told) return
    const { first, name } = told
    const { at, by } = first.until
    if ('change' in told && told.change)
      await options.audit(
        { id: by, name },
        told.change,
        `Scheduled "${told.change.name}" for ${describeTime(at)}, as "${first.name}" was published`,
      )
    else
      await options.tell({
        kind: 'cannot-publish',
        workspace: { key: first.key, name: untilName(first.name) },
        at,
        reason: UNTIL_SAID.upgraded(first.name),
        to: { key: by, name },
      })
    options.nudge()
  }

  const takeAgain = (id: number): Promise<void> =>
    db.locks.withLock(Locks.ContentTree, () =>
      db.transaction(async (tx) => {
        const workspace = await new WorkspaceRepository(tx).byId(id)
        const [back] = await new WorkspaceUntilRepository(tx).madeAgain(id)
        if (!workspace || !back) return
        const by = workspace.ownerKey
        const name = (await new UserRepository(tx).byKeys([by]))[0]?.name ?? 'Its scheduler'
        await options.takeDown(tx, workspace, back.pages, { id: by, name })
      }),
    )

  return {
    /**
     * The time a publish, a schedule or a send goes with: `undefined` leaves it as it is, null
     * takes it off. Refused where it is not one it could be published with.
     */
    async asked(
      workspace: Workspace,
      principal: Principal,
      until: Date | null | undefined,
      /**
       * `past`: the workflows covering it are asked with it, or gone past. `asking`: set by someone
       * who may not publish it, so neither they nor their rights are asked of.
       */
      {
        at,
        past = false,
        asking = false,
      }: { at?: Date | null | undefined; past?: boolean; asking?: boolean } = {},
    ): Promise<WorkspaceUntil | null | undefined> {
      if (until === null) return null
      // Story 1138: whoever publishes one asked for gives its time as theirs.
      const kept = workspace.asks ? undefined : workspace.until
      const when = until ?? kept?.at
      if (!when) return undefined
      if (when.getTime() <= Date.now()) throw new ApprovalRefused(UNTIL_SAID.past, 400)
      if (at && when.getTime() <= at.getTime()) throw new ApprovalRefused(UNTIL_SAID.before, 400)
      if (!until || kept?.at.getTime() === until.getTime()) return undefined
      if (workspace.release) throw new ApprovalRefused(inReleaseWords(workspace.release), 409)
      if (principal.ci || !(await options.senderOf(principal.id)))
        throw new ApprovalRefused(GO_LIVE_SAID.signedIn, 403)
      const plan = await options.preview(workspace)
      const pages = putUpBy(plan)
      if (pages.length === 0) throw new ApprovalRefused(UNTIL_SAID.nothing, 409)
      if (asking) return { at: until, by: normaliseUuid(principal.id) }
      const down = takingDown(plan, pages)
      // Approved until then, it may stay up for longer.
      const later = workspace.approvedAt && kept && until.getTime() > kept.at.getTime()
      const covered = later || past ? undefined : await options.covered(workspace, down)
      if (covered)
        throw new ApprovalRefused(
          !workspace.approvedAt ? covered : kept ? UNTIL_SAID.earlier : UNTIL_SAID.approval,
          409,
        )
      const refused = await options.refusals(workspace, principal, down)
      if (refused.length > 0) throw new RequestRefused(GO_LIVE_SAID.notEvery, 403, refused)
      return { at: until, by: normaliseUuid(principal.id) }
    },

    /**
     * Makes the second change of each published without one, by whichever server comes first, and
     * gives each made what was deleted for good and is back.
     */
    async makeDue(): Promise<void> {
      for (const { id } of await new WorkspaceUntilRepository(db).madeAgain())
        try {
          await takeAgain(id)
        } catch (error) {
          log.error('What came back was not put in change {id}, which takes it down', { id, error })
        }
      for (const id of await new WorkspaceUntilRepository(db).toMake())
        try {
          await make(id)
        } catch (error) {
          log.error('The change that takes down what workspace {id} put up was not made', {
            id,
            error,
          })
        }
    },

    /** The pages a change passes over: those it was to take down that are gone, or down already. */
    async passedOver(workspace: Workspace): Promise<string[]> {
      const down = workspace.changeOnly ? workspace.takesDown : undefined
      if (!down) return []
      if (down.over) return down.over
      const left = new Set((await options.preview(workspace)).pages.map((p) => p.page.key))
      return down.pages.filter((p) => !left.has(p.key)).map((p) => p.name)
    },
  }
}

export type WorkspaceUntilService = ReturnType<typeof createWorkspaceUntil>
