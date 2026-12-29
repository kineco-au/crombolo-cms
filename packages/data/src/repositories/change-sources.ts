/**
 * Where site bundles staged as changes come from (story 399). A source's base is the
 * bundle's items as its last merged staging carried them; a workspace staged from a
 * source holds what it staged until it merges, when that becomes the source's base, or
 * is discarded, when the base stays as it was. docs/changes.md.
 */
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import type { BroughtItems } from './content-applied.ts'

/** Story 980: what the source of a workspace an undo is held in begins with; the rest is the change's id. */
export const UNDO_SOURCE = 'undo:'

export class ChangeSourceRepository {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  /** The source's base, as text, when a staging from it has merged. */
  async base(name: string): Promise<string | undefined> {
    const row = await this.#db.q
      .selectFrom('change_source')
      .select('snapshot')
      .where('name', '=', name)
      .executeTakeFirst()
    return row ? String(row.snapshot) : undefined
  }

  /** Every open workspace a source was staged into, oldest first (story 658). */
  async stagedAllFrom(name: string): Promise<number[]> {
    const rows = await this.#db.q
      .selectFrom('change_source_staged as s')
      .innerJoin('workspace as w', 'w.id', 's.workspace_id')
      .select('s.workspace_id')
      .where('s.source', '=', name)
      .where('w.state', '=', 'open')
      .orderBy('s.workspace_id')
      .execute()
    return rows.map((row) => Number(row.workspace_id))
  }

  /** Story 834: what a workspace was last staged from, and what that staging carried. */
  async stagedIn(workspaceId: number): Promise<{ source: string; snapshot: string } | undefined> {
    const row = await this.#db.q
      .selectFrom('change_source_staged')
      .select(['source', 'snapshot'])
      .where('workspace_id', '=', workspaceId)
      .executeTakeFirst()
    return row ? { source: String(row.source), snapshot: String(row.snapshot) } : undefined
  }

  /** Story 980: what publishing a workspace has the next import remember. */
  async broughtIn(workspaceId: number): Promise<BroughtItems> {
    const held = await this.stagedIn(workspaceId)
    if (!held) return {}
    const { undone, brought } = JSON.parse(held.snapshot) as {
      undone?: BroughtItems
      brought?: BroughtItems
    }
    return { ...undone, ...brought }
  }

  /** What a workspace holds, staged from the source: its base once the workspace merges. */
  async staged(workspaceId: number, name: string, snapshot: string): Promise<void> {
    await this.#db.q
      .deleteFrom('change_source_staged')
      .where('workspace_id', '=', workspaceId)
      .execute()
    await this.#db.q
      .insertInto('change_source_staged')
      .values({ workspace_id: workspaceId, source: name, snapshot })
      .execute()
  }

  /** A workspace merged: what it staged from a source becomes that source's base. */
  async merged(workspaceId: number): Promise<void> {
    const row = await this.#db.q
      .selectFrom('change_source_staged')
      .select(['source', 'snapshot'])
      .where('workspace_id', '=', workspaceId)
      .executeTakeFirst()
    if (!row) return
    const name = String(row.source)
    // Story 877: of an import only that it was published is asked, by its file.
    const snapshot = String(row.snapshot)
    const kept = name.startsWith('import:') && 'staged' in JSON.parse(snapshot) ? '{}' : snapshot
    if (name.startsWith(UNDO_SOURCE)) {
      await this.#let(workspaceId)
      return
    }
    const now = DbDate.toDb(new Date())
    await this.#db.q.deleteFrom('change_source').where('name', '=', name).execute()
    await this.#db.q
      .insertInto('change_source')
      .values({ name, snapshot: kept, updated_at: now })
      .execute()
    await this.#let(workspaceId)
  }

  async #let(workspaceId: number): Promise<void> {
    await this.#db.q
      .deleteFrom('change_source_staged')
      .where('workspace_id', '=', workspaceId)
      .execute()
  }
}
