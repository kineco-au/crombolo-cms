/**
 * Main access to `node`, the universal tree.
 *
 * Every tree in the backoffice — documents, content types, data types, templates —
 * is the same query with a different object type, so it lives here once.
 */
import { normaliseUuid, ObjectTypes, type Page, SystemNodes } from '@crombolo/core'
import type { Expression, ExpressionBuilder, SqlBool } from 'kysely'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { heldWritesOf } from '../held-writes.ts'
import { refusingIdInUse } from '../id-in-use.ts'
import { sql } from '../query.ts'
import { inChunks, type ReadAhead } from '../read-ahead.ts'
import { fullTextHits, kindOf } from '../search-providers.ts'
import type { CoreTables } from '../tables.gen.ts'
import { goneIn, notGone } from './workspace-gone.ts'

export interface NodeRow {
  id: number
  key: string
  parentId: number
  level: number
  path: string
  sortOrder: number
  trashed: boolean
  text: string | null
  objectType: string | null
  createDate: Date | undefined
  /** 0 for a media folder, which a tree lists before the files beside it (story 246); 1 otherwise. */
  treeGroup: number
  /** The workspace a page made in one belongs to (story 375); null for Main's. */
  workspaceId?: number | null
  /** The workspace it was read in has deleted it, by itself or with what it is in (story 1011). */
  gone?: true
}

export function mapNode(row: Record<string, unknown>): NodeRow {
  return {
    id: Number(row.id),
    key: normaliseUuid(String(row.unique_id)),
    parentId: Number(row.parent_id),
    level: Number(row.level),
    path: String(row.path),
    sortOrder: Number(row.sort_order),
    trashed: fromDbBool(row.trashed),
    text: (row.text as string | null) ?? null,
    objectType: row.node_object_type ? normaliseUuid(String(row.node_object_type)) : null,
    createDate: DbDate.fromDb(row.create_date),
    treeGroup: row.tree_group === undefined || row.tree_group === null ? 1 : Number(row.tree_group),
    workspaceId:
      row.workspace_id === undefined || row.workspace_id === null ? null : Number(row.workspace_id),
  }
}

const NODE_COLUMNS = [
  'id',
  'unique_id',
  'parent_id',
  'level',
  'path',
  'sort_order',
  'trashed',
  'text',
  'node_object_type',
  'create_date',
  'tree_group',
  'workspace_id',
] as const

export interface CreateNodeInit {
  key?: string
  parentId: number
  objectType: string
  text: string
  userId?: number
  sortOrder?: number
  /** 0 for a media folder (story 246); 1, the default, for everything else. */
  treeGroup?: number
  /** A page made in a workspace (story 375). */
  workspaceId?: number
}

const DEFINITIONS: readonly string[] = [
  ObjectTypes.DocumentType,
  ObjectTypes.MediaType,
  ObjectTypes.MemberType,
  ObjectTypes.DataType,
]

/** Story 903: of a list with types or data types in it, those not deleted: a retired one is kept, and not listed. */
const listed = (objectTypes: readonly string[]) => (eb: ExpressionBuilder<CoreTables, 'node'>) =>
  objectTypes.some((type) => DEFINITIONS.includes(type))
    ? eb.not(
        eb.or(
          (['content_type', 'data_type'] as const).map((table) =>
            eb.exists(
              eb
                .selectFrom(table)
                .select(`${table}.node_id`)
                .whereRef(`${table}.node_id`, '=', 'node.id')
                .where(`${table}.retired_at`, 'is not', null),
            ),
          ),
        ),
      )
    : eb.lit(true)

/** What an item of each kind made in a workspace is. */
export const WORKSPACE_OBJECT_TYPES: Record<string, string> = {
  [ObjectTypes.Document]: ObjectTypes.WorkspaceDocument,
  [ObjectTypes.Media]: ObjectTypes.WorkspaceMedia,
  [ObjectTypes.Element]: ObjectTypes.WorkspaceElement,
  [ObjectTypes.DocumentBlueprint]: ObjectTypes.WorkspaceDocumentBlueprint,
}

/** What each of those is in Main. */
export const SHARED_OBJECT_TYPES: Record<string, string> = Object.fromEntries(
  Object.entries(WORKSPACE_OBJECT_TYPES).map(([shared, own]) => [own, shared]),
)

/**
 * Story 436: which row a key answers when Main and workspaces each hold one. In a
 * workspace, its own, then Main's; with none, Main's. Any other is last, as a key a
 * workspace alone made was found before.
 */
export interface NodeScope {
  workspace?: number
  /** A key only a workspace holds is not here (story 1016). */
  mainOnly?: boolean
  /** The pages a job is going through, read together (story 607). */
  pages?: ReadAhead
}

/** Story 436: how near a row is to a scope: lower is the one a key answers. */
const rank = (row: { workspace_id: unknown }, workspace: number | undefined): number =>
  row.workspace_id === null || row.workspace_id === undefined
    ? workspace === undefined
      ? 0
      : 1
    : Number(row.workspace_id) === workspace
      ? 0
      : 2

