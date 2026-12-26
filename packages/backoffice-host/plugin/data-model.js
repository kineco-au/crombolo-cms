/**
 * Custom tables (story 549): the site's own tables and its extensions', on each side. Their
 * addresses, the list grouped by owner and by who writes each, a rows read's query, and how a
 * value is shown. Pure, so each is tested on its own.
 */

/** @typedef {'here' | 'live'} Side */
/** @typedef {{ name: string, type: string, primaryKey: boolean, hidden?: boolean }} Column */
/** @typedef {{ name: string, madeHere: boolean, shows: 'rows' | 'count', total: number | null, columns: Column[] }} Table */
/** @typedef {{ id: string, name: string, tables: Table[] }} Owner */

/** How many rows are read at a time. */
export const ROWS_PAGE = 50

/** The section's address on each side, below the back office. */
export const DATA_PATH = { here: 'section/tables', live: 'live/section/tables' }

/**
 * A table's address on a side.
 *
 * @param {Side} side
 * @param {string} owner
 * @param {string} table
 */
export const tablePath = (side, owner, table) =>
  `${DATA_PATH[side]}/table/${encodeURIComponent(owner)}/${encodeURIComponent(table)}`

/**
 * The table a path below the back office opens, or undefined.
 *
 * @param {Side} side
 * @param {string} path e.g. `section/tables/table/site/orders`
 */
export function tableAt(side, path) {
  const prefix = `${DATA_PATH[side]}/table/`
  if (!path?.startsWith(prefix)) return undefined
  const [owner, table] = path.slice(prefix.length).split(/[?#]/)[0].split('/')
  if (!owner || !table) return undefined
  try {
    return { owner: decodeURIComponent(owner), table: decodeURIComponent(table) }
  } catch {
    return undefined
  }
}

/** The two groups each owner's tables fall in, in order. */
export const WRITERS = [
  { madeHere: true, label: 'Made here' },
  { madeHere: false, label: 'Written on the live site' },
]

/**
 * Each owner with its tables in the groups that hold any, made here first.
 *
 * @param {Owner[] | undefined} owners
 */
export const groupTables = (owners) =>
  (owners ?? []).map((owner) => ({
    id: owner.id,
    name: owner.name,
    groups: WRITERS.map((writer) => ({
      label: writer.label,
      tables: owner.tables.filter((table) => table.madeHere === writer.madeHere),
    })).filter((group) => group.tables.length > 0),
  }))

/**
 * Where a read goes: this site's `data/…`, or the live site's through it.
 *
 * @param {Side} side
 * @param {string} path below `data/`, e.g. `tables`
 * @param {Record<string, unknown>} [query]
 * @param {string} [root] the plugin's API, e.g. `/umbraco/crombolo/api`
 */
export function dataAddress(side, path, query = {}, root = '/umbraco/crombolo/api') {
  const params = new URLSearchParams()
  for (const [name, value] of Object.entries(query))
    if (value !== undefined && value !== null && value !== '') params.set(name, String(value))
  const search = params.toString()
  return `${root}/${side === 'live' ? 'live/' : ''}data/${path}${search ? `?${search}` : ''}`
}

/**
 * The path of a table's rows below `data/`.
 *
 * @param {string} owner
 * @param {string} table
 */
export const rowsPath = (owner, table) =>
  `tables/${encodeURIComponent(owner)}/${encodeURIComponent(table)}/rows`

/**
 * What a rows read asks: a page, the sort where one is chosen, and the filter where it has a
 * value.
 *
 * @param {{ skip?: number, sort?: { column: string, dir: 'asc' | 'desc' }, filter?: { column: string, value: string } }} state
 */
export const rowsQuery = (state) => ({
  skip: state.skip ?? 0,
  take: ROWS_PAGE,
  ...(state.sort ? { sort: state.sort.column, dir: state.sort.dir } : {}),
  ...(state.filter?.column && state.filter.value.trim()
    ? { filter: state.filter.column, value: state.filter.value.trim() }
    : {}),
})

/**
 * The sort after a column's heading is pressed: that column up, or the other way if it is
 * already sorted by it.
 *
 * @param {{ column: string, dir: 'asc' | 'desc' } | undefined} sort
 * @param {string} column
 */
export const nextSort = (sort, column) =>
  sort?.column === column
    ? { column, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
    : { column, dir: 'asc' }

const UNFILTERED = new Set(['json', 'timestamp'])

/**
 * The columns a filter may be set on: shown, and not JSON or a time.
 *
 * @param {Column[] | undefined} columns
 */
export const filterable = (columns) =>
  (columns ?? []).filter((column) => !column.hidden && !UNFILTERED.has(column.type))

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' })

/**
 * A value as a cell shows it.
 *
 * @param {unknown} value
 * @param {Column} [column]
 * @returns {{ text: string, hidden?: boolean, empty?: boolean }}
 */
export function cell(value, column, format = (date) => day.format(date)) {
  if (value && typeof value === 'object' && /** @type {any} */ (value).hidden === true)
    return { text: 'Hidden', hidden: true }
  if (value === null || value === undefined) return { text: '', empty: true }
  if (typeof value === 'boolean') return { text: value ? 'Yes' : 'No' }
  if (column?.type === 'timestamp' && typeof value === 'string') {
    const date = new Date(value)
    return { text: Number.isNaN(date.getTime()) ? value : format(date) }
  }
  if (typeof value === 'object') return { text: JSON.stringify(value) }
  return { text: String(value) }
}

/**
 * How many rows, as the list and the page say it.
 *
 * @param {number | null | undefined} total
 */
export const rowsWords = (total) =>
  typeof total === 'number' ? `${total.toLocaleString()} ${total === 1 ? 'row' : 'rows'}` : ''

/**
 * Which rows a page shows, e.g. `51–100 of 230`.
 *
 * @param {number} skip
 * @param {number} count on this page
 * @param {number} total
 */
export const pageWords = (skip, count, total) =>
  count === 0
    ? `0 of ${total.toLocaleString()}`
    : `${skip + 1}–${skip + count} of ${total.toLocaleString()}`
