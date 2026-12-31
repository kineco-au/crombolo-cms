/**
 * What a document write did, as the operation reports it (story 170). An
 * operation reports to an `EventSink`; the server and the command line each wire
 * one to the same database-backed steps — the audit log, webhooks, change
 * notifications — and the server adds live backoffice refresh. The mappings here
 * are pure, so every transport turns one event into the same entries.
 */
import type { DocumentAggregate } from '@crombolo/core'
import {
  type BinnedWith,
  type ContentKind,
  type Db,
  type KeptBelow,
  MOVED_OUT_OF_BIN,
  type MovedFrom,
  movedFrom,
  type PageAccess,
  type PageMarkers,
} from '@crombolo/data'
import { type Actor, actorName, actorNote, actorUserKey } from './actor.ts'
import { SCHEDULE_SAID, type ScheduleDid } from './schedule.ts'

/** `stood`: where the page stood before the write, for its change to keep (story 594). */
export type DocumentEvent = DocumentWrite & { stood?: PageMarkers }

type DocumentWrite =
  | { type: 'created'; key: string }
  | { type: 'saved'; key: string }
  | { type: 'createdAndPublished'; key: string; cultures: readonly string[] | null }
  | { type: 'savedAndPublished'; key: string; cultures: readonly string[] | null }
  /** `scheduled`: it set or cleared a time as well (story 417). */
  | { type: 'published'; key: string; cultures: readonly string[] | null; scheduled?: true }
  /** Only scheduled: nothing is published until the schedule fires. */
  | { type: 'scheduled'; key: string; did?: ScheduleDid }
  /** A page and the pages below it: `published` names each one that went live. */
  | { type: 'branchPublished'; key: string; published: readonly string[] }
  | { type: 'unpublished'; key: string; cultures: readonly string[] | null }
  /** Story 793: in a workspace: live again when it is published. */
  | { type: 'broughtBack'; key: string; cultures: readonly string[] | null }
  /**
   * `below`: what was below it, as each stood before (story 934). `sortOrder`: its own place
   * then, among those beside it.
   */
  | { type: 'trashed'; key: string; below?: BinnedWith[]; sortOrder?: number }
  /**
   * `name` is read before it went, since it cannot be read after. `was`: the page as it
   * stood, when it was deleted from outside the recycle bin (story 411), and `below` what was
   * below it (story 931).
   */
  /** `fromBin`: deleted by emptying the bin, which says so once for all of them (story 440). */
  | {
      type: 'deleted'
      key: string
      name: string | null
      was?: object
      below?: KeptBelow
      fromBin?: boolean
    }
  /** `binnedFrom`: what it had been in before the bin. */
  | { type: 'restored'; key: string; binnedFrom?: string | null | undefined }
  /** Story 440: every item the emptying deleted, by key. */
  | { type: 'binEmptied'; keys: string[] }
  /** `from`: where it was before, as its change carries it (story 411). */
  | {
      type: 'moved'
      key: string
      from?: {
        parentKey: string | null
        trashed: boolean
        sortOrder?: number
        binnedFrom?: string | null | undefined
      }
    }
  | { type: 'copied'; key: string; copyKey: string }
  /** `parentKey` null: the top level. `before`: the children's order before (story 411). */
  | { type: 'sorted'; parentKey: string | null; before?: readonly string[] }
  | { type: 'rolledBack'; key: string; versionId: string }
  | { type: 'domainsAssigned'; key: string }
  | {
      type: 'publicAccessChanged'
      key: string
      change: 'added' | 'set' | 'removed'
      /** Story 460: the page's rule before and after, `null` for none, as its change records it. */
      before?: PageAccess | null
      after?: PageAccess | null
    }

/**
 * Where an operation reports what it did (story 171). `record` runs inside the
 * change's own transaction, so what must not be lost — the audit entry, the
 * announcement waiting to go out — commits with the change or not at all.
 * `afterCommit` is for what only a running server does once it has.
 */
export interface EventSink {
  record(tx: Db, event: DocumentEvent, actor: Actor): Promise<void>
  /**
   * A merge's, several at once and in order, each as `record` would have it (story 607).
   * `merging`: the workspaces being merged, which hear nothing of their own pages. `kind`: what
   * the event is of, where that isn't a page (story 1165).
   */
  recordAll?(
    tx: Db,
    events: ReadonlyArray<{ event: DocumentEvent; at: Date; kind?: ContentKind }>,
    actor: Actor,
    merging: readonly number[],
  ): Promise<void>
  afterCommit?(event: DocumentEvent, actor: Actor): void
}

