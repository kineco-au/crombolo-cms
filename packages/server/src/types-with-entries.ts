/** Which types visitors' form entries are over: content of a type that is in no page (story 1240). */
import type { SiteForm } from '@crombolo/core'
import { type Db, FormEntryRepository, typesCarrying } from '@crombolo/data'
import { entryFormKey } from './entry-forms.ts'
import { entryTypeKey } from './site-entries.ts'

/**
 * What the entries over any of these types are kept under: those sent with a form over it, or
 * stored with none. One of a form since deleted no longer says its type, so it is over none. Pure.
 */
export function formKeysOver(
  types: ReadonlyArray<{ alias: string; key: string }>,
  entries: ReadonlyArray<{ formKey: string }>,
  forms: ReadonlyArray<Pick<SiteForm, 'key' | 'alias'> & { type: { alias: string } }>,
): string[] {
  const aliases = new Set(types.map(({ alias }) => alias.toLowerCase()))
  const keys = new Set(types.map(({ key }) => key.toLowerCase()))
  const over = new Map(forms.map((form) => [entryFormKey(form), form.type.alias.toLowerCase()]))
  return entries.flatMap(({ formKey }) => {
    const type = over.get(formKey)
    const own =
      type === undefined ? keys.has(entryTypeKey(formKey)?.toLowerCase() ?? '') : aliases.has(type)
    return own ? [formKey] : []
  })
}

/** The types of these with entries, over them or over a type composed of them, by what those are kept under. */
export async function typesWithEntries(
  db: Db,
  types: readonly string[],
  forms: () => Promise<readonly SiteForm[]>,
): Promise<ReadonlyMap<string, readonly string[]>> {
  const out = new Map<string, readonly string[]>()
  const entries = types.length > 0 ? await new FormEntryRepository(db).forms() : []
  if (entries.length === 0) return out
  const site = await forms()
  for (const type of types) {
    const keys = formKeysOver(await typesCarrying(db, type), entries, site)
    if (keys.length > 0) out.set(type, keys)
  }
  return out
}

/** How many entries a field, or a form's type, takes from (story 1244): the number and nothing else. */
export function entriesWords(n: number, of: 'field' | 'type'): string {
  const many = n === 0 ? 'No entries' : n === 1 ? '1 entry' : `${n} entries`
  return of === 'type'
    ? `${many} ${n === 1 ? 'was' : 'were'} sent with it`
    : `${many} ${n === 1 ? 'has' : 'have'} an answer to it`
}
