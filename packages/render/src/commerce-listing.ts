/**
 * A shop listing in the address (story 571): a collection's products, or a search's,
 * filtered, sorted and paged by query parameters a visitor can share. `sort`, `after`
 * and `q` are Crombolo's; a platform filter named one of those, or `page`, is given the
 * prefix `filter-`.
 */
import {
  COMMERCE_SORTS,
  type Collection,
  type CommerceChoice,
  type CommerceFilter,
  type CommerceSort,
  type Product,
} from '@crombolo/core'

const RESERVED = new Set(['sort', 'after', 'q', 'page'])

/** The query parameter a filter is chosen by. Pure. */
export const filterParam = (name: string): string => (RESERVED.has(name) ? `filter-${name}` : name)

/** A filter as a listing shows it: its parameter, and which values are chosen. */
export interface ListingFilter extends Omit<CommerceFilter, 'values'> {
  param: string
  values?: Array<{ value: string; label: string; count: number; chosen: boolean }>
  /** For a range: the `min-max` chosen, if any. */
  chosen?: string
}

/** One change to the address: a filter value toggled (a range set, '' clearing it), a sort, a page. */
export type ListingChange =
  | { filter: string; value: string }
  | { sort: CommerceSort | null }
  | { after: string | null }
  | { clear: true }

export interface Listing {
  /** The collection, for a collection's listing. */
  collection?: Collection
  /** The words searched for, for a search. */
  text?: string
  products: Product[]
  filters: ListingFilter[]
  sort?: CommerceSort
  /** The cursor for the next page, if there is one. */
  next?: string
  /** This page's address with one change made: the next page, a value, a sort. */
  href(change: ListingChange): string
}

/** What the address chooses for a listing offering `filters`. Pure. */
export function readListingAddress(
  params: URLSearchParams,
  filters: readonly CommerceFilter[],
): { choice: CommerceChoice; sort?: CommerceSort; after?: string; text?: string; chosen: boolean } {
  const choice: CommerceChoice = {}
  for (const filter of filters) {
    const values = params
      .getAll(filterParam(filter.name))
      .flatMap((v) => v.split(','))
      .map((v) => v.trim())
      .filter(Boolean)
    if (values.length) choice[filter.name] = [...new Set(values)]
  }
  const sortParam = params.get('sort') ?? undefined
  const sort = COMMERCE_SORTS.find((s) => s === sortParam)
  const after = params.get('after') || undefined
  const text = params.get('q')?.trim() || undefined
  return {
    choice,
    ...(sort ? { sort } : {}),
    ...(after ? { after } : {}),
    ...(text ? { text } : {}),
    chosen: Object.keys(choice).length > 0 || sort !== undefined || after !== undefined,
  }
}

/** The filters with what the choice marks chosen. Pure. */
export function listingFilters(
  filters: readonly CommerceFilter[],
  choice: CommerceChoice,
): ListingFilter[] {
  return filters.map((filter) => {
    const picked = choice[filter.name] ?? []
    const shown: ListingFilter = {
      name: filter.name,
      label: filter.label,
      kind: filter.kind,
      param: filterParam(filter.name),
      ...(filter.range ? { range: filter.range } : {}),
    }
    if (filter.kind === 'range') return picked[0] ? { ...shown, chosen: picked[0] } : shown
    return {
      ...shown,
      values: (filter.values ?? []).map((v) => ({ ...v, chosen: picked.includes(v.value) })),
    }
  })
}

/**
 * The address `url` becomes with `change` made: any change but a page's drops the
 * cursor, and the parameters a listing does not own are kept. Pure.
 */
export function listingHref(
  url: string,
  filters: readonly CommerceFilter[],
  change: ListingChange,
): string {
  const at = new URL(url, 'http://localhost')
  const params = new URLSearchParams(at.search)
  if (!('after' in change)) params.delete('after')
  if ('clear' in change) {
    for (const filter of filters) params.delete(filterParam(filter.name))
    params.delete('sort')
  } else if ('sort' in change) {
    if (change.sort) params.set('sort', change.sort)
    else params.delete('sort')
  } else if ('after' in change) {
    if (change.after) params.set('after', change.after)
    else params.delete('after')
  } else {
    const filter = filters.find((f) => f.name === change.filter)
    const param = filterParam(change.filter)
    if (filter?.kind === 'range') {
      if (change.value) params.set(param, change.value)
      else params.delete(param)
    } else {
      const held = params
        .getAll(param)
        .flatMap((v) => v.split(','))
        .filter(Boolean)
      const next = held.includes(change.value)
        ? held.filter((v) => v !== change.value)
        : [...held, change.value]
      params.delete(param)
      for (const value of next) params.append(param, value)
    }
  }
  const query = params.toString()
  return `${at.pathname}${query ? `?${query}` : ''}`
}
