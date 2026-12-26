/**
 * Story 581: one language for Content, Media and Library, and how an item missing from it is
 * said. Pure, so each is tested on its own.
 */

/** The places under Site that show one language; anywhere else a language makes no difference. */
const BY_LANGUAGE = ['Content', 'Media', 'Library']

export const ALL_LANGUAGES = 'All languages'

/** The languages as every list here has them: the default first, the rest by name. */
export const languagesInOrder = (languages) =>
  [...(languages ?? [])].sort(
    (a, b) =>
      Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)) || a.name.localeCompare(b.name),
  )

/** Whether this user may only read a language; while it is not known, they may edit it. */
export const readOnlyIn = (culture, user) =>
  Boolean(user) && user.hasAccessToAllLanguages !== true && !user.languages?.includes(culture)

/**
 * The picker at a place under Site: undefined where there is none.
 *
 * @param {{ place?: string, languages?: Array<{ unique: string, name: string, isDefault?: boolean }>,
 *   chosen?: string, user?: { hasAccessToAllLanguages?: boolean, languages?: string[] } }} state
 */
export function languagePicker({ place, languages, chosen, user }) {
  if (!place || !languages || languages.length < 2) return undefined
  const options = languagesInOrder(languages).map((language) => ({
    culture: language.unique,
    name: language.name,
    isDefault: Boolean(language.isDefault),
    readOnly: readOnlyIn(language.unique, user),
  }))
  const current = options.find((option) => option.culture === chosen) ?? options[0]
  if (!BY_LANGUAGE.includes(place))
    return {
      disabled: true,
      label: ALL_LANGUAGES,
      readOnly: false,
      chosen: current.culture,
      options,
    }
  return {
    disabled: false,
    label: current.name,
    readOnly: current.readOnly,
    chosen: current.culture,
    options,
  }
}

/** A language's name without its region: "German (Germany)" is German. */
export const shortName = (name) => name.replace(/\s*\([^)]*\)\s*$/, '') || name

/** Whether an item's names are by language at all. */
export const varies = (variants) => Boolean(variants?.some((variant) => variant.culture))

const nameIn = (variants, culture) =>
  variants?.find((variant) => variant.culture === culture)?.name?.trim() || undefined

/**
 * An item's name in a language: its own, or its default language's in brackets where it has
 * none there.
 *
 * @returns {{ name: string, missing: boolean }}
 */
export function shownName(variants, culture, defaultCulture) {
  if (!varies(variants)) return { name: variants?.[0]?.name ?? '', missing: false }
  const own = nameIn(variants, culture)
  if (own) return { name: own, missing: false }
  const other =
    nameIn(variants, defaultCulture) ?? variants.find((variant) => variant.name?.trim())?.name
  return { name: other ? `(${other})` : '', missing: true }
}

/** The tag on media missing from a language. */
export const notIn = (languageName) => `Not in ${shortName(languageName)}`

/** What a page does with picked media it has no file for in its language. */
export const missingLine = ({ leavesOut, language, defaultLanguage }) =>
  leavesOut
    ? `Left out of this page in ${shortName(language)}`
    : `The ${shortName(defaultLanguage)} file shows`

/**
 * One picked item on a page, in the page's language: its name, its file or what the page does
 * without one, and whether it is missing from the language.
 *
 * @param {{ variants: Array<{ culture: string | null, name: string }>, leavesOut: boolean,
 *   urls?: Array<{ culture: string | null, url: string }>, culture: string, defaultCulture?: string,
 *   nameOf: (culture: string) => string }} picked
 */
export function pickedRow({ variants, urls = [], leavesOut, culture, defaultCulture, nameOf }) {
  const { name, missing } = shownName(variants, culture, defaultCulture)
  const fileIn = (wanted) => fileNameOf(urls.find((each) => each.culture === wanted)?.url)
  if (!varies(variants)) return { name, missing, line: fileIn(null) }
  const own = fileIn(culture)
  if (own) return { name, missing, line: own }
  const shows = leavesOut || fileIn(defaultCulture)
  return {
    name,
    missing,
    line: shows
      ? missingLine({
          leavesOut,
          language: nameOf(culture),
          defaultLanguage: nameOf(defaultCulture),
        })
      : 'No file',
  }
}

