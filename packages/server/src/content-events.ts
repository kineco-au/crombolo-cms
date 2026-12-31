/**
 * Where document operations record what they did (stories 170 and 171). Inside
 * the change's own transaction: its audit entry, and — when anyone may hear of
 * it — an outbox event holding the facts as they were. After the commit: the
 * live backoffice, and a nudge so the dispatcher sends it now rather than at
 * its next tick. The command line wires the same sink without the live part.
 */

import { CHANGE_PUBLISHED } from '@crombolo/api-management'
import { type InterceptPlace, isLivePlace } from '@crombolo/common'
import {
  type Actor,
  actorMemberKey,
  actorName,
  actorNote,
  actorUserKey,
  auditEntryFor,
  COMMAND_LINE_KEY,
  type ContentPrincipal,
  type DocumentEvent,
  type ElementEvent,
  type ElementEventSink,
  type EventSink,
  elementAuditEntryFor,
  elementWebhookFor,
  type LibraryStood,
  liveEventsFor,
  type MediaActor,
  type MediaEvent,
  type MediaEventSink,
  mediaAuditEntryFor,
  mediaWebhookFor,
  notificationFor,
  userActor,
  webhookFor,
} from '@crombolo/content'
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  type AuditEntryInput,
  AuditLog,
  asRemovedFolder,
  ChangeRepository,
  ContentEventRepository,
  type ContentKind,
  currentAuditContext,
  currentSchemaState,
  type Db,
  DocumentRepository,
  keptBelow,
  keptLimits,
  limitsBeforeBin,
  type NewContentEvent,
  NOTHING_BEFORE,
  NodeRepository,
  type NodeRow,
  orderedUnder,
  type PageMarkers,
  ReadAhead,
  ReferenceRepository,
  type RestoredKind,
  readWorkflows,
  removedWith,
} from '@crombolo/data'
import { currentInterceptPlace } from '@crombolo/render'
import type { ContentNotifier } from './content-notifications.ts'
import { LIBRARY_FOLDER } from './library-folder-change.ts'
import { neededBy, servedView } from './served-schema.ts'
import type { WebhookService } from './webhooks.ts'
import type { Told } from './without-approval.ts'

export interface ContentEventSinkOptions {
  webhooks?: Pick<WebhookService, 'factsFor'>
  notifier?: Pick<ContentNotifier, 'factsFor'>
  /** Tells an open backoffice what changed: a server's event hub; absent on the command line. */
  live?(event: ReturnType<typeof liveEventsFor>[number]): void
  /** Called after a commit that left work in the outbox. */
  nudge?(): void
  /** Story 829: told once after the writes of one commit that put something live or took it down. */
  published?(): void
  /**
   * Story 388: a person's own saves join their change, and a publish closes it and
   * raises `Crombolo.ChangePublished` naming it, for a host to pass on.
   */
  changes?: boolean
  /** Story 672: tells the approvers an administrator's publish without approval passed over. */
  tell?(tx: Db, told: Told): Promise<void>
}

const SAVES = new Set([
  'created',
  'saved',
  'createdAndPublished',
  'savedAndPublished',
  'rolledBack',
])
const PUBLISHES = new Set([
  'published',
  'createdAndPublished',
  'savedAndPublished',
  'branchPublished',
])

/**
 * Story 829: what an open back office hears as something goes live or comes down, naming nothing,
 * so it reads again what it shows of the live site.
 */
export const PUBLISHED_EVENT = {
  eventSource: 'Crombolo:Published',
  eventType: 'Changed',
  key: '00000000-0000-0000-0000-000000000000',
} as const

/** Whether a write put something live or took it down: a save alone does not. */
export const changesWhatIsLive = (event: DocumentEvent): boolean =>
  event.type === 'branchPublished'
    ? event.published.length > 0
    : PUBLISHES.has(event.type) || event.type === 'unpublished'

/** The page an event is about, for the outbox row. */
const subjectOf = (event: DocumentEvent): string | null =>
  'key' in event ? event.key : 'parentKey' in event ? event.parentKey : null

/** The cultures an event was about, when it was about some. */
const culturesOf = (event: DocumentEvent): string[] | null =>
  'cultures' in event && event.cultures ? [...event.cultures] : null

/** The site code a change came through (story 298), when it did. */
const viaOf = (actor: MediaActor): { via?: string } =>
  actor.kind !== 'member' && actor.origin.via ? { via: actor.origin.via } : {}

/**
 * Story 725: where the request that made a change was made, off the live site, so a site
 * handler it sets off intercepts what it wraps as the request would have.
 */
const placeOfWrite = (): { place?: InterceptPlace } => {
  const place = currentInterceptPlace()
  return place && !isLivePlace(place) ? { place } : {}
}

/** Who made a change, as the outbox keeps it: enough to name them and leave them out. */
export const outboxActor = (actor: MediaActor) => {
  const memberKey = actorMemberKey(actor)
  return {
    kind: actor.kind,
    name: actorName(actor),
    userKey: actorUserKey(actor),
    ...(memberKey ? { memberKey } : {}),
  }
}

