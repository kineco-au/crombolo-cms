/**
 * Site search for visitors (story 140): what a page puts in the index, from
 * its published values only, and the query a results page runs. The indexer
 * that writes backoffice search rows writes these too (`search.ts`), from the
 * same queue. docs/search.md.
 */
import {
  allowedInside,
  countsAsked,
  foldTag,
  ObjectTypes,
  type SearchAccess,
  type SiteSearchAnswer,
  type SiteSearchEntry,
  type SiteSearchLevel,
  type SiteSearchQuery,
  SiteSearchRefused,
  type SiteSearchText,
  SiteSearchUnavailable,
  siteSearchRefusal,
  variesByCulture,
} from '@crombolo/core'
import type { Db } from './database.ts'
import { DbDate, fromDbBool } from './dialect.ts'
import { dictionaryWords } from './dictionary-words.ts'
import { rowsAsTypesAre } from './language-carry.ts'
import { sql } from './query.ts'
import { publishedValueRows } from './repositories/documents.ts'
import { parseTags } from './repositories/tags.ts'
import { hiddenElementProperties, queuePagesForSearch } from './search.ts'
import {
  databaseSiteSearch,
  isInDatabase,
  type SearchProviders,
  searchProvidersOf,
  setDefaultSiteSearch,
} from './search-providers.ts'
import { searchTerms, searchWords, valueText } from './search-text.ts'
import { markSiteSearchReload } from './site-search-reload.ts'

export type { SiteSearchEntry, SiteSearchHit, SiteSearchText } from '@crombolo/core'

/** A site search over the database (`databaseSiteSearch`). */
export type SiteSearchOptions = SiteSearchQuery

const TAGS_EDITOR = 'Umbraco.Tags'

const LEVELS: readonly SiteSearchLevel[] = ['high', 'normal', 'low']

const folded = (texts: readonly string[]) => texts.flatMap(searchWords).join(' ')

/**
 * What the site-search index holds for a page: a row per published culture,
 * or one invariant row, from the values that culture shows visitors. Nothing
 * for a page that is unpublished or trashed, whose type `hasTemplate` says has
 * no template (it has no address) or is left out of site search, or for anything not a page.
 * A property marked `site-search = false` or `searchable = false` is left out,
 * here and inside blocks.
 */
