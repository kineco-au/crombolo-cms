/**
 * Story 940: what is stored that does not agree with itself. `storedDamage` reads a site a slice of
 * nodes at a time, on no transaction, and looks again at whatever it found, so that what somebody
 * saves meanwhile is not taken for damage. docs/diagnostics.md, "Checking the content".
 */
import {
  areasGone,
  BLOCK_EDITORS,
  BLOCK_GRID_EDITOR_ALIAS,
  type BlockFieldOf,
  FILE_VALUE_EDITORS,
  fileAddress,
  keyFromReference,
  normaliseUuid,
  ObjectTypes,
  SystemNodes,
  withAreasSettled,
} from '@crombolo/core'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'
import { grouped, inChunks } from '../read-ahead.ts'
import {
  checkTreeInvariants,
  loadTreeSnapshot,
  nodeSlices,
  nodesByIds,
  type SliceNode,
  type TreeRule,
} from '../tree-invariants.ts'
import { waitingInBin } from './binned-types.ts'
import { propertyAliasOf } from './content-types.ts'
import {
  atOnePlace,
  numberedAfresh,
  type OrderedPlace,
  placesSharedBy,
  placesSharedInWorkspaces,
  type SharedPlace,
  type Standing,
  sharedPlaceSaid,
  standingAt,
} from './shared-places.ts'
import { filesOfNoWorkspace } from './workspace-files.ts'
import { markedByWorkspace } from './workspace-lost-places.ts'

/** Each kind of damage `content check` tells apart, blocks aside. */
export const DAMAGE_KINDS = [
  'parent-gone',
  'wrong-place',
  'in-no-list',
  'same-place',
  'version-gone',
  'field-key',
  'type-gone',
  'area-gone',
  'reference-gone',
  'sign-in-page-gone',
  'file-gone',
  'workspace-change-gone',
] as const
export type DamageKind = (typeof DAMAGE_KINDS)[number]

/** The repairs there are: each puts right the kind that has one right answer. */
export const REPAIRS = ['place', 'recycle-bin', 'order'] as const
export type Repair = (typeof REPAIRS)[number]

export const isRepair = (name: string): name is Repair =>
  (REPAIRS as readonly string[]).includes(name)

export type DamagedType =
  | 'page'
  | 'media'
  | 'library-item'
  | 'library-folder'
  | 'type'
  | 'workspace'

export interface StoredDamage {
  kind: DamageKind
  item: { type: DamagedType; key: string; name: string }
  /** The language it is in, where it is in one. */
  culture: string | null
  /** The workspace it is in, where it isn't in Main. */
  workspace: { key: string; name: string } | null
  problem: string
  todo: string
  repair: Repair | null
  /** With `same-place`: the items at one place, which the problem names. */
  sharing?: StoredDamage['item'][]
}

export interface DamageOptions {
  /** Whether the store has the file a media address names; files are not looked at without it. */
  holdsFile?(address: string): Promise<boolean>
  /** Members are another site's, so one picked here is not here to be found. */
  membersElsewhere?: boolean
}

const PLACED_TYPES = [
  ObjectTypes.Document,
  ObjectTypes.Media,
  ObjectTypes.Element,
  ObjectTypes.ElementContainer,
  ObjectTypes.WorkspaceDocument,
  ObjectTypes.WorkspaceMedia,
  ObjectTypes.WorkspaceElement,
] as const

const TYPE_OF: Readonly<Record<string, DamagedType>> = {
  [ObjectTypes.Document]: 'page',
  [ObjectTypes.WorkspaceDocument]: 'page',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.WorkspaceMedia]: 'media',
  [ObjectTypes.Element]: 'library-item',
  [ObjectTypes.WorkspaceElement]: 'library-item',
  [ObjectTypes.ElementContainer]: 'library-folder',
}

/** What each item is called where a sentence names it. */
export const DAMAGED_WORDS: Readonly<Record<DamagedType, string>> = {
  page: 'Page',
  media: 'Media item',
  'library-item': 'Library item',
  'library-folder': 'Library folder',
  type: 'Type',
  workspace: 'Workspace',
}

const FILES_AT_ONCE = 16
const giveWay = () => new Promise<void>((resolve) => setImmediate(resolve))
const both = (n: number, one: string, many: string) => (n === 1 ? one : `${n} ${many}`)

interface Found extends Omit<StoredDamage, 'item' | 'workspace'> {
  nodeId: number
  /** Where the node is gone, or is no item. */
  item?: StoredDamage['item']
  workspaceId?: number
}

const found = (
  nodeId: number,
  kind: DamageKind,
  problem: string,
  todo: string,
  more: Partial<Found> = {},
): Found => ({ nodeId, kind, problem, todo, culture: null, repair: null, ...more })

interface Property {
  id: number
  alias: string
  live: boolean
  storage: string
  editorAlias: string
  config: Record<string, unknown>
}

/** The site's types, read once: they are few beside its items. */
interface Types {
  /** The properties a type offers, its compositions' included, by alias. */
  offered(typeId: number): ReadonlyMap<string, Property[]>
  property(id: number): Property | undefined
  /** Whether a type of this key is there, in Main or a workspace. */
  has(key: string): boolean
  /** A field of Main's type of this key. */
  fieldOf: BlockFieldOf
}

