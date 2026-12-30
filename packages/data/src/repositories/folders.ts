/**
 * Folders in the settings trees: nodes of a container object type whose only
 * data is a name. Files place types in them by `folder = "A/B"`; the sync makes
 * the path exist; the backoffice's folder actions rewrite the files.
 */

import type { Page } from '@crombolo/core'
import { normaliseUuid, SystemNodes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { inChunks } from '../read-ahead.ts'
import { assertOutOfBin } from './binned-types.ts'
import { InvalidParentError } from './documents.ts'
import { languagesDown } from './languages-down.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { keepFromBin, keepFromDelete, putBackMade } from './workspace-lost-places.ts'

export interface FolderModel {
  key: string
  name: string
  parentKey: string | null
  isTrashed: boolean
}

export class FolderRepository {
  #db: Db
  #nodes: NodeRepository
  #objectType: string
  /** The object type of the things the folders hold, for emptiness checks. */
  #itemType: string

  constructor(db: Db, containerObjectType: string, itemObjectType: string) {
    this.#db = db
    this.#nodes = new NodeRepository(db)
    this.#objectType = containerObjectType
    this.#itemType = itemObjectType
  }

  async byKey(key: string): Promise<FolderModel | undefined> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== this.#objectType) return undefined
    return this.#toModel(node)
  }

  async #toModel(node: NodeRow): Promise<FolderModel> {
    const parent = node.parentId > 0 ? await this.#nodes.byId(node.parentId) : undefined
    return {
      key: node.key,
      name: node.text ?? '',
      parentKey: parent && parent.objectType === this.#objectType ? parent.key : null,
      isTrashed: node.trashed,
    }
  }

  /** Refused in a folder that is in the recycle bin. */
  async create(init: {
    key?: string
    name: string
    parentKey: string | null
  }): Promise<FolderModel> {
    const parent = init.parentKey ? await this.#nodes.byKey(init.parentKey) : undefined
    if (init.parentKey && parent?.objectType !== this.#objectType)
      throw new InvalidParentError('The parent could not be found.')
    if (parent?.trashed) throw new InvalidParentError('The parent is in the recycle bin.')
    const parentId = parent?.id ?? SystemNodes.Root
    const node = await this.#nodes.create({
      key: init.key,
      parentId,
      objectType: this.#objectType,
      text: init.name,
    })
    return this.#toModel(node)
  }

  async rename(key: string, name: string): Promise<boolean> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== this.#objectType) return false
    await this.#nodes.rename(node.id, name)
    return true
  }

  /** Moves a folder, and all it holds, into another or to the top level: one in the recycle bin comes out. */
  async move(
    key: string,
    parentKey: string | null,
    options: { typesLater?: boolean | undefined } = {},
  ): Promise<'moved' | 'not-found' | 'target-not-found' | 'target-in-bin' | 'below-itself'> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== this.#objectType) return 'not-found'
    const target = parentKey ? await this.#nodes.byKey(parentKey) : undefined
    if (parentKey && target?.objectType !== this.#objectType) return 'target-not-found'
    if (target && `${target.path},`.startsWith(`${node.path},`)) return 'below-itself'
    if (target?.trashed) return 'target-in-bin'
    if (node.trashed) {
      if (!options.typesLater) await assertOutOfBin(this.#db, node)
      await this.#outOfBin(node)
    }
    await this.#nodes.move(node.id, target?.id ?? SystemNodes.Root)
    if (node.trashed) await putBackMade(this.#db, node)
    return 'moved'
  }

  /** Deletes an empty folder; 'not-empty' when anything is still inside. */
  async delete(key: string): Promise<'deleted' | 'not-empty' | 'not-found'> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== this.#objectType) return 'not-found'
    const inside = await this.#nodes.childrenOf(node.id, [this.#objectType, this.#itemType], 0, 1)
    if (inside.total > 0) return 'not-empty'
    // A deleted type still kept in it (story 903) is in no list: it goes to the top level.
    const kept = await this.#db.q
      .selectFrom('node')
      .select('id')
      .where('parent_id', '=', node.id)
      .where('node_object_type', '=', this.#itemType)
      .where('trashed', '=', this.#db.dialect.boolValue(false))
      .execute()
    for (const { id } of kept) await this.#nodes.move(Number(id), SystemNodes.Root)
    await keepFromDelete(this.#db, { ids: [node.id] })
    await this.#nodes.delete(node.id)
    return 'deleted'
  }

  /** Whether anything outside the recycle bin is still inside. */
  async holdsAnything(key: string): Promise<boolean> {
    const node = await this.#nodes.byKey(key)
    if (!node) return false
    const inside = await this.#nodes.childrenOf(node.id, [this.#objectType, this.#itemType], 0, 1)
    return inside.total > 0
  }

  /** Whether an item of Main's is in the folder, or in one below it. */
  async holdsItems(key: string): Promise<boolean> {
    const node = await this.#nodes.byKey(key)
    if (!node) return false
    const inside = await this.#db.q
      .selectFrom('node')
      .select('id')
      .where('path', 'like', `${node.path},%`)
      .where('node_object_type', '=', this.#itemType)
      .limit(1)
      .executeTakeFirst()
    return inside !== undefined
  }

  /** Moves a folder to `bin`: its branch is trashed, and what it holds stays unpublished. */
  async toRecycleBin(key: string, bin: number): Promise<boolean> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== this.#objectType) return false
    if (node.parentId === bin) return true
    await languagesDown(this.#db, node)
    const db = this.#db
    await db.q
      .updateTable('node')
      .set({
        original_parent_id: node.parentId === SystemNodes.Root ? null : node.parentId,
        trashed_date: DbDate.toDb(new Date()),
      })
      .where('id', '=', node.id)
      .execute()
    await db.q
      .updateTable('node')
      .set({ trashed: db.dialect.boolValue(true) as boolean })
      .where((eb) => eb.or([eb('id', '=', node.id), eb('path', 'like', `${node.path},%`)]))
      .execute()
    await db.q
      .updateTable('document')
      .set({
        published: db.dialect.boolValue(false) as boolean,
        edited: db.dialect.boolValue(true) as boolean,
      })
      .where('node_id', 'in', (eb) =>
        eb
          .selectFrom('node')
          .select('id')
          .where((w) => w.or([w('id', '=', node.id), w('path', 'like', `${node.path},%`)])),
      )
      .execute()
    await this.#nodes.move(node.id, bin)
    await keepFromBin(db, node)
    return true
  }

  /**
   * Takes a folder out of the recycle bin, with all in it, to `parentKey` (null: the top level),
   * or back where it was when none is given, as an item is restored.
   */
  async restore(
    key: string,
    parentKey: string | null | undefined,
    options: { typesLater?: boolean | undefined } = {},
  ): Promise<'restored' | 'not-found' | 'invalid'> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== this.#objectType || !node.trashed) return 'not-found'
    const to = parentKey === undefined ? await this.originalParent(key) : parentKey
    const parent = to ? await this.#nodes.byKey(to) : undefined
    if (to && (parent?.objectType !== this.#objectType || parent.trashed)) return 'invalid'
    if (!options.typesLater) await assertOutOfBin(this.#db, node)
    await this.#outOfBin(node)
    await this.#nodes.move(node.id, parent?.id ?? SystemNodes.Root)
    await putBackMade(this.#db, node)
    return 'restored'
  }

  async #outOfBin(node: NodeRow): Promise<void> {
    await languagesDown(this.#db, node)
    await this.#db.q
      .updateTable('node')
      .set({ trashed: this.#db.dialect.boolValue(false) as boolean })
      .where((eb) => eb.or([eb('id', '=', node.id), eb('path', 'like', `${node.path},%`)]))
      .execute()
    await this.#db.q
      .updateTable('node')
      .set({ original_parent_id: null, trashed_date: null })
      .where('id', '=', node.id)
      .execute()
  }

  /** The folder one in the recycle bin was in: null for the top level, or where that is gone. */
  async originalParent(key: string): Promise<string | null | undefined> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== this.#objectType) return undefined
    const { from } = (await this.binned([node.id])).get(node.id) ?? {}
    return from ? ((await this.#nodes.byId(from))?.key ?? null) : null
  }

  /** Since when each is in the recycle bin, and the id of the folder it was in; absent where not recorded. */
  async binned(
    nodeIds: readonly number[],
  ): Promise<Map<number, { at: Date; from: number | null }>> {
    const out = new Map<number, { at: Date; from: number | null }>()
    for (const some of inChunks(nodeIds))
      for (const row of await this.#db.q
        .selectFrom('node')
        .select(['id', 'original_parent_id', 'trashed_date'])
        .where('id', 'in', some)
        .where('trashed_date', 'is not', null)
        .execute()) {
        const at = DbDate.fromDb(row.trashed_date)
        const from = row.original_parent_id
        if (at) out.set(Number(row.id), { at, from: from === null ? null : Number(from) })
      }
    return out
  }

  /** Makes `A/B/C` exist, creating what is missing; returns the leaf's key, or null for an empty path. */
  async ensurePath(names: readonly string[]): Promise<string | null> {
    let parentId: number = SystemNodes.Root
    let key: string | null = null
    for (const name of names) {
      const found = await this.#db.q
        .selectFrom('node')
        .select(['unique_id', 'id'])
        .where('parent_id', '=', parentId)
        .where('node_object_type', '=', this.#objectType)
        .where('text', '=', name)
        .execute()
      if (found[0]) {
        parentId = Number(found[0].id)
        key = String(found[0].unique_id).toLowerCase()
      } else {
        const created = await this.#nodes.create({
          parentId,
          objectType: this.#objectType,
          text: name,
        })
        parentId = created.id
        key = created.key
      }
    }
    return key
  }

  /** Every folder's key by its path, `A/B/C`. */
  async byPath(): Promise<Map<string, string>> {
    const rows = await this.#db.q
      .selectFrom('node')
      .select(['id', 'parent_id', 'text', 'unique_id'])
      .where('node_object_type', '=', this.#objectType)
      .orderBy('id', 'desc')
      .execute()
    const byId = new Map(rows.map((row) => [Number(row.id), row]))
    const out = new Map<string, string>()
    for (const row of rows) {
      const names: string[] = []
      let at: typeof row | undefined = row
      for (let parent = Number(row.id); at; at = byId.get(parent)) {
        names.unshift(at.text ?? '')
        parent = Number(at.parent_id)
        if (parent === SystemNodes.Root)
          out.set(names.join('/'), normaliseUuid(String(row.unique_id)))
      }
    }
    return out
  }

  /** Whether there is a folder at `A/B/C`. */
  async hasPath(names: readonly string[]): Promise<boolean> {
    return (await this.#at(names)) !== undefined
  }

  /** The folder at `A/B/C`. */
  async #at(names: readonly string[]): Promise<{ id: number; key: string } | undefined> {
    let at: { id: number; key: string } | undefined
    for (const name of names) {
      const found = await this.#db.q
        .selectFrom('node')
        .select(['id', 'unique_id'])
        .where('parent_id', '=', at?.id ?? SystemNodes.Root)
        .where('node_object_type', '=', this.#objectType)
        .where('text', '=', name)
        .executeTakeFirst()
      if (!found) return undefined
      at = { id: Number(found.id), key: String(found.unique_id).toLowerCase() }
    }
    return at
  }

  /** Takes the folder at one path, with all it holds, to another: into the one there, where there is one. */
  async movePath(from: readonly string[], to: readonly string[]): Promise<void> {
    const folder = await this.#at(from)
    if (!folder || to.length === 0) return
    const there = await this.#at(to)
    if (there?.id === folder.id) return
    if (!there) {
      const parent = await this.ensurePath(to.slice(0, -1))
      await this.move(folder.key, parent)
      await this.rename(folder.key, to.at(-1) as string)
      return
    }
    const inside = await this.#db.q
      .selectFrom('node')
      .select(['id', 'text', 'node_object_type'])
      .where('parent_id', '=', folder.id)
      .where('node_object_type', 'in', [this.#objectType, this.#itemType])
      .execute()
    for (const { id, text, node_object_type: type } of inside)
      if (normaliseUuid(String(type)) === normaliseUuid(this.#objectType))
        await this.movePath([...from, text ?? ''], [...to, text ?? ''])
      else await this.#nodes.move(Number(id), there.id)
    await this.#nodes.delete(folder.id)
  }

  /** Deletes the folder at a path where it holds nothing. */
  async deletePath(names: readonly string[]): Promise<void> {
    const folder = await this.#at(names)
    if (folder) await this.delete(folder.key)
  }

  /** The folder names above a node, outermost first. */
  async pathOf(nodeKey: string): Promise<string[]> {
    const ancestors = await this.#nodes.ancestors(nodeKey)
    return ancestors.filter((a) => a.objectType === this.#objectType).map((a) => a.text ?? '')
  }

  /** `pathOf` each that is in a folder, by its key, read together. */
  async pathsOf(nodeKeys: readonly string[]): Promise<Map<string, string[]>> {
    const nodes = await this.#nodes.byKeys(nodeKeys)
    const above = ({ id, path }: NodeRow) =>
      path
        .split(',')
        .map(Number)
        .filter((one) => one > 0 && one !== id)
    const folders = new Map(
      (await this.#nodes.byIds([...new Set(nodes.flatMap(above))]))
        .filter((node) => node.objectType === this.#objectType)
        .map((node) => [node.id, node]),
    )
    return new Map(
      nodes.flatMap((node) => {
        const names = above(node)
          .flatMap((id) => folders.get(id) ?? [])
          .sort((a, b) => a.level - b.level)
          .map((folder) => folder.text ?? '')
        return names.length > 0 ? [[node.key, names] as const] : []
      }),
    )
  }

  children(parentKey: string | null, skip: number, take: number): Promise<Page<NodeRow>> {
    return this.#childrenWhere(parentKey, [this.#objectType], skip, take)
  }

  async #childrenWhere(parentKey: string | null, types: string[], skip: number, take: number) {
    const parentId = parentKey ? (await this.#nodes.byKey(parentKey))?.id : SystemNodes.Root
    if (parentId === undefined) return { total: 0, items: [] }
    return this.#nodes.childrenOf(parentId, types, skip, take)
  }
}
