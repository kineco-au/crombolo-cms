/** Settings → Search → Search indexes: the back office's two indexes and site search's. docs/search.md. */
import type {
  Principal,
  SearchIndexHealth,
  SearchIndexInfo,
  SearchIndexPort,
} from '@crombolo/api-management/domain'
import { ObjectTypes, type SearchKind, type StoredSearchDocument } from '@crombolo/core'
import {
  type Db,
  everyKey,
  kindOf,
  NodeRepository,
  reloadSiteSearch,
  SearchIndex,
  searchIndexState,
  searchProvidersOf,
} from '@crombolo/data'

import { readableNodes, readsEverything } from '../openable.ts'
import { documentsFor } from '../search-index-reach.ts'

export const SITE_SEARCH_INDEX = 'SiteSearchIndex'

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase()

function healthOf(answering: boolean, pending: boolean, documents: number): SearchIndexHealth {
  if (!answering) return 'Unknown'
  if (pending) return 'Rebuilding'
  return documents === 0 ? 'Empty' : 'Healthy'
}

export function createSearchIndexPort(db: Db, onQueued?: () => void): SearchIndexPort {
  const search = new SearchIndex(db)

  async function indexes(person: Principal): Promise<SearchIndexInfo[]> {
    const { items, siteSearch } = await searchIndexState(db)
    const site = siteSearch.status
    const held: SearchIndexInfo[] = []
    for (const index of items)
      held.push({
        alias: index.name,
        provider: index.provider,
        documentCount: await documentsFor(db, person, index.name, index.documents ?? 0),
        health: healthOf(index.answering, index.pending > 0, index.documents ?? 0),
      })
    return [
      ...held,
      {
        alias: SITE_SEARCH_INDEX,
        provider: siteSearch.provider,
        documentCount: await documentsFor(db, person, 'site', siteSearch.pages ?? 0),
        health: healthOf(
          site !== 'down',
          site !== 'ready' || siteSearch.pending > 0,
          siteSearch.pages ?? 0,
        ),
      },
    ]
  }

  /** What these items are called and look like, in the order given; any deleted since is left out. */
  async function described(keys: readonly string[], culture: string | undefined) {
    if (keys.length === 0) return []
    const rows = await db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .innerJoin('content_type as ct', 'ct.node_id', 'c.content_type_id')
      .select(['n.id', 'n.unique_id', 'n.text', 'n.node_object_type', 'ct.icon'])
      .where(
        'n.unique_id',
        'in',
        keys.map((key) => key.toLowerCase()),
      )
      // The last of a key wins below: Main's.
      .orderBy((eb) => eb.case().when('n.workspace_id', 'is', null).then(1).else(0).end())
      .execute()
    const names = new Map<number, string>()
    if (culture && rows.length > 0)
      for (const row of await db.q
        .selectFrom('content_version as cv')
        .innerJoin('content_version_culture_variation as cvcv', 'cvcv.version_id', 'cv.id')
        .innerJoin('language as l', 'l.id', 'cvcv.language_id')
        .select(['cv.node_id', 'l.iso_code', 'cvcv.name'])
        .where(
          'cv.node_id',
          'in',
          rows.map((row) => Number(row.id)),
        )
        .where('cv.current', '=', db.dialect.boolValue(true) as boolean)
        .execute())
        if (same(String(row.iso_code), culture)) names.set(Number(row.node_id), String(row.name))
    const byKey = new Map(rows.map((row) => [String(row.unique_id).toLowerCase(), row]))
    return keys.flatMap((key) => {
      const row = byKey.get(key.toLowerCase())
      const kind = row && kindOf(String(row.node_object_type))
      if (!row || !kind) return []
      return [
        {
          key: String(row.unique_id),
          kind,
          name: names.get(Number(row.id)) ?? row.text,
          icon: row.icon,
        },
      ]
    })
  }

  async function itemFor(key: string) {
    const row = await db.q
      .selectFrom('node')
      .select(['id', 'unique_id', 'node_object_type'])
      .where('unique_id', '=', key.toLowerCase())
      .orderBy((eb) => eb.case().when('workspace_id', 'is', null).then(0).else(1).end())
      .executeTakeFirst()
    const kind = row && kindOf(String(row.node_object_type))
    return row && kind
      ? { id: Number(row.id), key: String(row.unique_id).toLowerCase(), kind: kind as SearchKind }
      : undefined
  }

  /** Of these keys, in their order, those of what this person may open. */
  async function theirs(person: Principal, keys: readonly string[]): Promise<string[]> {
    const rows = await new NodeRepository(db).byKeys(keys)
    const may = await readableNodes(db, person, rows)
    const open = new Set(rows.flatMap((row) => (may.has(row.id) ? [row.key.toLowerCase()] : [])))
    return keys.filter((key) => open.has(key.toLowerCase()))
  }

  return {
    indexes,
    index: async (person, alias) =>
      (await indexes(person)).find((index) => same(index.alias, alias)),
    async rebuild(alias) {
      const index = SearchIndex.definition(alias)
      if (index) await search.rebuild(index)
      else if (same(alias, SITE_SEARCH_INDEX)) await reloadSiteSearch(db)
      else return false
      onQueued?.()
      return true
    },
    async search(person, alias, { query, culture, skip, take }) {
      const lower = culture?.toLowerCase()
      const index = SearchIndex.definition(alias)
      if (index && !readsEverything(person)) {
        const keys = await theirs(person, await search.matchingKeys(index, query, lower))
        return {
          total: keys.length,
          documents: await described(keys.slice(skip, skip + take), lower),
        }
      }
      if (index) {
        const found = await search.query(index, query, { skip, take, culture: lower })
        const keys = found.items.map((hit) => hit.key)
        return { total: found.total, documents: await described(keys, lower) }
      }
      if (!same(alias, SITE_SEARCH_INDEX)) return undefined
      const site = searchProvidersOf(db).site
      if (!readsEverything(person)) {
        const keys = await theirs(
          person,
          await everyKey((paging) => site.query(query, { culture: lower ?? '', ...paging })),
        )
        return {
          total: keys.length,
          documents: await described(keys.slice(skip, skip + take), lower),
        }
      }
      const found = await site.query(query, { culture: lower ?? '', skip, take })
      const keys = found.items.map((hit) => hit.key)
      return { total: found.total, documents: await described(keys, lower) }
    },
    async stored(person, alias, key) {
      const index = SearchIndex.definition(alias)
      if (!index && !same(alias, SITE_SEARCH_INDEX)) return undefined
      const item = await itemFor(key)
      if (!item || (await theirs(person, [item.key])).length === 0) return undefined
      const providers = searchProvidersOf(db)
      const covers = index ? index.objectTypes : [ObjectTypes.Document]
      const held: StoredSearchDocument[] = covers.some((type) => kindOf(type) === item.kind)
        ? ((await (index ? providers.backoffice : providers.site).stored?.(item)) ?? [])
        : []
      const languages = await db.q.selectFrom('language').select('iso_code').execute()
      return held.map((document) => ({
        ...document,
        culture:
          languages.find((l) => same(String(l.iso_code), document.culture))?.iso_code ??
          document.culture,
      }))
    },
  }
}
