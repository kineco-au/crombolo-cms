/**
 * What refers to what, derived from the values themselves.
 *
 * Umbraco keeps a `umbracoRelation` row per reference, written when content is
 * saved. Deriving the answer from the current property values instead cannot go
 * stale — a relation table is only as good as the last save that maintained it —
 * and needs no migration. The cost is a scan of `property_value`, which is
 * acceptable for an editor asking "what breaks if I delete this?".
 *
 * A picker stores its target as `umb://document/<hex>` or a bare uuid, so both
 * spellings are matched.
 *
 * With a workspace, what refers to it there: docs/workspaces.md, "Used by".
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'
import { grouped, inChunks } from '../read-ahead.ts'
import { RelationRepository } from '../relations.ts'
import { doingIn } from './affected-items.ts'
import { NodeRepository, type NodeScope, WORKSPACE_OBJECT_TYPES } from './nodes.ts'
import { placeInMain, placesIn } from './workspace-places.ts'

const KIND_OF_OWN = new Map(
  Object.entries(WORKSPACE_OBJECT_TYPES).map(([kind, own]) => [own, kind]),
)

export interface ReferencingNode {
  id: number
  key: string
  name: string | null
  objectType: string | null
  published: boolean | null
  contentTypeKey: string | null
  contentTypeAlias: string | null
  contentTypeIcon: string | null
}

/** The two spellings a key appears in inside a stored value. */
function patterns(key: string): [string, string] {
  const dashed = normaliseUuid(key)
  return [`%${dashed}%`, `%${dashed.replaceAll('-', '')}%`]
}

/** The values, kept ones and all, that name an item by its key in either spelling and any case. */
export const valuesNaming = (db: Db, ...keys: readonly string[]) =>
  db.q
    .selectFrom('property_value as pv')
    .innerJoin('node as n', 'n.id', 'pv.node_id')
    .where((eb) =>
      eb.or(
        keys
          .flatMap(patterns)
          .flatMap((mention) => [
            eb(eb.fn<string>('lower', ['pv.varchar_value']), 'like', mention),
            eb(eb.fn<string>('lower', ['pv.text_value']), 'like', mention),
          ]),
      ),
    )

export class ReferenceRepository {
  #db: Db
  #workspace: number | undefined
  #nodes: NodeRepository

  constructor(db: Db, scope: Pick<NodeScope, 'workspace'> = {}) {
    this.#db = db
    this.#workspace = scope.workspace
    this.#nodes = new NodeRepository(db, scope)
  }

