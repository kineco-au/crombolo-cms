/**
 * Story 1117: when the pages a workspace puts up come down again, and the change made as it is
 * published to take them down. The rules are the server's (`packages/server/src/workspace-until.ts`).
 * docs/workspaces.md, "Until a time".
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { rowLock } from '../query.ts'
import { inChunks } from '../read-ahead.ts'

export interface WorkspaceUntil {
  at: Date
  /** The key of whoever set it, whose change takes the pages down. */
  by: string
}

/** A page that was not live and is, with the languages; null for one that has none. */
export interface PutUp {
  key: string
  name: string
  cultures: string[] | null
}

/** Of a change that takes down what another put up. */
export interface TakesDown {
  /** The key of the workspace that put them up. */
  of: string
  pages: PutUp[]
  /** The pages passed over as it was published; null until then. */
  over: string[] | null
}

type Row = Record<string, unknown>

/** What a workspace with no time to unpublish has. */
export const NO_UNTIL = { until_at: null, until_by: null, until_with: null } as const

/**
 * The time of an open workspace. It goes with what it was set with, its time or the request it was
 * sent in: one taken off by an older server beside this one takes it off too. Pure.
 */
export function untilOf(row: Row, request?: string): WorkspaceUntil | undefined {
  const at = DbDate.fromDb(row.until_at)
  if (!at || !row.until_with) return undefined
  const goes = row.until_with === row.go_live_token || row.until_with === request
  return goes ? { at, by: normaliseUuid(String(row.until_by)) } : undefined
}

export function takesDownOf(row: Row): TakesDown | undefined {
  if (!row.until_of) return undefined
  const held = JSON.parse(String(row.until_pages ?? '{}')) as { pages?: PutUp[]; over?: string[] }
  return {
    of: normaliseUuid(String(row.until_of)),
    pages: held.pages ?? [],
    over: held.over ?? null,
  }
}

/** One published with a time whose second change is not made yet. */
export interface UntilToMake {
  id: number
  key: string
  name: string
  until: WorkspaceUntil
  /** Null where the server that published it noted nothing: it knew no such time. */
  pages: PutUp[] | null
}

/** The key of the second change made as this was published; undefined for none. Pure. */
export const untilMadeOf = (row: Row): string | undefined =>
  row.until_made && row.until_made !== 'none' ? String(row.until_made) : undefined