/** Whether a node is of a type: Main's, or the given workspace's own of it, and not deleted there. */
export const isOfType = (node: NodeRow, objectType: string, workspace?: number): boolean =>
  !node.gone &&
  (node.objectType === objectType ||
    (workspace !== undefined &&
      node.workspaceId === workspace &&
      node.objectType === WORKSPACE_OBJECT_TYPES[objectType]))

/** Of these types: Main's, or with a workspace its own and Main's it has no copy of (story 436). */
export const ofTypes =
  (objectTypes: readonly string[], workspaceId: number | undefined) =>
  (eb: ExpressionBuilder<CoreTables, 'node'>) => {
    const shared = eb('node_object_type', 'in', objectTypes)
    if (workspaceId === undefined) return shared
    const own = objectTypes.flatMap((type) => WORKSPACE_OBJECT_TYPES[type] ?? [])
    if (own.length === 0) return shared
    return eb.or([
      eb.and([
        shared,
        eb.not(
          eb.exists(
            eb
              .selectFrom('node as own')
              .select('own.id')
              .whereRef('own.unique_id', '=', 'node.unique_id')
              .where('own.workspace_id', '=', workspaceId),
          ),
        ),
      ]),
      eb.and([eb('node_object_type', 'in', own), eb('workspace_id', '=', workspaceId)]),
    ])
  }

type NodeExpressions = ExpressionBuilder<CoreTables, 'node'>

/** The kinds that may have a name in each language. */
const NAMED_BY_LANGUAGE: readonly string[] = [ObjectTypes.Document, ObjectTypes.Element]

export class NodeRepository {
  #db: Db
  #workspace: number | undefined
  #mainOnly: boolean
  #pages: ReadAhead | undefined

  constructor(db: Db, scope: NodeScope = {}) {
    this.#db = db
    this.#workspace = scope.workspace
    this.#mainOnly = scope.mainOnly === true
    this.#pages = scope.pages
  }

