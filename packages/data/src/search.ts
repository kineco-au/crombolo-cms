/**
 * The backoffice search index: what a write queues, how the indexer turns a
 * queued item into rows, and the two indexes the back office shows. The
 * same indexer writes a page's site-search rows (`site-search.ts`). docs/search.md.
 */
import {
  type BackofficeIndexName,
  type BackofficeSearchEntry,
  type BackofficeSearchHit,
  type BackofficeSearchProvider,
  isNamed,
  ObjectTypes,
  type SiteSearchEntry,
  type SiteSearchPage,
  type SiteSearchProvider,
  variesByCulture,
} from '@crombolo/core'
import type { Db } from './database.ts'
import { fromDbBool } from './dialect.ts'
import { dictionaryWords } from './dictionary-words.ts'
import { type Expression, now, rowLock, sql } from './query.ts'
import {
  type DatabaseBackofficeSearch,
  forgetSearchRemovals,
  isInDatabase,
  pendingSearchRemovals,
  postponeSearchRemoval,
  type SearchProviders,
  type SearchRemoval,
  searchItemFor,
  searchProvidersOf,
} from './search-providers.ts'
import { escapeLike, searchWords, type UnsearchableProperty, valueText } from './search-text.ts'
import { siteEntriesFor } from './site-search.ts'
import {
  markSiteSearchReload,
  type SiteSearchState,
  settleSiteSearchReload,
  siteSearchState,
} from './site-search-reload.ts'

/** How long indexing runs on SQLite before it pauses, and for how long, to let another writer in. */
export const INDEX_YIELD_EVERY_MS = 200
export const INDEX_YIELD_MS = 100

/** Umbraco's names for the two backoffice indexes, which the dashboard shows. */
export type SearchIndexName = BackofficeIndexName

export interface SearchIndexDefinition {
  name: SearchIndexName
  objectTypes: readonly string[]
}

export const SEARCH_INDEXES: readonly SearchIndexDefinition[] = [
  {
    name: 'InternalIndex',
    objectTypes: [ObjectTypes.Document, ObjectTypes.Media],
  },
  { name: 'MembersIndex', objectTypes: [ObjectTypes.Member] },
]

const INDEXED_TYPES: readonly string[] = SEARCH_INDEXES.flatMap((index) => index.objectTypes)

const INDEX_TYPE: Record<string, string> = {
  [ObjectTypes.Document]: 'content',
  [ObjectTypes.Media]: 'media',
  [ObjectTypes.Member]: 'member',
}

/** Queues the rows a select of `node_id, generation, queued_at` answers, bumping any already queued. */
async function enqueue(db: Db, rows: Expression<unknown>): Promise<void> {
  await db.q
    .insertInto('search_index_queue')
    .columns(['node_id', 'generation', 'queued_at'])
    .expression(rows)
    .onConflict((oc) =>
      oc.column('node_id').doUpdateSet((eb) => ({
        generation: eb('search_index_queue.generation', '+', 1),
        queued_at: eb.ref('excluded.queued_at'),
        outside_failed_at: null,
      })),
    )
    .execute()
}

/** Every node of these object types, as rows to queue. */
function nodesOfTypes(db: Db, objectTypes: readonly string[], ids?: readonly number[]) {
  return db.q
    .selectFrom('node')
    .select((eb) => ['id', eb.lit(1).as('generation'), now(db).as('queued_at')])
    .$if(ids !== undefined, (q) => q.where('id', 'in', ids ?? []))
    .where('node_object_type', 'in', objectTypes)
}

/**
 * Queues items for the indexer. Called inside the write's own transaction, so
 * the queue row commits with the change or not at all. Ids of anything that is
 * not a page, media item or member are ignored.
 */
export async function queueForSearch(db: Db, nodeIds: Iterable<number>): Promise<void> {
  const ids = [...new Set(nodeIds)]
  if (ids.length === 0) return
  for (let i = 0; i < ids.length; i += 500) {
    await enqueue(db, nodesOfTypes(db, INDEXED_TYPES, ids.slice(i, i + 500)))
  }
}

