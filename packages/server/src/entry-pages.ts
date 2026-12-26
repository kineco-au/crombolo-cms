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
  NodeRepository,
} from '@crombolo/data'
import { resolveWithin } from './content-commands/reach.ts'
import { HIDDEN_ITEM, HIDDEN_PAGE, openableNodes } from './openable.ts'
import { namedPath } from './undo.ts'

/** The word that asks for the entries sent from no page. */
export const NO_PAGE = 'none'

/** What an entry was sent from; its name is null once that is deleted, and stands in for one that is `hidden`. */
export interface EntryPlace {
  kind: 'page' | 'library'
  key: string
  name: string | null
  hidden?: true
}

/** The names of these a person may open, and the keys of those they may not; one deleted is in neither. */
async function told(db: Db, person: Principal, objectType: string, keys: readonly string[]) {
  const rows = (await new NodeRepository(db).byKeys(keys)).filter(
    (row) => row.objectType === objectType,
  )
  // Whoever reads the entries is told where from, with or without the section pages are worked on in.
  const may = await openableNodes(db, person, rows, undefined, { anySection: true })
  const names = new Map<string, string>()
  const hidden = new Set<string>()
  for (const row of rows) {
    const key = normaliseUuid(row.key)
    if (may.has(row.id)) names.set(key, row.text ?? '')
    else hidden.add(key)
  }
  return { names, hidden }
}

export async function entryPlace(
  db: Db,
  { pageKey, libraryKey }: Pick<FormEntry, 'pageKey' | 'libraryKey'>,
  person: Principal,
): Promise<EntryPlace | null> {
  const key = pageKey ?? libraryKey
  if (!key) return null
  const type = pageKey ? ObjectTypes.Document : ObjectTypes.Element
  const { names, hidden } = await told(db, person, type, [key])
  const kind = pageKey ? 'page' : 'library'
  if (hidden.has(normaliseUuid(key)))
    return { kind, key, name: pageKey ? HIDDEN_PAGE : HIDDEN_ITEM, hidden: true }
  return { kind, key, name: names.get(normaliseUuid(key)) || null }
}

/** The pages a form's entries were sent from, by name; a null key where some were from none. */
export async function entryPages(
  db: Db,
  formKey: string,
  person: Principal,
): Promise<Array<{ key: string | null; name: string | null }>> {
  const keys = await new FormEntryRepository(db).pages(formKey)
  const { names, hidden } = await told(
    db,
    person,
    ObjectTypes.Document,
    keys.filter((key) => key !== null),
  )
  const all = [...names.values()]
  const isHidden = (key: string | null) => key !== null && hidden.has(normaliseUuid(key))
  const pages: Array<{ key: string | null; name: string | null }> = []
  for (const key of keys) {
    if (isHidden(key)) {
      pages.push({ key, name: HIDDEN_PAGE })
      continue
    }
    const name = key && names.get(normaliseUuid(key))
    // Two of one name are told apart by where they are.
    const twice = name && all.filter((one) => one === name).length > 1
    pages.push({ key, name: (twice ? await namedPath(db, key, 'content') : name) || null })
  }
  const place = ({ key, name }: (typeof pages)[number]) =>
    key === null ? 3 : name === null ? 2 : isHidden(key) ? 1 : 0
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
