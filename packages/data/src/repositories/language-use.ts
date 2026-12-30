/** What uses a language, which goes with it when it is deleted (stories 838, 839). */
import {
  ContentVariation,
  ENVIRONMENT_VARIATION,
  FILE_VALUE_EDITORS,
  fileAddress,
  ObjectTypes,
} from '@crombolo/core'
import { blocksNameLanguage, withoutBlockLanguage } from '../block-languages.ts'
import type { Db } from '../database.ts'
import { fromDbBool } from '../dialect.ts'
import { fieldIn } from '../kept-bases.ts'
import { inChunks } from '../read-ahead.ts'
import { WORKSPACE_DICTIONARY, WorkspaceFileRepository } from './workspace-files.ts'
import { draftOver, type StagedChange, stagedOf, WorkspaceRepository } from './workspaces.ts'

const PAGES: readonly string[] = [
  ObjectTypes.Document,
  ObjectTypes.WorkspaceDocument,
  ObjectTypes.DocumentBlueprint,
  ObjectTypes.WorkspaceDocumentBlueprint,
]
const LIBRARY: readonly string[] = [ObjectTypes.Element, ObjectTypes.WorkspaceElement]
const MEDIA: readonly string[] = [ObjectTypes.Media, ObjectTypes.WorkspaceMedia]
const LIVE: readonly string[] = [ObjectTypes.Document, ObjectTypes.Element]
/** What `content_type.variations` is for a type that varies by language. */
export const BY_LANGUAGE = [
  ContentVariation.Culture,
  ContentVariation.Culture | ENVIRONMENT_VARIATION,
]

export interface LanguageUse {
  pages: number
  pagesLive: number
  libraryItems: number
  libraryItemsLive: number
  media: number
  /** Files nothing else names, which leave the store. */
  files: number
  words: number
  hostNames: number
  schedules: number
  groups: string[]
  /** Pages and Library items live in no other language, by name. */
  takenDown: string[]
  /** User groups with no other language. */
  leftWithout: string[]
}

/** The same with what a deletion needs: `seen` stands for all of it, and changes with any of it. */
export interface LanguageHoldings {
  use: LanguageUse
  seen: string
  /** What is live in it alone, by node. */
  liveAlone: number[]
  /** Every file its values name, and those only they do. */
  named: string[]
  files: string[]
  nodeIds: number[]
}

const chunked = async <T>(ids: readonly number[], read: (some: number[]) => Promise<T[]>) => {
  const out: T[] = []
  for (const some of inChunks(ids)) out.push(...(await read(some)))
  return out
}

/** Every item with a name or a value in it, in Main, its history, the bin or a workspace. */
async function itemsIn(db: Db, languageId: number) {
  const ids = new Set<number>()
  const add = (rows: ReadonlyArray<{ node_id: unknown }>) => {
    for (const row of rows) ids.add(Number(row.node_id))
  }
  for (const table of ['document_culture_variation', 'workspace_document_culture'] as const)
    add(
      await db.q
        .selectFrom(table)
        .select('node_id')
        .where('language_id', '=', languageId)
        .where('name', '<>', '')
        .execute(),
    )
  add(
    await db.q
      .selectFrom('property_value')
      .select('node_id')
      .distinct()
      .where('language_id', '=', languageId)
      .execute(),
  )
  add(
    await db.q
      .selectFrom('content_version_culture_variation as c')
      .innerJoin('content_version as v', 'v.id', 'c.version_id')
      .select('v.node_id')
      .distinct()
      .where('c.language_id', '=', languageId)
      .where('c.name', '<>', '')
      .execute(),
  )
  return chunked(
    [...ids].sort((a, b) => a - b),
    (some) =>
      db.q
        .selectFrom('node')
        .select(['id', 'node_object_type as kind'])
        .where('id', 'in', some)
        .orderBy('id')
        .execute(),
  )
}

