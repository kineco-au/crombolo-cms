/**
 * What items hold of a field whose data type is another, or has another editor: converted with the
 * change, ahead of it, or as a workspace reads it (story 975).
 * docs/schema-as-code.md, "A field given another editor".
 */
import {
  BLOCK_EDITORS,
  type BlockFieldChange,
  dateFromText,
  type EditorSettings,
  normaliseUuid,
  RICH_TEXT_EDITOR_ALIAS,
  recastBlocks,
  recastValue,
  STORAGE_COLUMN,
  storageTypeFor,
  toEditorValue,
  ValueNotKept,
  type ValueStorageTypeName,
} from '@crombolo/core'
import type { Insertable, Updateable } from 'kysely'
import type { Db } from '../database.ts'
import { queueForSearch } from '../search.ts'
import type { CoreTables } from '../tables.gen.ts'
import { fromStorage, toStorage } from '../value-columns.ts'
import { workspaceRowKey } from '../workspace-keys.ts'
import { propertyAliasOf } from './content-types.ts'
import { holdingEveryItem, liveValues } from './language-setting.ts'
import { differ, rowWritten, takesMains } from './recast-decisions.ts'

const BATCH = 500
/** What the shorter text column holds. */
const SHORT_TEXT = 512
/** Items a refusal names. */
const NAMED = 3
/** How many a developer is told of, each with why. */
const LISTED = 5
/** The editors whose values have a column of their own. */
const KEPT_AS_THEY_ARE = [
  'Umbraco.Integer',
  'Umbraco.Decimal',
  'Umbraco.TrueFalse',
  'Umbraco.DateTime',
]

export interface FieldForm extends EditorSettings {
  config: Record<string, unknown>
  key: string
  alias: string
  name: string
  typeKey: string
  typeAlias: string
  typeName: string
  live: boolean
  storage: ValueStorageTypeName
}
/** Each field of the site's types by its id, removed ones too, as its values are kept. */
export type FieldForms = ReadonlyMap<number, FieldForm>

export interface FieldChange {
  was: FieldForm
  is: FieldForm
}

/** A value of an item: where it is. */
export interface FieldValue {
  nodeId: number
  culture: string | null
  /** Set where it is one of a workspace's. */
  workspaceId: number | null
}

/** A field's change, with the values it converts and those it can't, and why not. */
export interface FieldRecast extends FieldChange {
  converts: FieldValue[]
  lost: Array<FieldValue & { why: string }>
}

/** A change of a field's editor that would lose what items hold; nothing was written. */
export class FieldsNotKept extends Error {
  constructor(
    message: string,
    readonly lost: readonly LostField[],
  ) {
    super(message)
  }
}

/** A field whose values a change would lose: the first items that hold one, and how many do. */
export interface LostField {
  field: string
  type: string
  items: Array<{ name: string; why: string }>
  count: number
}

/** Why a converter not built in left a value; it answers for its own message. */
const reasonOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

const settingsOf = (config: unknown): Record<string, unknown> => {
  try {
    const parsed = JSON.parse(String(config ?? '{}')) as unknown
    if (Array.isArray(parsed))
      return Object.fromEntries(parsed.map(({ alias, value }) => [alias, value]))
    return (parsed as Record<string, unknown>) ?? {}
  } catch {
    return {}
  }
}

/** The fields of Main's types, or of a workspace's own copies. */
export async function fieldForms(db: Db, workspaceId?: number): Promise<FieldForms> {
  const rows = await db.q
    .selectFrom('property_type as p')
    .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
    .innerJoin('node as n', 'n.id', 'ct.node_id')
    .select([
      'p.id',
      'p.unique_id as property_key',
      'p.origin_key as property_origin',
      'p.alias',
      'p.name',
      'p.retired_at',
      'd.editor_alias',
      'd.db_type',
      'd.config',
      'n.unique_id',
      'n.text',
      'ct.origin_key',
      'ct.alias as type_alias',
      'ct.retired_at as type_retired_at',
    ])
    .where('ct.workspace_id', workspaceId === undefined ? 'is' : '=', workspaceId ?? null)
    .execute()
  return new Map(
    rows.map((row) => [
      Number(row.id),
      {
        key: normaliseUuid(String(row.property_origin ?? row.property_key)),
        alias: propertyAliasOf(row),
        name: String(row.name ?? row.alias),
        typeKey: normaliseUuid(String(row.origin_key ?? row.unique_id)),
        typeAlias: String(row.type_alias ?? ''),
        typeName: String(row.text ?? row.type_alias ?? ''),
        live: row.retired_at === null && row.type_retired_at === null,
        editor: String(row.editor_alias),
        storage: String(row.db_type) as ValueStorageTypeName,
        config: settingsOf(row.config),
      },
    ]),
  )
}

/** The fields whose values are kept otherwise after than before. */
export function changedFields(before: FieldForms, after: FieldForms): Map<number, FieldChange> {
  const out = new Map<number, FieldChange>()
  for (const [id, is] of after) {
    const was = before.get(id)
    if (was && differ(was, is)) out.set(id, { was, is })
  }
  return out
}

