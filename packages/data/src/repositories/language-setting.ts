/**
 * Story 599: what existing items hold of a property that starts or stops varying by
 * language, written again under the new setting as the type is saved: the draft, and what
 * is live. What was written before stays, for the history.
 */
import { variesByCulture } from '@crombolo/core'
import type { Db } from '../database.ts'
import { DbDate, fromDbBool } from '../dialect.ts'
import {
  holdsValue,
  type LanguageRowLike,
  type ReadOptions,
  sameStored,
  sharedFrom,
} from '../language-carry.ts'
import { Locks } from '../locks.ts'
import { type Insertable, sql } from '../query.ts'
import { queueForSearch } from '../search.ts'
import type { CoreTables } from '../tables.gen.ts'
import { publishedValueRows } from './documents.ts'

const BATCH = 200

interface Row extends LanguageRowLike {
  id: number
  nodeId: number
  environment: string | null
  isCurrent: boolean
  raw: Record<string, unknown>
}

interface Served {
  /** The latest publish, which what every language shares is read as of. */
  invariant: number | undefined
  languages: Array<{ languageId: number; eventId: number | undefined }>
}

/** A row to write: one held already, at an event and for a language. */
interface Written {
  from: Row
  eventId: number | 'new'
  languageId: number | null
  isCurrent: boolean
}

/**
 * Carries a property's values to its new setting on every item holding one. `events` keeps
 * the version made for an item, where one is needed, for the other properties of the save.
 */
export async function carryLanguageSetting(
  tx: Db,
  property: { id: number; varies: boolean },
  schemaStateId: number,
  events: Map<number, number>,
): Promise<void> {
  const yes = tx.dialect.boolValue(true) as boolean
  const no = tx.dialect.boolValue(false) as boolean
  const defaultLanguageId = Number(
    (
      await tx.q
        .selectFrom('language')
        .select('id')
        .where('is_default', '=', yes)
        .executeTakeFirst()
    )?.id,
  )
  for (let after = 0; ; ) {
    const nodes = (
      await tx.q
        .selectFrom('property_value')
        .select('node_id')
        .distinct()
        .where('property_type_id', '=', property.id)
        .where('is_current', '=', yes)
        .where('language_id', property.varies ? 'is' : 'is not', null)
        .where('node_id', '>', after)
        .orderBy('node_id')
        .limit(BATCH)
        .execute()
    ).map((r) => Number(r.node_id))
    if (nodes.length === 0) return
    after = nodes.at(-1) as number
    const rows = await rowsOf(tx, property.id, nodes)
    const served = await servedBy(tx, nodes)
    const upgrades = await upgradeEvents(tx, nodes)
    const retire: number[] = []
    const revive: number[] = []
    const write: Written[] = []
    for (const nodeId of nodes)
      for (const group of groupsOf(rows.get(nodeId) ?? [])) {
        const plan = (property.varies ? spread : gather)(
          group,
          served.get(nodeId) as Served,
          defaultLanguageId,
          upgrades,
        )
        retire.push(...plan.retire)
        revive.push(...plan.revive)
        write.push(...plan.write)
      }
    for (const [ids, flag] of [
      [retire, no],
      [revive, yes],
    ] as const)
      for (let i = 0; i < ids.length; i += 500)
        await tx.q
          .updateTable('property_value')
          .set({ is_current: flag })
          .where('id', 'in', ids.slice(i, i + 500))
          .execute()
    for (const nodeId of new Set(
      write.filter((w) => w.eventId === 'new').map((w) => w.from.nodeId),
    ))
      if (!events.has(nodeId)) events.set(nodeId, await upgradeEvent(tx, nodeId))
    const values = write.map(
      ({ from, eventId, languageId, isCurrent }) =>
        ({
          node_id: from.nodeId,
          property_type_id: property.id,
          language_id: languageId,
          segment: from.segment,
          environment: from.environment,
          event_id: eventId === 'new' ? (events.get(from.nodeId) as number) : eventId,
          schema_state_id: schemaStateId,
          is_current: isCurrent ? yes : no,
          workspace_id: null,
          int_value: from.raw.int_value,
          decimal_value: from.raw.decimal_value,
          date_value:
            from.raw.date_value === null
              ? null
              : DbDate.toDb(DbDate.fromDb(from.raw.date_value as never) as Date),
          varchar_value: from.raw.varchar_value,
          text_value: from.raw.text_value,
          sortable_value: from.raw.sortable_value,
        }) as Insertable<CoreTables['property_value']>,
    )
    // In order: the draft's row of a key comes after the live one's, as the latest is read.
    for (let i = 0; i < values.length; i += 50)
      await tx.q
        .insertInto('property_value')
        .values(values.slice(i, i + 50))
        .execute()
    await queueForSearch(tx, nodes)
  }
}