  /** Node ids whose values mention any of `keys`: Main's current ones, or the workspace's. */
  async #referencingIds(keys: readonly string[]): Promise<Map<string, number[]>> {
    const found = new Map<string, number[]>()
    if (this.#workspace !== undefined) {
      for (const key of keys)
        found.set(normaliseUuid(key), await this.#referencingIn(this.#workspace, key))
      return found
    }
    for (const key of keys) {
      const rows = await valuesNaming(this.#db, key)
        .select('pv.node_id as id')
        .distinct()
        .where('pv.is_current', '=', this.#db.dialect.boolValue(true))
        .execute()
      found.set(
        normaliseUuid(key),
        rows.map((row) => Number(row.id)),
      )
    }
    return found
  }

  /** The items mentioning a key as the workspace has them: not one it deletes, nor another's. */
  async #referencingIn(workspace: number, key: string): Promise<number[]> {
    // Any it may use: a page it changed reads Main's values as they were when it began.
    const rows = await valuesNaming(this.#db, key)
      .leftJoin('workspace_document as wd', (join) =>
        join.onRef('wd.node_id', '=', 'pv.node_id').on('wd.workspace_id', '=', workspace),
      )
      .select(['n.id', 'n.path', 'wd.node_id as changed'])
      .distinct()
      .where((eb) =>
        eb.or([
          eb('pv.workspace_id', '=', workspace),
          eb.and([
            eb('pv.workspace_id', 'is', null),
            eb.or([
              eb('pv.is_current', '=', this.#db.dialect.boolValue(true)),
              eb('pv.event_id', '<=', eb.ref('wd.base_event_id')),
            ]),
          ]),
        ]),
      )
      .where((eb) =>
        eb.or([
          eb('n.workspace_id', '=', workspace),
          eb.and([
            eb('n.workspace_id', 'is', null),
            eb.not(
              eb.exists(
                eb
                  .selectFrom('node as own')
                  .select('own.id')
                  .whereRef('own.unique_id', '=', 'n.unique_id')
                  .where('own.workspace_id', '=', workspace),
              ),
            ),
          ]),
        ]),
      )
      .execute()
    const doing = await doingIn(this.#db, workspace)
    const here = rows.filter(
      (row) => doing({ nodeId: Number(row.id), path: String(row.path) }) !== 'deleted',
    )
    const changed = here.flatMap((row) => (row.changed === null ? [] : [Number(row.id)]))
    const still = new Set<number>()
    const mentions = patterns(key).map((mention) => mention.replaceAll('%', ''))
    for (const ids of inChunks(changed)) {
      const all = await this.#db.q
        .selectFrom('property_value as pv')
        .innerJoin('workspace_document as wd', (join) =>
          join.onRef('wd.node_id', '=', 'pv.node_id').on('wd.workspace_id', '=', workspace),
        )
        .select([
          'pv.node_id',
          'pv.property_type_id',
          'pv.language_id',
          'pv.segment',
          'pv.environment',
          'pv.varchar_value',
          'pv.text_value',
          'pv.workspace_id',
        ])
        .where('pv.node_id', 'in', ids)
        .where((eb) =>
          eb.or([
            eb('pv.workspace_id', '=', workspace),
            eb.and([
              eb('pv.workspace_id', 'is', null),
              eb('pv.event_id', '<=', eb.ref('wd.base_event_id')),
            ]),
          ]),
        )
        .orderBy('pv.id')
        .execute()
      for (const [id, own] of grouped(all, (row) => Number(row.node_id))) {
        const now = new Map<string, string>()
        for (const mine of [false, true])
          for (const row of own)
            if ((row.workspace_id !== null) === mine)
              now.set(
                [row.property_type_id, row.language_id, row.segment, row.environment].join('|'),
                `${row.varchar_value ?? ''} ${row.text_value ?? ''}`.toLowerCase(),
              )
        if ([...now.values()].some((text) => mentions.some((m) => text.includes(m)))) still.add(id)
      }
    }
    return here
      .filter((row) => row.changed === null || still.has(Number(row.id)))
      .map((row) => Number(row.id))
  }

  /** The items a key is of, Main's and the workspace's: what refers to itself is not said to. */
  async #ownIds(key: string): Promise<Set<number>> {
    const rows = await this.#db.q
      .selectFrom('node')
      .select('id')
      .where('unique_id', '=', normaliseUuid(key))
      .where((eb) =>
        eb.or([
          eb('workspace_id', 'is', null),
          ...(this.#workspace === undefined ? [] : [eb('workspace_id', '=', this.#workspace)]),
        ]),
      )
      .execute()
    return new Set(rows.map((row) => Number(row.id)))
  }

  /** In name order. */
  async #describe(ids: readonly number[]): Promise<ReferencingNode[]> {
    const chunks = inChunks(ids)
    const found: ReferencingNode[] = []
    for (const some of chunks) for (const node of await this.#described(some)) found.push(node)
    if (chunks.length > 1 || this.#workspace !== undefined)
      found.sort((a, b) => (a.name ?? '').localeCompare(b.name ?? '') || a.id - b.id)
    return found
  }

  async #described(ids: readonly number[]): Promise<ReferencingNode[]> {
    const rows = await this.#db.q
      .selectFrom('node as n')
      .leftJoin('content as c', 'c.node_id', 'n.id')
      .leftJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .leftJoin('node as tn', 'tn.id', 'ct.node_id')
      .leftJoin('document as d', 'd.node_id', 'n.id')
      .select([
        'n.id',
        'n.unique_id',
        'n.text',
        'n.node_object_type',
        'd.published as published',
        'tn.unique_id as type_key',
        'ct.alias as type_alias',
        'ct.icon as type_icon',
        'ct.origin_key',
      ])
      .where('n.id', 'in', [...ids])
      .orderBy('n.text')
      .execute()
    const { names, live } = await this.#here(ids)
    return rows.map((row) => ({
      id: Number(row.id),
      key: String(row.unique_id),
      name: names.get(Number(row.id)) ?? row.text,
      objectType: KIND_OF_OWN.get(String(row.node_object_type)) ?? row.node_object_type,
      published:
        live.get(Number(row.id)) ??
        (row.published === null || row.published === undefined ? null : !!row.published),
      contentTypeKey: row.type_key ? String(row.origin_key ?? row.type_key) : null,
      contentTypeAlias: row.type_alias,
      contentTypeIcon: row.type_icon,
    }))
  }

  /** The names a workspace has these by, and whether those it changed are live there. */
  async #here(ids: readonly number[]) {
    const names = new Map<number, string | null>()
    const live = new Map<number, boolean>()
    if (this.#workspace === undefined) return { names, live }
    const rows = await this.#nodes.byIds([...ids])
    for (const row of await this.#nodes.namedIn(rows, this.#workspace)) names.set(row.id, row.text)
    for (const row of await this.#db.q
      .selectFrom('workspace_document')
      .select(['node_id', 'published'])
      .where('workspace_id', '=', this.#workspace)
      .where('node_id', 'in', [...ids])
      .execute())
      live.set(Number(row.node_id), fromDbBool(row.published))
    return { names, live }
  }

  /** What refers to this one, newest name order, paged. */
  async referencedBy(
    key: string,
    skip: number,
    take: number,
  ): Promise<{ total: number; items: ReferencingNode[] }> {
    const own = await this.#ownIds(key)
    const ids = (await this.#referencingIds([key])).get(normaliseUuid(key)) ?? []
    const others = ids.filter((id) => !own.has(id))
    return { total: others.length, items: await this.#describe(others.slice(skip, skip + take)) }
  }

  /** Of these keys, those any value kept names: read many at a time, before each is asked about. */
  async #mentioned(keys: readonly string[]): Promise<string[]> {
    const out = new Set<string>()
    for (const some of inChunks(keys, 20)) {
      const rows = await valuesNaming(this.#db, ...some)
        .select(['pv.varchar_value', 'pv.text_value'])
        .distinct()
        .execute()
      for (const row of rows) {
        const text = `${row.varchar_value ?? ''} ${row.text_value ?? ''}`.toLowerCase()
        for (const key of some)
          if (patterns(key).some((mention) => text.includes(mention.slice(1, -1)))) out.add(key)
      }
    }
    return keys.filter((key) => out.has(key))
  }

  /** Of these, those that are in no recycle bin and not deleted, as Main or the workspace has them. */
  async #outOfBin(ids: readonly number[]): Promise<number[]> {
    const placeOf =
      this.#workspace === undefined
        ? placeInMain
        : (await placesIn(this.#db, this.#workspace)).standing
    return (await this.#nodes.byIds(ids)).flatMap((node) => {
      const { binned, gone } = placeOf(node)
      return binned || gone ? [] : [node.id]
    })
  }

  /**
   * What refers to each of these from outside them, in name order; only those something does. What
   * is in the recycle bin doesn't count (story 1354).
   */
  async referencedFromOutside(
    keys: readonly string[],
  ): Promise<Array<{ key: string; by: ReferencingNode[] }>> {
    const own = keys.map(normaliseUuid)
    const found = await this.#referencingIds(await this.#mentioned(own))
    const users = await this.#describe(
      await this.#outOfBin([...new Set([...found.values()].flat())]),
    )
    const inside = new Set(own)
    return own.flatMap((key) => {
      const ids = new Set(found.get(key))
      const by = users.filter((one) => ids.has(one.id) && !inside.has(normaliseUuid(one.key)))
      return by.length > 0 ? [{ key, by }] : []
    })
  }

  /**
   * Descendants of this node that something else refers to — what an editor
   * needs before deleting a branch.
   */
  async referencedDescendants(
    key: string,
    skip: number,
    take: number,
  ): Promise<{ total: number; items: string[] }> {
    const node = await this.#nodes.byKey(key)
    if (!node) return { total: 0, items: [] }
    const descendants = await this.#below(node)
    const referenced: string[] = []
    for (const descendant of descendants) {
      const ids = (await this.#referencingIds([descendant.key])).values().next().value as
        | number[]
        | undefined
      // A reference from inside the branch being deleted does not count.
      const outside = (ids ?? []).filter(
        (id) => !descendants.some((d) => d.id === id) && id !== node.id,
      )
      if (outside.length > 0) referenced.push(descendant.key)
    }
    return { total: referenced.length, items: referenced.slice(skip, skip + take) }
  }

  /** The items below one, where the workspace has them: moved in and made there, not moved out. */
  async #below(node: { id: number; path: string }): Promise<Array<{ id: number; key: string }>> {
    const workspace = this.#workspace
    const moved = new Map<number, number>()
    if (workspace !== undefined)
      for (const row of await this.#db.q
        .selectFrom('workspace_pending')
        .select(['node_id', 'target_parent_id'])
        .where('workspace_id', '=', workspace)
        .where('kind', '=', 'move')
        .orderBy('id')
        .execute())
        moved.set(Number(row.node_id), Number(row.target_parent_id))
    const movedRows = await this.#nodes.byIds([...moved.keys()])
    const targets = new Map(
      (await this.#nodes.byIds([...new Set(moved.values())])).map((row) => [row.id, row.path]),
    )
    /** The ids above and including one, as the workspace has them. */
    const lineage = (path: string, seen: ReadonlySet<number> = new Set()): number[] => {
      const ids = path.split(',').map(Number)
      const at = ids.findLastIndex((id) => moved.has(id) && !seen.has(id))
      if (at < 0) return ids
      const id = ids[at] as number
      const above = targets.get(moved.get(id) as number)
      return [...(above ? lineage(above, new Set([...seen, id])) : []), ...ids.slice(at)]
    }
    const under = [node.path, ...movedRows.map((row) => row.path)]
    const rows = new Map<number, { id: number; key: string; path: string }>()
    for (const some of inChunks(under, 50))
      for (const row of await this.#db.q
        .selectFrom('node')
        .select(['id', 'unique_id', 'path'])
        .where((eb) =>
          eb.or([
            ...some.map((path) => eb('path', 'like', `${path},%`)),
            ...(moved.size > 0
              ? [
                  eb(
                    'id',
                    'in',
                    some.map((path) => Number(path.split(',').at(-1))),
                  ),
                ]
              : []),
          ]),
        )
        .where((eb) =>
          workspace === undefined
            ? eb.lit(true)
            : eb.or([eb('workspace_id', 'is', null), eb('workspace_id', '=', workspace)]),
        )
        .execute())
        rows.set(Number(row.id), {
          id: Number(row.id),
          key: String(row.unique_id),
          path: String(row.path),
        })
    const doing = workspace === undefined ? undefined : await doingIn(this.#db, workspace)
    return [...rows.values()].filter(
      ({ id, path }) =>
        id !== node.id &&
        (workspace === undefined ||
          (lineage(path).includes(node.id) && doing?.({ nodeId: id, path }) !== 'deleted')),
    )
  }

  /** Of these keys, the ones something refers to. */
  async areReferenced(
    keys: readonly string[],
    skip: number,
    take: number,
  ): Promise<{ total: number; items: string[] }> {
    const wanted = keys.map(normaliseUuid)
    const found = await this.#referencingIds(wanted)
    const referenced: string[] = []
    for (const key of wanted) {
      const own = await this.#ownIds(key)
      if ((found.get(key) ?? []).some((id) => !own.has(id))) referenced.push(key)
    }
    return { total: referenced.length, items: referenced.slice(skip, skip + take) }
  }

  /**
   * What refers to anything of `objectType` in the recycle bin — what the
   * "empty the bin" dialog warns about — in name order, paged.
   */
  async referencingRecycleBin(
    objectType: string,
    skip: number,
    take: number,
  ): Promise<{ total: number; items: ReferencingNode[] }> {
    const ids = await new RelationRepository(this.#db).referencingRecycleBin(objectType)
    const described = await this.#describe(ids)
    return { total: described.length, items: described.slice(skip, skip + take) }
  }
}