/** What Main serves in it, and whether another language serves it too. */
async function liveIn(db: Db, languageId: number) {
  const yes = db.dialect.boolValue(true) as boolean
  const rows = await db.q
    .selectFrom('document_culture_variation as d')
    .innerJoin('node as n', 'n.id', 'd.node_id')
    .innerJoin('content as c', 'c.node_id', 'n.id')
    .innerJoin('content_type as t', 't.node_id', 'c.content_type_id')
    .select((eb) => [
      'n.id',
      'n.node_object_type as kind',
      'n.trashed',
      'd.name',
      'd.published_name',
      'n.text',
      eb
        .exists(
          eb
            .selectFrom('document_culture_variation as o')
            .select('o.id')
            .whereRef('o.node_id', '=', 'd.node_id')
            .where('o.language_id', '<>', languageId)
            .where('o.published', '=', yes),
        )
        .as('elsewhere'),
    ])
    .where('d.language_id', '=', languageId)
    .where('d.published', '=', yes)
    .where('n.node_object_type', 'in', [...LIVE])
    // One whose type no longer varies is served as a whole, whatever its languages say.
    .where('t.variations', 'in', BY_LANGUAGE)
    .orderBy('n.path')
    .execute()
  return rows.map((row) => ({
    id: Number(row.id),
    page: String(row.kind) === ObjectTypes.Document,
    trashed: fromDbBool(row.trashed),
    alone: !fromDbBool(row.elsewhere),
    name: String(row.published_name || row.name || row.text || ''),
  }))
}

const BATCH = 5_000

/** The files its values name, and those no other value does: of any language, version or workspace. */
async function filesIn(db: Db, languageId: number): Promise<{ named: string[]; files: string[] }> {
  const rows = (own: boolean, after: number) =>
    db.q
      .selectFrom('property_value as v')
      .innerJoin('property_type as p', 'p.id', 'v.property_type_id')
      .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
      .select(['v.id', 'v.varchar_value', 'v.text_value'])
      .where('d.editor_alias', 'in', [...FILE_VALUE_EDITORS])
      .where('v.id', '>', after)
      .where((eb) =>
        own
          ? eb('v.language_id', '=', languageId)
          : eb.or([eb('v.language_id', 'is', null), eb('v.language_id', '<>', languageId)]),
      )
      .orderBy('v.id')
      .limit(BATCH)
      .execute()
  const each = async (own: boolean, take: (src: string) => void) => {
    for (let after = 0; ; ) {
      const some = await rows(own, after)
      for (const row of some) {
        const src = fileAddress(row.varchar_value ?? row.text_value)
        if (src) take(src)
      }
      if (some.length < BATCH) return
      after = Number(some.at(-1)?.id)
    }
  }
  const named = new Set<string>()
  await each(true, (src) => named.add(src))
  const files = new Set(named)
  if (named.size > 0) await each(false, (src) => files.delete(src))
  return { named: [...named], files: [...files].sort() }
}

