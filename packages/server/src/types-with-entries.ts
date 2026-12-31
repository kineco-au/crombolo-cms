/** Which types visitors' form entries are over: content of a type that is in no page (story 1240). */
import type { SiteForm } from '@crombolo/core'
import { type Db, FormEntryRepository, typesCarrying } from '@crombolo/data'
import { entryFormKey } from './entry-forms.ts'
import { entryTypeKey } from './site-entries.ts'

/**
 * Whether any entry is over one of these types: sent with a form over it, or stored with none.
 * One of a form since deleted no longer says its type, so it is over none. Pure.
 */
export function entriesOver(
  types: ReadonlyArray<{ alias: string; key: string }>,
  entries: ReadonlyArray<{ formKey: string }>,
  forms: ReadonlyArray<Pick<SiteForm, 'key' | 'alias'> & { type: { alias: string } }>,
): boolean {
  const aliases = new Set(types.map(({ alias }) => alias.toLowerCase()))
  const keys = new Set(types.map(({ key }) => key.toLowerCase()))
  const over = new Map(forms.map((form) => [entryFormKey(form), form.type.alias.toLowerCase()]))
  return entries.some(({ formKey }) => {
    const type = over.get(formKey)
    return type === undefined
      ? keys.has(entryTypeKey(formKey)?.toLowerCase() ?? '')
      : aliases.has(type)
  })
}

/** The types of these with entries, over them or over a type composed of them. */
export async function typesWithEntries(
  db: Db,
  types: readonly string[],
  forms: () => Promise<readonly SiteForm[]>,
): Promise<ReadonlySet<string>> {
  const out = new Set<string>()
  const entries = types.length > 0 ? await new FormEntryRepository(db).forms() : []
  if (entries.length === 0) return out
  const site = await forms()
  for (const type of types)
    if (entriesOver(await typesCarrying(db, type), entries, site)) out.add(type)
  return out
}