export class WorkspaceUntilRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  /** Gives it the time, going with `where`: a time's token, or a request's key. */
  async set(id: number, until: WorkspaceUntil, where: string): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({
        until_at: DbDate.toDb(until.at),
        until_by: normaliseUuid(until.by),
        until_with: where,
      })
      .where('id', '=', id)
      .execute()
  }

  /** Takes it off; with `where`, only what goes with that. */
  async clear(id: number, where?: string): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set(NO_UNTIL)
      .where('id', '=', id)
      .$if(where !== undefined, (q) => q.where('until_with', '=', where as string))
      .execute()
  }

  /**
   * What a workspace put up, on the transaction that publishes it: with `until`, the time it was
   * published with, or none with null. Its own otherwise.
   */
  async published(
    id: number,
    pages: readonly PutUp[],
    until: WorkspaceUntil | null | undefined,
  ): Promise<void> {
    const kept = until === undefined ? await this.#kept(id) : until
    await this.#db.q
      .updateTable('workspace')
      .set(
        kept && pages.length > 0
          ? {
              until_at: DbDate.toDb(kept.at),
              until_by: normaliseUuid(kept.by),
              until_with: 'published',
              until_pages: JSON.stringify({ pages }),
            }
          : NO_UNTIL,
      )
      .where('id', '=', id)
      .execute()
  }

  async #kept(id: number): Promise<WorkspaceUntil | undefined> {
    const row = await this.#db.q
      .selectFrom('workspace')
      .select(['until_at', 'until_by', 'until_with', 'go_live_token'])
      .where('id', '=', id)
      .executeTakeFirst()
    if (!row?.until_at) return undefined
    const request = await this.#db.q
      .selectFrom('workspace_request')
      .select('key')
      .where('workspace_id', '=', id)
      .where('key', '=', String(row.until_with))
      .where('state', 'in', ['waiting', 'approved'])
      .executeTakeFirst()
    return untilOf(row, request?.key)
  }

  /** Those of a change that takes pages down that were gone or down already as it was published. */
  async passedOver(id: number, down: TakesDown, over: readonly string[]): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({ until_pages: JSON.stringify({ pages: down.pages, over }) })
      .where('id', '=', id)
      .execute()
  }

  /** The workspaces published with a time whose second change is still to be made. */
  async toMake(): Promise<number[]> {
    const rows = await this.#db.q
      .selectFrom('workspace')
      .select('id')
      .where('state', '=', 'merged')
      .where('until_at', 'is not', null)
      .where('until_made', 'is', null)
      .orderBy('id')
      .execute()
    return rows.map((row) => Number(row.id))
  }

  /** One of those under its row's lock; undefined where another made it, or it has none. */
  async locked(id: number): Promise<UntilToMake | undefined> {
    const row = await this.#db.q
      .selectFrom('workspace')
      .selectAll()
      .where('id', '=', id)
      .$call(rowLock(this.#db, 'update'))
      .executeTakeFirst()
    const at = row?.state === 'merged' && !row.until_made && DbDate.fromDb(row.until_at)
    if (!row || !at) return undefined
    const pages = row.until_pages
      ? (JSON.parse(String(row.until_pages)) as { pages: PutUp[] }).pages
      : null
    if (!pages && !(await this.#wentWith(id, String(row.until_with), row.go_live_token))) {
      await this.clear(id)
      return undefined
    }
    return {
      id,
      key: normaliseUuid(String(row.key)),
      name: String(row.name),
      until: { at, by: normaliseUuid(String(row.until_by)) },
      pages,
    }
  }

  /** Whether an older server published it as it was given the time. */
  async #wentWith(id: number, where: string, token: string | null): Promise<boolean> {
    if (where === token) return true
    const request = await this.#db.q
      .selectFrom('workspace_request')
      .select('id')
      .where('workspace_id', '=', id)
      .where('key', '=', where)
      .where('state', '=', 'merged')
      .executeTakeFirst()
    return request !== undefined
  }

  /** Has `second` take down `pages`, passing over what is gone or down by then, as what `first` put up. */
  async takesDown(
    first: { key: string },
    second: { id: number; pages: readonly PutUp[] },
  ): Promise<void> {
    await this.#db.q
      .updateTable('workspace')
      .set({ until_of: first.key, until_pages: JSON.stringify({ pages: second.pages }) })
      .where('id', '=', second.id)
      .execute()
  }

  /**
   * What open changes are to take down that was deleted for good and is live in Main again under its
   * key: deleting it took it out of the change too.
   */
  async madeAgain(only?: number): Promise<Array<{ id: number; pages: PutUp[] }>> {
    const rows = await this.#db.q
      .selectFrom('workspace as w')
      .select(['w.id', 'w.until_of', 'w.until_pages'])
      .where('w.state', '=', 'open')
      .where('w.change_only', '=', this.#db.dialect.boolValue(true) as boolean)
      .where('w.until_of', 'is not', null)
      .$if(only !== undefined, (q) => q.where('w.id', '=', only as number))
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('workspace_pending as p')
            .select('p.id')
            .whereRef('p.workspace_id', '=', 'w.id')
            .where('p.kind', '=', 'gone'),
        ),
      )
      .orderBy('w.id')
      .execute()
    const out: Array<{ id: number; pages: PutUp[] }> = []
    for (const row of rows) {
      const id = Number(row.id)
      const listed = takesDownOf(row)?.pages ?? []
      const back = new Set<string>()
      for (const keys of inChunks(listed.map(({ key }) => normaliseUuid(key))))
        for (const { unique_id } of await this.#db.q
          .selectFrom('node as n')
          .innerJoin('document as d', 'd.node_id', 'n.id')
          .leftJoin('workspace_document as wd', (join) =>
            join.onRef('wd.node_id', '=', 'n.id').on('wd.workspace_id', '=', id),
          )
          .select('n.unique_id')
          .where('n.unique_id', 'in', keys)
          .where('n.workspace_id', 'is', null)
          .where('n.trashed', '=', this.#db.dialect.boolValue(false) as boolean)
          .where('wd.node_id', 'is', null)
          .where('d.published', '=', this.#db.dialect.boolValue(true) as boolean)
          .execute())
          back.add(normaliseUuid(String(unique_id)))
      const pages = listed.filter(({ key }) => back.has(normaliseUuid(key)))
      if (pages.length > 0) out.push({ id, pages })
    }
    return out
  }

  /** Says the second change of `first` is made: `second`, which takes down `pages`. */
  async made(
    first: { id: number; key: string },
    second?: { id: number; pages: readonly PutUp[]; key: string },
  ): Promise<void> {
    if (second) await this.takesDown(first, second)
    await this.#db.q
      .updateTable('workspace')
      .set({ until_made: second?.key ?? 'none' })
      .where('id', '=', first.id)
      .execute()
  }
}
