/**
 * Story 599: what existing items hold of a property that starts or stops varying by
 * language, written again under the new setting as the type is saved: the draft, and what
 * is live. What was written before stays, for the history.
 */
import { fileAddress, normaliseUuid, ObjectTypes, variesByCulture } from '@crombolo/core'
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
import { fileOwners } from './media-access.ts'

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
    const media = await mediaAmong(tx, nodes)
    const held = property.varies ? await filesHeld(tx, rows) : new Map<string, number>()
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
        // A language's own file is back, though the one all shared since was changed (story 581).
        if (property.varies && media.has(nodeId)) keepOwn(plan, group, defaultLanguageId, held)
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

/**
 * Story 628: the items of a type that starts varying by language become the default
 * language's, in Main and in each workspace that changed them: their name is its name, and
 * what is live is live in it. One that varied before keeps each language's, and the default
 * one takes what was renamed or published in between. Before the values, which are carried
 * by the languages an item is live in.
 */
export async function carryTypeLanguage(tx: Db, contentTypeId: number): Promise<void> {
  const yes = tx.dialect.boolValue(true) as boolean
  const language = await tx.q
    .selectFrom('language')
    .select('id')
    .where('is_default', '=', yes)
    .executeTakeFirst()
  if (!language) return
  const languageId = Number(language.id)
  for (let after = 0; ; ) {
    const nodes = (
      await tx.q
        .selectFrom('content')
        .select('node_id')
        .where('content_type_id', '=', contentTypeId)
        .where('node_id', '>', after)
        .orderBy('node_id')
        .limit(BATCH)
        .execute()
    ).map((r) => Number(r.node_id))
    if (nodes.length === 0) return
    after = nodes.at(-1) as number
    await nameShared(tx, nodes, languageId)
    await nameInWorkspaces(tx, nodes, languageId)
    await queueForSearch(tx, nodes)
  }
}

