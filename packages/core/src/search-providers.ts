/**
 * The interfaces a search provider implements (story 273): one for backoffice
 * search, over drafts, and one for site search, over published pages. The
 * database providers in `@crombolo/data` are the defaults; a site replaces
 * either in `crombolo.config.ts`. Crombolo still decides what an item's text
 * is and who may see a result: a provider stores the documents it is given
 * and finds them again. docs/search.md, "Providers".
 */

/**
 * Lowercase words without diacritics: letters and digits only, everything else
 * a separator. The index stores text in this form, so the full-text engines on
 * both dialects only ever split on spaces, and match the same way. A provider
 * folds a query with it to meet what it was given.
 */
export function searchWords(text: string): string[] {
  return text
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word.length > 0)
}

/** The distinct words of a query, at most a dozen: what every result must hold by prefix. */
export function searchTerms(query: string): string[] {
  return [...new Set(searchWords(query))].slice(0, 12)
}

/** What an indexed item is. */
export type SearchKind = 'document' | 'media' | 'member'

/** Umbraco's names for the two backoffice indexes, which the dashboard shows. */
export type BackofficeIndexName = 'InternalIndex' | 'MembersIndex'

/** The kinds each backoffice index covers. */
export const BACKOFFICE_INDEX_KINDS: Readonly<Record<BackofficeIndexName, readonly SearchKind[]>> =
  {
    InternalIndex: ['document', 'media'],
    MembersIndex: ['member'],
  }

/** The item a provider is given its documents for. */
export interface SearchItem {
  /** The node's id, which `matches` answers with. */
  id: number
  key: string
  kind: SearchKind
  contentTypeAlias: string
  /** Node ids from the root down to the item itself, for access filtering. */
  path: readonly number[]
  trashed: boolean
}

/** An item in one culture, '' when invariant: backoffice search's document. */
export interface BackofficeSearchEntry {
  culture: string
  /** Folded words: the name, and for a member its e-mail and username. */
  name: string
  /** Folded words of the item's draft values. */
  body: string
  /** The same text by property alias, as Show fields lists it. */
  fields: Record<string, string[]>
}

/** An item in one culture, '' when invariant, as a provider keeps it: what Show fields lists. */
export interface StoredSearchDocument {
  culture: string
  fields: Array<{ name: string; values: string[] }>
}

/** A page's text in one culture, by the weight `site-search` gives each property. */
export interface SiteSearchText {
  name: string
  high: string[]
  normal: string[]
  low: string[]
}

/** A published page in one culture, '' when invariant: site search's document. */
export interface SiteSearchEntry {
  culture: string
  /** The cultures it is searched in: its own, or each of the site's for an invariant page. */
  searchedIn?: readonly string[]
  text: SiteSearchText
  /** The page's tags as written, by the alias of the Tags property holding them. */
  tags?: Readonly<Record<string, readonly string[]>>
  /** When the page was last published in this culture, as an ISO instant. */
  publishedAt?: string
}

/** A page's text, tags and publish date as the fields Show fields lists, without the empty ones. */
export function siteSearchFields(
  { name, high, normal, low }: SiteSearchText,
  tags: Readonly<Record<string, readonly string[]>> = {},
  publishedAt?: string,
): StoredSearchDocument['fields'] {
  return [
    { name: 'name', values: [name] },
    { name: 'high', values: high },
    { name: 'normal', values: normal },
    { name: 'low', values: low },
    ...Object.entries(tags).map(([property, held]) => ({ name: property, values: [...held] })),
    { name: 'published', values: publishedAt ? [publishedAt] : [] },
  ].filter(({ values }) => values.length > 0)
}

/** The filters beyond page type a site search provider may know. */
export type SiteSearchFilter = 'tags' | 'published'

export interface SearchMatch {
  id: number
  score: number
}

export interface BackofficeSearchHit {
  key: string
  score: number
  fields: Array<{ name: string; values: string[] }>
}