/** Queues every item of these content types, and of the types composing them. */
export async function queueContentTypesForSearch(
  db: Db,
  contentTypeNodeIds: Iterable<number>,
): Promise<void> {
  const types = new Set(contentTypeNodeIds)
  let frontier = [...types]
  while (frontier.length > 0) {
    const children = await db.q
      .selectFrom('content_type_composition')
      .select('child_content_type_id as id')
      .where('parent_content_type_id', 'in', frontier)
      .execute()
    frontier = children.map((row) => Number(row.id)).filter((id) => !types.has(id))
    for (const id of frontier) types.add(id)
  }
  if (types.size === 0) return
  await enqueue(
    db,
    db.q
      .selectFrom('content')
      .select((eb) => ['node_id', eb.lit(1).as('generation'), now(db).as('queued_at')])
      .where('content_type_id', 'in', [...types]),
  )
}

/**
 * Queues the items whose values name these dictionary items as `{#name}`, whose
 * words in the index change with the item's (story 297).
 */
export async function queueDictionaryWordsForSearch(
  db: Db,
  names: Iterable<string>,
): Promise<void> {
  const patterns = [...new Set([...names].map((name) => name.toLowerCase()))].map(
    (name) => `%{#${escapeLike(name)}}%`,
  )
  if (patterns.length === 0) return
  const rows = await db.q
    .selectFrom('property_value')
    .select('node_id')
    .distinct()
    .where('is_current', '=', db.dialect.boolValue(true) as boolean)
    .where((eb) =>
      eb.or(
        patterns.flatMap((pattern) => [
          sql<boolean>`lower(${eb.ref('text_value')}) like ${pattern} escape '\\'`,
          sql<boolean>`lower(${eb.ref('varchar_value')}) like ${pattern} escape '\\'`,
        ]),
      ),
    )
    .execute()
  await queueForSearch(
    db,
    rows.map((row) => Number(row.node_id)),
  )
}

/**
 * Queues every page, media item and member. An element type's properties are
 * read inside blocks wherever they are used, which no query can narrow.
 */
export async function queueEverythingForSearch(db: Db): Promise<void> {
  await enqueue(db, nodesOfTypes(db, INDEXED_TYPES))
}

/** Queues every page: what filling site search again needs. */
export async function queuePagesForSearch(db: Db): Promise<void> {
  await enqueue(db, nodesOfTypes(db, [ObjectTypes.Document]))
}

/** One row of `search_document`: an item in one culture, '' when invariant. */
export type SearchEntry = BackofficeSearchEntry

export interface SearchIndexStats {
  documentCount: number
  fieldCount: number
  /** Items queued and not yet indexed. */
  pending: number
}

export type SearchHit = BackofficeSearchHit

/** How many queued items are given to a provider outside the database at a time. */
const OUTSIDE_BATCH = 50

/** `unasked`: the provider did not answer, or was no longer asked, so it is owed the item still. */
type Told = 'told' | 'refused' | 'unasked'

/**
 * Queues every page for site search (story 629). What visitors find now stays until each is
 * indexed again, or until a provider that fills a second index has all of them.
 */
export async function reloadSiteSearch(db: Db): Promise<void> {
  await searchProvidersOf(db).site.refill?.()
  await db.transaction(async (tx) => {
    await queuePagesForSearch(tx)
    await markSiteSearchReload(tx)
  })
}

/** Whether a run still asks the providers outside the database, and how many items they took. */
interface OutsideRun {
  asking: boolean
  answered: number
}

export class SearchIndex {
  #db: Db
  #hasTemplate?: (typeAlias: string) => boolean

  /** `hasTemplate` says which page types have an address: the rest stay out of site search. */
  constructor(db: Db, options: { hasTemplate?: (typeAlias: string) => boolean } = {}) {
    this.#db = db
    this.#hasTemplate = options.hasTemplate
  }

  static definition(name: string): SearchIndexDefinition | undefined {
    return SEARCH_INDEXES.find((index) => index.name.toLowerCase() === name.toLowerCase())
  }