  /** The rows a chunk is read as, its nodes and their parents expected next. */
  #expecting(rows: readonly NodeRow[]): readonly NodeRow[] {
    this.#pages?.expect(
      'id',
      rows.flatMap((row) => (row.parentId > 0 ? [row.id, row.parentId] : [row.id])),
    )
    return rows
  }

  /** The key of what an item is in, null at the top level; undefined where either isn't here. */
  async parentKeyOf(key: string): Promise<string | null | undefined> {
    const node = await this.byKey(key)
    if (!node || node.parentId <= 0) return node && null
    return (await this.byId(node.parentId))?.key
  }

  async byKey(key: string): Promise<NodeRow | undefined> {
    if (this.#pages)
      return this.#pages.one(
        'key',
        `node:${this.#workspace ?? ''}`,
        normaliseUuid(key),
        async (keys) =>
          new Map(this.#expecting(await this.byKeys(keys)).map((row) => [row.key, row])),
      )
    const rows = await this.#db.q
      .selectFrom('node')
      .select(NODE_COLUMNS)
      .where('unique_id', '=', normaliseUuid(key))
      .$if(this.#mainOnly, (q) => q.where('workspace_id', 'is', null))
      .execute()
    const best = [...rows].sort((a, b) => rank(a, this.#workspace) - rank(b, this.#workspace))[0]
    return best ? (await this.#marked([mapNode(best)]))[0] : undefined
  }

  /** Those the workspace has deleted, said to be. */
  async #marked(rows: NodeRow[]): Promise<NodeRow[]> {
    const gone = await goneIn(this.#db, this.#workspace)
    return gone ? rows.map((row) => (gone.has(row) ? { ...row, gone: true as const } : row)) : rows
  }

  /** Of these types, as `ofTypes` says, those the workspace deleted left out. */
  async #seen(objectTypes: readonly string[], workspace: number | undefined) {
    const [types, stays] = [
      ofTypes(objectTypes, workspace),
      notGone(await goneIn(this.#db, workspace ?? this.#workspace)),
    ]
    return (eb: NodeExpressions) => eb.and([types(eb), stays(eb)])
  }

  async byId(id: number): Promise<NodeRow | undefined> {
    if (this.#pages)
      return this.#pages.one(
        'id',
        'node',
        id,
        async (ids) => new Map(this.#expecting(await this.byIds(ids)).map((row) => [row.id, row])),
      )
    const rows = await this.#db.q
      .selectFrom('node')
      .select(NODE_COLUMNS)
      .where('id', '=', id)
      .execute()
    return rows[0] ? mapNode(rows[0]) : undefined
  }

  async byKeys(keys: readonly string[]): Promise<NodeRow[]> {
    const read = (some: readonly string[]) =>
      this.#db.q
        .selectFrom('node')
        .select(NODE_COLUMNS)
        .where('unique_id', 'in', some.map(normaliseUuid))
        .$if(this.#mainOnly, (q) => q.where('workspace_id', 'is', null))
        .execute()
    const rows: Awaited<ReturnType<typeof read>> = []
    for (const some of inChunks(keys)) for (const row of await read(some)) rows.push(row)
    // Story 436: one row a key, the nearest to the scope.
    const nearest = new Map<string, (typeof rows)[number]>()
    for (const row of rows) {
      const key = String(row.unique_id)
      const held = nearest.get(key)
      if (!held || rank(row, this.#workspace) < rank(held, this.#workspace)) nearest.set(key, row)
    }
    return this.#marked([...nearest.values()].map(mapNode))
  }

  /**
   * Creates a node, computing `level` and the materialised `path` from the
   * parent. The path is what makes descendant queries a prefix match.
   */
  async create(init: CreateNodeInit): Promise<NodeRow> {
    const key = normaliseUuid(init.key ?? crypto.randomUUID())
    const parent = init.parentId === SystemNodes.Root ? undefined : await this.byId(init.parentId)
    const level = parent ? parent.level + 1 : 1
    const held = heldWritesOf(this.#db)
    const next = () =>
      this.nextPlace(init.parentId, init.objectType, { workspace: init.workspaceId })
    const sortOrder =
      init.sortOrder ??
      (await (held ? held.nextPlace(init.parentId, init.objectType, next) : next()))
    const now = DbDate.toDb(new Date())
    const pathOf = (id: number) => `${parent ? parent.path : SystemNodes.Root},${id}`
    const row = {
      unique_id: key,
      parent_id: init.parentId,
      level,
      path: '',
      sort_order: sortOrder,
      trashed: this.#db.dialect.boolValue(false) as boolean,
      node_user: init.userId ?? null,
      text: init.text,
      node_object_type: init.objectType,
      create_date: now,
      tree_group: init.treeGroup ?? 1,
      workspace_id: init.workspaceId ?? null,
    }
    if (held) {
      const id = await held.nextId('node')
      const whole = { ...row, id, path: pathOf(id) }
      held.insert('node', whole)
      const node = mapNode(whole)
      this.#pages?.hold('id', 'node', id, node)
      return node
    }

    const made = await refusingIdInUse(() =>
      this.#db.q.insertInto('node').values(row).returning(NODE_COLUMNS).executeTakeFirstOrThrow(),
    )
    const created = mapNode(made)

    const path = pathOf(created.id)
    await this.#db.q.updateTable('node').set({ path }).where('id', '=', created.id).execute()
    return { ...created, path }
  }

  /**
   * `create` of many under one parent, in the order given, in a few statements: their ids by key.
   * None of the keys is in use.
   */
  async createAll(
    parentId: number,
    objectType: string,
    items: ReadonlyArray<{ key: string; text: string }>,
  ): Promise<Map<string, number>> {
    const ids = new Map<string, number>()
    if (items.length === 0) return ids
    const parent = parentId === SystemNodes.Root ? undefined : await this.byId(parentId)
    const first = await this.nextPlace(parentId, objectType)
    const now = DbDate.toDb(new Date())
    const rows = items.map(({ key, text }, at) => ({
      unique_id: normaliseUuid(key),
      parent_id: parentId,
      level: parent ? parent.level + 1 : 1,
      path: '',
      sort_order: first + at,
      trashed: this.#db.dialect.boolValue(false) as boolean,
      node_user: null,
      text,
      node_object_type: objectType,
      create_date: now,
      tree_group: 1,
      workspace_id: null,
    }))
    const above = `${parent ? parent.path : SystemNodes.Root},`
    for (const some of inChunks(rows)) {
      const made = await refusingIdInUse(() =>
        this.#db.q.insertInto('node').values(some).returning(['id', 'unique_id']).execute(),
      )
      for (const row of made) ids.set(normaliseUuid(String(row.unique_id)), Number(row.id))
      await this.#db.q
        .updateTable('node')
        .set({ path: sql<string>`cast(${above} as text) || cast(id as text)` })
        .where(
          'id',
          'in',
          made.map((row) => Number(row.id)),
        )
        .execute()
    }
    return ids
  }

  async rename(id: number, text: string): Promise<void> {
    await this.#db.q.updateTable('node').set({ text }).where('id', '=', id).execute()
  }

  async delete(id: number): Promise<void> {
    await this.#db.q.deleteFrom('node').where('id', '=', id).execute()
  }

  /** Root-level items of a type, i.e. those parented to the system root. */
  async roots(objectType: string, skip: number, take: number): Promise<Page<NodeRow>> {
    return this.children(SystemNodes.Root, objectType, skip, take)
  }

  async children(
    parentId: number,
    objectType: string,
    skip: number,
    take: number,
    trashed = false,
    excludeKeys: readonly string[] = [],
    /** With a workspace, its own pages are children too (story 375). */
    workspaceId?: number,
  ): Promise<Page<NodeRow>> {
    const seen = await this.#seen([objectType], workspaceId)
    const matching = this.#db.q
      .selectFrom('node')
      .where('parent_id', '=', parentId)
      .where(seen)
      .where('trashed', '=', this.#db.dialect.boolValue(trashed))
      .where(listed([objectType]))
      .$if(excludeKeys.length > 0, (q) =>
        q.where('unique_id', 'not in', excludeKeys.map(normaliseUuid)),
      )
    const totals = await matching.select((eb) => eb.fn.countAll().as('n')).execute()
    // Folders before the files beside them (story 246), each in sort order:
    // `ix_node_parent_tree` pages it without sorting the folder.
    const rows = await matching
      .select(NODE_COLUMNS)
      .orderBy('tree_group')
      .orderBy('sort_order')
      .orderBy('id')
      .limit(take)
      .offset(skip)
      .execute()
    return { total: Number(totals[0]?.n ?? 0), items: rows.map(mapNode) }
  }

  /** Children of several object types at once: a settings tree with folders first, then by name. */
  async childrenOf(
    parentId: number,
    objectTypes: readonly string[],
    skip: number,
    take: number,
    /** Story 392: a workspace's own are children too, and those it deleted are not. */
    workspace?: { id: number; hidden: readonly string[] },
    /** Those in the recycle bin, and not those out of it. */
    trashed = false,
  ): Promise<Page<NodeRow>> {
    if (objectTypes.length === 0) return { total: 0, items: [] }
    const seen = await this.#seen(objectTypes, workspace?.id)
    const matching = this.#db.q
      .selectFrom('node')
      .where('parent_id', '=', parentId)
      .where(seen)
      .where(listed(objectTypes))
      .where('trashed', '=', this.#db.dialect.boolValue(trashed))
      .$if((workspace?.hidden.length ?? 0) > 0, (q) =>
        q.where('unique_id', 'not in', (workspace?.hidden ?? []).map(normaliseUuid)),
      )
    const totals = await matching.select((eb) => eb.fn.countAll().as('n')).execute()
    const rows = await matching
      .select(NODE_COLUMNS)
      .orderBy((eb) =>
        eb
          .case()
          .when('node_object_type', '=', objectTypes[0] as string)
          .then(0)
          .else(1)
          .end(),
      )
      .orderBy('text')
      .orderBy('id')
      .limit(take)
      .offset(skip)
      .execute()
    return { total: Number(totals[0]?.n ?? 0), items: rows.map(mapNode) }
  }

  /** Re-parents a node and its descendants, keeping levels and paths true. */
  async move(id: number, newParentId: number): Promise<void> {
    const node = await this.byId(id)
    if (!node) return
    const parent = newParentId === SystemNodes.Root ? undefined : await this.byId(newParentId)
    const newPath = parent ? `${parent.path},${node.id}` : `${SystemNodes.Root},${node.id}`
    const newLevel = parent ? parent.level + 1 : 1
    const delta = newLevel - node.level
    const oldPath = node.path
    await this.#db.q
      .updateTable('node')
      .set({ parent_id: newParentId, level: newLevel, path: newPath })
      .where('id', '=', node.id)
      .execute()
    // The whole subtree in one statement (story 246): each descendant's path keeps
    // what follows the old prefix, so a folder of a million files is one update.
    await this.#db.q
      .updateTable('node')
      .set({
        path: sql<string>`${newPath} || substr(${sql.ref('path')}, ${oldPath.length + 1})`,
        level: sql<number>`${sql.ref('level')} + ${delta}`,
      })
      .where('path', 'like', `${oldPath},%`)
      .execute()
  }

  /** A window of a node's siblings around it: `before` above, `after` below, the node itself included. */
  async siblings(
    key: string,
    objectType: string | readonly string[],
    before: number,
    after: number,
    /** Those a workspace deleted, by key. */
    hidden: readonly string[] = [],
  ): Promise<{ items: NodeRow[]; totalBefore: number; totalAfter: number } | undefined> {
    const target = await this.byKey(key)
    if (!target || target.gone) return undefined
    const types = typeof objectType === 'string' ? [objectType] : [...objectType]
    if (types.length === 1) return this.#siblingWindow(target, types[0] as string, before, after)
    const seen = await this.#seen(types, this.#workspace)
    const all = await this.#db.q
      .selectFrom('node')
      .select(NODE_COLUMNS)
      .where('parent_id', '=', target.parentId)
      .where(seen)
      .where(listed(types))
      .where('trashed', '=', this.#db.dialect.boolValue(target.trashed))
      .$if(hidden.length > 0, (q) => q.where('unique_id', 'not in', hidden.map(normaliseUuid)))
      .$if(types.length > 1, (q) =>
        q
          .orderBy((eb) =>
            eb
              .case()
              .when('node_object_type', '=', types[0] as string)
              .then(0)
              .else(1)
              .end(),
          )
          .orderBy('text'),
      )
      .$if(types.length <= 1, (q) => q.orderBy('sort_order'))
      .orderBy('id')
      .execute()
    const rows = all.map(mapNode)
    const index = rows.findIndex((row) => row.id === target.id)
    const start = Math.max(0, index - before)
    const end = Math.min(rows.length, index + after + 1)
    return { items: rows.slice(start, end), totalBefore: start, totalAfter: rows.length - end }
  }

  /**
   * The window round a node among its siblings, in the tree's order (folders,
   * then sort order, then id), read a window at a time: a folder of a million
   * files is never read whole to open the tree at one of them (story 246).
   */
  async #siblingWindow(
    target: NodeRow,
    objectType: string,
    before: number,
    after: number,
  ): Promise<{ items: NodeRow[]; totalBefore: number; totalAfter: number }> {
    const { treeGroup: group, sortOrder: sort, id } = target
    const seen = await this.#seen([objectType], this.#workspace)
    const siblings = this.#db.q
      .selectFrom('node')
      .where('parent_id', '=', target.parentId)
      .where(seen)
      .where(listed([objectType]))
      .where('trashed', '=', this.#db.dialect.boolValue(target.trashed))
    const earlier = siblings.where((eb) =>
      eb.or([
        eb('tree_group', '<', group),
        eb.and([
          eb('tree_group', '=', group),
          eb.or([
            eb('sort_order', '<', sort),
            eb.and([eb('sort_order', '=', sort), eb('id', '<', id)]),
          ]),
        ]),
      ]),
    )
    const later = siblings.where((eb) =>
      eb.or([
        eb('tree_group', '>', group),
        eb.and([
          eb('tree_group', '=', group),
          eb.or([
            eb('sort_order', '>', sort),
            eb.and([eb('sort_order', '=', sort), eb('id', '>', id)]),
          ]),
        ]),
      ]),
    )
    const count = async (q: typeof siblings) =>
      Number((await q.select((eb) => eb.fn.countAll().as('n')).execute())[0]?.n ?? 0)
    const [above, below, countAbove, countBelow] = await Promise.all([
      earlier
        .select(NODE_COLUMNS)
        .orderBy('tree_group', 'desc')
        .orderBy('sort_order', 'desc')
        .orderBy('id', 'desc')
        .limit(before)
        .execute(),
      later
        .select(NODE_COLUMNS)
        .orderBy('tree_group')
        .orderBy('sort_order')
        .orderBy('id')
        .limit(after)
        .execute(),
      count(earlier),
      count(later),
    ])
    return {
      items: [...above.reverse().map(mapNode), target, ...below.map(mapNode)],
      totalBefore: countAbove - above.length,
      totalAfter: countBelow - below.length,
    }
  }

  /**
   * Name search, case-insensitive, optionally under a parent. With `fullText`,
   * an item also matches when the search index holds every word of the query by
   * prefix; items whose name matches come first, then the best index matches.
   */
  async search(
    objectType: string,
    query: string,
    options: {
      trashed?: boolean
      parentId?: number
      /** Only items of these types; none named means any. */
      typeKeys?: readonly string[]
      fullText?: boolean
      skip: number
      take: number
    },
  ): Promise<Page<NodeRow>> {
    const like = `%${query.toLowerCase().replaceAll('%', '').replaceAll('_', '')}%`
    const kind = kindOf(objectType)
    const hits = options.fullText && kind ? await fullTextHits(this.#db, query, [kind]) : undefined
    const indexed = hits !== undefined
    const dialect = this.#db.dialect
    const hitNode = sql.ref<number | null>('h.node_id')
    const hitScore = sql.ref<number | null>('h.score')
    const { parentId } = options
    const typeKeys = (options.typeKeys ?? []).map(normaliseUuid)
    const seen = await this.#seen([objectType], this.#workspace)
    const matching = this.#db.q
      .selectFrom('node')
      .where(seen)
      .$if(
        indexed,
        (q) =>
          q.leftJoin(
            (hits as NonNullable<typeof hits>).as('h'),
            'h.node_id',
            'node.id',
          ) as unknown as typeof q,
      )
      .where(listed([objectType]))
      .where('trashed', '=', dialect.boolValue(options.trashed ?? false))
      .where((eb) => {
        const named = eb(eb.fn('lower', ['text']), 'like', like)
        return indexed ? eb.or([named, eb(hitNode, 'is not', null)]) : named
      })
      .$if(parentId !== undefined, (q) => q.where('parent_id', '=', parentId as number))
      .$if(typeKeys.length > 0, (q) =>
        q.where('node.id', 'in', (eb) =>
          eb
            .selectFrom('content as c')
            .innerJoin('node as type', 'type.id', 'c.content_type_id')
            .select('c.node_id')
            .where('type.unique_id', 'in', typeKeys),
        ),
      )
    const totals = await matching.select((eb) => eb.fn.countAll().as('n')).execute()
    const rows = await matching
      .select(NODE_COLUMNS)
      .$if(indexed, (q) =>
        q
          .orderBy((eb) =>
            eb
              .case()
              .when(eb(eb.fn('lower', ['text']), 'like', like))
              .then(0)
              .else(1)
              .end(),
          )
          .orderBy(sql`coalesce(${hitScore}, 0)`, 'desc'),
      )
      .orderBy('text')
      .orderBy('id')
      .limit(options.take)
      .offset(options.skip)
      .execute()
    return { total: Number(totals[0]?.n ?? 0), items: rows.map(mapNode) }
  }

  /** The nodes with these ids, in no particular order; one query. */
  async byIds(ids: readonly number[]): Promise<NodeRow[]> {
    const out: NodeRow[] = []
    for (const some of inChunks(ids)) {
      const rows = await this.#db.q
        .selectFrom('node')
        .select(NODE_COLUMNS)
        .where('id', 'in', some)
        .execute()
      for (const row of rows) out.push(mapNode(row))
    }
    return out
  }

  /** Ancestors of a node, root first, excluding the node itself. */
  async ancestors(key: string): Promise<NodeRow[]> {
    const node = await this.byKey(key)
    if (!node) return []
    const ids = node.path
      .split(',')
      .map((part) => Number(part))
      .filter((id) => id > 0 && id !== node.id)
    if (ids.length === 0) return []
    const rows = await this.#db.q
      .selectFrom('node')
      .select(NODE_COLUMNS)
      .where('id', 'in', ids)
      .orderBy('level')
      .execute()
    return this.#marked(rows.map(mapNode))
  }

  /**
   * Every descendant of a node, parents before children. The materialised
   * `path` makes this one prefix query rather than a walk — the same trick
   * `move` uses to re-parent a branch.
   *
   * Trashed nodes are excluded: a bundle of a subtree should not carry what
   * somebody deleted out of it.
   */
  async descendants(
    node: NodeRow,
    objectTypes: readonly string[],
    /** With a workspace, its own are found too (story 627). */
    workspaceId?: number,
  ): Promise<NodeRow[]> {
    return (await this.below(node, objectTypes, workspaceId)).filter((row) => !row.trashed)
  }

  /** `descendants`, those in the recycle bin too. */
  async below(
    node: NodeRow,
    objectTypes: readonly string[],
    workspaceId?: number,
  ): Promise<NodeRow[]> {
    if (objectTypes.length === 0) return []
    const seen = await this.#seen(objectTypes, workspaceId)
    const rows = await this.#db.q
      .selectFrom('node')
      .select(NODE_COLUMNS)
      .where('path', 'like', `${node.path},%`)
      .where(seen)
      .orderBy('level')
      .orderBy('sort_order')
      .orderBy('id')
      .execute()
    return rows.map(mapNode)
  }

  /** All that is in Main's recycle bin, at every level. */
  async binned(objectTypes: readonly string[]): Promise<NodeRow[]> {
    const rows = await this.#db.q
      .selectFrom('node')
      .select(NODE_COLUMNS)
      .where('trashed', '=', this.#db.dialect.boolValue(true))
      .where('node_object_type', 'in', [...objectTypes])
      .where('workspace_id', 'is', null)
      .execute()
    return rows.map(mapNode)
  }

  /** The children of a node with a given name in the tree. */
  async childrenNamed(
    parentId: number,
    objectTypes: readonly string[],
    name: string,
    /** With a workspace, its own are found too (story 627). */
    workspaceId?: number,
  ): Promise<NodeRow[]> {
    return this.#childrenWhere(parentId, objectTypes, workspaceId, (eb) =>
      eb(eb.fn('lower', ['text']), '=', eb.fn('lower', [eb.val(name)])),
    )
  }

  /**
   * The children a path's segment names: those with that name in the default language, or in
   * none, and where there are none, those with it in any other language.
   */
  async childrenCalled(
    parentId: number,
    objectTypes: readonly string[],
    name: string,
    workspaceId?: number,
  ): Promise<NodeRow[]> {
    // In a workspace anything may have another name than Main's.
    if (workspaceId === undefined && !objectTypes.some((type) => NAMED_BY_LANGUAGE.includes(type)))
      return this.childrenNamed(parentId, objectTypes, name, workspaceId)
    const first = await this.#childrenWhere(parentId, objectTypes, workspaceId, (eb) =>
      eb(eb.fn('lower', [this.#mainName(eb, workspaceId)]), '=', eb.fn('lower', [eb.val(name)])),
    )
    if (first.length > 0) return first
    return this.#childrenWhere(parentId, objectTypes, workspaceId, (eb) =>
      eb.or([
        eb(eb.fn('lower', ['text']), '=', eb.fn('lower', [eb.val(name)])),
        eb.exists(
          eb
            .selectFrom('document_culture_variation as dcv')
            .select('dcv.node_id')
            .whereRef('dcv.node_id', '=', 'node.id')
            .where('dcv.available', '=', this.#db.dialect.boolValue(true) as boolean)
            .where((w) => w(w.fn('lower', ['dcv.name']), '=', w.fn('lower', [w.val(name)]))),
        ),
        ...(workspaceId === undefined
          ? []
          : [
              eb.exists(
                eb
                  .selectFrom('workspace_document_culture as wdc')
                  .select('wdc.node_id')
                  .whereRef('wdc.node_id', '=', 'node.id')
                  .where('wdc.workspace_id', '=', workspaceId)
                  .where('wdc.available', '=', this.#db.dialect.boolValue(true) as boolean)
                  .where((w) => w(w.fn('lower', ['wdc.name']), '=', w.fn('lower', [w.val(name)]))),
              ),
            ]),
      ]),
    )
  }

  async #childrenWhere(
    parentId: number,
    objectTypes: readonly string[],
    workspaceId: number | undefined,
    which: (eb: NodeExpressions) => Expression<SqlBool>,
  ): Promise<NodeRow[]> {
    if (objectTypes.length === 0) return []
    const seen = await this.#seen(objectTypes, workspaceId)
    const rows = await this.#db.q
      .selectFrom('node')
      .select(NODE_COLUMNS)
      .where('parent_id', '=', parentId)
      .where(seen)
      .where('trashed', '=', this.#db.dialect.boolValue(false))
      .where(which)
      .orderBy('sort_order')
      .orderBy('id')
      .execute()
    return rows.map(mapNode)
  }

  /** What a path's segment names in the recycle bin: in something there, or taken from one of `parentIds`. */
  async binnedCalled(
    parentIds: readonly number[],
    objectTypes: readonly string[],
    name: string,
  ): Promise<NodeRow[]> {
    if (parentIds.length === 0 || objectTypes.length === 0) return []
    const top = parentIds.includes(SystemNodes.Root)
    const lower = name.toLowerCase()
    const rows = await this.#db.q
      .selectFrom('node')
      .select(NODE_COLUMNS)
      .where(ofTypes(objectTypes, undefined))
      .where('trashed', '=', this.#db.dialect.boolValue(true))
      .where((eb) => {
        const from = eb.fn.coalesce(
          'node.original_parent_id',
          eb
            .selectFrom('document as d')
            .select('d.original_parent_id')
            .whereRef('d.node_id', '=', 'node.id'),
        )
        const inBin = eb('parent_id', 'in', [
          SystemNodes.ContentRecycleBin,
          SystemNodes.MediaRecycleBin,
          SystemNodes.ElementRecycleBin,
        ])
        return eb.or([
          eb.and([eb('parent_id', 'in', [...parentIds]), eb('parent_id', '>', 0)]),
          eb.and([inBin, eb(from, 'in', [...parentIds])]),
          ...(top ? [eb.and([inBin, eb(from, 'is', null)])] : []),
        ])
      })
      .where((eb) =>
        eb.or([
          eb(eb.fn('lower', ['text']), '=', lower),
          eb.exists(
            eb
              .selectFrom('document_culture_variation as dcv')
              .select('dcv.node_id')
              .whereRef('dcv.node_id', '=', 'node.id')
              .where('dcv.available', '=', this.#db.dialect.boolValue(true) as boolean)
              .where((w) => w(w.fn('lower', ['dcv.name']), '=', lower)),
          ),
        ]),
      )
      .orderBy('id')
      .execute()
    return rows.map(mapNode)
  }

  /** A node's name in the default language, a workspace's of it first, or else the tree's. */
  #mainName(eb: NodeExpressions, workspaceId: number | undefined) {
    const yes = this.#db.dialect.boolValue(true) as boolean
    const main = eb
      .selectFrom('document_culture_variation as own')
      .innerJoin('language as l', 'l.id', 'own.language_id')
      .select('own.name')
      .whereRef('own.node_id', '=', 'node.id')
      .where('own.available', '=', yes)
      .where('l.is_default', '=', yes)
      .limit(1)
    if (workspaceId === undefined) return eb.fn.coalesce(main, 'node.text')
    const held = eb
      .selectFrom('workspace_document_culture as held')
      .innerJoin('language as hl', 'hl.id', 'held.language_id')
      .select('held.name')
      .whereRef('held.node_id', '=', 'node.id')
      .where('held.workspace_id', '=', workspaceId)
      .where('held.available', '=', yes)
      .where('hl.is_default', '=', yes)
      .limit(1)
    // A page the same in every language is named by its latest version there alone (story 766).
    const version = eb
      .selectFrom('content_version as hv')
      .select('hv.text')
      .whereRef('hv.node_id', '=', 'node.id')
      .where('hv.workspace_id', '=', workspaceId)
      .orderBy('hv.id', 'desc')
      .limit(1)
    return eb.fn.coalesce(held, main, version, 'node.text')
  }

  /** Nodes with `text` the name each has in a workspace; as they are without one. */
  async namedIn<Row extends NodeRow>(
    rows: readonly Row[],
    workspaceId: number | undefined,
  ): Promise<Row[]> {
    if (workspaceId === undefined || rows.length === 0) return [...rows]
    const names = new Map<number, string>()
    for (let at = 0; at < rows.length; at += 500) {
      const ids = rows.slice(at, at + 500).map((row) => row.id)
      const found = await this.#db.q
        .selectFrom('node')
        .select((eb) => ['id', this.#mainName(eb, workspaceId).as('name')])
        .where('id', 'in', ids)
        .execute()
      for (const row of found) if (row.name) names.set(Number(row.id), String(row.name))
    }
    return rows.map((row) => ({ ...row, text: names.get(row.id) ?? row.text }))
  }

  /** The names under a node, so a failed path resolution can say what was there. */
  async childNames(
    parentId: number,
    objectTypes: readonly string[],
    workspaceId?: number,
  ): Promise<string[]> {
    if (objectTypes.length === 0) return []
    const seen = await this.#seen(objectTypes, workspaceId)
    const rows = await this.#db.q
      .selectFrom('node')
      .select((eb) => this.#mainName(eb, workspaceId).as('name'))
      .where('parent_id', '=', parentId)
      .where(seen)
      .where('trashed', '=', this.#db.dialect.boolValue(false))
      .orderBy('sort_order')
      .orderBy('id')
      .execute()
    return rows.flatMap((row) => (row.name ? [String(row.name)] : []))
  }

  async hasChildren(id: number, objectType: string): Promise<boolean> {
    const rows = await this.#db.q
      .selectFrom('node')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('parent_id', '=', id)
      .where('node_object_type', '=', objectType)
      .execute()
    return Number(rows[0]?.n ?? 0) > 0
  }

  /** Bulk `hasChildren`, so a tree page costs one query instead of one per row. */
  async childCounts(ids: readonly number[], objectType: string): Promise<Map<number, number>> {
    if (ids.length === 0) return new Map()
    const seen = await this.#seen([objectType], this.#workspace)
    const rows = await this.#db.q
      .selectFrom('node')
      .select((eb) => ['parent_id', eb.fn.countAll().as('n')])
      .where('parent_id', 'in', [...ids])
      .where(seen)
      .where(listed([objectType]))
      .groupBy('parent_id')
      .execute()
    return new Map(rows.map((row) => [Number(row.parent_id), Number(row.n)]))
  }

  /**
   * The place after everything below a parent. With a workspace that is Main's and its own, those
   * it is to sort or move there counted where it has them (story 1012).
   */
  async nextPlace(
    parentId: number,
    objectType: string,
    { workspace, without }: { workspace?: number | undefined; without?: number } = {},
  ): Promise<number> {
    const shared = SHARED_OBJECT_TYPES[objectType] ?? objectType
    const own = WORKSPACE_OBJECT_TYPES[shared]
    // One maximum per `trashed`, so each is read off the end of `ix_node_parent_sort`
    // rather than across every child: a folder may hold a million files (story 197).
    const last = (type: string, trashed: boolean, of?: number) =>
      this.#db.q
        .selectFrom('node')
        .select((eb) => eb.fn.max('sort_order').as('m'))
        .where('parent_id', '=', parentId)
        .where('node_object_type', '=', type)
        .where('trashed', '=', this.#db.dialect.boolValue(trashed))
        .$if(of !== undefined, (q) => q.where('workspace_id', '=', of as number))
        .$if(without !== undefined, (q) => q.where('id', '<>', without as number))
    let maxima = last(shared, false).unionAll(last(shared, true))
    if (workspace !== undefined) {
      if (own) maxima = maxima.unionAll(last(own, false, workspace))
      maxima = maxima.unionAll(
        this.#db.q
          .selectFrom('workspace_pending as p')
          .innerJoin('node as n', 'n.id', 'p.node_id')
          .select((eb) => eb.fn.max<number>('p.sort_order').as('m'))
          .where('p.workspace_id', '=', workspace)
          .where('n.node_object_type', '=', shared)
          .where((eb) =>
            eb.or([
              eb.and([eb('p.kind', '=', 'sort'), eb('n.parent_id', '=', parentId)]),
              eb.and([eb('p.kind', '=', 'move'), eb('p.target_parent_id', '=', parentId)]),
            ]),
          )
          .$if(without !== undefined, (q) => q.where('n.id', '<>', without as number)),
      )
    }
    const rows = await this.#db.q
      .selectFrom(maxima.as('maxima'))
      .select((eb) => eb.fn.max('m').as('last'))
      .execute()
    const current = rows[0]?.last
    return current === null || current === undefined ? 0 : Number(current) + 1
  }
}

export { ObjectTypes, SystemNodes }
