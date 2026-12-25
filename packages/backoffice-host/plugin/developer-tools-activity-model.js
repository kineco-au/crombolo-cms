/**
 * What the developer tools' Activity says (story 802) of each post a preview made, from
 * `ReportPost` (`developer-activity.ts`). Pure.
 */
import { valueText } from './developer-tools-model.js'
import { sizeText } from './file-kinds.js'

export const ANSWERS = { accepted: 'Accepted', refused: 'Refused', threw: 'Threw' }

/** When a post was sent, by this browser's clock. */
export const clockOf = (at) =>
  new Date(at).toLocaleTimeString('en-GB', { hour12: false, timeStyle: 'medium' })

/** Text as it was sent or said, with no quotes round it. */
export function saidText(value) {
  if (typeof value === 'string') return value
  if (value.$ === 'text') return `${value.start}… (${value.length} characters)`
  if (value.$ === 'file') return `${value.name} (${sizeText(value.size)})`
  return valueText(value)
}

export const madeWords = (made) =>
  `${made.length} temporary record${made.length === 1 ? '' : 's'}: ${made
    .map(({ kind, name }) => `${kind} ${saidText(name)}`)
    .join(', ')}`

/** An operation that was not performed, and the e-mail it is. */
export const heldWords = ({ does, shows, email }) =>
  email
    ? { said: `Email to ${email.to}: ${email.subject}`, email: email.id }
    : { said: saidText(does), ...(shows === undefined ? {} : { shows: saidText(shows) }) }

/** Whether a post is open: the newest is, until the person opens or closes one. */
export const isPostOpen = (posts, post, opened) => opened.get(post.id) ?? post === posts[0]