  /**
   * Indexes up to `limit` queued items, oldest first, and returns how many it
   * indexed. Each item is its own transaction, claimed by locking its node, then its queue row:
   * a second indexer passes over it, and a write queueing it again bumps the
   * generation, so the row outlives this run and the item is indexed once more.
   *
   * A provider outside the database (story 273) is written first, outside the
   * transaction, so a slow service holds no write lock. If it fails, the database's
   * own index is written all the same and the row stays for that provider alone, behind
   * the items it has not missed; nothing more is asked of it in this run (story 596).
   */
  async indexQueued(limit = 200): Promise<number> {
    return (await this.#indexSome(limit, { asking: true, answered: 0 })).indexed
  }

  /** `progressed` counts what changed in the queue, so a run knows when to stop. */
  async #indexSome(
    limit: number,
    run: OutsideRun,
  ): Promise<{ indexed: number; progressed: number }> {
    const providers = searchProvidersOf(this.#db)
    const outside = {
      backoffice: isInDatabase(providers.backoffice) ? undefined : providers.backoffice,
      site: isInDatabase(providers.site) ? undefined : providers.site,
    }
    if (run.asking) await this.#forgetRemoved(providers, outside)
    const queued = await this.#db.q
      .selectFrom('search_index_queue')
      .select(['node_id', 'generation', 'outside_failed_at'])
      .$if(!run.asking, (q) => q.where('outside_failed_at', 'is', null))
      .orderBy((eb) => eb.case().when('outside_failed_at', 'is', null).then(0).else(1).end())
      .orderBy('outside_failed_at')
      .orderBy('queued_at')
      .orderBy('node_id')
      .limit(limit)
      .execute()
    let indexed = 0
    let progressed = 0
    let since = Date.now()
    const isOutside = Boolean(outside.backoffice || outside.site)
    let told = new Map<number, Told>()
    for (const [at, row] of queued.entries()) {
      // SQLite has one writer at a time: a pause now and then lets a waiting one in, so a
      // long run of indexing never starves a save or a command (its busy handler retries
      // up to 100ms apart).
      if (this.#db.dialect.name === 'sqlite' && Date.now() - since >= INDEX_YIELD_EVERY_MS) {
        await Bun.sleep(INDEX_YIELD_MS)
        since = Date.now()
      }
      const nodeId = Number(row.node_id)
      const generation = Number(row.generation)
      const missedBefore = row.outside_failed_at !== null
      if (isOutside && at % OUTSIDE_BATCH === 0)
        told = await this.#tellOutside(
          queued.slice(at, at + OUTSIDE_BATCH).map((next) => Number(next.node_id)),
          outside,
          run,
          providers,
        )
      const outcome = isOutside ? (told.get(nodeId) ?? 'unasked') : 'told'
      if (missedBefore && outcome === 'unasked') continue
      const done = await this.#db.transaction(async (tx) => {
        // The node before its queue row, the order a delete takes them in (its cascade
        // reaches the queue last): taken the other way round, the two deadlock (story 701).
        const live = await tx.q
          .selectFrom('node')
          .select('id')
          .where('id', '=', nodeId)
          .$call(rowLock(tx, 'key share skip locked'))
          .execute()
        if (live.length === 0) return false
        const claimed = await tx.q
          .selectFrom('search_index_queue')
          .select('node_id')
          .where('node_id', '=', nodeId)
          .where('generation', '=', generation)
          .$call(rowLock(tx, 'update skip locked'))
          .execute()
        if (claimed.length === 0) return false
        const item = { id: nodeId }
        if (!missedBefore && isInDatabase<SearchEntry>(providers.backoffice))
          await providers.backoffice.writeIn(tx, item, await entriesFor(tx, nodeId))
        if (!missedBefore && isInDatabase<SiteSearchEntry>(providers.site))
          await providers.site.writeIn(
            tx,
            item,
            await siteEntriesFor(tx, nodeId, this.#hasTemplate),
          )
        if (outcome === 'told')
          await tx.q
            .deleteFrom('search_index_queue')
            .where('node_id', '=', nodeId)
            .where('generation', '=', generation)
            .execute()
        else
          await tx.q
            .updateTable('search_index_queue')
            // One it was not asked about keeps its place, ahead of any it refused.
            .set((eb) => ({
              outside_failed_at:
                outcome === 'refused' ? now(tx) : sql<string>`${eb.ref('queued_at')}`,
            }))
            .where('node_id', '=', nodeId)
            .where('generation', '=', generation)
            .execute()
        return true
      })
      if (done && outcome === 'told') indexed++
      if (done && (outcome === 'told' || !missedBefore)) progressed++
    }
    if (outside.site && run.asking && progressed === 0) await settleSiteSearchReload(this.#db)
    return { indexed, progressed }
  }

