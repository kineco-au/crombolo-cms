/** What Insights' Site searches says and asks for (story 603). Pure. */

export const PERIODS = [
  { days: 7, name: 'Last 7 days' },
  { days: 30, name: 'Last 30 days' },
  { days: 90, name: 'Last 90 days' },
  { days: 365, name: 'Last 12 months' },
]

/** Rows a page of the list holds. */
export const PAGE_SIZE = 50

const DAY_MS = 86_400_000
const dayOf = (at) => new Date(at).toISOString().slice(0, 10)

/** The list's query for what the screen is set to; days are UTC, as they are counted. */
export function searchesQuery(
  { days = 30, culture = '', nothing = false, text = '', page = 1 },
  now = Date.now(),
) {
  const query = new URLSearchParams({
    from: dayOf(now - (days - 1) * DAY_MS),
    to: dayOf(now),
    skip: String((page - 1) * PAGE_SIZE),
    take: String(PAGE_SIZE),
  })
  if (culture) query.set('culture', culture)
  if (nothing) query.set('nothingFound', 'true')
  if (text.trim()) query.set('text', text.trim())
  return query
}

/** A language as its name, or its code where the browser has none. */
export function languageName(culture, locale = 'en') {
  if (!culture) return ''
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(culture) ?? culture
  } catch {
    return culture
  }
}

/** What a phrase found: a number, or that it found nothing. */
export const foundSays = ({ results, filtered }) =>
  results > 0 ? results.toLocaleString() : filtered ? 'Nothing, with a filter on' : 'Nothing'

const many = (n, one, more) => `${n.toLocaleString()} ${n === 1 ? one : more}`

/** The line under the list. */
export const countSays = ({ searches, total, others }) =>
  `${many(searches, 'search', 'searches')}, ${many(total, 'phrase', 'phrases')}${
    others > 0 ? `, and ${others.toLocaleString()} more not listed` : ''
  }`

/** What an empty list says. */
export const noneSays = ({ nothing, text }) =>
  text.trim()
    ? 'No searches match.'
    : nothing
      ? 'Every search found something.'
      : 'Nobody has searched the site in this time.'

/** Whether what was typed is a number of months. */
export const wholeMonths = (value) => /^\d{1,4}$/.test(String(value).trim())
