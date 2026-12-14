/**
 * A listing's filters and sort as a plain form: each value with its count, a price
 * range, the sort. It works without JavaScript; with it, a change sends the form.
 * Give it a listing from `site().commerce.listing()` or `search()`.
 * Written by `crombolo commerce add`: yours to change.
 */
import { Island } from '@crombolo/crombolo'
import type { Listing } from '@crombolo/crombolo/server'

const SORTS = [
  ['', 'Featured'],
  ['title', 'Name'],
  ['price-ascending', 'Price, low to high'],
  ['price-descending', 'Price, high to low'],
  ['newest', 'Newest'],
] as const

export default function ProductFilters({ listing }: { listing: Listing }) {
  return (
    <Island name="product-filters">
      <form class="product-filters" method="get">
        {listing.text !== undefined ? <input type="hidden" name="q" value={listing.text} /> : null}
        {listing.filters.map((filter) =>
          filter.kind === 'range' ? (
            <fieldset>
              <legend>{filter.label}</legend>
              <input
                type="text"
                name={filter.param}
                value={filter.chosen ?? ''}
                placeholder={`${filter.range?.min ?? ''}-${filter.range?.max ?? ''}`}
                inputmode="numeric"
              />
            </fieldset>
          ) : (
            <fieldset>
              <legend>{filter.label}</legend>
              {(filter.values ?? []).map((value) => (
                <label>
                  <input
                    type="checkbox"
                    name={filter.param}
                    value={value.value}
                    checked={value.chosen}
                  />{' '}
                  {value.label} <span class="product-filters-count">({value.count})</span>
                </label>
              ))}
            </fieldset>
          ),
        )}
        <label>
          Sort{' '}
          <select name="sort">
            {SORTS.map(([value, label]) => (
              <option value={value} selected={(listing.sort ?? '') === value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit">Show</button>
      </form>
    </Island>
  )
}
