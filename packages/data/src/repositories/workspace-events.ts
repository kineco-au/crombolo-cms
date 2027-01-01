/**
 * A workspace's life as webhook events (story 400): opened, merged, discarded, and
 * in conflict with Main. Each is written to the outbox in the transaction that did
 * it, carrying the workspace as it was then, so it goes out once that commits.
 */
import { normaliseUuid } from '@crombolo/core'
import { currentAuditContext } from '../audit.ts'
import type { Db } from '../database.ts'
import { ContentEventRepository } from './content-events.ts'

export const WORKSPACE_OPENED = 'Crombolo.WorkspaceOpened'
export const WORKSPACE_PUBLISHED = 'Crombolo.WorkspacePublished'
export const WORKSPACE_DISCARDED = 'Crombolo.WorkspaceDiscarded'
export const WORKSPACE_CONFLICTED = 'Crombolo.WorkspaceConflicted'

/** Story 788: given a time to go live at, or another one. */
export const WORKSPACE_SCHEDULED = 'Crombolo.WorkspaceScheduled'
export const WORKSPACE_UNSCHEDULED = 'Crombolo.WorkspaceUnscheduled'
/** Story 788: something is in the way of a scheduled one, before its time. */
export const WORKSPACE_CANNOT_PUBLISH = 'Crombolo.WorkspaceCannotPublish'
/** Story 788: its time came and it was not published. */
export const WORKSPACE_NOT_PUBLISHED = 'Crombolo.WorkspaceNotPublished'

export type GoLiveEvent =
  | typeof WORKSPACE_SCHEDULED
  | typeof WORKSPACE_UNSCHEDULED
  | typeof WORKSPACE_CANNOT_PUBLISH
  | typeof WORKSPACE_NOT_PUBLISHED

export const WORKSPACE_EVENT_ALIASES = [
  WORKSPACE_OPENED,
  WORKSPACE_PUBLISHED,
  WORKSPACE_DISCARDED,
  WORKSPACE_CONFLICTED,
  WORKSPACE_SCHEDULED,
  WORKSPACE_UNSCHEDULED,
  WORKSPACE_CANNOT_PUBLISH,
  WORKSPACE_NOT_PUBLISHED,
] as const

/** An item newly in conflict: a page, media or Library item by key, or a file by path. */
export interface ConflictedItem {
  kind: string
  key?: string
  path?: string
  name: string
}

/** What a merge did to a page, languages treated the same together (story 783). */
export interface MergedPage {
  key: string
  name: string
  did: 'published' | 'unpublished' | 'changed' | 'moved' | 'sorted' | 'deleted'
  /** Absent for a page that does not vary by language. */
  cultures?: string[]
}

/** Story 1119: what a publish's event says of the change it made, besides its key and name. */
export interface ToldOfChange {
  /** The changes not reported served that what it published uses, and what for (story 395). */
  needs: Array<{
    key: string
    name: string | null
    items: Array<{ kind: string; alias: string }>
  }>
  /** The last to approve it, where a workflow did (story 413). */
  approvedBy?: { key: string; name: string }
}

export type AnnouncedChange = { key: string; name: string | null } & Partial<ToldOfChange>

/** The most pages a merge's event names; `pagesMore` counts the rest. */
export const MERGED_PAGES_MOST = 1000

/** The workspace as an event carries it. */
export interface WorkspaceFacts {
  key: string
  name: string
  owner: string
  state: 'open' | 'published'
}

/** What a workspace's publish is kept as. */
export const WORKSPACE_MERGED_KIND = 'workspace-merged'

const KINDS: Record<string, string> = {
  [WORKSPACE_OPENED]: 'workspace-opened',
  [WORKSPACE_PUBLISHED]: WORKSPACE_MERGED_KIND,
  [WORKSPACE_DISCARDED]: 'workspace-discarded',
  [WORKSPACE_CONFLICTED]: 'workspace-conflicted',
  [WORKSPACE_SCHEDULED]: 'workspace-scheduled',
  [WORKSPACE_UNSCHEDULED]: 'workspace-unscheduled',
  [WORKSPACE_CANNOT_PUBLISH]: 'workspace-cannot-publish',
  [WORKSPACE_NOT_PUBLISHED]: 'workspace-not-published',
}

/** A person, or a tool acting for one (a sign-in exchanged with an actor, story 364). */
function madeBy(): { by: 'person' | 'tool'; tool?: { id: string; name: string } } {
  const actor = currentAuditContext()?.exchange?.actor
  return actor
    ? { by: 'tool', tool: { id: actor.id, name: actor.name ?? actor.id } }
    : { by: 'person' }
}

/** Writes one workspace event to the outbox, on `db`: the transaction that did it. */
export async function recordWorkspaceEvent(
  db: Db,
  alias: (typeof WORKSPACE_EVENT_ALIASES)[number],
  workspace: WorkspaceFacts,
  more: {
    by?: string | null
    change?: AnnouncedChange
    items?: ConflictedItem[]
    pages?: readonly MergedPage[]
    /** Story 788: when it goes live, or went live, and why it did not or can't. */
    goLive?: { at: string; reason?: string }
  } = {},
): Promise<void> {
  const userKey = more.by ? normaliseUuid(more.by) : null
  await new ContentEventRepository(db).record({
    kind: KINDS[alias] as string,
    entityType: 'Workspace',
    entityKey: workspace.key,
    facts: {
      v: 1,
      webhook: {
        alias,
        key: workspace.key,
        workspace,
        ...madeBy(),
        ...(more.change ? { change: more.change } : {}),
        ...(more.items ? { items: more.items } : {}),
        ...(more.goLive ? { goLive: more.goLive } : {}),
        ...(more.pages
          ? {
              pages: more.pages.slice(0, MERGED_PAGES_MOST),
              ...(more.pages.length > MERGED_PAGES_MOST
                ? { pagesMore: more.pages.length - MERGED_PAGES_MOST }
                : {}),
            }
          : {}),
      },
    },
    actor: { kind: 'user', name: '', userKey },
  })
}