/** A sink that hears nothing: for tests and tools that announce nothing. */
export const SILENT: EventSink = { record: async () => {} }

/** Several sinks heard in turn. */
export const both = (...sinks: EventSink[]): EventSink => ({
  async record(tx, event, actor) {
    for (const sink of sinks) await sink.record(tx, event, actor)
  },
  afterCommit(event, actor) {
    for (const sink of sinks) sink.afterCommit?.(event, actor)
  },
})

/** One set to go live is logged as a publish, as it always was; nothing else said to publish is. */
const scheduledAs = (did: ScheduleDid | undefined): { action: string; detail?: string } =>
  did === undefined || did === 'publish'
    ? { action: 'Publish' }
    : { action: 'Schedule', detail: SCHEDULE_SAID[did] }

/** The audit entry an event writes: the same whichever transport started it. Pure. */
export function auditFor(event: DocumentEvent): {
  category: 'content' | 'permission'
  action: string
  entityType: string
  entityKey: string | null
  detail?: string
  movedFrom?: MovedFrom | undefined
} {
  const doc = (action: string, key: string | null) => ({
    category: 'content' as const,
    action,
    entityType: 'Document',
    entityKey: key,
  })
  switch (event.type) {
    case 'created':
      return doc('Create', event.key)
    case 'saved':
      return doc('Save', event.key)
    case 'createdAndPublished':
      return doc('CreateAndPublish', event.key)
    case 'savedAndPublished':
      return doc('SaveAndPublish', event.key)
    case 'published':
      return doc('Publish', event.key)
    case 'scheduled':
      return { ...doc('Schedule', event.key), ...scheduledAs(event.did) }
    case 'branchPublished':
      return doc('PublishWithDescendants', event.key)
    case 'unpublished':
      return doc('Unpublish', event.key)
    case 'broughtBack':
      return doc('BringBack', event.key)
    case 'trashed':
      return doc('Trash', event.key)
    case 'deleted':
      return doc('Delete', event.key)
    case 'restored':
      return doc('Restore', event.key)
    case 'binEmptied':
      return doc('EmptyRecycleBin', null)
    case 'moved':
      return {
        ...doc('Move', event.key),
        ...(event.from
          ? { movedFrom: movedFrom({ ...event.from, fromBin: event.from.trashed }) }
          : {}),
      }
    case 'copied':
      return doc('Copy', event.key)
    case 'sorted':
      return doc('Sort', event.parentKey)
    case 'rolledBack':
      return { ...doc('Rollback', event.versionId), entityType: 'DocumentVersion' }
    case 'domainsAssigned':
      return doc('AssignDomains', event.key)
    case 'publicAccessChanged':
      return {
        ...doc(
          event.change === 'added'
            ? 'AddPublicAccess'
            : event.change === 'set'
              ? 'SetPublicAccess'
              : 'RemovePublicAccess',
          event.key,
        ),
        category: 'permission',
      }
  }
}

/** The webhook an event raises, by Umbraco's alias, and the page it names. Pure. */
export function webhookFor(
  event: DocumentEvent,
): { alias: string; key: string; keys?: string[] } | undefined {
  switch (event.type) {
    case 'created':
    case 'saved':
      return { alias: 'Crombolo.ContentSaved', key: event.key }
    case 'createdAndPublished':
    case 'savedAndPublished':
    case 'published':
    case 'branchPublished':
      return { alias: 'Crombolo.ContentPublish', key: event.key }
    case 'unpublished':
      return { alias: 'Crombolo.ContentUnpublish', key: event.key }
    case 'deleted':
      // Emptying the bin says so once, for every item it took (story 440).
      return event.fromBin ? undefined : { alias: 'Crombolo.ContentDelete', key: event.key }
    case 'trashed':
      return { alias: 'Crombolo.ContentMovedToRecycleBin', key: event.key }
    // Out of the bin is a move, as Umbraco raises it.
    case 'moved':
    case 'restored':
      return { alias: 'Crombolo.ContentMoved', key: event.key }
    case 'copied':
      return { alias: 'Crombolo.ContentCopied', key: event.copyKey }
    case 'sorted':
      return event.parentKey ? { alias: 'Crombolo.ContentSorted', key: event.parentKey } : undefined
    case 'rolledBack':
      return { alias: 'Crombolo.ContentRolledBack', key: event.key }
    case 'binEmptied':
      return event.keys.length > 0
        ? { alias: 'Crombolo.ContentEmptiedRecycleBin', key: '', keys: event.keys }
        : undefined
    // A schedule publishes nothing yet: the job raises it when it fires.
    case 'scheduled':
    case 'broughtBack':
    case 'domainsAssigned':
    case 'publicAccessChanged':
      return undefined
  }
}

