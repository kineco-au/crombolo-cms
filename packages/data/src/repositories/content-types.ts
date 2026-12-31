/**
 * The content-type aggregate repository.
 *
 * A content type is saved as one document by the editor, so it is loaded and
 * written as one aggregate here: the type row, its groups, its properties, its
 * compositions, allowed children and templates.
 *
 * Groups and properties are upserted by key and never deleted-and-reinserted:
 * values reference property-type ids, so a delete would orphan every value ever
 * written. A property absent from the aggregate is **retired** — kept, hidden,
 * values intact — and one that reappears is **revived**.
 */

import {
  COMMERCE_CART_TYPE_KEY,
  type ContentTypeAggregate,
  ContentVariation,
  ENVIRONMENT_VARIATION,
  editorAlias18,
  type FormTypeSettings,
  isFileFolderType,
  isFileTreeType,
  isFileType,
  normaliseUuid,
  ObjectTypes,
  PRODUCT_CATALOGUE_TYPE_KEY,
  type PropertyGroupModel,
  PropertyGroupType,
  type PropertyTypeModel,
  type SeoMapping,
  type SiteSearchLevel,
  type StoredFormField,
  SystemNodes,
  variationFlags,
  variesByCulture,
  variesByEnvironment,
  variesBySegment,
} from '@crombolo/core'
import type { ExpressionBuilder } from 'kysely'
import { appendCacheInstruction } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { ownNode, refuseIdInUse } from '../id-in-use.ts'
import { pendingUntil } from '../pending.ts'
import { grouped, inChunks, ReadAhead } from '../read-ahead.ts'
import { currentSchemaState, type NodeSchemaState } from '../schema-state.ts'
import { queueContentTypesForSearch, queueEverythingForSearch } from '../search.ts'
import {
  keepsSensitiveFields,
  SensitiveFieldKept,
  sameSensitiveField,
} from '../sensitive-fields.ts'
import type { CoreTables } from '../tables.gen.ts'
import { type WorkspaceScope, workspaceRowKey } from '../workspace-keys.ts'
import { waitingInBin } from './binned-types.ts'
import type { Leaving } from './goes-with.ts'
import { carryLanguageSetting, carryTypeLanguage, holdingItems } from './language-setting.ts'
import { NodeRepository, type NodeRow } from './nodes.ts'
import { dropUnneededDataTypes } from './retired.ts'
import { anyBlockOf } from './type-uses.ts'

const SHOP_PAGE_TYPES = new Set<string>([COMMERCE_CART_TYPE_KEY, PRODUCT_CATALOGUE_TYPE_KEY])

const GROUP_TYPE_NAMES = ['Group', 'Tab'] as const

/**
 * The live properties of a type, by alias, variation, storage and search
 * settings, and whether the type is in site search: what its items are indexed by.
 */
async function propertySignature(db: Db, contentTypeNodeId: number): Promise<string> {
  const rows = await db.q
    .selectFrom('property_type as p')
    .select(['p.id', 'p.alias', 'p.variations', 'p.data_type_id', 'p.searchable', 'p.site_search'])
    .where('p.content_type_id', '=', contentTypeNodeId)
    .where('p.retired_at', 'is', null)
    .orderBy('p.id')
    .execute()
  const [type] = await db.q
    .selectFrom('content_type')
    .select(['site_search', 'site_settings'])
    .where('node_id', '=', contentTypeNodeId)
    .execute()
  return [
    // A site's settings page is never searched (story 058).
    `site:${type ? fromDbBool(type.site_search) && !fromDbBool(type.site_settings) : true}`,
    ...rows.map(
      (row) =>
        `${row.id}:${row.alias}:${row.variations}:${row.data_type_id}:${fromDbBool(row.searchable)}:${row.site_search}`,
    ),
  ].join('|')
}

/** How a property's site-search setting is stored: its level, or `off`. */
/** A type's search and sharing values as stored: JSON, or null when it sets none. */
function seoColumn(mapping: SeoMapping | null): string | null {
  const set = Object.entries(mapping ?? {}).filter(
    ([, value]) => typeof value === 'string' && value !== '',
  )
  return set.length > 0 ? JSON.stringify(Object.fromEntries(set)) : null
}

/** A form's type's settings, or a field's, as stored: JSON, or null for anything else. */
const formColumn = (settings: object | null): string | null =>
  settings === null ? null : JSON.stringify(settings)

function formFromColumn<T extends object>(value: unknown): T | null {
  if (typeof value !== 'string' || value === '') return null
  try {
    return JSON.parse(value) as T
  } catch {
    return null
  }
}

function seoFromColumn(value: unknown): SeoMapping | null {
  if (typeof value !== 'string' || value === '') return null
  try {
    return JSON.parse(value) as SeoMapping
  } catch {
    return null
  }
}

function siteSearchColumn(value: SiteSearchLevel | false | undefined): string {
  return value === false ? 'off' : (value ?? 'normal')
}

function siteSearchFromColumn(value: unknown): SiteSearchLevel | false {
  return value === 'off' ? false : value === 'high' || value === 'low' ? value : 'normal'
}

export interface SaveContentTypeOptions {
  userId?: number
  /** The schema state that introduced anything created by this save. */
  sinceStateId?: number
  /** Story 928: takes a property another type still has, as one the caller knows that type gives up. */
  takesProperties?: boolean
  /** Refuses an id something has, but for a deleted type's, which comes back (story 1007). */
  isNew?: boolean
}

/** A property removed from its type and kept, with its values, for revival. */
export interface RetiredProperty {
  key: string
  alias: string
  dataTypeKey: string
  retiredAt: Date
}

/** Content types and media types share one table, told apart by node object type. */
export type ContentTypeKind = 'document' | 'media' | 'member'

export const CONTENT_TYPE_OBJECT_TYPES: Record<
  ContentTypeKind,
  { item: string; container: string }
> = {
  document: { item: ObjectTypes.DocumentType, container: ObjectTypes.DocumentTypeContainer },
  media: { item: ObjectTypes.MediaType, container: ObjectTypes.MediaTypeContainer },
  member: { item: ObjectTypes.MemberType, container: ObjectTypes.MemberTypeContainer },
}

/** The object type a workspace's copy of each kind carries (story 376). */
export const WORKSPACE_TYPE_OBJECT_TYPES: Record<ContentTypeKind, string> = {
  document: ObjectTypes.WorkspaceDocumentType,
  media: ObjectTypes.WorkspaceMediaType,
  member: ObjectTypes.WorkspaceMemberType,
}

export interface ContentTypeRepositoryOptions {
  /** The state this node runs at; elements newer than it are marked pending. */
  nodeState?: NodeSchemaState
  /** Which kind of type this repository reads and writes. Default document. */
  kind?: ContentTypeKind
  /**
   * A workspace's view (story 376): its copies of types where it has them, and
   * Main's otherwise, each under the key it stands for.
   */
  workspace?: WorkspaceScope
  /** Internal: rows written as this workspace's copies, under their stored keys. */
  copiesOf?: number
}

/** An item another may go under: its name, and its type as stored and as a workspace reads it. */
interface PlacementParent {
  name: string
  typeId: number
  typeKey: string
  readAs: string
}

/** A type's row as a workspace's listing merges it over Main's. */
interface ListedType {
  key: string
  alias: string
  name: string
  allowAtRoot: boolean
  isElement: boolean
  allowInLibrary: boolean
  siteSettings: boolean
  seo: unknown
}

/** A type's name is another's that was deleted, and items or blocks are still made of that one. */
export class AliasOfDeletedType extends Error {
  constructor(alias: string) {
    super(`The alias '${alias}' is already in use.`)
  }
}

/** Story 928: a property saved on a type is one another type still has. */
export class PropertyOnAnotherType extends Error {
  constructor(property: string, type: string) {
    super(`"${property}" is on "${type}". Take it off there first.`)
  }
}

/** A property Main has retired, and the open workspaces, by name, whose own type still has it. */
export interface RetiredInWorkspaces {
  type: string
  alias: string
  workspaces: string[]
}

/** The alias a removed property had, before another of its type took the name (`heldAlias`). */
export const propertyAliasOf = (row: { id: unknown; alias: unknown }): string => {
  const [alias, own] = [String(row.alias), `-${row.id}`]
  return alias.endsWith(own) ? alias.slice(0, -own.length) : alias
}
const heldAlias = (alias: string, id: number): string => `${propertyAliasOf({ id, alias })}-${id}`

/** A deleted type, by the alias it had; `used` where items or blocks are still made of it. */
export interface RetiredType {
  key: string
  kind: ContentTypeKind
  isElement: boolean
  used: boolean
}

export interface ItemNamed {
  id: number
  name: string
}

/** Whether items are made of a type, or of one composed of it. */
const usedType = (eb: ExpressionBuilder<{ ct: CoreTables['content_type'] } & CoreTables, 'ct'>) =>
  eb.or([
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
  ])

type StoredBool = (value: boolean) => ReturnType<Db['dialect']['boolValue']>

/** What every save of a type writes to its row. */
const typeColumns = (type: ContentTypeAggregate, bool: StoredBool) => ({
  alias: type.alias,
  icon: type.icon ?? null,
  description: type.description ?? null,
  list_view: type.collectionKey ?? null,
  is_element: bool(type.isElement),
  allow_in_library: bool(type.allowedInLibrary),
  allow_at_root: bool(type.allowedAsRoot),
  variations: variationFlags(type.variesByCulture, type.variesBySegment),
  prevent_cleanup: bool(type.cleanup.preventCleanup),
  keep_all_versions_newer_than_days: type.cleanup.keepAllVersionsNewerThanDays ?? null,
  keep_latest_version_per_day_for_days: type.cleanup.keepLatestVersionPerDayForDays ?? null,
  since_version: type.sinceVersion ?? null,
})

/** What every save of a property writes to its row, but for the rows it names. */
const propertyColumns = (property: PropertyTypeModel, bool: StoredBool) => ({
  alias: property.alias,
  name: property.name,
  description: property.description ?? null,
  sort_order: property.sortOrder,
  mandatory: bool(property.mandatory),
  mandatory_message: property.mandatoryMessage ?? null,
  validation_reg_exp: property.regEx ?? null,
  validation_reg_exp_message: property.regExMessage ?? null,
  label_on_top: bool(property.labelOnTop),
  variations:
    variationFlags(property.variesByCulture, property.variesBySegment) |
    (property.variesByEnvironment ? ENVIRONMENT_VARIATION : 0),
  since_version: property.sinceVersion ?? null,
})

const latestVersionId = async (db: Db): Promise<number> =>
  Number(
    (
      await db.q
        .selectFrom('content_version')
        .select((eb) => eb.fn.max('id').as('id'))
        .executeTakeFirst()
    )?.id ?? 0,
  )

/** Whether a save of `type` would leave its rows as they are read in `was`: of what it says nothing, it changes nothing. */
function isStoredAs(
  was: ContentTypeAggregate,
  type: ContentTypeAggregate,
  kind: ContentTypeKind,
): boolean {
  const flag = (value: boolean) => value
  const said = <T>(value: T | undefined, column: (value: T) => unknown, held: T | undefined) =>
    value === undefined ? undefined : [column(value), held === undefined ? null : column(held)]
  const agree = (pairs: ReadonlyArray<unknown[] | undefined>) =>
    pairs.every((pair) => pair === undefined || pair[0] === pair[1])
  const key = (one: string | null | undefined) => (one ? normaliseUuid(one) : null)
  const row = (one: ContentTypeAggregate) => ({
    ...typeColumns(one, flag as StoredBool),
    list_view: key(one.collectionKey),
    name: one.name,
    containers: one.containers
      .map((c) => [
        key(c.key),
        c.name ?? null,
        c.alias ?? null,
        c.type,
        c.sortOrder,
        key(c.parentKey),
      ])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
    compositions: one.compositions.map((c) => key(c.contentTypeKey)),
    allowed: one.allowedContentTypes
      .map((c) => [key(c.contentTypeKey), c.sortOrder])
      .sort((a, b) => String(a[0]).localeCompare(String(b[0]))),
  })
  if (!Bun.deepEquals(row(was), row(type)) || was.properties.length !== type.properties.length)
    return false
  if (
    !agree([
      said(type.siteSearch, Boolean, was.siteSearch),
      said(type.siteSettings, Boolean, was.siteSettings),
      said(type.leaveOutWhereMissing, Boolean, was.leaveOutWhereMissing),
      said(type.seo, seoColumn, was.seo ?? null),
      said(type.formType, formColumn, was.formType ?? null),
    ])
  )
    return false
  const held = new Map(was.properties.map((p) => [key(p.key), p]))
  return type.properties.every((p) => {
    const has = held.get(key(p.key))
    if (!has) return false
    const row = (one: PropertyTypeModel) => ({
      ...propertyColumns(one, flag as StoredBool),
      dataType: key(one.dataTypeKey),
      container: key(one.containerKey),
      ...(kind === 'member'
        ? {
            edit: one.memberCanEdit === true,
            view: one.memberCanView === true,
            sensitive: one.isSensitive === true,
          }
        : {}),
    })
    const { variesByEnvironment = has.variesByEnvironment === true } = p
    return (
      Bun.deepEquals(row({ ...p, variesByEnvironment }), row(has)) &&
      agree([
        said(p.searchable, Boolean, has.searchable !== false),
        said(p.siteSearch, siteSearchColumn, has.siteSearch),
        said(p.formField, formColumn, has.formField ?? null),
      ])
    )
  })
}

export class ContentTypeRepository {
  #db: Db
  #nodes: NodeRepository
  #nodeState: NodeSchemaState | undefined
  #objectType: string
  #kind: ContentTypeKind
  #workspace: WorkspaceScope | undefined
  #copiesOf: number | undefined

