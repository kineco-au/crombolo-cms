/**
 * What a content file imports (story 504): a function for each kind of item, each
 * typed by the type it is written against. The CMS reads a content file's text and
 * never runs it, so these only hand back what they are given. See docs/bundles.md,
 * "Content files".
 */
import type {
  BlockType,
  FormDefinition,
  Html,
  MediaType,
  PageType,
  WrittenOfType,
} from './schema.ts'

export type { Html, WrittenLink } from './schema.ts'

type Known<W> = unknown extends W ? Readonly<Record<string, unknown>> : W
/** `title@production`: a property's value for one environment. */
type ByEnvironment<W> = {
  readonly [K in keyof W & string as `${K}@${string}`]?: W[K]
}
/** ISO 639-1: a language a site may name by its code alone, `fr`. */
type LanguageCode =
  | 'aa'
  | 'ab'
  | 'ae'
  | 'af'
  | 'ak'
  | 'am'
  | 'an'
  | 'ar'
  | 'as'
  | 'av'
  | 'ay'
  | 'az'
  | 'ba'
  | 'be'
  | 'bg'
  | 'bi'
  | 'bm'
  | 'bn'
  | 'bo'
  | 'br'
  | 'bs'
  | 'ca'
  | 'ce'
  | 'ch'
  | 'co'
  | 'cr'
  | 'cs'
  | 'cu'
  | 'cv'
  | 'cy'
  | 'da'
  | 'de'
  | 'dv'
  | 'dz'
  | 'ee'
  | 'el'
  | 'en'
  | 'eo'
  | 'es'
  | 'et'
  | 'eu'
  | 'fa'
  | 'ff'
  | 'fi'
  | 'fj'
  | 'fo'
  | 'fr'
  | 'fy'
  | 'ga'
  | 'gd'
  | 'gl'
  | 'gn'
  | 'gu'
  | 'gv'
  | 'ha'
  | 'he'
  | 'hi'
  | 'ho'
  | 'hr'
  | 'ht'
  | 'hu'
  | 'hy'
  | 'hz'
  | 'ia'
  | 'id'
  | 'ie'
  | 'ig'
  | 'ii'
  | 'ik'
  | 'io'
  | 'is'
  | 'it'
  | 'iu'
  | 'ja'
  | 'jv'
  | 'ka'
  | 'kg'
  | 'ki'
  | 'kj'
  | 'kk'
  | 'kl'
  | 'km'
  | 'kn'
  | 'ko'
  | 'kr'
  | 'ks'
  | 'ku'
  | 'kv'
  | 'kw'
  | 'ky'
  | 'la'
  | 'lb'
  | 'lg'
  | 'li'
  | 'ln'
  | 'lo'
  | 'lt'
  | 'lu'
  | 'lv'
  | 'mg'
  | 'mh'
  | 'mi'
  | 'mk'
  | 'ml'
  | 'mn'
  | 'mr'
  | 'ms'
  | 'mt'
  | 'my'
  | 'na'
  | 'nb'
  | 'nd'
  | 'ne'
  | 'ng'
  | 'nl'
  | 'nn'
  | 'no'
  | 'nr'
  | 'nv'
  | 'ny'
  | 'oc'
  | 'oj'
  | 'om'
  | 'or'
  | 'os'
  | 'pa'
  | 'pi'
  | 'pl'
  | 'ps'
  | 'pt'
  | 'qu'
  | 'rm'
  | 'rn'
  | 'ro'
  | 'ru'
  | 'rw'
  | 'sa'
  | 'sc'
  | 'sd'
  | 'se'
  | 'sg'
  | 'si'
  | 'sk'
  | 'sl'
  | 'sm'
  | 'sn'
  | 'so'
  | 'sq'
  | 'sr'
  | 'ss'
  | 'st'
  | 'su'
  | 'sv'
  | 'sw'
  | 'ta'
  | 'te'
  | 'tg'
  | 'th'
  | 'ti'
  | 'tk'
  | 'tl'
  | 'tn'
  | 'to'
  | 'tr'
  | 'ts'
  | 'tt'
  | 'tw'
  | 'ty'
  | 'ug'
  | 'uk'
  | 'ur'
  | 'uz'
  | 've'
  | 'vi'
  | 'vo'
  | 'wa'
  | 'wo'
  | 'xh'
  | 'yi'
  | 'yo'
  | 'za'
  | 'zh'
  | 'zu'