/** The change people subscribed to a page hear of (story 045), if any. Pure. */
export function notificationFor(event: DocumentEvent):
  | {
      actions: string[]
      key: string
      keyKind: 'document' | 'version'
      withDescendants?: boolean
    }
  | undefined {
  const of = (actions: string[], key: string) => ({ actions, key, keyKind: 'document' as const })
  switch (event.type) {
    case 'created':
      return of(['Umb.Document.Create'], event.key)
    case 'saved':
      return of(['Umb.Document.Update'], event.key)
    case 'createdAndPublished':
      return of(['Umb.Document.Create', 'Umb.Document.Publish'], event.key)
    case 'savedAndPublished':
      return of(['Umb.Document.Update', 'Umb.Document.Publish'], event.key)
    case 'published':
      return of(['Umb.Document.Publish'], event.key)
    case 'branchPublished':
      return { ...of(['Umb.Document.Publish'], event.key), withDescendants: true }
    case 'trashed':
      return of(['Umb.Document.Delete'], event.key)
    case 'moved':
      return of(['Umb.Document.Move'], event.key)
    // Notified on the original, as Umbraco does.
    case 'copied':
      return of(['Umb.Document.Duplicate'], event.key)
    // On the parent whose children were sorted; sorting the top level notifies nobody.
    case 'sorted':
      return event.parentKey ? of(['Umb.Document.Sort'], event.parentKey) : undefined
    case 'rolledBack':
      return { actions: ['Umb.Document.Rollback'], key: event.versionId, keyKind: 'version' }
    case 'restored':
      return of(['Umb.DocumentRecycleBin.Restore'], event.key)
    case 'publicAccessChanged':
      return of(['Umb.Document.PublicAccess'], event.key)
    case 'scheduled':
    case 'unpublished':
    case 'broughtBack':
    case 'deleted':
    case 'binEmptied':
    case 'domainsAssigned':
      return undefined
  }
}

/**
 * The live events an open backoffice drops its cached copy on, by Umbraco's
 * names: one per page the change touched. Pure.
 */
export function liveEventsFor(event: DocumentEvent): Array<{
  eventSource: string
  eventType: 'Created' | 'Updated' | 'Deleted' | 'Trashed'
  key: string
}> {
  const source = 'Umbraco:CMS:Document'
  const one = (eventType: 'Created' | 'Updated' | 'Deleted' | 'Trashed', key: string) => [
    { eventSource: source, eventType, key },
  ]
  switch (event.type) {
    case 'created':
    case 'createdAndPublished':
      return one('Created', event.key)
    case 'copied':
      return one('Created', event.copyKey)
    case 'trashed':
      return one('Trashed', event.key)
    case 'deleted':
      return one('Deleted', event.key)
    case 'branchPublished':
      return [...new Set([event.key, ...event.published])].map((key) => ({
        eventSource: source,
        eventType: 'Updated' as const,
        key,
      }))
    case 'sorted':
      return event.parentKey ? one('Updated', event.parentKey) : []
    case 'binEmptied':
      return []
    default:
      return one('Updated', event.key)
  }
}

/** Story 1165: media and Library items are in the audit log as what they are. */
const loggedAs = (kind?: ContentKind): { category?: 'media'; entityType?: string } =>
  kind === 'media'
    ? { category: 'media', entityType: 'Media' }
    : kind === 'element'
      ? { entityType: 'Element' }
      : {}

/**
 * The whole audit entry an event writes, as every transport writes it: the
 * entry, who acted and from where. An operator who skipped approval is said to
 * have. The item's name is the transport's to look up. Pure.
 */