/**
 * Protected nodes, by id, that the person searching may not open and may
 * (`branchAccess`). A page is left out when the nearest of them on its path is
 * denied: `openTo` says so.
 */
export interface SearchAccess {
  denied: readonly number[]
  allowed: readonly number[]
  /**
   * The allowed nodes somewhere below each denied one, by the denied node's id: a page on a
   * denied node's path is open when one of these is on it too, for every denied node there
   * (story 596). For a provider that filters in a query of its own, where `openTo` cannot run.
   */
  inside?: Readonly<Record<number, readonly number[]>>
}

export interface SiteSearchQuery {
  /** Lowercase; an invariant page ('' culture) matches every culture. */
  culture: string
  /** The site's default culture, for a search in none; lowercase. */
  defaultCulture?: string
  /** Content type aliases; every type when empty or absent. */
  types?: readonly string[]
  access?: SearchAccess
  /** By Tags property: a page has one of the tags of each, compared as `foldTag` folds. */
  tags?: Readonly<Record<string, readonly string[]>>
  /** ISO instants: published at or after `from`, and earlier than `before`. */
  published?: { from?: string; before?: string }
  /**
   * What to count matches by: `type`, a Tags property's alias, or publish dates as
   * `published:<from>..<to>`, which a provider is given in `countPublished` instead.
   */
  counts?: readonly string[]
  /** Ranges of publish dates to count matches in, answered under `counts.published`. */
  countPublished?: readonly PublishedCountRange[]
  skip: number
  take: number
}

/** A range to count: `value` as it was asked for, and its ends as `published` has them. */
export interface PublishedCountRange {
  value: string
  from?: string
  before?: string
}

/** A value and how many matches have it. */
export interface SiteSearchCount {
  value: string
  count: number
}

export interface SiteSearchAnswer {
  total: number
  items: SiteSearchHit[]
  /**
   * By each of the query's `counts`, most first, over what the person may see; and under
   * `published` each of `countPublished`, in the order asked for and zeros too.
   */
  counts?: Record<string, SiteSearchCount[]>
}

export interface SiteSearchHit {
  key: string
  culture: string
  score: number
  /** The text an excerpt is cut from. */
  text: SiteSearchText
  /** The words of the page that matched, where they are not the query's own, for the excerpt to mark. */
  matched?: readonly string[]
}

export interface SearchProviderHealth {
  ok: boolean
  detail?: string
}

export interface BackofficeSearchProvider {
  /** Shown in settings and on the status check. */
  readonly name: string
  /** Replaces what is stored for the item; no entries means nothing to find. */
  write(item: SearchItem, entries: readonly BackofficeSearchEntry[]): Promise<void>
  /** The item was deleted for good. */
  remove(item: Pick<SearchItem, 'id' | 'key' | 'kind'>): Promise<void>
  /** Items holding every word of `query` as a word prefix, best first, at most `limit`. */
  matches(
    query: string,
    options: { kinds: readonly SearchKind[]; limit: number },
  ): Promise<SearchMatch[]>
  /** What Search indexes searches: every stored field of each hit, best first. */
  query(
    index: BackofficeIndexName,
    query: string,
    /** `culture`, lowercase, narrows it to one language and to what has none. */
    paging: { skip: number; take: number; culture?: string },
  ): Promise<{ total: number; items: BackofficeSearchHit[] }>
  /** What is kept for an item, by language; a provider without it has no fields to show. */
  stored?(item: Pick<SearchItem, 'id' | 'key' | 'kind'>): Promise<StoredSearchDocument[]>
  stats(index: BackofficeIndexName): Promise<{ documentCount: number; fieldCount: number }>
  /** Forgets an index before it is rebuilt; absent where a rebuild overwrites in place. */
  clear?(index: BackofficeIndexName): Promise<void>
  health?(): Promise<SearchProviderHealth>
}