/** A page's schedule as a change carries it: per language, when it goes live and comes down. */
export const scheduleEntries = (
  rows: ReadonlyArray<{ culture: string | null; action: 'Release' | 'Expire'; date: Date }>,
) => {
  const byCulture = new Map<
    string | null,
    { culture: string | null; publishTime: string | null; unpublishTime: string | null }
  >()
  for (const row of rows) {
    const entry = byCulture.get(row.culture) ?? {
      culture: row.culture,
      publishTime: null,
      unpublishTime: null,
    }
    if (row.action === 'Release') entry.publishTime = row.date.toISOString()
    else entry.unpublishTime = row.date.toISOString()
    byCulture.set(row.culture, entry)
  }
  return [...byCulture.values()]
}

/** Story 395: a person, or a tool acting for one (a sign-in exchanged with an actor, 364). */
async function madeBy(): Promise<{ by: 'person' | 'tool'; tool?: { id: string; name: string } }> {
  const actor = currentAuditContext()?.exchange?.actor
  return actor
    ? { by: 'tool', tool: { id: actor.id, name: actor.name ?? actor.id } }
    : { by: 'person' }
}

/** Story 395: the unserved changes a page needs, once a host reports what is served. */
async function needsOf(tx: Db, key: string) {
  const view = await servedView(tx)
  if (!view) return {}
  const page = await new DocumentRepository(tx).byKey(key)
  return page ? { needs: neededBy(view, page) } : {}
}

/** Story 411: what a change did, as `Change.Kind` says; a publish or a schedule says none. */
export type ChangeKind = 'unpublish' | 'move' | 'reorder' | 'delete' | 'schedule' | 'access'

/**
 * Story 594: where a page stood before the write an event tells of: as the event says, as
 * nothing for one just made, or as it stands, when what wrote it moved nothing live.
 */
const stoodBefore = async (
  docs: DocumentRepository,
  event: { type: DocumentEvent['type']; key: string; stood?: PageMarkers },
): Promise<PageMarkers> =>
  event.type === 'created' || event.type === 'createdAndPublished'
    ? NOTHING_BEFORE
    : (event.stood ?? (await docs.eventMarkers(event.key)) ?? NOTHING_BEFORE)

/** A schedule's times as the event carries them (story 417). */
type ScheduleTimes = ReturnType<typeof scheduleEntries>

/** A parent's children in order, by key. */
const childKeys = async (docs: DocumentRepository, parentKey: string | null) =>
  (await docs.children(parentKey, 0, 10_000)).items.map((n) => normaliseUuid(n.key))

/**
 * Story 411: an unpublish, move, reorder, restore or delete straight in Main, put in the
 * person's change with where the page stood; what to announce, or undefined for any other.
 */
async function placeInChange(
  tx: Db,
  changes: ChangeRepository,
  userKey: string,
  event: DocumentEvent,
): Promise<
  | { key: string | null; says: { kind: ChangeKind; page?: { key: string; name: string | null } } }
  | undefined
> {
  const docs = new DocumentRepository(tx)
  const page = (key: string) => ({ key, kind: 'document' })
  const stood = 'key' in event ? await stoodBefore(docs, event) : NOTHING_BEFORE
  switch (event.type) {
    case 'sorted': {
      if (!event.before) return undefined
      const after = (await docs.children(event.parentKey, 0, 10_000)).items.map((n) =>
        normaliseUuid(n.key),
      )
      if (after.join() === event.before.join()) return undefined
      await changes.ordered(userKey, event.parentKey, event.before, after)
      return { key: event.parentKey ?? after[0] ?? null, says: { kind: 'reorder' } }
    }
    case 'unpublished': {
      const doc = await docs.byKey(event.key)
      if (!doc) return undefined
      const at = { parentKey: doc.parentKey, published: doc.published }
      const before = { ...at, published: true }
      const down = event.cultures ?? []
      if (!(await changes.placed(userKey, page(event.key), before, at, stood, down)))
        return undefined
      return { key: event.key, says: { kind: 'unpublish' } }
    }
    case 'moved':
    case 'restored': {
      const doc = await docs.byKey(event.key)
      if (!doc) return undefined
      const from =
        event.type === 'restored'
          ? { parentKey: null, trashed: true, binnedFrom: event.binnedFrom }
          : (event.from ?? { parentKey: doc.parentKey, trashed: false })
      const before = {
        parentKey: from.parentKey,
        published: doc.published,
        ...(from.trashed
          ? {
              trashed: true,
              along: await docs.keysBelow(event.key),
              binnedFrom: 'binnedFrom' in from ? from.binnedFrom : undefined,
            }
          : {}),
        ...('sortOrder' in from ? { sortOrder: from.sortOrder } : {}),
      }
      const after = { parentKey: doc.parentKey, published: doc.published }
      if (!(await changes.placed(userKey, page(event.key), before, after, stood))) return undefined
      await changes.amongSiblings(userKey, doc.parentKey, await childKeys(docs, doc.parentKey))
      return { key: event.key, says: { kind: 'move' } }
    }
    case 'trashed': {
      // Its values are read on the definitions as they are now, or none may be seen.
      const { version, revision } = await currentSchemaState(tx)
      const doc = await new DocumentRepository(tx, { nodeState: { version, revision } }).byKey(
        event.key,
      )
      if (!doc) return undefined
      // Story 833: kept as it stood before the bin, so an undo knows where it goes back to.
      const parentKey = (await docs.originalParent(event.key)) ?? null
      const { sortOrder: _inTheBin, ...rest } = doc
      const { sortOrder } = event
      const node = await docs.nodes.byKey(event.key)
      const limits = node && (await limitsBeforeBin(tx, node, parentKey))
      await changes.removedBy(
        userKey,
        page(event.key),
        {
          ...rest,
          ...(sortOrder === undefined ? {} : { sortOrder }),
          parentKey,
          isTrashed: false,
          stood,
          ...(limits ? { limits } : {}),
        },
        { stood, ...(event.below ? { binned: event.below } : {}) },
      )
      const name = (doc.variants.find((v) => v.culture === null) ?? doc.variants[0])?.name ?? null
      return { key: event.key, says: { kind: 'delete', page: { key: event.key, name } } }
    }
    case 'deleted': {
      // From the bin, it went when it was moved there: emptying it says nothing more.
      if (!event.was) return undefined
      await changes.removedBy(
        userKey,
        page(event.key),
        event.was,
        event.below ? { below: event.below } : {},
      )
      return {
        key: event.key,
        says: { kind: 'delete', page: { key: event.key, name: event.name } },
      }
    }
    default:
      return undefined
  }
}