async function readTypes(db: Db): Promise<Types> {
  const [types, properties, compositions] = await Promise.all([
    db.q
      .selectFrom('content_type as ct')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['n.id', 'n.unique_id', 'ct.origin_key'])
      .execute(),
    db.q
      .selectFrom('property_type as p')
      .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
      .select(['p.id', 'p.alias', 'p.content_type_id', 'p.retired_at', 'd.db_type'])
      .select(['d.editor_alias', 'd.config'])
      .execute(),
    db.q
      .selectFrom('content_type_composition')
      .select(['child_content_type_id as child', 'parent_content_type_id as parent'])
      .execute(),
  ])
  const keys = new Set(
    types.flatMap((row) =>
      [row.unique_id, row.origin_key].flatMap((key) => (key ? [normaliseUuid(String(key))] : [])),
    ),
  )
  const all = properties.map((row) => ({
    id: Number(row.id),
    typeId: Number(row.content_type_id),
    alias: row.retired_at === null ? String(row.alias) : propertyAliasOf(row),
    live: row.retired_at === null,
    storage: String(row.db_type),
    editorAlias: String(row.editor_alias),
    config: row.editor_alias === BLOCK_GRID_EDITOR_ALIAS ? recordOf(parsed(row.config)) : {},
  }))
  const idOf = new Map(types.map((row) => [normaliseUuid(String(row.unique_id)), Number(row.id)]))
  const byId = new Map(all.map((p) => [p.id, p]))
  const own = grouped(all, (p) => p.typeId)
  const above = grouped(compositions, (row) => Number(row.child))
  const offers = new Map<number, ReadonlyMap<string, Property[]>>()
  const out: Types = {
    has: (key) => keys.has(key),
    property: (id) => byId.get(id),
    fieldOf(typeKey, alias) {
      const id = idOf.get(typeKey.toLowerCase())
      return id === undefined ? undefined : out.offered(id).get(alias)?.[0]
    },
    offered(typeId) {
      const held = offers.get(typeId)
      if (held) return held
      const seen = new Set<number>()
      const live: Property[] = []
      const visit = (id: number) => {
        if (seen.has(id)) return
        seen.add(id)
        live.push(...(own.get(id) ?? []).filter((p) => p.live))
        for (const { parent } of above.get(id) ?? []) visit(Number(parent))
      }
      visit(typeId)
      const offer = grouped(live, (p) => p.alias)
      offers.set(typeId, offer)
      return offer
    },
  }
  return out
}

const MOVE = 'Move it to where it belongs.'
const FROM_BACKUP = 'Restore it from a backup, or delete it.'

type Said = Pick<Found, 'kind' | 'problem' | 'todo' | 'repair'>

const WRONG_PLACE: Said = {
  kind: 'wrong-place',
  problem: 'Its place in the tree isn’t below what it is under.',
  todo: '`crombolo content check --repair place` puts it right.',
  repair: 'place',
}

const PLACES: Partial<Record<TreeRule, Said>> = {
  orphan: {
    kind: 'parent-gone',
    problem: 'What it was under is gone, so no list shows it.',
    todo: MOVE,
    repair: null,
  },
  'wrong-parent': {
    kind: 'in-no-list',
    problem: 'It is under something that can’t hold it, so no list shows it.',
    todo: MOVE,
    repair: null,
  },
  path: WRONG_PLACE,
  level: WRONG_PLACE,
  'published-trashed': {
    kind: 'version-gone',
    problem: 'It is in the recycle bin, and marked as published.',
    todo: 'Restore it, which makes it a draft, or delete it for good.',
    repair: null,
  },
  'content-row': {
    kind: 'version-gone',
    problem: 'It has a place in the tree and no content.',
    todo: FROM_BACKUP,
    repair: null,
  },
  'current-version': {
    kind: 'version-gone',
    problem: 'It doesn’t have one draft, so it may not open.',
    todo: 'Go back to one of its earlier versions, or restore it from a backup.',
    repair: null,
  },
  'published-version': {
    kind: 'version-gone',
    problem: 'It is marked as published, and has no published version to show.',
    todo: 'Publish it again.',
    repair: null,
  },
}

type Check = (db: Db, slice: readonly SliceNode[], types: Types) => Promise<Found[]>

/** The ids in a slice of these kinds. Told apart here, so that each read goes by the ids alone. */
const idsOf = (slice: readonly SliceNode[], ...objectTypes: string[]) =>
  slice.flatMap(({ id, objectType }) => (objectTypes.includes(objectType) ? [id] : []))

/** Where an item sits, whether its marks say so, and whether what is served of it is there. */
const placed: Check = async (db, slice) => {
  const ids = idsOf(slice, ...PLACED_TYPES)
  if (ids.length === 0) return []
  const snapshot = await loadTreeSnapshot(db, PLACED_TYPES, ids)
  const out = new Map<string, Found>()
  const marks: number[] = []
  for (const { nodeId, rule } of checkTreeInvariants(snapshot, PLACED_TYPES, new Set(ids))) {
    if (rule === 'trashed') marks.push(nodeId)
    const said = PLACES[rule]
    if (said) out.set(`${nodeId}|${said.problem}`, { nodeId, culture: null, ...said })
  }
  for (const each of await wrongMarks(db, marks))
    out.set(`${each.nodeId}|marks`, {
      nodeId: each.nodeId,
      culture: null,
      kind: 'in-no-list',
      problem: each.inBin
        ? 'It is in the recycle bin and isn’t marked as deleted, so no list shows it.'
        : 'It is marked as deleted and isn’t in the recycle bin, so no list shows it.',
      todo: each.served
        ? 'It or something below it is marked as published, so it isn’t repaired here. Move it to where it belongs, and publish it again.'
        : '`crombolo content check --repair recycle-bin` puts it right.',
      repair: each.served ? null : 'recycle-bin',
    })
  return [...out.values()]
}

