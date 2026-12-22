/**
 * The pages of a site beside another of the same name (story 739), which a release before
 * 0.108.0 let be made. Reads Main and changes nothing: their owner renames one.
 */
import { ObjectTypes } from '@crombolo/core'
import type { Db } from './database.ts'
import { nameIn, type PageBelow } from './page-names.ts'
import { grouped, inChunks } from './read-ahead.ts'
import { DocumentRepository } from './repositories/documents.ts'
import { NodeRepository } from './repositories/nodes.ts'

export interface PagesOfOneName {
  name: string
  /** The language they are both called it in; null where their names are in none. */
  culture: string | null
  /** The page they are below, as its path of names; `/` for the top level. */
  place: string
  /** Their keys, in the order they stand in. */
  pages: string[]
}

/** Those of one name among pages below one parent, once each. Pure. */
export function ofOneName(pages: readonly PageBelow[]): Array<Omit<PagesOfOneName, 'place'>> {
  const languages = [...new Set(pages.flatMap((page) => page.names.map((n) => n.culture)))]
  const cultures = languages.some((c) => c !== null) ? languages.filter((c) => c !== null) : [null]
  const found = new Map<string, Omit<PagesOfOneName, 'place'>>()
  for (const culture of cultures) {
    const called = new Map<string, { name: string; pages: string[] }>()
    for (const page of pages) {
      const name = nameIn(page.names, culture) ?? nameIn(page.names, null)
      if (!name?.trim()) continue
      const held = called.get(name.toLowerCase())
      if (held) held.pages.push(page.key)
      else called.set(name.toLowerCase(), { name, pages: [page.key] })
    }
    for (const [plain, { name, pages: keys }] of called) {
      const id = `${plain} ${keys.join()}`
      if (keys.length > 1 && !found.has(id)) found.set(id, { name, culture, pages: keys })
    }
  }
  return [...found.values()]
}

export async function pagesOfOneName(db: Db): Promise<PagesOfOneName[]> {
  const documents = new DocumentRepository(db)
  const nodes = new NodeRepository(db)
  const rows = await db.q
    .selectFrom('node')
    .select('parent_id')
    .distinct()
    .where('node_object_type', '=', ObjectTypes.Document)
    .where('workspace_id', 'is', null)
    .where('trashed', '=', db.dialect.boolValue(false) as boolean)
    .orderBy('parent_id')
    .execute()
  const out: PagesOfOneName[] = []
  for (const parents of inChunks(rows.map((row) => Number(row.parent_id)))) {
    const below = grouped(await documents.pagesBelow(parents), (page) => page.parentId)
    for (const [parentId, pages] of below) {
      const found = ofOneName(pages)
      if (found.length === 0) continue
      const path = (await nodes.byId(parentId))?.path.split(',').map(Number) ?? []
      const names = new Map((await nodes.byIds(path)).map((node) => [node.id, node.text ?? '']))
      const place = `/${path.flatMap((id) => (id > 0 ? (names.get(id) ?? []) : [])).join('/')}`
      out.push(...found.map((each) => ({ ...each, place })))
    }
  }
  return out
}
