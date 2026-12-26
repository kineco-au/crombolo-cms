/**
 * The two sides of a back office whose site names its live site (story 545): which side an
 * address is on, the sections each side lists, the address of each, where an address of a
 * section now on the live side alone opens, and the words the switcher and the live side
 * show. Pure, so each is tested on its own; `live-site.js` puts them to work.
 */

/** @typedef {'here' | 'live'} Side */
/** @typedef {{ alias: string, weight?: number, meta?: { pathname?: string, cromboloSide?: string, allowedWith?: string, cromboloLiveNeeds?: string } }} Section */

const LIVE = /^live\/section(\/|$)/

/**
 * The side a path below the back office is on.
 *
 * @param {string} path e.g. `live/section/member-management`
 * @returns {Side}
 */
export const sideOf = (path) => (LIVE.test(path ?? '') ? 'live' : 'here')

/**
 * The path below the back office from a page's pathname, or '' outside it.
 *
 * @param {string} pathname e.g. `/crombolo/live/section/member-management`
 * @param {string} base the back office's own, e.g. `/crombolo/`
 */
export const below = (pathname, base) => {
  const root = base.endsWith('/') ? base : `${base}/`
  return pathname?.startsWith(root) ? pathname.slice(root.length) : ''
}

/**
 * The side a section declares: this site's unless it says `live` or `both`, or `none`: this
 * site's too, but listed on neither, as *Your profile* is (story 870).
 *
 * @param {Section | undefined} section
 */
export const declaredSide = (section) => {
  const side = section?.meta?.cromboloSide
  return side === 'live' || side === 'both' || side === 'none' ? side : 'here'
}

/**
 * The sides a section opens on. One on `none` opens at its address here, with no tab.
 *
 * @param {Section | undefined} section
 * @returns {Array<Side | 'none'>}
 */
export const sidesOf = (section) => {
  const side = declaredSide(section)
  return side === 'both' ? ['here', 'live'] : [side]
}

/**
 * Whether a section is listed on a side.
 *
 * @param {Section | undefined} section
 * @param {Side} side
 */
export const isOn = (section, side) => sidesOf(section).includes(side)

/**
 * A section's address on a side, below the back office.
 *
 * @param {Section} section
 * @param {Side} side
 */
export const sectionPath = (section, side) =>
  `${side === 'live' ? 'live/' : ''}section/${section.meta?.pathname}`

/**
 * The sides where a site names no live site: every section is this site's, and only one on
 * `none` is without its tab. `live-site.js` puts the two sides' own in its place.
 */
export const ONE_SIDE = {
  sideOf: () => 'here',
  sidesOf: (section) => [declaredSide(section) === 'none' ? 'none' : 'here'],
  pathOf: (section) => sectionPath(section, 'here'),
  forward: () => undefined,
  away: async () => undefined,
}

/**
 * Where a path below the back office opens now that its section is on the live side alone:
 * the same path there, or undefined for a section still on this side. The longest pathname
 * that holds the path is its section, as the router matches them; this side's, where a
 * section on each side has it.
 *
 * @param {string} path e.g. `section/member-management/workspace/member/edit/1`
 * @param {Section[]} sections
 */
export function forwardedPath(path, sections) {
  const found = /^section\/(.+)$/.exec(path ?? '')
  if (!found) return undefined
  const rest = found[1]
  const holding = sections.filter((s) => {
    const name = s.meta?.pathname
    return name && (rest === name || rest.startsWith(`${name}/`))
  })
  const longest = Math.max(0, ...holding.map((s) => s.meta?.pathname?.length ?? 0))
  // A live-side section may share its pathname with this side's own (Live Content, story 546).
  const at = holding.filter((s) => s.meta?.pathname?.length === longest)
  if (at.length === 0 || at.some((s) => !isOn(s, 'live') || isOn(s, 'here'))) return undefined
  return `live/${path}`
}

/**
 * The sections a person may open on a side, in the order given. A section on both sides may
 * need a permission on the live side (`meta.cromboloLiveNeeds`): Approvals there holds only
 * form entries (story 547).
 *
 * @param {Section[]} sections
 * @param {string[] | undefined} allowed the aliases of the sections they hold
 * @param {Side} side
 * @param {(permission: string) => boolean} [may] whether they hold a permission
 */
export const openable = (sections, allowed, side, may = () => false) =>
  sections.filter(
    (s) =>
      isOn(s, side) &&
      (allowed ?? []).includes(s.meta?.allowedWith ?? s.alias) &&
      (side !== 'live' || !s.meta?.cromboloLiveNeeds || may(s.meta.cromboloLiveNeeds)),
  )

/**
 * Whether a person holds a permission, from what the back office knows of them.
 *
 * @param {{ isAdmin?: boolean, fallbackPermissions?: string[] } | undefined} person
 * @returns {(permission: string) => boolean}
 */
export const holds = (person) => (permission) =>
  person?.isAdmin === true || (person?.fallbackPermissions ?? []).includes(permission)