/** Everything using a language, earlier versions, the recycle bin and open workspaces among it. */
export async function languageHoldings(db: Db, languageId: number): Promise<LanguageHoldings> {
  const items = await itemsIn(db, languageId)
  const live = await liveIn(db, languageId)
  const { named, files } = await filesIn(db, languageId)
  const rows = async (table: 'domain' | 'content_schedule') =>
    (
      await db.q
        .selectFrom(table)
        .select('id')
        .where('language_id', '=', languageId)
        .orderBy('id')
        .execute()
    ).map((row) => Number(row.id))
  const hostNames = await rows('domain')
  const schedules = await rows('content_schedule')
  const words = await db.q
    .selectFrom('dictionary_text')
    .select(['dictionary_key', 'value'])
    .where('language_id', '=', languageId)
    .where('value', '<>', '')
    .orderBy('dictionary_key')
    .execute()
  const groups = await db.q
    .selectFrom('user_group_language as gl')
    .innerJoin('user_group as g', 'g.id', 'gl.user_group_id')
    .select((eb) => [
      'g.id',
      'g.name',
      'g.has_access_to_all_languages as every',
      eb
        .exists(
          eb
            .selectFrom('user_group_language as o')
            .select('o.user_group_id')
            .whereRef('o.user_group_id', '=', 'g.id')
            .where('o.language_id', '<>', languageId),
        )
        .as('others'),
    ])
    .where('gl.language_id', '=', languageId)
    .orderBy('g.name')
    .execute()
  // The newest of its values and names, so an edit to an item counted already is seen too.
  const newest = [
    await db.q
      .selectFrom('property_value')
      .select((eb) => [eb.fn.countAll().as('n'), eb.fn.max('id').as('last')])
      .where('language_id', '=', languageId)
      .executeTakeFirst(),
    await db.q
      .selectFrom('content_version_culture_variation')
      .select((eb) => [eb.fn.countAll().as('n'), eb.fn.max('id').as('last')])
      .where('language_id', '=', languageId)
      .executeTakeFirst(),
  ].map((row) => [Number(row?.n ?? 0), Number(row?.last ?? 0)])
  const of = (kinds: readonly string[]) => items.filter((i) => kinds.includes(String(i.kind)))
  const served = live.filter((item) => !item.trashed)
  const alone = served.filter((item) => item.alone)
  const without = groups.filter((g) => !fromDbBool(g.every) && !fromDbBool(g.others))
  const use: LanguageUse = {
    pages: of(PAGES).length,
    pagesLive: served.filter((item) => item.page).length,
    libraryItems: of(LIBRARY).length,
    libraryItemsLive: served.filter((item) => !item.page).length,
    media: of(MEDIA).length,
    files: files.length,
    words: words.length,
    hostNames: hostNames.length,
    schedules: schedules.length,
    groups: groups.map((g) => String(g.name)),
    takenDown: alone.map((item) => item.name),
    leftWithout: without.map((g) => String(g.name)),
  }
  const seen = new Bun.CryptoHasher('sha256')
    .update(
      JSON.stringify([
        use,
        items.map((i) => Number(i.id)),
        served.map((item) => item.id),
        files,
        words.map((w) => [String(w.dictionary_key), w.value]),
        hostNames,
        schedules,
        groups.map((g) => Number(g.id)),
        newest,
      ]),
    )
    .digest('hex')
    .slice(0, 32)
  return {
    use,
    seen,
    liveAlone: live.filter((item) => item.alone).map((item) => item.id),
    named,
    files,
    nodeIds: items.map((i) => Number(i.id)),
  }
}

/** A workspace no longer changed by hand, which holds a language: `at` where it is scheduled. */
export interface LanguageHeldBy {
  key: string
  name: string
  state: 'waiting' | 'approved' | 'scheduled'
}

/** Each item's words in one language, as a dictionary file has them. */
const wordsIn = (text: string | null, isoCode: string) =>
  new Map(
    (text ?? '').split('\n').flatMap((line) => {
      const item = dictionaryLine(line)
      const own = item?.translations.find((t) => sameIso(t.isoCode, isoCode))
      return item && own?.translation ? [[item.key, own.translation] as const] : []
    }),
  )

interface DictionaryLine {
  key: string
  translations: Array<{ isoCode: string; translation: string }>
}

const dictionaryLine = (line: string): DictionaryLine | undefined => {
  if (!line.trim()) return undefined
  try {
    const item = JSON.parse(line) as DictionaryLine
    return item.key && Array.isArray(item.translations) ? item : undefined
  } catch {
    return undefined
  }
}

export const sameIso = (a: string | null | undefined, b: string): boolean =>
  typeof a === 'string' && a.toLowerCase() === b.toLowerCase()