interface WrongMark {
  nodeId: number
  inBin: boolean
  /** It, or something below it, is marked as published. */
  served: boolean
}

const isBin = (id: number) => id < -1

/** Of these, those whose mark isn't what the way up from them says, each with which it should be. */
async function wrongMarks(db: Db, ids: readonly number[]): Promise<WrongMark[]> {
  const out: WrongMark[] = []
  for (const id of ids) {
    const above = await wayUp(db, id)
    if (!above) continue
    const inBin = above.some(({ id: each }) => isBin(each))
    if (above[0]?.trashed === inBin || (await markedByWorkspace(db, id))) continue
    let served = false
    for (const some of inChunks([id, ...(await below(db, id)).map((row) => row.id)])) {
      const row = await db.q
        .selectFrom('document')
        .select('node_id')
        .where('node_id', 'in', some)
        .where('published', '=', db.dialect.boolValue(true) as boolean)
        .limit(1)
        .executeTakeFirst()
      served ||= row !== undefined
    }
    out.push({ nodeId: id, inBin, served })
  }
  return out
}

interface Placed {
  id: number
  parentId: number
  path: string
  level: number
  trashed: boolean
}

const PLACE_COLUMNS = ['id', 'parent_id', 'path', 'level', 'trashed'] as const
const toPlaced = (row: Record<(typeof PLACE_COLUMNS)[number], unknown>): Placed => ({
  id: Number(row.id),
  parentId: Number(row.parent_id),
  path: String(row.path),
  level: Number(row.level),
  trashed: fromDbBool(row.trashed),
})

/** A node, then each it is under, to the top; undefined where one is gone or they go round. */
async function wayUp(db: Db, id: number): Promise<Placed[] | undefined> {
  const out: Placed[] = []
  const seen = new Set<number>()
  for (let at = id; ; ) {
    if (seen.has(at)) return undefined
    seen.add(at)
    const row = await db.q
      .selectFrom('node')
      .select(PLACE_COLUMNS)
      .where('id', '=', at)
      .executeTakeFirst()
    if (!row) return undefined
    out.push(toPlaced(row))
    if (at < 0) return out
    at = Number(row.parent_id)
  }
}

/** Everything under a node by what each is under, not by its path, each after its parent. */
async function below(db: Db, id: number): Promise<Placed[]> {
  const out: Placed[] = []
  const seen = new Set([id])
  let level = [id]
  while (level.length > 0) {
    const next: number[] = []
    for (const some of inChunks(level))
      for (const row of await db.q
        .selectFrom('node')
        .select(PLACE_COLUMNS)
        .where('parent_id', 'in', some)
        .orderBy('id')
        .execute()) {
        const node = toPlaced(row)
        if (seen.has(node.id)) continue
        seen.add(node.id)
        out.push(node)
        next.push(node.id)
      }
    level = next
  }
  return out
}

/** Languages said to be live whose published version is not there, or whose item isn't live. */
const languages: Check = async (db, slice) => {
  const ids = idsOf(slice, ObjectTypes.Document, ObjectTypes.Element)
  if (ids.length === 0) return []
  const rows = await db.q
    .selectFrom('document_culture_variation as v')
    .innerJoin('node as n', 'n.id', 'v.node_id')
    .innerJoin('document as d', 'd.node_id', 'n.id')
    .innerJoin('language as l', 'l.id', 'v.language_id')
    .leftJoin('content_version as cv', (join) =>
      join.onRef('cv.id', '=', 'v.published_event_id').onRef('cv.node_id', '=', 'v.node_id'),
    )
    .select(['n.id', 'l.iso_code', 'd.published', 'v.published_event_id', 'cv.id as event'])
    .where('v.published', '=', db.dialect.boolValue(true) as boolean)
    .where('n.id', 'in', ids)
    .execute()
  return rows.flatMap((row) => {
    const culture = String(row.iso_code)
    if (!fromDbBool(row.published))
      return found(
        Number(row.id),
        'version-gone',
        'It is marked as published in this language, and isn’t published.',
        'Publish it in this language, or unpublish it there.',
        { culture },
      )
    return row.published_event_id !== null && row.event === null
      ? found(
          Number(row.id),
          'version-gone',
          'It is marked as published in this language, and has no published version to show.',
          'Publish it in this language again.',
          { culture },
        )
      : []
  })
}