/** A person's own write in the back office or the API, not a merge's nor the site's code. */
const ownEdit = (actor: Actor) => actor.kind === 'user' && !actor.origin.via

/** `Crombolo.ChangePublished` for a change made in Main, as an outbox event in its transaction. */
function changeAnnouncer(options: { webhooks?: Pick<WebhookService, 'factsFor'> }) {
  return async function announceChange(
    tx: Db,
    key: string | null,
    closed: {
      key: string
      name: string | null
      kind?: ChangeKind
      page?: { key: string; name: string | null }
      schedule?: ScheduleTimes
      approvedBy?: { key: string; name: string }
      workflow?: string
    },
    actor: Actor,
    /** When it happened; the outbox sends events in this order. */
    at = new Date(),
    entityType: 'Document' | 'Element' | 'Media' = 'Document',
  ) {
    const change = {
      ...closed,
      ...(await madeBy()),
      ...(key && closed.kind !== 'delete' ? await needsOf(tx, key) : {}),
    }
    const hook = { alias: CHANGE_PUBLISHED, key: key ?? '' }
    await new ContentEventRepository(tx).record(
      {
        kind: 'change-published',
        entityType,
        entityKey: key,
        facts: {
          v: 1,
          ...(options.webhooks
            ? { webhook: { ...(await options.webhooks.factsFor(tx, hook)), change } }
            : {}),
        },
        actor: outboxActor(actor),
      },
      at,
    )
  }
}

/** Story 1025: a change finished with no page or Library item to name, announced as its author's. */
export async function announceFinished(
  tx: Db,
  id: string,
  webhooks: Pick<WebhookService, 'factsFor'>,
  at?: Date,
): Promise<void> {
  const change = await new ChangeRepository(tx).byId(id)
  if (!change?.madeBy) return
  const person = await tx.q
    .selectFrom('user_account')
    .select('user_name')
    .where('key', '=', change.madeBy)
    .executeTakeFirst()
  const by = { id: change.madeBy, name: String(person?.user_name ?? 'The command line') }
  await changeAnnouncer({ webhooks })(
    tx,
    null,
    { key: change.key, name: change.name },
    userActor(by as unknown as ContentPrincipal),
    at,
  )
}

/** Story 1152: a change finished by the site itself, announced as its. */
export const announceChangeClosed = (
  tx: Db,
  closed: { key: string; name: string | null; kind?: ChangeKind },
  webhooks: Pick<WebhookService, 'factsFor'>,
  actor: Actor,
): Promise<void> => changeAnnouncer({ webhooks })(tx, null, closed, actor)

/**
 * A restore a person made in one step, announced as a move though a change with no workspace did it:
 * a host that passes changes on hears of it by this event. A large media branch is restored by a
 * job, for the person whose request it was.
 */
export async function announceRestored(
  tx: Db,
  restored: { kind: RestoredKind; key: string },
  change: { key: string; name: string | null },
  webhooks: Pick<WebhookService, 'factsFor'> | undefined,
  actor: MediaActor,
): Promise<void> {
  const { kind, key } = restored
  const theirs =
    actor.kind === 'user'
      ? !actor.origin.via
      : kind === 'media' && actor.kind === 'system' && actor.origin.source === 'job'
  if (!theirs || !actorUserKey(actor)) return
  const entity = kind === 'document' ? 'Document' : kind === 'media' ? 'Media' : 'Element'
  await changeAnnouncer({ ...(webhooks ? { webhooks } : {}) })(
    tx,
    normaliseUuid(key),
    { key: normaliseUuid(change.key), name: change.name, kind: 'move' },
    actor as Actor,
    new Date(),
    entity,
  )
}

/** What is about to be deleted for good, with all below it, in the open change of whoever's it is. */
export async function keepRemoved(
  tx: Db,
  kind: ContentKind,
  userKey: string,
  nodes: readonly NodeRow[],
): Promise<void> {
  const { version, revision } = await currentSchemaState(tx)
  const repo = new DocumentRepository(tx, { kind, nodeState: { version, revision } })
  const changes = new ChangeRepository(tx)
  const limits = await keptLimits(tx, nodes)
  for (const node of nodes) {
    const was = await removedWith(repo, node.key, limits.get(normaliseUuid(node.key)))
    if (!was) continue
    await changes.removedBy(
      userKey,
      { key: node.key, kind },
      { ...was, isTrashed: node.trashed },
      { below: await keptBelow(tx, repo, node) },
    )
  }
}

