/**
 * The live site's pages and media as Live Content and Live Media show them (story 546): their
 * addresses on each side, a tree level read a page at a time, how an item differs from this
 * side in words, and how a page as published is laid out. Pure, so each is tested on its own.
 */

/** How many of a tree level are read at a time. */
export const LEVEL_PAGE = 50

/** @typedef {'content' | 'media'} LiveKind */
/** @typedef {{ mark?: string, change?: { key: string, name?: string | null }, workspace?: { key: string, name: string }, link?: string }} Here */
/** @typedef {{ key: string, name: string, type?: { alias?: string, icon?: string }, hasChildren?: boolean, published?: boolean, here?: Here, madeThere?: boolean }} LiveItem */
/** @typedef {{ items: LiveItem[], total?: number, loading?: boolean, failed?: boolean }} Level */

/** Each section's address on the live side, below the back office. */
export const LIVE_SECTION_PATH = {
  content: 'live/section/content',
  media: 'live/section/content/media',
}

/**
 * An item's address on the live side.
 *
 * @param {LiveKind} kind
 * @param {string} key
 */
export const livePath = (kind, key) => `${LIVE_SECTION_PATH[kind]}/item/${encodeURIComponent(key)}`

/**
 * The key of the item a path below the back office opens, or undefined.
 *
 * @param {LiveKind} kind
 * @param {string} path e.g. `live/section/content/item/<key>`
 */
