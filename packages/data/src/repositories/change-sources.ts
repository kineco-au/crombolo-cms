/**
 * Where site bundles staged as changes come from (story 399). A source's base is the
 * bundle's items as its last merged staging carried them; a workspace staged from a
 * source holds what it staged until it merges, when that becomes the source's base, or
 * is discarded, when the base stays as it was. docs/changes.md.
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import type { BroughtItems } from './content-applied.ts'

/** Story 980: what the source of a workspace an undo is held in begins with; the rest is the change's id. */
export const UNDO_SOURCE = 'undo:'

/** A change another one names. */
export interface ChangeNamed {
  id: string
  name: string | null
}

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
    // Story 1119: of an undo, the change it is, so that each of the two can name the other.
    const base = name.startsWith(UNDO_SOURCE) ? await this.#keyOf(workspaceId) : kept
    const now = DbDate.toDb(new Date())
    await this.#db.q.deleteFrom('change_source').where('name', '=', name).execute()
    await this.#db.q
      .insertInto('change_source')
      .values({ name, snapshot: base, updated_at: now })
      .execute()
    await this.#let(workspaceId)
  }

  async #keyOf(workspaceId: number): Promise<string> {
    const { key } = await this.#db.q
      .selectFrom('workspace')
      .select('key')
      .where('id', '=', workspaceId)
      .executeTakeFirstOrThrow()
    return normaliseUuid(String(key))
  }

  /**
   * Story 1119: the change each undoes, published or not, and the published change that undid it,
   * for as long as that one stands. docs/changes.md, "An undo is a change to publish".
   */
  async undos(
    list: ReadonlyArray<{ id: string; workspaceKey?: string | null }>,
  ): Promise<Map<string, { undoes?: ChangeNamed; undoneBy?: ChangeNamed }>> {
    const out = new Map<string, { undoes?: ChangeNamed; undoneBy?: ChangeNamed }>()
    const undoes = await this.#undoneFrom(list.flatMap(({ workspaceKey }) => workspaceKey ?? []))
    const undoneBy = await this.#standing(list.map(({ id }) => id))
    for (const { id, workspaceKey } of list) {
      const of = workspaceKey ? undoes.get(normaliseUuid(workspaceKey)) : undefined
      const by = undoneBy.get(normaliseUuid(id))
      if (of || by) out.set(id, { ...(of ? { undoes: of } : {}), ...(by ? { undoneBy: by } : {}) })
    }
    return out
  }

  /** By the key of a workspace that is an undo, the change it undoes. */
  async #undoneFrom(workspaces: string[]): Promise<Map<string, ChangeNamed>> {
    if (workspaces.length === 0) return new Map()
    const keys = workspaces.map((key) => normaliseUuid(key))
    const published = await this.#db.q
      .selectFrom('change_source')
      .select(['name as source', 'snapshot as key'])
      .where('name', 'like', `${UNDO_SOURCE}%`)
      .where('snapshot', 'in', keys)
      .execute()
    const waiting = await this.#db.q
      .selectFrom('change_source_staged as s')
      .innerJoin('workspace as w', 'w.id', 's.workspace_id')
      .select(['s.source', 'w.key'])
      .where('s.source', 'like', `${UNDO_SOURCE}%`)
      .where('w.key', 'in', keys)
      .execute()
    const made = [...published, ...waiting].map(({ source, key }) => ({
      key: normaliseUuid(String(key)),
      id: String(source).slice(UNDO_SOURCE.length),
    }))
    if (made.length === 0) return new Map()
    const runs = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(['id', 'name'])
      .where(
        'id',
        'in',
        made.map(({ id }) => id),
      )
      .execute()
    const names = new Map(runs.map(({ id, name }) => [normaliseUuid(id), name]))
    return new Map(
      made.flatMap(({ key, id }) => {
        const name = names.get(id)
        return name === undefined ? [] : [[key, { id, name }]]
      }),
    )
  }

  /** By a change's id, the undo of it that was published and has not itself been undone. */
  async #standing(changes: string[]): Promise<Map<string, ChangeNamed>> {
    if (changes.length === 0) return new Map()
    const rows = await this.#db.q
      .selectFrom('change_source')
      .select(['name', 'snapshot'])
      .where(
        'name',
        'in',
        changes.map((id) => `${UNDO_SOURCE}${normaliseUuid(id)}`),
      )
      .execute()
    if (rows.length === 0) return new Map()
    const runs = await this.#db.q
      .selectFrom('content_transfer_run')
      .select(['id', 'name', 'status', 'workspace_key'])
      .where(
        'workspace_key',
        'in',
        rows.map(({ snapshot }) => snapshot),
      )
      .execute()
    const undone = await this.#standing(runs.map(({ id }) => id))
    const byWorkspace = new Map(
      runs
        .filter(({ id, status }) => status !== 'reverted' && !undone.has(normaliseUuid(id)))
        .map((run) => [normaliseUuid(String(run.workspace_key)), run]),
    )
    return new Map(
      rows.flatMap(({ name, snapshot }) => {
        const run = byWorkspace.get(snapshot)
        return run
          ? [[name.slice(UNDO_SOURCE.length), { id: normaliseUuid(run.id), name: run.name }]]
          : []
      }),
    )
  }

  async #let(workspaceId: number): Promise<void> {
    await this.#db.q
      .deleteFrom('change_source_staged')
      .where('workspace_id', '=', workspaceId)
      .execute()
  }
}