/** The same of a Library folder in the recycle bin, each thing in it a row of its own (story 1152). */
export async function keepRemovedFolder(tx: Db, userKey: string, folder: NodeRow): Promise<void> {
  const { version, revision } = await currentSchemaState(tx)
  const items = new DocumentRepository(tx, { kind: 'element', nodeState: { version, revision } })
  const changes = new ChangeRepository(tx)
  const below = await items.nodes.below(folder, [ObjectTypes.ElementContainer, ObjectTypes.Element])
  const keys = new Map([folder, ...below].map((node) => [node.id, node.key]))
  // Deepest first, as a run records the folders it takes.
  for (const node of [...below].reverse()) {
    const parentKey = keys.get(node.parentId) ?? null
    if (node.objectType === ObjectTypes.ElementContainer)
      await changes.removedBy(
        userKey,
        { key: node.key, kind: LIBRARY_FOLDER },
        asRemovedFolder({ key: node.key, name: node.text ?? node.key, parentKey }),
      )
    else {
      const was = await removedWith(items, node.key, undefined)
      if (was) await changes.removedBy(userKey, { key: node.key, kind: 'element' }, was)
    }
  }
  await changes.removedBy(
    userKey,
    { key: folder.key, kind: LIBRARY_FOLDER },
    {
      ...asRemovedFolder({ key: folder.key, name: folder.text ?? folder.key, parentKey: null }),
      isTrashed: true,
    },
  )
}

interface Announcing {
  webhooks?: Pick<WebhookService, 'factsFor'> | undefined
}

/** What a media write says to webhooks and the site's handlers, as the outbox holds it. */
async function mediaAnnounced(
  { webhooks }: Announcing,
  tx: Db,
  event: MediaEvent,
  actor: MediaActor,
  pages?: ReadAhead,
): Promise<NewContentEvent | undefined> {
  const hook = mediaWebhookFor(event)
  if (!hook || !webhooks) return undefined
  return {
    kind:
      event.type === 'deleted'
        ? 'mediaDeleted'
        : event.type === 'created' || event.type === 'saved'
          ? 'mediaSaved'
          : `media:${event.type}`,
    entityType: 'Media',
    // A bin emptied is about no one item (story 440).
    entityKey: hook.key || null,
    facts: { v: 1, webhook: await webhooks.factsFor(tx, hook, pages) },
    actor: outboxActor(actor),
  }
}

/** The same of a Library write, with the published pages that show the item (story 440). */
async function elementAnnounced(
  { webhooks }: Announcing,
  tx: Db,
  event: ElementEvent,
  actor: Actor,
  pages?: ReadAhead,
): Promise<NewContentEvent | undefined> {
  const hook = elementWebhookFor(event)
  if (!hook || !webhooks) return undefined
  const facts = await webhooks.factsFor(tx, hook, pages)
  const used =
    hook.key === ''
      ? undefined
      : (await new ReferenceRepository(tx).referencedBy(hook.key, 0, 100_000)).items.filter(
          (n) => n.objectType === ObjectTypes.Document && n.published === true,
        )
  return {
    kind: `element:${event.type}`,
    entityType: 'Element',
    entityKey: hook.key || null,
    facts: {
      v: 1,
      webhook: {
        ...facts,
        ...(used
          ? {
              usedBy: used.slice(0, USED_BY_LIMIT).map((n) => n.key),
              ...(used.length > USED_BY_LIMIT ? { usedByMore: used.length - USED_BY_LIMIT } : {}),
            }
          : {}),
      },
    },
    actor: outboxActor(actor),
  }
}

/** Story 1171: what a publish did to an item, as a direct change of media would say it. Pure. */
function asMediaEvent(event: DocumentEvent): MediaEvent | undefined {
  switch (event.type) {
    case 'created':
    case 'saved':
    case 'trashed':
      return { type: event.type, key: event.key }
    case 'moved':
    case 'restored':
      return { type: event.type, key: event.key }
    case 'deleted':
      return { type: 'deleted', key: event.key, name: event.name }
    case 'sorted':
      return { type: 'sorted', parentKey: event.parentKey }
    default:
      return undefined
  }
}

/** The same of a Library item. Pure. */
function asElementEvent(event: DocumentEvent): ElementEvent | undefined {
  switch (event.type) {
    case 'created':
    case 'saved':
    case 'published':
    case 'unpublished':
    case 'trashed':
    case 'moved':
    case 'restored':
      return { type: event.type, key: event.key }
    case 'deleted':
      return { type: 'deleted', key: event.key, name: event.name }
    default:
      return undefined
  }
}

