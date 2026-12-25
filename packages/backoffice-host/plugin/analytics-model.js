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

/** What figures need before they can be read, in the tool's own words. */
export const needsSays = (found) => `${found?.needs || 'Figures need an API key'}.`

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

/** A tool's IDs as its section on Connections edits them: every field, empty where not given. */
export function connectionDraftOf(tool) {
  const values = {}
  for (const field of tool?.fields ?? []) values[field.id] = tool?.values?.[field.id] ?? ''
  return values
}

/** What Save on a tool's section sends: every ID given, trimmed; none clears the connection. */
export function connectionBodyOf(draft) {
  const values = {}
  for (const [id, value] of Object.entries(draft ?? {}))
    if (`${value}`.trim()) values[id] = `${value}`.trim()
  return { values }
}

/** The mark beside a tool's key variable: set, refused by the tool, or not set. */
export function keyMark(tool) {
  if (!tool?.secret) return undefined
  if (tool.refused?.failure === 'key') return 'refused'
  return tool.secret.set ? 'set' : 'unset'
}

/** The tools "Counts visits with" offers: those connected by their IDs. */
export const countableTools = (view) => (view?.tools ?? []).filter((t) => t.setUp)

/** A website as Counting lists it: by its first domain. */
export const websiteLabel = (website) => website.hosts?.[0] ?? website.name

/** The Counting form as the setup is now: the tool that counts, and each website's checkbox. */
export function countingDraftOf(view) {
  return {
    tool: view?.counting?.id ?? '',
    websites: Object.fromEntries((view?.websites ?? []).map((w) => [w.key, w.counted])),
  }
}

/**
 * What Save on Counting sends: the tool, where one is chosen, and the websites changed.
 * @returns {{ tool?: string, websites?: Record<string, boolean> }}
 */
export function countingBodyOf(draft, view) {
  /** @type {{ tool?: string, websites?: Record<string, boolean> }} */
  const body = {}
  if (draft.tool && draft.tool !== view?.counting?.id) body.tool = draft.tool
  const websites = {}
  for (const w of view?.websites ?? [])
    if (draft.websites[w.key] !== undefined && draft.websites[w.key] !== w.counted)
      websites[w.key] = draft.websites[w.key]
  if (Object.keys(websites).length > 0) body.websites = websites
  return body
}

/** When the script starts on a page. */
export const startsSays = (consent) => (consent === 'always' ? 'At once' : 'When a visitor agrees')