/** A dictionary file without one language's words. Pure. */
export const dictionaryWithout = (text: string, isoCode: string): string =>
  text
    .split('\n')
    .map((line) => {
      const item = dictionaryLine(line)
      const kept = item?.translations.filter((t) => !sameIso(t.isoCode, isoCode))
      return item && kept && kept.length < item.translations.length
        ? JSON.stringify({ ...item, translations: kept })
        : line
    })
    .join('\n')

export const entriesWithout = <T extends { culture: string | null }>(
  entries: readonly T[],
  iso: string,
) => entries.filter((entry) => !sameIso(entry.culture, iso))

/** What `draftOver` said of an item, as it says it once a language is gone. Pure. */
function overWithout(over: string, iso: string): string {
  const [values, names] = JSON.parse(over) as [
    Array<[string, string | null, string | null, string | null, unknown]>,
    Array<[string | null, string]>,
  ]
  const kept = (culture: string | null) => culture === null || !sameIso(culture, iso)
  return draftOver({
    values: values.flatMap(([alias, culture, segment, environment, value]) =>
      kept(culture)
        ? [{ alias, culture, segment, environment, value: withoutBlockLanguage(value, iso) }]
        : [],
    ),
    variants: names.flatMap(([culture, name]) => (kept(culture) ? [{ culture, name }] : [])),
  })
}

/** What a change staged from another site keeps beside its items, without one language. Pure. */
export function stagedWithout(change: StagedChange, iso: string): StagedChange {
  return {
    ...change,
    ...(change.schedules
      ? {
          schedules: change.schedules.map((page) => ({
            ...page,
            entries: entriesWithout(page.entries, iso),
          })),
        }
      : {}),
    ...(change.drafts
      ? {
          drafts: change.drafts.map((draft) => ({
            ...draft,
            over: overWithout(draft.over, iso),
            values: draft.values.flatMap((v) =>
              v.culture !== null && sameIso(v.culture, iso)
                ? []
                : [{ ...v, value: withoutBlockLanguage(v.value, iso) }],
            ),
            variants: draft.variants.filter((v) => v.culture === null || !sameIso(v.culture, iso)),
          })),
        }
      : {}),
    ...(change.bases
      ? {
          bases: Object.fromEntries(
            Object.entries(change.bases).map(([page, fields]) => [
              page,
              Object.fromEntries(
                Object.entries(fields).flatMap(([field, value]) =>
                  fieldIn(field, iso) ? [] : [[field, withoutBlockLanguage(value, iso)]],
                ),
              ),
            ]),
          ),
        }
      : {}),
  }
}

/** The open workspaces sent for approval or scheduled that hold anything in a language. */
export async function languageHeldBy(
  db: Db,
  language: { id: number; isoCode: string },
): Promise<LanguageHeldBy[]> {
  const sent = (await new WorkspaceRepository(db).all()).filter((w) => w.state === 'open' && w.sent)
  if (sent.length === 0) return []
  const ids = sent.map((w) => w.id)
  const held = new Set<number>()
  const add = (rows: ReadonlyArray<{ workspace_id: unknown }>) => {
    for (const row of rows) held.add(Number(row.workspace_id))
  }
  for (const table of ['property_value', 'workspace_document_culture', 'content_schedule'] as const)
    add(
      await db.q
        .selectFrom(table)
        .select('workspace_id')
        .distinct()
        .where('workspace_id', 'in', ids)
        .where('language_id', '=', language.id)
        .execute(),
    )
  add(
    await db.q
      .selectFrom('document_culture_variation as d')
      .innerJoin('node as n', 'n.id', 'd.node_id')
      .select('n.workspace_id')
      .distinct()
      .where('n.workspace_id', 'in', ids)
      .where('d.language_id', '=', language.id)
      .execute(),
  )
  for (const table of ['content_version_culture_variation', 'content_version_language'] as const)
    add(
      await db.q
        .selectFrom('content_version')
        .select('workspace_id')
        .distinct()
        .where('workspace_id', 'in', ids)
        .where('id', 'in', (eb) =>
          eb.selectFrom(table).select('version_id').where('language_id', '=', language.id),
        )
        .execute(),
    )
  for (const row of await sharedBlockRows(db, language.isoCode, ids))
    if (row.workspace_id !== null) held.add(Number(row.workspace_id))
  const files = new WorkspaceFileRepository(db)
  for (const id of ids.filter((id) => !held.has(id))) {
    const [changed] = await files.changes(id, WORKSPACE_DICTIONARY)
    // One whose words are lost is never published as it is, so it holds nothing.
    if (changed && !changed.lost) {
      const [was, now] = [changed.base, changed.now].map((t) => wordsIn(t, language.isoCode))
      if (JSON.stringify([...(was ?? [])].sort()) !== JSON.stringify([...(now ?? [])].sort()))
        held.add(id)
    }
    const row = await db.q
      .selectFrom('workspace')
      .select('staged_changes')
      .where('id', '=', id)
      .executeTakeFirst()
    for (const change of stagedOf(row?.staged_changes).stagedChanges ?? [])
      if (JSON.stringify(stagedWithout(change, language.isoCode)) !== JSON.stringify(change))
        held.add(id)
  }
  return sent
    .filter((w) => held.has(w.id))
    .map((w) => ({
      key: w.key,
      name: w.name,
      state: w.goLive ? 'scheduled' : w.approvedAt ? 'approved' : 'waiting',
    }))
}