async function nameShared(tx: Db, nodes: number[], languageId: number): Promise<void> {
  const yes = tx.dialect.boolValue(true) as boolean
  const no = tx.dialect.boolValue(false) as boolean
  const documents = await tx.q
    .selectFrom('document')
    .select(['node_id', 'published', 'edited'])
    .where('node_id', 'in', nodes)
    .execute()
  const heads = new Map<number, number>()
  const lives = new Map<number, number>()
  for (const row of await tx.q
    .selectFrom('content_version as cv')
    .innerJoin('document_version as dv', 'dv.id', 'cv.id')
    .select((eb) => ['cv.node_id', 'dv.published', eb.fn.max('cv.id').as('id')])
    .where('cv.node_id', 'in', nodes)
    .where('cv.workspace_id', 'is', null)
    .groupBy(['cv.node_id', 'dv.published'])
    .execute()) {
    const id = Number(row.node_id)
    heads.set(id, Math.max(heads.get(id) ?? 0, Number(row.id)))
    if (fromDbBool(row.published)) lives.set(id, Number(row.id))
  }
  // What an open workspace began from, which its merge compares names with.
  const bases = (
    await tx.q
      .selectFrom('workspace_document')
      .select(['node_id', 'base_event_id'])
      .where('node_id', 'in', nodes)
      .where('base_event_id', 'is not', null)
      .execute()
  ).map((r) => ({ nodeId: Number(r.node_id), eventId: Number(r.base_event_id) }))
  const texts = await unnamed(tx, [
    ...heads.values(),
    ...lives.values(),
    ...bases.map((b) => b.eventId),
  ])
  const held = new Map<number, Map<number, string>>()
  for (const row of await tx.q
    .selectFrom('document_culture_variation')
    .select(['node_id', 'language_id', 'name'])
    .where('node_id', 'in', nodes)
    .execute()) {
    const of = held.get(Number(row.node_id)) ?? new Map<number, string>()
    held.set(Number(row.node_id), of.set(Number(row.language_id), String(row.name ?? '')))
  }
  const names = new Map<number, Map<number, string>>()
  const published: Array<{ version_id: number; language_id: number }> = []
  const added: Array<Insertable<CoreTables['document_culture_variation']>> = []
  const down: number[] = []
  for (const document of documents) {
    const nodeId = Number(document.node_id)
    const languages = held.get(nodeId) ?? new Map<number, string>()
    const live = fromDbBool(document.published) ? lives.get(nodeId) : undefined
    if (live === undefined && languages.size > 0) down.push(nodeId)
    const head = heads.get(nodeId)
    // Written while it was shared, as a version of a page in languages names each.
    const draftName = head === undefined ? undefined : texts.get(head)
    const liveName = live === undefined ? undefined : texts.get(live)
    if (draftName === undefined && liveName === undefined) continue
    const set = {
      ...(draftName === undefined ? {} : { name: draftName }),
      available: yes,
      ...(liveName === undefined
        ? {}
        : { published: yes, published_event_id: live as number, published_name: liveName }),
      edited: document.edited as boolean,
    }
    if (languages.has(languageId))
      await tx.q
        .updateTable('document_culture_variation')
        .set(set)
        .where('node_id', '=', nodeId)
        .where('language_id', '=', languageId)
        .execute()
    else
      added.push({
        node_id: nodeId,
        language_id: languageId,
        name: draftName ?? liveName ?? null,
        available: yes,
        edited: document.edited as boolean,
        published: liveName === undefined ? no : yes,
        published_event_id: liveName === undefined ? null : (live as number),
        published_name: liveName ?? null,
      })
    if (head !== undefined && draftName !== undefined)
      names.set(head, new Map([...languages, [languageId, draftName]]))
    if (live !== undefined && liveName !== undefined) {
      if (live !== head) names.set(live, new Map([...languages, [languageId, liveName]]))
      published.push({ version_id: live, language_id: languageId })
    }
  }
  if (down.length > 0)
    await tx.q
      .updateTable('document_culture_variation')
      .set({ published: no })
      .where('node_id', 'in', down)
      .execute()
  if (added.length > 0) await tx.q.insertInto('document_culture_variation').values(added).execute()
  for (const { nodeId, eventId } of bases) {
    const name = texts.get(eventId)
    if (name !== undefined && !names.has(eventId))
      names.set(eventId, new Map([...(held.get(nodeId) ?? []), [languageId, name]]))
  }
  await writeNames(tx, names)
  for (let i = 0; i < published.length; i += 200)
    await tx.q
      .insertInto('content_version_language')
      .values(published.slice(i, i + 200))
      .onConflict((conflict) => conflict.columns(['version_id', 'language_id']).doNothing())
      .execute()
}

async function nameInWorkspaces(tx: Db, nodes: number[], languageId: number): Promise<void> {
  const yes = tx.dialect.boolValue(true) as boolean
  const rows = await tx.q
    .selectFrom('workspace_document')
    .selectAll()
    .where('node_id', 'in', nodes)
    .execute()
  if (rows.length === 0) return
  const at = (workspaceId: unknown, nodeId: unknown) => `${Number(workspaceId)}|${Number(nodeId)}`
  const held = new Map<string, Map<number, string>>()
  for (const row of await tx.q
    .selectFrom('workspace_document_culture')
    .select(['workspace_id', 'node_id', 'language_id', 'name'])
    .where('node_id', 'in', nodes)
    .execute()) {
    const id = at(row.workspace_id, row.node_id)
    const of = held.get(id) ?? new Map<number, string>()
    held.set(id, of.set(Number(row.language_id), String(row.name ?? '')))
  }
  const heads = new Map(
    (
      await tx.q
        .selectFrom('content_version')
        .select((eb) => ['workspace_id', 'node_id', eb.fn.max('id').as('id')])
        .where('node_id', 'in', nodes)
        .where('workspace_id', 'is not', null)
        .groupBy(['workspace_id', 'node_id'])
        .execute()
    ).map((r) => [at(r.workspace_id, r.node_id), Number(r.id)] as const),
  )
  const unnamedHeads = await unnamed(tx, [...heads.values()])
  const texts = await textsOf(tx, [
    ...heads.values(),
    ...rows.flatMap((r) =>
      [r.base_event_id, r.published_event_id].flatMap((id) => (id === null ? [] : [Number(id)])),
    ),
  ])
  const names = new Map<number, Map<number, string>>()
  for (const row of rows) {
    const id = at(row.workspace_id, row.node_id)
    const languages = held.get(id) ?? new Map<number, string>()
    const head = heads.get(id)
    const renamed = head === undefined ? undefined : unnamedHeads.get(head)
    if (languages.size > 0 && renamed === undefined) continue
    const base = row.base_event_id === null ? undefined : Number(row.base_event_id)
    const name = renamed ?? (base === undefined ? undefined : texts.get(base))
    if (name === undefined) continue
    const live = row.published_event_id === null ? undefined : Number(row.published_event_id)
    const set = {
      name,
      available: yes,
      published: row.published,
      edited: row.edited,
      published_event_id: live ?? null,
      published_name: live === undefined ? null : (texts.get(live) ?? name),
    }
    const workspaceId = Number(row.workspace_id)
    if (languages.has(languageId))
      await tx.q
        .updateTable('workspace_document_culture')
        .set(set)
        .where('workspace_id', '=', workspaceId)
        .where('node_id', '=', Number(row.node_id))
        .where('language_id', '=', languageId)
        .execute()
    else
      await tx.q
        .insertInto('workspace_document_culture')
        .values({
          ...set,
          workspace_id: workspaceId,
          node_id: Number(row.node_id),
          language_id: languageId,
          base_published: row.base_published,
          base_published_event_id: null,
        })
        .execute()
    if (head !== undefined && renamed !== undefined)
      names.set(head, new Map([...languages, [languageId, renamed]]))
  }
  await writeNames(tx, names)
}

