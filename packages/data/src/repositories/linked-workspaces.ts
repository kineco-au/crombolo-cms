/**
 * A workspace's link to its copy on another site (story 730): which site and which
 * workspace there, what the two last agreed, what came in from there unsettled, and, once
 * one end is merged or discarded, that it ended. docs/workspaces.md.
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'

/** The site at the other end: as a person reads it, and how a profile reaches it where one can. */
export interface LinkedSite {
  name: string
  address: string | null
  environment: string | null
}

/** A page as a workspace changed it: each field it changed, by the name a merge knows it by. */
export interface LinkedPage {
  name: string
  kind: string
  fields: Record<string, unknown>
}

/** What a workspace changed, or what two last agreed it changes: files by path, pages by key. */
export interface LinkedState {
  files: Record<string, string | null>
  pages: Record<string, LinkedPage>
}

/**
 * Something both ends changed apart since they agreed, kept until it is settled. `base` and
 * `theirs` are left out where that side did not change it at all.
 */
export interface LinkedConflict {
  kind: 'page' | 'file'
  /** The page's key, or the file's path in the workspace's list. */
  key: string
  name: string
  /** A page, a media item, a Library item or a blueprint. */
  pageKind?: string
  /** The page's field; absent for a file. */
  field?: string
  base?: unknown
  theirs?: unknown
  /** What Main had when the other end changed it, to show where nothing was agreed. */
  was?: unknown
  /** The page as the other end has it, where one end deleted it. */
  page?: unknown
  /** Who may see a page the other end deleted, as that end left it. */
  rule?: unknown
}

export type LinkEnd = 'merged' | 'discarded'

export interface LinkedWorkspace {
  workspaceKey: string
  /** Null once the workspace is gone. */
  workspaceId: number | null
  site: LinkedSite
  otherKey: string
  otherName: string
  /** Moves with each push or pull, on both ends alike. */
  revision: number
  agreed: LinkedState
  conflicts: LinkedConflict[]
  /** How many changes the other end had that this one lacked at the last push or pull. */
  toBring: number
  linkedAt: Date
  agreedAt: Date
  /** This end was merged or discarded, which the other has not been told yet. */
  ended?: { how: LinkEnd; name: string; people: LinkPeople }
}

/** Who was in a workspace that ended, so nobody else learns of it. */
export interface LinkPeople {
  ownerKey: string
  memberKeys: string[]
  groupKeys: string[]
}

export const NOTHING_AGREED: LinkedState = { files: {}, pages: {} }

