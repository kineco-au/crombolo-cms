/**
 * A page as Typesense holds it: a document for each language, its name and text in fields of
 * that language. Typesense reads a whole query by one language's rules, so a search is in one
 * language's fields alone, and a page in no language is kept in each of the site's. It drops
 * accents in English alone, so text with any has a plain copy beside. docs/search.md, "Typesense".
 */
import { createHash } from 'node:crypto'
import {
  foldTag,
  type SiteSearchPage,
  type SiteSearchText,
  type StoredSearchDocument,
  siteSearchFields,
} from '@crombolo/core'

/** The culture of a page in no language of its own. */
export const INVARIANT = 'none'

/** A language's fields and what each counts for: a name above high, normal and low text. */
export const WEIGHTS = {
  name: 100,
  nameplain: 90,
  high: 40,
  normal: 10,
  textplain: 2,
  low: 1,
} as const

/** `en` of `en-US`: what Typesense knows a language by. */
export const languageOf = (culture: string): string =>
  (culture.toLowerCase().split('-')[0] ?? '').replace(/[^a-z]/g, '') || 'en'

export const fieldsOf = (language: string): string[] =>
  Object.keys(WEIGHTS).map((field) => `${field}_${language}`)

/** A tag of a property as one word: Typesense compares text loosely, and a filter must not. */
export const tagMark = (property: string, tag: string): string =>
  createHash('sha256')
    .update(`${property}\0${foldTag(tag)}`)
    .digest('hex')
    .slice(0, 32)

export const tagsField = (property: string): string => `tags_${property}`

/** Every collection's own fields; a language's are added as a page in it is written. */
export const FIELDS = [
  { name: 'node', type: 'int64' },
  { name: 'key', type: 'string', index: false, optional: true },
  { name: 'first', type: 'bool' },
  { name: 'culture', type: 'string' },
  { name: 'type', type: 'string', facet: true },
  { name: 'path', type: 'int64[]' },
  { name: 'published', type: 'int64', optional: true },
  { name: 'tagged', type: 'string[]', optional: true },
  { name: 'tags_.*', type: 'string[]', facet: true, optional: true },
  { name: 'text', type: 'string', index: false, optional: true },
] as const

export interface PageDocument {
  id: string
  node: number
  languages: string[]
  json: string
}

const joined = (texts: readonly string[]) => texts.join('\n').normalize('NFC')

/** Text without its accents, or nothing where it has none. */
function plain(texts: readonly string[]): string {
  const text = joined(texts)
  const without = text
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .normalize('NFC')
  return without === text ? '' : without
}

function textFields(language: string, { name, high, normal, low }: SiteSearchText) {
  const fields = {
    name: joined([name]),
    high: joined(high),
    normal: joined(normal),
    low: joined(low),
    ...(language === 'en'
      ? {}
      : { nameplain: plain([name]), textplain: plain([...high, ...normal, ...low]) }),
  }
  return Object.entries(fields).flatMap(([field, text]) =>
    text ? [[`${field}_${language}`, text]] : [],
  )
}

/** The documents of a page, one for each language it is published in. */
export function documentsOf({ item, entries }: SiteSearchPage): PageDocument[] {
  return entries.map((entry, i) => {
    const languages = [...new Set((entry.searchedIn ?? [entry.culture]).map(languageOf))]
    const culture = entry.culture.toLowerCase() || INVARIANT
    const id = `${item.id}-${culture}`
    const tags = Object.entries(entry.tags ?? {})
    const document = {
      id,
      node: item.id,
      key: item.key,
      first: i === 0,
      culture,
      type: item.contentTypeAlias,
      path: item.path,
      ...(entry.publishedAt ? { published: Date.parse(entry.publishedAt) } : {}),
      ...(tags.length > 0
        ? {
            tagged: tags.flatMap(([property, held]) => held.map((tag) => tagMark(property, tag))),
            ...Object.fromEntries(tags.map(([property, held]) => [tagsField(property), held])),
          }
        : {}),
      text: JSON.stringify(entry.text),
      ...Object.fromEntries(languages.flatMap((language) => textFields(language, entry.text))),
    }
    return { id, node: item.id, languages, json: JSON.stringify(document) }
  })
}

/** A document as Typesense gives it back: what `documentsOf` wrote, its tags by property. */
export interface HeldDocument {
  culture: string
  text?: string
  published?: number
  [tags: `tags_${string}`]: string[] | undefined
}

/** The documents of a page as Show fields lists them. */
export function storedOf(documents: readonly HeldDocument[]): StoredSearchDocument[] {
  return documents
    .map((document) => ({
      culture: document.culture === INVARIANT ? '' : document.culture,
      fields: siteSearchFields(
        JSON.parse(document.text ?? '{"name":"","high":[],"normal":[],"low":[]}') as SiteSearchText,
        Object.fromEntries(
          Object.entries(document)
            .filter(([field]) => field.startsWith('tags_'))
            .map(([field, held]) => [field.slice('tags_'.length), held as string[]]),
        ),
        document.published === undefined ? undefined : new Date(document.published).toISOString(),
      ),
    }))
    .sort((a, b) => a.culture.localeCompare(b.culture))
}
