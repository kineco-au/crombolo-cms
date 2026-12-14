/**
 * The shop's handles (story 570): what a Product catalogue answers at, and what the
 * sitemap lists, without asking the shop. Ids and handles only.
 */
import type { CommerceKind } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'

export interface CommerceHandleRow {
  kind: CommerceKind
  id: string
  handle: string
}

/** A handle that changed for an id the index knew. */
export interface CommerceRename {
  kind: CommerceKind
  id: string
  from: string
  to: string
}

const lower = (handle: string) => handle.trim().toLowerCase()

export class CommerceHandleRepository {
  constructor(private readonly db: Db) {}

  /** The item a handle names, or undefined. */
  async byHandle(kind: CommerceKind, handle: string): Promise<CommerceHandleRow | undefined> {
    const row = await this.db.q
      .selectFrom('commerce_handle')
      .select(['kind', 'id', 'handle'])
      .where('kind', '=', kind)
      .where('handle', '=', lower(handle))
      .executeTakeFirst()
    return row ? { kind: row.kind as CommerceKind, id: row.id, handle: row.handle } : undefined
  }

  async byId(kind: CommerceKind, id: string): Promise<CommerceHandleRow | undefined> {
    const row = await this.db.q
      .selectFrom('commerce_handle')
      .select(['kind', 'id', 'handle'])
      .where('kind', '=', kind)
      .where('id', '=', id)
      .executeTakeFirst()
    return row ? { kind: row.kind as CommerceKind, id: row.id, handle: row.handle } : undefined
  }

  /** Every id's handle of a kind, for addresses a snapshot computes. */
  async handlesById(kind: CommerceKind): Promise<Map<string, string>> {
    const rows = await this.db.q
      .selectFrom('commerce_handle')
      .select(['id', 'handle'])
      .where('kind', '=', kind)
      .execute()
    return new Map(rows.map((r) => [r.id, r.handle]))
  }

  async count(kind: CommerceKind): Promise<number> {
    const row = await this.db.q
      .selectFrom('commerce_handle')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('kind', '=', kind)
      .executeTakeFirst()
    return Number(row?.n ?? 0)
  }

  /** A page of handles in handle order, for the sitemap. */
  async page(kind: CommerceKind, skip: number, take: number): Promise<CommerceHandleRow[]> {
    const rows = await this.db.q
      .selectFrom('commerce_handle')
      .select(['kind', 'id', 'handle'])
      .where('kind', '=', kind)
      .orderBy('handle')
      .offset(skip)
      .limit(take)
      .execute()
    return rows.map((r) => ({ kind: r.kind as CommerceKind, id: r.id, handle: r.handle }))
  }

  /**
   * Writes what the shop answered for these items, stamped now; answers each handle that
   * changed for an id already known.
   */
  async put(items: readonly CommerceHandleRow[], now = new Date()): Promise<CommerceRename[]> {
    const renames: CommerceRename[] = []
    for (const item of items) {
      const handle = lower(item.handle)
      const known = await this.byId(item.kind, item.id)
      if (known && known.handle !== handle)
        renames.push({ kind: item.kind, id: item.id, from: known.handle, to: handle })
      // A handle another id held is that id's no longer.
      await this.db.q
        .deleteFrom('commerce_handle')
        .where('kind', '=', item.kind)
        .where('handle', '=', handle)
        .where('id', '!=', item.id)
        .execute()
      if (known)
        await this.db.q
          .updateTable('commerce_handle')
          .set({ handle, seen_at: DbDate.toDb(now) })
          .where('kind', '=', item.kind)
          .where('id', '=', item.id)
          .execute()
      else
        await this.db.q
          .insertInto('commerce_handle')
          .values({ kind: item.kind, id: item.id, handle, seen_at: DbDate.toDb(now) })
          .execute()
    }
    return renames
  }

  /** Takes items out, by id. */
  async remove(kind: CommerceKind, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return
    await this.db.q
      .deleteFrom('commerce_handle')
      .where('kind', '=', kind)
      .where('id', 'in', [...ids])
      .execute()
  }

  /** Takes out every item of a kind not seen since `since`: what a full read did not answer. */
  async removeUnseen(kind: CommerceKind, since: Date): Promise<number> {
    const done = await this.db.q
      .deleteFrom('commerce_handle')
      .where('kind', '=', kind)
      .where('seen_at', '<', DbDate.toDb(since))
      .executeTakeFirst()
    return Number(done.numDeletedRows ?? 0)
  }
}
