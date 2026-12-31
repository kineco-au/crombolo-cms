/**
 * A draft over a live item in Main, and Main settled on what is live (story 1121).
 * docs/workspaces.md, "Drafts moved at the upgrade".
 */
import {
  normaliseUuid,
  ObjectTypes,
  STORAGE_COLUMN,
  sameValue,
  type ValueStorageTypeName,
  variesByCulture,
} from '@crombolo/core'
import { appendCacheInstruction } from '../cluster.ts'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import { type KeptBases, keptBasesOf } from '../kept-bases.ts'
import { holdsValue, type LanguageRowLike, sameStored } from '../language-carry.ts'
import type { Selectable } from '../query.ts'
import { queueForSearch } from '../search.ts'
import type { CoreTables } from '../tables.gen.ts'
import { toStorage } from '../value-columns.ts'
import type { WorkspacePageMerge } from './documents.ts'
import { WorkspaceRepository } from './workspaces.ts'

type Row = Selectable<CoreTables['property_value']>

export interface ItemWithDraft {
  nodeId: number
  key: string
  name: string
  kind: 'document' | 'element'
}

/** One value, by property, language, segment and environment: as last saved, and as it is live. */
interface Field {
  current: Row | undefined
  live: Row | undefined
  /** The event it is live as of; undefined in a language that is not live. */
  at: number | undefined
  changed: boolean
}

interface Named {
  languageId: number
  iso: string
  isDefault: boolean
  /** The event it is live as of; undefined for a language that is not live. */
  at: number | undefined
  draft: string | null
  live: string | null
}

export interface MainDraft extends ItemWithDraft {
  /** Who last saved the whole item, and when. */
  userId: number | null
  at: Date
  /** Whether it says anything but what is live. */
  differs: boolean
  head: { id: number; text: string }
  served: { id: number; text: string; userId: number | null; date: Date }
  names: Named[]
  fields: Map<string, Field>
  rows: Row[]
}

const keyOf = (row: Row): string =>
  [row.property_type_id, row.language_id ?? '', row.segment ?? '', row.environment ?? ''].join('|')

const like = (row: Row): LanguageRowLike => ({
  eventId: Number(row.event_id),
  propertyTypeId: Number(row.property_type_id),
  languageId: row.language_id === null ? null : Number(row.language_id),
  segment: row.segment,
  environment: row.environment,
  raw: row,
})
const EMPTY = {
  int_value: null,
  decimal_value: null,
  date_value: null,
  varchar_value: null,
  text_value: null,
  sortable_value: null,
}
const same = (a: Row | undefined, b: Row | undefined) =>
  sameStored({ raw: a ?? EMPTY }, { raw: b ?? EMPTY })

/** The live items of Main last saved after they were published, or in a language that was. */
export async function itemsEdited(db: Db): Promise<ItemWithDraft[]> {
  const yes = db.dialect.boolValue(true) as boolean
  const rows = await db.q
    .selectFrom('document as d')
    .innerJoin('node as n', 'n.id', 'd.node_id')
    .select(['n.id', 'n.unique_id', 'n.text', 'n.node_object_type'])
    .where('d.published', '=', yes)
    .where('n.trashed', '=', db.dialect.boolValue(false) as boolean)
    .where('n.workspace_id', 'is', null)
    .where((eb) =>
      eb.or([
        eb('d.edited', '=', yes),
        eb.exists(
          eb
            .selectFrom('document_culture_variation as c')
            .select('c.id')
            .whereRef('c.node_id', '=', 'n.id')
            .where('c.published', '=', yes)
            .where('c.edited', '=', yes),
        ),
      ]),
    )
    .orderBy('n.level')
    .orderBy('n.id')
    .execute()
  return rows.flatMap((row) => {
    const type = normaliseUuid(String(row.node_object_type))
    const kind =
      type === ObjectTypes.Document ? 'document' : type === ObjectTypes.Element ? 'element' : null
    return kind
      ? [
          {
            nodeId: Number(row.id),
            key: normaliseUuid(String(row.unique_id)),
            name: String(row.text ?? ''),
            kind,
          },
        ]
      : []
  })
}

