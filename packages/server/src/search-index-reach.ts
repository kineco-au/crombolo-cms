/**
 * What the Search indexes screen, and `crombolo index list` of another site, tell somebody of an
 * index: only what they could open anyway (story 994). docs/search.md, "Who sees what".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { ObjectTypes } from '@crombolo/core'
import {
  type Db,
  isInDatabase,
  NodeRepository,
  SEARCH_INDEXES,
  searchIndexState,
  searchProvidersOf,
} from '@crombolo/data'
import { readableNodes, readsEverything } from './openable.ts'

/** The ids of what an index holds; of what it covers, where its provider keeps it elsewhere. */
async function heldIn(db: Db, index: string): Promise<number[]> {
  const providers = searchProvidersOf(db)
  const ids = (rows: ReadonlyArray<{ id: number | string }>) => rows.map((row) => Number(row.id))
  if (index === 'site') {
    if (isInDatabase(providers.site))
      return ids(
        await db.q.selectFrom('site_search_document').select('node_id as id').distinct().execute(),
      )
    return ids(
      await db.q
        .selectFrom('document')
        .innerJoin('node', 'node.id', 'document.node_id')
        .select('node.id')
        .where('document.published', '=', db.dialect.boolValue(true) as boolean)
        .where('node.node_object_type', '=', ObjectTypes.Document)
        .execute(),
    )
  }
  const types = SEARCH_INDEXES.find((one) => one.name === index)?.objectTypes ?? []
  const nodes = db.q.selectFrom('node').where('node.node_object_type', 'in', types)
  if (!isInDatabase(providers.backoffice)) return ids(await nodes.select('node.id').execute())
  return ids(
    await nodes
      .innerJoin('search_document', 'search_document.node_id', 'node.id')
      .select('node.id')
      .distinct()
      .execute(),
  )
}

/** How many of an index's documents this person may open. */
export async function documentsFor(
  db: Db,
  person: Principal,
  /** One of `SEARCH_INDEXES`, or site search's. */
  index: string,
  documents: number,
): Promise<number> {
  if (documents === 0 || readsEverything(person)) return documents
  const areas =
    index === 'MembersIndex'
      ? (['members'] as const)
      : index === 'site'
        ? (['pages'] as const)
        : (['pages', 'media'] as const)
  if (!areas.some((area) => hasSection(person, area))) return 0
  const rows = await new NodeRepository(db).byIds(await heldIn(db, index))
  return Math.min(documents, (await readableNodes(db, person, rows)).size)
}

/** `searchIndexState`, each index counted as `documentsFor` counts it. */
export async function searchIndexStateFor(db: Db, person: Principal) {
  const state = await searchIndexState(db)
  const items = []
  for (const index of state.items)
    items.push({
      ...index,
      documents:
        index.documents === null
          ? null
          : await documentsFor(db, person, index.name, index.documents),
    })
  const { pages } = state.siteSearch
  return {
    items,
    siteSearch: {
      ...state.siteSearch,
      pages: pages === null ? null : await documentsFor(db, person, 'site', pages),
    },
  }
}