type ValueRow = {
  id: number
  node_id: number
  property_type_id: number
  schema_state_id: number
  is_current: unknown
  language_id: number | null
  workspace_id: number | null
  node_key: string
  culture: string | null
} & Record<string, unknown>

const VALUE_COLUMNS = [
  'int_value',
  'decimal_value',
  'date_value',
  'varchar_value',
  'text_value',
] as const
const KEY_COLUMNS = [
  'node_id',
  'property_type_id',
  'language_id',
  'segment',
  'environment',
  'workspace_id',
] as const
const NO_VALUE = Object.fromEntries(VALUE_COLUMNS.map((c) => [c, null]))

const keyOf = (row: Record<string, unknown>) => KEY_COLUMNS.map((c) => row[c] ?? '').join('|')
const isNow = (row: ValueRow) => row.is_current === true || Number(row.is_current) === 1

/** `at` says whose value it is, for a converter that is not built in. */
export type ConvertValue = (
  from: EditorSettings,
  to: EditorSettings,
  value: unknown,
  at: { documentKey: string; culture: string | null; segment: string | null },
) => unknown

export interface RecastOptions {
  /** The state a fix converts under: what it has converted already is left. */
  since?: number
  /** A site's own converters before the built-in ones. */
  convert?: ConvertValue
  /** The values of one workspace only. */
  only?: number
  /** Leaves what blocks hold, which says itself what wrote it. */
  leaveBlocks?: boolean
}

interface Converted {
  value: unknown
  storage: ValueStorageTypeName
}
/**
 * A row as the change has it, or why it can't be: with `without`, what is left of it once that is
 * taken out, where the new editor would else read what the old one kept.
 */
type Recast = Converted | { why: string; without?: Converted }

/** What a change does to each value of the fields it changes, read and not written. */
class Plan {
  readonly found = new Map<string, FieldRecast>()
  readonly #converts = new Map<FieldRecast, Map<string, FieldValue>>()
  /** The values that can't be converted, by their key: nothing of these is written ahead. */
  readonly stuck = new Set<string>()
  #live = new Set<number>()
  #twins = new Map<string, number>()
  #newest = new Set<number>()
  #last = 0
  #blocks: Awaited<ReturnType<typeof blockChanges>>
  #holders: number[] = []
  /** The fields with blocks that only a workspace has, and those it keeps otherwise than Main did. */
  readonly #own = new Map<number, FieldForm>()
  readonly #apart = new Map<number, Set<string>>()

  private constructor(
    readonly db: Db,
    readonly changes: ReadonlyMap<number, FieldChange>,
    readonly after: FieldForms,
    readonly options: RecastOptions,
  ) {}