/** The draft an item of Main holds over what is live of it; undefined for none. */
export async function draftOfMain(db: Db, item: ItemWithDraft): Promise<MainDraft | undefined> {
  const state = await db.q
    .selectFrom('document as d')
    .innerJoin('node as n', 'n.id', 'd.node_id')
    .select(['d.published', 'n.trashed'])
    .where('d.node_id', '=', item.nodeId)
    .executeTakeFirst()
  if (!state || !fromDbBool(state.published) || fromDbBool(state.trashed)) return undefined
  const events = await db.q
    .selectFrom('content_version as v')
    .innerJoin('document_version as d', 'd.id', 'v.id')
    .select(['v.id', 'v.text', 'v.user_id', 'v.version_date', 'v.kind', 'd.published'])
    .where('v.node_id', '=', item.nodeId)
    .where('v.workspace_id', 'is', null)
    .orderBy('v.id')
    .execute()
  const head = events.at(-1)
  const served = events.findLast((event) => fromDbBool(event.published))
  if (!head || !served) return undefined
  const names = (
    await db.q
      .selectFrom('document_culture_variation as c')
      .innerJoin('language as l', 'l.id', 'c.language_id')
      .select([
        'c.language_id',
        'c.name',
        'c.published',
        'c.published_event_id',
        'c.published_name',
        'l.iso_code',
        'l.is_default',
      ])
      .where('c.node_id', '=', item.nodeId)
      .orderBy('l.id')
      .execute()
  ).map((row): Named => {
    const live = fromDbBool(row.published)
    return {
      languageId: Number(row.language_id),
      iso: String(row.iso_code),
      isDefault: fromDbBool(row.is_default),
      at: live ? Number(row.published_event_id ?? 0) : undefined,
      draft: row.name,
      live: live ? (row.published_name ?? row.name) : row.name,
    }
  })
  const liveAt = new Map(names.map((each) => [each.languageId, each.at]))
  const rows = await db.q
    .selectFrom('property_value')
    .selectAll()
    .where('node_id', '=', item.nodeId)
    .where('workspace_id', 'is', null)
    .orderBy('id')
    .execute()
  const fields = new Map<string, Field>()
  for (const row of rows) {
    const at = row.language_id === null ? Number(served.id) : liveAt.get(Number(row.language_id))
    const field = fields.get(keyOf(row)) ?? {
      current: undefined,
      live: undefined,
      at,
      changed: false,
    }
    if (fromDbBool(row.is_current)) field.current = row
    if (at !== undefined && Number(row.event_id) <= at) field.live = row
    if (at !== undefined && Number(row.event_id) > at) field.changed = true
    fields.set(keyOf(row), field)
  }
  const renamed =
    names.length > 0
      ? names.some((each) => each.at !== undefined && (each.draft ?? '') !== (each.live ?? ''))
      : (head.text ?? '') !== (served.text ?? '')
  const changed = [...fields.values()].filter((field) => field.changed)
  if (!renamed && changed.length === 0) return undefined
  const saved = events.findLast((event) => event.kind === 'save' || event.kind === 'rollback')
  const last = saved ?? head
  return {
    ...item,
    userId: last.user_id === null ? null : Number(last.user_id),
    at: DbDate.fromDb(last.version_date) ?? new Date(),
    differs: renamed || changed.some((field) => !same(field.current, field.live)),
    head: { id: Number(head.id), text: String(head.text ?? '') },
    served: {
      id: Number(served.id),
      text: String(served.text ?? ''),
      userId: served.user_id === null ? null : Number(served.user_id),
      date: DbDate.fromDb(served.version_date) ?? new Date(),
    },
    names,
    fields,
    rows,
  }
}