export class LinkedWorkspaceRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  /** The link of a workspace, by its own key; one that ended included. */
  async of(workspaceKey: string): Promise<LinkedWorkspace | undefined> {
    const row = await this.#db.q
      .selectFrom('linked_workspace')
      .selectAll()
      .where('workspace_key', '=', normaliseUuid(workspaceKey))
      .executeTakeFirst()
    return row ? linkFrom(row) : undefined
  }

  /** The open workspace here linked to one there, by that one's key. */
  async withOther(otherKey: string): Promise<LinkedWorkspace | undefined> {
    const row = await this.#db.q
      .selectFrom('linked_workspace')
      .selectAll()
      .where('other_key', '=', normaliseUuid(otherKey))
      .where('ended', 'is', null)
      .executeTakeFirst()
    return row ? linkFrom(row) : undefined
  }

  /** Every link of an open workspace, by the workspace's key, without what was agreed. */
  async openLinks(): Promise<Map<string, { site: LinkedSite; otherKey: string; name: string }>> {
    const rows = await this.#db.q
      .selectFrom('linked_workspace')
      .select([
        'workspace_key',
        'other_key',
        'other_name',
        'site_name',
        'site_address',
        'site_environment',
      ])
      .where('ended', 'is', null)
      .execute()
    return new Map(
      rows.map((row) => [
        normaliseUuid(String(row.workspace_key)),
        { site: siteFrom(row), otherKey: String(row.other_key), name: String(row.other_name) },
      ]),
    )
  }

  /** The links that ended here and whose other end has not been told. */
  async ended(): Promise<LinkedWorkspace[]> {
    const rows = await this.#db.q
      .selectFrom('linked_workspace')
      .selectAll()
      .where('ended', 'is not', null)
      .orderBy('agreed_at', 'desc')
      .execute()
    return rows.map(linkFrom)
  }

  /** What came in from the other end and is not settled. */
  async conflictsOf(workspaceId: number): Promise<{ site: string; items: LinkedConflict[] }> {
    const row = await this.#db.q
      .selectFrom('linked_workspace')
      .select(['site_name', 'conflicts'])
      .where('workspace_id', '=', workspaceId)
      .executeTakeFirst()
    return {
      site: String(row?.site_name ?? ''),
      items: row?.conflicts ? (JSON.parse(String(row.conflicts)) as LinkedConflict[]) : [],
    }
  }

  /** Links a workspace, or records what its link agreed since. */
  async save(link: {
    workspace: { id: number; key: string }
    site: LinkedSite
    otherKey: string
    otherName: string
    revision: number
    agreed: LinkedState
    conflicts: readonly LinkedConflict[]
    toBring: number
  }): Promise<void> {
    const now = DbDate.toDb(new Date())
    const key = normaliseUuid(link.workspace.key)
    const values = {
      workspace_id: link.workspace.id,
      site_name: link.site.name.slice(0, 255),
      site_address: link.site.address,
      site_environment: link.site.environment,
      other_key: normaliseUuid(link.otherKey),
      other_name: link.otherName.slice(0, 255),
      revision: link.revision,
      agreed: JSON.stringify(link.agreed),
      conflicts: link.conflicts.length > 0 ? JSON.stringify(link.conflicts) : null,
      to_bring: link.toBring,
      agreed_at: now,
      ended: null,
      ended_name: null,
      ended_people: null,
    }
    await this.#db.transaction(async (tx) => {
      const found = await tx.q
        .selectFrom('linked_workspace')
        .select('workspace_key')
        .where('workspace_key', '=', key)
        .executeTakeFirst()
      if (found)
        await tx.q
          .updateTable('linked_workspace')
          .set(values)
          .where('workspace_key', '=', key)
          .execute()
      else
        await tx.q
          .insertInto('linked_workspace')
          .values({ workspace_key: key, linked_at: now, ...values })
          .execute()
    })
  }

  /** What is still unsettled, once some of it is. */
  async setConflicts(workspaceKey: string, conflicts: readonly LinkedConflict[]): Promise<void> {
    await this.#db.q
      .updateTable('linked_workspace')
      .set({ conflicts: conflicts.length > 0 ? JSON.stringify(conflicts) : null })
      .where('workspace_key', '=', normaliseUuid(workspaceKey))
      .execute()
  }

  /** A linked workspace merged or discarded: kept, without its content, until the other end is told. */
  async end(workspace: { id: number; name: string } & LinkPeople, how: LinkEnd): Promise<void> {
    await this.#db.q
      .updateTable('linked_workspace')
      .set({
        workspace_id: null,
        ended: how,
        ended_name: workspace.name,
        ended_people: JSON.stringify({
          ownerKey: workspace.ownerKey,
          memberKeys: workspace.memberKeys,
          groupKeys: workspace.groupKeys,
        }),
        agreed: JSON.stringify(NOTHING_AGREED),
        conflicts: null,
        to_bring: 0,
      })
      .where('workspace_id', '=', workspace.id)
      .execute()
  }

  async remove(workspaceKey: string): Promise<void> {
    await this.#db.q
      .deleteFrom('linked_workspace')
      .where('workspace_key', '=', normaliseUuid(workspaceKey))
      .execute()
  }
}

const siteFrom = (row: Record<string, unknown>): LinkedSite => ({
  name: String(row.site_name),
  address: row.site_address === null ? null : String(row.site_address),
  environment: row.site_environment === null ? null : String(row.site_environment),
})

function linkFrom(row: Record<string, unknown>): LinkedWorkspace {
  return {
    workspaceKey: normaliseUuid(String(row.workspace_key)),
    workspaceId: row.workspace_id === null ? null : Number(row.workspace_id),
    site: siteFrom(row),
    otherKey: normaliseUuid(String(row.other_key)),
    otherName: String(row.other_name),
    revision: Number(row.revision),
    agreed: JSON.parse(String(row.agreed)) as LinkedState,
    conflicts: row.conflicts ? (JSON.parse(String(row.conflicts)) as LinkedConflict[]) : [],
    toBring: Number(row.to_bring),
    linkedAt: DbDate.fromDb(row.linked_at) ?? new Date(0),
    agreedAt: DbDate.fromDb(row.agreed_at) ?? new Date(0),
    ...(row.ended
      ? {
          ended: {
            how: String(row.ended) === 'merged' ? ('merged' as const) : ('discarded' as const),
            name: String(row.ended_name ?? ''),
            people: JSON.parse(String(row.ended_people ?? '{}')) as LinkPeople,
          },
        }
      : {}),
  }
}
