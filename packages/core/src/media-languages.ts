/**
 * Which language's name, file, words and crops a media item has in a language (story 581):
 * the one place that says so, which everything showing media asks.
 * docs/data-model.md, "Media by language".
 */
import type { DocumentValue } from './documents.ts'

/** What an item whose type varies by language says of its languages. */
export interface MediaLanguages {
  /** Its names, by language; a language with none, or a blank one, is not there. */
  names: Readonly<Record<string, string>>
  /** The languages it holds a file for, or that one file is for all of them. */
  files: readonly string[] | 'shared'
  /** The site's default language. */
  default: string | null
  /** Whether it is left out of a language it is missing from, rather than shown as in the default. */
  leftOut: boolean
}

/** An item with everything it holds, in every language. */
export interface MediaInLanguages<V = DocumentValue> {
  name: string
  values: readonly V[]
  /** Absent for one that does not vary. */
  languages?: MediaLanguages | undefined
}

/** An item in one language: `culture` is the one its name and values are from, null for all. */
export interface MediaView<V = DocumentValue> {
  culture: string | null
  name: string
  values: V[]
}

const same = (a: string | null | undefined, b: string | null | undefined) =>
  (a ?? '').toLowerCase() === (b ?? '').toLowerCase()

export const isNamed = (name: string | null | undefined): name is string =>
  typeof name === 'string' && name.trim() !== ''

/** The languages an item is available in: those it has a name in. Pure. */
export const mediaCultures = (languages: MediaLanguages): string[] => Object.keys(languages.names)

/**
 * The language an item is shown in when `culture` is asked for (null: the default), or
 * undefined where it is left out. Its file, words and crops all come from that one. Pure.
 */
export function shownMediaCulture(
  languages: MediaLanguages,
  culture: string | null,
): string | undefined {
  const named = mediaCultures(languages)
  const find = (iso: string | null) => named.find((name) => same(name, iso))
  const own = find(culture ?? languages.default)
  if (languages.leftOut) return own
  const fallback = find(languages.default)
  const hasFile = (iso: string) =>
    languages.files === 'shared' || languages.files.some((held) => same(held, iso))
  if (own && (hasFile(own) || !fallback || !hasFile(fallback))) return own
  return fallback
}

/** An item as it is shown in a language (null: the default), or undefined where it is left out. Pure. */
export function mediaInCulture<V extends { alias: string; culture: string | null }>(
  item: MediaInLanguages<V>,
  culture: string | null,
): MediaView<V> | undefined {
  if (!item.languages) return { culture: null, name: item.name, values: [...item.values] }
  const shown = shownMediaCulture(item.languages, culture)
  if (shown === undefined) return undefined
  const own = item.values.filter((value) => same(value.culture, shown))
  const theirs = new Set(own.map((value) => value.alias))
  return {
    culture: shown,
    name: item.languages.names[shown] as string,
    values: item.values.filter(
      (value) => own.includes(value) || (value.culture === null && !theirs.has(value.alias)),
    ),
  }
}

const FILE = 'umbracoFile'

/** The address an upload or image cropper value names. Pure. */
export function fileAddress(value: unknown): string | null {
  let held = value
  if (typeof held === 'string' && held.trim().startsWith('{'))
    try {
      held = JSON.parse(held)
    } catch {
      return null
    }
  const src = typeof held === 'string' ? held : (held as { src?: unknown } | null)?.src
  return typeof src === 'string' && src ? src : null
}

/** The file an item's values name for each language, or for all of them (null). Pure. */
export function mediaFiles(
  values: ReadonlyArray<Pick<DocumentValue, 'alias' | 'culture' | 'segment' | 'value'>>,
): Array<{ culture: string | null; src: string }> {
  return values.flatMap((value) => {
    const src = value.alias === FILE && !value.segment ? fileAddress(value.value) : null
    return src ? [{ culture: value.culture, src }] : []
  })
}

/**
 * What an item of a type that varies says of its languages. One named in none is the default
 * language's, under the name it has in the tree. Pure.
 */
export function mediaLanguagesOf(
  item: {
    name: string
    names: Iterable<readonly [culture: string, name: string | null]>
    values: ReadonlyArray<Pick<DocumentValue, 'alias' | 'culture' | 'segment' | 'value'>>
  },
  site: { default: string | null; leftOut: boolean },
): MediaLanguages {
  const all = [...item.names]
  const named = all.filter((entry): entry is [string, string] => isNamed(entry[1]))
  const names =
    all.length === 0 && site.default !== null
      ? { [site.default]: item.name }
      : Object.fromEntries(named)
  const files = mediaFiles(item.values)
  return {
    names,
    files: files.some((file) => file.culture === null)
      ? 'shared'
      : files.map((file) => file.culture as string),
    default: site.default,
    leftOut: site.leftOut,
  }
}
