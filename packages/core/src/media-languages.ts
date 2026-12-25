/**
 * Which language's name, file, words and crops a media item has in a language (story 581):
 * the one place that says so. docs/stories, 581, "Implementation".
 */
import type { DocumentAggregate } from './documents.ts'

/** What an item whose type varies by language says of its languages. */
export interface MediaLanguages {
  /** Its names, by language; one with no name, or a blank one, is not there. */
  names: Readonly<Record<string, string>>
  /** The languages whose file it holds; every one when the file is shared. */
  files: readonly string[] | 'shared'
  /** The site's default language. */
  default: string | null
  /** Whether it is left out of a language it is missing from, rather than shown as in the default. */
  leftOut: boolean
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

/** The values an item has in one language: that language's, and those every language shares. Pure. */
export const valuesInCulture = <V extends { culture: string | null }>(
  values: readonly V[],
  culture: string,
): V[] => values.filter((value) => value.culture === null || same(value.culture, culture))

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

/** Every file an item's values name, each once, by the language it is for. Pure. */
export function mediaFiles(
  media: Pick<DocumentAggregate, 'values'>,
): Array<{ culture: string | null; src: string }> {
  return media.values.flatMap((value) => {
    const src = value.alias === FILE && !value.segment ? fileAddress(value.value) : null
    return src ? [{ culture: value.culture, src }] : []
  })
}