interface Plan {
  retire: number[]
  revive: number[]
  write: Written[]
}

const latestOf = <T>(rows: readonly T[]) => rows.at(-1)
const inLanguage = (rows: readonly Row[], languageId: number | null) =>
  rows.filter((r) => r.languageId === languageId)

/** Shared until now: each of the item's languages takes the text. */
function spread(
  rows: readonly Row[],
  served: Served,
  defaultLanguageId: number,
  upgrades: ReadonlySet<number>,
): Plan {
  const shared = inLanguage(rows, null)
  const draft = shared.find((r) => r.isCurrent)
  if (!draft) return { retire: [], revive: [], write: [] }
  const held = [...new Set(rows.flatMap((r) => (r.languageId === null ? [] : [r.languageId])))]
  const before = held.map((id) => latestOf(inLanguage(rows, id)) as Row)
  // It varied before, and what it shared since was one language's: each has its own again.
  const was = sharedFrom(before, { defaultLanguageId })
  if (was && sameStored(was, draft)) {
    if (was.eventId === draft.eventId)
      return { retire: [draft.id], revive: before.map((r) => r.id), write: [] }
    // Written at a later version than theirs, which would be the one read once published.
    if (upgrades.has(draft.eventId))
      return {
        retire: [draft.id],
        revive: [],
        write: before.map((from) => ({
          from,
          eventId: draft.eventId,
          languageId: from.languageId,
          isCurrent: true,
        })),
      }
  }
  const live = latestOf(shared.filter((r) => r.eventId <= (served.invariant ?? 0)))
  const write: Written[] = []
  const languages =
    served.languages.length > 0
      ? served.languages
      : [{ languageId: defaultLanguageId, eventId: undefined }]
  for (const { languageId, eventId } of languages) {
    const stands = held.includes(languageId)
    const add = (from: Row, at: number, isCurrent: boolean) => {
      if (holdsValue(from) || stands) write.push({ from, eventId: at, languageId, isCurrent })
    }
    // Each language is read as of its own publish, which may be before the text's.
    const liveHere = live && eventId !== undefined ? live : undefined
    if (liveHere) add(liveHere, Math.min(liveHere.eventId, eventId as number), liveHere === draft)
    if (liveHere !== draft) add(draft, draft.eventId, true)
  }
  return { retire: [draft.id], revive: [], write }
}

/** By language until now: the default language's text is shared, or the first there is. */
function gather(rows: readonly Row[], served: Served, defaultLanguageId: number): Plan {
  const current = rows.filter((r) => r.languageId !== null && r.isCurrent)
  const options: Pick<ReadOptions, 'defaultLanguageId'> = { defaultLanguageId }
  const draft = sharedFrom(current, options)
  const live =
    served.invariant === undefined
      ? undefined
      : sharedFrom(
          publishedValueRows(
            rows.filter((r) => r.languageId !== null),
            served.invariant,
            served.languages.flatMap((l) =>
              l.eventId === undefined ? [] : [{ languageId: l.languageId, eventId: l.eventId }],
            ),
          ),
          options,
        )
  const write: Written[] = []
  if (live)
    write.push({ from: live, eventId: live.eventId, languageId: null, isCurrent: live === draft })
  if (draft && draft !== live)
    write.push({
      from: draft,
      // At its own event a later publish of another language would put it live.
      eventId: draft.eventId > (served.invariant ?? 0) ? draft.eventId : 'new',
      languageId: null,
      isCurrent: true,
    })
  return { retire: current.map((r) => r.id), revive: [], write }
}

