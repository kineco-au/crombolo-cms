/**
 * Story 1122: the time a page or a Library item had of its own, made into a change scheduled for
 * it. docs/workspaces.md, "Times moved at the upgrade".
 */
import { draftAgreement } from '@crombolo/content'
import { normaliseUuid } from '@crombolo/core'
import {
  ApprovalNoticeRepository,
  type Db,
  type DocumentRepository,
  draftIn,
  draftSavedIn,
  itemsTimed,
  type MainDraft,
  NodeRepository,
  type PageTime,
  PublishBlockedError,
  type ServedLanguage,
  type TimedItem,
  takeTimesOff,
  WORKSPACE_SCHEDULED,
  type Workspace,
  WorkspaceGoLiveRepository,
  WorkspaceRepository,
  WorkspaceUntilRepository,
  workspaceHolds,
  workspacesTimed,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { describeTime } from './approvals.ts'
import { inOneStep } from './change-only.ts'
import {
  administrators,
  firstAdministrator,
  type SettleOptions,
  snapshotFor,
  whoTimed,
} from './main-settling.ts'
import { mainThen, touchesIn } from './scheduled-in-main.ts'
import { untilName } from './workspace-until.ts'

/** A time taken off with no change made for it. */
export interface TimeOff {
  /** The item, and the workspace it was in. */
  key: string
  name: string
  workspace?: { key: string; name: string }
  does: 'publish' | 'unpublish'
  at: Date
}

interface Publishes {
  does: 'publish'
  at: Date
  /** What it holds of the draft over what is live. */
  part: MainDraft | undefined
  /** The languages it brings back: null for the whole of an item that has none; undefined for none. */
  back: string[] | null | undefined
  until: Date | undefined
  cultures: string[] | null
}

interface TakesDown {
  does: 'unpublish'
  at: Date
  cultures: string[] | null
  /** The one that publishes before it, whose name it is given. */
  after: Publishes | undefined
}

/** Whether a language, null being what they all share, is of a time's. Pure. */
const ofTime =
  (cultures: readonly string[] | null, draft: MainDraft) =>
  (languageId: number | null): boolean =>
    cultures === null ||
    languageId === null ||
    draft.names.some((n) => n.languageId === languageId && cultures.includes(n.iso))

/** The changes an item's times become, soonest first: what would change nothing is left out. Pure. */
export function changesOf(
  times: readonly PageTime[],
  served: readonly ServedLanguage[],
  draft: MainDraft | undefined,
): Array<Publishes | TakesDown> {
  const varies = served.some((s) => s.culture !== null)
  const out: Array<Publishes | TakesDown> = []
  for (const time of times) {
    const cultures = varies ? time.cultures : null
    const own = served.filter((s) => !cultures || (s.culture && cultures.includes(s.culture)))
    const named = (some: readonly ServedLanguage[]) =>
      varies ? some.flatMap((s) => s.culture ?? []) : null
    const down = own.filter((s) => s.eventId === null)
    const up = own.filter((s) => s.eventId !== null)
    let first: Publishes | undefined
    if (time.publish) {
      const part = draft && draftIn(draft, ofTime(cultures, draft))
      const until =
        down.length > 0 && time.unpublish && time.unpublish > time.publish
          ? time.unpublish
          : undefined
      const publishes: Publishes = {
        does: 'publish',
        at: time.publish,
        part: part?.differs ? part : undefined,
        back: down.length > 0 ? named(down) : undefined,
        until,
        cultures,
      }
      if (publishes.part || down.length > 0) {
        out.push(publishes)
        if (time.unpublish && time.unpublish > time.publish) first = publishes
      }
    }
    if (time.unpublish && up.length > 0)
      out.push({
        does: 'unpublish',
        at: time.unpublish,
        cultures: up.length === served.length ? null : named(up),
        after: first,
      })
  }
  return out.sort((a, b) => a.at.getTime() - b.at.getTime())
}

/** Whoever a change is for, and its owner: an administrator where they have left. */
async function forWhom(tx: Db, item: TimedItem, time: PageTime | undefined) {
  const admin = await firstAdministrator(tx)
  const by = (await whoTimed(tx, item, time?.changeKey ?? null)) ?? { ...admin, left: false }
  return { by, owner: by.left ? admin : by }
}

/** Makes one change and gives it its time, as scheduling it would, asking nothing. */
async function make(
  tx: Db,
  options: SettleOptions,
  main: DocumentRepository,
  item: TimedItem,
  step: Publishes | TakesDown,
  whose: Awaited<ReturnType<typeof forWhom>>,
  first: Workspace | undefined,
): Promise<Workspace | undefined> {
  const { by, owner } = whose
  const { change } = await inOneStep(
    { db: tx, snapshot: snapshotFor(options) },
    {
      name: step.does === 'unpublish' && step.after ? untilName(item.name) : item.name,
      owner,
      from: { source: 'job' },
    },
    async ({ id }) => {
      const there = main.inWorkspace(id)
      if (step.does === 'unpublish') return there.unpublish(item.key, step.cultures)
      if (step.part) {
        await there.begin(item.key)
        await draftSavedIn(tx, step.part, id)
      }
      if (step.back !== undefined)
        await there.bringBack(item.key, step.back, { beneathUnpublished: true })
    },
  )
  if (!change) return undefined
  const workspaces = new WorkspaceRepository(tx)
  await workspaces.movedFrom(change.id, {
    what: 'times',
    who: by.left ? null : by.key,
    whose: {},
    told: [],
    at: step.at,
  })
  if (first && step.does === 'unpublish')
    await new WorkspaceUntilRepository(tx).takesDown(first, {
      id: change.id,
      pages: [{ key: item.key, name: item.name, cultures: step.cultures }],
    })
  const made = (await workspaces.byId(change.id)) as Workspace
  const head = (await main.eventMarkers(item.key))?.head ?? null
  await new WorkspaceGoLiveRepository(tx).set(change.id, {
    at: step.at,
    by: by.key,
    holds: await workspaceHolds(tx, change.id),
    // What is saved of a page that is down stays in Main, and its time was to publish it.
    accepted: step.does === 'publish' ? [draftAgreement(item.key, head)] : [],
    tried: false,
    ...(made.takesDown ? {} : { main: await mainThen(tx, await touchesIn(tx, made, [])) }),
    ...(step.does === 'publish' && step.until ? { until: { at: step.until, by: by.key } } : {}),
  })
  await workspaces.announceGoLive(
    change.id,
    WORKSPACE_SCHEDULED,
    { at: step.at.toISOString() },
    by.key,
  )
  await recordAudit(tx, {
    category: 'content',
    action: 'Scheduled',
    source: 'job',
    userKey: by.key,
    userName: by.name,
    entityType: 'Workspace',
    entityKey: change.key,
    entityName: change.name,
    detail: `Scheduled "${change.name}" for ${describeTime(step.at)}, the time "${item.name}" had of its own`,
  })
  return workspaces.byId(change.id)
}

export interface TimesMade {
  changes: Workspace[]
  off: TimeOff[]
  /** Whether a language's part of the draft, null being what they all share, went with a change. */
  took(languageId: number | null): boolean
}

/** Makes the changes of one item's times, its draft in Main having been settled. */
export async function makeChanges(
  tx: Db,
  options: SettleOptions,
  main: DocumentRepository,
  item: TimedItem,
  draft: MainDraft | undefined,
): Promise<TimesMade> {
  await takeTimesOff(tx, item.nodeId)
  const served = (await main.eventMarkers(item.key))?.served ?? []
  const changes: Workspace[] = []
  const off: TimeOff[] = []
  const taken: Array<(languageId: number | null) => boolean> = []
  const whose = await forWhom(tx, item, item.times[0])
  if (item.trashed) off.push(...timesIn(item))
  const made = new Map<Publishes, Workspace>()
  for (const step of item.trashed ? [] : changesOf(item.times, served, draft))
    try {
      const first = step.does === 'unpublish' && step.after ? made.get(step.after) : undefined
      const change = await make(tx, options, main, item, step, whose, first)
      if (!change) continue
      changes.push(change)
      if (step.does === 'publish') {
        made.set(step, change)
        if (step.part && draft) taken.push(ofTime(step.cultures, draft))
      }
    } catch (error) {
      // What the page lacks to go live: it would have been refused at its time too.
      if (!(error instanceof PublishBlockedError)) throw error
      off.push({ key: item.key, name: item.name, does: step.does, at: step.at })
    }
  if (off.length > 0)
    await tellOff(tx, off, whose.by.left ? [] : [whose.by.key], {
      kind: item.kind === 'document' ? 'page' : 'item',
      key: item.key,
      name: item.name,
    })
  return { changes, off, took: (id) => taken.some((takes) => takes(id)) }
}

const timesIn = (item: Pick<TimedItem, 'key' | 'name' | 'times'>): TimeOff[] =>
  item.times.flatMap(({ publish, unpublish }) => [
    ...(publish ? [{ key: item.key, name: item.name, does: 'publish' as const, at: publish }] : []),
    ...(unpublish
      ? [{ key: item.key, name: item.name, does: 'unpublish' as const, at: unpublish }]
      : []),
  ])

/** What someone is told of a time taken off, before the time itself. Pure. */
export const timeOffSaid = ({ name, does }: Pick<TimeOff, 'name' | 'does'>): string =>
  `“${name}” was to ${does === 'publish' ? 'go live' : 'come down'} on`

/** Tells these people, or every administrator where there are none, of each time taken off. */
async function tellOff(
  tx: Db,
  off: readonly TimeOff[],
  people: readonly string[],
  subject: { kind: 'workspace' | 'page' | 'item'; key: string; name: string },
): Promise<void> {
  const admins = await administrators(tx)
  const to = people.length > 0 ? people : admins.map((admin) => admin.key)
  const by = admins[0]
  if (!by) return
  for (const time of off)
    await new ApprovalNoticeRepository(tx).tell(to, {
      kind: 'time-removed',
      subject,
      workflows: [],
      reason: timeOffSaid(time),
      by,
      goLiveAt: time.at,
    })
}

/** The times the pages of an open workspace hold, those of a change staged in it included. */
async function timesHeld(db: Db, workspace: Workspace): Promise<TimeOff[]> {
  const own = (await itemsTimed(db, { workspace: workspace.id })).flatMap(timesIn)
  const staged = (workspace.stagedChanges ?? []).flatMap((change) => change.schedules ?? [])
  const names = new Map(
    (
      await new NodeRepository(db, { workspace: workspace.id }).byKeys(staged.map((s) => s.key))
    ).map((node) => [normaliseUuid(node.key), node.text ?? '']),
  )
  const brought = staged.flatMap(({ key, entries }) =>
    entries.flatMap((entry) =>
      (['publish', 'unpublish'] as const).flatMap((does) => {
        const at = does === 'publish' ? entry.publishTime : entry.unpublishTime
        return at
          ? [{ key, name: names.get(normaliseUuid(key)) || key, does, at: new Date(at) }]
          : []
      }),
    ),
  )
  const { key, name } = workspace
  return [...own, ...brought].map((time) => ({ ...time, workspace: { key, name } }))
}

const isTimed = (workspace: Workspace) =>
  workspace.stagedChanges?.some((change) => (change.schedules?.length ?? 0) > 0) === true

async function openTimed(db: Db): Promise<Workspace[]> {
  const workspaces = new WorkspaceRepository(db)
  const held = new Set(await workspacesTimed(db))
  return (await workspaces.all()).filter(
    (one) => one.state === 'open' && (held.has(one.id) || isTimed(one)),
  )
}

/** The times set on pages in workspaces nobody has published. Writes nothing. */
export async function workspaceTimes(db: Db): Promise<TimeOff[]> {
  const out: TimeOff[] = []
  for (const one of await openTimed(db)) out.push(...(await timesHeld(db, one)))
  return out
}

/**
 * Takes the times off the pages in open workspaces, and tells each owner once. One approved or
 * scheduled no longer is what was agreed to, so it is asked about again rather than published early.
 */
export async function takeWorkspaceTimesOff(db: Db, options: SettleOptions): Promise<TimeOff[]> {
  const out: TimeOff[] = []
  for (const { id } of await openTimed(db)) {
    if (options.stopped?.()) break
    out.push(
      ...(await db.transaction(async (tx) => {
        const workspaces = new WorkspaceRepository(tx)
        await new WorkspaceGoLiveRepository(tx).locked(id)
        const one = await workspaces.byId(id)
        if (one?.state !== 'open') return []
        const off = await timesHeld(tx, one)
        for (const item of [
          ...(await workspaces.scheduled(id)),
          ...(await itemsTimed(tx, { workspace: id })),
        ])
          await takeTimesOff(tx, item.nodeId, id)
        if (isTimed(one))
          await workspaces.setStaged(
            id,
            (one.stagedChanges ?? []).map(({ schedules: _, ...change }) => change),
            one.stagedReadOnly,
          )
        if (off.length > 0)
          await tellOff(tx, off, await activeAmong(tx, [one.ownerKey]), {
            kind: 'workspace',
            key: one.key,
            name: one.name,
          })
        return off
      })),
    )
  }
  return out
}

async function activeAmong(db: Db, keys: readonly string[]): Promise<string[]> {
  const rows = await db.q
    .selectFrom('user_account')
    .select('key')
    .where('key', 'in', [...keys])
    .where('kind', '=', 0)
    .where('is_approved', '=', db.dialect.boolValue(true) as boolean)
    .execute()
  return rows.map((row) => String(row.key))
}

/** How many scheduled changes the times waiting in Main become. Writes nothing. */
export const changesAhead = (
  item: TimedItem,
  served: readonly ServedLanguage[],
  draft: MainDraft | undefined,
) => (item.trashed ? [] : changesOf(item.times, served, draft))

/** Of a draft, what no time takes with it. Pure. */
export const draftLeft = (
  draft: MainDraft,
  steps: ReadonlyArray<Publishes | TakesDown>,
): MainDraft => {
  const taken = steps.flatMap((step) =>
    step.does === 'publish' && step.part ? [ofTime(step.cultures, draft)] : [],
  )
  return taken.length === 0 ? draft : draftIn(draft, (id) => !taken.some((takes) => takes(id)))
}
