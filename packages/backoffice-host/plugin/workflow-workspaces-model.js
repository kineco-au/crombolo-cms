/**
 * Story 693: a workflow's *In progress* tab, for administrators: each workspace waiting at a
 * stage of it, sent back by it, approved and not merged, or approved and scheduled, filtered by where it stands. Pure.
 */

export const IN_PROGRESS_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'waiting', label: 'Waiting' },
  { id: 'sent-back', label: 'Sent back' },
  { id: 'approved', label: 'Approved' },
  { id: 'scheduled', label: 'Scheduled' },
]

/** "18 Dec". */
export function shownDay(iso, locale) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
}

/** "1 Jan, 09:00". */
export function shownMoment(iso, locale) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  return `${shownDay(iso, locale)}, ${time}`
}

/** The Stage column: each stage waiting with how many of how many, the one that sent it back. */
export const stageWords = (row) =>
  row.state === 'scheduled' || row.state === 'approved'
    ? 'Approved'
    : row.stages
        .map((s) =>
          row.state === 'waiting' ? `${s.name} · ${s.approvals} of ${s.needed}` : s.name,
        )
        .join(', ')

/** The State column. */
export const stateWords = (row, locale) =>
  row.state === 'waiting'
    ? 'Waiting'
    : row.state === 'sent-back'
      ? 'Sent back'
      : row.state === 'approved'
        ? 'Approved'
        : `Scheduled · ${shownMoment(row.publishAt, locale)}`

/** The tag's colour for a state, in uui's. */
export const stateColor = (row) =>
  row.state === 'sent-back'
    ? 'danger'
    : row.state === 'scheduled' || row.state === 'approved'
      ? 'positive'
      : 'default'

/** The rows a filter shows. */
export const inFilter = (rows, filter) =>
  filter === 'all' ? rows : rows.filter((row) => row.state === filter)

/** Each filter with its count: "Waiting (2)". */
export const filterPills = (rows, current) =>
  IN_PROGRESS_FILTERS.map((f) => ({
    ...f,
    label: `${f.label} (${inFilter(rows, f.id).length})`,
    on: f.id === current,
  }))

/** Whether a row's workspace can be opened: a scheduled one was merged already. */
export const mayOpen = (row) => row.state !== 'scheduled'
