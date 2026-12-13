/**
 * What the commerce pickers show and keep (story 566), apart from drawing it:
 * the picked references beside what the shop answered for them, each item's
 * status and price in words, the limits, and reordering. Pure.
 */

export const SORTS = ['relevance', 'title', 'price-ascending', 'price-descending', 'newest']

export const SORT_LABELS = {
  relevance: 'Best match',
  title: 'By name',
  'price-ascending': 'Price, low to high',
  'price-descending': 'Price, high to low',
  newest: 'Newest first',
}

/** A setting from the editor's config, as a collection or a plain list gives it. */
export function setting(config, alias) {
  if (!config) return undefined
  if (typeof config.getValueByAlias === 'function') return config.getValueByAlias(alias)
  if (Array.isArray(config)) return config.find((entry) => entry.alias === alias)?.value
  return config[alias]
}

const count = (value) => {
  const n = Array.isArray(value) ? value[0] : value
  const number = typeof n === 'string' ? Number(n) : n
  return Number.isInteger(number) && number >= 0 ? number : 0
}

/** The products picker's settings: fewest, most (0 for no limit), and the collection. */
export function productSettings(config) {
  const collection = setting(config, 'collection')
  return {
    min: count(setting(config, 'min')),
    max: count(setting(config, 'max')),
    collection: typeof collection === 'string' && collection.trim() ? collection.trim() : undefined,
  }
}

/** The collection picker's defaults: the order and the page size a page starts from. */
export function collectionSettings(config) {
  const sort = setting(config, 'sort')
  const chosen = Array.isArray(sort) ? sort[0] : sort
  return {
    sort: SORTS.includes(chosen) ? chosen : 'relevance',
    pageSize: count(setting(config, 'pageSize')) || 24,
  }
}

/** The references a stored value holds: `{ handle, id }`, or a handle alone. */
export function references(value) {
  const list = Array.isArray(value) ? value : value ? [value] : []
  return list.flatMap((item) => {
    if (typeof item === 'string') return item ? [{ handle: item }] : []
    if (!item || typeof item !== 'object') return []
    const handle = typeof item.handle === 'string' ? item.handle : ''
    const id = typeof item.id === 'string' ? item.id : undefined
    return handle || id ? [{ handle, ...(id ? { id } : {}) }] : []
  })
}

/** What a page stores for an item the shop answered: its handle and id, nothing more. */
export const referenceTo = (item) => ({ handle: item.handle, id: item.id })

const sameItem = (ref, item) =>
  (ref.id !== undefined && ref.id === item.id) || (ref.handle !== '' && ref.handle === item.handle)

/**
 * Each picked reference beside what the shop answered: the item, or `missing`
 * when the shop has none by its id or its handle any more.
 */
export function pickedRows(refs, items) {
  return refs.map((ref) => {
    const byId = ref.id === undefined ? undefined : items.find((item) => item.id === ref.id)
    const item = byId ?? items.find((candidate) => sameItem(ref, candidate))
    return item ? { ref, item, missing: false } : { ref, item: undefined, missing: true }
  })
}

/** A word for an item that is not for sale, or '' for one that is. */
export function statusLabel(item) {
  if (!item) return 'Missing'
  if (item.status === 'draft') return 'Draft'
  if (item.status === 'unlisted') return 'Not on this storefront'
  return ''
}

/** A price as the editor reads it, in the shop's currency. */
export function priceLabel(money, locale) {
  if (!money) return ''
  const amount = Number(money.amount)
  if (!Number.isFinite(amount)) return ''
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: money.currency }).format(
      amount,
    )
  } catch {
    return `${money.amount} ${money.currency}`
  }
}

/** Whether another product may be added. */
export const canAdd = (picked, max) => max === 0 || picked < max

/** What the editor is told about the limits, or '' when the pick is within them. */
export function limitMessage(picked, { min, max }) {
  const products = (n) => `${n} product${n === 1 ? '' : 's'}`
  if (min > 0 && picked > 0 && picked < min) return `Pick at least ${products(min)}.`
  if (max > 0 && picked > max) return `Pick at most ${products(max)}.`
  return ''
}

/** The list with one entry moved, by index; the same list when the move goes nowhere. */
export function move(list, from, to) {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return list
  const next = [...list]
  const [entry] = next.splice(from, 1)
  next.splice(to, 0, entry)
  return next
}

/**
 * A collection's stored value: its reference, with the order and page size
 * only where they differ from the data type's.
 */
export function collectionValue(item, { sort, pageSize }, defaults) {
  if (!item) return undefined
  return {
    ...referenceTo(item),
    ...(sort && sort !== defaults.sort ? { sort } : {}),
    ...(pageSize && pageSize !== defaults.pageSize ? { pageSize } : {}),
  }
}

/** Seconds to wait before asking a busy shop again: what it said, within reason. */
export const retryAfter = (seconds) =>
  Number.isFinite(seconds) ? Math.min(Math.max(1, seconds), 30) : 2

/**
 * The other pages holding a picked item (story 574): matched by id, else handle,
 * the page being edited left out.
 */
export function otherPages(ref, usedOn, page) {
  const found = (usedOn ?? []).find(
    (entry) =>
      (ref.id && entry.ref?.id === ref.id) || (!ref.id && entry.ref?.handle === ref.handle),
  )
  return (found?.pages ?? []).filter((p) => !page || p.key.toLowerCase() !== page.toLowerCase())
}

export const usedOnLabel = (count) =>
  count === 1 ? 'Used on 1 other page' : `Used on ${count} other pages`