export function createContentEventSink(options: ContentEventSinkOptions): EventSink {
  let publishedSoon = false
  const announceChange = changeAnnouncer(options)

  /** Story 388: the page in its writer's change, and on a publish the change closed and announced. */
  async function recordInChange(tx: Db, event: DocumentEvent, actor: Actor) {
    const key = subjectOf(event)
    const userKey = actorUserKey(actor)
    if (!userKey || !ownEdit(actor)) return
    const changes = new ChangeRepository(tx)
    // Story 411: an unpublish, a move, a reorder and a delete close the change as a publish does.
    const passedOn = await placeInChange(tx, changes, userKey, event)
    if (passedOn) {
      const closed = await changes.closeOpen(userKey)
      if (closed) await announceChange(tx, passedOn.key, { ...closed, ...passedOn.says }, actor)
      return
    }
    if (event.type === 'copied') {
      const docs = new DocumentRepository(tx)
      const copy = await docs.byKey(event.copyKey)
      if (!copy) return
      const keys = [event.copyKey, ...(await docs.keysBelow(event.copyKey))]
      const made = keys.map((each) => ({ key: each, kind: 'document' }))
      await changes.broughtBy(userKey, made, 'create')
      await changes.amongSiblings(userKey, copy.parentKey, await childKeys(docs, copy.parentKey))
      return
    }
    if (!key) return
    const stood = await stoodBefore(new DocumentRepository(tx), { ...event, key })
    // Story 460: who may see the page is part of it, and live once set: passed on as a publish is.
    if (event.type === 'publicAccessChanged' && event.after !== undefined) {
      if (
        !(await changes.accessOf(
          userKey,
          { key, kind: 'document' },
          event.before ?? null,
          event.after,
          stood,
        ))
      )
        return
      const closed = await changes.closeOpen(userKey)
      if (closed) await announceChange(tx, key, { ...closed, kind: 'access' }, actor)
      return
    }
    if (SAVES.has(event.type)) await changes.pageSavedBy(userKey, { key, kind: 'document' }, stood)
    // Story 425: one just made is kept with its place among its parent's children.
    if (event.type === 'created' || event.type === 'createdAndPublished') {
      const docs = new DocumentRepository(tx)
      const made = await docs.byKey(key)
      if (made)
        await changes.amongSiblings(userKey, made.parentKey, await childKeys(docs, made.parentKey))
    }
    // Story 395: setting or clearing a schedule is passed on as a publish is.
    const scheduled = event.type === 'scheduled'
    if (!PUBLISHES.has(event.type) && !scheduled) return
    const schedule = await new DocumentRepository(tx).schedules(key)
    const times = scheduleEntries(schedule)
    // Story 417: a publish that cleared a time carries the clearing too.
    const setTimes =
      scheduled || schedule.length > 0 || ('scheduled' in event && event.scheduled === true)
    if (setTimes) await changes.scheduleOf(userKey, { key, kind: 'document' }, times, stood)
    const closed = await changes.publishedBy(userKey, { key, kind: 'document' }, stood)
    // Story 414: the schedule names the change that set it, for when it fires.
    if (closed && setTimes) await new DocumentRepository(tx).scheduleSetBy(key, closed.key)
    // Story 417: one that only scheduled says so; a publish that also set a time carries it.
    if (closed)
      await announceChange(
        tx,
        key,
        {
          ...closed,
          ...(scheduled ? { kind: 'schedule' as const } : {}),
          ...(setTimes ? { schedule: times } : {}),
        },
        actor,
      )
  }

  /**
   * Story 671: the workflows a publisher skipped writing a page in Main, on their change that
   * holds it, with who chose to.
   */
  async function recordSkipped(tx: Db, event: DocumentEvent, actor: Actor) {
    if (actor.kind !== 'user' && actor.kind !== 'operator') return
    const workflows = actor.withoutApproval?.workflows ?? []
    const key = subjectOf(event)
    const userKey = actorUserKey(actor)
    if (workflows.length === 0 || !key || !userKey) return
    const by = { key: userKey, name: actorName(actor) }
    // Story 672: an administrator's reason makes it not approved, rather than skipped.
    const reason = actor.withoutApproval?.reason
    await new ChangeRepository(tx).skippedOn(
      userKey,
      key,
      workflows.map((workflow) =>
        reason !== undefined
          ? { workflow, approvedBy: [], notApproved: { by, reason } }
          : { workflow, approvedBy: [], skippedBy: by },
      ),
    )
  }

  /** Story 672: the approvers of the workflows an administrator went past in Main, told once. */
  async function tellPassedOver(tx: Db, event: DocumentEvent, actor: Actor) {
    if (!options.tell || (actor.kind !== 'user' && actor.kind !== 'operator')) return
    const reason = actor.withoutApproval?.reason
    const names = actor.withoutApproval?.workflows ?? []
    const key = subjectOf(event)
    const userKey = actorUserKey(actor)
    if (reason === undefined || names.length === 0 || !key || !userKey) return
    const workflows = (await readWorkflows(tx))
      .map((s) => s.workflow)
      .filter((w) => names.includes(w.name))
    const node = await new NodeRepository(tx).byKey(key)
    await options.tell(tx, {
      subject: { kind: 'page', key, name: node?.text ?? key },
      workflows,
      reason,
      by: { key: userKey, name: actorName(actor) },
    })
  }

  /**
   * Story 413: what an approval did, passed on. Story 593: as two changes, announced in
   * order: the editor's, the newest holding the page, closed if open, as their work left
   * it; then the approval's own, the page as the approval left it (live, taken down, or
   * its times), naming the approver and the workflow.
   */
  async function passOnApproval(
    tx: Db,
    event: DocumentEvent,
    actor: Actor,
    approval: { editorKey: string; workflow: string },
  ) {
    if (event.type !== 'published' && event.type !== 'unpublished' && event.type !== 'scheduled')
      return
    const changes = new ChangeRepository(tx)
    const docs = new DocumentRepository(tx)
    const doc = await docs.byKey(event.key)
    if (!doc) return
    const held = await changes.closeHolding(approval.editorKey, event.key)
    const timed = event.type === 'scheduled' || (event.type === 'published' && event.scheduled)
    const times = timed ? scheduleEntries(await docs.schedules(event.key)) : undefined
    const by = actor.kind === 'system' ? actor.user : undefined
    const name = (doc.variants.find((v) => v.culture === null) ?? doc.variants[0])?.name ?? null
    const approved = await changes.approvalOf({
      editor: approval.editorKey,
      approver: by?.id ?? null,
      page: { key: event.key, kind: 'document', name },
      // Story 411's places: what the approval published, or took down, beside the content.
      ...(event.type === 'unpublished' || (event.type === 'published' && !times)
        ? {
            place: {
              before: { parentKey: doc.parentKey, published: event.type === 'unpublished' },
              after: { parentKey: doc.parentKey, published: event.type === 'published' },
            },
          }
        : {}),
      ...(times ? { schedule: times } : {}),
      stood: await stoodBefore(docs, event),
    })
    if (!approved) return
    if (times) await docs.scheduleSetBy(event.key, approved.key)
    // The editor's change goes out first: the outbox sends by time, and two at once in any order.
    const now = Date.now()
    // A change closed and passed on before, by an earlier publish of the editor's, is not again.
    if (held && (held.closedNow || held.merged))
      await announceChange(
        tx,
        event.key,
        { key: held.key, name: held.name, workflow: approval.workflow },
        actor,
        new Date(now),
      )
    await announceChange(
      tx,
      event.key,
      {
        key: approved.key,
        name: approved.name,
        ...(event.type === 'unpublished' ? { kind: 'unpublish' as const } : {}),
        ...(event.type === 'scheduled' ? { kind: 'schedule' as const } : {}),
        ...(times ? { schedule: times } : {}),
        ...(by ? { approvedBy: { key: by.id, name: by.name } } : {}),
        workflow: approval.workflow,
      },
      actor,
      new Date(now + 1),
    )
  }

  /** What an event is in the audit log, and in the outbox when anybody is told of it. */
  async function saidOf(
    tx: Db,
    event: DocumentEvent,
    actor: Actor,
    at?: Date,
    pages?: ReadAhead,
    kind?: ContentKind,
  ): Promise<{ entry: AuditEntryInput; outbox?: NewContentEvent }> {
    const entry = auditEntryFor(event, actor, kind)
    // A deleted page cannot be named after it went: the operation read its name first.
    const subject =
      event.type === 'deleted'
        ? { entityType: entry.entityType, entityKey: event.key, entityName: event.name }
        : entry.entityKey
          ? await new AuditLog(tx).describe(entry.entityType, entry.entityKey, pages)
          : undefined
    const named = {
      ...entry,
      ...(at ? { occurredAt: at } : {}),
      entityType: subject?.entityType ?? entry.entityType,
      entityKey: subject?.entityKey ?? entry.entityKey,
      entityName: subject?.entityName ?? null,
    }
    if (kind === 'media' || kind === 'element') {
      const media = kind === 'media' ? asMediaEvent(event) : undefined
      const element = kind === 'element' ? asElementEvent(event) : undefined
      const outbox = media
        ? await mediaAnnounced(options, tx, media, actor, pages)
        : element && (await elementAnnounced(options, tx, element, actor, pages))
      return { entry: named, ...(outbox ? { outbox } : {}) }
    }
    const hook = webhookFor(event)
    const change = notificationFor(event)
    const webhook =
      hook && options.webhooks
        ? {
            ...(await options.webhooks.factsFor(tx, hook, pages)),
            // For the site's own handlers (story 298): what it was about, and who did it.
            cultures: culturesOf(event),
            actor: { kind: actor.kind, name: actorName(actor), ...viaOf(actor) },
            ...viaOf(actor),
            ...placeOfWrite(),
          }
        : undefined
    const notification =
      change && options.notifier
        ? await options.notifier.factsFor(
            tx,
            change,
            { key: actorUserKey(actor), name: actorName(actor) },
            actorNote(actor),
            pages,
          )
        : undefined
    if (!webhook && !notification) return { entry: named }
    return {
      entry: named,
      outbox: {
        kind: event.type,
        entityType: 'Document',
        entityKey: subjectOf(event),
        facts: { v: 1, ...(webhook ? { webhook } : {}), ...(notification ? { notification } : {}) },
        actor: outboxActor(actor),
      },
    }
  }

  return {
    async record(tx: Db, event, actor) {
      if (options.changes) await recordInChange(tx, event, actor as Actor)
      if (options.changes) await recordSkipped(tx, event, actor as Actor)
      await tellPassedOver(tx, event, actor as Actor)
      // Story 413: an approval's publish, unpublish or times pass the editor's change on.
      const approval = actor.kind === 'system' ? actor.approval : undefined
      if (options.changes && approval) await passOnApproval(tx, event, actor as Actor, approval)
      // Story 414: a schedule firing names the change that set it.
      const fired = actor.kind === 'system' ? actor.change : undefined
      if (options.changes && fired && (event.type === 'published' || event.type === 'unpublished'))
        await announceChange(
          tx,
          event.key,
          {
            key: fired.key,
            name: fired.name,
            ...(event.type === 'unpublished' ? { kind: 'unpublish' as const } : {}),
          },
          actor as Actor,
        )
      const { entry, outbox } = await saidOf(tx, event, actor as Actor)
      await new AuditLog(tx).record(entry)
      if (outbox) await new ContentEventRepository(tx).record(outbox)
    },
    async recordAll(tx, list, actor) {
      // Not a person's own edit nor an approval's: those change what the next one finds.
      const pages = new ReadAhead()
      pages.expect(
        'key',
        list.flatMap(({ event }) => {
          const key = subjectOf(event)
          return key ? [normaliseUuid(key)] : []
        }),
      )
      const said = []
      for (const { event, at, kind } of list)
        said.push({ at, ...(await saidOf(tx, event, actor, at, pages, kind)) })
      await new AuditLog(tx).record(said.map(({ entry }) => entry))
      await new ContentEventRepository(tx).recordAll(
        said.flatMap(({ outbox, at }) => (outbox ? [{ ...outbox, at }] : [])),
      )
    },
    afterCommit(event) {
      for (const live of liveEventsFor(event)) options.live?.(live)
      if (changesWhatIsLive(event) && options.published && !publishedSoon) {
        // The events of one commit are told one after another: they make one announcement.
        publishedSoon = true
        queueMicrotask(() => {
          publishedSoon = false
          options.published?.()
        })
      }
      if (webhookFor(event) || notificationFor(event)) options.nudge?.()
    },
  }
}