/** The same field stored under a key its item's type no longer has for it, and none under the one it has. */
const fields: Check = async (db, slice, types) => {
  const rows = await db.q
    .selectFrom('property_value as v')
    .innerJoin('node as n', 'n.id', 'v.node_id')
    .innerJoin('content as c', 'c.node_id', 'n.id')
    .select(['n.id', 'c.content_type_id', 'v.property_type_id'])
    .distinct()
    .where('v.is_current', '=', db.dialect.boolValue(true) as boolean)
    .where('v.workspace_id', 'is', null)
    .where(
      'n.id',
      'in',
      slice.map(({ id }) => id),
    )
    .execute()
  const out: Found[] = []
  for (const [id, held] of grouped(rows, (row) => Number(row.id))) {
    const has = new Set(held.map((row) => Number(row.property_type_id)))
    for (const row of held) {
      const property = types.property(Number(row.property_type_id))
      const now = property && types.offered(Number(row.content_type_id)).get(property.alias)
      if (!property || !now || now.some((p) => has.has(p.id) || p.storage !== property.storage))
        continue
      out.push(
        found(
          id,
          'field-key',
          `What was written in the field “${property.alias}” is kept under a key its type no longer has for it, so the field looks empty.`,
          `Give the field in the type’s file its earlier key again, or fill “${property.alias}” in and save.`,
        ),
      )
    }
  }
  return out
}

