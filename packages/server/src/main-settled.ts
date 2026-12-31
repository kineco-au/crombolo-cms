/**
 * Stories 1121 and 1122: each person's drafts in Main moved into a workspace of their own, each time
 * a page had made into a scheduled change, and Main left with what is live. docs/workspaces.md,
 * "Drafts moved at the upgrade".
 */
import {
  asMainWriter,
  type Db,
  DocumentRepository,
  draftIn,
  draftOfMain,
  draftOver,
  draftSavedIn,
  type ItemWithDraft,
  itemsEdited,
  itemsTimed,
  recordFiles,
  settledOnLive,
  type TimedItem,
  type Workspace,
  WorkspaceRepository,
  workedIn,
  workspacesOver,
} from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import { logger } from './logging.ts'
import {
  over,
  ownerOf,
  readingNow,
  type SettleOptions,
  servedNow,
  workspaceFor,
} from './main-settling.ts'
import {
  changesAhead,
  draftLeft,
  makeChanges,
  type TimeOff,
  takeWorkspaceTimesOff,
  workspaceTimes,
} from './times-settled.ts'
import { olderServers } from './upgrade-holding.ts'

const log = logger('Upgrade')

export interface SettledMain {
  /** The drafts moved into a workspace. */
  moved: number
  /** Those that said only what is live: Main was settled, and no workspace needed. */
  same: number
  /** The keys of the workspaces they went into. */
  workspaces: string[]
  /** The changes made for the times pages had, by key. */
  scheduled: string[]
  /** The times no change was made for: those in workspaces, and of what could not go live. */
  timesOff: TimeOff[]
  /** Those left as they were, each with why. */
  left: Array<{ key: string; name: string; reason: string }>
}

export interface MainAhead {
  /** The drafts Main holds that would move, and into how many workspaces. */
  drafts: number
  workspaces: number
  /** How many scheduled changes the times in Main become. */
  scheduled: number
  /** The times in workspaces that would be taken off. */
  timesOff: TimeOff[]
}

/** The items with a draft in Main, or a time, each once. */
async function itemsToSettle(db: Db): Promise<Array<ItemWithDraft & Partial<TimedItem>>> {
  const timed = await itemsTimed(db)
  const seen = new Set(timed.map((item) => item.nodeId))
  return [...timed, ...(await itemsEdited(db)).filter((item) => !seen.has(item.nodeId))]
}

/** What `settleMain` would do. Writes nothing. */
export async function draftsToMove(db: Db): Promise<MainAhead> {
  const owners = new Set<string>()
  const out = { drafts: 0, scheduled: 0 }
  for (const item of await itemsToSettle(db)) {
    const draft = await draftOfMain(db, item)
    const timed = item.times ? (item as TimedItem) : undefined
    const repo = new DocumentRepository(db, { ...(await readingNow(db)), kind: item.kind })
    const served = timed ? ((await repo.eventMarkers(item.key))?.served ?? []) : []
    const steps = timed ? changesAhead(timed, served, draft) : []
    out.scheduled += steps.length
    if (!draft || !draftLeft(draft, steps).differs) continue
    out.drafts += 1
    const owner = await ownerOf(db, draft)
    owners.add(owner.left === undefined ? owner.key : '')
  }
  return { ...out, workspaces: owners.size, timesOff: await workspaceTimes(db) }
}

interface SettledItem {
  workspace?: Workspace
  changes: Workspace[]
  off: TimeOff[]
}