/** Only what a draft says in these languages, null being what they all share; the rest as it is live. Pure. */
export function draftIn(
  draft: MainDraft,
  takes: (languageId: number | null) => boolean,
): MainDraft {
  const names = draft.names.map((each) =>
    takes(each.languageId) ? each : { ...each, draft: each.live },
  )
  const fields = new Map(
    [...draft.fields].map(([key, field]) => {
      const row = field.current ?? field.live
      const taken = !row || takes(row.language_id === null ? null : Number(row.language_id))
      return [key, taken ? field : { ...field, current: field.live, changed: false }]
    }),
  )
  const renamed =
    names.length > 0
      ? names.some((each) => each.at !== undefined && (each.draft ?? '') !== (each.live ?? ''))
      : takes(null) && draft.head.text !== draft.served.text
  return {
    ...draft,
    names,
    fields,
    head: names.length > 0 || takes(null) ? draft.head : { ...draft.head, text: draft.served.text },
    differs:
      renamed ||
      [...fields.values()].some((field) => field.changed && !same(field.current, field.live)),
  }
}

/** The name an item has in the tree: its default language's, or its own. */
const treeName = (names: readonly Named[], of: 'draft' | 'live', own: string): string =>
  (names.find((each) => each.isDefault) ?? names[0])?.[of] || own

const storedDate = (held: Row['date_value'] | undefined): string | null => {
  const at = DbDate.fromDb(held)
  return at ? DbDate.toDb(at) : null
}

const copyOf = (row: Row | undefined, at: Row) => ({
  node_id: at.node_id,
  property_type_id: at.property_type_id,
  language_id: at.language_id,
  segment: at.segment,
  environment: at.environment,
  int_value: row?.int_value ?? null,
  decimal_value: row?.decimal_value ?? null,
  date_value: storedDate(row?.date_value),
  varchar_value: row?.varchar_value ?? null,
  text_value: row?.text_value ?? null,
  sortable_value: row?.sortable_value ?? null,
})

async function insertVersion(
  db: Db,
  version: {
    node_id: number
    kind: 'save' | 'publish'
    version_date: Date
    user_id: number | null
    text: string
    workspace_id: number | null
  },
): Promise<number> {
  const [yes, no] = [db.dialect.boolValue(true) as boolean, db.dialect.boolValue(false) as boolean]
  const inMain = version.workspace_id === null
  const row = await db.q
    .insertInto('content_version')
    .values({
      ...version,
      version_date: DbDate.toDb(version.version_date),
      current: inMain ? yes : no,
      prevent_cleanup: no,
    })
    .returning('id')
    .executeTakeFirstOrThrow()
  const id = Number(row.id)
  await db.q
    .insertInto('document_version')
    .values({ id, published: inMain ? yes : no })
    .execute()
  return id
}

async function insertNames(
  db: Db,
  version: number,
  names: readonly Named[],
  of: 'draft' | 'live',
): Promise<void> {
  const date = DbDate.toDb(new Date())
  const rows = names.flatMap((each) =>
    each[of] === null
      ? []
      : [{ version_id: version, language_id: each.languageId, name: each[of] as string, date }],
  )
  if (rows.length > 0)
    await db.q.insertInto('content_version_culture_variation').values(rows).execute()
}

/** The properties with a value both shared and by language, written before and after their type changed. */
function bothWays(draft: MainDraft): Set<number> {
  const found = new Map<number, Set<boolean>>()
  for (const { live, current, at } of draft.fields.values()) {
    const row = at === undefined ? current : live
    if (!row) continue
    const id = Number(row.property_type_id)
    found.set(id, (found.get(id) ?? new Set()).add(row.language_id === null))
  }
  return new Set([...found].flatMap(([id, ways]) => (ways.size > 1 ? [id] : [])))
}

/** Which way each of these properties is read in a set of rows: by language, or shared. */
async function readByLanguage(
  db: Db,
  ids: ReadonlySet<number>,
  rows: readonly Row[],
): Promise<Map<number, boolean>> {
  const out = new Map<number, boolean>()
  if (ids.size === 0) return out
  for (const type of await db.q
    .selectFrom('property_type')
    .select(['id', 'variations'])
    .where('id', 'in', [...ids])
    .execute()) {
    const id = Number(type.id)
    const varies = variesByCulture(Number(type.variations))
    const own = rows.filter(
      (row) => Number(row.property_type_id) === id && (row.language_id !== null) === varies,
    )
    const other = rows.filter(
      (row) => Number(row.property_type_id) === id && (row.language_id !== null) !== varies,
    )
    const latest = (some: readonly Row[]) => Math.max(...some.map((row) => Number(row.event_id)))
    const ownWins =
      other.length === 0 ||
      (own.length > 0 &&
        (latest(own) > latest(other) ||
          (latest(own) === latest(other) &&
            (own.some((row) => holdsValue(like(row))) ||
              !other.some((row) => holdsValue(like(row)))))))
    out.set(id, ownWins ? varies : !varies)
  }
  return out
}