  /**
   * Gives these items to the providers outside the database, and says how each went. One that
   * fails is taken to be down, and nothing more is asked of it in this run; a page that a
   * provider writing many at once refuses holds up no other.
   */
  async #tellOutside(
    nodeIds: readonly number[],
    outside: { backoffice?: BackofficeSearchProvider; site?: SiteSearchProvider },
    run: OutsideRun,
    providers: SearchProviders,
  ): Promise<Map<number, Told>> {
    const told = new Map<number, Told>()
    const pages: SiteSearchPage[] = []
    const { backoffice, site } = outside
    for (const nodeId of nodeIds) {
      if (!run.asking) break
      const item = await searchItemFor(this.#db, nodeId)
      const page =
        item && site && item.kind === 'document'
          ? { item, entries: await siteEntriesFor(this.#db, nodeId, this.#hasTemplate) }
          : undefined
      const entries = item && backoffice ? await entriesFor(this.#db, nodeId) : []
      try {
        if (item) await backoffice?.write(item, entries)
        if (page && site?.writeAll) pages.push(page)
        else if (page) await site?.write(page.item, page.entries)
        told.set(nodeId, 'told')
        run.answered++
      } catch (error) {
        providers.onError?.(error, { provider: outsideName(outside), key: item?.key })
        told.set(nodeId, 'refused')
        run.asking = false
      }
    }
    if (pages.length === 0 || !site?.writeAll) return told
    try {
      for (const { id, error } of await site.writeAll(pages)) {
        told.set(id, 'refused')
        const key = pages.find((page) => page.item.id === id)?.item.key
        providers.onError?.(new Error(error), { provider: site.name, key })
      }
    } catch (error) {
      providers.onError?.(error, { provider: site.name })
      for (const page of pages) told.set(page.item.id, 'unasked')
      run.answered -= pages.length
      run.asking = false
    }
    return told
  }

  /**
   * Has a site search provider with no index for this site filled (story 596): one named for
   * the first time, or whose service lost what it had.
   */
  async prepareSite(): Promise<void> {
    const { site } = searchProvidersOf(this.#db)
    if ((await site.prepared?.()) === 'missing') await reloadSiteSearch(this.#db)
  }

  /**
   * Tells the providers outside the database what was deleted; the database cascaded
   * already. One that fails goes behind the others, and the rest wait for the next run.
   */
  async #forgetRemoved(
    providers: SearchProviders,
    outside: { backoffice?: BackofficeSearchProvider; site?: SiteSearchProvider },
  ): Promise<void> {
    for (;;) {
      const removals = await pendingSearchRemovals(this.#db, 200)
      if (removals.length === 0) return
      const done: number[] = []
      let failed: SearchRemoval | undefined
      for (const removal of removals) {
        const item = { id: removal.nodeId, key: removal.key, kind: removal.kind }
        try {
          await outside.backoffice?.remove(item)
          if (removal.kind === 'document') await outside.site?.remove(item)
          done.push(removal.id)
        } catch (error) {
          providers.onError?.(error, { provider: outsideName(outside), key: removal.key })
          failed = removal
          break
        }
      }
      await forgetSearchRemovals(this.#db, done)
      if (failed) return postponeSearchRemoval(this.#db, failed)
    }
  }

  /** Indexes until nothing is queued. For tests and the command line. */
  async indexAll(): Promise<number> {
    let total = 0
    let run: OutsideRun = { asking: true, answered: 0 }
    for (;;) {
      const { indexed, progressed } = await this.#indexSome(200, run)
      total += indexed
      if (progressed > 0) continue
      // It answered for some items before it failed on one: the rest are worth asking about.
      if (run.asking || run.answered === 0) return total
      run = { asking: true, answered: 0 }
    }
  }

  /**
   * Queues every item the index covers. The database index keeps answering
   * meanwhile; a provider that clears first starts again from nothing.
   */
  async rebuild(index: SearchIndexDefinition): Promise<void> {
    const providers = searchProvidersOf(this.#db)
    await providers.backoffice.clear?.(index.name)
    if (index.name === 'InternalIndex')
      await (providers.site.refill ? providers.site.refill() : providers.site.clear?.())
    await this.#db.transaction(async (tx) => {
      await enqueue(tx, nodesOfTypes(tx, index.objectTypes))
      if (index.name === 'InternalIndex') await markSiteSearchReload(tx)
    })
  }

  async stats(index: SearchIndexDefinition): Promise<SearchIndexStats> {
    const stored = await searchProvidersOf(this.#db).backoffice.stats(index.name)
    return { ...stored, pending: await this.pending(index) }
  }

  /** How many of its items wait to be indexed. */
  async pending(index: SearchIndexDefinition): Promise<number> {
    const { backoffice } = searchProvidersOf(this.#db)
    const pending = await this.#db.q
      .selectFrom('search_index_queue as q')
      .innerJoin('node as n', 'n.id', 'q.node_id')
      .select((eb) => eb.fn.countAll().as('n'))
      .where('n.node_object_type', 'in', index.objectTypes)
      // What only site search's provider is still owed is already in this index.
      .$if(isInDatabase(backoffice), (q) => q.where('q.outside_failed_at', 'is', null))
      .executeTakeFirst()
    return Number(pending?.n ?? 0)
  }

  /** The key of every match, best first, for a list only some of which may be told (story 994). */
  async matchingKeys(
    index: SearchIndexDefinition,
    term: string,
    culture?: string,
  ): Promise<string[]> {
    const provider = searchProvidersOf(this.#db).backoffice
    if (!isInDatabase(provider))
      return everyKey((paging) => provider.query(index.name, term, { ...paging, culture }))
    const hits = (provider as DatabaseBackofficeSearch).sqlMatches(term, culture)
    if (!hits) return []
    const rows = await this.#db.q
      .selectFrom(hits.as('h'))
      .innerJoin('node as n', 'n.id', 'h.node_id')
      .select('n.unique_id as key')
      .where('n.node_object_type', 'in', index.objectTypes)
      .orderBy('h.score', 'desc')
      .orderBy('n.id')
      .execute()
    return rows.map((row) => String(row.key))
  }

  /** What Search indexes searches: every stored field of each matching item, best first. */
  async query(
    index: SearchIndexDefinition,
    term: string,
    paging: { skip: number; take: number; culture?: string },
  ): Promise<{ total: number; items: SearchHit[] }> {
    const found = await searchProvidersOf(this.#db).backoffice.query(index.name, term, paging)
    // A provider outside the database may hold what was deleted since it last heard.
    const keys = found.items.map((hit) => hit.key.toLowerCase())
    if (keys.length === 0) return found
    const present = new Set(
      (
        await this.#db.q
          .selectFrom('node')
          .select('unique_id')
          .where('unique_id', 'in', keys)
          .execute()
      ).map((row) => String(row.unique_id).toLowerCase()),
    )
    return {
      total: found.total,
      items: found.items.filter((hit) => present.has(hit.key.toLowerCase())),
    }
  }
}

/** The most matches read of a provider that answers a page at a time. */
const MOST_KEYS = 10_000
const KEYS_AT_ONCE = 100

/** The keys a paged search finds, all of its pages read one after the other. */
export async function everyKey(
  query: (paging: { skip: number; take: number }) => Promise<{
    total: number
    items: ReadonlyArray<{ key: string }>
  }>,
): Promise<string[]> {
  const keys: string[] = []
  for (let skip = 0; skip < MOST_KEYS; skip += KEYS_AT_ONCE) {
    const { total, items } = await query({ skip, take: KEYS_AT_ONCE })
    keys.push(...items.map((item) => item.key))
    if (items.length === 0 || skip + KEYS_AT_ONCE >= total) break
  }
  return keys
}

const outsideName = (outside: { backoffice?: { name: string }; site?: { name: string } }) =>
  [outside.backoffice?.name, outside.site?.name].filter(Boolean).join(', ')

const folded = (texts: readonly string[]) => texts.flatMap(searchWords).join(' ')

/**
 * The element-type properties marked `searchable = false`, by type key and
 * alias, for the blocks inside a value. A property a composition contributes
 * counts on every type composing it, which is the key a block carries.
 */
function unsearchableElementProperties(db: Db): Promise<UnsearchableProperty> {
  return hiddenElementProperties(db, false)
}

/**
 * The properties marked `searchable = false`, and with `siteSearch` those whose
 * site search is `off` too, as a test by type key and alias: what a block's
 * text is checked against. Shared with site search.
 */
export async function hiddenElementProperties(
  db: Db,
  siteSearch: boolean,
): Promise<UnsearchableProperty> {
  const rows = await db.q
    .selectFrom('property_type as p')
    .select(['p.content_type_id as type_id', 'p.alias'])
    .where((eb) => {
      const unsearchable = eb('p.searchable', '=', db.dialect.boolValue(false))
      return siteSearch ? eb.or([unsearchable, eb('p.site_search', '=', 'off')]) : unsearchable
    })
    .where('p.retired_at', 'is', null)
    .execute()
  if (rows.length === 0) return () => false
  const composedBy = new Map<number, number[]>()
  for (const row of await db.q
    .selectFrom('content_type_composition')
    .select(['parent_content_type_id as parent', 'child_content_type_id as child'])
    .execute())
    composedBy.set(Number(row.parent), [
      ...(composedBy.get(Number(row.parent)) ?? []),
      Number(row.child),
    ])
  const keys = new Map<number, string>()
  for (const row of await db.q
    .selectFrom('node as n')
    .innerJoin('content_type as ct', 'ct.node_id', 'n.id')
    .select(['n.id', 'n.unique_id'])
    .execute())
    keys.set(Number(row.id), String(row.unique_id).toLowerCase())
  const hidden = new Set<string>()
  for (const row of rows) {
    const seen = new Set<number>()
    const pending = [Number(row.type_id)]
    while (pending.length > 0) {
      const id = pending.pop() as number
      if (seen.has(id)) continue
      seen.add(id)
      hidden.add(`${keys.get(id)}|${row.alias}`)
      pending.push(...(composedBy.get(id) ?? []))
    }
  }
  return (typeKey, alias) => hidden.has(`${typeKey.toLowerCase()}|${alias}`)
}

/**
 * What the index holds for an item, from its current (draft) values: a row per
 * culture it has a name in, each carrying the invariant values too, or one
 * invariant row. Retired properties are left out, and so is sensitive member
 * data, which a search must not reveal to somebody who cannot see it. Trashed
 * items are kept and filtered when searched, so the recycle bin is searchable.
 */
export async function entriesFor(db: Db, nodeId: number): Promise<SearchEntry[]> {
  const node = await db.q
    .selectFrom('node as n')
    .innerJoin('content as c', 'c.node_id', 'n.id')
    .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
    .select([
      'n.id',
      'n.unique_id',
      'n.text',
      'n.path',
      'n.node_object_type',
      'n.trashed',
      'ct.alias as type_alias',
      'ct.variations',
    ])
    .where('n.id', '=', nodeId)
    .executeTakeFirst()
  if (!node || !INDEXED_TYPES.includes(String(node.node_object_type))) return []

  const values = await db.q
    .selectFrom('property_value as pv')
    .innerJoin('property_type as p', 'p.id', 'pv.property_type_id')
    .leftJoin('language as l', 'l.id', 'pv.language_id')
    .leftJoin('member_property_type as mpt', 'mpt.property_type_id', 'p.id')
    .select(['p.alias', 'l.iso_code', 'pv.varchar_value', 'pv.text_value'])
    .where('pv.node_id', '=', nodeId)
    .where('pv.is_current', '=', db.dialect.boolValue(true) as boolean)
    .where('p.retired_at', 'is', null)
    .where('p.searchable', '=', db.dialect.boolValue(true))
    .where((eb) =>
      eb.or([
        eb('mpt.is_sensitive', 'is', null),
        eb('mpt.is_sensitive', '=', db.dialect.boolValue(false) as boolean),
      ]),
    )
    .orderBy('p.sort_order')
    .orderBy('p.id')
    .execute()
  const unsearchable = await unsearchableElementProperties(db)
  // A text naming a dictionary item is found by the item's words, in each culture.
  const words = values.some((row) =>
    String(row.text_value ?? row.varchar_value ?? '').includes('{#'),
  )
    ? await dictionaryWords(db)
    : undefined
  const named = await db.q
    .selectFrom('content_version as cv')
    .innerJoin('content_version_culture_variation as cvcv', 'cvcv.version_id', 'cv.id')
    .innerJoin('language as l', 'l.id', 'cvcv.language_id')
    .select(['l.iso_code', 'cvcv.name'])
    .where('cv.node_id', '=', nodeId)
    .where('cv.current', '=', db.dialect.boolValue(true) as boolean)
    .orderBy('l.iso_code')
    .execute()
  // A media item is found in the languages it is in (story 581).
  const media = String(node.node_object_type) === ObjectTypes.Media
  const names = named.filter(
    (row) => !media || (variesByCulture(Number(node.variations)) && isNamed(row.name)),
  )
  const extraNames: string[] = []
  const extraFields: Record<string, string[]> = {}
  if (String(node.node_object_type) === ObjectTypes.Member) {
    const member = await db.q
      .selectFrom('member')
      .select(['email', 'login_name'])
      .where('node_id', '=', nodeId)
      .executeTakeFirst()
    if (member) {
      extraNames.push(String(member.email), String(member.login_name))
      extraFields.email = [String(member.email)]
      extraFields.loginName = [String(member.login_name)]
    }
  }

  const textOf = (culture: string | null) => {
    const fields: Record<string, string[]> = {}
    const read = words?.(culture)
    for (const row of values) {
      const iso = row.iso_code === null || row.iso_code === undefined ? null : String(row.iso_code)
      if (iso !== null && iso.toLowerCase() !== culture?.toLowerCase()) continue
      const texts = valueText(row.text_value ?? row.varchar_value, unsearchable).map(
        (text) => read?.(text) ?? text,
      )
      if (texts.length === 0) continue
      const name = iso ? `${String(row.alias)}_${iso.toLowerCase()}` : String(row.alias)
      fields[name] = [...(fields[name] ?? []), ...texts]
    }
    return fields
  }

  const base = (culture: string, name: string): SearchEntry => {
    const valueFields = textOf(culture || null)
    const fields: Record<string, string[]> = {
      __NodeId: [String(node.id)],
      __Key: [String(node.unique_id)],
      __IndexType: [INDEX_TYPE[String(node.node_object_type)] ?? 'content'],
      __NodeTypeAlias: [String(node.type_alias)],
      __Path: [String(node.path)],
      ...(fromDbBool(node.trashed) ? { __Trashed: ['true'] } : {}),
      nodeName: [name],
      ...(culture ? { __Culture: [culture] } : {}),
      ...extraFields,
      ...valueFields,
    }
    return {
      culture,
      name: folded([name, ...extraNames]),
      body: folded(Object.values(valueFields).flat()),
      fields,
    }
  }

  if (names.length === 0) return [base('', String(node.text ?? ''))]
  return names.map((row) => base(String(row.iso_code).toLowerCase(), String(row.name)))
}

export interface SearchIndexState {
  name: string
  provider: string
  /** Whether what answers it responds. */
  answering: boolean
  /** Null where it does not say. */
  documents: number | null
  fields: number | null
  pending: number
  /** Answering, with nothing waiting. */
  healthy: boolean
}

/** What each index holds and what answers it, and how site search is. */
export async function searchIndexState(
  db: Db,
): Promise<{ items: SearchIndexState[]; siteSearch: SiteSearchState }> {
  const search = new SearchIndex(db)
  const { backoffice } = searchProvidersOf(db)
  const up = backoffice.health
    ? await backoffice.health().then(
        (health) => health.ok,
        () => false,
      )
    : true
  const items: SearchIndexState[] = []
  for (const index of SEARCH_INDEXES) {
    const pending = await search.pending(index)
    const stats = await backoffice.stats(index.name).catch(() => undefined)
    const answering = up && stats !== undefined
    items.push({
      name: index.name,
      provider: backoffice.name,
      answering,
      documents: stats?.documentCount ?? null,
      fields: stats?.fieldCount ?? null,
      pending,
      healthy: answering && pending === 0,
    })
  }
  return { items, siteSearch: await siteSearchState(db) }
}