/** One item, whole or not at all: looked at again under the content lock. */
async function settleOne(
  db: Db,
  options: SettleOptions,
  item: ItemWithDraft,
): Promise<SettledItem | undefined> {
  const reading = await readingNow(db)
  const repo = new DocumentRepository(db, { ...reading, kind: item.kind })
  return asMainWriter({ goesAhead: true, silent: true, since: new Date() }, () =>
    repo.atomically(async (main, tx) => {
      const [timed] = await itemsTimed(tx, { node: item.nodeId })
      const draft = await draftOfMain(tx, item)
      if (!draft && !timed) return undefined
      const saved = await main.byKey(item.key).then((one) => one && draftOver(one))
      const others = []
      let event = 0
      if (draft) {
        const live = await servedNow(main, draft.key)
        for (const id of await workspacesOver(tx, draft.nodeId))
          others.push(await over(tx, reading, draft, id))
        event = await settledOnLive(tx, draft, options.config.nodeId)
        if ((await servedNow(main, draft.key)) !== live)
          throw new Error('What is live would have changed.')
        const now = await main.byKey(draft.key)
        if (now) await recordFiles(tx, item.kind, draft.nodeId, now)
        if (await draftOfMain(tx, item)) throw new Error('Main would still hold a draft.')
      }
      const made = timed && (await makeChanges(tx, options, main, timed, draft))
      const whole = !made?.took(null)
      const rest = draft && (whole ? draft : draftIn(draft, (id) => !made?.took(id)))
      let workspace: Workspace | undefined
      if (rest?.differs) {
        const owner = await ownerOf(tx, rest)
        workspace = await workspaceFor(tx, options, rest, owner)
        const there = main.inWorkspace(workspace.id)
        await there.begin(rest.key)
        await draftSavedIn(tx, rest, workspace.id)
        await workedIn(tx, workspace.id)
        const kept = await there.byKey(rest.key)
        if (whole && (!kept || draftOver(kept) !== saved))
          throw new Error('The draft would have changed.')
        if (owner.left !== undefined && workspace.movedFromMain)
          await new WorkspaceRepository(tx).movedFrom(workspace.id, {
            ...workspace.movedFromMain,
            whose: { ...workspace.movedFromMain.whose, [rest.key]: owner.left },
          })
      }
      for (const onto of others) await onto(event)
      options.beforeCommit?.(item.key)
      return {
        ...(workspace ? { workspace } : {}),
        changes: made?.changes ?? [],
        off: made?.off ?? [],
      }
    }),
  )
}

/**
 * Moves each draft in Main into a workspace of whoever saved it last, and makes each time a page or
 * a Library item has a scheduled change. An item is moved whole or not at all, so it is run again
 * after a stop, and by several servers at once, and moves each once.
 */
export async function settleMain(db: Db, options: SettleOptions): Promise<SettledMain> {
  const out: SettledMain = {
    moved: 0,
    same: 0,
    workspaces: [],
    scheduled: [],
    timesOff: await takeWorkspaceTimesOff(db, options),
    left: [],
  }
  const into = new Set<string>()
  for (const item of await itemsToSettle(db)) {
    if (options.stopped?.()) break
    if (!item.times && !(await draftOfMain(db, item))) continue
    try {
      const done = await settleOne(db, options, item)
      if (!done) continue
      out.scheduled.push(...done.changes.map((change) => change.key))
      out.timesOff.push(...done.off)
      if (done.workspace) {
        out.moved += 1
        into.add(done.workspace.key)
      } else if (done.changes.length + done.off.length === 0) out.same += 1
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error)
      out.left.push({ key: item.key, name: item.name, reason })
    }
  }
  out.workspaces = [...into]
  if (out.moved > 0)
    log.info('{moved} drafts in Main moved into {workspaces} workspaces', {
      moved: out.moved,
      workspaces: into.size,
    })
  if (out.scheduled.length > 0)
    log.info('{scheduled} times pages had made into scheduled changes', {
      scheduled: out.scheduled.length,
    })
  return out
}

/**
 * `settleMain` for a running server's timer: answers true once there is nothing more to do, and
 * waits while an older server could still save a draft or a time in Main. An item left is tried
 * again, and said again only as the reason changes.
 */
export function mainSettler(db: Db, config: CromboloConfig) {
  let before = ''
  return async (stopped?: () => boolean): Promise<boolean> => {
    if ((await olderServers(db)).length > 0) return false
    const { moved, same, left, scheduled, timesOff } = await settleMain(db, { config, stopped })
    const now = JSON.stringify(left)
    if (left.length > 0 && now !== before)
      for (const { name, reason } of left)
        log.warning('What {name} has in Main could not be moved: {reason}', { name, reason })
    before = now
    return moved + same + left.length + scheduled.length + timesOff.length === 0
  }
}