async function textsOf(tx: Db, versions: readonly number[]): Promise<Map<number, string>> {
  const out = new Map<number, string>()
  const ids = [...new Set(versions)]
  for (let i = 0; i < ids.length; i += 500)
    for (const row of await tx.q
      .selectFrom('content_version')
      .select(['id', 'text'])
      .where('id', 'in', ids.slice(i, i + 500))
      .execute())
      out.set(Number(row.id), String(row.text ?? ''))
  return out
}

/** The name of each of these versions that names no language. */
async function unnamed(tx: Db, versions: readonly number[]): Promise<Map<number, string>> {
  const out = await textsOf(tx, versions)
  const ids = [...out.keys()]
  for (let i = 0; i < ids.length; i += 500)
    for (const row of await tx.q
      .selectFrom('content_version_culture_variation')
      .select('version_id')
      .where('version_id', 'in', ids.slice(i, i + 500))
      .execute())
      out.delete(Number(row.version_id))
  return out
}

async function writeNames(tx: Db, names: ReadonlyMap<number, ReadonlyMap<number, string>>) {
  const date = DbDate.toDb(new Date())
  const rows = [...names].flatMap(([version_id, of]) =>
    [...of].map(([language_id, name]) => ({ version_id, language_id, name, date })),
  )
  for (let i = 0; i < rows.length; i += 200)
    await tx.q
      .insertInto('content_version_culture_variation')
      .values(rows.slice(i, i + 200))
      .execute()
}

interface Plan {
  retire: number[]
  revive: number[]
  write: Written[]
}

const latestOf = <T>(rows: readonly T[]) => rows.at(-1)
const inLanguage = (rows: readonly Row[], languageId: number | null) =>
  rows.filter((r) => r.languageId === languageId)

/** Main until now: each of the item's languages takes the text. */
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
      : [{ languageId: defaultLanguageId, eventId: served.invariant }]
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

/** Each language but the default writes what it last held, not what all shared since. */
function keepOwn(
  plan: Plan,
  rows: readonly Row[],
  defaultLanguageId: number,
  held: ReadonlyMap<string, number>,
): void {
  for (const each of plan.write) {
    if (each.languageId === null || each.languageId === defaultLanguageId) continue
    const own = latestOf(inLanguage(rows, each.languageId))
    if (!own || !holdsValue(own)) continue
    const src = fileAddress(own.raw.varchar_value ?? own.raw.text_value)
    if (src === null || !src.startsWith('/media/') || held.has(src)) each.from = own
  }
}

