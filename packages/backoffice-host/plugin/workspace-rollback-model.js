/**
 * Story 691: what the rollback screen in a workspace shows (`workspace-rollback.js`), with
 * nothing of the page itself, so each part is tested on its own: Main's versions and the
 * workspace's own, newest first and tagged, and what rolling back to one changes.
 */

export const ROLLBACK_WORDS = {
  title: (name) => `Roll back ${name}`,
  versions: 'Versions',
  rollsBack: 'Rolls back',
  rollBack: 'Roll back',
  cancel: 'Cancel',
  main: 'Main',
  workspace: 'This workspace',
  changedInMain: 'Changed in Main since',
  rolledBackTo: (when) => `Rolled back to ${when}`,
}

/** "15 Dec, 16:40", as the screen dates a version. */
export function shownWhen(iso, locale) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const day = date.toLocaleDateString(locale, { day: 'numeric', month: 'short' })
  const time = date.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })
  return `${day}, ${time}`
}

/**
 * Each version, newest first: when, who and what it was, and whose it is. The draft is listed
 * and not picked, as rolling back to it changes nothing.
 */
export function versionRows(history, when = shownWhen) {
  return (history?.versions ?? []).map((v) => {
    const said = [v.by?.name ?? '']
    if (v.rolledBackTo) said.push(ROLLBACK_WORDS.rolledBackTo(when(v.rolledBackTo)).toLowerCase())
    return {
      id: v.id,
      when: when(v.date),
      who: said.filter(Boolean).join(' · '),
      tag: v.where === 'workspace' ? ROLLBACK_WORDS.workspace : ROLLBACK_WORDS.main,
      ours: v.where === 'workspace',
      pickable: !v.draft,
    }
  })
}

const text = (value) => {
  if (value === null || value === undefined) return ''
  return typeof value === 'string' ? value : JSON.stringify(value)
}

/** What rolling back changes, a row a field: its value now struck beside the version's. */
export function fieldRows(rows = []) {
  return rows.map((row) => ({
    field: row.culture ? `${row.name} (${row.culture})` : row.name,
    now: text(row.now),
    atVersion: text(row.atVersion),
    main: row.changedInMain === true,
  }))
}

/** The version a rollback goes back to, by its id, among those listed. */
export const versionOf = (history, id) => (history?.versions ?? []).find((v) => v.id === id)
