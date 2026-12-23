/** What the Inbox says of form entries (stories 542, 744). Pure. */
import { languageName } from './analytics-model.js'

const STATE_WORDS = { submitted: 'Waiting', approved: 'Approved', rejected: 'Rejected' }

/** An entry's state in words, and which decisions it can still take. */
export function entryShown(entry) {
  return {
    state: STATE_WORDS[entry.state] ?? entry.state,
    approvable: entry.state !== 'approved',
    rejectable: entry.state !== 'rejected',
  }
}

/**
 * What an entry says whose decision was to do something that failed (story 745).
 *
 * @param {{ state: string }} entry
 */
export const failedSays = (entry) =>
  `${STATE_WORDS[entry.state] ?? entry.state}, but the next step failed`

const DAY = 24 * 60 * 60 * 1000
const FAR = 183 * DAY

/** An answer's date: a day alone is that day wherever it is read. */
function dateSays(text, { time, short, now, locale }) {
  const at = new Date(text)
  if (Number.isNaN(at.getTime())) return text
  const dayAlone = /^\d{4}-\d{2}-\d{2}$/.test(text)
  const zone = dayAlone ? { timeZone: 'UTC' } : {}
  const near = Math.abs(at.getTime() - now.getTime()) < FAR
  const day = at.toLocaleDateString(locale, {
    day: 'numeric',
    month: short ? 'short' : 'long',
    ...(short && near ? {} : { year: 'numeric' }),
    ...zone,
  })
  if (!time || dayAlone) return day
  return `${day}, ${at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })}`
}

/**
 * An answer in words, '' for one not given. `short` is a column's, which leaves out the year of
 * a day within half a year.
 *
 * @param {{ values: string[], labels?: string[], shows?: string }} value
 * @param {{ short?: boolean, now?: Date, locale?: string }} [options]
 */
export function answerSays(value, { short = false, now = new Date(), locale } = {}) {
  const { shows } = value
  const held = (value.labels ?? value.values).filter((text) => text !== '')
  if (shows === 'yesNo')
    return held.map((text) => (/^(true|on|1|yes)$/i.test(text) ? 'Yes' : 'No')).join(', ')
  if (shows === 'date' || shows === 'time')
    return held
      .map((text) => dateSays(text, { time: shows === 'time', short, now, locale }))
      .join(', ')
  return held.join(', ')
}

/**
 * When an entry came: how long ago today, yesterday, or its day.
 *
 * @param {string} iso
 * @param {Date} [now]
 * @param {string} [locale]
 */
export function receivedSays(iso, now = new Date(), locale) {
  const at = new Date(iso)
  const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  if (at >= midnight) {
    const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000)
    if (minutes < 1) return 'Just now'
    if (minutes < 60) return `${minutes} ${minutes === 1 ? 'minute' : 'minutes'} ago`
    const hours = Math.floor(minutes / 60)
    return `${hours} ${hours === 1 ? 'hour' : 'hours'} ago`
  }
  if (at >= new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1)) return 'Yesterday'
  return at.toLocaleDateString(locale, {
    day: 'numeric',
    month: 'short',
    ...(at.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  })
}

/**
 * The page an entry was sent from, or the Library form of one from before (story 749).
 *
 * @param {{ kind: string, name: string | null } | null | undefined} place
 */
export const sentFromWords = (place) =>
  place
    ? (place.name ?? (place.kind === 'page' ? 'A deleted page' : 'A deleted Library form'))
    : undefined

/**
 * When and in which language an opened entry came, and what `more` says of it.
 *
 * @param {{ createDate: string, culture: string | null }} entry
 * @param {(string | undefined)[]} [more]
 * @param {string} [locale]
 */
export function entryAbout(entry, more = [], locale) {
  const at = new Date(entry.createDate)
  return [
    at.toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' }),
    at.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' }),
    languageName(entry.culture),
    ...more,
  ]
    .filter(Boolean)
    .join(', ')
}
