/** The dictionary a workspace holds, read for its site: `workspace-dictionary.ts` writes it. */
import type { DictionaryItemModel } from '@crombolo/api-management/domain'
import { normaliseUuid } from '@crombolo/core'
import { type Db, WorkspaceFileRepository } from '@crombolo/data/store'

/** Where a workspace keeps its dictionary among its files. */
export const WORKSPACE_DICTIONARY = 'content/dictionary.jsonl'

/** The items a file holds; a line that is not one is left out. Pure. */
export function readDictionaryLines(text: string): DictionaryItemModel[] {
  const out: DictionaryItemModel[] = []
  for (const line of text.split('\n')) {
    if (!line.trim()) continue
    try {
      const item = JSON.parse(line) as DictionaryItemModel
      if (item.key && item.name) out.push(item)
    } catch {}
  }
  return out
}

/** The dictionary a workspace's site renders with (story 392): its own, else Main's. */
export async function workspaceDictionary(db: Db, workspaceId: number) {
  const text = (await new WorkspaceFileRepository(db).files(workspaceId, WORKSPACE_DICTIONARY)).get(
    WORKSPACE_DICTIONARY,
  )
  if (text === undefined) return undefined
  const items = readDictionaryLines(text)
  const byKey = new Map(items.map((i) => [normaliseUuid(i.key), i]))
  const translations = new Map<string, Map<string, string>>()
  for (const item of items)
    translations.set(item.name, new Map(item.translations.map((t) => [t.isoCode, t.translation])))
  const outline = items.map((i) => ({
    key: normaliseUuid(i.key),
    name: i.name,
    parentName: i.parentKey ? (byKey.get(normaliseUuid(i.parentKey))?.name ?? null) : null,
  }))
  return { translations, outline }
}