/** What an item's *Languages* list says under each: whether it is there, and has a file. */
export const fileLine = ({ created, hasFile, readOnly }) =>
  [created ? (hasFile ? 'Has a file' : 'No file') : 'Not created', readOnly ? 'read-only' : '']
    .filter(Boolean)
    .join(', ')

/** The name a file is kept under, from its address. */
export const fileNameOf = (src) => {
  const last = src?.split(/[?#]/)[0].split('/').pop()
  if (!last) return undefined
  try {
    return decodeURIComponent(last)
  } catch {
    return last
  }
}

/** A file's kind and size, "PDF, 412 KB"; whichever of them is known. */
export function fileFacts(name, bytes) {
  const kind = /\.([a-z0-9]+)$/i.exec(name ?? '')?.[1]?.toUpperCase()
  const size = Number(bytes)
  const said = !Number.isFinite(size) || size <= 0 ? undefined : sizeOf(size)
  return [kind, said].filter(Boolean).join(', ')
}

const sizeOf = (bytes) => {
  if (bytes < 1024) return `${bytes} bytes`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/**
 * What an open item's language and the picker do about each other. An address naming a language
 * wins over the picker; one naming none opens in the picker's. With two languages side by side
 * the picker is left alone.
 *
 * @param {{ sides: Array<{ culture: string | null }>, chosen?: string, named: boolean }} state
 *   `named`: whether the address the item was opened at said a language
 * @returns {{ choose: string } | { open: string } | undefined}
 */
export function agree({ sides, chosen, named }) {
  if (sides.length !== 1 || !chosen) return undefined
  const [{ culture }] = sides
  if (!culture || culture === chosen) return undefined
  return named ? { choose: culture } : { open: chosen }
}

/** Whether a path below the back office opens an item without saying a language. */
export const opensUnnamed = (path) =>
  /\/workspace\/[^/]+\/edit\/[0-9a-f-]{36}\/?$/i.test(path ?? '')

/** The address of an item in another language, keeping the tab it is on; undefined in split view. */
export function addressIn(path, route, culture) {
  if (!route || !path.startsWith(`${route}/`)) return undefined
  const [variant, ...rest] = path.slice(route.length + 1).split('/')
  if (!variant || variant.includes('_&_')) return undefined
  const [, segment] = /^[^_]+(_.+)$/.exec(variant) ?? []
  return [route, `${culture}${segment ?? ''}`, ...rest].join('/')
}

/**
 * The languages a save of media takes away: named before, blank now, and not one every item
 * needs, which the server refuses in words of its own.
 */
export const takenAway = (before, now, mandatory) =>
  (now ?? [])
    .filter(
      ({ culture, name }) =>
        culture && !name?.trim() && !mandatory.includes(culture) && nameIn(before, culture),
    )
    .map(({ culture }) => culture)

/**
 * What a save of media sends: the languages edited and what every language shares, the others
 * left out so nobody's work in them is written over.
 */
export function editedOnly(media, cultures) {
  const sent = (entry) => !entry.culture || cultures.includes(entry.culture)
  return {
    ...media,
    values: (media.values ?? []).filter(sent),
    variants: (media.variants ?? []).filter(sent),
  }
}

/** The languages that Main has too, which content can be kept in (story 897); all where Main isn't known. */
export function heldByMain(languages, main) {
  if (!main) return languages
  const held = new Set(main.map((language) => language.isoCode.toLowerCase()))
  const kept = languages.filter((language) => held.has(language.unique.toLowerCase()))
  return kept.length > 0 ? kept : languages
}