/**
 * Writes a version of the item with what is live, in the languages it is live in and dated as it
 * was, and serves it: what is live stays the same, and Main holds nothing newer. Answers the version.
 */
export async function settledOnLive(db: Db, draft: MainDraft, by?: string): Promise<number> {
  const { nodeId, names, served } = draft
  const [yes, no] = [db.dialect.boolValue(true) as boolean, db.dialect.boolValue(false) as boolean]
  await db.q
    .updateTable('content_version')
    .set({ current: no })
    .where('node_id', '=', nodeId)
    .where('workspace_id', 'is', null)
    .where('current', '=', yes)
    .execute()
  await db.q
    .updateTable('document_version')
    .set({ published: no })
    .where('published', '=', yes)
    .where('id', 'in', (eb) =>
      eb
        .selectFrom('content_version')
        .select('id')
        .where('node_id', '=', nodeId)
        .where('workspace_id', 'is', null),
    )
    .execute()
  const text = treeName(names, 'live', served.text)
  const event = await insertVersion(db, {
    node_id: nodeId,
    kind: 'publish',
    version_date: served.date,
    user_id: served.userId,
    text,
    workspace_id: null,
  })
  await insertNames(db, event, names, 'live')
  const live = names.filter((each) => each.at !== undefined)
  for (const each of live)
    await db.q
      .updateTable('document_culture_variation')
      .set({
        name: each.live,
        published_name: each.live,
        published_event_id: event,
        edited: no,
      })
      .where('node_id', '=', nodeId)
      .where('language_id', '=', each.languageId)
      .execute()
  if (live.length > 0)
    await db.q
      .insertInto('content_version_language')
      .values(live.map((each) => ({ version_id: event, language_id: each.languageId })))
      .execute()

  const both = bothWays(draft)
  const standing = [...draft.fields.values()].flatMap(
    (field) => (field.at === undefined ? field.current : field.live) ?? [],
  )
  const ways = await readByLanguage(db, both, standing)
  const touched = new Set(
    [...draft.fields].flatMap(([key, field]) => (field.changed ? [Number(key.split('|')[0])] : [])),
  )
  for (const [key, field] of draft.fields) {
    const type = Number(key.split('|')[0])
    const whole = both.has(type) && touched.has(type)
    if (!field.changed && !whole) continue
    const all = draft.rows.filter((row) => keyOf(row) === key)
    const at = field.at ?? Number.POSITIVE_INFINITY
    const newer = all.filter((row) => Number(row.event_id) > at)
    const from = Math.min(...(newer.length > 0 ? newer : all).map((r) => Number(r.schema_state_id)))
    // By the state of each: a server still reading an earlier one is given what was live for it.
    const states = [...new Set(all.map((row) => Number(row.schema_state_id)))]
      .filter((state) => state >= from)
      .sort((a, b) => a - b)
    const first = all[0] as Row
    const wrongWay = whole && ways.get(type) !== (first.language_id !== null)
    if (field.current)
      await db.q
        .updateTable('property_value')
        .set({ is_current: no })
        .where('id', '=', Number(field.current.id))
        .execute()
    await db.q
      .insertInto('property_value')
      .values(
        states.map((state, n) => ({
          ...copyOf(
            wrongWay
              ? undefined
              : all.findLast(
                  (row) => Number(row.event_id) <= at && Number(row.schema_state_id) <= state,
                ),
            first,
          ),
          event_id: event,
          schema_state_id: state,
          is_current: n === states.length - 1 ? yes : no,
          workspace_id: null,
        })),
      )
      .execute()
  }
  await db.q.updateTable('document').set({ edited: no }).where('node_id', '=', nodeId).execute()
  await db.q.updateTable('node').set({ text }).where('id', '=', nodeId).execute()
  await queueForSearch(db, [nodeId])
  await appendCacheInstruction(db, { kind: 'content', payload: { key: draft.key }, by })
  return event
}

