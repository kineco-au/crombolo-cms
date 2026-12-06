/**
 * What the menu under Site offers (story 289), and which item a page belongs
 * to. Pure, so each is tested on its own. Each place is a grant of its own and
 * lives at an address under Site (story 385): Content (pages and files), Media, Library, Translation
 * and Components (once Structure, story 522), which is what a workspace holds (story 419).
 * Forms, Workflows and Shared code are rows of Components (story 524); someone with Forms
 * or Code and not Components has it open on that alone. Approvals is a section of its own.
 */

const PAGES = 'Crombolo.Section.Pages'
const MEDIA = 'Umb.Section.Media'
const LIBRARY = 'Umb.Section.Library'
const TRANSLATION = 'Umb.Section.Translation'
const STRUCTURE = 'Crombolo.Section.Structure'
const CODE = 'Crombolo.Section.Components'
/** Reading forms, which is what a group's Forms comes to. */
const FORM_READ = 'Crombolo.Form.Read'
const FORMS = 'Crombolo.Section.Forms'

/** What someone without Components opens in its place: their shared code, or their forms. */
const STRUCTURE_ELSE = [
  { path: 'section/content/code', section: CODE },
  { path: 'section/content/forms', section: FORMS, verb: FORM_READ },
]

const ITEMS = [
  // The site's tree: its pages, and the files it serves (story 450).
  { label: 'Content', path: 'section/content', section: PAGES },
  { label: 'Media', path: 'section/content/media', section: MEDIA },
  { label: 'Library', path: 'section/content/library', section: LIBRARY },
  { label: 'Translation', path: 'section/content/translation', section: TRANSLATION },
  {
    label: 'Components',
    path: 'section/content/structure',
    section: STRUCTURE,
    or: STRUCTURE_ELSE,
  },
]

/** Every workspace, and what each is, at the end of the strip where workspaces are on. */
export const WORKSPACES = { label: 'Workspaces', path: 'section/content/workspaces' }

/** Each place's address under Content, by the item it is. */
const PLACES = {
  media: 'Media',
  library: 'Library',
  translation: 'Translation',
  structure: 'Components',
  forms: 'Components',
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
  const may = (verb) => user?.isAdmin === true || (user?.fallbackPermissions ?? []).includes(verb)
  return ITEMS.flatMap((item) => {
    if (allowed.includes(item.section)) return [item]
    const other = (item.or ?? []).find(
      (or) => allowed.includes(or.section) && (!or.verb || may(or.verb)),
    )
    return other ? [{ ...item, ...other }] : []
  })
}

/**
 * The items this user may open. One alone is no menu, so it offers none: unless
 * `withWorkspaces`, where Workspaces is an item beside it and the one place is the way back.
 *
 * @param {Parameters<typeof placesFor>[0]} user
 * @param {boolean} [withWorkspaces]
 */
export function stripItems(user, withWorkspaces = false) {
  const items = placesFor(user)
  return items.length > 1 || withWorkspaces ? items : []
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
