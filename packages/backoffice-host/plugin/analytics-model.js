/** What the analytics screens say and ask for (story 602): Settings, a page's tab and Top pages. Pure. */

export const PERIODS = [
  { days: 7, name: 'Last 7 days' },
  { days: 30, name: 'Last 30 days' },
  { days: 90, name: 'Last 90 days' },
]

const number = (n) => Number(n ?? 0).toLocaleString('en-GB')

export { number as count }

/** A change from one figure to another: "↑ 11%", "↓ 8%", "0%"; "New" from nothing. */
export function changeSays(now, before) {
  if (!before) return now ? 'New' : '0%'
  const percent = Math.round(((now - before) / before) * 100)
  return `${percent > 0 ? '↑ ' : percent < 0 ? '↓ ' : ''}${Math.abs(percent)}%`
}

/** Whether a change reads as up, down or level, for its colour. */
export const changeWay = (now, before) => (now > before ? 'up' : now < before ? 'down' : 'level')

/** A day as the chart labels it: "3 Dec". */
export function dayName(day) {
  const at = new Date(`${day}T00:00:00Z`)
  return at.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
}

/** When the figures were asked: "10:42" today, else "3 Dec, 10:42". */
export function askedSays(iso, now = new Date()) {
  if (!iso) return ''
  const at = new Date(iso)
  const time = at.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return at.toDateString() === now.toDateString() ? time : `${dayName(iso.slice(0, 10))}, ${time}`
}

/** The two figures at the top of the tab. */
export function statsOf(figures, days) {
  return [
    { name: 'Views', now: figures.views, before: figures.before.views },
    { name: 'Visitors', now: figures.visitors, before: figures.before.visitors },
  ].map((s) => ({
    name: s.name,
    value: number(s.now),
    change: changeSays(s.now, s.before),
    way: changeWay(s.now, s.before),
    before: `${number(s.before)} in the ${days} days before`,
  }))
}

/** The chart's scale and labels: the top of the axis is a round number above the most. */
export function chartOf(days) {
  const most = Math.max(0, ...days.map((d) => d.views))
  const step = most > 1000 ? 200 : most > 100 ? 20 : most > 10 ? 10 : 2
  const top = Math.max(step, Math.ceil(most / step) * step)
  const total = days.reduce((sum, d) => sum + d.views, 0)
  const first = days[0]?.day
  const last = days.at(-1)?.day
  return {
    top,
    mid: top / 2,
    first: first ? dayName(first) : '',
    middle: days.length ? dayName(days[Math.floor(days.length / 2)].day) : '',
    last: last ? dayName(last) : '',
    label: first
      ? `Views by day from ${dayName(first)} to ${dayName(last)}, ${number(total)} in all, most in a day ${number(most)}`
      : 'No views',
    bars: days.map((d) => ({
      title: `${dayName(d.day)}: ${number(d.views)} ${d.views === 1 ? 'view' : 'views'}`,
      height: top ? (d.views / top) * 100 : 0,
    })),
  }
}

/** A list of shares, each with its part of the whole as a percentage. */
export function sharesOf(shares = []) {
  const total = shares.reduce((sum, s) => sum + s.visitors, 0)
  return shares.map((s) => {
    const percent = total ? Math.round((s.visitors / total) * 100) : 0
    return { name: s.name, count: number(s.visitors), percent: `${percent}%`, width: percent }
  })
}

/** The addresses' summary line: "3 addresses". */
export const addressesSays = (addresses) =>
  `${addresses.length} ${addresses.length === 1 ? 'address' : 'addresses'}`

/** One address as listed: its host too where the page has more than one. */
export const addressSays = (address, addresses = [address]) =>
  new Set(addresses.map((a) => a.host ?? '')).size > 1 && address.host
    ? `${address.host}${address.path}`
    : address.path

export const untilSays = (address) => (address.until ? `(until ${dayName(address.until)})` : '')

/** What the tab says when the tool answered with a problem. */
export function problemSays(problem, askedAt) {
  if (!problem) return ''
  if (askedAt) return `${problem.message} These figures are from ${askedSays(askedAt)}.`
  return problem.message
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

/** The Settings form's values for a setup as it is now: every field, secrets empty. */
export function draftOf(view, toolId) {
  const id = toolId ?? view?.tool?.id ?? view?.tools?.[0]?.id ?? ''
  const tool = view?.tools?.find((t) => t.id === id)
  const values = {}
  for (const field of tool?.fields ?? [])
    values[field.id] = (view?.tool?.id === id ? view.values?.[field.id] : '') ?? ''
  return { tool: id, values }
}

/** What Settings sends: every value given. */
export function bodyOf(draft) {
  const values = {}
  for (const [id, value] of Object.entries(draft.values))
    if (`${value}`.trim()) values[id] = `${value}`.trim()
  return { tool: draft.tool, values }
}

/** Where a setup was given, said under a field that can't be changed here. */
export const setInSays = (source) =>
  source === 'environment'
    ? 'Set in the environment'
    : source === 'config'
      ? "Set in the site's crombolo.config.ts"
      : ''

/** How each website counts, as Settings' Websites edits it. */
export const websitesDraftOf = (view) =>
  (view?.own ?? []).map((w) => ({
    key: w.key,
    label: w.hosts?.[0] ?? w.name,
    counts: w.counts,
    site: w.values?.site ?? '',
  }))

/**
 * What Save sends for the websites changed: a website as every website is is cleared, one of its
 * own names its site, and one counting nothing says so.
 */
export function websiteChanges(draft, saved, tool) {
  const before = new Map(saved.map((w) => [w.key, w]))
  const changes = []
  for (const w of draft) {
    const was = before.get(w.key)
    if (was && was.counts === w.counts && (w.counts !== 'own' || was.site === w.site.trim()))
      continue
    changes.push(
      w.counts === 'everything'
        ? { website: w.key, clear: true }
        : w.counts === 'off'
          ? { website: w.key, body: { off: true } }
          : { website: w.key, body: { tool, values: { site: w.site.trim() } } },
    )
  }
  return changes
}

/** When the script starts on a page. */
export const startsSays = (consent) => (consent === 'always' ? 'At once' : 'When a visitor agrees')
