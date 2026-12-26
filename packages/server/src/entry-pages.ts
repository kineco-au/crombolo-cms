/**
 * Where form entries were sent from (story 749): the page, by its name, or for an entry from
 * before 0.109.0 the Library form it came through. docs/forms.md, "Entries in the Inbox".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { normaliseUuid, ObjectTypes } from '@crombolo/core'
import {
  type Db,
  describeRefFailure,
  type FormEntry,
  FormEntryRepository,
  looksLikeKey,
} from '@crombolo/data'
import { resolveWithin } from './content-commands/reach.ts'
import { namedPath } from './undo.ts'

/** The word that asks for the entries sent from no page. */
export const NO_PAGE = 'none'

/** What an entry was sent from; its name is null once that is deleted. */
export interface EntryPlace {
  kind: 'page' | 'library'
  key: string
  name: string | null
}

async function namesOf(
  db: Db,
  objectType: string,
  keys: readonly string[],
): Promise<Map<string, string>> {
  if (keys.length === 0) return new Map()
  const rows = await db.q
    .selectFrom('node')
    .select(['unique_id', 'text'])
    .where('unique_id', 'in', [...keys])
    .where('node_object_type', '=', objectType)
    .execute()
  return new Map(rows.map((row) => [normaliseUuid(String(row.unique_id)), row.text ?? '']))
}

export async function entryPlace(
  db: Db,
  { pageKey, libraryKey }: Pick<FormEntry, 'pageKey' | 'libraryKey'>,
): Promise<EntryPlace | null> {
  const key = pageKey ?? libraryKey
  if (!key) return null
  const names = await namesOf(db, pageKey ? ObjectTypes.Document : ObjectTypes.Element, [key])
  return { kind: pageKey ? 'page' : 'library', key, name: names.get(normaliseUuid(key)) || null }
}

/** The pages a form's entries were sent from, by name; a null key where some were from none. */
export async function entryPages(
  db: Db,
  formKey: string,
): Promise<Array<{ key: string | null; name: string | null }>> {
  const keys = await new FormEntryRepository(db).pages(formKey)
  const names = await namesOf(
    db,
    ObjectTypes.Document,
    keys.filter((key) => key !== null),
  )
  const all = [...names.values()]
  const pages: Array<{ key: string | null; name: string | null }> = []
  for (const key of keys) {
    const name = key && names.get(normaliseUuid(key))
    // Two of one name are told apart by where they are.
    const twice = name && all.filter((one) => one === name).length > 1
    pages.push({ key, name: (twice ? await namedPath(db, key, 'content') : name) || null })
  }
  const place = ({ key, name }: (typeof pages)[number]) =>
    key === null ? 2 : name === null ? 1 : 0
  return pages.sort((a, b) => place(a) - place(b) || (a.name ?? '').localeCompare(b.name ?? ''))
}

/** A page by its path or key, one deleted since by its key; null for `none`, or why there is none. */
export async function entryPageNamed(
  db: Db,
  named: string,
  person: Principal,
): Promise<string | null | { why: string }> {
  if (named === NO_PAGE) return null
  if (looksLikeKey(named)) return normaliseUuid(named)
  const found = await resolveWithin(db, person, [ObjectTypes.Document], named)
  return found.ok ? found.node.key : { why: describeRefFailure(named, found) }
}