export function auditEntryFor(event: DocumentEvent, actor: Actor, kind?: ContentKind) {
  const entry = { ...auditFor(event), ...loggedAs(kind) }
  const skipped =
    (actor.kind === 'operator' || actor.kind === 'user') && actor.skipApproval === true
  // Story 671: the workflows a publisher skipped, as they asked.
  const without =
    actor.kind === 'operator' || actor.kind === 'user'
      ? (actor.withoutApproval?.workflows ?? [])
      : []
  // Story 672: an administrator's reason, which went past every covering workflow.
  const reason =
    actor.kind === 'operator' || actor.kind === 'user' ? actor.withoutApproval?.reason : undefined
  // Story 716: an administrator's draft of a covered page, kept in Main.
  const drafted = actor.kind === 'user' ? (actor.draftInMain?.workflows ?? []) : []
  return {
    ...entry,
    source: actor.origin.source,
    userKey: actorUserKey(actor),
    userName: actorName(actor),
    ipAddress: actor.origin.ipAddress ?? null,
    forwardedFor: actor.origin.forwardedFor ?? null,
    detail:
      drafted.length > 0
        ? DRAFT_IN_MAIN_DETAIL(drafted)
        : without.length > 0 && reason !== undefined
          ? `Without the approval of ${without.map((name) => `"${name}"`).join(' and ')}: ${reason}`
          : without.length > 0
            ? `Skipped ${without.map((name) => `"${name}"`).join(' and ')}`
            : skipped
              ? 'Approval skipped from the command line'
              : (sentence(actorNote(actor)) ?? entry.detail ?? null),
  }
}

/** Story 716: what the audit log says of an administrator's draft of a covered page kept in Main. */
export const DRAFT_IN_MAIN_DETAIL = (workflows: readonly string[]) =>
  `Saved as a draft in Main, which ${workflows.map((name) => `"${name}"`).join(' and ')} ${workflows.length === 1 ? 'covers' : 'cover'}`

/** A note as the audit log writes it: a capital first, as its entries read. */
const sentence = (note: string | undefined) =>
  note ? note.charAt(0).toUpperCase() + note.slice(1) : undefined

/** What a Library write did (story 361): an element, or one of the folders they sit in. */
export type ElementEvent =
  | { type: 'created'; key: string }
  | { type: 'saved'; key: string }
  | { type: 'createdAndPublished'; key: string }
  | { type: 'savedAndPublished'; key: string }
  | { type: 'published'; key: string }
  /** Only its times were set or cleared. */
  | { type: 'scheduled'; key: string; did: ScheduleDid }
  | { type: 'unpublished'; key: string }
  /** Story 793: in a workspace: live again when it is published. */
  | { type: 'broughtBack'; key: string }
  | { type: 'trashed'; key: string; was?: readonly LibraryStood[] | undefined }
  /** `parentKey`: what it was in before. */
  | {
      type: 'moved'
      key: string
      fromBin?: boolean | undefined
      parentKey?: string | null | undefined
    }
  | { type: 'copied'; key: string; copyKey: string }
  /** Story 440: deleted for good, restored from the bin, the bin emptied, rolled back. */
  | {
      type: 'deleted'
      key: string
      name?: string | null
      was?: readonly LibraryStood[] | undefined
    }
  /** Story 1015: `came`: what came out of the bin, as it stands since, the topmost first. */
  | {
      type: 'restored'
      key: string
      came?: readonly LibraryStood[] | undefined
      binnedFrom?: string | null | undefined
    }
  | { type: 'binEmptied'; keys: string[] }
  | { type: 'rolledBack'; key: string; stood?: PageMarkers | undefined }
  | { type: 'folderCreated'; key: string }
  | { type: 'folderRenamed'; key: string }
  | {
      type: 'folderMoved'
      key: string
      fromBin?: boolean | undefined
      parentKey?: string | null | undefined
    }
  | { type: 'folderTrashed'; key: string; was?: readonly LibraryStood[] | undefined }
  | {
      type: 'folderRestored'
      key: string
      came?: readonly LibraryStood[] | undefined
      binnedFrom?: string | null | undefined
    }

/** Story 930: a Library folder, or an item with what it served, as it stood before it was deleted. */
export type LibraryStood =
  | { folder: { key: string; name: string; parentKey: string | null } }
  | { was: DocumentAggregate; stood: PageMarkers }