export async function siteEntriesFor(
  db: Db,
  nodeId: number,
  hasTemplate?: (typeAlias: string) => boolean,
): Promise<SiteSearchEntry[]> {
  const node = await db.q
    .selectFrom('node as n')
    .innerJoin('content as c', 'c.node_id', 'n.id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .innerJoin('document as d', 'd.node_id', 'n.id')
    .select([
      'n.node_object_type',
      'n.trashed',
      'c.content_type_id',
      'ct.site_search',
      'ct.site_settings',
      'ct.is_element',
      'd.published',
      'ct.alias',
    ])
    .where('n.id', '=', nodeId)
    .executeTakeFirst()
  if (
    !node ||
    String(node.node_object_type) !== ObjectTypes.Document ||
    fromDbBool(node.trashed) ||
    !fromDbBool(node.published) ||
    !fromDbBool(node.site_search) ||
    fromDbBool(node.site_settings) ||
    fromDbBool(node.is_element) ||
    hasTemplate?.(node.alias) === false
  )
    return []

  const invariant = await db.q
    .selectFrom('content_version as cv')
    .innerJoin('document_version as dv', 'dv.id', 'cv.id')
    .select(['cv.id', 'cv.text', 'cv.version_date'])
    .where('cv.node_id', '=', nodeId)
    .where('dv.published', '=', db.dialect.boolValue(true) as boolean)
    .orderBy('cv.id', 'desc')
    .limit(1)
    .executeTakeFirst()
  if (!invariant) return []
  const cultures = (
    await db.q
      .selectFrom('document_culture_variation as dcv')
      .innerJoin('language as l', 'l.id', 'dcv.language_id')
      .leftJoin('content_version as cv', 'cv.id', 'dcv.published_event_id')
      .select([
        'cv.version_date',
        'dcv.language_id',
        'l.iso_code',
        'dcv.published_event_id',
        'dcv.published_name',
        'dcv.name',
      ])
      .where('dcv.node_id', '=', nodeId)
      .where('dcv.published', '=', db.dialect.boolValue(true) as boolean)
      .execute()
  ).map((row) => ({
    languageId: Number(row.language_id),
    culture: String(row.iso_code).toLowerCase(),
    eventId: Number(row.published_event_id ?? 0),
    name: String(row.published_name ?? row.name ?? ''),
    publishedAt: DbDate.fromDb(row.version_date ?? invariant.version_date)?.toISOString(),
  }))

  const latest = Math.max(Number(invariant.id), ...cultures.map((c) => c.eventId))
  const history = (
    await db.q
      .selectFrom('property_value as pv')
      .innerJoin('property_type as p', 'p.id', 'pv.property_type_id')
      .leftJoin('data_type as dt', 'dt.node_id', 'p.data_type_id')
      .select([
        'dt.editor_alias',
        'pv.id',
        'pv.event_id',
        'pv.property_type_id',
        'pv.language_id',
        'pv.segment',
        'pv.varchar_value',
        'pv.text_value',
        'p.alias',
        'p.site_search',
        'p.variations',
        'pv.int_value',
        'pv.decimal_value',
        'pv.date_value',
      ])
      .where('pv.node_id', '=', nodeId)
      .where('pv.workspace_id', 'is', null)
      .where('pv.event_id', '<=', latest)
      .where('p.retired_at', 'is', null)
      .where('p.searchable', '=', db.dialect.boolValue(true))
      .where('p.site_search', '<>', 'off')
      .orderBy('pv.id')
      .execute()
  ).map((row) => ({
    eventId: Number(row.event_id),
    propertyTypeId: Number(row.property_type_id),
    languageId: row.language_id === null ? null : Number(row.language_id),
    segment: (row.segment as string | null) ?? null,
    text: row.text_value ?? row.varchar_value,
    raw: row,
    varies: variesByCulture(Number(row.variations)),
    tagsOf: row.editor_alias === TAGS_EDITOR ? String(row.alias) : undefined,
    level: (LEVELS as readonly string[]).includes(String(row.site_search))
      ? (String(row.site_search) as SiteSearchLevel)
      : 'normal',
  }))
  const varies = new Map(history.map((row) => [row.propertyTypeId, row.varies]))
  const languages = await db.q
    .selectFrom('language')
    .select(['id', 'iso_code', 'is_default'])
    .orderBy('id')
    .execute()
  const defaultLanguage = languages.find((language) => fromDbBool(language.is_default))
  // Story 599: what was written before a property varied, or stopped varying, by language.
  const shown = rowsAsTypesAre(
    publishedValueRows(history, Number(invariant.id), cultures).filter(
      (row) => row.segment === null,
    ),
    (id) => varies.get(id),
    {
      languageIds: cultures.map((c) => c.languageId),
      defaultLanguageId: defaultLanguage ? Number(defaultLanguage.id) : undefined,
    },
  ).rows
  const hidden = await hiddenElementProperties(db, true)
  const words = shown.some((row) => String(row.text ?? '').includes('{#'))
    ? await dictionaryWords(db)
    : undefined

  const entry = (
    culture: string,
    languageId: number | null,
    name: string,
    publishedAt: string | undefined,
  ): SiteSearchEntry => {
    const tags: Record<string, string[]> = {}
    const text: SiteSearchText = { name, high: [], normal: [], low: [] }
    const read = words?.(culture || null)
    for (const row of shown) {
      if (row.languageId !== null && row.languageId !== languageId) continue
      text[row.level].push(...valueText(row.text, hidden).map((t) => read?.(t) ?? t))
      if (!row.tagsOf) continue
      const held = parseTags(row.text)
        .map((tag) => tag.trim())
        .filter(Boolean)
      if (held.length > 0) tags[row.tagsOf] = [...new Set([...(tags[row.tagsOf] ?? []), ...held])]
    }
    return {
      culture,
      searchedIn: culture ? [culture] : languages.map((each) => each.iso_code.toLowerCase()),
      text,
      ...(Object.keys(tags).length > 0 ? { tags } : {}),
      ...(publishedAt ? { publishedAt } : {}),
    }
  }
  if (cultures.length === 0) {
    const publishedAt = DbDate.fromDb(invariant.version_date)?.toISOString()
    return [entry('', null, String(invariant.text ?? ''), publishedAt)]
  }
  return cultures.map((c) => entry(c.culture, c.languageId, c.name, c.publishedAt))
}

/** Replaces a page's site-search rows. */
export async function writeSiteEntries(
  tx: Db,
  nodeId: number,
  entries: readonly SiteSearchEntry[],
): Promise<void> {
  await tx.q.deleteFrom('site_search_document').where('node_id', '=', nodeId).execute()
  const indexedAt = DbDate.toDb(new Date())
  for (const entry of entries) {
    const row = await tx.q
      .insertInto('site_search_document')
      .values({
        node_id: nodeId,
        culture: entry.culture,
        name: folded([entry.text.name]),
        high: folded(entry.text.high),
        normal: folded(entry.text.normal),
        low: folded(entry.text.low),
        text: JSON.stringify(entry.text),
        indexed_at: indexedAt,
        published_at: entry.publishedAt ? DbDate.toDb(new Date(entry.publishedAt)) : null,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
    const tags = Object.entries(entry.tags ?? {}).flatMap(([property, held]) =>
      [...new Set(held.map(storedTag).filter(Boolean))].map((tag) => ({
        document_id: Number(row.id),
        property,
        tag,
      })),
    )
    if (tags.length > 0) await tx.q.insertInto('site_search_tag').values(tags).execute()
  }
}

/** A tag as the index keeps it, within what both databases index. */
const storedTag = (tag: string) => foldTag(tag).slice(0, 255)

/**
 * The visitor search over published pages. Every word of the query must be in
 * a page as a word prefix; the name counts most, then the high, normal and low
 * properties. Pages the person searching may not open are left out in the query
 * itself, so `total` counts only what they may see.
 */
export class SiteSearch {
  #db: Db

  constructor(db: Db) {
    this.#db = db
  }

  async query(term: string, options: SiteSearchOptions): Promise<SiteSearchAnswer> {
    const terms = searchTerms(term)
    if (terms.length === 0) return { total: 0, items: [] }
    const dialect = this.#db.dialect
    const types = options.types?.filter(Boolean) ?? []
    const denied = options.access?.denied ?? []
    const allowed = options.access?.allowed ?? []
    const hits = this.#db.q
      .selectFrom(dialect.siteSearchMatches(dialect.fullTextQuery(terms)).as('h'))
      .innerJoin('site_search_document as s', 's.id', 'h.row_id')
      .innerJoin('node as n', 'n.id', 's.node_id')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .where('s.culture', 'in', [options.culture.toLowerCase(), ''])
      .where('n.trashed', '=', dialect.boolValue(false) as boolean)
      .$if(types.length > 0, (q) => q.where('ct.alias', 'in', types))
      .$call((q) =>
        Object.entries(options.tags ?? {}).reduce(
          (narrowed, [property, wanted]) =>
            narrowed.where(({ exists, selectFrom }) =>
              exists(
                selectFrom('site_search_tag as t')
                  .select((eb) => eb.lit(1).as('one'))
                  .whereRef('t.document_id', '=', 's.id')
                  .where('t.property', '=', property)
                  .where('t.tag', 'in', wanted.map(storedTag)),
              ),
            ),
          q,
        ),
      )
      .$if(options.published?.from !== undefined, (q) =>
        q.where('s.published_at', '>=', options.published?.from as string),
      )
      .$if(options.published?.before !== undefined, (q) =>
        q.where('s.published_at', '<', options.published?.before as string),
      )
      // Closed: under a denied node, with no allowed node between it and the page.
      .$if(denied.length > 0, (q) =>
        q.where(({ not, exists, selectFrom }) =>
          not(
            exists(
              selectFrom('node as p')
                .select((eb) => eb.lit(1).as('one'))
                .where('p.id', 'in', denied)
                .where((eb) =>
                  eb.or([
                    eb('p.id', '=', eb.ref('n.id')),
                    eb('n.path', 'like', sql<string>`${eb.ref('p.path')} || ',%'`),
                  ]),
                )
                .$if(allowed.length > 0, (sub) =>
                  sub.where(({ not, exists, selectFrom }) =>
                    not(
                      exists(
                        selectFrom('node as q')
                          .select((eb) => eb.lit(1).as('one'))
                          .where('q.id', 'in', allowed)
                          .where((eb) =>
                            eb.or([
                              eb('q.id', '=', eb.ref('n.id')),
                              eb('n.path', 'like', sql<string>`${eb.ref('q.path')} || ',%'`),
                            ]),
                          )
                          .where((eb) =>
                            eb('q.path', 'like', sql<string>`${eb.ref('p.path')} || ',%'`),
                          ),
                      ),
                    ),
                  ),
                ),
            ),
          ),
        ),
      )
    const count = await hits.select((eb) => eb.fn.countAll().as('n')).executeTakeFirst()
    const rows = await hits
      .select(['n.unique_id as key', 's.culture', 's.text', 'h.score'])
      .orderBy('h.score', 'desc')
      .orderBy('n.id')
      .limit(options.take)
      .offset(options.skip)
      .execute()
    return {
      total: Number(count?.n ?? 0),
      items: rows.map((row) => ({
        key: String(row.key).toLowerCase(),
        culture: String(row.culture),
        score: Number(row.score),
        text: JSON.parse(String(row.text)) as SiteSearchText,
      })),
    }
  }
}

const notAnswering = new WeakSet<SearchProviders>()

/** `SearchAccess.inside`, from where the nodes are now. */
async function insideOf(
  db: Db,
  { denied, allowed }: SearchAccess,
): Promise<Record<number, number[]>> {
  if (denied.length === 0 || allowed.length === 0) return allowedInside(denied, [])
  const rows: Array<{ id: number; path: string }> = []
  for (let i = 0; i < allowed.length; i += 500)
    rows.push(
      ...(await db.q
        .selectFrom('node')
        .select(['id', 'path'])
        .where('id', 'in', allowed.slice(i, i + 500))
        .execute()),
    )
  return allowedInside(
    denied,
    rows.map((row) => ({ id: Number(row.id), path: String(row.path).split(',').map(Number) })),
  )
}

/** Asks a provider outside the database, for so long; any failure of its is `SiteSearchUnavailable`. */
async function askOutside(
  providers: SearchProviders,
  query: string,
  options: SiteSearchQuery,
): Promise<SiteSearchAnswer> {
  const { site, siteWaitMs } = providers
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const answer = await Promise.race([
      site.query(query, options),
      new Promise<never>((_, reject) => {
        timer = setTimeout(
          () => reject(new SiteSearchUnavailable(`No answer in ${siteWaitMs} ms.`)),
          siteWaitMs,
        )
      }),
    ])
    if (notAnswering.delete(providers)) providers.onSiteAnswering?.()
    return answer
  } catch (error) {
    if (error instanceof SiteSearchRefused) throw error
    if (!notAnswering.has(providers)) {
      notAnswering.add(providers)
      providers.onSiteAnswering?.(error)
    }
    if (error instanceof SiteSearchUnavailable) throw error
    throw new SiteSearchUnavailable(`Site search with ${site.name} did not answer.`, {
      cause: error,
    })
  } finally {
    clearTimeout(timer)
  }
}

/**
 * A visitor's search through whichever provider the site uses. Throws
 * `SiteSearchRefused` for a filter or counts that provider does not offer, and
 * `SiteSearchUnavailable` when one outside the database does not answer.
 */
export async function siteSearch(
  db: Db,
  query: string,
  options: SiteSearchQuery,
): Promise<SiteSearchAnswer> {
  const providers = searchProvidersOf(db)
  const { counts, ranges, problem } = countsAsked(options.counts ?? [])
  if (problem) throw new SiteSearchRefused(problem)
  const asked: SiteSearchQuery = {
    ...options,
    counts: counts.length > 0 ? counts : undefined,
    ...(ranges.length > 0 ? { countPublished: ranges } : {}),
  }
  const refusal = siteSearchRefusal(providers.site, asked)
  if (refusal) throw new SiteSearchRefused(refusal)
  if (isInDatabase(providers.site)) return providers.site.query(query, asked)
  const { access } = asked
  const language = await db.q
    .selectFrom('language')
    .select('iso_code')
    .where('is_default', '=', db.dialect.boolValue(true))
    .executeTakeFirst()
  return askOutside(providers, query, {
    ...asked,
    ...(language ? { defaultCulture: language.iso_code.toLowerCase() } : {}),
    ...(access ? { access: { ...access, inside: await insideOf(db, access) } } : {}),
  })
}

/** The Tags properties a search may filter by: those some type keeps in site search. */
export async function siteSearchTagProperties(db: Db): Promise<string[]> {
  const rows = await db.q
    .selectFrom('property_type as p')
    .innerJoin('data_type as d', 'd.node_id', 'p.data_type_id')
    .innerJoin('content_type as ct', 'ct.node_id', 'p.content_type_id')
    .innerJoin('node as n', 'n.id', 'ct.node_id')
    .select('p.alias')
    .distinct()
    .where('d.editor_alias', '=', TAGS_EDITOR)
    .where('n.node_object_type', '=', ObjectTypes.DocumentType)
    .where('p.retired_at', 'is', null)
    .where('p.searchable', '=', db.dialect.boolValue(true))
    .where('p.site_search', '<>', 'off')
    .where('ct.site_search', '=', db.dialect.boolValue(true))
    .where('ct.workspace_id', 'is', null)
    .orderBy('p.alias')
    .execute()
  return rows.map((row) => String(row.alias))
}

/** Empties site search and queues every page, so it fills again from what is published. */
export async function clearSiteSearch(db: Db): Promise<void> {
  const provider = searchProvidersOf(db).site
  if (!isInDatabase(provider)) await provider.clear?.()
  await db.transaction(async (tx) => {
    if (isInDatabase(provider)) await tx.q.deleteFrom('site_search_document').execute()
    await queuePagesForSearch(tx)
    await markSiteSearchReload(tx)
  })
}

setDefaultSiteSearch((db) =>
  databaseSiteSearch(db, {
    write: writeSiteEntries,
    query: (on, query, options) => new SiteSearch(on).query(query, options),
  }),
)