function groupsOf(rows: readonly Row[]): Row[][] {
  const groups = new Map<string, Row[]>()
  for (const row of rows) {
    const id = `${row.segment ?? ''}\u0000${row.environment ?? ''}`
    groups.set(id, [...(groups.get(id) ?? []), row])
  }
  return [...groups.values()]
}

async function rowsOf(tx: Db, propertyTypeId: number, nodes: number[]) {
  const out = new Map<number, Row[]>()
  for (const row of await tx.q
    .selectFrom('property_value')
    .selectAll()
    .where('property_type_id', '=', propertyTypeId)
    .where('node_id', 'in', nodes)
    .where('workspace_id', 'is', null)
    .orderBy('id')
    .execute()) {
    const nodeId = Number(row.node_id)
    const list = out.get(nodeId) ?? []
    list.push({
      id: Number(row.id),
      nodeId,
      eventId: Number(row.event_id),
      propertyTypeId,
      languageId: row.language_id === null ? null : Number(row.language_id),
      segment: row.segment ?? null,
      environment: row.environment ?? null,
      isCurrent: fromDbBool(row.is_current),
      raw: row as unknown as Record<string, unknown>,
    })
    out.set(nodeId, list)
  }
  return out
}

async function servedBy(tx: Db, nodes: number[]): Promise<Map<number, Served>> {
  const yes = tx.dialect.boolValue(true) as boolean
  const out = new Map<number, Served>(
    nodes.map((id) => [id, { invariant: undefined, languages: [] }]),
  )
  for (const row of await tx.q
    .selectFrom('content_version as cv')
    .innerJoin('document_version as dv', 'dv.id', 'cv.id')
    .innerJoin('document as d', 'd.node_id', 'cv.node_id')
    .select((eb) => ['cv.node_id', eb.fn.max('cv.id').as('id')])
    .where('cv.node_id', 'in', nodes)
    .where('dv.published', '=', yes)
    .where('d.published', '=', yes)
    .groupBy('cv.node_id')
    .execute())
    (out.get(Number(row.node_id)) as Served).invariant = Number(row.id)
  for (const row of await tx.q
    .selectFrom('document_culture_variation')
    .select(['node_id', 'language_id', 'published', 'published_event_id'])
    .where('node_id', 'in', nodes)
    .orderBy('language_id')
    .execute())
    out.get(Number(row.node_id))?.languages.push({
      languageId: Number(row.language_id),
      eventId:
        fromDbBool(row.published) && row.published_event_id !== null
          ? Number(row.published_event_id)
          : undefined,
    })
  return out
}

/** The versions upgrades made, whose values no editor wrote. */
async function upgradeEvents(tx: Db, nodes: number[]): Promise<Set<number>> {
  return new Set(
    (
      await tx.q
        .selectFrom('content_version')
        .select('id')
        .where('node_id', 'in', nodes)
        .where('kind', '=', 'migrate')
        .where('workspace_id', 'is', null)
        .execute()
    ).map((r) => Number(r.id)),
  )
}

