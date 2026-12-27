/**
 * Folders in the settings trees: nodes of a container object type whose only
 * data is a name. Files place types in them by `folder = "A/B"`; the sync makes
 * the path exist; the backoffice's folder actions rewrite the files.
 */
import type { Page } from '@crombolo/core'
import { SystemNodes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { languagesDown } from './languages-down.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'

export interface FolderModel {
  key: string
  name: string
  parentKey: string | null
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
    }
  }

  async create(init: {
    key?: string
    name: string
    parentKey: string | null
  }): Promise<FolderModel> {
    const parentId = init.parentKey
      ? ((await this.#nodes.byKey(init.parentKey))?.id ?? SystemNodes.Root)
      : SystemNodes.Root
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

  /** Moves a folder, and all it holds, into another or to the top level. */
  async move(
    key: string,
    parentKey: string | null,
  ): Promise<'moved' | 'not-found' | 'target-not-found' | 'below-itself'> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== this.#objectType) return 'not-found'
    const target = parentKey ? await this.#nodes.byKey(parentKey) : undefined
    if (parentKey && target?.objectType !== this.#objectType) return 'target-not-found'
    if (target && `${target.path},`.startsWith(`${node.path},`)) return 'below-itself'
    await this.#nodes.move(node.id, target?.id ?? SystemNodes.Root)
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
    await languagesDown(this.#db, node)
    await this.#nodes.move(node.id, bin)
    const moved = await this.#nodes.byKey(key)
    const branch = `${moved?.path ?? node.path},%`
    const db = this.#db
    await db.q
      .updateTable('node')
      .set({ trashed: db.dialect.boolValue(true) as boolean })
      .where((eb) => eb.or([eb('id', '=', node.id), eb('path', 'like', branch)]))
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
          .where((w) => w.or([w('id', '=', node.id), w('path', 'like', branch)])),
      )
      .execute()
    return true
  }

  /** Takes a folder out of the recycle bin to `parentKey`, or the top level. */
  async restore(key: string, parentKey: string | null): Promise<boolean> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== this.#objectType || !node.trashed) return false
    await languagesDown(this.#db, node)
    await this.#db.q
      .updateTable('node')
      .set({ trashed: this.#db.dialect.boolValue(false) as boolean })
      .where((eb) => eb.or([eb('id', '=', node.id), eb('path', 'like', `${node.path},%`)]))
      .execute()
    const parent = parentKey ? await this.#nodes.byKey(parentKey) : undefined
    await this.#nodes.move(node.id, parent?.id ?? SystemNodes.Root)
    return true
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

  /** The folder names above a node, outermost first. */
  async pathOf(nodeKey: string): Promise<string[]> {
    const ancestors = await this.#nodes.ancestors(nodeKey)
    return ancestors.filter((a) => a.objectType === this.#objectType).map((a) => a.text ?? '')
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