  constructor(db: Db, options: ContentTypeRepositoryOptions = {}) {
    this.#db = db
    this.#nodes = new NodeRepository(db)
    this.#nodeState = options.nodeState
    this.#kind = options.kind ?? 'document'
    this.#workspace = options.workspace
    this.#copiesOf = options.copiesOf
    this.#objectType =
      this.#copiesOf === undefined
        ? CONTENT_TYPE_OBJECT_TYPES[this.#kind].item
        : WORKSPACE_TYPE_OBJECT_TYPES[this.#kind]
  }

  /** The same repository in a workspace's view (undefined: Main's). */
  inWorkspace(workspace: WorkspaceScope | undefined): ContentTypeRepository {
    return new ContentTypeRepository(this.#db, {
      nodeState: this.#nodeState,
      kind: this.#kind,
      ...(workspace ? { workspace } : {}),
    })
  }

  // ---------------------------------------------------------------- workspaces (story 376)

  #shared(db: Db = this.#db): ContentTypeRepository {
    return new ContentTypeRepository(db, { nodeState: this.#nodeState, kind: this.#kind })
  }

  #copies(db: Db = this.#db): ContentTypeRepository {
    return new ContentTypeRepository(db, {
      nodeState: this.#nodeState,
      kind: this.#kind,
      copiesOf: (this.#workspace as WorkspaceScope).id,
    })
  }

  #stored(key: string): string {
    return workspaceRowKey((this.#workspace as WorkspaceScope).key, normaliseUuid(key))
  }

  /** The workspace's copy of a type, live or retired, by the key it stands for. */
  async #copyOf(key: string): Promise<{ nodeId: number; retired: boolean } | undefined> {
    return (await this.#copiesOfKeys([key])).get(normaliseUuid(key))
  }

  /** `#copyOf` each, by the key it stands for. */
  async #copiesOfKeys(
    keys: readonly string[],
  ): Promise<Map<string, { nodeId: number; retired: boolean }>> {
    const standsFor = new Map(keys.map((key) => [this.#stored(key), normaliseUuid(key)]))
    const out = new Map<string, { nodeId: number; retired: boolean }>()
    for (const some of inChunks(standsFor.keys()))
      for (const row of await this.#db.q
        .selectFrom('content_type as ct')
        .innerJoin('node as n', 'n.id', 'ct.node_id')
        .select(['n.unique_id', 'ct.node_id', 'ct.retired_at'])
        .where('n.unique_id', 'in', some)
        .where('ct.workspace_id', '=', (this.#workspace as WorkspaceScope).id)
        .execute())
        out.set(standsFor.get(normaliseUuid(String(row.unique_id))) as string, {
          nodeId: Number(row.node_id),
          retired: row.retired_at !== null,
        })
    return out
  }

  /**
   * The node a type is read from in the workspace: its copy where it has one, or
   * Main's. Takes a node id, which a page's `content_type_id` is.
   */
  async readNodeId(nodeId: number): Promise<number> {
    if (!this.#workspace) return nodeId
    const node = await this.#nodes.byId(nodeId)
    if (!node || node.objectType !== CONTENT_TYPE_OBJECT_TYPES[this.#kind].item) return nodeId
    return (await this.#copyOf(node.key))?.nodeId ?? nodeId
  }

  /** Every type the workspace sees: its live copies over Main's, each by the key it stands for. */
  async #listed(): Promise<ListedType[]> {
    const workspace = this.#workspace as WorkspaceScope
    const columns = [
      'ct.alias',
      'n.text',
      'ct.allow_at_root',
      'ct.is_element',
      'ct.allow_in_library',
      'ct.site_settings',
      'ct.seo',
      'ct.retired_at',
    ] as const
    const toListed = (key: string, row: Record<string, unknown>): ListedType => ({
      key: normaliseUuid(key),
      alias: String(row.alias),
      name: String(row.text ?? ''),
      allowAtRoot: fromDbBool(row.allow_at_root),
      isElement: fromDbBool(row.is_element),
      allowInLibrary: fromDbBool(row.allow_in_library),
      siteSettings: fromDbBool(row.site_settings),
      seo: row.seo,
    })
    const copies = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select([...columns, 'ct.origin_key'])
      .where('ct.workspace_id', '=', workspace.id)
      .where('n.node_object_type', '=', WORKSPACE_TYPE_OBJECT_TYPES[this.#kind])
      .execute()
    const copied = new Set(copies.map((row) => normaliseUuid(String(row.origin_key))))
    const shared = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select([...columns, 'n.unique_id'])
      .where('ct.retired_at', 'is', null)
      .where('n.node_object_type', '=', CONTENT_TYPE_OBJECT_TYPES[this.#kind].item)
      .execute()
    return [
      ...copies
        .filter((row) => row.retired_at === null)
        .map((row) => toListed(String(row.origin_key), row)),
      ...shared
        .filter((row) => !copied.has(normaliseUuid(String(row.unique_id))))
        .map((row) => toListed(String(row.unique_id), row)),
    ].sort((a, b) => a.name.localeCompare(b.name))
  }

  /** Keys as stored, back to the keys they stand for. */
  async #origins(keys: readonly string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>()
    const wanted = [...new Set(keys.map(normaliseUuid))]
    if (wanted.length === 0) return out
    const keep = (rows: ReadonlyArray<{ unique_id: unknown; origin_key: unknown }>) => {
      for (const row of rows)
        out.set(normaliseUuid(String(row.unique_id)), normaliseUuid(String(row.origin_key)))
    }
    for (const some of inChunks(wanted)) {
      keep(
        await this.#db.q
          .selectFrom('content_type as t')
          .innerJoin('node as n', 'n.id', 't.node_id')
          .select(['n.unique_id', 't.origin_key'])
          .where('n.unique_id', 'in', some)
          .where('t.origin_key', 'is not', null)
          .execute(),
      )
      keep(
        await this.#db.q
          .selectFrom('data_type as t')
          .innerJoin('node as n', 'n.id', 't.node_id')
          .select(['n.unique_id', 't.origin_key'])
          .where('n.unique_id', 'in', some)
          .where('t.origin_key', 'is not', null)
          .execute(),
      )
      for (const table of ['property_type', 'property_type_group'] as const)
        keep(
          await this.#db.q
            .selectFrom(table)
            .select(['unique_id', 'origin_key'])
            .where('unique_id', 'in', some)
            .where('origin_key', 'is not', null)
            .execute(),
        )
    }
    return out
  }

  /** Copies as the workspace reads them: every key the one it stands for. */
  async #asRead(copies: readonly ContentTypeAggregate[]): Promise<ContentTypeAggregate[]> {
    const origins = await this.#origins(
      copies.flatMap((stored) => [
        stored.key,
        ...stored.containers.flatMap((c) => [c.key, ...(c.parentKey ? [c.parentKey] : [])]),
        ...stored.properties.flatMap((p) => [p.key, p.dataTypeKey]),
        ...stored.compositions.map((c) => c.contentTypeKey),
        ...stored.allowedContentTypes.map((c) => c.contentTypeKey),
      ]),
    )
    const back = (key: string) => origins.get(normaliseUuid(key)) ?? key
    return copies.map((stored) => ({
      ...stored,
      key: back(stored.key),
      containers: stored.containers.map((c) => ({
        ...c,
        key: back(c.key),
        parentKey: c.parentKey ? back(c.parentKey) : null,
      })),
      properties: stored.properties.map((p) => ({
        ...p,
        key: back(p.key),
        dataTypeKey: back(p.dataTypeKey),
        containerKey: p.containerKey ? back(p.containerKey) : null,
      })),
      compositions: stored.compositions.map((c) => ({
        ...c,
        contentTypeKey: back(c.contentTypeKey),
      })),
      allowedContentTypes: stored.allowedContentTypes.map((c) => ({
        ...c,
        contentTypeKey: back(c.contentTypeKey),
      })),
    }))
  }

  /** A type as the workspace saves it: its own keys stored, references to what it copied too. */
  async #asStored(db: Db, aggregate: ContentTypeAggregate): Promise<ContentTypeAggregate> {
    const workspace = this.#workspace as WorkspaceScope
    const copied = async (table: 'content_type' | 'data_type', key: string) => {
      const stored = this.#stored(key)
      // Story 912: a type naming itself is not stored yet the first time.
      if (table === 'content_type' && normaliseUuid(key) === normaliseUuid(aggregate.key))
        return stored
      const rows =
        table === 'content_type'
          ? await db.q
              .selectFrom('content_type as t')
              .innerJoin('node as n', 'n.id', 't.node_id')
              .select('t.node_id')
              .where('n.unique_id', '=', stored)
              .where('t.workspace_id', '=', workspace.id)
              .execute()
          : await db.q
              .selectFrom('data_type as t')
              .innerJoin('node as n', 'n.id', 't.node_id')
              .select('t.node_id')
              .where('n.unique_id', '=', stored)
              .where('t.workspace_id', '=', workspace.id)
              .execute()
      return rows.length > 0 ? stored : key
    }
    const own = (key: string) => this.#stored(key)
    const kept = await this.#keptUnder(
      db,
      aggregate.properties.map((p) => p.key),
    )
    const properties: PropertyTypeModel[] = []
    for (const p of aggregate.properties)
      properties.push({
        ...p,
        key: kept.get(normaliseUuid(p.key)) ?? own(p.key),
        dataTypeKey: await copied('data_type', p.dataTypeKey),
        containerKey: p.containerKey ? own(p.containerKey) : null,
      })
    const compositions = []
    for (const c of aggregate.compositions)
      compositions.push({ ...c, contentTypeKey: await copied('content_type', c.contentTypeKey) })
    const allowedContentTypes = []
    for (const c of aggregate.allowedContentTypes)
      allowedContentTypes.push({
        ...c,
        contentTypeKey: await copied('content_type', c.contentTypeKey),
      })
    return {
      ...aggregate,
      key: own(aggregate.key),
      containers: aggregate.containers.map((c) => ({
        ...c,
        key: own(c.key),
        parentKey: c.parentKey ? own(c.parentKey) : null,
      })),
      properties,
      compositions,
      allowedContentTypes,
    }
  }

  /**
   * Story 928: the keys of the workspace's live properties that stand for these of Main's under a
   * key of their own, as one it made again does (`#madeAgain`).
   */
  async #keptUnder(db: Db, keys: readonly string[]): Promise<Map<string, string>> {
    if (keys.length === 0) return new Map()
    const rows = await db.q
      .selectFrom('property_type as p')
      .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
      .select(['p.unique_id', 'p.origin_key'])
      .where('p.origin_key', 'in', keys.map(normaliseUuid))
      .where('p.retired_at', 'is', null)
      .where('ct.workspace_id', '=', (this.#workspace as WorkspaceScope).id)
      .where('ct.retired_at', 'is', null)
      .execute()
    return new Map(
      rows.map((row) => [
        normaliseUuid(String(row.origin_key)),
        normaliseUuid(String(row.unique_id)),
      ]),
    )
  }

  /** Saves the workspace's copy of a type, marking each row with the key it stands for. */
  async #saveCopy(
    aggregate: ContentTypeAggregate,
    options: SaveContentTypeOptions,
  ): Promise<ContentTypeAggregate> {
    return this.#db.transaction(async (tx) => {
      const held = await this.#yieldAlias(tx, aggregate)
      const stored = await this.#asStored(tx, aggregate)
      await this.#copies(tx).save(stored, options)
      const node = await new NodeRepository(tx).byKey(stored.key)
      if (!node) throw new Error(`The copy of "${aggregate.alias}" was not saved.`)
      // Values the yielded type held on properties Main's has not: on the copy's, which has them.
      for (const [alias, rows] of held) {
        const property = await tx.q
          .selectFrom('property_type')
          .select('id')
          .where('content_type_id', '=', node.id)
          .where('alias', '=', alias)
          .executeTakeFirst()
        if (!property) continue
        for (const { id: _id, ...row } of rows)
          await tx.q
            .insertInto('property_value')
            .values({ ...row, property_type_id: Number(property.id) } as never)
            .execute()
      }
      await tx.q
        .updateTable('content_type')
        .set({ origin_key: normaliseUuid(aggregate.key) })
        .where('node_id', '=', node.id)
        .execute()
      await this.#standFor(tx, node.id, aggregate, stored)
      for (const { key } of aggregate.containers)
        for (const [row, origin] of [
          [this.#stored(key), normaliseUuid(key)],
          [workspaceRowKey(stored.key, this.#stored(key)), workspaceRowKey(aggregate.key, key)],
        ] as const)
          await tx.q
            .updateTable('property_type_group')
            .set({ origin_key: origin })
            .where('unique_id', '=', row)
            .where('content_type_node_id', '=', node.id)
            .execute()
      return (await this.inWorkspace(this.#workspace)
        .#within(tx)
        .byKey(aggregate.key)) as ContentTypeAggregate
    })
  }

  /**
   * Marks each property of a copy with the key of Main's it stands for: its own where Main has that,
   * otherwise the key of the one of its name Main's type has (story 933), or had and removed, stored
   * alike (story 922).
   */
  async #standFor(
    tx: Db,
    nodeId: number,
    aggregate: ContentTypeAggregate,
    stored: ContentTypeAggregate,
  ): Promise<void> {
    const shared = await new NodeRepository(tx).byKey(aggregate.key)
    const rowsOf = async (id: number) =>
      (
        await tx.q
          .selectFrom('property_type as p')
          .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
          .select(['p.id', 'p.alias', 'p.unique_id', 'p.origin_key', 'p.retired_at', 'd.db_type'])
          .where('p.content_type_id', '=', id)
          .execute()
      ).map((row) => ({
        id: Number(row.id),
        alias: row.retired_at === null ? String(row.alias) : propertyAliasOf(row),
        key: normaliseUuid(String(row.unique_id)),
        origin: row.origin_key === null ? undefined : normaliseUuid(String(row.origin_key)),
        live: row.retired_at === null,
        storage: String(row.db_type),
      }))
    const copies = new Map((await rowsOf(nodeId)).flatMap((c) => (c.live ? [[c.alias, c]] : [])))
    const theirs = (shared ? await rowsOf(shared.id) : []).sort(
      (a, b) => Number(b.live) - Number(a.live),
    )
    const given = new Set(aggregate.properties.map((p) => normaliseUuid(p.key)))
    const asked = [...given, ...[...copies.values()].flatMap((c) => c.origin ?? [])]
    const inMain = new Set(
      asked.length === 0
        ? []
        : (
            await tx.q
              .selectFrom('property_type as p')
              .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
              .select('p.unique_id')
              .where('ct.workspace_id', 'is', null)
              .where('p.unique_id', 'in', asked)
              .execute()
          ).map((row) => normaliseUuid(String(row.unique_id))),
    )
    for (const [i, p] of aggregate.properties.entries()) {
      const copy = copies.get(p.alias)
      if (!copy) continue
      const key = normaliseUuid(p.key)
      const own = copy.key === normaliseUuid((stored.properties[i] as PropertyTypeModel).key)
      if (copy.origin && inMain.has(copy.origin) && !(own && inMain.has(key))) continue
      const same = inMain.has(key)
        ? undefined
        : theirs.find(
            (m) =>
              m.alias === p.alias &&
              !given.has(m.key) &&
              (m.live || (!copy.origin && m.storage === copy.storage)),
          )
      const origin = same?.key ?? key
      if (origin === copy.origin) continue
      await tx.q
        .updateTable('property_type')
        .set({ origin_key: origin })
        .where('id', '=', copy.id)
        .execute()
      if (same) await this.#valuesToMain(tx, same.id, [copy.id])
    }
  }

  /**
   * Story 975: a copy's property taken away and made again stored another way gets a key not made
   * from Main's, which `remadeIn` tells it by. Answers the key its row is under.
   */
  async #keyMadeAgain(tx: Db, key: string, dataTypeId: number): Promise<string> {
    const row = await tx.q
      .selectFrom('property_type as p')
      .innerJoin('data_type as was', 'was.node_id', 'p.data_type_id')
      .innerJoin('data_type as is', (join) => join.on('is.node_id', '=', dataTypeId))
      .select('p.id')
      .where('p.unique_id', '=', key)
      .where('p.retired_at', 'is not', null)
      .whereRef('was.db_type', '!=', 'is.db_type')
      .executeTakeFirst()
    if (!row) return key
    const next = workspaceRowKey(key, 'made again')
    await tx.q
      .updateTable('property_type')
      .set({ unique_id: next })
      .where('id', '=', row.id)
      .execute()
    return next
  }

  /** What copies of a property of Main's hold on their own goes to it, where it is stored alike. */
  async #valuesToMain(tx: Db, id: number, copies: readonly number[]): Promise<void> {
    if (copies.length === 0) return
    const rows = await tx.q
      .selectFrom('property_type as p')
      .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
      .select(['p.id', 'p.variations', 'd.db_type', 'd.editor_alias'])
      .where('p.id', 'in', [id, ...copies])
      .execute()
    const stored = (row: (typeof rows)[number]) =>
      `${row.db_type}|${editorAlias18(String(row.editor_alias))}|${Number(row.variations) & ~ContentVariation.Culture}`
    const main = rows.find((row) => Number(row.id) === id)
    if (!main) return
    for (const row of rows)
      if (row !== main && stored(row) === stored(main))
        await tx.q
          .updateTable('property_value')
          .set({ property_type_id: id })
          .where('property_type_id', '=', Number(row.id))
          .execute()
  }

  /** Story 933: a property of Main's takes the key it was made again under, and its copies follow. */
  async #takeKey(tx: Db, id: number, from: string, to: string): Promise<void> {
    const copies = await tx.q
      .selectFrom('property_type')
      .select('id')
      .where('origin_key', '=', to)
      .execute()
    await tx.q.updateTable('property_type').set({ unique_id: to }).where('id', '=', id).execute()
    await tx.q
      .updateTable('property_type')
      .set({ origin_key: to })
      .where('origin_key', '=', from)
      .execute()
    await this.#valuesToMain(
      tx,
      id,
      copies.map((row) => Number(row.id)),
    )
  }

  /**
   * Story 933: gives Main's properties the keys their definition files have for them, where a
   * release before 0.116.0 kept another. How many took one.
   */
  async takeFileKeys(
    types: ReadonlyArray<{
      alias: string
      properties: ReadonlyArray<{ alias: string; key?: string | undefined }>
    }>,
  ): Promise<number> {
    const rows = (
      await this.#db.q
        .selectFrom('property_type as p')
        .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
        .innerJoin('node as n', 'n.id', 'ct.node_id')
        .select(['p.id', 'p.alias', 'p.unique_id', 'p.retired_at', 'ct.alias as type'])
        .select(['ct.retired_at as type_retired_at', 'n.node_object_type'])
        .where('ct.workspace_id', 'is', null)
        .execute()
    ).map((row) => ({ ...row, key: normaliseUuid(String(row.unique_id)) }))
    const known = new Set(rows.map((row) => row.key))
    const live = new Map(
      rows
        .filter(
          (row) =>
            row.retired_at === null &&
            row.type_retired_at === null &&
            normaliseUuid(String(row.node_object_type)) === normaliseUuid(this.#objectType),
        )
        .map((row) => [`${row.type}|${row.alias}`, row]),
    )
    let taken = 0
    for (const type of types) {
      const given = new Set(type.properties.map((p) => p.key && normaliseUuid(p.key)))
      for (const { alias, key } of type.properties) {
        const row = live.get(`${type.alias}|${alias}`)
        if (!key || !row || known.has(normaliseUuid(key)) || given.has(row.key)) continue
        await this.#takeKey(this.#db, Number(row.id), row.key, normaliseUuid(key))
        known.add(normaliseUuid(key))
        taken += 1
      }
    }
    if (taken > 0)
      await appendCacheInstruction(this.#db, { kind: 'content', payload: { types: true } })
    return taken
  }

  /**
   * Story 936: gives Main's types the order of compositions their definition files have, and a
   * workspace's copies that have none yet the same. How many took one.
   */
  async takeFileOrder(
    types: ReadonlyArray<{ alias: string; compositions: readonly string[] }>,
  ): Promise<number> {
    const wanted = new Map(
      types.flatMap((t) => (t.compositions.length > 1 ? [[t.alias, t.compositions]] : [])),
    )
    if (wanted.size === 0) return 0
    const rows = await this.#db.q
      .selectFrom('content_type_composition as c')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.child_content_type_id')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .innerJoin('content_type as parent', 'parent.node_id', 'c.parent_content_type_id')
      .select(['c.child_content_type_id as child', 'c.parent_content_type_id as parent'])
      .select(['c.sort_order', 'ct.alias', 'ct.workspace_id', 'parent.alias as parent_alias'])
      .where('ct.retired_at', 'is', null)
      .where('n.node_object_type', 'in', [
        CONTENT_TYPE_OBJECT_TYPES[this.#kind].item,
        WORKSPACE_TYPE_OBJECT_TYPES[this.#kind],
      ])
      .orderBy('c.sort_order')
      .orderBy('c.parent_content_type_id')
      .execute()
    let taken = 0
    for (const has of grouped(rows, (row) => Number(row.child)).values()) {
      const order = wanted.get(String(has[0]?.alias))
      if (!order || order.length !== has.length) continue
      if (has[0]?.workspace_id !== null && has.some((row) => Number(row.sort_order) !== 0)) continue
      const places = has.map((row) => order.indexOf(String(row.parent_alias)))
      if (places.includes(-1) || places.every((at, i) => at === Number(has[i]?.sort_order)))
        continue
      for (const [i, row] of has.entries())
        await this.#db.q
          .updateTable('content_type_composition')
          .set({ sort_order: places[i] as number })
          .where('child_content_type_id', '=', Number(row.child))
          .where('parent_content_type_id', '=', Number(row.parent))
          .execute()
      taken += 1
    }
    if (taken > 0)
      await appendCacheInstruction(this.#db, { kind: 'content', payload: { types: true } })
    return taken
  }

  /** Whether a type here is the workspace's own and `by` Main's, which its pages take as that is saved. */
  async givesWayTo(key: string, by: string): Promise<boolean> {
    if (!this.#workspace) return false
    const shared = this.#shared()
    return (await shared.byKey(by)) !== undefined && (await shared.byKey(key)) === undefined
  }

  /**
   * A type the workspace made, whose alias its definitions now give Main's type of
   * another key (the same type made in two workspaces, the other merged first): its
   * pages take Main's, with the values of each property Main's has too, and it goes.
   * The values of the rest are handed back by alias, for the copy being saved to take.
   */
  async #yieldAlias(
    tx: Db,
    aggregate: ContentTypeAggregate,
  ): Promise<Map<string, Array<Record<string, unknown>>>> {
    const held = new Map<string, Array<Record<string, unknown>>>()
    const workspace = this.#workspace as WorkspaceScope
    const shared = await new NodeRepository(tx).byKey(aggregate.key)
    if (!shared || shared.objectType !== CONTENT_TYPE_OBJECT_TYPES[this.#kind].item) return held
    const own = await tx.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['ct.node_id', 'n.unique_id', 'ct.origin_key'])
      .where('ct.workspace_id', '=', workspace.id)
      .where('ct.alias', '=', aggregate.alias)
      .where('ct.origin_key', '!=', normaliseUuid(aggregate.key))
      .execute()
    for (const row of own) {
      const nodeId = Number(row.node_id)
      // Only a type of its own: a copy of one of Main's stands for that type.
      if (row.origin_key && (await this.#shared(tx).byKey(String(row.origin_key)))) continue
      const theirs = await tx.q
        .selectFrom('property_type')
        .select(['id', 'alias'])
        .where('content_type_id', '=', shared.id)
        .where('retired_at', 'is', null)
        .execute()
      for (const p of await tx.q
        .selectFrom('property_type')
        .select(['id', 'alias'])
        .where('content_type_id', '=', nodeId)
        .execute()) {
        const same = theirs.find((t) => t.alias === p.alias)
        if (same)
          await tx.q
            .updateTable('property_value')
            .set({ property_type_id: Number(same.id) })
            .where('property_type_id', '=', Number(p.id))
            .execute()
        else if (aggregate.properties.some((q) => q.alias === p.alias))
          held.set(
            String(p.alias),
            (await tx.q
              .selectFrom('property_value')
              .selectAll()
              .where('property_type_id', '=', Number(p.id))
              .execute()) as Array<Record<string, unknown>>,
          )
      }
      await tx.q
        .updateTable('content')
        .set({ content_type_id: shared.id })
        .where('content_type_id', '=', nodeId)
        .execute()
      await this.#copies(tx).delete(String(row.unique_id))
    }
    return held
  }

  #within(db: Db): ContentTypeRepository {
    return new ContentTypeRepository(db, {
      nodeState: this.#nodeState,
      kind: this.#kind,
      ...(this.#workspace ? { workspace: this.#workspace } : {}),
      ...(this.#copiesOf === undefined ? {} : { copiesOf: this.#copiesOf }),
    })
  }

  /** The node object type this repository's types carry. */
  get objectType(): string {
    return this.#objectType
  }

  #pending(row: Record<string, unknown>): NodeSchemaState | null {
    if (!this.#nodeState) return null
    return pendingUntil(
      {
        since: row.since_v
          ? { version: String(row.since_v), revision: String(row.since_r ?? '0') }
          : null,
        sinceVersion: (row.since_version as string | null) ?? null,
      },
      this.#nodeState,
    )
  }

  get nodes(): NodeRepository {
    return this.#nodes
  }

  async byKey(key: string): Promise<ContentTypeAggregate | undefined> {
    return (await this.byKeys([key]))[0]
  }

  /** Retired types are hidden unless asked for: schema sync revives them by alias. */
  async byAlias(
    alias: string,
    options: { includeRetired?: boolean } = {},
  ): Promise<ContentTypeAggregate | undefined> {
    if (this.#workspace) {
      const found = (await this.#listed()).find((t) => t.alias === alias)
      if (found) return this.byKey(found.key)
      // A retired copy comes back by alias, as Main's retired types do.
      if (!options.includeRetired) return undefined
      const retired = await this.#db.q
        .selectFrom('content_type')
        .select('origin_key')
        .where('workspace_id', '=', this.#workspace.id)
        .where('alias', '=', alias)
        .execute()
      if (!retired[0]) return undefined
      const stored = await this.#copies().byKey(this.#stored(String(retired[0].origin_key)))
      return stored ? (await this.#asRead([stored]))[0] : undefined
    }
    const rows = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select('n.unique_id')
      .where('ct.alias', '=', alias)
      .where('n.node_object_type', '=', this.#objectType)
      .$if(!options.includeRetired, (q) => q.where('ct.retired_at', 'is', null))
      .execute()
    return rows[0] ? this.byKey(String(rows[0].unique_id)) : undefined
  }

  async aliasExists(alias: string, exceptKey?: string): Promise<boolean> {
    if (this.#workspace) {
      const except = exceptKey ? normaliseUuid(exceptKey) : undefined
      const kinds: ContentTypeKind[] = ['document', 'media', 'member']
      for (const kind of kinds) {
        const listed = await new ContentTypeRepository(this.#db, {
          kind,
          workspace: this.#workspace,
        }).#listed()
        if (listed.some((t) => t.alias === alias && t.key !== except)) return true
      }
      return false
    }
    const rows = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('ct.alias', '=', alias)
      .where('ct.workspace_id', 'is', null)
      .$if(Boolean(exceptKey), (q) =>
        q.where('n.unique_id', '<>', normaliseUuid(exceptKey as string)),
      )
      .execute()
    return Number(rows[0]?.n ?? 0) > 0
  }

  /** Content types permitted at the root of the content tree. */
  async allowedAtRoot(
    skip: number,
    take: number,
  ): Promise<{ total: number; items: ContentTypeAggregate[] }> {
    if (this.#workspace) return this.#listedPage((t) => t.allowAtRoot, skip, take)
    const matching = this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .where('ct.allow_at_root', '=', this.#db.dialect.boolValue(true))
      .where('ct.retired_at', 'is', null)
      .where('n.node_object_type', '=', this.#objectType)
    const totals = await matching.select((eb) => eb.fn.countAll().as('n')).execute()
    const rows = await matching
      .select('n.unique_id')
      .orderBy('n.text')
      .limit(take)
      .offset(skip)
      .execute()
    const items: ContentTypeAggregate[] = []
    let hidden = 0
    for (const row of rows) {
      const aggregate = await this.byKey(String(row.unique_id))
      if (!aggregate) continue
      // A pending type is not offered for creation until it is live here.
      if (aggregate.pending) hidden += 1
      else items.push(aggregate)
    }
    return { total: Number(totals[0]?.n ?? 0) - hidden, items }
  }

  /**
   * Content types offered in the library, which Umbraco reads as element types
   * carrying the flag — a non-element type is never offered, whatever it holds.
   */
  async allowedInLibrary(
    skip: number,
    take: number,
  ): Promise<{ total: number; items: ContentTypeAggregate[] }> {
    if (this.#workspace) return this.#listedPage((t) => t.isElement && t.allowInLibrary, skip, take)
    const matching = this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .where('ct.is_element', '=', this.#db.dialect.boolValue(true))
      .where('ct.allow_in_library', '=', this.#db.dialect.boolValue(true))
      .where('ct.retired_at', 'is', null)
      .where('n.node_object_type', '=', this.#objectType)
    const totals = await matching.select((eb) => eb.fn.countAll().as('n')).execute()
    const rows = await matching
      .select('n.unique_id')
      .orderBy('n.text')
      .limit(take)
      .offset(skip)
      .execute()
    const items: ContentTypeAggregate[] = []
    let hidden = 0
    for (const row of rows) {
      const aggregate = await this.byKey(String(row.unique_id))
      if (!aggregate) continue
      if (aggregate.pending) hidden += 1
      else items.push(aggregate)
    }
    return { total: Number(totals[0]?.n ?? 0) - hidden, items }
  }

  /** A page of the workspace's listed types that pass `keep`, loaded. */
  async #listedPage(
    keep: (t: ListedType) => boolean,
    skip: number,
    take: number,
  ): Promise<{ total: number; items: ContentTypeAggregate[] }> {
    const items: ContentTypeAggregate[] = []
    for (const t of (await this.#listed()).filter(keep)) {
      const aggregate = await this.byKey(t.key)
      if (aggregate && !aggregate.pending) items.push(aggregate)
    }
    return { total: items.length, items: items.slice(skip, skip + take) }
  }

  /**
   * Why an item of type `typeKey` may not sit under `parentKey` (null: the top
   * level), as its parent's type allows children; nothing when it may.
   */
  async placementRefusal(typeKey: string, parentKey: string | null): Promise<string | undefined> {
    return (await this.placementRefusals([{ typeKey, parentKey }]))[0]
  }

  /** The same of several items, in the order given; each parent and type is read once. */
  async placementRefusals(
    asked: ReadonlyArray<{ typeKey: string; parentKey: string | null }>,
  ): Promise<Array<string | undefined>> {
    // Story 912: an item in a workspace names its copy of a type, read as the type it stands for.
    const origins = this.#workspace
      ? await this.#origins(asked.map((place) => place.typeKey))
      : undefined
    const places = asked.map(({ typeKey, parentKey }) => ({
      typeKey: origins?.get(normaliseUuid(typeKey)) ?? typeKey,
      parentKey,
    }))
    const parents = new Map<string, PlacementParent[]>()
    for (const keys of inChunks(
      new Set(
        places.flatMap((p) =>
          p.parentKey === null || isFileTreeType(p.typeKey) ? [] : normaliseUuid(p.parentKey),
        ),
      ),
    )) {
      const rows = await this.#db.q
        .selectFrom('node as n')
        .innerJoin('content as c', 'c.node_id', 'n.id')
        .innerJoin('node as tn', 'tn.id', 'c.content_type_id')
        .leftJoin('content_type as tct', 'tct.node_id', 'tn.id')
        .select([
          'n.unique_id as key',
          'n.text',
          'c.content_type_id',
          'tn.unique_id as type_key',
          'tct.origin_key',
        ])
        .where('n.unique_id', 'in', keys)
        .execute()
      for (const [key, found] of grouped(rows, (row) => normaliseUuid(String(row.key))))
        parents.set(
          key,
          found.map((row) => ({
            name: String(row.text ?? key),
            typeId: Number(row.content_type_id),
            typeKey: normaliseUuid(String(row.type_key)),
            readAs: normaliseUuid(String(row.origin_key ?? row.type_key)),
          })),
        )
    }
    const held = new ReadAhead()
    const out: Array<string | undefined> = []
    for (const { typeKey, parentKey } of places)
      out.push(
        await this.#placementRefusal(
          typeKey,
          parentKey === null ? null : (parents.get(normaliseUuid(parentKey)) ?? []),
          held,
        ),
      )
    return out
  }

  async #placementRefusal(
    typeKey: string,
    parents: PlacementParent[] | null,
    held: ReadAhead,
  ): Promise<string | undefined> {
    // Story 450: a File or a Folder may go anywhere, and only those go inside one.
    if (isFileTreeType(typeKey)) return undefined
    if (parents?.some((p) => isFileType(p.readAs)))
      return 'Only a File or a Folder can go inside a File.'
    if (parents?.some((p) => isFileFolderType(p.readAs)))
      return 'Only a File or a Folder can go inside a Folder.'
    // Stories 572 and 570: the Cart and a Product catalogue go where a page may, and any
    // page beneath a catalogue.
    if (SHOP_PAGE_TYPES.has(normaliseUuid(typeKey))) return undefined
    const parent = parents?.[0]
    if (parent?.readAs === PRODUCT_CATALOGUE_TYPE_KEY) return undefined
    const type = await held.once(`type:${typeKey}`, () => this.#placedType(typeKey))
    if (!type) return undefined
    if (parents === null)
      return type.atRoot ? undefined : `"${type.name}" isn't allowed at the top level.`
    if (!parent) return undefined
    const allowed = await held.once(`children:${parent.typeId}`, () => this.#childTypes(parent))
    return allowed.has(this.#workspace ? normaliseUuid(typeKey) : type.id)
      ? undefined
      : `"${type.name}" isn't allowed under "${parent.name}".`
  }

  async #placedType(
    typeKey: string,
  ): Promise<{ id: number; name: string; atRoot: boolean } | undefined> {
    if (this.#workspace) {
      const type = await this.byKey(typeKey)
      return type && { id: 0, name: type.name, atRoot: type.allowedAsRoot }
    }
    const row = await this.#db.q
      .selectFrom('node as n')
      .innerJoin('content_type as ct', 'ct.node_id', 'n.id')
      .select(['n.id', 'n.text', 'ct.allow_at_root', 'ct.workspace_id', 'ct.origin_key'])
      .where('n.unique_id', '=', normaliseUuid(typeKey))
      .executeTakeFirst()
    // Story 709: a page a workspace made names its copy of a type; Main places it as the type
    // the copy stands for, which its merge has just written.
    if (
      row &&
      row.workspace_id !== null &&
      row.origin_key &&
      normaliseUuid(String(row.origin_key)) !== normaliseUuid(typeKey)
    ) {
      const stood = await this.#placedType(String(row.origin_key))
      if (stood) return stood
    }
    return (
      row && {
        id: Number(row.id),
        name: String(row.text ?? typeKey),
        atRoot: fromDbBool(row.allow_at_root),
      }
    )
  }

  /** The types a parent's allows beneath it: by key in a workspace's view, by node in Main's. */
  async #childTypes(parent: PlacementParent): Promise<Set<string | number>> {
    if (this.#workspace)
      return new Set(
        (await this.byKey(parent.readAs))?.allowedContentTypes.map((c) =>
          normaliseUuid(c.contentTypeKey),
        ),
      )
    const rows = await this.#db.q
      .selectFrom('content_type_allowed_child')
      .select('allowed_content_type_id')
      .where('content_type_id', '=', parent.typeId)
      .execute()
    return new Set(rows.map((row) => Number(row.allowed_content_type_id)))
  }

  async allowedChildren(
    key: string,
    skip: number,
    take: number,
  ): Promise<{ total: number; items: ContentTypeAggregate[] }> {
    if (this.#workspace) {
      const items: ContentTypeAggregate[] = []
      for (const child of (await this.byKey(key))?.allowedContentTypes ?? []) {
        const aggregate = await this.byKey(child.contentTypeKey)
        if (aggregate && !aggregate.pending) items.push(aggregate)
      }
      return { total: items.length, items: items.slice(skip, skip + take) }
    }
    const node = await this.#nodes.byKey(key)
    if (!node) return { total: 0, items: [] }
    const rows = await this.#db.q
      .selectFrom('content_type_allowed_child as ac')
      .innerJoin('node as child', 'child.id', 'ac.allowed_content_type_id')
      .select('child.unique_id')
      .where('ac.content_type_id', '=', node.id)
      .orderBy('ac.sort_order')
      .orderBy('child.id')
      .execute()
    const items: ContentTypeAggregate[] = []
    for (const row of rows.slice(skip, skip + take)) {
      const aggregate = await this.byKey(String(row.unique_id))
      if (aggregate && !aggregate.pending) items.push(aggregate)
    }
    return { total: rows.length, items }
  }

  /** Creates or updates a content type. See the class comment for retirement. */
  async save(
    aggregate: ContentTypeAggregate,
    options: SaveContentTypeOptions = {},
  ): Promise<ContentTypeAggregate> {
    if (options.isNew)
      await refuseIdInUse(this.#db, aggregate.key, {
        workspace: this.#workspace?.id,
        revives: [
          CONTENT_TYPE_OBJECT_TYPES[this.#kind].item,
          WORKSPACE_TYPE_OBJECT_TYPES[this.#kind],
        ],
      })
    if (this.#workspace) return this.#saveCopy(aggregate, options)
    if (this.#copiesOf !== undefined) return this.#write(aggregate, options)
    return holdingItems(this.#db, [{ type: aggregate, properties: aggregate.properties }], () =>
      this.#write(aggregate, options),
    )
  }

  #write(
    given: ContentTypeAggregate,
    options: SaveContentTypeOptions,
  ): Promise<ContentTypeAggregate> {
    return this.#db.transaction(async (tx) => {
      let aggregate = given
      const repo = this.#within(tx)
      const bool = (value: boolean) => tx.dialect.boolValue(value)
      const now = DbDate.toDb(new Date())
      const existing = ownNode(await repo.nodes.byKey(aggregate.key), [this.#objectType])
      if (!this.#copiesOf) await repo.#freeAlias(aggregate.alias, aggregate.key)
      else await repo.#freeCopyAlias(aggregate.alias, existing?.id)
      if (existing) await repo.#keepSensitive(aggregate.key, aggregate)
      const parentId = aggregate.parentKey
        ? ((await repo.nodes.byKey(aggregate.parentKey))?.id ?? SystemNodes.Root)
        : SystemNodes.Root

      // What the search index holds depends on which properties are live and what
      // they are called, so a change to either has the type's items re-indexed.
      const propertiesBefore = existing ? await propertySignature(tx, existing.id) : ''
      let nodeId: number
      if (existing) {
        nodeId = existing.id
        await repo.nodes.rename(nodeId, aggregate.name)
      } else {
        nodeId = (
          await repo.nodes.create({
            key: aggregate.key,
            parentId,
            objectType: this.#objectType,
            text: aggregate.name,
            userId: options.userId,
          })
        ).id
      }

      const typeValues = typeColumns(aggregate, bool)
      let startsVarying = false
      // Media left out of a language, or shown there after all: what is kept is out of date.
      let changesFallback = false
      if (existing && aggregate.variesByCulture && !this.#copiesOf) {
        const before = await tx.q
          .selectFrom('content_type')
          .select(['variations', 'leave_out_where_missing'])
          .where('node_id', '=', nodeId)
          .executeTakeFirst()
        changesFallback =
          aggregate.leaveOutWhereMissing !== undefined &&
          aggregate.leaveOutWhereMissing !== fromDbBool(before?.leave_out_where_missing)
        startsVarying = !variesByCulture(Number(before?.variations ?? 0))
      }
      if (existing) {
        await tx.q
          .updateTable('content_type')
          .set({ ...typeValues, retired_at: null })
          .where('node_id', '=', nodeId)
          .execute()
      } else {
        await tx.q
          .insertInto('content_type')
          .values({
            node_id: nodeId,
            ...typeValues,
            workspace_id: this.#copiesOf ?? null,
            thumbnail: 'folder.png',
            since_state_id: options.sinceStateId ?? null,
          })
          .execute()
      }
      // As for a property's flags: only a schema sync says.
      if (aggregate.siteSearch !== undefined)
        await tx.q
          .updateTable('content_type')
          .set({ site_search: bool(aggregate.siteSearch) })
          .where('node_id', '=', nodeId)
          .execute()
      if (aggregate.seo !== undefined)
        await tx.q
          .updateTable('content_type')
          .set({ seo: seoColumn(aggregate.seo) })
          .where('node_id', '=', nodeId)
          .execute()
      if (aggregate.siteSettings !== undefined)
        await tx.q
          .updateTable('content_type')
          .set({ site_settings: bool(aggregate.siteSettings) })
          .where('node_id', '=', nodeId)
          .execute()
      if (aggregate.leaveOutWhereMissing !== undefined)
        await tx.q
          .updateTable('content_type')
          .set({ leave_out_where_missing: bool(aggregate.leaveOutWhereMissing) })
          .where('node_id', '=', nodeId)
          .execute()
      if (aggregate.formType !== undefined)
        await tx.q
          .updateTable('content_type')
          .set({ form_type: formColumn(aggregate.formType) })
          .where('node_id', '=', nodeId)
          .execute()

      aggregate = await repo.#withGroupsOfItsOwn(aggregate, nodeId)
      // ---- groups: upsert by key
      const groupIdByKey = new Map<string, number>()
      for (const container of aggregate.containers) {
        const type = container.type === 'Tab' ? PropertyGroupType.Tab : PropertyGroupType.Group
        const groupId = () =>
          tx.q
            .selectFrom('property_type_group')
            .select('id')
            .where('unique_id', '=', container.key)
            .execute()
        const found = await groupId()
        if (found[0]) {
          await tx.q
            .updateTable('property_type_group')
            .set({
              type,
              text: container.name ?? null,
              alias: container.alias ?? null,
              sort_order: container.sortOrder,
            })
            .where('id', '=', Number(found[0].id))
            .execute()
          groupIdByKey.set(container.key, Number(found[0].id))
        } else {
          await tx.q
            .insertInto('property_type_group')
            .values({
              unique_id: container.key,
              content_type_node_id: nodeId,
              type,
              text: container.name ?? null,
              alias: container.alias ?? null,
              sort_order: container.sortOrder,
            })
            .execute()
          const created = await groupId()
          groupIdByKey.set(container.key, Number(created[0]?.id))
        }
      }
      for (const container of aggregate.containers) {
        const parent = container.parentKey ? groupIdByKey.get(container.parentKey) : undefined
        await tx.q
          .updateTable('property_type_group')
          .set({ parent_id: parent ?? null })
          .where('unique_id', '=', container.key)
          .execute()
      }

      // ---- properties: upsert by key; retire the absent; revive the returning
      const kept = new Set<string>()
      const carried: Array<{ id: number; varies: boolean }> = []
      const latestVersion = await latestVersionId(tx)
      const aliases = new Map<number, string>()
      const keys = new Map<number, string>()
      const asked = new Set(aggregate.properties.map((p) => normaliseUuid(p.key)))
      for (const row of await tx.q
        .selectFrom('property_type')
        .select(['id', 'alias', 'unique_id'])
        .where('content_type_id', '=', nodeId)
        .execute()) {
        aliases.set(Number(row.id), String(row.alias))
        keys.set(Number(row.id), normaliseUuid(String(row.unique_id)))
      }
      for (const property of aggregate.properties) {
        const dataTypeNode = await repo.nodes.byKey(property.dataTypeKey)
        if (!dataTypeNode)
          throw new Error(
            `Unknown data type '${property.dataTypeKey}' on property '${property.alias}'.`,
          )
        // A key the type has never had, but an alias it has (live or retired), is
        // that property coming back: reuse the row, so its values return with it. Main's takes the
        // key, which its file has; a copy's keeps the one it stands for Main's by (story 933).
        let key = normaliseUuid(property.key)
        const byKey = await tx.q
          .selectFrom('property_type')
          .select('id')
          .where('unique_id', '=', key)
          .execute()
        if (byKey.length === 0) {
          const named = [...aliases].filter(([id]) => !asked.has(keys.get(id) ?? ''))
          const [id] = named.find(([, alias]) => alias === property.alias) ??
            named.find(([id, alias]) => alias === heldAlias(property.alias, id)) ?? [0]
          const was = keys.get(id)
          if (was && this.#copiesOf !== undefined) key = was
          else if (was) {
            await repo.#takeKey(tx, id, was, key)
            keys.set(id, key)
          }
        }
        if (this.#copiesOf !== undefined) key = await this.#keyMadeAgain(tx, key, dataTypeNode.id)
        kept.add(key)
        const groupId = property.containerKey
          ? (groupIdByKey.get(property.containerKey) ?? null)
          : null
        const columns = {
          ...propertyColumns(property, bool),
          data_type_id: dataTypeNode.id,
          property_type_group_id: groupId,
        }
        const found = await tx.q
          .selectFrom('property_type')
          .select(['id', 'variations', 'content_type_id'])
          .where('unique_id', '=', key)
          .execute()
        if (found[0] && Number(found[0].content_type_id) !== nodeId)
          await repo.#takeProperty(Number(found[0].id), property, options)
        for (const [id, alias] of aliases) {
          if (alias !== property.alias || id === Number(found[0]?.id)) continue
          // The name goes to this one; the other keeps its values, and its own if it is saved here too.
          aliases.set(id, heldAlias(alias, id))
          await tx.q
            .updateTable('property_type')
            .set({ alias: heldAlias(alias, id) })
            .where('id', '=', id)
            .execute()
        }
        // Only a schema sync says whether it varies by environment; a backoffice save keeps it.
        if (property.variesByEnvironment === undefined && found[0])
          columns.variations |= Number(found[0].variations) & ENVIRONMENT_VARIATION
        if (found[0]) {
          const id = Number(found[0].id)
          await tx.q
            .updateTable('property_type')
            .set({ ...columns, content_type_id: nodeId, retired_at: null })
            .where('id', '=', id)
            .execute()
          aliases.set(id, property.alias)
          // Story 387: turned off, each environment's own value goes; the shared one stays, and a workspace's.
          if (
            property.variesByEnvironment === false &&
            (Number(found[0].variations) & ENVIRONMENT_VARIATION) !== 0
          )
            await tx.q
              .deleteFrom('property_value')
              .where('property_type_id', '=', id)
              .where('environment', 'is not', null)
              .where('workspace_id', 'is', null)
              .execute()
          const varied = variesByCulture(Number(found[0].variations))
          if (varied !== property.variesByCulture && !this.#copiesOf)
            carried.push({ id, varies: property.variesByCulture })
          // Only a schema sync says; a backoffice save leaves it as it was.
          if (property.searchable !== undefined)
            await tx.q
              .updateTable('property_type')
              .set({ searchable: bool(property.searchable) })
              .where('id', '=', id)
              .execute()
          if (property.siteSearch !== undefined)
            await tx.q
              .updateTable('property_type')
              .set({ site_search: siteSearchColumn(property.siteSearch) })
              .where('id', '=', id)
              .execute()
          if (property.formField !== undefined)
            await tx.q
              .updateTable('property_type')
              .set({ form_field: formColumn(property.formField) })
              .where('id', '=', id)
              .execute()
        } else {
          await tx.q
            .insertInto('property_type')
            .values({
              unique_id: key,
              content_type_id: nodeId,
              ...columns,
              since_state_id: options.sinceStateId ?? null,
              after_version_id: latestVersion,
              searchable: bool(property.searchable !== false),
              site_search: siteSearchColumn(property.siteSearch),
              form_field: formColumn(property.formField ?? null),
            })
            .execute()
        }
      }
      if (startsVarying) await carryTypeLanguage(tx, nodeId)
      // Story 599: what pages hold of a property that now varies, or no longer does.
      if (carried.length > 0) {
        const stateId = options.sinceStateId ?? (await currentSchemaState(tx)).id
        const events = new Map<number, number>()
        for (const property of carried) await carryLanguageSetting(tx, property, stateId, events)
      }
      // What is live was written again, so every node reads it again.
      if (startsVarying || carried.length > 0 || changesFallback)
        await appendCacheInstruction(tx, { kind: 'content', payload: { types: true } })
      if (this.#kind === 'member') {
        const bool = (v: boolean) => tx.dialect.boolValue(v)
        for (const property of aggregate.properties) {
          // By alias: the row may have been reused under its old key above.
          const row = await tx.q
            .selectFrom('property_type')
            .select('id')
            .where('content_type_id', '=', nodeId)
            .where('alias', '=', property.alias)
            .execute()
          const id = Number(row[0]?.id)
          if (!id) continue
          await tx.q.deleteFrom('member_property_type').where('property_type_id', '=', id).execute()
          await tx.q
            .insertInto('member_property_type')
            .values({
              property_type_id: id,
              member_can_edit: bool(property.memberCanEdit === true),
              member_can_view: bool(property.memberCanView === true),
              is_sensitive: bool(property.isSensitive === true),
            })
            .execute()
        }
      }
      const present = await tx.q
        .selectFrom('property_type')
        .select(['id', 'unique_id', 'retired_at'])
        .where('content_type_id', '=', nodeId)
        .execute()
      for (const row of present) {
        if (kept.has(normaliseUuid(String(row.unique_id)))) continue
        if (row.retired_at !== null && row.retired_at !== undefined) continue
        // Retired: hidden and detached from its group; every value stays.
        await tx.q
          .updateTable('property_type')
          .set({ retired_at: now, property_type_group_id: null })
          .where('id', '=', Number(row.id))
          .execute()
      }
      const containerKeys = new Set(aggregate.containers.map((c) => c.key))
      for (const group of await tx.q
        .selectFrom('property_type_group')
        .select(['id', 'unique_id'])
        .where('content_type_node_id', '=', nodeId)
        .execute()) {
        if (containerKeys.has(String(group.unique_id))) continue
        const inUse = await tx.q
          .selectFrom('property_type')
          .select((eb) => eb.fn.countAll().as('n'))
          .where('property_type_group_id', '=', Number(group.id))
          .execute()
        if (Number(inUse[0]?.n ?? 0) === 0)
          await tx.q.deleteFrom('property_type_group').where('id', '=', Number(group.id)).execute()
      }

      // ---- relations: replaced wholesale; nothing references these rows
      await tx.q
        .deleteFrom('content_type_composition')
        .where('child_content_type_id', '=', nodeId)
        .execute()
      for (const [order, composition] of aggregate.compositions.entries()) {
        const parent = await repo.nodes.byKey(composition.contentTypeKey)
        if (parent)
          await tx.q
            .insertInto('content_type_composition')
            .values({
              parent_content_type_id: parent.id,
              child_content_type_id: nodeId,
              sort_order: order,
            })
            .execute()
      }
      await tx.q
        .deleteFrom('content_type_allowed_child')
        .where('content_type_id', '=', nodeId)
        .execute()
      for (const allowed of aggregate.allowedContentTypes) {
        const child = await repo.nodes.byKey(allowed.contentTypeKey)
        if (child)
          await tx.q
            .insertInto('content_type_allowed_child')
            .values({
              content_type_id: nodeId,
              allowed_content_type_id: child.id,
              sort_order: allowed.sortOrder,
            })
            .execute()
      }
      if (existing && propertiesBefore !== (await propertySignature(tx, nodeId))) {
        if (aggregate.isElement) await queueEverythingForSearch(tx)
        else await queueContentTypesForSearch(tx, [nodeId])
      }

      const saved = await repo.byKey(aggregate.key)
      if (!saved) throw new Error('Content type could not be read back after saving.')
      return saved
    })
  }

  /**
   * Saves each as `save` does, in the order given: `first` as they are before all of them are
   * there, `last` with the types they allow beneath them. One stored as it would be written is
   * left, and what a workspace has no copy of yet, and is as Main has it, is copied together
   * (story 1101).
   */
  async saveAll(
    types: readonly ContentTypeAggregate[],
    options: SaveContentTypeOptions,
    save: (type: ContentTypeAggregate, one: () => Promise<unknown>) => Promise<unknown>,
  ): Promise<void> {
    const settled = await this.#settled(types)
    const copied = this.#workspace ? await this.#uncopied(types) : []
    const copying = new Set(copied)
    const changed = types.filter((type) => !settled.has(type) && !copying.has(type))
    if (changed.length === 0 && copied.length === 0) return
    const copies = await this.#copyAll(copied)
    for (const type of changed)
      await save(type, () => this.save({ ...type, allowedContentTypes: [] }, options))
    for (const type of changed)
      if (type.allowedContentTypes.length > 0) await save(type, () => this.save(type, options))
    await copies.relate()
  }

  /** Those of `types` whose rows are as a save of them would leave them. */
  async #settled(types: readonly ContentTypeAggregate[]): Promise<Set<ContentTypeAggregate>> {
    const keys = types.map((type) => type.key)
    const stored = new Map((await this.byKeys(keys)).map((type) => [type.key, type]))
    const alike = types.filter((type) => {
      const was = stored.get(normaliseUuid(type.key))
      return was !== undefined && isStoredAs(was, type, this.#kind)
    })
    if (alike.length === 0) return new Set()
    const rows = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['ct.alias', 'ct.retired_at', 'ct.origin_key', 'n.unique_id', 'n.node_object_type'])
      .where((eb) =>
        this.#workspace
          ? eb('ct.workspace_id', '=', this.#workspace.id)
          : eb('ct.workspace_id', 'is', null),
      )
      .execute()
    // An alias two rows have is one a save settles.
    const named = grouped(rows, (row) => String(row.alias).toLowerCase())
    const live = new Set(
      rows
        .filter((row) => row.retired_at === null)
        .map((row) => normaliseUuid(String(this.#workspace ? row.origin_key : row.unique_id))),
    )
    const own = alike.filter(
      (type) =>
        live.has(normaliseUuid(type.key)) && named.get(type.alias.toLowerCase())?.length === 1,
    )
    if (!this.#workspace) return new Set(own)
    // One Main has under another key, or not yet, a save finds the origin of (`#standFor`).
    const inMain = await this.#shared().#keptProperties(
      own.flatMap((type) => type.properties.map((p) => p.key)),
    )
    const shared = new Set(
      (await this.#nodes.byKeys(own.map((type) => type.key))).map((n) => n.key),
    )
    const behind = await this.#namingMain([
      ...types.map((type) => type.key),
      ...rows.map((row) => String(row.origin_key)),
    ])
    return new Set(
      own.filter(
        (type) =>
          !behind.has(normaliseUuid(type.key)) &&
          (!shared.has(normaliseUuid(type.key)) ||
            type.properties.every((p) => inMain.has(normaliseUuid(p.key)))),
      ),
    )
  }

  /**
   * The workspace's types whose rows still name one of Main's that has, or is given, a copy here:
   * a data type, or one of `copied`. Read by their keys the two look the same.
   */
  async #namingMain(copied: readonly string[]): Promise<Set<string>> {
    const workspace = this.#workspace as WorkspaceScope
    const own = this.#db.q
      .selectFrom('content_type as ct')
      .where('ct.workspace_id', '=', workspace.id)
    const main = CONTENT_TYPE_OBJECT_TYPES[this.#kind].item
    const [dataTypes, named] = [
      await this.#db.q
        .selectFrom('data_type')
        .select('origin_key')
        .where('workspace_id', '=', workspace.id)
        .execute(),
      await own
        .innerJoin('property_type as p', 'p.content_type_id', 'ct.node_id')
        .innerJoin('node as n', 'n.id', 'p.data_type_id')
        .select(['ct.origin_key', 'n.unique_id'])
        .where('p.retired_at', 'is', null)
        .where('n.node_object_type', '=', ObjectTypes.DataType)
        .union(
          own
            .innerJoin('content_type_composition as c', 'c.child_content_type_id', 'ct.node_id')
            .innerJoin('node as n', 'n.id', 'c.parent_content_type_id')
            .select(['ct.origin_key', 'n.unique_id'])
            .where('n.node_object_type', '=', main),
        )
        .union(
          own
            .innerJoin('content_type_allowed_child as a', 'a.content_type_id', 'ct.node_id')
            .innerJoin('node as n', 'n.id', 'a.allowed_content_type_id')
            .select(['ct.origin_key', 'n.unique_id'])
            .where('n.node_object_type', '=', main),
        )
        .execute(),
    ]
    const here = new Set(
      [...copied, ...dataTypes.map((row) => String(row.origin_key))].map(normaliseUuid),
    )
    return new Set(
      named
        .filter((row) => here.has(normaliseUuid(String(row.unique_id))))
        .map((row) => normaliseUuid(String(row.origin_key))),
    )
  }

  /** Which of these properties Main has, retired ones too. */
  async #keptProperties(keys: readonly string[]): Promise<Set<string>> {
    const out = new Set<string>()
    for (const some of inChunks(new Set(keys.map(normaliseUuid))))
      for (const row of await this.#db.q
        .selectFrom('property_type as p')
        .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
        .select('p.unique_id')
        .where('ct.workspace_id', 'is', null)
        .where('p.unique_id', 'in', some)
        .execute())
        out.add(normaliseUuid(String(row.unique_id)))
    return out
  }

  /** Those of `types` Main has just so, and the workspace has nothing of. */
  async #uncopied(types: readonly ContentTypeAggregate[]): Promise<ContentTypeAggregate[]> {
    const workspace = this.#workspace as WorkspaceScope
    const alike = await this.#shared().#settled(types)
    if (alike.size === 0) return []
    const rows = await this.#db.q
      .selectFrom('content_type')
      .select(['alias', 'origin_key'])
      .where('workspace_id', '=', workspace.id)
      .execute()
    const held = new Set(
      rows.flatMap((row) => [
        String(row.alias).toLowerCase(),
        normaliseUuid(String(row.origin_key)),
      ]),
    )
    const has = new Set(
      (
        await this.#db.q
          .selectFrom('property_type as p')
          .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
          .select(['p.unique_id', 'p.origin_key'])
          .where('ct.workspace_id', '=', workspace.id)
          .execute()
      ).flatMap((row) => [String(row.unique_id), String(row.origin_key)].map(normaliseUuid)),
    )
    return types.filter(
      (type) =>
        alike.has(type) &&
        !held.has(type.alias.toLowerCase()) &&
        !held.has(normaliseUuid(type.key)) &&
        !type.properties.some(
          ({ key }) => has.has(normaliseUuid(key)) || has.has(this.#stored(key)),
        ),
    )
  }

  /**
   * The workspace's first copies of types that are as Main has them: the rows `#saveCopy` leaves,
   * a statement for each table. `relate` is for once every type they name is there.
   */
  async #copyAll(types: readonly ContentTypeAggregate[]): Promise<{ relate(): Promise<void> }> {
    if (types.length === 0) return { relate: async () => {} }
    const [db, workspace] = [this.#db, this.#workspace as WorkspaceScope]
    const bool = (value: boolean) => db.dialect.boolValue(value)
    const own = (key: string) => this.#stored(key)
    const folders = new Map(
      (await this.#nodes.byKeys([...new Set(types.flatMap((type) => type.parentKey ?? []))])).map(
        (node) => [node.key, node.id],
      ),
    )
    const ids = new Map<string, number>()
    for (const [parentId, some] of grouped(types, ({ parentKey }) =>
      parentKey ? (folders.get(normaliseUuid(parentKey)) ?? SystemNodes.Root) : SystemNodes.Root,
    ))
      for (const [key, id] of await this.#nodes.createAll(
        parentId,
        WORKSPACE_TYPE_OBJECT_TYPES[this.#kind],
        some.map((type) => ({ key: own(type.key), text: type.name })),
      ))
        ids.set(key, id)
    const nodeOf = (type: ContentTypeAggregate) => ids.get(own(type.key)) as number
    for (const some of inChunks(types))
      await db.q
        .insertInto('content_type')
        .values(
          some.map((type) => ({
            node_id: nodeOf(type),
            ...typeColumns(type, bool),
            workspace_id: workspace.id,
            origin_key: normaliseUuid(type.key),
            thumbnail: 'folder.png',
            since_state_id: null,
            site_search: bool(type.siteSearch !== false),
            seo: seoColumn(type.seo ?? null),
            site_settings: bool(type.siteSettings === true),
            leave_out_where_missing: bool(type.leaveOutWhereMissing === true),
            form_type: formColumn(type.formType ?? null),
          })),
        )
        .execute()

    // Tabs before the groups that are in them.
    const groupIds = new Map<string, number>()
    let waiting = types.flatMap((type) => type.containers.map((group) => ({ type, group })))
    while (waiting.length > 0) {
      const placed = ({ group: { parentKey } }: (typeof waiting)[number]) =>
        !parentKey || groupIds.has(own(parentKey))
      const [next, later] = [waiting.filter(placed), waiting.filter((one) => !placed(one))]
      const ready = next.length > 0 ? next : waiting
      for (const some of inChunks(ready))
        for (const row of await db.q
          .insertInto('property_type_group')
          .values(
            some.map(({ type, group }) => ({
              unique_id: own(group.key),
              origin_key: normaliseUuid(group.key),
              content_type_node_id: nodeOf(type),
              parent_id: group.parentKey ? (groupIds.get(own(group.parentKey)) ?? null) : null,
              type: group.type === 'Tab' ? PropertyGroupType.Tab : PropertyGroupType.Group,
              text: group.name ?? null,
              alias: group.alias ?? null,
              sort_order: group.sortOrder,
            })),
          )
          .returning(['id', 'unique_id'])
          .execute())
          groupIds.set(normaliseUuid(String(row.unique_id)), Number(row.id))
      waiting = next.length > 0 ? later : []
    }

    const properties = types.flatMap((type) => type.properties.map((p) => ({ type, p })))
    const dataTypes = new Set(properties.map(({ p }) => normaliseUuid(p.dataTypeKey)))
    const dataTypeIds = new Map(
      (await this.#nodes.byKeys([...dataTypes].flatMap((key) => [key, own(key)]))).map((node) => [
        node.key,
        node.id,
      ]),
    )
    const latest = await latestVersionId(db)
    for (const some of inChunks(properties))
      await db.q
        .insertInto('property_type')
        .values(
          some.map(({ type, p }) => {
            const dataTypeId =
              dataTypeIds.get(own(p.dataTypeKey)) ?? dataTypeIds.get(normaliseUuid(p.dataTypeKey))
            if (dataTypeId === undefined)
              throw new Error(`Unknown data type '${p.dataTypeKey}' on property '${p.alias}'.`)
            return {
              unique_id: own(p.key),
              origin_key: normaliseUuid(p.key),
              content_type_id: nodeOf(type),
              ...propertyColumns(p, bool),
              data_type_id: dataTypeId,
              property_type_group_id: p.containerKey
                ? (groupIds.get(own(p.containerKey)) ?? null)
                : null,
              since_state_id: null,
              after_version_id: latest,
              searchable: bool(p.searchable !== false),
              site_search: siteSearchColumn(p.siteSearch),
              form_field: formColumn(p.formField ?? null),
            }
          }),
        )
        .execute()

    return {
      relate: async () => {
        const named = new Set(
          types.flatMap((type) =>
            [...type.compositions, ...type.allowedContentTypes].map((one) =>
              normaliseUuid(one.contentTypeKey),
            ),
          ),
        )
        const nodes = new Map(
          (await this.#nodes.byKeys([...named].flatMap((key) => [key, own(key)]))).map((node) => [
            node.key,
            node.id,
          ]),
        )
        const idOf = (key: string) => nodes.get(own(key)) ?? nodes.get(normaliseUuid(key))
        const composed = types.flatMap((type) =>
          type.compositions.flatMap(({ contentTypeKey }, order) => {
            const parent = idOf(contentTypeKey)
            return parent === undefined
              ? []
              : [
                  {
                    parent_content_type_id: parent,
                    child_content_type_id: nodeOf(type),
                    sort_order: order,
                  },
                ]
          }),
        )
        for (const some of inChunks(composed))
          await db.q.insertInto('content_type_composition').values(some).execute()
        const allowed = types.flatMap((type) =>
          type.allowedContentTypes.flatMap(({ contentTypeKey, sortOrder }) => {
            const child = idOf(contentTypeKey)
            return child === undefined
              ? []
              : [
                  {
                    content_type_id: nodeOf(type),
                    allowed_content_type_id: child,
                    sort_order: sortOrder,
                  },
                ]
          }),
        )
        for (const some of inChunks(allowed))
          await db.q.insertInto('content_type_allowed_child').values(some).execute()
      },
    }
  }

  /** Groups with an id another type's group has take one of this type's own. */
  async #withGroupsOfItsOwn(
    aggregate: ContentTypeAggregate,
    nodeId: number,
  ): Promise<ContentTypeAggregate> {
    if (aggregate.containers.length === 0) return aggregate
    const rows = await this.#db.q
      .selectFrom('property_type_group')
      .select('unique_id')
      .where(
        'unique_id',
        'in',
        aggregate.containers.map((c) => c.key),
      )
      .where('content_type_node_id', '!=', nodeId)
      .execute()
    if (rows.length === 0) return aggregate
    const others = new Set(rows.map((row) => normaliseUuid(String(row.unique_id))))
    const own = (key: string) =>
      others.has(normaliseUuid(key)) ? workspaceRowKey(aggregate.key, normaliseUuid(key)) : key
    return {
      ...aggregate,
      containers: aggregate.containers.map((c) => ({
        ...c,
        key: own(c.key),
        parentKey: c.parentKey ? own(c.parentKey) : null,
      })),
      properties: aggregate.properties.map((p) => ({
        ...p,
        containerKey: p.containerKey ? own(p.containerKey) : null,
      })),
    }
  }

  /** Story 928: lets a property of another type go to the one being saved, refused while that type has it. */
  async #takeProperty(
    id: number,
    property: PropertyTypeModel,
    options: SaveContentTypeOptions,
  ): Promise<void> {
    const held = await this.#db.q
      .selectFrom('property_type as p')
      .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .leftJoin('member_property_type as m', 'm.property_type_id', 'p.id')
      .select(['p.name', 'p.retired_at', 'p.content_type_id'])
      .select(['ct.retired_at as type_retired_at', 'ct.is_element', 'n.text', 'm.is_sensitive'])
      .where('p.id', '=', id)
      .executeTakeFirstOrThrow()
    const live = held.retired_at === null && held.type_retired_at === null
    const [name, type] = [String(held.name), String(held.text)]
    if (live && !options.takesProperties) throw new PropertyOnAnotherType(name, type)
    if (
      keepsSensitiveFields() &&
      fromDbBool(held.is_sensitive) &&
      (live || property.isSensitive !== true)
    )
      throw new SensitiveFieldKept(name, type)
    if (this.#kind !== 'member')
      await this.#db.q
        .deleteFrom('member_property_type')
        .where('property_type_id', '=', id)
        .execute()
    if (!live) return
    if (fromDbBool(held.is_element)) await queueEverythingForSearch(this.#db)
    else await queueContentTypesForSearch(this.#db, [Number(held.content_type_id)])
  }

  async retiredProperties(typeKey: string): Promise<RetiredProperty[]> {
    return (await this.retiredPropertiesOf([typeKey])).get(normaliseUuid(typeKey)) ?? []
  }

  /** `retiredProperties` of each type that has any, by its key. */
  async retiredPropertiesOf(typeKeys: readonly string[]): Promise<Map<string, RetiredProperty[]>> {
    const out = new Map<string, RetiredProperty[]>()
    const nodes = new Map((await this.#nodes.byKeys(typeKeys)).map((node) => [node.id, node.key]))
    for (const some of inChunks(nodes.keys())) {
      const rows = await this.#db.q
        .selectFrom('property_type as p')
        .innerJoin('node as d', 'd.id', 'p.data_type_id')
        .select(['p.id', 'p.unique_id', 'p.alias', 'p.retired_at', 'd.unique_id as data_type_key'])
        .select('p.content_type_id')
        .where('p.content_type_id', 'in', some)
        .where('p.retired_at', 'is not', null)
        .orderBy('p.id')
        .execute()
      for (const [id, own] of grouped(rows, (row) => Number(row.content_type_id)))
        out.set(
          nodes.get(id) as string,
          own.map((row) => ({
            key: normaliseUuid(String(row.unique_id)),
            alias: propertyAliasOf(row),
            dataTypeKey: normaliseUuid(String(row.data_type_key)),
            retiredAt: DbDate.fromDb(row.retired_at) ?? new Date(0),
          })),
        )
    }
    return out
  }

  /** Properties retired before `olderThan` that open workspaces' own copies still have (story 974). */
  async retiredInWorkspaces(olderThan: Date): Promise<RetiredInWorkspaces[]> {
    return [...(await this.#stillInWorkspaces(olderThan)).values()]
  }

  /** The same by the id of Main's property. */
  async #stillInWorkspaces(olderThan: Date): Promise<Map<number, RetiredInWorkspaces>> {
    const rows = await this.#db.q
      .selectFrom('property_type as p')
      .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
      .innerJoin('property_type as own', 'own.origin_key', 'p.unique_id')
      .innerJoin('content_type as copy', 'copy.node_id', 'own.content_type_id')
      .innerJoin('workspace as w', 'w.id', 'copy.workspace_id')
      .select(['p.id', 'p.alias', 'ct.alias as type_alias', 'w.name'])
      .where('ct.workspace_id', 'is', null)
      .where('p.retired_at', '<', DbDate.toDb(olderThan))
      .where('own.retired_at', 'is', null)
      .where('copy.retired_at', 'is', null)
      .where('w.state', '=', 'open')
      .orderBy('p.id')
      .orderBy('w.name')
      .execute()
    const out = new Map<number, RetiredInWorkspaces>()
    for (const row of rows) {
      const held = out.get(Number(row.id)) ?? {
        type: String(row.type_alias),
        alias: propertyAliasOf(row),
        workspaces: [],
      }
      if (!held.workspaces.includes(String(row.name))) held.workspaces.push(String(row.name))
      out.set(Number(row.id), held)
    }
    return out
  }

  /**
   * Deletes property types retired before `olderThan`, with every value they
   * ever held, but for those an open workspace still has. The contract step;
   * nothing else in the system deletes values.
   */
  async purgeRetired(
    olderThan: Date,
  ): Promise<Array<{ type: string; alias: string; dataType?: true }>> {
    const rows = await this.#db.q
      .selectFrom('property_type as p')
      .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
      .select(['p.id', 'p.alias', 'ct.alias as type_alias'])
      .where('p.retired_at', 'is not', null)
      .where('p.retired_at', '<', DbDate.toDb(olderThan))
      // A workspace's copies are its own, and go when it does (story 376).
      .where('ct.workspace_id', 'is', null)
      .execute()
    const purged: Array<{ type: string; alias: string; dataType?: true }> = []
    await this.#db.transaction(async (tx) => {
      const still = await new ContentTypeRepository(tx).#stillInWorkspaces(olderThan)
      for (const row of rows) {
        const id = Number(row.id)
        if (still.has(id)) continue
        if (keepsSensitiveFields()) {
          const held = await tx.q
            .selectFrom('member_property_type')
            .select('is_sensitive')
            .where('property_type_id', '=', id)
            .execute()
          if (held.some((h) => Boolean(Number(h.is_sensitive))))
            throw new SensitiveFieldKept(String(row.alias), String(row.type_alias))
        }
        await tx.q.deleteFrom('property_value').where('property_type_id', '=', id).execute()
        await tx.q.deleteFrom('member_property_type').where('property_type_id', '=', id).execute()
        await tx.q.deleteFrom('property_type').where('id', '=', id).execute()
        purged.push({ type: String(row.type_alias), alias: propertyAliasOf(row) })
      }
      for (const type of await new ContentTypeRepository(tx).#unneededTypes(olderThan)) {
        await new ContentTypeRepository(tx, { kind: type.kind }).delete(type.key)
        purged.push({ type: type.alias, alias: '' })
      }
      for (const alias of await dropUnneededDataTypes(tx, { olderThan }))
        purged.push({ type: alias, alias: '', dataType: true })
    })
    return purged
  }

  /** Deleted types retired before a time that no item, workspace or kept value needs, of every kind. */
  async #unneededTypes(
    olderThan: Date,
  ): Promise<Array<{ key: string; alias: string; kind: ContentTypeKind }>> {
    const rows = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['ct.alias', 'n.unique_id'])
      .where('ct.workspace_id', 'is', null)
      .where('ct.retired_at', 'is not', null)
      .where('ct.retired_at', '<', DbDate.toDb(olderThan))
      .where((eb) => eb.not(usedType(eb)))
      .where((eb) =>
        eb.not(
          eb.or([
            eb.exists(
              eb
                .selectFrom('content_type as copy')
                .select('copy.node_id')
                .whereRef('copy.origin_key', '=', 'n.unique_id')
                .where('copy.retired_at', 'is', null),
            ),
            eb.exists(
              eb
                .selectFrom('property_type as p')
                .innerJoin('property_value as v', 'v.property_type_id', 'p.id')
                .select('v.id')
                .whereRef('p.content_type_id', '=', 'ct.node_id'),
            ),
          ]),
        ),
      )
      .execute()
    const out: Array<{ key: string; alias: string; kind: ContentTypeKind }> = []
    for (const row of rows) {
      const key = normaliseUuid(String(row.unique_id))
      // Blocks hold a type's key in their own value.
      const type = (await anyBlockOf(this.#db, key))
        ? undefined
        : await this.retiredByAlias(String(row.alias))
      if (type) out.push({ key, alias: String(row.alias), kind: type.kind })
    }
    return out
  }

  /** Lets another type have this one's alias, until this one is saved with its new one (story 1251). */
  async letGoOfAlias(key: string): Promise<void> {
    const node = await this.#nodes.byKey(this.#workspace ? this.#stored(key) : key)
    if (!node) return
    const row = await this.#db.q
      .selectFrom('content_type')
      .select('alias')
      .where('node_id', '=', node.id)
      .executeTakeFirst()
    if (!row) return
    await this.#db.q
      .updateTable('content_type')
      .set({ alias: heldAlias(String(row.alias), node.id) })
      .where('node_id', '=', node.id)
      .execute()
  }

  /** Several aggregates at once, in the order asked, read in as many statements as one. */
  async byKeys(keys: readonly string[]): Promise<ContentTypeAggregate[]> {
    if (keys.length === 0) return []
    if (!this.#workspace) return this.#loadAll(await this.#nodes.byKeys(keys), keys)
    const copies = await this.#copiesOfKeys(keys)
    const copied = keys.filter((key) => copies.get(normaliseUuid(key))?.retired === false)
    const own = await this.#asRead(
      await this.#copies().byKeys(copied.map((key) => this.#stored(key))),
    )
    const shared = await this.#shared().byKeys(
      keys.filter((key) => !copies.has(normaliseUuid(key))),
    )
    const found = new Map([...own, ...shared].map((type) => [normaliseUuid(type.key), type]))
    return keys.flatMap((key) => found.get(normaliseUuid(key)) ?? [])
  }

  /** `byKey` of each alias's type, retired ones too: what a schema sync finds of the files' types. */
  async byAliases(aliases: readonly string[]): Promise<Map<string, ContentTypeAggregate>> {
    const out = new Map<string, ContentTypeAggregate>()
    const wanted = new Set(aliases)
    if (wanted.size === 0) return out
    const keys = new Map<string, string>()
    if (this.#workspace) {
      for (const type of await this.#listed())
        if (wanted.has(type.alias)) keys.set(type.alias.toLowerCase(), type.key)
    } else
      for (const some of inChunks(wanted))
        for (const row of await this.#db.q
          .selectFrom('content_type as ct')
          .innerJoin('node as n', 'n.id', 'ct.node_id')
          .select(['ct.alias', 'n.unique_id'])
          .where('ct.alias', 'in', some)
          .where('n.node_object_type', '=', this.#objectType)
          .orderBy((eb) => eb.case().when('ct.retired_at', 'is', null).then(0).else(1).end())
          .orderBy('ct.node_id')
          .execute())
          if (!keys.has(String(row.alias).toLowerCase()))
            keys.set(String(row.alias).toLowerCase(), String(row.unique_id))
    const found = new Map(
      (await this.byKeys([...keys.values()])).map((type) => [normaliseUuid(type.key), type]),
    )
    // An alias is one whatever its case, and is given as it was asked for.
    for (const alias of wanted) {
      const type = found.get(normaliseUuid(keys.get(alias.toLowerCase()) ?? ''))
      if (type) out.set(alias, type)
    }
    if (!this.#workspace) return out
    for (const alias of wanted) {
      if (keys.has(alias.toLowerCase())) continue
      const retired = await this.byAlias(alias, { includeRetired: true })
      if (retired) out.set(alias, retired)
    }
    return out
  }

  /** Every live type, cheap enough while types number in the dozens. */
  async all(): Promise<ContentTypeAggregate[]> {
    if (this.#workspace) return this.byKeys((await this.#listed()).map((t) => t.key))
    const rows = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select('n.unique_id')
      .where('ct.retired_at', 'is', null)
      .where('n.node_object_type', '=', this.#objectType)
      .orderBy('n.text')
      .orderBy('n.id')
      .execute()
    return this.byKeys(rows.map((r) => String(r.unique_id)))
  }

  /** Each live type's search and sharing values, by alias, for the types that set any (story 317). */
  async seoMappings(): Promise<Record<string, SeoMapping>> {
    const rows = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['ct.alias', 'ct.seo'])
      .where('ct.retired_at', 'is', null)
      .where('ct.seo', 'is not', null)
      .where('n.node_object_type', '=', this.#objectType)
      .execute()
    const out: Record<string, SeoMapping> = {}
    for (const row of rows) {
      const mapping = seoFromColumn(row.seo)
      if (mapping) out[String(row.alias)] = mapping
    }
    return out
  }

  /** Every live type's alias by its key, without loading the types themselves. */
  async aliasesByKey(): Promise<Map<string, string>> {
    if (this.#workspace) return new Map((await this.#listed()).map((t) => [t.key, t.alias]))
    const rows = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['n.unique_id', 'ct.alias'])
      .where('ct.retired_at', 'is', null)
      .where('n.node_object_type', '=', this.#objectType)
      .execute()
    return new Map(rows.map((r) => [normaliseUuid(String(r.unique_id)), String(r.alias)]))
  }

  /** What the types with these aliases are called, without loading the types themselves. */
  async namesByAlias(aliases: readonly string[]): Promise<Map<string, string>> {
    if (aliases.length === 0) return new Map()
    if (this.#workspace)
      return new Map(
        (await this.#listed())
          .filter((t) => aliases.includes(t.alias))
          .map((t) => [t.alias, t.name]),
      )
    const rows = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['ct.alias', 'n.text'])
      .where('ct.retired_at', 'is', null)
      .where('ct.alias', 'in', [...aliases])
      .where('n.node_object_type', '=', this.#objectType)
      .execute()
    return new Map(rows.map((r) => [String(r.alias), String(r.text ?? '')]))
  }

  /** The aliases of the types that are a site's settings (story 058). */
  async siteSettingsAliases(): Promise<string[]> {
    if (this.#workspace)
      return (await this.#listed()).filter((t) => t.siteSettings).map((t) => t.alias)
    const rows = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select('ct.alias')
      .where('ct.retired_at', 'is', null)
      .where('ct.site_settings', '=', this.#db.dialect.boolValue(true) as boolean)
      .where('n.node_object_type', '=', this.#objectType)
      .execute()
    return rows.map((row) => String(row.alias))
  }

  async move(key: string, parentKey: string | null): Promise<boolean> {
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== this.#objectType) return false
    const parentId = parentKey ? (await this.#nodes.byKey(parentKey))?.id : SystemNodes.Root
    if (parentId === undefined) return false
    await this.#nodes.move(node.id, parentId)
    return true
  }

  /** A copy with fresh keys everywhere, named "(copy)" with a unique alias; nothing is saved. */
  async copyOf(key: string, parentKey: string | null): Promise<ContentTypeAggregate | undefined> {
    const source = await this.byKey(key)
    if (!source) return undefined
    let alias = `${source.alias}Copy`
    for (let i = 2; await this.aliasExists(alias); i++) alias = `${source.alias}Copy${i}`
    const containerKeys = new Map(source.containers.map((c) => [c.key, crypto.randomUUID()]))
    return {
      ...source,
      key: crypto.randomUUID(),
      alias,
      name: `${source.name} (copy)`,
      parentKey,
      containers: source.containers.map((c) => ({
        ...c,
        key: containerKeys.get(c.key) as string,
        parentKey: c.parentKey ? (containerKeys.get(c.parentKey) ?? null) : null,
      })),
      properties: source.properties.map((p) => ({
        ...p,
        key: crypto.randomUUID(),
        containerKey: p.containerKey ? (containerKeys.get(p.containerKey) ?? null) : null,
      })),
    }
  }

  /** `copyOf`, saved. */
  async copy(key: string, parentKey: string | null): Promise<ContentTypeAggregate | undefined> {
    const copy = await this.copyOf(key, parentKey)
    return copy && this.save(copy)
  }

  async search(
    query: string,
    options: { isElement?: boolean; skip: number; take: number },
  ): Promise<{ total: number; items: ContentTypeAggregate[] }> {
    const page = await this.#nodes.search(this.#objectType, query, {
      skip: 0,
      take: 10_000,
    })
    const aggregates = (await this.byKeys(page.items.map((n) => n.key))).filter(
      (a) => options.isElement === undefined || a.isElement === options.isElement,
    )
    return {
      total: aggregates.length,
      items: aggregates.slice(options.skip, options.skip + options.take),
    }
  }

  /** Types that compose this one, directly. */
  async compositionReferences(key: string): Promise<ContentTypeAggregate[]> {
    if (this.#workspace)
      return (await this.all()).filter((type) =>
        type.compositions.some((c) => c.contentTypeKey === normaliseUuid(key)),
      )
    const node = await this.#nodes.byKey(key)
    if (!node) return []
    const rows = await this.#db.q
      .selectFrom('content_type_composition as c')
      .innerJoin('node as child', 'child.id', 'c.child_content_type_id')
      .innerJoin('content_type as ct', 'ct.node_id', 'child.id')
      .select('child.unique_id')
      .where('ct.workspace_id', 'is', null)
      .where('c.parent_content_type_id', '=', node.id)
      .execute()
    return this.byKeys(rows.map((r) => String(r.unique_id)))
  }

  /** Types that allow this one as a child. */
  async allowedParents(key: string): Promise<string[]> {
    if (this.#workspace)
      return (await this.all())
        .filter((type) =>
          type.allowedContentTypes.some((c) => c.contentTypeKey === normaliseUuid(key)),
        )
        .map((type) => type.key)
    const node = await this.#nodes.byKey(key)
    if (!node) return []
    const rows = await this.#db.q
      .selectFrom('content_type_allowed_child as ac')
      .innerJoin('node as parent', 'parent.id', 'ac.content_type_id')
      .innerJoin('content_type as ct', 'ct.node_id', 'parent.id')
      .select('parent.unique_id')
      .where('ct.workspace_id', 'is', null)
      .where('ac.allowed_content_type_id', '=', node.id)
      .execute()
    return rows.map((r) => normaliseUuid(String(r.unique_id)))
  }

  /**
   * What a type may compose, and whether each candidate clashes. The rules are
   * Umbraco's: never itself, never a type that already uses it (no cycles), never
   * a type that has compositions of its own, element types compose only element
   * types; a candidate is incompatible when it brings a property alias the type
   * already has.
   */
  async availableCompositions(request: {
    key: string | null
    isElement: boolean
    currentPropertyAliases: readonly string[]
    currentCompositeKeys: readonly string[]
  }): Promise<Array<{ type: ContentTypeAggregate; isCompatible: boolean }>> {
    const all = await this.all()
    const self = request.key ? all.find((t) => t.key === request.key) : undefined
    const usesSelf = new Set<string>()
    if (self) {
      const walk = (typeKey: string) => {
        for (const t of all) {
          if (t.compositions.some((c) => c.contentTypeKey === typeKey) && !usesSelf.has(t.key)) {
            usesSelf.add(t.key)
            walk(t.key)
          }
        }
      }
      walk(self.key)
    }
    const taken = new Set(request.currentPropertyAliases)
    const selected = new Set(request.currentCompositeKeys)
    const out: Array<{ type: ContentTypeAggregate; isCompatible: boolean }> = []
    for (const candidate of all) {
      if (self && candidate.key === self.key) continue
      if (usesSelf.has(candidate.key)) continue
      if (candidate.compositions.length > 0 || candidate.formType) continue
      if (request.isElement && !candidate.isElement) continue
      const clash =
        !selected.has(candidate.key) && candidate.properties.some((p) => taken.has(p.alias))
      out.push({ type: candidate, isCompatible: !clash })
    }
    return out
  }

  /** Sets a type's search and sharing values alone (story 317); null clears them. */
  async setSeo(typeKey: string, mapping: SeoMapping | null): Promise<void> {
    const node = await this.#nodes.byKey(typeKey)
    if (!node || node.objectType !== this.#objectType) return
    await this.#db.q
      .updateTable('content_type')
      .set({ seo: seoColumn(mapping) })
      .where('node_id', '=', node.id)
      .execute()
  }

  /** Why nothing new is made of a type: it is deleted, in Main or in this workspace (story 903). */
  async deletedRefusal(
    key: string,
    workspaceId = this.#workspace?.id,
  ): Promise<string | undefined> {
    const wanted = normaliseUuid(key)
    const rows = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['ct.workspace_id', 'ct.retired_at', 'n.text'])
      .where((eb) => eb.or([eb('n.unique_id', '=', wanted), eb('ct.origin_key', '=', wanted)]))
      .execute()
    if (rows.length === 0) return 'Its type has been deleted.'
    const here =
      rows.find((row) => row.workspace_id !== null && Number(row.workspace_id) === workspaceId) ??
      rows.find((row) => row.workspace_id === null)
    return here && here.retired_at !== null
      ? `"${here.text}" has been deleted, so nothing new can be made of it.`
      : undefined
  }

  /** Of these, Main's deleted types with nothing made of them, which answer as if never there. */
  async deletedAmong(keys: readonly string[]): Promise<Set<string>> {
    const out = new Set<string>()
    for (const some of inChunks(keys.map(normaliseUuid))) {
      const rows = await this.#db.q
        .selectFrom('content_type as ct')
        .innerJoin('node as n', 'n.id', 'ct.node_id')
        .select(['n.unique_id'])
        .where('n.unique_id', 'in', some)
        .where('ct.workspace_id', 'is', null)
        .where('ct.retired_at', 'is not', null)
        .where((eb) => eb.not(usedType(eb)))
        .execute()
      for (const row of rows) {
        const key = normaliseUuid(String(row.unique_id))
        const copy = this.#workspace ? await this.#copyOf(key) : undefined
        if (!copy || copy.retired) out.add(key)
      }
    }
    return out
  }

  /** One of Main's deleted in this workspace alone, by the alias it had there (story 1013). */
  async #retiredHere(alias: string): Promise<RetiredType | undefined> {
    const workspace = this.#workspace as WorkspaceScope
    const row = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['ct.origin_key', 'ct.is_element', 'n.node_object_type'])
      .where('ct.alias', '=', alias)
      .where('ct.workspace_id', '=', workspace.id)
      .where('ct.retired_at', 'is not', null)
      .executeTakeFirst()
    const kind = (Object.keys(WORKSPACE_TYPE_OBJECT_TYPES) as ContentTypeKind[]).find(
      (k) => WORKSPACE_TYPE_OBJECT_TYPES[k] === normaliseUuid(String(row?.node_object_type)),
    )
    if (!row || !kind) return undefined
    const key = normaliseUuid(String(row.origin_key))
    const used = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select('ct.node_id')
      .where('n.unique_id', '=', key)
      .where((eb) => usedType(eb))
      .executeTakeFirst()
    return {
      key,
      kind,
      isElement: fromDbBool(row.is_element),
      used: used !== undefined || (await anyBlockOf(this.#db, key)),
    }
  }

  /** The deleted type an alias was, of any kind, which one made again by it is: this workspace's, or Main's. */
  async retiredByAlias(alias: string): Promise<RetiredType | undefined> {
    const here = this.#workspace ? await this.#retiredHere(alias) : undefined
    if (here) return here
    const rows = await this.#db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select((eb) => [
        'n.unique_id',
        'n.node_object_type',
        'ct.is_element',
        usedType(eb).as('used'),
      ])
      .where('ct.alias', '=', alias)
      .where('ct.workspace_id', 'is', null)
      .where('ct.retired_at', 'is not', null)
      .execute()
    const row = rows[0]
    const kind = (Object.keys(CONTENT_TYPE_OBJECT_TYPES) as ContentTypeKind[]).find(
      (k) => CONTENT_TYPE_OBJECT_TYPES[k].item === normaliseUuid(String(row?.node_object_type)),
    )
    if (!row || !kind) return undefined
    const key = normaliseUuid(String(row.unique_id))
    return {
      key,
      kind,
      isElement: fromDbBool(row.is_element),
      used: fromDbBool(row.used) || (await anyBlockOf(this.#db, key)),
    }
  }

  /** Lets go of an alias a deleted type has, for another to take; refused while items or blocks are made of it. */
  async #freeAlias(alias: string, forKey: string): Promise<void> {
    const held = await this.retiredByAlias(alias)
    if (!held || held.key === normaliseUuid(forKey)) return
    if (held.used) throw new AliasOfDeletedType(alias)
    await new ContentTypeRepository(this.#db, { kind: held.kind }).delete(held.key)
  }

  /** The same in a workspace, where the row of a deleted type stays, as it hides Main's. */
  async #freeCopyAlias(alias: string, forNode: number | undefined): Promise<void> {
    const held = await this.#db.q
      .selectFrom('content_type')
      .select('node_id')
      .where('workspace_id', '=', this.#copiesOf as number)
      .where('alias', '=', alias)
      .where('retired_at', 'is not', null)
      .executeTakeFirst()
    const id = Number(held?.node_id)
    if (!held || id === forNode) return
    await this.#db.q
      .updateTable('content_type')
      .set({ alias: heldAlias(alias, id) })
      .where('node_id', '=', id)
      .execute()
  }

  async contentCount(typeKey: string): Promise<number> {
    const node = await this.#nodes.byKey(typeKey)
    if (!node) return 0
    const rows = await this.#db.q
      .selectFrom('content')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('content_type_id', '=', node.id)
      .execute()
    return Number(rows[0]?.n ?? 0)
  }

  /**
   * A type's items that keep it once `leaving`, and everything below them, has gone. Those in the
   * recycle bin don't: they wait there for it (story 1026).
   */
  async itemsStaying(typeKey: string, leaving: Leaving = new Set()): Promise<ItemNamed[]> {
    return (await this.#itemsApart(typeKey, leaving)).stay
  }

  /** A type's items that are, or will be, in the recycle bin once it is deleted. */
  async itemsWaiting(typeKey: string, leaving: Leaving = new Set()): Promise<ItemNamed[]> {
    return (await this.#itemsApart(typeKey, leaving)).wait
  }

  async #itemsApart(
    typeKey: string,
    leaving: Leaving,
  ): Promise<{ stay: ItemNamed[]; wait: ItemNamed[] }> {
    // Story 677: in a workspace, its copy of the type is a node of its own, its pages' type.
    const main = await this.#nodes.byKey(typeKey)
    const ids = [
      main?.id,
      this.#workspace ? (await this.#copyOf(typeKey))?.nodeId : undefined,
    ].filter((id): id is number => id !== undefined)
    if (ids.length === 0) return { stay: [], wait: [] }
    const rows = await this.#db.q
      .selectFrom('content as c')
      .innerJoin('node as n', 'n.id', 'c.node_id')
      .select(['n.id', 'n.path', 'n.text', 'n.trashed'])
      .where('c.content_type_id', 'in', ids)
      .orderBy('n.id')
      .execute()
    // One only a workspace has is set aside in no other place, so nothing waits for it.
    return itemsApart(this.#db, this.#nodes, rows, leaving, main?.workspaceId === null)
  }

  /** Refused where taking the type away takes a sensitive field from someone it is kept from. */
  async refuseSensitiveLoss(key: string): Promise<void> {
    await this.#keepSensitive(key, undefined)
  }

  /** Story 854: a member type's sensitive fields, its compositions' included, as they are unless whoever asks may change them. */
  async #keepSensitive(key: string, after: ContentTypeAggregate | undefined): Promise<void> {
    if (this.#kind !== 'member' || !keepsSensitiveFields()) return
    const before = await this.byKey(key)
    if (!before) return
    const next = (held: { key: string; alias: string }) =>
      after?.properties.find((p) => normaliseUuid(p.key) === normaliseUuid(held.key)) ??
      after?.properties.find((p) => p.alias === held.alias)
    for (const held of before.properties)
      if (held.isSensitive === true && !sameSensitiveField(held, next(held)))
        throw new SensitiveFieldKept(held.name, before.name)
    // One taken away before keeps its values, which come back with its alias.
    const retired = after ? await this.#retiredSensitive(key) : []
    for (const held of retired) {
      const back = next(held)
      if (back && back.isSensitive !== true) throw new SensitiveFieldKept(held.name, before.name)
    }
    const composed = async (keys: readonly string[]) => {
      const found = new Map<string, ContentTypeAggregate>()
      const visit = async (one: string) => {
        const at = normaliseUuid(one)
        const type = found.has(at) ? undefined : await this.byKey(at)
        if (!type) return
        found.set(at, type)
        for (const c of type.compositions) await visit(c.contentTypeKey)
      }
      for (const one of keys) await visit(one)
      return found
    }
    const kept = await composed(after?.compositions.map((c) => c.contentTypeKey) ?? [])
    for (const [at, type] of await composed(before.compositions.map((c) => c.contentTypeKey))) {
      const lost = kept.has(at) ? undefined : type.properties.find((p) => p.isSensitive === true)
      if (lost) throw new SensitiveFieldKept(lost.name, type.name)
    }
  }

  async #retiredSensitive(key: string) {
    const rows = await this.#db.q
      .selectFrom('property_type as p')
      .innerJoin('member_property_type as m', 'm.property_type_id', 'p.id')
      .innerJoin('node as n', 'n.id', 'p.content_type_id')
      .select(['p.unique_id', 'p.alias', 'p.name'])
      .where('n.unique_id', '=', normaliseUuid(key))
      .where('p.retired_at', 'is not', null)
      .where('m.is_sensitive', '=', this.#db.dialect.boolValue(true) as boolean)
      .execute()
    return rows.map((row) => ({
      key: String(row.unique_id),
      alias: String(row.alias),
      name: String(row.name ?? row.alias),
    }))
  }

  /** A workspace's own of a type goes, deleted there or changed, so that it reads Main's. */
  async asInMain(key: string): Promise<void> {
    if (this.#workspace && (await this.#copyOf(key))) await this.#copies().delete(this.#stored(key))
  }

  async delete(key: string): Promise<boolean> {
    if (this.#workspace) {
      const copy = await this.#copyOf(key)
      if (copy?.retired) return false
      const shared =
        (await this.#nodes.byKey(key))?.objectType === CONTENT_TYPE_OBJECT_TYPES[this.#kind].item
      // A Main type removed in the workspace is a retired copy, which hides Main's.
      if (shared) {
        if (!copy) {
          const type = await this.#shared().byKey(key)
          if (!type) return false
          await this.#saveCopy(type, {})
        }
        await this.#db.q
          .updateTable('content_type')
          .set({ retired_at: DbDate.toDb(new Date()) })
          .where('workspace_id', '=', this.#workspace.id)
          .where('origin_key', '=', normaliseUuid(key))
          .execute()
        return true
      }
      return copy ? this.#copies().delete(this.#stored(key)) : false
    }
    const node = await this.#nodes.byKey(key)
    if (!node || node.objectType !== this.#objectType) return false
    await this.refuseSensitiveLoss(key)
    // What is in the recycle bin waits there for it (story 1026).
    if ((await this.contentCount(key)) > 0) {
      await this.#db.q
        .updateTable('content_type')
        .set({ retired_at: DbDate.toDb(new Date()) })
        .where('node_id', '=', node.id)
        .execute()
      return true
    }
    return this.#db.transaction(async (tx) => {
      const ownProperties = () =>
        tx.q.selectFrom('property_type').select('id').where('content_type_id', '=', node.id)
      await tx.q
        .deleteFrom('property_value')
        .where('property_type_id', 'in', ownProperties())
        .execute()
      await tx.q
        .deleteFrom('member_property_type')
        .where('property_type_id', 'in', ownProperties())
        .execute()
      await tx.q.deleteFrom('property_type').where('content_type_id', '=', node.id).execute()
      await tx.q
        .deleteFrom('property_type_group')
        .where('content_type_node_id', '=', node.id)
        .execute()
      await tx.q
        .deleteFrom('content_type_composition')
        .where((eb) =>
          eb.or([
            eb('child_content_type_id', '=', node.id),
            eb('parent_content_type_id', '=', node.id),
          ]),
        )
        .execute()
      await tx.q
        .deleteFrom('content_type_allowed_child')
        .where((eb) =>
          eb.or([eb('content_type_id', '=', node.id), eb('allowed_content_type_id', '=', node.id)]),
        )
        .execute()
      await tx.q.deleteFrom('content_type').where('node_id', '=', node.id).execute()
      await tx.q.deleteFrom('node').where('id', '=', node.id).execute()
      return true
    })
  }

  /** The full property set, unioning the type's own with every composition ancestor's. */
  async resolveProperties(key: string): Promise<PropertyTypeModel[]> {
    const visited = new Set<string>()
    const collected: PropertyTypeModel[] = []
    const walk = async (currentKey: string): Promise<void> => {
      if (visited.has(currentKey)) return
      visited.add(currentKey)
      const aggregate = await this.byKey(currentKey)
      if (!aggregate) return
      for (const composition of aggregate.compositions) await walk(composition.contentTypeKey)
      for (const property of aggregate.properties)
        if (!collected.some((p) => p.alias === property.alias)) collected.push(property)
    }
    await walk(key)
    return collected
  }

  /** The types of these nodes, in the order of `keys`: a statement for each table, however many. */
  async #loadAll(
    nodes: readonly NodeRow[],
    keys: readonly string[],
  ): Promise<ContentTypeAggregate[]> {
    const own = nodes.filter((node) => node.objectType === this.#objectType)
    const found = new Map<string, ContentTypeAggregate>()
    for (const some of inChunks(own))
      for (const type of await this.#load(some)) found.set(type.key, type)
    return keys.flatMap((key) => found.get(normaliseUuid(key)) ?? [])
  }

  async #load(nodes: readonly NodeRow[]): Promise<ContentTypeAggregate[]> {
    const ids = nodes.map((node) => node.id)
    const typeRows = await this.#db.q
      .selectFrom('content_type as ct')
      .leftJoin('schema_state as ss', 'ss.id', 'ct.since_state_id')
      .select([
        'ct.node_id',
        'ct.alias',
        'ct.icon',
        'ct.description',
        'ct.list_view',
        'ct.is_element',
        'ct.allow_in_library',
        'ct.allow_at_root',
        'ct.variations',
        'ct.prevent_cleanup',
        'ct.keep_all_versions_newer_than_days',
        'ct.keep_latest_version_per_day_for_days',
        'ct.since_version',
        'ct.site_search',
        'ct.site_settings',
        'ct.leave_out_where_missing',
        'ct.seo',
        'ct.form_type',
        'ss.version as since_v',
        'ss.revision as since_r',
      ])
      .where('ct.node_id', 'in', ids)
      .execute()

    const groupRows = await this.#db.q
      .selectFrom('property_type_group as g')
      .leftJoin('property_type_group as parent', 'parent.id', 'g.parent_id')
      .select([
        'g.content_type_node_id as node_id',
        'g.unique_id',
        'g.text',
        'g.alias',
        'g.type',
        'g.sort_order',
        'parent.unique_id as parent_key',
      ])
      .where('g.content_type_node_id', 'in', ids)
      .orderBy('g.sort_order')
      .orderBy('g.id')
      .execute()
    const toContainer = (row: (typeof groupRows)[number]): PropertyGroupModel => ({
      key: normaliseUuid(String(row.unique_id)),
      name: (row.text as string | null) ?? null,
      alias: (row.alias as string | null) ?? null,
      type: GROUP_TYPE_NAMES[Number(row.type)] ?? 'Group',
      sortOrder: Number(row.sort_order),
      parentKey: row.parent_key ? normaliseUuid(String(row.parent_key)) : null,
    })

    // Retired properties are hidden here; `retiredProperties()` lists them.
    const propertyRows = await this.#db.q
      .selectFrom('property_type as p')
      .innerJoin('node as dtn', 'dtn.id', 'p.data_type_id')
      .leftJoin('property_type_group as g', 'g.id', 'p.property_type_group_id')
      .leftJoin('schema_state as ss', 'ss.id', 'p.since_state_id')
      .leftJoin('member_property_type as m', 'm.property_type_id', 'p.id')
      .select([
        'p.content_type_id as node_id',
        'p.unique_id',
        'p.alias',
        'p.name',
        'p.description',
        'p.sort_order',
        'p.mandatory',
        'p.mandatory_message',
        'p.validation_reg_exp',
        'p.validation_reg_exp_message',
        'p.label_on_top',
        'p.variations',
        'dtn.unique_id as data_type_key',
        'g.unique_id as container_key',
        'p.since_version',
        'ss.version as since_v',
        'ss.revision as since_r',
        'm.member_can_edit',
        'm.member_can_view',
        'm.is_sensitive',
        'p.searchable',
        'p.site_search',
        'p.form_field',
      ])
      .where('p.content_type_id', 'in', ids)
      .where('p.retired_at', 'is', null)
      .orderBy('p.sort_order')
      .orderBy('p.id')
      .execute()
    const toProperty = (row: (typeof propertyRows)[number]): PropertyTypeModel => ({
      key: normaliseUuid(String(row.unique_id)),
      alias: String(row.alias),
      name: String(row.name),
      description: (row.description as string | null) ?? null,
      dataTypeKey: normaliseUuid(String(row.data_type_key)),
      containerKey: row.container_key ? normaliseUuid(String(row.container_key)) : null,
      sortOrder: Number(row.sort_order),
      variesByCulture: variesByCulture(Number(row.variations)),
      variesBySegment: variesBySegment(Number(row.variations)),
      ...(variesByEnvironment(Number(row.variations)) ? { variesByEnvironment: true } : {}),
      mandatory: fromDbBool(row.mandatory),
      mandatoryMessage: (row.mandatory_message as string | null) ?? null,
      regEx: (row.validation_reg_exp as string | null) ?? null,
      regExMessage: (row.validation_reg_exp_message as string | null) ?? null,
      labelOnTop: fromDbBool(row.label_on_top),
      sinceVersion: (row.since_version as string | null) ?? null,
      pending: this.#pending(row),
      ...(fromDbBool(row.searchable) ? {} : { searchable: false }),
      siteSearch: siteSearchFromColumn(row.site_search),
      ...(row.form_field ? { formField: formFromColumn<StoredFormField>(row.form_field) } : {}),
      ...(this.#kind === 'member'
        ? {
            memberCanEdit: fromDbBool(row.member_can_edit),
            memberCanView: fromDbBool(row.member_can_view),
            isSensitive: fromDbBool(row.is_sensitive),
          }
        : {}),
    })

    const compositionRows = await this.#db.q
      .selectFrom('content_type_composition as c')
      .innerJoin('node as parent', 'parent.id', 'c.parent_content_type_id')
      .select(['c.child_content_type_id as node_id', 'parent.unique_id'])
      .where('c.child_content_type_id', 'in', ids)
      // An older server beside this one gives them no order, so their ids settle it.
      .orderBy('c.sort_order')
      .orderBy('parent.id')
      .execute()
    const allowedRows = await this.#db.q
      .selectFrom('content_type_allowed_child as ac')
      .innerJoin('node as child', 'child.id', 'ac.allowed_content_type_id')
      .select(['ac.content_type_id as node_id', 'child.unique_id', 'ac.sort_order'])
      .where('ac.content_type_id', 'in', ids)
      .orderBy('ac.sort_order')
      .orderBy('child.id')
      .execute()
    const parentIds = new Set(nodes.flatMap(({ parentId }) => (parentId > 0 ? [parentId] : [])))
    const parents = new Map(
      parentIds.size > 0
        ? (await this.#nodes.byIds([...parentIds])).map((node) => [node.id, node.key])
        : [],
    )
    const num = (value: unknown) => (value === null || value === undefined ? null : Number(value))
    const of = <R extends { node_id: unknown }>(rows: readonly R[]) => {
      const byNode = grouped(rows, (row) => Number(row.node_id))
      return (id: number) => byNode.get(id) ?? []
    }
    const [typeOf, groupsOf, propertiesOf] = [of(typeRows), of(groupRows), of(propertyRows)]
    const [composedOf, allowedBy] = [of(compositionRows), of(allowedRows)]

    return nodes.flatMap((node) => {
      const [type] = typeOf(node.id)
      if (!type) return []
      const flags = Number(type.variations ?? ContentVariation.Nothing)
      return {
        key: node.key,
        name: node.text ?? '',
        alias: String(type.alias),
        description: (type.description as string | null) ?? null,
        icon: (type.icon as string | null) ?? 'icon-document',
        allowedAsRoot: fromDbBool(type.allow_at_root),
        variesByCulture: variesByCulture(flags),
        variesBySegment: variesBySegment(flags),
        isElement: fromDbBool(type.is_element),
        allowedInLibrary: fromDbBool(type.allow_in_library),
        siteSearch: fromDbBool(type.site_search),
        siteSettings: fromDbBool(type.site_settings),
        leaveOutWhereMissing: fromDbBool(type.leave_out_where_missing),
        seo: seoFromColumn(type.seo),
        ...(type.form_type ? { formType: formFromColumn<FormTypeSettings>(type.form_type) } : {}),
        collectionKey: type.list_view ? normaliseUuid(String(type.list_view)) : null,
        cleanup: {
          preventCleanup: fromDbBool(type.prevent_cleanup),
          keepAllVersionsNewerThanDays: num(type.keep_all_versions_newer_than_days),
          keepLatestVersionPerDayForDays: num(type.keep_latest_version_per_day_for_days),
        },
        properties: propertiesOf(node.id).map(toProperty),
        containers: groupsOf(node.id).map(toContainer),
        sinceVersion: (type.since_version as string | null) ?? null,
        pending: this.#pending(type),
        compositions: composedOf(node.id).map((row) => ({
          contentTypeKey: normaliseUuid(String(row.unique_id)),
          compositionType: 'Composition' as const,
        })),
        allowedContentTypes: allowedBy(node.id).map((row) => ({
          contentTypeKey: normaliseUuid(String(row.unique_id)),
          sortOrder: Number(row.sort_order),
        })),
        parentKey: parents.get(node.parentId) ?? null,
      }
    })
  }
}

/** Which of some items are, or will be, in the recycle bin or gone once `leaving` has: `wait`, or left out. */
export async function itemsApart<
  T extends { id: number; path: string; text: string | null; trashed: unknown },
>(
  db: Db,
  nodes: NodeRepository,
  rows: readonly T[],
  leaving: Leaving,
  /** Whether what they use is Main's, which one in the bin waits for. */
  inMain: boolean,
): Promise<{ stay: ItemNamed[]; wait: ItemNamed[] }> {
  const idsOf = async (keys: ReadonlySet<string>) =>
    new Set((await nodes.byKeys([...keys])).map((n) => String(n.id)))
  const [gone, stays, bins] = [
    await idsOf(leaving),
    await idsOf(leaving.stays ?? new Set()),
    await idsOf(leaving.bins ?? new Set()),
  ]
  const inBin =
    inMain && rows.some((r) => fromDbBool(r.trashed)) ? await waitingInBin(db) : () => false
  const out = { stay: [] as ItemNamed[], wait: [] as ItemNamed[] }
  for (const row of rows) {
    const one = { id: Number(row.id), name: String(row.text ?? '') }
    const nearest = String(row.path)
      .split(',')
      .findLast((id) => gone.has(id) || stays.has(id))
    if (nearest !== undefined && gone.has(nearest)) {
      if (bins.has(nearest)) out.wait.push(one)
    } else if (inBin({ path: String(row.path), trashed: row.trashed })) out.wait.push(one)
    else out.stay.push(one)
  }
  return out
}