/** Where a Library operation records what it did, inside the change's transaction. */
export interface ElementEventSink {
  record(tx: Db, event: ElementEvent, actor: Actor): Promise<void>
  afterCommit?(event: ElementEvent, actor: Actor): void
}

/**
 * The audit entry a Library event writes: the category and action names the
 * back office has always written for it. A copy is entered against the original.
 * Pure.
 */
export function elementAuditFor(event: ElementEvent): {
  category: 'content'
  action: string
  entityType: 'Element' | 'ElementFolder'
  entityKey: string
  detail?: string
  movedFrom?: MovedFrom | undefined
} {
  const outOf = (event: Parameters<typeof movedFrom>[0]) => ({
    movedFrom: movedFrom(event),
    ...(event.fromBin ? { detail: MOVED_OUT_OF_BIN } : {}),
  })
  const element = (action: string) => ({
    category: 'content' as const,
    action,
    entityType: 'Element' as const,
    entityKey: 'key' in event ? event.key : '',
  })
  const folder = (action: string) => ({ ...element(action), entityType: 'ElementFolder' as const })
  switch (event.type) {
    case 'created':
      return element('Create')
    case 'saved':
      return element('Save')
    case 'createdAndPublished':
      return element('CreateAndPublish')
    case 'savedAndPublished':
      return element('SaveAndPublish')
    case 'published':
      return element('Publish')
    case 'scheduled':
      return { ...element('Schedule'), ...scheduledAs(event.did) }
    case 'unpublished':
      return element('Unpublish')
    case 'broughtBack':
      return element('BringBack')
    case 'trashed':
      return element('Trash')
    case 'moved':
      return { ...element('Move'), ...outOf(event) }
    case 'copied':
      return element('Copy')
    case 'deleted':
      return element('Delete')
    case 'restored':
      return element('Restore')
    case 'binEmptied':
      return element('EmptyRecycleBin')
    case 'rolledBack':
      return element('RollBack')
    case 'folderCreated':
      return folder('Create')
    case 'folderRenamed':
      return folder('Save')
    case 'folderMoved':
      return { ...folder('Move'), ...outOf(event) }
    case 'folderTrashed':
      return folder('Trash')
    case 'folderRestored':
      return folder('Restore')
  }
}

/**
 * Story 440: the webhook a Library event raises, by Umbraco's word for its elements; a
 * folder's raises none. Pure.
 */
export function elementWebhookFor(
  event: ElementEvent,
): { alias: string; key: string; keys?: string[] } | undefined {
  switch (event.type) {
    case 'created':
    case 'saved':
      return { alias: 'Crombolo.ElementSaved', key: event.key }
    case 'createdAndPublished':
    case 'savedAndPublished':
    case 'published':
      return { alias: 'Crombolo.ElementPublish', key: event.key }
    case 'unpublished':
      return { alias: 'Crombolo.ElementUnpublish', key: event.key }
    case 'trashed':
      return { alias: 'Crombolo.ElementMovedToRecycleBin', key: event.key }
    case 'moved':
    case 'restored':
      return { alias: 'Crombolo.ElementMoved', key: event.key }
    case 'copied':
      return { alias: 'Crombolo.ElementCopied', key: event.copyKey }
    case 'deleted':
      return { alias: 'Crombolo.ElementDelete', key: event.key }
    case 'rolledBack':
      return { alias: 'Crombolo.ElementRolledBack', key: event.key }
    case 'binEmptied':
      return event.keys.length > 0
        ? { alias: 'Crombolo.ElementEmptiedRecycleBin', key: '', keys: event.keys }
        : undefined
    default:
      return undefined
  }
}

/** The whole audit entry a Library event writes, with who acted and from where. Pure. */
export function elementAuditEntryFor(event: ElementEvent, actor: Actor) {
  const drafted = actor.kind === 'user' ? (actor.draftInMain?.workflows ?? []) : []
  const entry = elementAuditFor(event)
  return {
    ...entry,
    source: actor.origin.source,
    userKey: actorUserKey(actor),
    userName: actorName(actor),
    ipAddress: actor.origin.ipAddress ?? null,
    forwardedFor: actor.origin.forwardedFor ?? null,
    // Story 720: an administrator's draft of a covered Library item, kept in Main.
    detail:
      drafted.length > 0
        ? DRAFT_IN_MAIN_DETAIL(drafted)
        : (sentence(actorNote(actor)) ?? entry.detail ?? null),
  }
}