/**
 * The switcher's two links: back where the person last was on each side, or this side's
 * start and the first live-side section they may open, as the header orders them (by weight). Undefined where they may open
 * nothing on the live side, which shows no switcher.
 *
 * @param {{ sections: Section[], allowed?: string[], may?: (permission: string) => boolean, last?: { here?: string, live?: string } }} at
 */
export function switchPaths({ sections, allowed, may, last = {} }) {
  const first = [...openable(sections, allowed, 'live', may)].sort(
    (a, b) => (b.weight ?? 0) - (a.weight ?? 0),
  )[0]
  if (!first) return undefined
  return { here: last.here ?? '', live: last.live ?? sectionPath(first, 'live') }
}

/** The live site's state, as the switcher says it beside its mark; nothing before one is known. */
export const STATE_WORDS = {
  answering: 'Answering',
  'not-answering': 'Not answering',
  refused: 'Refused',
}

/** @param {string | undefined} state */
export const stateWords = (state) => STATE_WORDS[state]

/**
 * The switcher's mark on the live entry (story 547): how many entries wait there for this
 * site's account, as the last real call learned, while it answers and only above 0.
 *
 * @param {{ state?: string, toReview?: number } | null | undefined} answer
 * @returns {{ count: string, label: string } | undefined}
 */
export function liveMark(answer) {
  const count = answer?.toReview
  if (answer?.state !== 'answering' || typeof count !== 'number' || count <= 0) return undefined
  return { count: String(count), label: `${count} to review` }
}

/**
 * The badge after this site's name (story 830): that it needs attention, where the link may be
 * followed, and what a screen reader hears of the two. Nothing where none is given.
 *
 * @param {{ names?: { here?: string }, attention?: { label?: string, href?: string } } | null | undefined} answer
 * @param {(href: string) => string | undefined} target where a link may go, or undefined
 * @returns {{ label: string, href: string, said: string } | undefined}
 */
export function attentionBadge(answer, target) {
  const label = answer?.attention?.label
  const href = label ? target(answer.attention.href) : undefined
  if (!href) return undefined
  return { label, href, said: `${answer.names?.here ?? ''}: ${label}` }
}

/**
 * What the page in place of a live-side section says first.
 *
 * @param {{ names?: { live?: string }, state?: string } | undefined} answer
 */
export function awayHeadline(answer) {
  const live = answer?.names?.live ?? 'The live site'
  return answer?.state === 'refused' ? `${live} turned this site away` : `${live} isn't answering`
}

/**
 * Whether a live-side section opens for this answer: only once the live site is known to
 * answer.
 *
 * @param {{ state?: string } | null | undefined} answer
 */
export const opensFor = (answer) => answer?.state === 'answering'

/**
 * The line under the header on the live side.
 *
 * @param {{ here?: string } | undefined} names
 */
export const liveLine = (names) => ({
  before: 'Changes here take effect at once. Pages, media and settings are changed on ',
  here: names?.here ?? 'This site',
  after: '.',
})

/** The back office's own path, e.g. `/crombolo/`, from the page's `<base>`. */
export const backOfficeBase = () => {
  try {
    return new URL(globalThis.document.baseURI).pathname
  } catch {
    return '/'
  }
}

/** The side the page is on now, read from its address. */
export const currentSide = (
  pathname = globalThis.location?.pathname ?? '',
  base = backOfficeBase(),
) => sideOf(below(pathname, base))

/** Said on an extension's screen requests on the live side, so its handler is told (`ctx.side`). */
export const SIDE_HEADER = 'Crombolo-Side'

/** @param {Side} [side] */
export const sideHeaders = (side = currentSide()) =>
  side === 'live' ? { [SIDE_HEADER]: 'live' } : {}

/**
 * Each section's side as `cromboloSectionSide` extensions give it, for sections registered in
 * code (Members), by the section's alias.
 *
 * @param {Array<{ type?: string, forSection?: string, meta?: { cromboloSide?: string, [key: string]: unknown } }>} extensions
 * @returns {Record<string, string>}
 */
export const sideEntries = (extensions) =>
  Object.fromEntries(
    (extensions ?? [])
      .filter((e) => e?.type === 'cromboloSectionSide' && e.forSection && e.meta?.cromboloSide)
      .map((e) => [e.forSection, e.meta.cromboloSide]),
  )

/**
 * A section with the side an entry gives it, or as it is.
 *
 * @param {Section} section
 * @param {Record<string, string>} entries
 * @returns {Section}
 */
export const withSide = (section, entries) => {
  const side = entries?.[section?.alias]
  return side ? { ...section, meta: { ...section.meta, cromboloSide: side } } : section
}

/**
 * The sections among every extension, each with its side.
 *
 * @param {Array<{ type?: string }>} extensions
 */
export const sidedSections = (extensions) => {
  const entries = sideEntries(extensions)
  return (extensions ?? [])
    .filter((e) => e?.type === 'section')
    .map((section) => withSide(/** @type {Section} */ (section), entries))
}