/** Saves the draft into a workspace that has begun the item from what is live, as whoever saved it did. */
export async function draftSavedIn(db: Db, draft: MainDraft, workspace: number): Promise<void> {
  const [yes, no] = [db.dialect.boolValue(true) as boolean, db.dialect.boolValue(false) as boolean]
  const event = await insertVersion(db, {
    node_id: draft.nodeId,
    kind: 'save',
    version_date: draft.at,
    user_id: draft.userId,
    text: treeName(draft.names, 'draft', draft.head.text),
    workspace_id: workspace,
  })
  await insertNames(db, event, draft.names, 'draft')
  const both = bothWays(draft)
  const values = [...draft.fields.values()].flatMap(({ current, live, at, changed }) => {
    const row = current ?? live
    if (!row || at === undefined) return []
    if (!changed && !both.has(Number(row.property_type_id))) return []
    if (changed && same(current, live) && !both.has(Number(row.property_type_id))) return []
    return [
      {
        ...copyOf(current, row),
        event_id: event,
        schema_state_id: Number(row.schema_state_id),
        is_current: no,
        workspace_id: workspace,
      },
    ]
  })
  if (values.length > 0) await db.q.insertInto('property_value').values(values).execute()
  for (const each of draft.names)
    await db.q
      .updateTable('workspace_document_culture')
      .set({ name: each.draft, edited: yes })
      .where('workspace_id', '=', workspace)
      .where('node_id', '=', draft.nodeId)
      .where('language_id', '=', each.languageId)
      .execute()
  await db.q
    .updateTable('workspace_document')
    .set({ edited: yes })
    .where('workspace_id', '=', workspace)
    .where('node_id', '=', draft.nodeId)
    .execute()
}

/** A workspace that had agreed to publish the draft: in which languages, and each field as it would have gone live. */
export interface AgreedToDraft {
  /** Null for a page in none. */
  cultures: readonly string[] | null
  fields: ReadonlyMap<string, unknown>
}

/**
 * Has another workspace that holds the item begin from what is live now, not from the draft or
 * from before it. What it changed itself stays, and what Main published since it began is still
 * asked about. One that had `agreed` to publish the draft holds what that would have published.
 */