/**
 * Where media operations record what they did (story 165): the audit entry and,
 * for a save or a delete, the webhook event, in the change's own transaction.
 */
export function createMediaEventSink(options: {
  webhooks?: Pick<WebhookService, 'factsFor'>
  nudge?(): void
  /**
   * Story 1015: what a person puts back in Main is a change of theirs, finished as it is made.
   * `deletions`: only what is deleted for good is, for the command line, whose own it is where
   * nobody is signed in (story 943).
   */
  changes?: boolean | 'deletions'
}): MediaEventSink {
  const announceChange = changeAnnouncer(options)

  // A large branch is written by a job, for the person whose request it was.
  const theirs = (actor: MediaActor) =>
    actor.kind === 'user' ? !actor.origin.via : actor.origin.source === 'job'

  async function announceClosed(
    tx: Db,
    userKey: string,
    says: { key: string | null; kind?: ChangeKind; page?: { key: string; name: string | null } },
    actor: MediaActor,
  ) {
    const { key, ...rest } = says
    const closed = await new ChangeRepository(tx).closeOpen(userKey)
    if (closed)
      await announceChange(tx, key, { ...closed, ...rest }, actor as Actor, new Date(), 'Media')
  }

  async function recordInChange(tx: Db, event: MediaEvent, actor: MediaActor) {
    const userKey = actorUserKey(actor)
    if (!userKey || !theirs(actor) || (event.type !== 'restored' && event.type !== 'rolledBack'))
      return
    const changes = new ChangeRepository(tx)
    const media = new DocumentRepository(tx, { kind: 'media' })
    const doc = await media.byKey(event.key)
    if (!doc) return
    if (event.type === 'rolledBack')
      await changes.pageSavedBy(
        userKey,
        { key: event.key, kind: 'media' },
        event.stood ?? NOTHING_BEFORE,
      )
    else {
      const along = await media.keysBelow(event.key)
      const items = [event.key, ...along].map((key) => ({ key, kind: 'media' }))
      await changes.broughtBy(userKey, items, 'unrecycle')
      const { parentKey, published } = doc
      const after = { parentKey, published }
      await changes.cameOut(userKey, event.key, along, after, event.binnedFrom)
      const beside = (await media.children(parentKey, 0, 10_000)).items
      await changes.amongSiblings(
        userKey,
        orderedUnder('media', parentKey),
        beside.map((node) => normaliseUuid(node.key)),
      )
    }
    await announceClosed(
      tx,
      userKey,
      { key: event.key, ...(event.type === 'restored' ? { kind: 'move' } : {}) },
      actor,
    )
  }

  return {
    async removed(tx, nodes, actor, { more }) {
      if (!options.changes) return false
      const userKey = actor.kind === 'operator' ? COMMAND_LINE_KEY : actorUserKey(actor)
      if (!userKey || !(actor.kind === 'operator' || theirs(actor))) return false
      await keepRemoved(tx, 'media', userKey, nodes)
      if (more) return true
      const [only] = nodes
      await announceClosed(
        tx,
        userKey,
        {
          key: nodes.length === 1 && only ? only.key : null,
          kind: 'delete',
          ...(nodes.length === 1 && only
            ? { page: { key: only.key, name: only.text ?? null } }
            : {}),
        },
        actor,
      )
      return true
    },
    async record(tx: Db, event, actor) {
      if (options.changes === true) await recordInChange(tx, event, actor)
      const entry = mediaAuditEntryFor(event, actor)
      const audit = new AuditLog(tx)
      const subject =
        event.type === 'deleted'
          ? { entityType: entry.entityType, entityKey: event.key, entityName: event.name }
          : entry.entityKey
            ? await audit.describe(entry.entityType, entry.entityKey)
            : undefined
      await audit.record({
        ...entry,
        entityType: subject?.entityType ?? entry.entityType,
        entityKey: subject?.entityKey ?? entry.entityKey,
        entityName: subject?.entityName ?? null,
      })
      const outbox = await mediaAnnounced(options, tx, event, actor)
      if (outbox) await new ContentEventRepository(tx).record(outbox)
    },
    afterCommit(event) {
      if (mediaWebhookFor(event)) options.nudge?.()
    },
  }
}

