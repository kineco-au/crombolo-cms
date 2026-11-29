/**
 * What each extension owns (story 459): its root page, and the pages and types its
 * package ships, by key. Recorded at install and upgrade; marked removed when it is
 * removed, a type kept that way until nothing in the recycle bin is of it.
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'

export type ExtensionItemKind = 'root' | 'page' | 'content-type' | 'media-type' | 'data-type'

/** The kinds that are types, which a removal keeps until the bin holds none of their content. */
export const EXTENSION_TYPE_KINDS: readonly ExtensionItemKind[] = [
  'content-type',
  'media-type',
  'data-type',
]

export interface ExtensionItem {
  extensionId: string
  extensionName: string
  packageName: string
  kind: ExtensionItemKind
  key: string
  alias: string | null
  /** The root's path: `/shop`. Null for anything else. */
  path: string | null
  recordedAt: Date
  removedAt: Date | null
}

export interface ExtensionOwner {
  id: string
  name: string
  packageName: string
}

type Row = {
  extension_id: string
  extension_name: string
  package_name: string
  kind: string
  item_key: string
  alias: string | null
  path: string | null
  recorded_at: unknown
  removed_at: unknown
}

const fromRow = (row: Row): ExtensionItem => ({
  extensionId: String(row.extension_id),
  extensionName: String(row.extension_name),
  packageName: String(row.package_name),
  kind: row.kind as ExtensionItemKind,
  key: normaliseUuid(String(row.item_key)),
  alias: row.alias ?? null,
  path: row.path ?? null,
  recordedAt: DbDate.fromDb(row.recorded_at as string) as Date,
  removedAt: row.removed_at ? (DbDate.fromDb(row.removed_at as string) as Date) : null,
})

export class ExtensionItemRepository {
  #db: Db
  constructor(db: Db) {
    this.#db = db
  }

  #select() {
    return this.#db.q
      .selectFrom('extension_item')
      .select([
        'extension_id',
        'extension_name',
        'package_name',
        'kind',
        'item_key',
        'alias',
        'path',
        'recorded_at',
        'removed_at',
      ])
  }

  /**
   * Records what an install or upgrade left the extension owning: each item is its own
   * again, and an item of these kinds it no longer ships is forgotten.
   */
  async record(
    owner: ExtensionOwner,
    items: ReadonlyArray<{
      kind: ExtensionItemKind
      key: string
      alias?: string | null
      path?: string | null
    }>,
    kinds: readonly ExtensionItemKind[],
  ): Promise<void> {
    const at = DbDate.toDb(new Date())
    const keep = new Set(items.map((item) => `${item.kind}|${normaliseUuid(item.key)}`))
    for (const row of await this.of(owner.id, { removed: true }))
      if (kinds.includes(row.kind) && !keep.has(`${row.kind}|${row.key}`))
        await this.#db.q
          .deleteFrom('extension_item')
          .where('extension_id', '=', owner.id)
          .where('kind', '=', row.kind)
          .where('item_key', '=', row.key)
          .execute()
    for (const item of items) {
      const values = {
        extension_name: owner.name,
        package_name: owner.packageName,
        alias: item.alias ?? null,
        path: item.path ?? null,
        recorded_at: at,
        removed_at: null,
      }
      await this.#db.q
        .insertInto('extension_item')
        .values({
          extension_id: owner.id,
          kind: item.kind,
          item_key: normaliseUuid(item.key),
          ...values,
        })
        .onConflict((conflict) =>
          conflict.columns(['extension_id', 'kind', 'item_key']).doUpdateSet(values),
        )
        .execute()
    }
  }

  /** An extension's items; those its removal left only when asked. */
  async of(extensionId: string, options: { removed?: boolean } = {}): Promise<ExtensionItem[]> {
    let query = this.#select().where('extension_id', '=', extensionId)
    if (!options.removed) query = query.where('removed_at', 'is', null)
    return (await query.orderBy('kind').orderBy('item_key').execute()).map(fromRow)
  }

  /** The installed extension that owns an item, if one does. */
  async ownerOf(key: string): Promise<ExtensionItem | undefined> {
    const rows = await this.#select()
      .where('item_key', '=', normaliseUuid(key))
      .where('removed_at', 'is', null)
      .execute()
    return rows.map(fromRow)[0]
  }

  /** Every installed extension's root. */
  async roots(): Promise<ExtensionItem[]> {
    return (
      await this.#select().where('kind', '=', 'root').where('removed_at', 'is', null).execute()
    ).map(fromRow)
  }

  /** Story 462: the installed extension owning each of these items, by item key. */
  async ownersOf(keys: Iterable<string>): Promise<Map<string, ExtensionItem>> {
    const wanted = [...new Set([...keys].map(normaliseUuid))]
    const out = new Map<string, ExtensionItem>()
    for (let i = 0; i < wanted.length; i += 500) {
      const rows = await this.#select()
        .where('item_key', 'in', wanted.slice(i, i + 500))
        .where('removed_at', 'is', null)
        .execute()
      for (const item of rows.map(fromRow)) if (!out.has(item.key)) out.set(item.key, item)
    }
    return out
  }

  /** Marks everything an extension owns as removed: its types wait for the bin to empty. */
  async remove(extensionId: string): Promise<void> {
    await this.#db.q
      .updateTable('extension_item')
      .set({ removed_at: DbDate.toDb(new Date()) })
      .where('extension_id', '=', extensionId)
      .where('removed_at', 'is', null)
      .execute()
  }

  /** The types removed extensions left, waiting for the bin to hold none of their content. */
  async removedTypes(): Promise<ExtensionItem[]> {
    return (
      await this.#select()
        .where('removed_at', 'is not', null)
        .where('kind', 'in', [...EXTENSION_TYPE_KINDS])
        .execute()
    ).map(fromRow)
  }

  /** Forgets items for good: a removed type once it has gone, or a removed extension's pages. */
  async forget(extensionId: string, items: ReadonlyArray<{ kind: string; key: string }>) {
    for (const item of items)
      await this.#db.q
        .deleteFrom('extension_item')
        .where('extension_id', '=', extensionId)
        .where('kind', '=', item.kind)
        .where('item_key', '=', normaliseUuid(item.key))
        .execute()
  }
}