/** A version of its own for a draft that differs from what is live, its names unchanged. */
async function upgradeEvent(tx: Db, nodeId: number): Promise<number> {
  const yes = tx.dialect.boolValue(true) as boolean
  const no = tx.dialect.boolValue(false) as boolean
  const head = await tx.q
    .selectFrom('content_version')
    .select(['id', 'text'])
    .where('node_id', '=', nodeId)
    .where('workspace_id', 'is', null)
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirstOrThrow()
  await tx.q
    .updateTable('content_version')
    .set({ current: no })
    .where('node_id', '=', nodeId)
    .where('workspace_id', 'is', null)
    .execute()
  const made = await tx.q
    .insertInto('content_version')
    .values({
      node_id: nodeId,
      kind: 'migrate',
      version_date: DbDate.toDb(new Date()),
      user_id: null,
      current: yes,
      text: head.text,
      prevent_cleanup: no,
    })
    .returning('id')
    .executeTakeFirstOrThrow()
  const id = Number(made.id)
  await tx.q.insertInto('document_version').values({ id, published: no }).execute()
  const names = await tx.q
    .selectFrom('content_version_culture_variation')
    .select(['language_id', 'name', 'date', 'available_user_id'])
    .where('version_id', '=', Number(head.id))
    .execute()
  if (names.length > 0)
    await tx.q
      .insertInto('content_version_culture_variation')
      .values(
        names.map((n) => ({
          ...n,
          version_id: id,
          date: n.date === null ? null : DbDate.toDb(DbDate.fromDb(n.date) as Date),
        })) as never,
      )
      .execute()
  for (const table of ['document', 'document_culture_variation'] as const)
    await tx.q.updateTable(table).set({ edited: yes }).where('node_id', '=', nodeId).execute()
  return id
}

/**
 * Runs `fn` holding the content tree where a property's language setting is changing, as its
 * items are written with it. Taken before the transaction, as a page write takes it: inside
 * one, each would wait for the other.
 */
export async function holdingItems<T>(
  db: Db,
  changing: ReadonlyArray<{
    type: { key?: string | undefined; alias: string }
    properties: ReadonlyArray<{ key?: string | undefined; alias: string; variesByCulture: boolean }>
  }>,
  fn: () => Promise<T>,
): Promise<T> {
  const named = (a: { key?: string | undefined; alias: string }, key: string, alias: string) =>
    a.key?.toLowerCase() === key.toLowerCase() || a.alias.toLowerCase() === alias.toLowerCase()
  const changes = (
    await db.q
      .selectFrom('property_type as p')
      .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['n.unique_id as type_key', 'ct.alias as type_alias'])
      .select(['p.unique_id', 'p.alias', 'p.variations'])
      .where('ct.workspace_id', 'is', null)
      .execute()
  ).some((row) =>
    changing.some(
      ({ type, properties }) =>
        named(type, String(row.type_key), String(row.type_alias)) &&
        properties.some(
          (p) =>
            named(p, String(row.unique_id), String(row.alias)) &&
            p.variesByCulture !== variesByCulture(Number(row.variations)),
        ),
    ),
  )
  return changes ? db.locks.withLock(Locks.ContentTree, fn) : fn()
}

/** How many items hold different values of a property in two languages or more: each keeps one. */
export async function itemsLosingLanguages(db: Db, propertyTypeId: number): Promise<number> {
  const value = sql<string>`COALESCE(text_value, varchar_value, CAST(int_value AS TEXT), CAST(decimal_value AS TEXT), CAST(date_value AS TEXT))`
  const row = await db.q
    .selectFrom((eb) =>
      eb
        .selectFrom('property_value')
        .select('node_id')
        .where('property_type_id', '=', propertyTypeId)
        .where('is_current', '=', db.dialect.boolValue(true) as boolean)
        .where('language_id', 'is not', null)
        .where(value, 'is not', null)
        .groupBy(['node_id', 'segment', 'environment'])
        .having(sql<number>`COUNT(DISTINCT ${value})`, '>', 1)
        .as('items'),
    )
    .select(({ fn }) => fn.count<number>('node_id').distinct().as('n'))
    .executeTakeFirst()
  return Number(row?.n ?? 0)
}