export async function begunFromLive(
  db: Db,
  draft: MainDraft,
  event: number,
  workspace: number,
  /** The item as its merge read it before Main was settled. */
  page: WorkspacePageMerge | undefined,
  agreed?: AgreedToDraft,
): Promise<void> {
  const { nodeId, names, served } = draft
  const lastLive = Math.max(served.id, ...names.map((each) => each.at ?? 0))
  await db.q
    .updateTable('workspace_pending')
    .set({ base_event_id: event })
    .where('workspace_id', '=', workspace)
    .where('node_id', '=', nodeId)
    .where('base_event_id', '>=', lastLive)
    .execute()
  const begun = await db.q
    .selectFrom('workspace_document')
    .selectAll()
    .where('workspace_id', '=', workspace)
    .where('node_id', '=', nodeId)
    .executeTakeFirst()
  if (!begun || !page || fromDbBool(begun.created) || begun.base_event_id === null) return
  const base = Number(begun.base_event_id)
  const no = db.dialect.boolValue(false) as boolean
  const field = new Map(page.fields.map((each) => [each.field, each]))
  const aliases = new Map(
    (
      await db.q
        .selectFrom('property_type')
        .select(['id', 'alias'])
        .where('id', 'in', [0, ...new Set(draft.rows.map((row) => Number(row.property_type_id)))])
        .execute()
    ).map((row) => [Number(row.id), String(row.alias)]),
  )
  const isoOf = new Map(names.map((each) => [each.languageId, each.iso]))
  const goes = (iso: string | null) =>
    agreed !== undefined &&
    (iso === null ||
      agreed.cultures === null ||
      agreed.cultures.some((each) => each.toLowerCase() === iso.toLowerCase()))
  const own = await db.q
    .selectFrom('property_value')
    .selectAll()
    .where('workspace_id', '=', workspace)
    .where('node_id', '=', nodeId)
    .orderBy('id')
    .execute()
  const mine = new Map(own.map((row) => [keyOf(row), row]))
  const kept: KeptBases = Object.fromEntries(
    Object.entries(keptBasesOf(begun.kept_bases)).filter(([name, { base: was }]) => {
      const now = field.get(name)
      // The draft's own value is no longer Main's: there is nothing left to ask.
      return !(now && sameValue(was ?? null, now.theirs ?? null))
    }),
  )
  const events = await db.q
    .selectFrom('content_version')
    .select(['id', 'text'])
    .where('workspace_id', '=', workspace)
    .where('node_id', '=', nodeId)
    .orderBy('id', 'desc')
    .execute()
  let latest = events[0] ? Number(events[0].id) : undefined
  const ownEvent = async () => {
    latest ??= await insertVersion(db, {
      node_id: nodeId,
      kind: 'save',
      version_date: new Date(),
      user_id: draft.userId,
      text: treeName(names, 'live', served.text),
      workspace_id: workspace,
    })
    return latest
  }

  for (const [key, each] of draft.fields) {
    const all = draft.rows.filter((row) => keyOf(row) === key)
    const first = all[0] as Row
    const iso = first.language_id === null ? null : (isoOf.get(Number(first.language_id)) ?? null)
    const alias = aliases.get(Number(first.property_type_id))
    const name = `${alias}|${iso ?? ''}|${first.segment ?? ''}${first.environment ? `|${first.environment}` : ''}`
    const target = each.at === undefined ? each.current : each.live
    const was = all.findLast((row) => Number(row.event_id) <= base)
    const held = mine.get(key)
    const wanted = goes(iso) && agreed?.fields.has(name) ? agreed.fields.get(name) : undefined
    const untouched = held === undefined || same(held, was)
    const write = async (row: Row | undefined, value?: unknown) => {
      const storage = value === undefined ? undefined : await storageOf(db, first.property_type_id)
      await db.q
        .insertInto('property_value')
        .values({
          ...copyOf(row, first),
          ...(storage ? { [STORAGE_COLUMN[storage]]: toStorage(value, storage) } : {}),
          event_id: await ownEvent(),
          schema_state_id: Number((row ?? first).schema_state_id),
          is_current: no,
          workspace_id: workspace,
        })
        .execute()
    }
    if (untouched) {
      if (wanted !== undefined && !same(each.current, target)) await write(each.current)
      else if (held && !same(held, target))
        await db.q
          .deleteFrom('property_value')
          .where(
            'id',
            'in',
            own.filter((row) => keyOf(row) === key).map((row) => Number(row.id)),
          )
          .execute()
      continue
    }
    const now = field.get(name)
    if (wanted !== undefined && now && !sameValue(wanted ?? null, now.mine ?? null)) {
      await write(held, wanted)
      continue
    }
    const publishedSince = each.at === undefined || base < each.at
    if (publishedSince && !same(was, target) && !same(held, target) && now && !(name in kept))
      kept[name] = { base: now.base ?? null, property: Number(first.property_type_id) }
  }

  const renames = new Map<number, string>()
  for (const each of names) {
    const name = `@name:${each.iso}`
    const now = field.get(name)
    if (!now) continue
    const target = each.live ?? ''
    if ((now.mine ?? '') === (now.base ?? '')) {
      const wanted = goes(each.iso) && each.at !== undefined ? (each.draft ?? '') : target
      if (wanted !== now.mine) renames.set(each.languageId, wanted)
    } else if (
      (each.at === undefined || base < each.at) &&
      now.base !== undefined &&
      now.base !== target &&
      now.mine !== target &&
      !(name in kept)
    )
      kept[name] = { base: now.base ?? null }
  }
  for (const [languageId, name] of renames) {
    await db.q
      .updateTable('workspace_document_culture')
      .set({ name })
      .where('workspace_id', '=', workspace)
      .where('node_id', '=', nodeId)
      .where('language_id', '=', languageId)
      .execute()
    if (latest !== undefined)
      await db.q
        .updateTable('content_version_culture_variation')
        .set({ name })
        .where('version_id', '=', latest)
        .where('language_id', '=', languageId)
        .execute()
  }
  const began = await db.q
    .selectFrom('content_version')
    .select('text')
    .where('id', '=', base)
    .executeTakeFirst()
  const [before, live] = [String(began?.text ?? ''), treeName(names, 'live', served.text)]
  const wantedName = goes(names.find((each) => each.isDefault)?.iso ?? null)
    ? treeName(names, 'draft', draft.head.text)
    : live
  const text = events[0] ? String(events[0].text ?? '') : before
  if (text === before) {
    if (wantedName !== text && (latest !== undefined || wantedName !== live))
      await db.q
        .updateTable('content_version')
        .set({ text: wantedName })
        .where('id', '=', await ownEvent())
        .execute()
  } else if (names.length === 0 && base < served.id && before !== live && text !== live)
    kept['@name'] ??= { base: before }

  await db.q
    .updateTable('workspace_document')
    .set({
      base_event_id: event,
      kept_bases: Object.keys(kept).length > 0 ? JSON.stringify(kept) : null,
      ...(Number(begun.published_event_id) === served.id ? { published_event_id: event } : {}),
    })
    .where('workspace_id', '=', workspace)
    .where('node_id', '=', nodeId)
    .execute()
  for (const { at, languageId } of names)
    if (at !== undefined)
      for (const column of ['published_event_id', 'base_published_event_id'] as const)
        await db.q
          .updateTable('workspace_document_culture')
          .set({ [column]: event })
          .where('workspace_id', '=', workspace)
          .where('node_id', '=', nodeId)
          .where('language_id', '=', languageId)
          .where(column, '=', at)
          .execute()
  await stagedFromLive(db, draft, workspace, field)
}

