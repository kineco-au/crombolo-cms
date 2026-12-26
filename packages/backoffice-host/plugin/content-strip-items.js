/**
 * What the menu under Site offers (story 289), and which item a page belongs
 * to. Pure, so each is tested on its own. Each place is a grant of its own and
 * lives at an address under Site (story 385): Content (pages and files), Components (once
 * Structure, story 522), Media, Library and Translation, which is what a workspace holds (story 419).
 * Forms and Shared code are rows of Components (story 524), Workflows a Settings card since
 * story 674; someone with Code and
 * not Components has it open on that alone. Approvals is a section of its own, form entries
 * included (story 542).
 */

const PAGES = 'Crombolo.Section.Pages'
const MEDIA = 'Umb.Section.Media'
const LIBRARY = 'Umb.Section.Library'
const TRANSLATION = 'Umb.Section.Translation'
const STRUCTURE = 'Crombolo.Section.Types'
const CODE = 'Crombolo.Section.Code'
/** What someone without Components opens in its place: their shared code. */
const STRUCTURE_ELSE = [{ path: 'section/content/code', section: CODE }]

const ITEMS = [
  // The site's tree: its pages, and the files it serves (story 450).
  { label: 'Content', path: 'section/content', section: PAGES },
  { label: 'Media', path: 'section/content/media', section: MEDIA },
  { label: 'Library', path: 'section/content/library', section: LIBRARY },
  {
    label: 'Components',
    path: 'section/content/structure',
    section: STRUCTURE,
    or: STRUCTURE_ELSE,
  },
  { label: 'Translation', path: 'section/content/translation', section: TRANSLATION },
]

/** Every workspace, and what each is, at the end of the strip where workspaces are on. */
export const WORKSPACES = { label: 'Workspaces', path: 'section/content/workspaces' }

/** Each place's address under Content, by the item it is. */
const PLACES = {
  media: 'Media',
  library: 'Library',
  translation: 'Translation',
  structure: 'Components',
  code: 'Components',
  workspaces: 'Workspaces',
}

/**
 * Every place under Content this user may open, however few.
 *
 * @param {{ allowedSections?: string[], fallbackPermissions?: string[], isAdmin?: boolean } | undefined} user
 */
export function placesFor(user) {
  const allowed = user?.allowedSections ?? []
  return ITEMS.flatMap((item) => {
    if (allowed.includes(item.section)) return [item]
    const other = (item.or ?? []).find((or) => allowed.includes(or.section))
    return other ? [{ ...item, ...other }] : []
  })
}

/**
 * The items this user may open. One alone is no menu, so it offers none: unless `withMore`,
 * where Workspaces or the language picker (story 581) is beside it.
 *
 * @param {Parameters<typeof placesFor>[0]} user
 * @param {boolean} [withMore]
 */
export function stripItems(user, withMore = false) {
  const items = placesFor(user)
  return items.length > 1 || withMore ? items : []
}

/**
 * The item a path below the back office belongs to, or undefined.
 *
 * @param {string} path e.g. `section/content/structure/workspace/document-type/edit/1`
 */
export function activeItem(path) {
  const section = /^section\/content(?:\/([^/]+))?/.exec(path)
  if (!section) return undefined
  return PLACES[section[1] ?? ''] ?? 'Content'
}

/**
 * Where an address of the retired Forms place (story 542), of Entries in Components, or of
 * Data (story 855) goes now; undefined for any other. Pure.
 *
 * @param {string} path below the back office, e.g. `section/content/forms/view/entries`
 */
export function movedPath(path) {
  if (/^section\/content\/(forms\/view\/entries|structure\/forms\/entries)\/?$/.test(path))
    return 'section/inbox/view/entries'
  // Story 674: workflows are a Settings card.
  if (/^section\/content\/(forms\/view|structure)\/workflows\/?$/.test(path))
    return 'section/settings/dashboard/workflows'
  // Story 855: Data is Custom tables, on each side, with the table it has open.
  const data = /^((?:live\/)?section)\/data(\/.*)?$/.exec(path)
  if (data) return `${data[1]}/tables${data[2] ?? ''}`
  if (/^section\/content\/forms(\/|$)/.test(path)) return 'section/content/structure/forms'
  return undefined
}

/** The section whose tab is marked while a live place is open: Media has no tab of its own. */
export const LIVE_CONTENT_SECTION = 'Crombolo.Section.LiveContent'

/** The places on the live side (story 546), each with the grant it comes with on this side. */
const LIVE_ITEMS = [
  { label: 'Content', path: 'live/section/content', section: 'Umb.Section.Content' },
  { label: 'Media', path: 'live/section/content/media', section: 'Umb.Section.Media' },
]

/**
 * The live side's places this user may open; one alone is no menu, so it offers none.
 *
 * @param {{ allowedSections?: string[] } | undefined} user
 */
export function liveStripItems(user) {
  const allowed = user?.allowedSections ?? []
  const items = LIVE_ITEMS.filter((item) => allowed.includes(item.section))
  return items.length > 1 ? items : []
}

/**
 * The live place a path below the back office belongs to, or undefined.
 *
 * @param {string} path e.g. `live/section/content/media/item/<key>`
 */
export function activeLiveItem(path) {
  const found = /^live\/section\/content(?:\/(media))?(?:\/|$)/.exec(path ?? '')
  if (!found) return undefined
  return found[1] ? 'Media' : 'Content'
}
