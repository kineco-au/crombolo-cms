/**
 * Story 832: how many of Main's items a change to its definitions takes something from, by kind,
 * and how many of those are live. Counted once for every change asked about: the items are read a
 * window of ids at a time, and the values holding blocks a few at a time. docs/schema-as-code.md,
 * "What a change costs".
 */
import { BLOCK_EDITORS, blockValueOf, everyBlock, normaliseUuid, ObjectTypes } from '@crombolo/core'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'
import { losingLanguages } from './language-setting.ts'

/** What a change takes away; `losing`, only a language's or an environment's own value. */
export type TakenAway =
  | { what: 'type'; type: string }
  | {
      what: 'property'
      type: string
      property: string
      losing?: 'languages' | 'environments' | undefined
    }
  | { what: 'data-type'; dataType: string }
  | { what: 'language'; language: string }

/** Items in the recycle bin count, and are never live. */
export interface AffectedItems {
  pages: number
  livePages: number
  media: number
  members: number
  libraryItems: number
  liveLibraryItems: number
}

const WINDOW = 10_000
const BLOCK_VALUES = 200
/** More things to look for than this, and every value holding blocks is read. */
const MOST_SOUGHT = 50

const KIND: Readonly<Record<string, 'pages' | 'media' | 'members' | 'libraryItems'>> = {
  [ObjectTypes.Document]: 'pages',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.Member]: 'members',
  [ObjectTypes.Element]: 'libraryItems',
}

/** What of one block type is taken by one change: the block itself, or values of its own. */
interface InBlock {
  ask: number
  aliases: ReadonlySet<string> | 'whole'
  losing: 'languages' | undefined
}

/** Each thing's changes, by the change's place in the list. */
type Asks<K> = Map<K, number[]>

const giveWay = () => new Promise<void>((resolve) => setImmediate(resolve))
const same = (a: unknown, b: string) => String(a ?? '').toLowerCase() === b.toLowerCase()
const add = <K, V>(map: Map<K, V[]>, key: K, value: V) => {
  const held = map.get(key)
  if (held) held.push(value)
  else map.set(key, [value])
}
const holds = (value: unknown) => value !== null && value !== undefined && value !== ''

/** The definitions Main has, as the count needs them. */
async function definitionsOf(db: Db) {
  const types = (
    await db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['ct.node_id', 'ct.alias', 'n.unique_id'])
      .where('ct.workspace_id', 'is', null)
      .execute()
  ).map((t) => ({
    id: Number(t.node_id),
    alias: String(t.alias),
    key: normaliseUuid(String(t.unique_id)),
  }))
  const properties = (
    await db.q
      .selectFrom('property_type as p')
      .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
      .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
      .select(['p.id', 'p.alias', 'p.content_type_id', 'p.retired_at', 'd.editor_alias'])
      .select('d.alias as data_type')
      .where('ct.workspace_id', 'is', null)
      .execute()
  ).map((p) => ({
    id: Number(p.id),
    alias: String(p.alias),
    typeId: Number(p.content_type_id),
    retired: p.retired_at !== null,
    editor: String(p.editor_alias),
    dataType: p.data_type,
  }))
  const dataTypes = (
    await db.q.selectFrom('data_type').select('alias').where('workspace_id', 'is', null).execute()
  ).map((d) => d.alias)
  const composedOf = new Map<number, number[]>()
  for (const row of await db.q.selectFrom('content_type_composition').selectAll().execute())
    add(composedOf, Number(row.parent_content_type_id), Number(row.child_content_type_id))
  const typesById = new Map(types.map((t) => [t.id, t]))
  /** The types with this one's properties: itself, and those composed of it at any depth. */
  const carrying = (typeId: number) => {
    const ids = new Set([typeId])
    for (const id of ids) for (const child of composedOf.get(id) ?? []) ids.add(child)
    return [...ids].flatMap((id) => typesById.get(id) ?? [])
  }
  return { types, properties, dataTypes, carrying }
}

