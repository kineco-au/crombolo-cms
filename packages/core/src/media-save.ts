/**
 * What a save of a media item in languages leaves it holding (story 581): each language a save
 * names is written whole, and one it does not name is left as it is, so two people saving two
 * languages both keep theirs. docs/data-model.md, "Media by language".
 */
import { isEmptyValue } from './block-validation.ts'
import type { DocumentValue } from './documents.ts'
import { isNamed } from './media-languages.ts'

export interface MediaLanguageRow {
  isoCode: string
  name: string
  isDefault: boolean
  isMandatory: boolean
}

/** What a media type that varies by language says of a save. */
export interface MediaTypeLanguages {
  languages: readonly MediaLanguageRow[]
  /** The aliases of the properties marked to vary. */
  varying: ReadonlySet<string>
}

export interface MediaVariant {
  culture: string | null
  segment: string | null
  name: string
}

export interface MediaSaved {
  variants: MediaVariant[]
  /** What is written: the languages the save names, and the shared fields where it changes those. */
  values: DocumentValue[]
  /** The languages it names, a language taken away among them. */
  touched: string[]
  /** The languages left as they are, and whether what every language shares is too. */
  keeps: { cultures: string[]; shared: boolean }
}

/** What an item holds before a save. */
export interface MediaHeld {
  variants: ReadonlyArray<{ culture: string | null; name: string }>
  values: readonly DocumentValue[]
}

const label = (language: MediaLanguageRow) => `${language.name} (${language.isoCode})`

/** What a save of an item whose type varies writes, or why it is refused. Pure. */
export function planMediaSave(
  type: MediaTypeLanguages,
  input: { variants: readonly MediaVariant[]; values: readonly DocumentValue[] },
  before?: MediaHeld,
): MediaSaved | { refused: string } {
  const byIso = new Map(type.languages.map((each) => [each.isoCode.toLowerCase(), each]))
  const main = type.languages.find((each) => each.isDefault)
  const mandatory = type.languages.filter((each) => each.isMandatory)
  // A name or a file for no language in particular: every one a new item must have, else the default.
  const plain = (!before && mandatory.length > 0 ? mandatory : main ? [main] : []).map(
    (each) => each.isoCode,
  )
  const lacks = (each: { culture?: string | null }) =>
    !!each.culture && !byIso.has(each.culture.toLowerCase())
  const unknown =
    input.variants.find((each) => lacks(each) && isNamed(each.name)) ??
    input.values.find((each) => lacks(each) && !isEmptyValue('', each.value))
  if (unknown) return { refused: `The site has no language "${unknown.culture}".` }
  // An empty version in a language the site lacks says nothing, and some clients send one.
  const variants = input.variants.filter((each) => !lacks(each))
  const values = input.values.filter((each) => !lacks(each))
  const isoOf = (culture: string) => (byIso.get(culture.toLowerCase()) as MediaLanguageRow).isoCode

  const given = new Map<string, string>()
  for (const { culture, name } of variants)
    if (culture && !given.has(isoOf(culture))) given.set(isoOf(culture), name)
  for (const { culture, name } of variants)
    if (!culture) for (const iso of plain) if (!given.has(iso)) given.set(iso, name)

  const own = new Map<string, DocumentValue>()
  const shared = new Map<string, DocumentValue>()
  const slot = (value: DocumentValue) =>
    [value.alias, value.segment ?? '', value.environment ?? ''].join('\u0000')
  for (const everyLanguage of [false, true])
    for (const value of values) {
      if ((value.culture === null || value.culture === undefined) !== everyLanguage) continue
      if (!type.varying.has(value.alias)) continue
      for (const culture of value.culture ? [isoOf(value.culture)] : plain) {
        const at = `${culture}\u0000${slot(value)}`
        if (!own.has(at)) own.set(at, { ...value, culture })
      }
    }
  for (const everyLanguage of [true, false])
    for (const value of values)
      if (!type.varying.has(value.alias) && !value.culture === everyLanguage)
        if (!shared.has(slot(value))) shared.set(slot(value), { ...value, culture: null })

  const held = new Map(
    (before?.variants ?? []).flatMap((each) =>
      each.culture && isNamed(each.name) ? [[each.culture, each.name] as const] : [],
    ),
  )
  const names = new Map<string, string>(held)
  const removed = new Set<string>()
  for (const [iso, name] of given) {
    if (isNamed(name)) names.set(iso, name)
    else {
      names.delete(iso)
      if (held.has(iso)) removed.add(iso)
    }
  }
  const holds = (value: DocumentValue) =>
    value.value !== null && value.value !== undefined && value.value !== ''
  for (const value of own.values()) {
    const iso = value.culture as string
    if (names.has(iso) || removed.has(iso) || !holds(value)) continue
    if (before?.values.some((each) => each.culture === iso && holds(each))) continue
    return { refused: `Give it a name in ${label(byIso.get(iso.toLowerCase()) as never)} first.` }
  }
  const missing = mandatory.filter((each) => !names.has(each.isoCode))
  if (missing.length > 0) return { refused: `It needs a name in ${missing.map(label).join(', ')}.` }
  if (names.size === 0) return { refused: 'It needs a name in at least one language.' }

  const touched = [
    ...new Set([...given.keys(), ...[...own.values()].map((value) => value.culture as string)]),
  ].filter((iso) => names.has(iso) || removed.has(iso) || held.has(iso) || before !== undefined)
  // A save naming every language the item has says all it holds, the shared fields included.
  const whole = !before || [...held.keys()].every((iso) => touched.includes(iso))
  const languages = type.languages.map((each) => each.isoCode)
  return {
    variants: [
      ...[...names].map(([culture, name]) => ({ culture, segment: null, name })),
      ...[...removed].map((culture) => ({ culture, segment: null, name: '' })),
    ],
    values: [
      ...[...own.values()].filter((value) => !removed.has(value.culture as string)),
      ...shared.values(),
    ],
    touched,
    keeps: before
      ? {
          cultures: languages.filter((iso) => !touched.includes(iso)),
          shared: shared.size === 0 && !whole,
        }
      : { cultures: [], shared: false },
  }
}

/** An item's values once a save is made: what it writes, and what it leaves. Pure. */
export const valuesAfter = (saved: MediaSaved, before?: MediaHeld): DocumentValue[] => [
  ...saved.values,
  ...(before?.values ?? []).filter((value) =>
    value.culture ? saved.keeps.cultures.includes(value.culture) : saved.keeps.shared,
  ),
]