export function keyAt(kind, path) {
  const prefix = `${LIVE_SECTION_PATH[kind]}/item/`
  if (!path?.startsWith(prefix)) return undefined
  const key = path.slice(prefix.length).split(/[/?#]/)[0]
  return key ? decodeURIComponent(key) : undefined
}

/**
 * The same item on this side, by its key.
 *
 * @param {LiveKind} kind
 * @param {string} key
 */
export const herePath = (kind, key) =>
  kind === 'media'
    ? `section/content/media/workspace/media/edit/${encodeURIComponent(key)}`
    : `section/content/workspace/document/edit/${encodeURIComponent(key)}`

/** A level not read yet. */
export const emptyLevel = () => /** @type {Level} */ ({ items: [] })

/**
 * A level with the next page read added; an item already there is not listed twice.
 *
 * @param {Level} level
 * @param {{ total?: number, items?: LiveItem[] }} answer
 * @returns {Level}
 */
export function withPage(level, answer) {
  const seen = new Set(level.items.map((item) => item.key))
  const items = [...level.items, ...(answer?.items ?? []).filter((item) => !seen.has(item.key))]
  return { items, total: answer?.total ?? items.length }
}

/** Whether a level has more to read. @param {Level} level */
export const moreToLoad = (level) => level.total !== undefined && level.items.length < level.total

/**
 * The query that reads a level's next page.
 *
 * @param {string | undefined} parent the key it is below; none for the roots
 * @param {Level} level
 */
export const nextQuery = (parent, level) => ({
  ...(parent ? { parent } : {}),
  skip: level.items.length,
  take: LEVEL_PAGE,
})

/**
 * Where a level is read: the person's roots, or below a key.
 *
 * @param {LiveKind} kind
 * @param {string | undefined} parent
 */
export const levelPath = (kind, parent) => (parent ? kind : `${kind}/roots`)

/**
 * What finds items by name: the live site's search for pages, a name filter for media.
 *
 * @param {LiveKind} kind
 * @param {string} words
 */
export const findRead = (kind, words) =>
  kind === 'media'
    ? { path: 'media', query: { name: words, skip: 0, take: LEVEL_PAGE } }
    : { path: 'content/search', query: { q: words } }

/**
 * How an item differs from this side, as the line on its page says it; undefined where it is
 * the same.
 *
 * @param {Here | undefined} here
 * @returns {{ text: string, link?: string } | undefined}
 */
export function markLine(here) {
  const link = here?.link ? { link: here.link } : {}
  switch (here?.mark) {
    case 'newer-here': {
      const where = here.workspace?.name ?? here.change?.name
      return { text: where ? `Newer here, in ${where}` : 'Newer here', ...link }
    }
    case 'changed-there':
      return { text: 'Changed on the live site', ...link }
    case 'removed-here':
      return { text: 'Removed on this side', ...link }
    case 'only-there':
      return { text: 'Only on the live site' }
    default:
      return undefined
  }
}

const TAGS = {
  'newer-here': 'Newer here',
  'changed-there': 'Changed there',
  'removed-here': 'Removed here',
}

/**
 * The few words beside an item in the tree, or none.
 *
 * @param {LiveItem} item
 */
export function treeTag(item) {
  if (item.published === false) return 'Not published there'
  return TAGS[item.here?.mark ?? '']
}

/** A day as the person's browser writes it. @param {string} iso */
export const day = (iso) => {
  const at = new Date(iso)
  return Number.isNaN(at.getTime()) ? '' : at.toLocaleDateString()
}

/**
 * The variant shown for a culture: the culture's, or the only one.
 *
 * @param {{ variants?: Array<{ culture: string | null, name?: string, publishedAt: string | null }> }} item
 * @param {string | null | undefined} culture
 */
export const variantFor = (item, culture) =>
  (item.variants ?? []).find((v) => v.culture === (culture ?? null)) ?? item.variants?.[0]

/**
 * The cultures a page has tabs for: none for a page in one language.
 *
 * @param {{ variants?: Array<{ culture: string | null }> }} item
 * @returns {string[]}
 */
export function cultureTabs(item) {
  const cultures = (item.variants ?? []).flatMap((v) => (v.culture ? [v.culture] : []))
  return cultures.length > 1 ? cultures : []
}

/**
 * Whether the page is live in a culture: published there, and the culture's variant too.
 *
 * @param {{ published?: boolean, variants?: Array<{ culture: string | null, publishedAt: string | null }> }} item
 * @param {string | null | undefined} culture
 */
export function liveIn(item, culture) {
  if (item.published === false) return false
  const variant = variantFor(item, culture)
  return !variant || Boolean(variant.publishedAt)
}

/**
 * The values shown for a culture: its own and those every culture shares.
 *
 * @template {{ culture: string | null }} V
 * @param {{ values?: V[] }} item
 * @param {string | null | undefined} culture
 * @returns {V[]}
 */
export const valuesFor = (item, culture) =>
  (item.values ?? []).filter((v) => v.culture === null || !culture || v.culture === culture)

/**
 * When and by which change the item went live there, for a culture.
 *
 * @param {{ change?: { name?: string | null, appliedAt?: string } | null, variants?: Array<{ culture: string | null, publishedAt: string | null }> }} item
 * @param {string | null | undefined} culture
 * @param {(iso: string) => string} [format]
 */
export function liveSince(item, culture, format = day) {
  const at = variantFor(item, culture)?.publishedAt ?? item.change?.appliedAt
  if (!at) return undefined
  const name = item.change?.name
  return `Live since ${format(at)}${name ? `, in ${name}` : ''}`
}

/**
 * The rows of an item's history there, newest first as given.
 *
 * @param {Array<{ at: string, by?: string | null, change?: { name?: string | null } | null, live?: boolean }> | undefined} history
 * @param {(iso: string) => string} [format]
 */
export const historyRows = (history, format = day) =>
  (history ?? []).map((row) => ({
    at: format(row.at),
    by: row.by ?? '',
    change: row.change?.name ?? '',
    live: row.live === true,
  }))

/** A file's size in words. @param {number | undefined} bytes */
export function fileSize(bytes) {
  if (bytes === undefined || bytes === null || !Number.isFinite(bytes)) return ''
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

/** Whether a file is shown as a picture. @param {{ mime?: string } | null | undefined} file */
export const isPicture = (file) => Boolean(file?.mime?.startsWith('image/'))

/** How wide a media item's picture is read: twice the space it is shown in, for sharp screens. */
export const PREVIEW_WIDTH = 1200