/** Each change's items; undefined where Main has nothing by that name, so it cannot be counted. */
export async function countAffected(
  db: Db,
  asked: readonly TakenAway[],
): Promise<Array<AffectedItems | undefined>> {
  if (asked.length === 0) return []
  const { types, properties, dataTypes, carrying } = await definitionsOf(db)
  const languages = asked.some((a) => a.what === 'language')
    ? await db.q.selectFrom('language').select(['id', 'iso_code']).execute()
    : []

  const values: Asks<number> = new Map()
  const ownByEnvironment: Asks<number> = new Map()
  const ownByLanguage: Asks<number> = new Map()
  const ofType: Asks<number> = new Map()
  const inLanguage: Asks<number> = new Map()
  const inBlockLanguage: Asks<string> = new Map()
  const inBlocks = new Map<string, InBlock[]>()

  const counts = asked.map((one, ask): AffectedItems | undefined => {
    const inBlocksOf = (typeId: number, aliases: string[], losing?: 'languages') => {
      for (const { key } of carrying(typeId))
        add(inBlocks, key, { ask, aliases: new Set(aliases), losing })
    }
    if (one.what === 'language') {
      const language = languages.find((l) => same(l.iso_code, one.language))
      if (!language) return undefined
      add(inLanguage, Number(language.id), ask)
      add(inBlockLanguage, one.language.toLowerCase(), ask)
    } else if (one.what === 'data-type') {
      if (!dataTypes.some((alias) => same(alias, one.dataType))) return undefined
      for (const p of properties) {
        if (p.retired || !same(p.dataType, one.dataType)) continue
        add(values, p.id, ask)
        inBlocksOf(p.typeId, [p.alias])
      }
    } else {
      const type = types.find((t) => same(t.alias, one.type))
      if (!type) return undefined
      const own = properties.filter((p) => p.typeId === type.id)
      if (one.what === 'type') {
        add(ofType, type.id, ask)
        for (const p of own) add(values, p.id, ask)
        inBlocksOf(
          type.id,
          own.map((p) => p.alias),
        )
        add(inBlocks, type.key, { ask, aliases: 'whole', losing: undefined })
      } else {
        const property = own.find((p) => same(p.alias, one.property))
        if (!property) return undefined
        if (one.losing === 'environments') add(ownByEnvironment, property.id, ask)
        else if (one.losing === 'languages') {
          add(ownByLanguage, property.id, ask)
          inBlocksOf(type.id, [property.alias], 'languages')
        } else {
          add(values, property.id, ask)
          inBlocksOf(type.id, [property.alias])
        }
      }
    }
    return { pages: 0, livePages: 0, media: 0, members: 0, libraryItems: 0, liveLibraryItems: 0 }
  })
  if (counts.every((c) => c === undefined)) return counts

  const yes = db.dialect.boolValue(true) as boolean
  const editors = new Map(
    properties.filter((p) => BLOCK_EDITORS.has(p.editor)).map((p) => [p.id, p.editor]),
  )
  const sought = [...inBlocks.keys(), ...inBlockLanguage.keys()]
  const last = Number(
    (
      await db.q
        .selectFrom('node')
        .select((eb) => eb.fn.max('id').as('id'))
        .executeTakeFirst()
    )?.id ?? 0,
  )

  for (let from = 0; from <= last; from += WINDOW) {
    const to = from + WINDOW
    /** Each item found, and the changes that take something from it. */
    const found = new Map<number, Set<number>>()
    const hit = (nodeId: unknown, asks: readonly number[] | undefined) => {
      if (!asks) return
      const id = Number(nodeId)
      const held = found.get(id) ?? new Set<number>()
      for (const ask of asks) held.add(ask)
      found.set(id, held)
    }
    /** Main's current values of these items; those that hold something. */
    const current = () =>
      db.q
        .selectFrom('property_value as pv')
        .where('pv.node_id', '>=', from)
        .where('pv.node_id', '<', to)
        .where('pv.is_current', '=', yes)
        .where('pv.workspace_id', 'is', null)
        .where((eb) =>
          eb.or([
            eb('pv.int_value', 'is not', null),
            eb('pv.decimal_value', 'is not', null),
            eb('pv.date_value', 'is not', null),
            eb('pv.varchar_value', '<>', ''),
            eb('pv.text_value', '<>', ''),
          ]),
        )

    for (const [asks, own] of [
      [values, false],
      [ownByEnvironment, true],
    ] as const)
      if (asks.size > 0)
        for (const row of await current()
          .select(['pv.node_id', 'pv.property_type_id'])
          .distinct()
          .where('pv.property_type_id', 'in', [...asks.keys()])
          .$if(own, (q) => q.where('pv.environment', 'is not', null))
          .execute())
          hit(row.node_id, asks.get(Number(row.property_type_id)))
    if (ownByLanguage.size > 0)
      for (const row of await losingLanguages(db, [...ownByLanguage.keys()])
        .where('node_id', '>=', from)
        .where('node_id', '<', to)
        .execute())
        hit(row.node_id, ownByLanguage.get(Number(row.property_type_id)))
    if (ofType.size > 0)
      for (const row of await db.q
        .selectFrom('content')
        .select(['node_id', 'content_type_id'])
        .where('node_id', '>=', from)
        .where('node_id', '<', to)
        .where('content_type_id', 'in', [...ofType.keys()])
        .execute())
        hit(row.node_id, ofType.get(Number(row.content_type_id)))
    if (inLanguage.size > 0) {
      const ids = [...inLanguage.keys()]
      for (const row of await current()
        .select(['pv.node_id', 'pv.language_id'])
        .distinct()
        .where('pv.language_id', 'in', ids)
        .execute())
        hit(row.node_id, inLanguage.get(Number(row.language_id)))
      for (const row of await db.q
        .selectFrom('document_culture_variation')
        .select(['node_id', 'language_id'])
        .where('node_id', '>=', from)
        .where('node_id', '<', to)
        .where('language_id', 'in', ids)
        .execute())
        hit(row.node_id, inLanguage.get(Number(row.language_id)))
    }
    if (sought.length > 0 && editors.size > 0) {
      const rows = await current()
        .select('pv.id')
        .where('pv.property_type_id', 'in', [...editors.keys()])
        .where('pv.text_value', 'is not', null)
        .$if(sought.length <= MOST_SOUGHT, (q) =>
          q.where((eb) =>
            eb.or(
              sought.map((s) => eb(eb.fn<string>('lower', ['pv.text_value']), 'like', `%${s}%`)),
            ),
          ),
        )
        .execute()
      for (let i = 0; i < rows.length; i += BLOCK_VALUES) {
        for (const row of await db.q
          .selectFrom('property_value')
          .select(['node_id', 'property_type_id', 'text_value'])
          .where(
            'id',
            'in',
            rows.slice(i, i + BLOCK_VALUES).map((r) => Number(r.id)),
          )
          .execute())
          hit(
            row.node_id,
            takenInBlocks(
              editors.get(Number(row.property_type_id)) as string,
              row.text_value,
              inBlocks,
              inBlockLanguage,
            ),
          )
        await giveWay()
      }
    }
    if (found.size === 0) continue

    for (const row of await db.q
      .selectFrom('node as n')
      .leftJoin('document as d', 'd.node_id', 'n.id')
      .select(['n.id', 'n.node_object_type', 'n.trashed', 'd.published'])
      .where('n.id', '>=', from)
      .where('n.id', '<', to)
      .where('n.node_object_type', 'in', Object.keys(KIND))
      .execute()) {
      const kind = KIND[normaliseUuid(String(row.node_object_type))]
      if (!kind) continue
      const live = !fromDbBool(row.trashed) && row.published !== null && fromDbBool(row.published)
      for (const ask of found.get(Number(row.id)) ?? []) {
        const count = counts[ask]
        if (!count) continue
        count[kind]++
        if (live && kind === 'pages') count.livePages++
        if (live && kind === 'libraryItems') count.liveLibraryItems++
      }
    }
    await giveWay()
  }
  return counts
}

