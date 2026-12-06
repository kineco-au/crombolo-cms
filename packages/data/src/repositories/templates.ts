/**
 * Templates. The database row carries the alias and the tree placement; the view
 * file lives on disk, and the file system is the source of truth for its content.
 */
import {
  type ComponentModel,
  normaliseUuid,
  ObjectTypes,
  type Page,
  SystemNodes,
  templateKeyFor,
} from '@crombolo/core'
import type { Db } from '../database.ts'
import { NodeRepository } from './nodes.ts'

export interface ComponentFileStore {
  /** The site keeps template files read-only in the back office (story 337). */
  readOnly?: boolean
  read(alias: string): Promise<string | undefined>
  write(alias: string, content: string): Promise<void>
  remove(alias: string): Promise<void>
}

/**
 * The template node a key names (story 465): its own key, or one it had before its key was
 * derived from its alias, or before a rename moved it.
 */
export async function templateNodeId(db: Db, key: string): Promise<number | undefined> {
  const own = await db.q
    .selectFrom('template as t')
    .innerJoin('node as n', 'n.id', 't.node_id')
    .select('n.id')
    .where('n.unique_id', '=', normaliseUuid(key))
    .executeTakeFirst()
  if (own) return Number(own.id)
  const was = await db.q
    .selectFrom('template_key')
    .select('template_node_id')
    .where('key', '=', normaliseUuid(key))
    .executeTakeFirst()
  return was ? Number(was.template_node_id) : undefined
}

export class ComponentRepository {
  #db: Db
  #nodes: NodeRepository
  #files: ComponentFileStore | undefined

  constructor(db: Db, files?: ComponentFileStore) {
    this.#db = db
    this.#nodes = new NodeRepository(db)
    this.#files = files
  }

  get nodes(): NodeRepository {
    return this.#nodes
  }

  /** A template by its key, or by a key it had (story 465); a retired one is not (story 474). */
  async byKey(key: string): Promise<ComponentModel | undefined> {
    const id = await templateNodeId(this.#db, key)
    if (id === undefined) return undefined
    const rows = await this.#db.q
      .selectFrom('template as t')
      .innerJoin('node as n', 'n.id', 't.node_id')
      .select(['n.unique_id', 'n.text', 't.alias'])
      .where('n.id', '=', id)
      .where('n.trashed', '=', this.#db.dialect.boolValue(false) as boolean)
      .execute()
    const row = rows[0]
    if (!row) return undefined
    const alias = String(row.alias)
    return {
      key: normaliseUuid(String(row.unique_id)),
      name: String(row.text ?? ''),
      alias,
      content: (await this.#files?.read(alias)) ?? null,
    }
  }

  async byAlias(alias: string): Promise<ComponentModel | undefined> {
    const rows = await this.#db.q
      .selectFrom('template as t')
      .innerJoin('node as n', 'n.id', 't.node_id')
      .select('n.unique_id')
      .where('t.alias', '=', alias)
      .execute()
    return rows[0] ? this.byKey(String(rows[0].unique_id)) : undefined
  }

  async all(): Promise<ComponentModel[]> {
    return (await this.list(0, 10_000)).items
  }

  async list(skip: number, take: number): Promise<Page<ComponentModel>> {
    const page = await this.#nodes.children(SystemNodes.Root, ObjectTypes.Template, skip, take)
    const items: ComponentModel[] = []
    for (const node of page.items) {
      const template = await this.byKey(node.key)
      if (template) items.push(template)
    }
    return { total: page.total, items }
  }

  /**
   * Makes or saves a template. A new one's key is derived from its alias, whatever key it
   * was asked for, which is kept as another name for it; a renamed one's key moves with its
   * alias, the key it had kept likewise (story 465).
   */
  async save(model: ComponentModel, userId?: number): Promise<ComponentModel> {
    const key = templateKeyFor(model.alias)
    await this.#db.transaction(async (tx) => {
      const repo = new ComponentRepository(tx, this.#files)
      const id = (await templateNodeId(tx, model.key)) ?? (await templateNodeId(tx, key))
      if (id !== undefined) {
        // A retired template made again under its alias comes back with its key (story 474).
        await tx.q
          .updateTable('node')
          .set({ trashed: tx.dialect.boolValue(false) as boolean })
          .where('id', '=', id)
          .execute()
        await repo.nodes.rename(id, model.name)
        await tx.q
          .updateTable('template')
          .set({ alias: model.alias })
          .where('node_id', '=', id)
          .execute()
        const node = await repo.nodes.byId(id)
        if (node && normaliseUuid(node.key) !== key) {
          await remember(tx, node.key, id)
          await tx.q.updateTable('node').set({ unique_id: key }).where('id', '=', id).execute()
        }
        await tx.q.deleteFrom('template_key').where('key', '=', key).execute()
      } else {
        const node = await repo.nodes.create({
          key,
          parentId: SystemNodes.Root,
          objectType: ObjectTypes.Template,
          text: model.name,
          userId,
        })
        await tx.q.insertInto('template').values({ node_id: node.id, alias: model.alias }).execute()
        if (normaliseUuid(model.key) !== key) await remember(tx, model.key, node.id)
      }
    })
    if (model.content !== null && model.content !== undefined) {
      await this.#files?.write(model.alias, model.content)
    }
    const result = await this.byKey(key)
    if (!result) throw new Error('Template could not be read back after saving.')
    return result
  }

  /**
   * Retires it (story 474): nothing lists it and its file goes, but its row stays, so what
   * names it by key still finds it. A template made again under its alias brings it back.
   */
  async delete(key: string): Promise<boolean> {
    const template = await this.byKey(key)
    if (!template) return false
    const id = (await templateNodeId(this.#db, template.key)) as number
    await this.#db.q
      .updateTable('node')
      .set({ trashed: this.#db.dialect.boolValue(true) as boolean })
      .where('id', '=', id)
      .execute()
    await this.#files?.remove(template.alias)
    return true
  }
}

/** Keeps a key a template had, so what still names it by that key finds it. */
async function remember(db: Db, key: string, templateNodeId: number) {
  const was = normaliseUuid(key)
  await db.q.deleteFrom('template_key').where('key', '=', was).execute()
  await db.q
    .insertInto('template_key')
    .values({ key: was, template_node_id: templateNodeId })
    .execute()
}
