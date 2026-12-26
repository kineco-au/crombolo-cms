/** How a host's notice is shown, and where its link goes (story 858). Pure. */
import { below } from './sides.js'

/** What the back office says where the host names nothing. */
export const NOTICE_WORDS = { success: 'Live', failure: 'Not live yet', open: 'Open' }

/** Information is in the surface's own colours: `default` is the accent. */
const COLORS = { failure: 'danger', info: '' }

/**
 * Where a notice's link goes: `path` in this back office, or `away`, an address for a new tab.
 * Nothing for one that is neither, or a path that would leave this site.
 *
 * @param {unknown} link
 * @param {{ origin: string, base: string }} at this page's origin, and the back office's path
 * @returns {{ path?: string, away?: string } | undefined}
 */
export function linkGoes(link, { origin, base }) {
  if (typeof link !== 'string' || !link) return undefined
  const isPath = link.startsWith('/')
  let url
  try {
    url = isPath ? new URL(link, origin) : new URL(link)
  } catch {
    return undefined
  }
  if (!isPath) return /^https?:$/.test(url.protocol) ? { away: url.href } : undefined
  if (url.origin !== origin || url.pathname.startsWith('//')) return undefined
  const rest = `${url.search}${url.hash}`
  if (url.pathname === base || below(url.pathname, base)) return { path: url.pathname + rest }
  if (url.pathname.startsWith('/section/'))
    return { path: `${base.replace(/\/$/, '')}${url.pathname}${rest}` }
  return { away: url.href }
}

/**
 * The toast for a notice: its colour, its words, and with a link the button that follows it,
 * when it stays until it is closed. `own` is whether it is drawn as `crombolo-notice`: one that
 * asks for nothing of story 858's is the back office's own toast, as before it.
 */
export function shownAs(notice, at) {
  const goes = linkGoes(notice.link, at)
  const headline =
    notice.headline || (notice.kind === 'info' ? undefined : NOTICE_WORDS[notice.kind])
  return {
    color: COLORS[notice.kind] ?? 'positive',
    stays: goes !== undefined,
    own: goes !== undefined || Boolean(notice.headline) || notice.kind === 'info',
    data: {
      ...(headline ? { headline } : {}),
      message: notice.message,
      ...(goes ? { goes, linkLabel: notice.linkLabel || NOTICE_WORDS.open } : {}),
    },
  }
}