  static async of(
    db: Db,
    changes: ReadonlyMap<number, FieldChange>,
    after: FieldForms,
    options: RecastOptions,
  ): Promise<Plan> {
    const plan = new Plan(db, changes, after, options)
    for (const change of changes.values()) plan.#of(change)
    if (!options.leaveBlocks) plan.#blocks = await blockChanges(db, [...changes.values()])
    if (plan.#blocks)
      plan.#holders = [...after]
        .filter(([id, f]) => holdsBlocks(f.editor) && !changes.has(id))
        .map(([id]) => id)
    if (plan.#blocks && options.only === undefined) await plan.#readWorkspaces()
    const ids = [...changes.keys(), ...plan.#holders]
    if (ids.length === 0) return plan
    plan.#live = await liveIds(db, ids)
    plan.#twins = await twinsSince(db, ids, options.since)
    plan.#newest = await newestInWorkspaces(db, ids)
    const last = await db.q
      .selectFrom('property_value')
      .select((eb) => eb.fn.max('id').as('id'))
      .executeTakeFirst()
    plan.#last = Number(last?.id ?? 0)
    await plan.each(async (row, recast, changed) => {
      const at = {
        nodeId: row.node_id,
        culture: row.culture,
        workspaceId: row.workspace_id === null ? null : Number(row.workspace_id),
      }
      if ('why' in recast) {
        const [change] = changed.slice(-1)
        if (!change?.is.live || !plan.shown(row)) return
        plan.stuck.add(keyOf(row))
        plan.#of(change).lost.push({ ...at, why: recast.why })
      } else if (isNow(row) && recast.value !== null)
        for (const change of new Set(changed)) {
          const field = plan.#of(change)
          const held = plan.#converts.get(field) ?? new Map<string, FieldValue>()
          plan.#converts.set(field, held.set(keyOf(row), at))
        }
    })
    for (const [field, held] of plan.#converts)
      field.converts = [...held].flatMap(([key, at]) => (plan.stuck.has(key) ? [] : [at]))
    return plan
  }

  /** Story 1142: what blocks hold in a field of an open workspace's own goes with Main's change. */
  async #readWorkspaces(): Promise<void> {
    const open = await this.db.q
      .selectFrom('workspace')
      .select('id')
      .where('state', '=', 'open')
      .orderBy('id')
      .execute()
    for (const { id } of open) {
      const forms = await fieldForms(this.db, Number(id))
      const byKey = new Map([...forms.values()].map((form) => [form.key, form]))
      const apart = [...this.changes.values()]
        .filter(({ was }) => !takesMains(was, byKey.get(was.key)))
        .map(({ was }) => was.key)
      this.#apart.set(Number(id), new Set(apart))
      for (const [field, form] of forms)
        if (holdsBlocks(form.editor)) {
          this.#own.set(field, form)
          this.#holders.push(field)
        }
    }
  }

  /** Whether it is current, live, or what a workspace has now. */
  shown(row: ValueRow): boolean {
    return isNow(row) || this.#live.has(row.id) || this.#newest.has(row.id)
  }

  #of(change: FieldChange): FieldRecast {
    const id = `${change.is.typeKey}|${change.is.key}`
    const found = this.found.get(id) ?? { ...change, converts: [], lost: [] }
    this.found.set(id, found)
    return found
  }

  /** Each value the change has yet to convert, oldest first; an empty one as null. */
  async each(
    use: (row: ValueRow, recast: Recast, changed: FieldChange[]) => Promise<void>,
  ): Promise<void> {
    const convertAt = (row: ValueRow) => {
      const { convert } = this.options
      const at = {
        documentKey: normaliseUuid(row.node_key),
        culture: row.culture,
        segment: (row.segment as string | null) ?? null,
      }
      return (from: EditorSettings, to: EditorSettings, value: unknown) =>
        convert ? convert(from, to, value, at) : recastValue(from, to, value)
    }
    for await (const row of this.#rows([...this.changes.keys()])) {
      const convert = convertAt(row)
      const change = this.changes.get(row.property_type_id) as FieldChange
      const { was, is } = change
      const value = fromStorage(row[STORAGE_COLUMN[was.storage]], was.storage)
      const recast = await tried(is.storage, () => convert(was, is, value))
      const inOneColumn = STORAGE_COLUMN[was.storage] === STORAGE_COLUMN[is.storage]
      const without = { value: null, storage: is.storage }
      await use(row, 'why' in recast && inOneColumn ? { ...recast, without } : recast, [change])
    }
    const inBlocks = this.#blocks
    if (!inBlocks || this.#holders.length === 0) return
    for await (const row of this.#rows(this.#holders, inBlocks.typeKeys)) {
      const convert = convertAt(row)
      const field = row.property_type_id
      const { editor, storage } = (this.#own.get(field) ?? this.after.get(field)) as FieldForm
      const apart = this.#own.has(field) ? this.#apart.get(Number(row.workspace_id)) : undefined
      const value = fromStorage(row[STORAGE_COLUMN[storage]], storage)
      const seen: FieldChange[] = []
      const changeOf: BlockFieldChange = (typeKey, alias) => {
        const found = inBlocks.of(typeKey, alias)
        if (!found || apart?.has(found.was.key)) return undefined
        seen.push(found)
        return { from: found.was, to: found.is }
      }
      const recast = await tried(storage, () => recastBlocks(editor, value, changeOf, convert))
      if ('why' in recast) {
        const until = [...seen]
        const orNothing: typeof convert = (from, to, held) => {
          try {
            return convert(from, to, held)
          } catch {
            return null
          }
        }
        const without = { value: recastBlocks(editor, value, changeOf, orNothing), storage }
        await use(row, { ...recast, without }, until)
      } else if (recast.value !== value || this.stuck.has(keyOf(row))) await use(row, recast, seen)
    }
  }

  async *#rows(properties: readonly number[], naming?: readonly string[]) {
    const { since, only } = this.options
    for await (const row of rowsOf(this.db, properties, this.#last, naming)) {
      if (only !== undefined && Number(row.workspace_id) !== only) continue
      const written = this.#twins.get(keyOf(row)) ?? 0
      if (since === undefined || (row.schema_state_id < since && row.id > written)) yield row
    }
  }

  /** Whether a value of this key was converted ahead before. */
  converted(row: ValueRow): boolean {
    return this.#twins.has(keyOf(row))
  }

  recasts(): FieldRecast[] {
    return [...this.found.values()]
  }
}

/** Throws where a value is longer than the column it goes in. */
function fits(value: unknown, storage: ValueStorageTypeName): void {
  if (storage === 'Nvarchar' && String(toStorage(value, storage) ?? '').length > SHORT_TEXT)
    throw new ValueNotKept(`is longer than ${SHORT_TEXT} characters`)
}

async function tried(storage: ValueStorageTypeName, convert: () => unknown): Promise<Recast> {
  try {
    const value = convert()
    fits(value, storage)
    return { value, storage }
  } catch (error) {
    return { why: reasonOf(error) }
  }
}

const columnsOf = ({ value, storage }: Converted) => ({
  ...NO_VALUE,
  [STORAGE_COLUMN[storage]]: toStorage(value, storage),
  sortable_value: typeof value === 'string' ? value.slice(0, 512) : null,
})
const asItWas = (row: ValueRow) =>
  Object.fromEntries([...VALUE_COLUMNS, 'sortable_value'].map((c) => [c, row[c]]))

/** Writes a value again after `row`, which stays as it was written and is no longer shown. */
async function writeAgain(
  tx: Db,
  row: ValueRow,
  values: Record<string, unknown>,
  state: number,
): Promise<void> {
  if (isNow(row))
    await tx.q
      .updateTable('property_value')
      .set({ is_current: tx.dialect.boolValue(false) as boolean })
      .where('id', '=', row.id)
      .execute()
  await tx.q
    .insertInto('property_value')
    .values({
      ...Object.fromEntries(KEY_COLUMNS.map((c) => [c, row[c]])),
      event_id: row.event_id,
      schema_state_id: state,
      is_current: tx.dialect.boolValue(isNow(row)),
      ...values,
    } as unknown as Insertable<CoreTables['property_value']>)
    .execute()
}

/** What the change from `before` to `after` does to what items hold. Writes nothing. */
export async function recastsOf(
  db: Db,
  before: FieldForms,
  after: FieldForms,
  options: RecastOptions = {},
): Promise<FieldRecast[]> {
  return recastsBy(db, changedFields(before, after), after, options)
}

const recastsBy = async (
  db: Db,
  changes: ReadonlyMap<number, FieldChange>,
  after: FieldForms,
  options: RecastOptions,
): Promise<FieldRecast[]> =>
  changes.size === 0 ? [] : (await Plan.of(db, changes, after, options)).recasts()

/**
 * Converts what items hold where it is, in the transaction that changed the fields. Throws
 * `FieldsNotKept` where an item has a value, or is live with one, that would be lost, unless
 * `keepLost` or in a field of `remade`; one only its history has is left as it was written.
 * With `keepLost` it reads empty, and what it was is in its history.
 */
export async function recastFields(
  tx: Db,
  before: FieldForms,
  options: RecastOptions & { keepLost?: boolean; remade?: ReadonlySet<string> } = {},
): Promise<void> {
  const after = await fieldForms(tx)
  const changes = changedFields(before, after)
  if (changes.size === 0) return
  const plan = await Plan.of(tx, changes, after, options)
  if (!options.keepLost) await refuseLost(tx, plan.recasts(), options.remade)
  const nodes = new Set<number>()
  const again = new Set<string>()
  await plan.each(async (row, recast) => {
    const lost = 'why' in recast
    const written = rowWritten({
      becomes: lost ? 'lost' : recast.value === null ? 'nothing' : 'a value',
      shown: plan.shown(row),
      emptied: options.keepLost === true && plan.stuck.has(keyOf(row)) && 'without' in recast,
      follows: again.has(keyOf(row)),
    })
    const to = lost ? recast.without : recast
    if (written === 'left' || (!to && written !== 'as it was')) return
    nodes.add(row.node_id)
    if (written !== 'in place') {
      again.add(keyOf(row))
      const values = written === 'as it was' || !to ? asItWas(row) : columnsOf(to)
      await writeAgain(tx, row, values, options.since ?? row.schema_state_id)
      return
    }
    await tx.q
      .updateTable('property_value')
      .set(columnsOf(to as Converted) as Updateable<CoreTables['property_value']>)
      .where('id', '=', row.id)
      .execute()
  })
  await copiesToMains(tx, changes)
  if (nodes.size > 0) await queueForSearch(tx, [...nodes])
}

/**
 * Story 1130: what workspaces hold under their own copy of a field that was kept otherwise than
 * Main's, and is now kept as Main's is: it is Main's field they read and write from here.
 */
async function copiesToMains(tx: Db, changes: ReadonlyMap<number, FieldChange>): Promise<void> {
  const copies = await tx.q
    .selectFrom('property_type as mp')
    .innerJoin('property_type as p', 'p.origin_key', 'mp.unique_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
    .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
    .select(['p.id', 'mp.id as main_id', 'ct.workspace_id', 'd.editor_alias', 'd.db_type'])
    .where('mp.id', 'in', [...changes.keys()])
    .where('ct.workspace_id', 'is not', null)
    .execute()
  for (const copy of copies) {
    const mainId = Number(copy.main_id)
    const { was, is } = changes.get(mainId) as FieldChange
    const own = { editor: String(copy.editor_alias), storage: copy.db_type as ValueStorageTypeName }
    if (!differ(was, own) || differ(is, own)) continue
    await tx.q
      .updateTable('property_value')
      .set({ property_type_id: mainId })
      .where('property_type_id', '=', Number(copy.id))
      .where('workspace_id', '=', Number(copy.workspace_id))
      .execute()
  }
}

/**
 * Writes what items hold as `after` has it beside what they hold now, under the state `since`,
 * which no node reads yet. Where one of a field's values can't be converted, none of that
 * item's field is, until someone changes it.
 */
export async function recastAhead(
  tx: Db,
  before: FieldForms,
  after: FieldForms,
  options: RecastOptions & { since: number },
): Promise<FieldRecast[]> {
  const changes = changedFields(before, after)
  if (changes.size === 0) return []
  const plan = await Plan.of(tx, changes, after, options)
  const nodes = new Set<number>()
  const made = new Set<string>()
  await plan.each(async (row, recast) => {
    const key = keyOf(row)
    if (row.workspace_id !== null || plan.stuck.has(key)) return
    // The latest row of a key is the one a version shows, so an old one is written again too.
    const follows = made.has(key) || plan.converted(row)
    if ('why' in recast ? !follows : recast.value === null && !follows && !isNow(row)) return
    made.add(key)
    nodes.add(row.node_id)
    await writeAgain(tx, row, 'why' in recast ? asItWas(row) : columnsOf(recast), options.since)
  })
  if (nodes.size > 0) await queueForSearch(tx, [...nodes])
  return plan.recasts()
}

/** Main's fields a workspace keeps otherwise, by Main's id: its own copy's id, and both as they are. */
async function fieldsApart(db: Db, workspaceId: number) {
  const [main, own] = [await fieldForms(db), await fieldForms(db, workspaceId)]
  const idOf = new Map([...main].map(([id, { key }]) => [key, id]))
  const apart = new Map<number, FieldChange & { id: number }>()
  for (const [id, is] of own) {
    const from = idOf.get(is.key)
    const was = from === undefined ? undefined : main.get(from)
    if (from !== undefined && was && is.live && differ(was, is)) apart.set(from, { id, was, is })
  }
  return { main, own, idOf, apart }
}

/** The ids of a workspace's own copies of the fields it keeps otherwise than Main does. */
export async function keptApart(db: Db, workspaceId: number): Promise<Set<number>> {
  const apart = (await anyApart(db, workspaceId))?.apart
  return new Set([...(apart?.values() ?? [])].map(({ id }) => id))
}

/**
 * Main's fields, by key, that a workspace took away and made again stored another way: its copy
 * stands for Main's under a key that isn't the copy's own.
 */
export async function remadeIn(db: Db, workspaceId: number): Promise<Set<string>> {
  const { apart } = await fieldsApart(db, workspaceId)
  const changed = [...apart.values()].filter(({ was, is }) => was.storage !== is.storage)
  if (changed.length === 0) return new Set()
  const rows = await db.q
    .selectFrom('property_type as p')
    .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
    .innerJoin('workspace as w', 'w.id', 'ct.workspace_id')
    .select(['p.id', 'p.unique_id', 'w.key'])
    .where(
      'p.id',
      'in',
      changed.map(({ id }) => id),
    )
    .execute()
  const rowOf = new Map(rows.map((row) => [Number(row.id), row]))
  return new Set(
    changed.flatMap(({ id, is }) => {
      const row = rowOf.get(id)
      const copied = row && workspaceRowKey(normaliseUuid(String(row.key)), is.key)
      return row && normaliseUuid(String(row.unique_id)) !== copied ? [is.key] : []
    }),
  )
}

/**
 * After a workspace's fields changed: converts what it wrote in them, and keeps it under its own
 * copy of a field while Main's is another. Throws `FieldsNotKept` where that, or what Main has in
 * the field and would be converted by the publish, would lose something.
 */
export async function recastInWorkspace(
  tx: Db,
  workspaceId: number,
  before: FieldForms,
  convert?: ConvertValue,
): Promise<void> {
  const { main, own, idOf, apart } = await fieldsApart(tx, workspaceId)
  const remade = await remadeIn(tx, workspaceId)
  const mine = new Map<number, FieldChange>()
  const goes = new Map<number, number>()
  const shared = new Map<number, FieldChange>()
  for (const [id, is] of own) {
    const mainId = idOf.get(is.key)
    const theirs = mainId === undefined ? undefined : main.get(mainId)
    const was = before.get(id) ?? theirs
    if (!was || !differ(was, is)) continue
    const to = mainId === undefined || apart.has(mainId) ? id : mainId
    mine.set(id, { was, is })
    goes.set(id, to)
    if (mainId === undefined || !theirs || !apart.has(mainId)) continue
    mine.set(mainId, { was: theirs, is })
    goes.set(mainId, to)
    if (!madeAgainApart({ was, is }) && !remade.has(is.key)) shared.set(mainId, { was: theirs, is })
  }
  if (mine.size === 0) return
  const after = new Map([...main, ...own])
  const how = convert ? { convert } : {}
  const plan = await Plan.of(tx, mine, after, { ...how, only: workspaceId })
  await refuseLost(tx, plan.recasts())
  await plan.each(async (row, recast) => {
    if ('why' in recast) return
    await tx.q
      .updateTable('property_value')
      .set({
        ...columnsOf(recast),
        property_type_id: goes.get(row.property_type_id) ?? row.property_type_id,
      } as Updateable<CoreTables['property_value']>)
      .where('id', '=', row.id)
      .execute()
  })
  if (shared.size > 0) await refuseLost(tx, await recastsBy(tx, shared, main, how))
}

/** The fields a workspace keeps otherwise than Main, or undefined where it has none. */
async function anyApart(db: Db, workspaceId: number) {
  const given = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('property_type as p', 'p.content_type_id', 'ct.node_id')
    .innerJoin('property_type as mp', 'mp.unique_id', 'p.origin_key')
    .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
    .innerJoin('data_type as md', 'md.node_id', 'mp.data_type_id')
    .select('p.id')
    .where('ct.workspace_id', '=', workspaceId)
    .where((eb) =>
      eb.or([
        eb('d.db_type', '!=', eb.ref('md.db_type')),
        eb('d.editor_alias', '!=', eb.ref('md.editor_alias')),
      ]),
    )
    .limit(1)
    .executeTakeFirst()
  if (!given) return undefined
  const found = await fieldsApart(db, workspaceId)
  return found.apart.size === 0 ? undefined : found
}

/** A value a workspace has that Main's field, which has another editor, can't hold; `message` is why. */
export class NotKeptInMain extends ValueNotKept {
  constructor(
    message: string,
    /** The field's name, or that of the one whose blocks hold it. */
    readonly field: string,
  ) {
    super(message)
  }
}

/** How Main keeps the fields a workspace has with another editor. */
export interface KeptInMain {
  /** Whether a field of Main's may hold what the workspace has another way. */
  touches(field: { id: number; editor: string }): boolean
  /** What the workspace has in it, as Main's editor keeps it. Throws `ValueNotKept` with why not. */
  value(
    field: { id: number; editor: string },
    value: unknown,
    at: Parameters<ConvertValue>[3],
  ): unknown
}

/** Story 1131: a workspace's values as Main keeps them, or undefined where both keep all alike. */
export async function keptInMain(
  db: Db,
  workspaceId: number,
  convert: ConvertValue = recastValue,
): Promise<KeptInMain | undefined> {
  const apart = (await anyApart(db, workspaceId))?.apart
  if (!apart) return undefined
  const back = [...apart.values()].map(({ was, is }) => ({
    was: is,
    is: { ...was, alias: is.alias },
  }))
  const inBlocks = await blockChanges(db, back)
  return {
    touches: ({ id, editor }) => apart.has(id) || (inBlocks !== undefined && holdsBlocks(editor)),
    value({ id, editor }, value, at) {
      const converted: typeof recastValue = (from, to, held) => convert(from, to, held, at)
      const field = apart.get(id)
      if (field) {
        const { storage } = field.is
        const stored = fromStorage(toStorage(value, storage), storage)
        const kept = converted(field.is, field.was, stored) ?? null
        fits(kept, field.was.storage)
        return kept === null ? null : toEditorValue(field.was.editor, kept)
      }
      if (!inBlocks) return value
      return recastBlocks(
        editor,
        value,
        (typeKey, alias) => {
          const found = inBlocks.of(typeKey, alias)
          return found && { from: found.was, to: found.is }
        },
        converted,
      )
    },
  }
}

/**
 * Main's rows as a workspace that has given some of their fields another editor reads them, or
 * undefined where it has given none. One that can't be converted reads empty there, with what it
 * is as `unread`.
 */
export async function readInWorkspace(
  db: Db,
  workspaceId: number,
  convert: typeof recastValue = recastValue,
): Promise<((row: Record<string, unknown>) => Record<string, unknown>) | undefined> {
  const found = await anyApart(db, workspaceId)
  if (!found) return undefined
  const { main, own, apart } = found
  const inBlocks = await blockChanges(db, [...apart.values()])
  return (row) => {
    const id = Number(row.property_type_id)
    const field = apart.get(id)
    const at = field?.was ?? main.get(id) ?? own.get(id)
    if (!at) return row
    const value = fromStorage(row[STORAGE_COLUMN[at.storage]], at.storage)
    if (value === null) return field ? { ...row, property_type_id: field.id } : row
    try {
      if (field) {
        const kept = convert(field.was, field.is, value)
        const next = columnsOf({ value: kept, storage: field.is.storage })
        return { ...row, ...next, property_type_id: field.id }
      }
      if (!inBlocks || !holdsBlocks(at.editor)) return row
      const next = recastBlocks(
        at.editor,
        value,
        (typeKey, alias) => {
          const found = inBlocks.of(typeKey, alias)
          return found && { from: found.was, to: found.is }
        },
        convert,
      )
      return next === value ? row : { ...row, ...columnsOf({ value: next, storage: at.storage }) }
    } catch {
      if (!field) return row
      const unread = toEditorValue(field.was.editor, value)
      return { ...row, ...NO_VALUE, property_type_id: field.id, unread }
    }
  }
}

/** A data type whose numbers or dates are kept as text, and what stops them being kept as they are. */
export interface KeptAsText {
  key: string
  name: string
  editor: string
  lost: FieldRecast['lost']
}

const fromText: ConvertValue = (from, to, value) => {
  const date = to.editor === 'Umbraco.DateTime' && value ? dateFromText(String(value)) : undefined
  if (date) return date.toISOString()
  return recastValue({ ...from, editor: 'Umbraco.Plain.String' }, to, value)
}

/**
 * Data types made in the back office before 0.117.0 kept a number, a yes or no, or a date as text,
 * so a template was given text: each is kept as one from a file is, with its workspaces' copies,
 * unless an item has a value that isn't one. Answers those left; `say` changes none, and answers all.
 */
export async function settleStorage(
  db: Db,
  { say = false }: { say?: boolean } = {},
): Promise<KeptAsText[]> {
  const rows = (
    await db.q
      .selectFrom('data_type as d')
      .innerJoin('node as n', 'n.id', 'd.node_id')
      .select(['d.node_id', 'd.origin_key', 'd.workspace_id', 'd.editor_alias', 'd.db_type'])
      .select(['n.unique_id', 'n.text'])
      .where('d.db_type', 'in', ['Ntext', 'Nvarchar'])
      .where('d.editor_alias', 'in', KEPT_AS_THEY_ARE)
      .orderBy('d.node_id')
      .execute()
  ).map((row) => ({ ...row, key: normaliseUuid(String(row.origin_key ?? row.unique_id)) }))
  const settle = async () => {
    const left: KeptAsText[] = []
    for (const key of new Set(rows.map((row) => row.key))) {
      const members = rows.filter((row) => row.key === key)
      const [first] = members
      if (!first) continue
      const editor = String(first.editor_alias)
      const ids = members.map((row) => Number(row.node_id))
      const types = await db.q
        .selectFrom('property_type as p')
        .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
        .select(['p.id', 'ct.workspace_id'])
        .where('p.data_type_id', 'in', ids)
        .execute()
      const changes = new Map<number, FieldChange>()
      for (const workspace of new Set(types.map((row) => row.workspace_id))) {
        const forms = await fieldForms(db, workspace === null ? undefined : Number(workspace))
        for (const { id } of types.filter((row) => row.workspace_id === workspace)) {
          const was = forms.get(Number(id))
          if (was) changes.set(Number(id), { was, is: { ...was, storage: storageTypeFor(editor) } })
        }
      }
      const after = new Map([...changes].map(([id, { is }]) => [id, is]))
      const plan = await Plan.of(db, changes, after, { convert: fromText, leaveBlocks: true })
      const lost = plan.recasts().flatMap((field) => field.lost)
      if (say || lost.length > 0) {
        left.push({ key, name: String(first.text ?? ''), editor, lost })
        continue
      }
      await plan.each(async (row, recast) => {
        if ('why' in recast || recast.value === null) return
        await db.q
          .updateTable('property_value')
          .set(columnsOf(recast) as Updateable<CoreTables['property_value']>)
          .where('id', '=', row.id)
          .execute()
      })
      await db.q
        .updateTable('data_type')
        .set({ db_type: storageTypeFor(editor) })
        .where('node_id', 'in', ids)
        .execute()
    }
    return left
  }
  // Nothing is saved meanwhile: a server of the release before may be serving.
  return say || rows.length === 0 ? settle() : holdingEveryItem(db, settle)
}

async function liveIds(db: Db, properties: readonly number[]): Promise<Set<number>> {
  const rows = await liveValues(db)
    .select('pv.id')
    .where('pv.property_type_id', 'in', [...properties])
    .execute()
  return new Set(rows.map((row) => Number(row.id)))
}

async function twinsSince(
  db: Db,
  properties: readonly number[],
  since: number | undefined,
): Promise<Map<string, number>> {
  if (since === undefined) return new Map()
  const rows = await db.q
    .selectFrom('property_value')
    .select([...KEY_COLUMNS, (eb) => eb.fn.max('id').as('last')])
    .where('property_type_id', 'in', [...properties])
    .where('schema_state_id', '>=', since)
    .groupBy([...KEY_COLUMNS])
    .execute()
  return new Map(rows.map((row) => [keyOf(row), Number(row.last)]))
}

/** What each workspace's pages hold now: the latest row of each value. */
async function newestInWorkspaces(db: Db, properties: readonly number[]): Promise<Set<number>> {
  const rows = await db.q
    .selectFrom('property_value')
    .select((eb) => eb.fn.max('id').as('last'))
    .where('property_type_id', 'in', [...properties])
    .where('workspace_id', 'is not', null)
    .groupBy([...KEY_COLUMNS])
    .execute()
  return new Set(rows.map((row) => Number(row.last)))
}

/** The values of these fields up to `last`; with `naming`, those whose text has one of the keys. */
async function* rowsOf(
  db: Db,
  properties: readonly number[],
  last: number,
  naming?: readonly string[],
): AsyncGenerator<ValueRow> {
  if (properties.length === 0) return
  for (let after = 0; ; ) {
    let query = db.q
      .selectFrom('property_value as pv')
      .innerJoin('node as n', 'n.id', 'pv.node_id')
      .leftJoin('language as l', 'l.id', 'pv.language_id')
      .selectAll('pv')
      .select(['n.unique_id as node_key', 'l.iso_code as culture'])
      .where('pv.property_type_id', 'in', [...properties])
      .where('pv.id', '>', after)
      .where('pv.id', '<=', last)
    if (naming)
      query = query.where((eb) =>
        eb.or(
          naming.flatMap((key) => [
            eb('pv.text_value', 'like', `%${key}%`),
            eb('pv.text_value', 'like', `%${key.toUpperCase()}%`),
          ]),
        ),
      )
    const rows = await query.orderBy('pv.id').limit(BATCH).execute()
    if (rows.length === 0) return
    after = Number(rows.at(-1)?.id)
    for (const row of rows)
      yield {
        ...row,
        id: Number(row.id),
        node_id: Number(row.node_id),
        property_type_id: Number(row.property_type_id),
        schema_state_id: Number(row.schema_state_id),
        node_key: String(row.node_key),
      }
  }
}

const holdsBlocks = (editor: string) =>
  BLOCK_EDITORS.has(editor) || editor === RICH_TEXT_EDITOR_ALIAS

/** The changed fields as block types have them, those built from another type that has one too. */
async function blockChanges(db: Db, changes: readonly FieldChange[]) {
  const own = changes.filter(({ is }) => is.live)
  if (own.length === 0) return undefined
  const types = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as n', 'n.id', 'ct.node_id')
    .select(['ct.node_id', 'ct.is_element', 'ct.origin_key', 'n.unique_id'])
    .execute()
  const keyById = new Map(
    types.map((row) => [
      Number(row.node_id),
      normaliseUuid(String(row.origin_key ?? row.unique_id)),
    ]),
  )
  const elements = new Set(
    types
      .filter((row) => row.is_element === (true as never) || Number(row.is_element) === 1)
      .map((row) => keyById.get(Number(row.node_id)) as string),
  )
  const links = await db.q
    .selectFrom('content_type_composition')
    .select(['parent_content_type_id', 'child_content_type_id'])
    .execute()
  const of = new Map<string, Map<string, FieldChange>>()
  for (const field of own) {
    const carriers = new Set([field.is.typeKey])
    for (const key of carriers)
      for (const link of links)
        if (keyById.get(Number(link.parent_content_type_id)) === key)
          carriers.add(keyById.get(Number(link.child_content_type_id)) as string)
    for (const key of carriers)
      if (elements.has(key)) of.set(key, (of.get(key) ?? new Map()).set(field.is.alias, field))
  }
  if (of.size === 0) return undefined
  return {
    typeKeys: [...of.keys()],
    of: (typeKey: string, alias: string) => of.get(typeKey)?.get(alias),
  }
}

/**
 * Whether a change makes a removed field again, stored another way: what the old one held stays as
 * it was stored, and a publish asks about it (story 922), so nothing is lost by it.
 */
export const madeAgainApart = ({ was, is }: FieldChange): boolean =>
  !was.live && was.storage !== is.storage

/** The fields these would lose something of, and that said in words. */
export async function lostOf(
  db: Db,
  recasts: readonly FieldRecast[],
): Promise<{ messages: string[]; fields: LostField[] }> {
  const messages: string[] = []
  const fields: LostField[] = []
  for (const field of recasts) {
    const { is, lost } = field
    const [first] = lost
    if (!first || madeAgainApart(field)) continue
    const whys = new Map(lost.map((one) => [one.nodeId, one.why]))
    const nodes = [...whys.keys()].sort((a, b) => a - b)
    const listed = await db.q
      .selectFrom('node')
      .select(['id', 'text'])
      .where('id', 'in', nodes.slice(0, LISTED))
      .orderBy('id')
      .execute()
    fields.push({
      field: is.name,
      type: is.typeName,
      count: nodes.length,
      items: listed.map((row) => ({
        name: String(row.text ?? ''),
        why: whys.get(Number(row.id)) as string,
      })),
    })
    const rows = listed.slice(0, NAMED)
    const more = nodes.length - rows.length
    const list = [
      ...rows.map((row) => `"${row.text ?? ''}"`),
      ...(more > 0 ? [`${more} more`] : []),
    ]
    const names =
      list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : String(list[0])
    messages.push(
      `"${is.name}" on "${is.typeName}" can’t be changed to this, because what’s in it would be lost. ${
        nodes.length > 1 ? `${names} have values` : `${names} has a value`
      } there that ${nodes.length > 1 ? 'don’t fit: one' : ''} ${first.why}. Change ${
        nodes.length > 1 ? 'them' : 'it'
      } first, or add a new field.`.replace(/ {2,}/g, ' '),
    )
  }
  return { messages, fields }
}

/** Refuses a change that would lose something, naming each field and the first items that hold it. */
async function refuseLost(
  db: Db,
  recasts: readonly FieldRecast[],
  remade: ReadonlySet<string> = new Set(),
): Promise<void> {
  const { messages, fields } = await lostOf(
    db,
    recasts.filter(({ is }) => !remade.has(is.key)),
  )
  if (messages.length > 0) throw new FieldsNotKept(messages.join(' '), fields)
}