/**
 * A type's values, with a language's own under its code: `'fr-FR': { title: '…' }`, or
 * `fr` where the type has no property of that name.
 */
export type ContentValues<W> = Known<W> &
  ByEnvironment<W> & {
    readonly [culture: `${string}-${string}`]: Known<W> & ByEnvironment<W>
  } & {
    readonly [K in Exclude<LanguageCode, keyof W>]?: Known<W> & ByEnvironment<W>
  }

/** A name, or one for each language: `{ 'en-US': 'Home', 'fr-FR': 'Accueil' }`. */
export type ItemName = string | Readonly<Record<string, string>>

interface Item<W> {
  name?: ItemName
  key?: string
  order?: number
  values?: ContentValues<W>
}

export interface PageItem<W = unknown> extends Item<W> {
  published?: boolean
}

export interface ElementItem<W = unknown> extends Item<W> {
  published?: boolean
}

export interface MediaItem<W = unknown> extends Item<W> {
  focalPoint?: { left: number; top: number }
}

export interface FolderItem {
  name?: string
  key?: string
}

/** An item of the dictionary: a translation by language code, or a child by its name. */
export interface DictionaryItem {
  readonly [codeOrChild: string]: string | DictionaryItem
}

declare const ITEM: unique symbol
/** What a content file exports. */
export interface ContentItem<Kind extends string> {
  readonly [ITEM]?: Kind
}

const made = <T>(item: unknown) => item as T

/** A page of the type `type`: `content/pages/<segment>.ts`. */
export function page<T extends PageType>(
  type: T,
  item: PageItem<WrittenOfType<T>>,
): ContentItem<'page'> {
  return made({ type, ...item })
}

/** What a Library form's element holds: the words laid over its form's (story 239). */
export interface LibraryFormWritten {
  heading?: string
  introduction?: string | Html | { readonly markdown: string } | { readonly markup: string }
  submitLabel?: string
  messageOnSubmit?: string
  /** A page, by its path or key. */
  redirectTo?: string
  /** Addresses, separated by commas. */
  recipients?: string
}

/**
 * A Library element of the block type `type`: `content/library/<name>.ts`. Given a
 * form, a Library form made from it.
 */
export function element<T extends BlockType>(
  type: T,
  item: ElementItem<WrittenOfType<T>>,
): ContentItem<'element'>
export function element(
  form: FormDefinition,
  item: ElementItem<LibraryFormWritten>,
): ContentItem<'element'>
export function element(type: unknown, item: object): ContentItem<'element'> {
  return made({ type, ...item })
}

/** A media file's sidecar, `photo.jpg.ts`; its type is its extension's unless it names one. */
export function media(item: MediaItem): ContentItem<'media'>
export function media<T extends MediaType>(
  type: T,
  item: MediaItem<WrittenOfType<T>>,
): ContentItem<'media'>
export function media(first: unknown, item?: unknown): ContentItem<'media'> {
  return made(item === undefined ? first : { type: first, ...(item as object) })
}

/** A Library folder's `.folder.ts`, for a name or key its directory cannot give. */
export function folder(item: FolderItem): ContentItem<'folder'> {
  return made(item)
}

/** `content/dictionary.ts`: each item by its whole name. */
export function dictionary(
  items: Readonly<Record<string, DictionaryItem>>,
): ContentItem<'dictionary'> {
  return made(items)
}

/** Rich text taken exactly as written, as HTML; it holds no `${…}`. */
export function html(text: TemplateStringsArray, ..._none: never[]): Html {
  return { html: text.join('') }
}