export interface SiteSearchProvider {
  readonly name: string
  /**
   * What it still needs before it works, said to a person, such as "Search needs an API key";
   * undefined when nothing. Settings marks its card with it.
   */
  missing?(): string | undefined
  /** The filters it knows beyond page type. A search using another is refused, never passed on. */
  readonly filters?: readonly SiteSearchFilter[]
  /** Whether it answers `counts`. */
  readonly counts?: boolean
  /** Whether it answers `countPublished`. */
  readonly countsPublished?: boolean
  /** Replaces what is stored for the page; no entries means it is not to be found. */
  write(item: SearchItem, entries: readonly SiteSearchEntry[]): Promise<void>
  remove(item: Pick<SearchItem, 'id' | 'key' | 'kind'>): Promise<void>
  /** Pages holding every word as a word prefix, best first; `total` counts what may be seen. */
  query(query: string, options: SiteSearchQuery): Promise<SiteSearchAnswer>
  /** What is kept for a page, by language; a provider without it has no fields to show. */
  stored?(item: Pick<SearchItem, 'id' | 'key' | 'kind'>): Promise<StoredSearchDocument[]>
  stats(): Promise<{ documentCount: number }>
  clear?(): Promise<void>
  health?(): Promise<SearchProviderHealth>
  /**
   * Writes many pages at once, in place of `write`. Answers those it could not take, which
   * are tried again later; throws when it does not answer at all.
   */
  writeAll?(pages: readonly SiteSearchPage[]): Promise<SiteSearchRejection[]>
  /** Whether it holds an index for this site. `missing` has Crombolo fill one unasked. */
  prepared?(): Promise<SiteSearchPrepared>
  /**
   * Starts an index beside the one in use, which goes on answering. Every page is then
   * written again, to both, until `filled`.
   */
  refill?(): Promise<void>
  /** Every page has been written since `refill`: the new index takes over. */
  filled?(): Promise<void>
  /** Takes the site's synonyms, in place of those it has; a provider without it takes none. */
  synonyms?(groups: readonly SynonymGroup[], cultures: readonly string[]): Promise<void>
  /** How what it holds differs from these, by the groups' ids. */
  synonymsDiffer?(
    groups: readonly SynonymGroup[],
    cultures: readonly string[],
  ): Promise<SynonymDifference>
}

/** Words or phrases that mean the same, in one language or, with no culture, in all of them. */
export interface SynonymGroup {
  id: string
  words: readonly string[]
  culture: string | null
}

export interface SynonymDifference {
  /** Groups it does not hold, or holds otherwise. */
  missing: string[]
  /** Groups it holds that the site does not have. */
  extra: string[]
}

/** `filling`: one is being filled, and there is none to answer from until it is. */
export type SiteSearchPrepared = 'ready' | 'filling' | 'missing'

export interface SiteSearchPage {
  item: SearchItem
  entries: readonly SiteSearchEntry[]
}

export interface SiteSearchRejection {
  /** The node's id. */
  id: number
  error: string
}

/** `SearchAccess.inside` for these nodes, each with its path from the root down to itself. Pure. */
export function allowedInside(
  denied: readonly number[],
  allowed: ReadonlyArray<{ id: number; path: readonly number[] }>,
): Record<number, number[]> {
  return Object.fromEntries(
    denied.map((id) => [id, allowed.filter((a) => a.path.includes(id)).map((a) => a.id)]),
  )
}

/**
 * Whether a page on `path` (root first, the page last) is open to the person
 * `access` describes: the nearest protected node on it decides. Pure.
 */
export function openTo(path: readonly number[], access: SearchAccess | undefined): boolean {
  if (!access) return true
  const denied = new Set(access.denied)
  const allowed = new Set(access.allowed)
  for (let i = path.length - 1; i >= 0; i--) {
    const id = path[i] as number
    if (denied.has(id)) return false
    if (allowed.has(id)) return true
  }
  return true
}