const NAMING_KEYS: ReadonlySet<string> = new Set([
  'Umbraco.ContentPicker',
  'Umbraco.DocumentPicker.Multiple',
  'Umbraco.MultiNodeTreePicker',
  'Umbraco.ElementPicker',
])
const NAMING_MEMBERS: ReadonlySet<string> = new Set([
  'Umbraco.MemberPicker',
  'Umbraco.MemberPicker.Multiple',
])
/** What each stores of a pick is an object, with the key of what it names under one of these. */
const NAMING_BY: Readonly<Record<string, readonly string[]>> = {
  'Umbraco.MediaPicker3': ['mediaKey'],
  'Umbraco.MediaPicker.Single': ['mediaKey'],
  'Umbraco.MultiUrlPicker': ['unique', 'udi'],
  'Umbraco.UrlPicker.Single': ['unique', 'udi'],
}
const NAMING_EDITORS = [
  ...NAMING_KEYS,
  ...NAMING_MEMBERS,
  ...Object.keys(NAMING_BY),
  ...BLOCK_EDITORS,
]
const IN_MARKUP =
  /(?:(?:\{|%7B)localLink:(?:umb:\/\/[a-z-]+\/)?|data-udi\s*=\s*["']umb:\/\/[a-z-]+\/)([0-9a-f-]{32,36})/gi

const parsed = (value: unknown): unknown => {
  if (typeof value !== 'string' || !/^\s*[[{"]/.test(value)) return value
  try {
    return JSON.parse(value)
  } catch {
    return value
  }
}
const recordOf = (value: unknown): Record<string, unknown> =>
  typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
const listOf = (value: unknown): unknown[] =>
  Array.isArray(value) ? value : value === null || value === undefined ? [] : [value]

export interface NamedInValue {
  /** The keys of the items a value names. */
  items: Set<string>
  /** The keys of the types its blocks are made of. */
  types: Set<string>
}

/** What a stored value of an editor names, its blocks' own fields included. Pure. */
export function namedInValue(
  editor: string,
  stored: unknown,
  options: Pick<DamageOptions, 'membersElsewhere'> = {},
  into: NamedInValue = { items: new Set(), types: new Set() },
): NamedInValue {
  const value = parsed(stored)
  const name = (key: unknown) => {
    const read = keyFromReference(typeof key === 'string' ? key.trim() : key)
    if (read) into.items.add(read)
  }
  if (NAMING_KEYS.has(editor) || (NAMING_MEMBERS.has(editor) && !options.membersElsewhere)) {
    for (const each of listOf(value))
      if (typeof each === 'string') for (const one of each.split(',')) name(one)
      else name(recordOf(each).unique)
  } else if (NAMING_BY[editor]) {
    for (const each of listOf(value)) for (const by of NAMING_BY[editor]) name(recordOf(each)[by])
  } else if (BLOCK_EDITORS.has(editor)) {
    const held = recordOf(value)
    const markup = typeof value === 'string' ? value : held.markup
    if (editor === 'Umbraco.RichText' && typeof markup === 'string')
      for (const match of markup.matchAll(IN_MARKUP)) name(match[1])
    const blocks = recordOf(parsed(held.markup === undefined ? held : held.blocks))
    for (const block of [...listOf(blocks.contentData), ...listOf(blocks.settingsData)]) {
      const { contentTypeKey, values } = recordOf(block)
      const type = keyFromReference(contentTypeKey)
      if (type) into.types.add(type)
      for (const each of listOf(values)) {
        const { editorAlias, value: own } = recordOf(each)
        if (typeof editorAlias === 'string') namedInValue(editorAlias, own, options, into)
      }
    }
  }
  return into
}

/** How many blocks are in areas, of any grid in a value, that its grid has not. */
function blocksLost(
  row: { property: number; editor_alias: string; text_value: unknown; varchar_value: unknown },
  types: Types,
): number {
  const editor = String(row.editor_alias)
  const { config } = types.property(Number(row.property)) ?? {}
  const value = row.text_value ?? row.varchar_value
  if (!config || !BLOCK_EDITORS.has(editor) || !/areas/.test(String(value))) return 0
  const settled = withAreasSettled(editor, value, config, types.fieldOf)
  return areasGone(editor, settled, config, types.fieldOf).reduce((n, { blocks }) => n + blocks, 0)
}

/** What the drafts' own fields name that is nowhere: items picked and linked to, and blocks' types and areas. */
const references =
  (options: DamageOptions): Check =>
  async (db, slice, types) => {
    const ids = slice.flatMap(({ id, trashed }) => (trashed ? [] : [id]))
    if (ids.length === 0) return []
    const rows = await db.q
      .selectFrom('property_value as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
      .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
      .leftJoin('language as l', 'l.id', 'v.language_id')
      .select(['n.id', 'p.id as property', 'p.alias', 'd.editor_alias', 'l.iso_code'])
      .select(['v.varchar_value', 'v.text_value'])
      .where('v.is_current', '=', db.dialect.boolValue(true) as boolean)
      .where('v.workspace_id', 'is', null)
      .where('p.retired_at', 'is', null)
      .where('d.editor_alias', 'in', NAMING_EDITORS)
      .where('n.id', 'in', ids)
      .orderBy('v.id')
      .execute()
    const named = rows.map((row) => ({
      row,
      ...namedInValue(String(row.editor_alias), row.text_value ?? row.varchar_value, options),
    }))
    const there = new Set<string>()
    for (const some of inChunks(new Set(named.flatMap(({ items }) => [...items]))))
      for (const row of await db.q
        .selectFrom('node')
        .select('unique_id')
        .where('unique_id', 'in', some)
        .execute())
        there.add(normaliseUuid(String(row.unique_id)))
    return named.flatMap(({ row, items, types: blocks }) => {
      const culture = row.iso_code === null ? null : String(row.iso_code)
      const say = (kind: DamageKind, problem: string, todo: string) =>
        found(Number(row.id), kind, problem, todo, { culture })
      return [
        ...[...items]
          .filter((key) => !there.has(key))
          .map((key) =>
            say(
              'reference-gone',
              `The field “${row.alias}” names something that is gone (${key}).`,
              'Choose something else there, or take it out.',
            ),
          ),
        ...[...blocks]
          .filter((key) => !types.has(key))
          .map((key) =>
            say(
              'type-gone',
              `The field “${row.alias}” has a block of a type that is gone (${key}).`,
              'Bring the type back, or take the block out.',
            ),
          ),
        ...[blocksLost(row, types)]
          .filter((n) => n > 0)
          .map((blocks) =>
            say(
              'area-gone',
              `The field “${row.alias}” has ${both(blocks, 'a block', 'blocks')} in areas its grid no longer has.`,
              'Give the area in the grid’s file its earlier key again, or go back to an earlier version of the grid. Until then the editor leaves them where they are.',
            ),
          ),
      ]
    })
  }

/** The files Main's media has now, in each language, that the store hasn't. */
const files =
  (holds: NonNullable<DamageOptions['holdsFile']>): Check =>
  async (db, slice) => {
    const ids = idsOf(slice, ObjectTypes.Media)
    if (ids.length === 0) return []
    const rows = await db.q
      .selectFrom('property_value as v')
      .innerJoin('node as n', 'n.id', 'v.node_id')
      .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
      .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
      .leftJoin('language as l', 'l.id', 'v.language_id')
      .select(['n.id', 'l.iso_code', 'v.varchar_value', 'v.text_value'])
      .where('v.is_current', '=', db.dialect.boolValue(true) as boolean)
      .where('v.workspace_id', 'is', null)
      .where('p.retired_at', 'is', null)
      .where('d.editor_alias', 'in', [...FILE_VALUE_EDITORS])
      .where('n.id', 'in', ids)
      .orderBy('v.id')
      .execute()
    const out: Found[] = []
    for (const some of inChunks(rows, FILES_AT_ONCE))
      out.push(
        ...(
          await Promise.all(
            some.map(async (row) => {
              const address = fileAddress(row.varchar_value ?? row.text_value)
              // An address elsewhere is no file of the store's.
              if (!address?.startsWith('/media/') || (await holds(address))) return []
              return found(
                Number(row.id),
                'file-gone',
                `Its file isn’t in the store: ${address}`,
                'Upload the file again, or put it back from a backup.',
                { culture: row.iso_code === null ? null : String(row.iso_code) },
              )
            }),
          )
        ).flat(),
      )
    return out
  }

/** Types deleted and still used, and fields two keys stand for: one read each, as types are few. */
async function typeDamage(db: Db, types: Types): Promise<Found[]> {
  const out: Found[] = []
  const typeItem = (key: unknown, name: unknown): StoredDamage['item'] => ({
    type: 'type',
    key: normaliseUuid(String(key)),
    name: String(name ?? ''),
  })
  const held = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as t', 't.id', 'ct.node_id')
    .innerJoin('content as c', 'c.content_type_id', 'ct.node_id')
    .innerJoin('node as n', 'n.id', 'c.node_id')
    .select(['t.id', 't.unique_id', 't.text', 'n.path', 'n.trashed'])
    .where('ct.retired_at', 'is not', null)
    .where('ct.workspace_id', 'is', null)
    .execute()
  // One in the recycle bin waits there for its type (story 1026).
  const waits = held.length > 0 ? await waitingInBin(db) : () => true
  const used = [
    ...Map.groupBy(
      held.filter((row) => !waits({ path: String(row.path), trashed: row.trashed })),
      (row) => row.id,
    ).values(),
  ].flatMap((rows) => (rows[0] ? [{ ...rows[0], items: rows.length }] : []))
  for (const row of used)
    out.push(
      found(
        Number(row.id),
        'type-gone',
        `It is deleted, and ${both(Number(row.items), 'an item is', 'items are')} made of it.`,
        'Bring the type back, or delete what is made of it.',
        { item: typeItem(row.unique_id, row.text) },
      ),
    )
  const composed = await db.q
    .selectFrom('content_type_composition as cc')
    .innerJoin('content_type as ct', 'ct.node_id', 'cc.child_content_type_id')
    .innerJoin('node as t', 't.id', 'ct.node_id')
    .leftJoin('content_type as parent', 'parent.node_id', 'cc.parent_content_type_id')
    .leftJoin('node as pn', 'pn.id', 'cc.parent_content_type_id')
    .select(['t.id', 't.unique_id', 't.text', 'pn.text as parent'])
    .where('ct.retired_at', 'is', null)
    .where('ct.workspace_id', 'is', null)
    .where((eb) =>
      eb.or([eb('parent.node_id', 'is', null), eb('parent.retired_at', 'is not', null)]),
    )
    .execute()
  for (const row of composed)
    out.push(
      found(
        Number(row.id),
        'type-gone',
        `It is composed of ${row.parent ? `“${row.parent}”` : 'a type'}, which is deleted.`,
        'Bring that type back, or take it out of this one’s compositions.',
        { item: typeItem(row.unique_id, row.text) },
      ),
    )
  const live = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as t', 't.id', 'ct.node_id')
    .select(['t.id', 't.unique_id', 't.text'])
    .where('ct.retired_at', 'is', null)
    .where('ct.workspace_id', 'is', null)
    .execute()
  for (const row of live)
    for (const [alias, properties] of types.offered(Number(row.id)))
      if (properties.length > 1)
        out.push(
          found(
            Number(row.id),
            'field-key',
            `It has the field “${alias}” ${properties.length} times, each with a key of its own.`,
            'Rename one of them in the type’s file, or take it out.',
            { item: typeItem(row.unique_id, row.text) },
          ),
        )
  // A workspace's copy of a field, standing for a key Main has none of, beside Main's of its name.
  const copies = await db.q
    .selectFrom('property_type as p')
    .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
    .innerJoin('node as t', 't.unique_id', 'ct.origin_key')
    .innerJoin('property_type as main', (join) =>
      join.onRef('main.content_type_id', '=', 't.id').onRef('main.alias', '=', 'p.alias'),
    )
    .leftJoin('property_type as origin', 'origin.unique_id', 'p.origin_key')
    .select(['t.id', 't.unique_id', 't.text', 'p.alias', 'ct.workspace_id'])
    .where('ct.workspace_id', 'is not', null)
    .where('t.workspace_id', 'is', null)
    .where('p.retired_at', 'is', null)
    .where('p.origin_key', 'is not', null)
    .where('main.retired_at', 'is', null)
    .where('origin.id', 'is', null)
    .execute()
  for (const row of copies)
    out.push(
      found(
        Number(row.id),
        'field-key',
        `Its field “${row.alias}” has another key in the workspace than in Main, so it looks empty there.`,
        'Give the field in the workspace’s file the key Main has.',
        { item: typeItem(row.unique_id, row.text), workspaceId: Number(row.workspace_id) },
      ),
    )
  return out
}

/** Protected pages whose sign-in or no-access page is in the recycle bin, or is no page. */
async function signInDamage(db: Db): Promise<Found[]> {
  const rows = await db.q
    .selectFrom('public_access as a')
    .innerJoin('node as n', 'n.id', 'a.node_id')
    .leftJoin('node as l', 'l.id', 'a.login_node_id')
    .leftJoin('node as e', 'e.id', 'a.error_node_id')
    .select(['n.id', 'l.id as login', 'l.trashed as login_trashed', 'l.node_object_type as l_type'])
    .select(['e.id as error', 'e.trashed as error_trashed', 'e.node_object_type as e_type'])
    .where('n.trashed', '=', db.dialect.boolValue(false) as boolean)
    .where('n.workspace_id', 'is', null)
    .execute()
  const gone = (id: unknown, trashed: unknown, type: unknown) =>
    id === null ||
    id === undefined ||
    fromDbBool(trashed) ||
    normaliseUuid(String(type)) !== ObjectTypes.Document
  return rows.flatMap((row) =>
    (
      [
        ['sign-in page', gone(row.login, row.login_trashed, row.l_type)],
        ['no-access page', gone(row.error, row.error_trashed, row.e_type)],
      ] as const
    ).flatMap(([which, is]) =>
      is
        ? found(
            Number(row.id),
            'sign-in-page-gone',
            `The ${which} its public access names is gone or in the recycle bin.`,
            `Choose another ${which} in its public access, or restore that one.`,
          )
        : [],
    ),
  )
}

/** What open workspaces hold of items that are nowhere, and items of workspaces that are gone. */
async function workspaceDamage(db: Db): Promise<Found[]> {
  const out: Found[] = []
  const nowhere = await Promise.all([
    db.q
      .selectFrom('workspace_document as x')
      .leftJoin('node as n', 'n.id', 'x.node_id')
      .select(['x.workspace_id', 'x.node_id'])
      .where('n.id', 'is', null)
      .execute(),
    db.q
      .selectFrom('workspace_pending as x')
      .leftJoin('node as n', 'n.id', 'x.node_id')
      .select(['x.workspace_id', 'x.node_id'])
      .where('n.id', 'is', null)
      // What Main deleted under a change is marked so, and the publish asks about it.
      .where('x.kind', '!=', 'gone')
      .execute(),
  ])
  for (const row of nowhere.flat())
    out.push(
      found(
        Number(row.node_id),
        'workspace-change-gone',
        `It holds a change to something neither it nor Main has (number ${row.node_id}).`,
        'Discard the workspace, or restore a backup.',
        { workspaceId: Number(row.workspace_id), item: { type: 'workspace', key: '', name: '' } },
      ),
    )
  const left = await db.q
    .selectFrom('node as n')
    .leftJoin('workspace as w', 'w.id', 'n.workspace_id')
    .select('n.id')
    .where('n.workspace_id', 'is not', null)
    .where('n.node_object_type', 'in', [...PLACED_TYPES])
    .where((eb) => eb.or([eb('w.id', 'is', null), eb('w.state', '!=', 'open')]))
    .execute()
  for (const row of left)
    out.push(
      found(
        Number(row.id),
        'workspace-change-gone',
        'It was made in a workspace that is gone, so no list shows it.',
        'Nothing uses it. Restore a backup to have it back.',
      ),
    )
  for (const number of await filesOfNoWorkspace(db))
    out.push(
      found(
        0,
        'workspace-change-gone',
        'It is gone and its files are left.',
        'Nothing uses them. They go when a workspace is opened under its number.',
        {
          workspaceId: number,
          item: { type: 'workspace', key: '', name: `number ${number}` },
        },
      ),
    )
  const seen = new Set<string>()
  return out.filter((each) => {
    const id = `${each.workspaceId}|${each.nodeId}|${each.problem}`
    return !seen.has(id) && seen.add(id)
  })
}

const itemStanding = ({ key, name, objectType }: Standing): StoredDamage['item'] => ({
  type: TYPE_OF[objectType] ?? 'type',
  key,
  name,
})

/** Where two of Main's items share a place, each read whole once the slices have been gone through. */
async function sharedInMain(db: Db): Promise<SharedPlace[]> {
  const places = new Map<string, OrderedPlace>()
  for await (const slice of nodeSlices(db)) {
    for (const place of await placesSharedBy(db, slice))
      places.set(`${place.parentId}|${place.objectType}`, place)
    await giveWay()
  }
  const out: SharedPlace[] = []
  for (const place of places.values()) {
    const groups = atOnePlace(await standingAt(db, place))
    if (groups.length > 0) out.push({ ...place, groups })
  }
  return out
}

async function orderDamage(db: Db): Promise<Found[]> {
  const places = [...(await sharedInMain(db)), ...(await placesSharedInWorkspaces(db))]
  return places.map(({ parentId, workspaceId, groups }) => {
    const sharing = groups.flat().map(itemStanding)
    const top = parentId === SystemNodes.Root
    return found(
      top ? (groups[0]?.[0]?.id as number) : parentId,
      'same-place',
      `${top ? 'At the top level, ' : 'Below it, '}${sharedPlaceSaid(groups)}`,
      workspaceId === undefined
        ? '`crombolo content check --repair order` gives each a place of its own, as they are shown now.'
        : 'Put them in order in the workspace.',
      { sharing, ...(workspaceId === undefined ? { repair: 'order' } : { workspaceId }) },
    )
  })
}

const identity = (each: Found) =>
  [each.kind, each.nodeId, each.culture, each.workspaceId, each.problem].join('|')

/** The findings with what each is of, in the order they were found. */
async function described(db: Db, all: readonly Found[]): Promise<StoredDamage[]> {
  const nodes = new Map<number, StoredDamage['item'] & { workspaceId?: number }>()
  for (const some of inChunks(new Set(all.map((each) => each.nodeId))))
    for (const row of await db.q
      .selectFrom('node')
      .select(['id', 'unique_id', 'text', 'node_object_type', 'workspace_id'])
      .where('id', 'in', some)
      .execute())
      nodes.set(Number(row.id), {
        type: TYPE_OF[normaliseUuid(String(row.node_object_type))] ?? 'type',
        key: normaliseUuid(String(row.unique_id)),
        name: String(row.text ?? ''),
        ...(row.workspace_id === null ? {} : { workspaceId: Number(row.workspace_id) }),
      })
  const workspaces = new Map(
    (await db.q.selectFrom('workspace').select(['id', 'key', 'name']).execute()).map((row) => [
      Number(row.id),
      { key: normaliseUuid(String(row.key)), name: String(row.name) },
    ]),
  )
  return all.flatMap(({ nodeId, item: given, workspaceId, ...rest }) => {
    const node = nodes.get(nodeId)
    const at = workspaceId ?? node?.workspaceId
    const workspace = (at === undefined ? undefined : workspaces.get(at)) ?? null
    const item =
      given?.type === 'workspace'
        ? {
            type: 'workspace' as const,
            key: workspace?.key ?? '',
            name: workspace?.name ?? given.name,
          }
        : (given ?? (node && { type: node.type, key: node.key, name: node.name }))
    return item ? { ...rest, item, workspace } : []
  })
}

async function damageIn(db: Db, checks: readonly Check[], types: Types): Promise<Found[]> {
  const out: Found[] = []
  for await (const slice of nodeSlices(db)) {
    // SQLite reads on the one thread a server answers on, so it goes on between checks.
    for (const check of checks) {
      out.push(...(await check(db, slice, types)))
      await giveWay()
    }
  }
  if (out.length === 0) return out
  // Read in slices beside whoever saves, so each is looked at once more.
  const still = new Set<string>()
  for (const ids of inChunks(new Set(out.map((each) => each.nodeId)))) {
    const slice = await nodesByIds(db, ids)
    for (const check of checks)
      for (const each of await check(db, slice, types)) still.add(identity(each))
  }
  return out.filter((each) => still.has(identity(each)))
}

/** Every kind of damage but blocks a save would refuse, which `storedBlockProblems` lists. */
export async function storedDamage(db: Db, options: DamageOptions = {}): Promise<StoredDamage[]> {
  const types = await readTypes(db)
  const checks = [
    placed,
    languages,
    fields,
    references(options),
    ...(options.holdsFile ? [files(options.holdsFile)] : []),
  ]
  return described(db, [
    ...(await damageIn(db, checks, types)),
    ...(await orderDamage(db)),
    ...(await typeDamage(db, types)),
    ...(await signInDamage(db)),
    ...(await workspaceDamage(db)),
  ])
}

/** One node a repair changes, as it is and as it would be. */
export interface RepairChange {
  item: StoredDamage['item']
  /** `place`: its way down from the top; `recycle-bin`: whether it is marked as deleted; `order`: its number. */
  from: string
  to: string
}

export interface PlannedRepair {
  changes: RepairChange[]
  /** What to write, by node. */
  writes: Map<number, Partial<Pick<Placed, 'path' | 'level' | 'trashed'> & { sortOrder: number }>>
}

const MARKED = (trashed: boolean) => (trashed ? 'marked as deleted' : 'not marked as deleted')

/** What a repair would change: every damaged item it has an answer for, and what is below each. */
export async function planRepair(db: Db, repair: Repair): Promise<PlannedRepair> {
  if (repair === 'order') return planOrder(db)
  const damaged = (await damageIn(db, [placed], await readTypes(db))).filter(
    (each) => each.repair === repair,
  )
  const writes: PlannedRepair['writes'] = new Map()
  const was = new Map<number, Placed>()
  const ways: Placed[][] = []
  for (const { nodeId } of damaged) {
    const way = await wayUp(db, nodeId)
    if (way) ways.push(way)
  }
  // From the top, so that what is below follows a parent put right already.
  for (const way of ways.sort((a, b) => a.length - b.length)) {
    const [node, ...above] = way as [Placed, ...Placed[]]
    const branch = [node, ...(await below(db, node.id))]
    if (repair === 'place') {
      const parent = above[0]
      if (!parent) continue
      // The whole way is made anew: a parent may be out of place itself.
      const places = new Map<number, { path: string; level: number }>()
      const top = above.at(-1) as Placed
      places.set(top.id, top)
      for (const each of [...above].reverse().slice(1)) placeUnder(places, each)
      for (const each of branch) {
        const place = placeUnder(places, each)
        if (!place || (each.path === place.path && each.level === place.level)) continue
        writes.set(each.id, place)
        was.set(each.id, each)
      }
    } else {
      const trashed = above.some(({ id }) => isBin(id))
      for (const each of branch) {
        if (each.trashed === trashed) continue
        writes.set(each.id, { trashed })
        was.set(each.id, each)
      }
    }
  }
  const changes = new Map(
    (
      await described(
        db,
        [...writes.keys()].map((nodeId) => found(nodeId, 'wrong-place', String(nodeId), '')),
      )
    ).map((each) => [Number(each.problem), each.item]),
  )
  return {
    writes,
    changes: [...writes].flatMap(([id, to]) => {
      const item = changes.get(id)
      const from = was.get(id)
      if (!item || !from) return []
      return repair === 'place'
        ? { item, from: `${from.path} (level ${from.level})`, to: `${to.path} (level ${to.level})` }
        : { item, from: MARKED(from.trashed), to: MARKED(to.trashed === true) }
    }),
  }
}

async function planOrder(db: Db): Promise<PlannedRepair> {
  const plan: PlannedRepair = { changes: [], writes: new Map() }
  for (const place of await sharedInMain(db))
    for (const { item, sortOrder } of numberedAfresh(await standingAt(db, place))) {
      plan.writes.set(item.id, { sortOrder })
      plan.changes.push({
        item: itemStanding(item),
        from: `number ${item.at}`,
        to: `number ${sortOrder}`,
      })
    }
  return plan
}

function placeUnder(places: Map<number, { path: string; level: number }>, node: Placed) {
  const parent = places.get(node.parentId)
  if (!parent) return undefined
  const place = { path: `${parent.path},${node.id}`, level: parent.level + 1 }
  places.set(node.id, place)
  return place
}

/** Writes a planned repair, in the transaction it was planned in. */
export async function writeRepair(tx: Db, { writes }: PlannedRepair): Promise<void> {
  for (const [id, { path, level, trashed, sortOrder }] of writes)
    await tx.q
      .updateTable('node')
      .set({
        ...(path === undefined ? {} : { path }),
        ...(level === undefined ? {} : { level }),
        ...(sortOrder === undefined ? {} : { sort_order: sortOrder }),
        ...(trashed === undefined ? {} : { trashed: tx.dialect.boolValue(trashed) as boolean }),
      })
      .where('id', '=', id)
      .execute()
}