/** The shared values whose blocks have something in a language, everywhere or in these workspaces. */
export async function sharedBlockRows(db: Db, isoCode: string, workspaces?: readonly number[]) {
  const named = `%${isoCode.toLowerCase()}%`
  const rows = await db.q
    .selectFrom('property_value')
    .select(['id', 'node_id', 'workspace_id', 'text_value'])
    .where('language_id', 'is', null)
    .where('text_value', 'like', '%contentData%')
    .where((eb) => eb(eb.fn<string>('lower', ['text_value']), 'like', named))
    .$if(workspaces !== undefined, (q) => q.where('workspace_id', 'in', [...(workspaces ?? [])]))
    .orderBy('id')
    .execute()
  return rows.filter((row) => blocksNameLanguage(row.text_value, isoCode))
}

const some = (n: number, one: string, many = `${one}s`) =>
  n === 0 ? [] : [`${n} ${n === 1 ? one : many}`]

const listed = (parts: readonly string[]) =>
  parts.length < 2 ? (parts[0] ?? '') : `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}`

/** Why a language may not be deleted, or undefined where nothing uses it. Pure. */
export function languageUseWords(name: string, use: LanguageUse): string | undefined {
  const parts = [
    ...some(use.pages, 'page'),
    ...some(use.libraryItems, 'Library item'),
    ...some(use.media, 'media item'),
    ...some(use.words, 'dictionary word'),
    ...some(use.hostNames, 'host name'),
    ...some(use.schedules, 'schedule'),
    ...(use.groups.length > 0
      ? [
          `the user group${use.groups.length === 1 ? '' : 's'} ${listed(use.groups.map((g) => `"${g}"`))}`,
        ]
      : []),
  ]
  if (parts.length === 0) return undefined
  const versions = use.pages + use.libraryItems + use.media > 0
  return `${name} is used by ${listed(parts)}.${versions ? ' Earlier versions and the recycle bin count.' : ''}`
}

/** Why one held by workspaces may not be deleted yet, naming them only to an administrator. Pure. */
export function languageHeldWords(name: string, heldBy?: readonly LanguageHeldBy[]): string {
  if (!heldBy)
    return `${name} can’t be deleted yet: a workspace sent for approval or scheduled has changes in it.`
  const named = heldBy.map((w) => `"${w.name}"`)
  return `${name} can’t be deleted yet: the workspace${named.length === 1 ? '' : 's'} ${listed(named)} ${named.length === 1 ? 'has' : 'have'} changes in it.`
}