async function storageOf(db: Db, propertyType: number): Promise<ValueStorageTypeName> {
  const row = await db.q
    .selectFrom('property_type as p')
    .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
    .select('d.db_type')
    .where('p.id', '=', propertyType)
    .executeTakeFirstOrThrow()
  return String(row.db_type) as ValueStorageTypeName
}

/** What a staged change found that was the draft's value is what is live now. */
async function stagedFromLive(
  db: Db,
  draft: MainDraft,
  workspace: number,
  fields: ReadonlyMap<string, { theirs?: unknown }>,
): Promise<void> {
  const workspaces = new WorkspaceRepository(db)
  const one = await workspaces.byId(workspace)
  let dropped = false
  const changes = one?.stagedChanges?.map((change) => {
    const found = Object.entries(change.bases ?? {}).map(([key, bases]) => {
      if (normaliseUuid(key) !== draft.key) return [key, bases] as const
      const left = Object.entries(bases).filter(
        ([name, value]) => !sameValue(value ?? null, fields.get(name)?.theirs ?? null),
      )
      if (left.length !== Object.keys(bases).length) dropped = true
      return [key, Object.fromEntries(left)] as const
    })
    return change.bases ? { ...change, bases: Object.fromEntries(found) } : change
  })
  if (one && changes && dropped) await workspaces.setStaged(workspace, changes, one.stagedAsCame)
}

/** The open workspaces that hold an item of Main's, or move, sort or remove it. */
export async function workspacesOver(db: Db, nodeId: number): Promise<number[]> {
  const rows = await db.q
    .selectFrom('workspace as w')
    .select('w.id')
    .where('w.state', '=', 'open')
    .where((eb) =>
      eb.or([
        eb.exists(
          eb
            .selectFrom('workspace_document as d')
            .select('d.node_id')
            .whereRef('d.workspace_id', '=', 'w.id')
            .where('d.node_id', '=', nodeId),
        ),
        eb.exists(
          eb
            .selectFrom('workspace_pending as p')
            .select('p.id')
            .whereRef('p.workspace_id', '=', 'w.id')
            .where('p.node_id', '=', nodeId),
        ),
      ]),
    )
    .orderBy('w.id')
    .execute()
  return rows.map((row) => Number(row.id))
}
