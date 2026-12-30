/** Data types: the property editor plus its configuration. */
import {
  BLOCK_GRID_EDITOR_ALIAS,
  type ContentTypeAggregate,
  currentDataType,
  type DataTypeModel,
  normaliseUuid,
  ObjectTypes,
  type Page,
  SystemNodes,
  withEarlierAreaKeys,
} from '@crombolo/core'
import { type ExpressionBuilder, sql } from 'kysely'
import type { Db } from '../database.ts'
import { DbDate } from '../dialect.ts'
import { ownNode, refuseIdInUse } from '../id-in-use.ts'
import { grouped, inChunks } from '../read-ahead.ts'
import type { CoreTables } from '../tables.gen.ts'
import { type WorkspaceScope, workspaceRowKey } from '../workspace-keys.ts'
import { ContentTypeRepository } from './content-types.ts'
import { NodeRepository } from './nodes.ts'
import { dropUnneededDataTypes } from './retired.ts'

function parseValues(config: unknown): Array<{ alias: string; value: unknown }> {
  if (typeof config !== 'string' || config.length === 0) return []
  try {
    const parsed = JSON.parse(config) as unknown
    if (Array.isArray(parsed)) return parsed as Array<{ alias: string; value: unknown }>
    if (parsed && typeof parsed === 'object') {
      return Object.entries(parsed as Record<string, unknown>).map(([alias, value]) => ({
        alias,
        value,
      }))
    }
  } catch {
    // A malformed configuration should not make the data type unopenable.
  }
  return []
}

/** A value that holds something: an empty string or an all-null row is not a use. */
const holdsSomething = (eb: ExpressionBuilder<{ v: CoreTables['property_value'] }, 'v'>) =>
  eb.or([
    eb('v.int_value', 'is not', null),
    eb('v.decimal_value', 'is not', null),
    eb('v.date_value', 'is not', null),
    eb.and([eb('v.varchar_value', 'is not', null), eb('v.varchar_value', '<>', '')]),
    eb.and([eb('v.text_value', 'is not', null), eb('v.text_value', '<>', '')]),
  ])

/** What a data type's row holds of it. */
function columnsOf(model: DataTypeModel) {
  const held = currentDataType({
    editor: model.editorAlias,
    editorUi: model.editorUiAlias ?? null,
    config: Object.fromEntries(model.values.map((value) => [value.alias, value.value])),
  })
  return {
    alias: model.alias ?? null,
    editor_alias: held.editor,
    editor_ui_alias: held.editorUi,
    db_type: model.dbType,
    config: JSON.stringify(held.config),
  }
}

/** A grid's settings, each area with the keys it had `before` (story 973). */
function keepingAreas(model: DataTypeModel, before: DataTypeModel | undefined): DataTypeModel {
  if (model.editorAlias !== BLOCK_GRID_EDITOR_ALIAS || !before) return model
  const settings = ({ values }: DataTypeModel) =>
    Object.fromEntries(values.map(({ alias, value }) => [alias, value]))
  const { blocks } = withEarlierAreaKeys(settings(before), settings(model))
  return {
    ...model,
    values: model.values.map((v) => (v.alias === 'blocks' ? { ...v, value: blocks } : v)),
  }
}

/** Whether writing `model` would leave its row and its node as `was` has them. */
function isStoredAs(was: DataTypeModel, model: DataTypeModel): boolean {
  const stored = {
    alias: was.alias,
    editor_alias: was.editorAlias,
    editor_ui_alias: was.editorUiAlias,
    db_type: was.dbType,
    config: JSON.stringify(
      Object.fromEntries(was.values.map(({ alias, value }) => [alias, value])),
    ),
  }
  return was.name === model.name && Bun.deepEquals(stored, columnsOf(model))
}

export class DataTypeRepository {
  #db: Db
  #nodes: NodeRepository
  #workspace: WorkspaceScope | undefined

  /** With `workspace`, its view (story 376): its copies where it has them, Main's otherwise. */
  constructor(db: Db, options: { workspace?: WorkspaceScope } = {}) {
    this.#db = db
    this.#nodes = new NodeRepository(db)
    this.#workspace = options.workspace
  }