/** The files these rows name that an item still answers for. */
async function filesHeld(tx: Db, rows: ReadonlyMap<number, Row[]>): Promise<Map<string, number>> {
  const named = [...rows.values()].flatMap((of) =>
    of.flatMap((row) => fileAddress(row.raw.varchar_value ?? row.raw.text_value) ?? []),
  )
  return fileOwners(
    tx,
    named.filter((src) => src.startsWith('/media/')),
  )
}

async function mediaAmong(tx: Db, nodes: number[]): Promise<Set<number>> {
  const rows = await tx.q
    .selectFrom('node')
    .select('id')
    .where('id', 'in', nodes)
    .where('node_object_type', '=', ObjectTypes.Media)
    .execute()
  return new Set(rows.map((row) => Number(row.id)))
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

/** Runs `fn` with no page, media item, Library item or member saved meanwhile. */
export const holdingEveryItem = <T>(db: Db, fn: () => Promise<T>): Promise<T> =>
  [Locks.MemberTree, Locks.ContentTree, Locks.MediaTree].reduce<() => Promise<T>>(
    (inner, lock) => () => db.locks.withLock(lock, inner),
    fn,
  )()

/**
 * Runs `fn` holding the content tree where the language setting of a type or of a property is
 * changing, as its items are written with it. Taken before the transaction, as a page write takes it: inside
 * one, each would wait for the other.
 */
export async function holdingItems<T>(
  db: Db,
  changing: ReadonlyArray<{
    type: { key?: string | undefined; alias: string; variesByCulture: boolean }
    properties: ReadonlyArray<{ key?: string | undefined; alias: string; variesByCulture: boolean }>
  }>,
  fn: () => Promise<T>,
  /** Whether items are written with it whatever these say. */
  written = false,
): Promise<T> {
  type Changing = (typeof changing)[number]
  const types = await db.q
    .selectFrom('content_type as ct')
    .innerJoin('node as n', 'n.id', 'ct.node_id')
    .select(['n.unique_id', 'n.node_object_type', 'ct.alias', 'ct.variations'])
    .where('ct.workspace_id', 'is', null)
    .execute()
  const low = (value: unknown) => String(value).toLowerCase()
  const typesBy = new Map<string, Set<Changing>>()
  const propertiesBy = new Map<string, Set<Changing['properties'][number]>>()
  const put = <T>(by: Map<string, Set<T>>, name: string, one: T) => {
    const there = by.get(name)
    if (there) there.add(one)
    else by.set(name, new Set([one]))
  }
  for (const one of changing) {
    if (one.type.key) put(typesBy, `key ${low(one.type.key)}`, one)
    put(typesBy, `alias ${low(one.type.alias)}`, one)
    for (const p of one.properties) if (p.key) put(propertiesBy, low(p.key), p)
  }
  /** Those changing that a stored type is, by its key or its alias. */
  const named = (key: unknown, alias: unknown) => [
    ...(typesBy.get(`key ${low(key)}`) ?? []),
    ...(typesBy.get(`alias ${low(alias)}`) ?? []),
  ]
  const starts = types.some(
    (row) =>
      !variesByCulture(Number(row.variations)) &&
      named(row.unique_id, row.alias).some(({ type }) => type.variesByCulture),
  )
  const changes = (
    await db.q
      .selectFrom('property_type as p')
      .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
      .innerJoin('node as n', 'n.id', 'ct.node_id')
      .select(['n.unique_id as type_key', 'ct.alias as type_alias'])
      .select(['p.unique_id', 'p.alias', 'p.variations'])
      .where('ct.workspace_id', 'is', null)
      .execute()
  ).some((row) => {
    const varies = variesByCulture(Number(row.variations))
    const [key, alias] = [low(row.unique_id), low(row.alias)]
    // By its key alone too: one moved from another type (story 928).
    for (const p of propertiesBy.get(key) ?? []) if (p.variesByCulture !== varies) return true
    return named(row.type_key, row.type_alias).some(({ properties }) =>
      properties.some(
        (p) => p.variesByCulture !== varies && (low(p.key ?? '') === key || low(p.alias) === alias),
      ),
    )
  })
  if (written) return holdingEveryItem(db, fn)
  if (!starts && !changes) return fn()
  const items = () => db.locks.withLock(Locks.ContentTree, fn)
  // Media first, as whatever takes both does.
  const media = types.some(
    (row) =>
      normaliseUuid(String(row.node_object_type)) === ObjectTypes.MediaType &&
      named(row.unique_id, row.alias).length > 0,
  )
  return media ? db.locks.withLock(Locks.MediaTree, items) : items()
}

/** What Main's items hold as last saved. */
export const currentValues = (db: Db) =>
  db.q
    .selectFrom('property_value as pv')
    .where('pv.is_current', '=', db.dialect.boolValue(true) as boolean)
    .where('pv.workspace_id', 'is', null)

/**
 * What Main's live pages and Library items show visitors: the latest row of each value up to what
 * is published, shared or in its language (`publishedValueRows`).
 */
export function liveValues(db: Db) {
  const yes = db.dialect.boolValue(true) as boolean
  const no = db.dialect.boolValue(false) as boolean
  const published = sql<number>`CASE WHEN pv.language_id IS NULL THEN cv.id ELSE dcv.published_event_id END`
  return db.q
    .selectFrom('property_value as pv')
    .innerJoin('node as pn', 'pn.id', 'pv.node_id')
    .innerJoin('document as pd', 'pd.node_id', 'pv.node_id')
    .innerJoin('content_version as cv', 'cv.node_id', 'pv.node_id')
    .innerJoin('document_version as dv', 'dv.id', 'cv.id')
    .leftJoin('document_culture_variation as dcv', (join) =>
      join
        .onRef('dcv.node_id', '=', 'pv.node_id')
        .onRef('dcv.language_id', '=', 'pv.language_id')
        .on('dcv.published', '=', yes),
    )
    .where('pn.trashed', '=', no)
    .where('pd.published', '=', yes)
    .where('dv.published', '=', yes)
    .where('pv.workspace_id', 'is', null)
    .whereRef('pv.event_id', '<=', published)
    .where((eb) =>
      eb.not(
        eb.exists(
          eb
            .selectFrom('property_value as later')
            .select('later.id')
            .whereRef('later.node_id', '=', 'pv.node_id')
            .whereRef('later.property_type_id', '=', 'pv.property_type_id')
            .where('later.workspace_id', 'is', null)
            .where(sql<boolean>`COALESCE(later.language_id, 0) = COALESCE(pv.language_id, 0)`)
            .where(sql<boolean>`COALESCE(later.segment, '') = COALESCE(pv.segment, '')`)
            .where(sql<boolean>`COALESCE(later.environment, '') = COALESCE(pv.environment, '')`)
            .whereRef('later.event_id', '<=', published)
            .where((or) =>
              or.or([
                or('later.event_id', '>', or.ref('pv.event_id')),
                or.and([
                  or('later.event_id', '=', or.ref('pv.event_id')),
                  or('later.id', '>', or.ref('pv.id')),
                ]),
              ]),
            ),
        ),
      ),
    ) as unknown as ReturnType<typeof currentValues>
}

/** Main's items holding different values of these properties in two languages or more, a row for each environment's. */
export function losingLanguages(
  values: ReturnType<typeof currentValues>,
  propertyTypeIds: readonly number[],
) {
  const value = sql<string>`COALESCE(pv.text_value, pv.varchar_value, CAST(pv.int_value AS TEXT), CAST(pv.decimal_value AS TEXT), CAST(pv.date_value AS TEXT))`
  return values
    .select(['pv.node_id', 'pv.property_type_id'])
    .where('pv.property_type_id', 'in', propertyTypeIds)
    .where('pv.language_id', 'is not', null)
    .where(value, 'is not', null)
    .groupBy(['pv.node_id', 'pv.property_type_id', 'pv.segment', 'pv.environment'])
    .having(sql<number>`COUNT(DISTINCT ${value})`, '>', 1)
}

/** How many items hold different values of a property in two languages or more: each keeps one. */
export async function itemsLosingLanguages(db: Db, propertyTypeId: number): Promise<number> {
  const row = await db.q
    .selectFrom(losingLanguages(currentValues(db), [propertyTypeId]).as('items'))
    .select(({ fn }) => fn.count<number>('node_id').distinct().as('n'))
    .executeTakeFirst()
  return Number(row?.n ?? 0)
}
