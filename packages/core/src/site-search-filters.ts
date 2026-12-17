/**
 * Site search's filters (story 588): the tags and publish dates a search is
 * narrowed by, read from what a template, an address or a command gives, and
 * the refusal of what a provider does not offer. docs/search.md, "Filters".
 */
import { dateFromText } from './property-values.ts'
import type {
  PublishedCountRange,
  SiteSearchProvider,
  SiteSearchQuery,
} from './search-providers.ts'

/** A tag as filters compare it: trimmed, composed and lowercase. */
export function foldTag(tag: string): string {
  return tag.trim().normalize('NFC').toLowerCase()
}

/** Thrown for a search this site's provider cannot answer as asked. */
export class SiteSearchRefused extends Error {}

/**
 * Site search cannot be answered now (story 596): the service behind it is down, slow, or not
 * filled yet. What a provider throws, and what any other failure of its becomes.
 */
export class SiteSearchUnavailable extends Error {}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const DAY_MS = 86_400_000

/**
 * A range of publish dates as instants, `from` inclusive and `before` not: a
 * `to` that is a day alone takes in the whole of it. Undefined when neither end
 * is given; `problem` names an end that is not a date.
 */
export function publishedRange(
  from: Date | string | null | undefined,
  to: Date | string | null | undefined,
): { range?: { from?: string; before?: string }; problem?: 'from' | 'to' } {
  const read = (value: Date | string | null | undefined) => {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value
    return value?.trim() ? (dateFromText(value) ?? null) : undefined
  }
  const start = read(from)
  const end = read(to)
  if (start === null) return { problem: 'from' }
  if (end === null) return { problem: 'to' }
  if (!start && !end) return {}
  const wholeDay = typeof to === 'string' && DATE_ONLY.test(to.trim())
  return {
    range: {
      ...(start ? { from: start.toISOString() } : {}),
      ...(end ? { before: new Date(end.getTime() + (wholeDay ? DAY_MS : 1)).toISOString() } : {}),
    },
  }
}

/** Tags by property without the blank ones; a property left with none is no filter. */
export function tagFilters(
  tags: Readonly<Record<string, string | readonly string[] | undefined>> | undefined,
): Record<string, string[]> | undefined {
  const out = Object.entries(tags ?? {}).flatMap(([property, value]): Array<[string, string[]]> => {
    const wanted = (typeof value === 'string' ? [value] : (value ?? [])).filter((tag) => tag.trim())
    return wanted.length > 0 ? [[property, [...wanted]]] : []
  })
  return out.length > 0 ? Object.fromEntries(out) : undefined
}

/** `<property>=<value>` pairs as tags by property; undefined when one is not a pair. */
export function tagPairs(pairs: readonly string[]): Record<string, string[]> | undefined {
  const out: Record<string, string[]> = Object.create(null)
  for (const pair of pairs) {
    const at = pair.indexOf('=')
    const property = pair.slice(0, at).trim()
    const value = pair.slice(at + 1).trim()
    if (at < 1 || !property || !value) return undefined
    out[property] = [...(out[property] ?? []), value]
  }
  return { ...out }
}

const PUBLISHED = 'published:'

/**
 * `counts` as asked for, parted into what is counted by value and the ranges of publish dates,
 * written `published:<from>..<to>` with either end left out; `problem` names one that is neither.
 */
export function countsAsked(asked: readonly string[]): {
  counts: string[]
  ranges: PublishedCountRange[]
  problem?: string
} {
  const counts: string[] = []
  const ranges: PublishedCountRange[] = []
  for (const by of asked) {
    if (!by.startsWith(PUBLISHED)) {
      counts.push(by)
      continue
    }
    const value = by.slice(PUBLISHED.length)
    const [from = '', to = '', ...more] = value.split('..')
    const { range, problem } = publishedRange(from, to)
    if (!value.includes('..') || more.length > 0 || problem || !range)
      return {
        counts,
        ranges,
        problem: `"${by}" must be published:<from>..<to>, such as published:2026-01-01..2026-03-31.`,
      }
    ranges.push({ value, ...range })
  }
  return { counts, ranges }
}

/** Why `provider` cannot answer `query`: a filter it does not know, or counts it does not give. */
export function siteSearchRefusal(
  provider: Pick<SiteSearchProvider, 'name' | 'filters' | 'counts' | 'countsPublished'>,
  query: Pick<SiteSearchQuery, 'tags' | 'published' | 'counts' | 'countPublished'>,
): string | undefined {
  if ((query.counts?.length || query.countPublished?.length) && !provider.counts)
    return `Site search with ${provider.name} gives no counts: they need a search provider that does, set as search.site in crombolo.config.ts.`
  if (query.countPublished?.length && !provider.countsPublished)
    return `Site search with ${provider.name} cannot count by date.`
  const known = provider.filters ?? []
  if (query.tags && !known.includes('tags'))
    return `Site search with ${provider.name} cannot filter by tag.`
  if (query.published && !known.includes('published'))
    return `Site search with ${provider.name} cannot filter by date.`
  return undefined
}
