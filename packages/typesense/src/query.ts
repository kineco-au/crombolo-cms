/** A visitor's search as Typesense is asked it, and its answer read back. Pure. */
import {
  type SearchAccess,
  type SiteSearchAnswer,
  type SiteSearchCount,
  type SiteSearchHit,
  type SiteSearchQuery,
  type SiteSearchText,
  searchWords,
} from '@crombolo/core'
import { INVARIANT, languageOf, tagMark, tagsField, WEIGHTS } from './documents.ts'

/** Marks around a matched word that no page's own text holds. */
const MARK = ''
const MARK_END = ''
const MOST_WORDS = 12
const MOST_VALUES = 250

export interface SearchParameters {
  collection: string
  [parameter: string]: string | number | boolean
}

interface Found {
  found: number
  hits?: Array<{
    document: { key: string; culture: string; text: string }
    text_match: number
    highlights?: Array<{ snippet?: string }>
  }>
  facet_counts?: Array<{
    field_name: string
    counts: Array<{ value: string; count: number }>
  }>
}

/** The words of a query as typed, without what Typesense would read as an operator. */
export function queryWords(query: string): string[] {
  const seen = new Set<string>()
  return query
    .normalize('NFC')
    .split(/[^\p{L}\p{N}\p{M}]+/u)
    .filter((word) => {
      const folded = searchWords(word).join(' ')
      if (!folded || seen.has(folded)) return false
      seen.add(folded)
      return true
    })
    .slice(0, MOST_WORDS)
}

/**
 * Who may see a page: for each denied node, one is open when it is not under it, or is under
 * an allowed node inside it. With no `inside`, all below a denied node is closed.
 */
export function accessFilter(access: SearchAccess | undefined): string[] {
  const denied = access?.denied ?? []
  const within = (id: number) => access?.inside?.[id] ?? []
  const shut = denied.filter((id) => within(id).length === 0)
  return [
    ...(shut.length > 0 ? [`path:!=[${shut.join(',')}]`] : []),
    ...denied
      .filter((id) => within(id).length > 0)
      .map((id) => `(path:!=[${id}] || path:=[${within(id).join(',')}])`),
  ]
}

const exactly = (values: readonly string[]) =>
  `[${values.map((value) => `\`${value.replaceAll('`', '')}\``).join(',')}]`

const datesFilter = (range: { from?: string; before?: string }) => [
  ...(range.from ? [`published:>=${Date.parse(range.from)}`] : []),
  ...(range.before ? [`published:<${Date.parse(range.before)}`] : []),
]

export function filtersOf(options: SiteSearchQuery): string[] {
  const culture = options.culture.toLowerCase()
  return [
    `culture:=${exactly(culture ? [culture, INVARIANT] : [INVARIANT])}`,
    ...(options.types?.length ? [`type:=${exactly(options.types)}`] : []),
    ...Object.entries(options.tags ?? {}).map(
      ([property, tags]) => `tagged:=${exactly(tags.map((tag) => tagMark(property, tag)))}`,
    ),
    ...datesFilter(options.published ?? {}),
    ...accessFilter(options.access),
  ]
}

const languageAsked = ({ culture, defaultCulture = '' }: SiteSearchQuery) =>
  languageOf(culture || defaultCulture)

/** Whether a search needs fields that were not there when these were read. */
export const wantsFields = (options: SiteSearchQuery, fields: ReadonlySet<string>): boolean =>
  [
    `name_${languageAsked(options)}`,
    ...(options.counts ?? []).filter((by) => by !== 'type').map(tagsField),
  ].some((field) => !fields.has(field))

/**
 * The searches that answer one: the hits with their counts, then one for each range of
 * publish dates counted. Undefined when nothing can match.
 */
export function searchesFor(
  collection: string,
  query: string,
  options: SiteSearchQuery,
  fields: ReadonlySet<string>,
  synonyms: string | undefined,
): SearchParameters[] | undefined {
  const words = queryWords(query)
  const language = languageAsked(options)
  const by = Object.entries(WEIGHTS)
    .map(([field, weight]): [string, number] => [`${field}_${language}`, weight])
    .filter(([field]) => fields.has(field))
  if (words.length === 0 || by.length === 0) return undefined
  const filters = filtersOf(options)
  const facets = (options.counts ?? [])
    .map((count) => (count === 'type' ? 'type' : tagsField(count)))
    .filter((field) => fields.has(field))
  const search = {
    collection,
    q: words.join(' '),
    query_by: by.map(([field]) => field).join(','),
    query_by_weights: by.map(([, weight]) => weight).join(','),
    text_match_type: 'max_weight',
    drop_tokens_threshold: 0,
    sort_by: '_text_match:desc,node:asc',
    ...(synonyms ? { synonym_sets: synonyms } : {}),
  }
  return [
    {
      ...search,
      filter_by: filters.join(' && '),
      offset: options.skip,
      limit: options.take,
      include_fields: 'key,culture,text',
      highlight_fields: search.query_by,
      highlight_start_tag: MARK,
      highlight_end_tag: MARK_END,
      ...(facets.length > 0 ? { facet_by: facets.join(','), max_facet_values: MOST_VALUES } : {}),
    },
    ...(options.countPublished ?? []).map((range) => ({
      ...search,
      filter_by: [...filters, 'published:>=0', ...datesFilter(range)].join(' && '),
      limit: 0,
    })),
  ]
}

/** The whole words marked: a form can be matched by part of one, as `mang` of `mangeons`. */
export function matchedWords(highlights: ReadonlyArray<{ snippet?: string }>): string[] {
  const marked = new RegExp(`${MARK}([^${MARK_END}]*)${MARK_END}([\\p{L}\\p{N}\\p{M}]*)`, 'gu')
  return [
    ...new Set(
      highlights.flatMap(({ snippet = '' }) =>
        [...snippet.matchAll(marked)].map(([, word, rest]) => `${word}${rest}`),
      ),
    ),
  ]
}

export function answerOf(options: SiteSearchQuery, results: readonly Found[]): SiteSearchAnswer {
  const [main, ...ranges] = results
  const items = (main?.hits ?? []).map((hit): SiteSearchHit => {
    const matched = matchedWords(hit.highlights ?? [])
    return {
      key: hit.document.key,
      culture: hit.document.culture === INVARIANT ? '' : hit.document.culture,
      score: hit.text_match,
      text: JSON.parse(hit.document.text) as SiteSearchText,
      ...(matched.length > 0 ? { matched } : {}),
    }
  })
  const counted = (by: string): SiteSearchCount[] =>
    main?.facet_counts
      ?.find((facet) => facet.field_name === (by === 'type' ? 'type' : tagsField(by)))
      ?.counts.map(({ value, count }) => ({ value, count })) ?? []
  const { counts, countPublished } = options
  return {
    total: main?.found ?? 0,
    items,
    ...(counts || countPublished
      ? {
          counts: {
            ...Object.fromEntries((counts ?? []).map((by) => [by, counted(by)])),
            ...(countPublished
              ? {
                  published: countPublished.map(({ value }, i) => ({
                    value,
                    count: ranges[i]?.found ?? 0,
                  })),
                }
              : {}),
          },
        }
      : {}),
  }
}
