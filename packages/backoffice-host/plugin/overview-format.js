/**
 * The Overview's words (story 236): a page's state, how long ago and a line for
 * each activity. Pure, so the unit tests read it.
 */

export const STATES = {
  published: 'Published',
  changed: 'Changes not published',
  draft: 'Draft',
}

const VERBS = {
  Create: 'created %',
  Save: 'saved %',
  CreateAndPublish: 'created and published %',
  SaveAndPublish: 'published %',
  Publish: 'published %',
  PublishWithDescendants: 'published % and the pages below it',
  Schedule: 'changed the schedule of %',
  Unpublish: 'unpublished %',
  Trash: 'moved % to the recycle bin',
  Restore: 'restored %',
  Move: 'moved %',
  Copy: 'copied %',
  Revert: 'rolled back %',
}

/** The first word of a name, for the greeting. */
export const firstName = (name) =>
  String(name ?? '')
    .trim()
    .split(/\s+/)[0] ?? ''

/** "just now", "5m ago", "2h ago", "3d ago", then the date. */
export function ago(when, now = new Date()) {
  const then = new Date(when)
  const seconds = Math.max(0, (now.getTime() - then.getTime()) / 1000)
  if (seconds < 60) return 'just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`
  if (seconds < 7 * 86_400) return `${Math.floor(seconds / 86_400)}d ago`
  return then.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })
}

/** What someone did: `Saved “Home”`. */
export function activityWords(entry) {
  const verb = VERBS[entry.action] ?? `${entry.action.toLowerCase()} %`
  const words = verb.replace('%', () => `“${entry.name}”`)
  return `${words[0].toUpperCase()}${words.slice(1)}`
}

/**
 * Whether the site's code is locked, in words (story 391), from the runtime mode the
 * back office is told: Umbraco's `Production` when templates, stylesheets and
 * scripts are locked.
 *
 * @param {string | undefined} runtimeMode
 * @returns {string}
 */
export function codeSettingOf(runtimeMode) {
  if (!runtimeMode) return '…'
  return runtimeMode === 'Production' ? 'Locked' : 'Editable'
}

/**
 * Story 420: whether people may work in workspaces, as the overview says it. Pure.
 *
 * @param {{ enabled?: boolean } | undefined} mine
 */
export function workspacesSettingOf(mine) {
  if (!mine) return '…'
  return mine.enabled ? 'On' : 'Off'
}