  /** The same repository in a workspace's view (undefined: Main's). */
  inWorkspace(workspace: WorkspaceScope | undefined): DataTypeRepository {
    return new DataTypeRepository(this.#db, workspace ? { workspace } : {})
  }

  #stored(key: string): string {
    return workspaceRowKey((this.#workspace as WorkspaceScope).key, normaliseUuid(key))
  }

  /** The workspace's copy of a data type, by the key it stands for. */
  async #copyOf(db: Db, key: string): Promise<{ nodeId: number; retired: boolean } | undefined> {
    return (await this.#copiesOfKeys(db, [key])).get(normaliseUuid(key))
  }

  /** `#copyOf` each, by the key it stands for. */
  async #copiesOfKeys(
    db: Db,
    keys: readonly string[],
  ): Promise<Map<string, { nodeId: number; retired: boolean }>> {
    const standsFor = new Map(keys.map((key) => [this.#stored(key), normaliseUuid(key)]))
    const out = new Map<string, { nodeId: number; retired: boolean }>()
    for (const some of inChunks(standsFor.keys()))
      for (const row of await db.q
        .selectFrom('data_type as d')
        .innerJoin('node as n', 'n.id', 'd.node_id')
        .select(['n.unique_id', 'd.node_id', 'd.retired_at'])
        .where('n.unique_id', 'in', some)
        .where('d.workspace_id', '=', (this.#workspace as WorkspaceScope).id)
        .execute())
        out.set(standsFor.get(normaliseUuid(String(row.unique_id))) as string, {
          nodeId: Number(row.node_id),
          retired: row.retired_at !== null,
        })
    return out
  }

  /** Every data type the workspace sees, by the key it stands for. */
  async #listedKeys(): Promise<string[]> {
    const workspace = this.#workspace as WorkspaceScope
    const copies = await this.#db.q
      .selectFrom('data_type as d')
      .innerJoin('node as n', 'n.id', 'd.node_id')
      .select(['d.origin_key', 'd.retired_at', 'n.text'])
      .where('d.workspace_id', '=', workspace.id)
      .orderBy('n.id')
      .execute()
    const copied = new Set(copies.map((row) => normaliseUuid(String(row.origin_key))))
    const shared = await this.#db.q
      .selectFrom('data_type as d')
      .innerJoin('node as n', 'n.id', 'd.node_id')
      .select(['n.unique_id', 'n.text'])
      .where('d.workspace_id', 'is', null)
      .where('d.retired_at', 'is', null)
      .orderBy('n.id')
      .execute()
    return [
      ...copies
        .filter((row) => row.retired_at === null)
        .map((row) => ({
          key: normaliseUuid(String(row.origin_key)),
          name: String(row.text ?? ''),
        })),
      ...shared
        .filter((row) => !copied.has(normaliseUuid(String(row.unique_id))))
        .map((row) => ({
          key: normaliseUuid(String(row.unique_id)),
          name: String(row.text ?? ''),
        })),
    ]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((row) => row.key)
  }

  get nodes(): NodeRepository {
    return this.#nodes
  }

  /** A deleted one answers only while the items of a type with a field of it open (story 903). */
  async byKey(
    key: string,
    options: { includeRetired?: boolean } = {},
  ): Promise<DataTypeModel | undefined> {
    return (await this.byKeys([key], options))[0]
  }

  /** `byKey` of each, in the order asked, read together. */
  async byKeys(
    keys: readonly string[],
    options: { includeRetired?: boolean } = {},
  ): Promise<DataTypeModel[]> {
    if (keys.length === 0) return []
    const found = new Map<string, DataTypeModel>()
    if (this.#workspace) {
      const copies = await this.#copiesOfKeys(this.#db, keys)
      const readAs = new Map<string, string>()
      for (const key of keys.map(normaliseUuid)) {
        const copy = copies.get(key)
        if (!copy?.retired) readAs.set(copy ? this.#stored(key) : key, key)
      }
      for (const model of await this.inWorkspace(undefined).byKeys([...readAs.keys()], options)) {
        const key = readAs.get(model.key) as string
        found.set(key, { ...model, key })
      }
      return keys.flatMap((key) => found.get(normaliseUuid(key)) ?? [])
    }
    for (const some of inChunks(new Set(keys.map(normaliseUuid)))) {
      const rows = await this.#db.q
        .selectFrom('data_type as d')
        .innerJoin('node as n', 'n.id', 'd.node_id')
        .leftJoin('node as parent', (join) =>
          join.onRef('parent.id', '=', 'n.parent_id').on('n.parent_id', '>', 0),
        )
        .select([
          'n.unique_id',
          'n.text',
          'parent.unique_id as parent_key',
          'd.alias',
          'd.editor_alias',
          'd.editor_ui_alias',
          'd.db_type',
          'd.config',
          'd.node_id',
          'd.retired_at',
        ])
        .where('n.unique_id', 'in', some)
        .execute()
      for (const row of rows) {
        if (row.retired_at !== null && !options.includeRetired)
          if (!(await this.#neededByItems(Number(row.node_id)))) continue
        const key = normaliseUuid(String(row.unique_id))
        found.set(key, {
          key,
          alias: (row.alias as string | null) ?? null,
          name: String(row.text ?? ''),
          editorAlias: String(row.editor_alias),
          editorUiAlias: (row.editor_ui_alias as string | null) ?? null,
          dbType: String(row.db_type),
          values: parseValues(row.config),
          parentKey: row.parent_key === null ? null : normaliseUuid(String(row.parent_key)),
        })
      }
    }
    return keys.flatMap((key) => found.get(normaliseUuid(key)) ?? [])
  }

  /** Whether a type that is in use, or is a part of one that is, has a field of it. */
  async #neededByItems(nodeId: number): Promise<boolean> {
    const rows = await this.#db.q
      .selectFrom('property_type as p')
      .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
      .select('p.id')
      .where('p.data_type_id', '=', nodeId)
      .where('p.retired_at', 'is', null)
      .where((eb) =>
        eb.or([
          eb('ct.retired_at', 'is', null),
          eb.exists(
            eb
              .selectFrom('content as c')
              .select('c.node_id')
              .whereRef('c.content_type_id', '=', 'ct.node_id'),
          ),
          eb.exists(
            eb
              .selectFrom('content_type_composition as cc')
              .innerJoin('content as c', 'c.content_type_id', 'cc.child_content_type_id')
              .select('c.node_id')
              .whereRef('cc.parent_content_type_id', '=', 'ct.node_id'),
          ),
        ]),
      )
      .limit(1)
      .execute()
    return rows.length > 0
  }

  async byAlias(
    alias: string,
    options: { includeRetired?: boolean } = {},
  ): Promise<DataTypeModel | undefined> {
    if (this.#workspace) {
      const copies = await this.#db.q
        .selectFrom('data_type')
        .select(['origin_key', 'retired_at'])
        .where('workspace_id', '=', this.#workspace.id)
        .where('alias', '=', alias)
        .orderBy((eb) => eb.case().when('retired_at', 'is', null).then(0).else(1).end())
        .execute()
      if (copies[0]) return this.byKey(String(copies[0].origin_key))
    }
    const rows = await this.#db.q
      .selectFrom('data_type as d')
      .innerJoin('node as n', 'n.id', 'd.node_id')
      .select('n.unique_id')
      .where('d.alias', '=', alias)
      .where('d.workspace_id', 'is', null)
      .$if(!options.includeRetired, (q) => q.where('d.retired_at', 'is', null))
      .orderBy((eb) => eb.case().when('d.retired_at', 'is', null).then(0).else(1).end())
      .execute()
    if (this.#workspace && rows[0] && (await this.#copyOf(this.#db, String(rows[0].unique_id))))
      return undefined
    return rows[0] ? this.byKey(String(rows[0].unique_id), options) : undefined
  }

  /** `byAlias` of each, by its alias: what a schema sync finds of the files' data types. */
  async byAliases(
    aliases: readonly string[],
    options: { includeRetired?: boolean } = {},
  ): Promise<Map<string, DataTypeModel>> {
    const keys = new Map<string, string>()
    const hidden = new Set<string>()
    const wanted = new Set(aliases)
    for (const some of inChunks(wanted)) {
      if (this.#workspace)
        for (const row of await this.#db.q
          .selectFrom('data_type')
          .select(['alias', 'origin_key'])
          .where('workspace_id', '=', this.#workspace.id)
          .where('alias', 'in', some)
          .orderBy((eb) => eb.case().when('retired_at', 'is', null).then(0).else(1).end())
          .execute())
          if (!keys.has(String(row.alias).toLowerCase()))
            keys.set(String(row.alias).toLowerCase(), String(row.origin_key))
      const rows = await this.#db.q
        .selectFrom('data_type as d')
        .innerJoin('node as n', 'n.id', 'd.node_id')
        .select(['d.alias', 'n.unique_id'])
        .where('d.alias', 'in', some)
        .where('d.workspace_id', 'is', null)
        .$if(!options.includeRetired, (q) => q.where('d.retired_at', 'is', null))
        .orderBy((eb) => eb.case().when('d.retired_at', 'is', null).then(0).else(1).end())
        .execute()
      const copies = this.#workspace
        ? await this.#copiesOfKeys(
            this.#db,
            rows.map((row) => String(row.unique_id)),
          )
        : undefined
      for (const row of rows) {
        const alias = String(row.alias).toLowerCase()
        if (keys.has(alias) || hidden.has(alias)) continue
        if (copies?.has(normaliseUuid(String(row.unique_id)))) hidden.add(alias)
        else keys.set(alias, String(row.unique_id))
      }
    }
    const models = new Map(
      (await this.byKeys([...keys.values()], options)).map((model) => [model.key, model]),
    )
    return new Map(
      // An alias is one whatever its case, and is given as it was asked for.
      [...wanted].flatMap((alias) => {
        const model = models.get(normaliseUuid(keys.get(alias.toLowerCase()) ?? ''))
        return model ? [[alias, model] as const] : []
      }),
    )
  }

  /** The storage type, which decides which `property_data` column a value uses. */
  async storageTypeByPropertyTypeId(propertyTypeId: number): Promise<string | undefined> {
    const rows = await this.#db.q
      .selectFrom('property_type as p')
      .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
      .select('d.db_type')
      .where('p.id', '=', propertyTypeId)
      .execute()
    return rows[0] ? String(rows[0].db_type) : undefined
  }

  async list(skip: number, take: number): Promise<Page<DataTypeModel>> {
    const page = await this.#nodes.children(SystemNodes.Root, ObjectTypes.DataType, skip, take)
    const items: DataTypeModel[] = []
    for (const node of page.items) {
      const dataType = await this.byKey(node.key)
      if (dataType) items.push(dataType)
    }
    return { total: page.total, items }
  }

  async all(): Promise<DataTypeModel[]> {
    if (this.#workspace) return this.byKeys(await this.#listedKeys())
    const rows = await this.#db.q
      .selectFrom('data_type as d')
      .innerJoin('node as n', 'n.id', 'd.node_id')
      .select('n.unique_id')
      .where('d.workspace_id', 'is', null)
      .where('d.retired_at', 'is', null)
      .orderBy('n.text')
      .orderBy('n.id')
      .execute()
    return this.byKeys(rows.map((r) => String(r.unique_id)))
  }

  /** The editor picker's filter: by name fragment and editor aliases. */
  async filter(
    criteria: { name?: string; editorAlias?: string; editorUiAlias?: string },
    paging: { skip: number; take: number },
  ): Promise<{ total: number; items: DataTypeModel[] }> {
    const name = criteria.name?.toLowerCase()
    const items = (await this.all()).filter(
      (d) =>
        (!name || d.name.toLowerCase().includes(name)) &&
        (!criteria.editorAlias || d.editorAlias === criteria.editorAlias) &&
        (!criteria.editorUiAlias || d.editorUiAlias === criteria.editorUiAlias),
    )
    return { total: items.length, items: items.slice(paging.skip, paging.skip + paging.take) }
  }

  /** Whether any current value is saved through this data type; undefined when there is no such type. */
  async isUsed(key: string): Promise<boolean | undefined> {
    if (this.#workspace) {
      if (!(await this.byKey(key))) return undefined
      return this.#heldInWorkspace((await this.referencedBy(key)).map((use) => use.propertyKey))
    }
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== ObjectTypes.DataType) return undefined
    return this.#hasValues('p.data_type_id', node.id)
  }

  /**
   * Whether any current value is saved for the property `alias` of a content type;
   * undefined when the type or the property does not exist.
   */
  async isPropertyUsed(contentTypeKey: string, alias: string): Promise<boolean | undefined> {
    if (this.#workspace) {
      const held = (await this.#types()).find((type) => type.key === normaliseUuid(contentTypeKey))
      const property = held?.properties.find((p) => p.alias === alias)
      return property ? this.#heldInWorkspace([property.key]) : undefined
    }
    const rows = await this.#db.q
      .selectFrom('property_type as p')
      .innerJoin('node as ctn', 'ctn.id', 'p.content_type_id')
      .select('p.id')
      .where('ctn.unique_id', '=', normaliseUuid(contentTypeKey))
      .where('p.alias', '=', alias)
      .where('p.retired_at', 'is', null)
      .execute()
    const property = rows[0]
    if (!property) return undefined
    return this.#hasValues('p.id', Number(property.id))
  }

  /** A current value that holds something: an empty string or an all-null row is not a use. */
  async #hasValues(column: 'p.data_type_id' | 'p.id', id: number): Promise<boolean> {
    const rows = await this.#db.q
      .selectFrom('property_value as v')
      .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
      .select((eb) => eb.lit(1).as('used'))
      .where(column, '=', id)
      .where('v.is_current', '=', this.#db.dialect.boolValue(true))
      .where('p.retired_at', 'is', null)
      .where(holdsSomething)
      .limit(1)
      .execute()
    return rows.length > 0
  }

  /** Every type the workspace sees, of each kind. */
  async #types(): Promise<ContentTypeAggregate[]> {
    const kinds = ['document', 'media', 'member'] as const
    const found = kinds.map((kind) =>
      new ContentTypeRepository(this.#db, { kind, workspace: this.#workspace }).all(),
    )
    return (await Promise.all(found)).flat()
  }

  /**
   * Whether anything the workspace sees holds a value for one of these properties: its own
   * value where it has one, else Main's as it began from; not in what it deletes.
   */
  async #heldInWorkspace(propertyKeys: readonly string[]): Promise<boolean> {
    const { id: workspaceId } = this.#workspace as WorkspaceScope
    if (propertyKeys.length === 0) return false
    const properties = await this.#db.q
      .selectFrom('property_type as p')
      .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
      .select(['p.id', 'p.unique_id', 'p.origin_key'])
      .where((eb) =>
        eb.or([
          eb.and([eb('ct.workspace_id', 'is', null), eb('p.unique_id', 'in', [...propertyKeys])]),
          eb.and([
            eb('ct.workspace_id', '=', workspaceId),
            eb('p.origin_key', 'in', [...propertyKeys]),
          ]),
        ]),
      )
      .execute()
    if (properties.length === 0) return false
    const ids = properties.map((row) => Number(row.id))
    const values = () =>
      this.#db.q
        .selectFrom('property_value as v')
        .innerJoin('node as n', 'n.id', 'v.node_id')
        .leftJoin('workspace_document as wd', (join) =>
          join.onRef('wd.node_id', '=', 'v.node_id').on('wd.workspace_id', '=', workspaceId),
        )
        .where('v.property_type_id', 'in', ids)
        .where((eb) =>
          eb.not(
            eb.exists(
              eb
                .selectFrom('workspace_pending as wp')
                .innerJoin('node as gone', 'gone.id', 'wp.node_id')
                .select('wp.id')
                .where('wp.workspace_id', '=', workspaceId)
                .where('wp.kind', 'in', ['trash', 'delete'])
                .where((w) =>
                  w.or([
                    w('gone.id', '=', w.ref('n.id')),
                    w('n.path', 'like', sql<string>`gone.path || ',%'`),
                  ]),
                ),
            ),
          ),
        )
    const untouched = await values()
      .select('v.id')
      .where('wd.node_id', 'is', null)
      .where('v.workspace_id', 'is', null)
      .where('v.is_current', '=', this.#db.dialect.boolValue(true) as boolean)
      .where(holdsSomething)
      .limit(1)
      .execute()
    if (untouched.length > 0) return true
    const rows = await values()
      .select((eb) => [
        'v.node_id',
        'v.property_type_id',
        'v.language_id',
        'v.segment',
        'v.environment',
        'v.workspace_id',
        eb.case().when(holdsSomething(eb)).then(1).else(0).end().as('held'),
      ])
      .where('wd.node_id', 'is not', null)
      .where((eb) =>
        eb.or([
          eb('v.workspace_id', '=', workspaceId),
          eb.and([
            eb('v.workspace_id', 'is', null),
            eb('v.event_id', '<=', eb.ref('wd.base_event_id')),
          ]),
        ]),
      )
      .orderBy('v.id')
      .execute()
    const standsFor = new Map(
      properties.map((row) => [Number(row.id), String(row.origin_key ?? row.unique_id)]),
    )
    const latest = new Map<string, boolean>()
    // The workspace's own come last, so each is laid over Main's.
    for (const own of [false, true])
      for (const row of rows)
        if ((row.workspace_id !== null) === own)
          latest.set(
            [
              row.node_id,
              standsFor.get(Number(row.property_type_id))?.toLowerCase(),
              row.language_id,
              row.segment,
              row.environment,
            ].join('|'),
            Number(row.held) === 1,
          )
    return [...latest.values()].includes(true)
  }

  /** Property types using this data type, with the type each belongs to; in Main, Main's alone. */
  async referencedBy(key: string): Promise<
    Array<{
      propertyKey: string
      alias: string
      name: string
      contentType: { key: string; alias: string; name: string; icon: string }
    }>
  > {
    if (this.#workspace)
      return (await this.#types())
        .sort((a, b) => a.name.localeCompare(b.name))
        .flatMap((type) =>
          type.properties
            .filter((p) => p.dataTypeKey === normaliseUuid(key))
            .map((p) => ({
              propertyKey: p.key,
              alias: p.alias,
              name: p.name,
              contentType: { key: type.key, alias: type.alias, name: type.name, icon: type.icon },
            })),
        )
    return (await this.#referring(key)).filter((use) => !use.inWorkspace)
  }

  /** The names of the types with a field of it, or listing what is under their items by it. */
  async typesUsing(key: string): Promise<string[]> {
    const wanted = normaliseUuid(key)
    return (await this.#types())
      .filter(
        (type) =>
          type.collectionKey === wanted || type.properties.some((p) => p.dataTypeKey === wanted),
      )
      .map((type) => type.name)
      .sort((a, b) => a.localeCompare(b))
  }

  /** Whether a type of an open workspace names Main's own, which keeps it in Main. */
  async usedInWorkspace(key: string): Promise<boolean> {
    return (await this.#referring(key)).some((use) => use.inWorkspace)
  }

  async #referring(key: string) {
    const node = await this.#nodes.byKey(key)
    if (!node) return []
    const rows = await this.#db.q
      .selectFrom('property_type as p')
      .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
      .innerJoin('node as ctn', 'ctn.id', 'ct.node_id')
      .select([
        'p.unique_id',
        'p.alias',
        'p.name',
        'ctn.unique_id as type_key',
        'ct.alias as type_alias',
        'ctn.text as type_name',
        'ct.icon',
        'ct.workspace_id',
      ])
      .where('p.data_type_id', '=', node.id)
      .where('p.retired_at', 'is', null)
      .where('ct.retired_at', 'is', null)
      .orderBy('ctn.text')
      .orderBy('p.sort_order')
      .execute()
    return rows.map((row) => ({
      inWorkspace: row.workspace_id !== null,
      propertyKey: normaliseUuid(String(row.unique_id)),
      alias: String(row.alias),
      name: String(row.name),
      contentType: {
        key: normaliseUuid(String(row.type_key)),
        alias: String(row.type_alias),
        name: String(row.type_name ?? ''),
        icon: String(row.icon ?? 'icon-document'),
      },
    }))
  }

  async move(key: string, parentKey: string | null): Promise<boolean> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== ObjectTypes.DataType) return false
    const parentId = parentKey ? (await this.#nodes.byKey(parentKey))?.id : SystemNodes.Root
    if (parentId === undefined) return false
    await this.#nodes.move(node.id, parentId)
    return true
  }

  async copy(key: string, parentKey: string | null): Promise<DataTypeModel | undefined> {
    const source = await this.byKey(key)
    if (!source) return undefined
    return this.save({
      ...source,
      key: crypto.randomUUID(),
      alias: null,
      name: `${source.name} (copy)`,
      parentKey,
    })
  }

  /** Story 973: a grid's settings, each area with the keys it had in what they replace. */
  async #keepingAreas(model: DataTypeModel): Promise<DataTypeModel> {
    if (model.editorAlias !== BLOCK_GRID_EDITOR_ALIAS) return model
    return keepingAreas(model, await this.byKey(model.key, { includeRetired: true }))
  }

  /**
   * Saves each as `save` does, in the order given. One that is stored as it would be written is
   * left, and what a workspace has no copy of yet is copied together (story 1101).
   */
  async saveAll(
    models: readonly DataTypeModel[],
    save: (model: DataTypeModel, one: () => Promise<DataTypeModel>) => Promise<unknown>,
  ): Promise<void> {
    const keys = models.map((model) => normaliseUuid(model.key))
    const before = new Map(
      (await this.byKeys(keys, { includeRetired: true })).map((model) => [model.key, model]),
    )
    const live = new Set<string>()
    const unheld = new Set<string>()
    if (this.#workspace) {
      const copies = await this.#copiesOfKeys(this.#db, keys)
      for (const key of keys) {
        const copy = copies.get(key)
        if (!copy) unheld.add(key)
        else if (!copy.retired) live.add(key)
      }
    } else
      for (const some of inChunks(new Set(keys)))
        for (const row of await this.#db.q
          .selectFrom('data_type as d')
          .innerJoin('node as n', 'n.id', 'd.node_id')
          .select('n.unique_id')
          .where('n.unique_id', 'in', some)
          .where('d.retired_at', 'is', null)
          .execute())
          live.add(normaliseUuid(String(row.unique_id)))
    const changed: DataTypeModel[] = []
    const copied: DataTypeModel[] = []
    for (const model of models) {
      const key = normaliseUuid(model.key)
      const was = before.get(key)
      const written = keepingAreas(model, was)
      // Given twice, the last is what is kept, as when each is saved.
      if (unheld.delete(key)) copied.push(written)
      else if (!was || !live.has(key) || !isStoredAs(was, written)) changed.push(model)
    }
    await this.#copyAll(copied)
    for (const model of changed) await save(model, () => this.save(model))
  }

  /** The workspace's first copies of these. */
  async #copyAll(models: readonly DataTypeModel[]): Promise<void> {
    const workspace = this.#workspace
    if (!workspace || models.length === 0) return
    const parents = new Map(
      (
        await this.#nodes.byKeys([...new Set(models.flatMap((model) => model.parentKey ?? []))])
      ).map((node) => [node.key, node.id]),
    )
    const under = grouped(models, ({ parentKey }) =>
      parentKey ? (parents.get(normaliseUuid(parentKey)) ?? SystemNodes.Root) : SystemNodes.Root,
    )
    await this.#db.transaction(async (tx) => {
      for (const [parentId, some] of under) {
        const ids = await new NodeRepository(tx).createAll(
          parentId,
          ObjectTypes.WorkspaceDataType,
          some.map((model) => ({ key: this.#stored(model.key), text: model.name })),
        )
        const rows = some.map((model) => ({
          node_id: ids.get(this.#stored(model.key)) as number,
          workspace_id: workspace.id,
          origin_key: normaliseUuid(model.key),
          ...columnsOf(model),
        }))
        for (const part of inChunks(rows)) await tx.q.insertInto('data_type').values(part).execute()
      }
    })
  }

  /** `isNew` refuses an id something has, but for a deleted data type's, which comes back. */
  async save(
    given: DataTypeModel,
    userId?: number,
    options: { isNew?: boolean } = {},
  ): Promise<DataTypeModel> {
    if (options.isNew)
      await refuseIdInUse(this.#db, given.key, {
        workspace: this.#workspace?.id,
        revives: [ObjectTypes.DataType, ObjectTypes.WorkspaceDataType],
      })
    const model = await this.#keepingAreas(given)
    if (this.#workspace) {
      const workspace = this.#workspace
      return this.#db.transaction(async (tx) => {
        const stored = this.#stored(model.key)
        const existing = await this.#copyOf(tx, model.key)
        await new DataTypeRepository(tx).#write(
          { ...model, key: stored },
          userId,
          existing ? undefined : { workspaceId: workspace.id, originKey: normaliseUuid(model.key) },
        )
        return (await this.#within(tx).byKey(model.key)) as DataTypeModel
      })
    }
    return this.#write(model, userId)
  }

  #within(db: Db): DataTypeRepository {
    return new DataTypeRepository(db, this.#workspace ? { workspace: this.#workspace } : {})
  }

  async #write(
    model: DataTypeModel,
    userId: number | undefined,
    copy?: { workspaceId: number; originKey: string },
  ): Promise<DataTypeModel> {
    return this.#db.transaction(async (tx) => {
      const repo = new DataTypeRepository(tx)
      const objectType = copy ? ObjectTypes.WorkspaceDataType : ObjectTypes.DataType
      const existing = ownNode(await repo.nodes.byKey(model.key), [
        ObjectTypes.DataType,
        ObjectTypes.WorkspaceDataType,
      ])
      const columns = columnsOf(model)
      if (existing) {
        await repo.nodes.rename(existing.id, model.name)
        await tx.q
          .updateTable('data_type')
          .set({ ...columns, retired_at: null })
          .where('node_id', '=', existing.id)
          .execute()
      } else {
        const parentId = model.parentKey
          ? ((await repo.nodes.byKey(model.parentKey))?.id ?? SystemNodes.Root)
          : SystemNodes.Root
        const node = await repo.nodes.create({
          key: model.key,
          parentId,
          objectType,
          text: model.name,
          userId,
        })
        await tx.q
          .insertInto('data_type')
          .values({
            node_id: node.id,
            workspace_id: copy?.workspaceId ?? null,
            origin_key: copy?.originKey ?? null,
            ...columns,
          })
          .execute()
      }
      const saved = await repo.byKey(model.key)
      if (!saved) throw new Error('Data type could not be read back after saving.')
      return saved
    })
  }

  async delete(key: string): Promise<boolean> {
    if (this.#workspace) {
      const workspace = this.#workspace
      const copy = await this.#copyOf(this.#db, key)
      if (copy?.retired) return false
      const shared = (await this.#nodes.byKey(key))?.objectType === ObjectTypes.DataType
      if (!shared) return copy ? new DataTypeRepository(this.#db).#remove(copy.nodeId) : false
      // A Main data type removed in the workspace is a retired copy, which hides Main's.
      if (!copy) {
        const found = await this.inWorkspace(undefined).byKey(key)
        if (!found) return false
        await this.save(found)
      }
      await this.#db.q
        .updateTable('data_type')
        .set({ retired_at: DbDate.toDb(new Date()) })
        .where('workspace_id', '=', workspace.id)
        .where('origin_key', '=', normaliseUuid(key))
        .execute()
      return true
    }
    // For good unless something names it, a removed property too: its kept values are read by it.
    return this.#db.transaction(async (tx) => {
      const nodeId = await new DataTypeRepository(tx).retire(key)
      if (nodeId !== undefined) await dropUnneededDataTypes(tx, { nodeId })
      return nodeId !== undefined
    })
  }

  /** Main's, out of every list and picker, its settings kept until a purge; its node where it was live. */
  async retire(key: string): Promise<number | undefined> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== ObjectTypes.DataType) return undefined
    const done = await this.#db.q
      .updateTable('data_type')
      .set({ retired_at: DbDate.toDb(new Date()) })
      .where('node_id', '=', node.id)
      .where('retired_at', 'is', null)
      .returning('node_id')
      .execute()
    return done.length > 0 ? node.id : undefined
  }

  async #remove(nodeId: number): Promise<boolean> {
    const node = { id: nodeId }
    return this.#db.transaction(async (tx) => {
      await tx.q.deleteFrom('data_type').where('node_id', '=', node.id).execute()
      await tx.q.deleteFrom('node').where('id', '=', node.id).execute()
      return true
    })
  }
}