/** Story 440: how many published pages Crombolo's payload names as showing a Library item. */
export const USED_BY_LIMIT = 1000

/**
 * Where Library operations record what they did (story 361): the audit entry, in
 * the change's own transaction, as the back office has always written it, and the
 * webhook its event raises (story 440), with the published pages that show it.
 */
export function createElementEventSink(
  options: {
    webhooks?: Pick<WebhookService, 'factsFor'>
    nudge?(): void
    /** Story 930: what a person deletes in Main is a change of theirs, as a page they delete is. */
    changes?: boolean
  } = {},
): ElementEventSink {
  const announceChange = changeAnnouncer(options)

  /** Story 1015: an item, or a folder with what is in it, out of the recycle bin. */
  async function recordRestored(
    tx: Db,
    changes: ChangeRepository,
    userKey: string,
    came: readonly LibraryStood[],
    binnedFrom: string | null | undefined,
    actor: Actor,
  ) {
    const items = came.map((one) =>
      'was' in one
        ? { key: one.was.key, kind: 'element', parentKey: one.was.parentKey }
        : { ...one.folder, kind: LIBRARY_FOLDER },
    )
    const [top, ...along] = items
    if (!top) return
    // Deepest first, as a run records the folders it takes.
    await changes.broughtBy(userKey, [...items].reverse(), 'unrecycle')
    await changes.cameOut(
      userKey,
      top.key,
      along.map((one) => normaliseUuid(one.key)),
      { parentKey: top.parentKey, published: false },
      binnedFrom,
    )
    const closed = await changes.closeOpen(userKey)
    if (closed)
      await announceChange(tx, top.key, { ...closed, kind: 'move' }, actor, new Date(), 'Element')
  }

  async function recordInChange(tx: Db, event: ElementEvent, actor: Actor) {
    const userKey = actorUserKey(actor)
    if (!userKey || !ownEdit(actor)) return
    const changes = new ChangeRepository(tx)
    if (event.type === 'copied') {
      await changes.broughtBy(userKey, [{ key: event.copyKey, kind: 'element' }], 'create')
      return
    }
    if (event.type === 'rolledBack') {
      const item = { key: event.key, kind: 'element' }
      await changes.pageSavedBy(userKey, item, event.stood ?? NOTHING_BEFORE)
      return
    }
    if ('came' in event)
      return recordRestored(tx, changes, userKey, event.came ?? [], event.binnedFrom, actor)
    const taken = 'was' in event ? (event.was ?? []) : []
    const [top] = taken
    if (!top) return
    // Deepest first, as a run records the folders it takes.
    for (const one of [...taken].reverse()) {
      if ('was' in one)
        await changes.removedBy(
          userKey,
          { key: one.was.key, kind: 'element' },
          { ...one.was, served: one.stood.served },
          { stood: one.stood },
        )
      else
        await changes.removedBy(
          userKey,
          { key: one.folder.key, kind: LIBRARY_FOLDER },
          asRemovedFolder(one.folder),
          { stood: NOTHING_BEFORE },
        )
    }
    const closed = await changes.closeOpen(userKey)
    if (!closed) return
    const page =
      'was' in top
        ? { key: top.was.key, name: top.was.variants[0]?.name ?? null }
        : { key: top.folder.key, name: top.folder.name }
    await announceChange(
      tx,
      page.key,
      { ...closed, kind: 'delete', page },
      actor,
      new Date(),
      'Element',
    )
  }

  return {
    async record(tx: Db, event, actor) {
      if (options.changes) await recordInChange(tx, event, actor as Actor)
      const entry = elementAuditEntryFor(event, actor)
      const audit = new AuditLog(tx)
      const subject = entry.entityKey
        ? await audit.describe(entry.entityType, entry.entityKey)
        : { entityType: entry.entityType, entityKey: null, entityName: null }
      await audit.record({
        ...entry,
        entityType: subject.entityType,
        entityKey: subject.entityKey,
        entityName: subject.entityName ?? (event.type === 'deleted' ? (event.name ?? null) : null),
      })
      const outbox = await elementAnnounced(options, tx, event, actor)
      if (outbox) await new ContentEventRepository(tx).record(outbox)
    },
    afterCommit(event) {
      if (elementWebhookFor(event)) options.nudge?.()
    },
  }
}

/** A workspace's Library writes (story 390): audited, naming the workspace, and announced nowhere else. */
export function workspaceElementEventSink(name: string): ElementEventSink {
  return {
    async record(tx: Db, event, actor) {
      const entry = elementAuditEntryFor(event, actor)
      const audit = new AuditLog(tx)
      const subject = await audit.describe(entry.entityType, entry.entityKey)
      const where = `In the workspace "${name}"`
      await audit.record({
        ...entry,
        entityType: subject.entityType,
        entityKey: subject.entityKey,
        entityName: subject.entityName,
        detail: entry.detail ? `${where}. ${entry.detail}` : where,
      })
    },
  }
}