/** The changes that take something from the blocks of one stored value. */
function takenInBlocks(
  editor: string,
  text: string | null,
  inBlocks: ReadonlyMap<string, readonly InBlock[]>,
  inBlockLanguage: ReadonlyMap<string, readonly number[]>,
): number[] {
  const taken = new Set<number>()
  for (const block of everyBlock(blockValueOf(editor, text)))
    for (const data of [block.content, block.settings]) {
      if (!data) continue
      const own = (data.values ?? []).filter((v) => holds(v.value))
      for (const v of own)
        if (v.culture)
          for (const ask of inBlockLanguage.get(v.culture.toLowerCase()) ?? []) taken.add(ask)
      for (const { ask, aliases, losing } of inBlocks.get(
        normaliseUuid(String(data.contentTypeKey)),
      ) ?? []) {
        if (taken.has(ask)) continue
        const theirs =
          aliases === 'whole' ? own : own.filter((v) => [...aliases].some((a) => same(v.alias, a)))
        if (aliases === 'whole' || (losing ? differs(theirs) : theirs.length > 0)) taken.add(ask)
      }
    }
  return [...taken]
}

/** Whether a block's values of one property differ between languages, as only one is kept. */
function differs(
  values: ReadonlyArray<{ value: unknown; culture?: string | null; segment?: string | null }>,
): boolean {
  const bySegment = new Map<string, string>()
  for (const { value, culture, segment } of values) {
    if (!culture) continue
    const text = JSON.stringify(value)
    const other = bySegment.get(segment ?? '')
    if (other !== undefined && other !== text) return true
    bySegment.set(segment ?? '', text)
  }
  return false
}
