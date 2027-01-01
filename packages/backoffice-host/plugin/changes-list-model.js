/**
 * Story 1149: the list of changes at *Changes*, waiting, scheduled and published: what each row
 * says, its tag, its time and where it goes. Pure. docs/changes.md, "In the back office".
 */
import { undoLinks } from './change-undo-model.js'
import { clock, dayMoment, GO_LIVE_TAGS } from './workspace-go-live-model.js'

export const CHANGES_WORDS = {
  title: 'Changes',
  waiting: 'Waiting',
  scheduled: 'Scheduled',
  published: 'Published',
  none: 'None yet.',
  more: 'Show more',
  back: 'Back to Changes',
}

/** How many of those published are shown at first, and by each *Show more*. */
export const PAGE = 20

const GREY = { background: '#e9ded5', color: '#4a2c1f' }
export const GREEN = { background: '#d5ecdd', color: '#14532f' }
export const AMBER = { background: '#fdf1d6', color: '#5c4600' }

/** How one stands, as its tag; none for one that only waits to be published. */
export const CHANGE_TAGS = {
  waiting: { says: 'Waiting for approval', ...GREY },
  requested: { ...GO_LIVE_TAGS.scheduled, says: 'Requested' },
  approved: { says: 'Approved', ...GREEN },
  staged: { says: 'From another site', ...GREY },
  ...GO_LIVE_TAGS,
  published: { says: 'Published', ...GREEN },
  undone: { says: 'Reverted', ...GREY },
}

const NAMED = {
  edit: 'Edits in Main',
  bundle: 'Import',
  replace: 'Import',
  revert: 'Revert',
  outside: 'Changes to files',
  approval: 'Approval',
}

/**
 * Its name as its workspace had it, or for one that never had a name, what it is.
 *
 * @param {{ name?: string | null, kind?: string }} change
 */
export const changeName = ({ name, kind }) =>
  String(name ?? '')
    .replace(/^(?:Merged|Published)\s+/i, '')
    .replace(/^"|"$/g, '') ||
  (NAMED[kind] ?? 'Changes')

const dayOf = (at, timeZone) =>
  new Intl.DateTimeFormat('en-CA', {
    dateStyle: 'short',
    ...(timeZone ? { timeZone } : {}),
  }).format(at)

/** "Today, 09:20", or the day and the time. */
export const moment = (iso, { timeZone, now = Date.now() } = {}) =>
  dayOf(new Date(iso), timeZone) === dayOf(now, timeZone)
    ? `Today, ${clock(iso, timeZone)}`
    : dayMoment(iso, timeZone, now)

const same = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase()

/** Whose it is: the site it came from, *You*, or their name. */
export const whoseOf = ({ from, owner }, me) =>
  from ?? (owner?.key && same(owner.key, me) ? 'You' : (owner?.name ?? ''))

const joined = (parts) => parts.filter(Boolean).join(' · ')

const isPublished = ({ stands }) => stands === 'published' || stands === 'undone'

/**
 * One in the list. One its reader may not open has no `id`: its owner is its name.
 *
 * @param {any} change as `GET changes` answers it
 * @param {{ me?: string, timeZone?: string, now?: number }} [at]
 * @returns {{ name: string, about: string, opens?: { change?: string, workspace?: string }, colourOf?: string, tag?: { says: string, background: string, color: string }, time?: { says: string, iso: string } }}
 */
export function changeRow(change, at = {}) {
  const waits = !isPublished(change)
  const ofWorkspace = waits && !change.changeOnly
  const kind = ofWorkspace ? 'Workspace' : ''
  const iso = waits
    ? (change.goLive?.at ?? change.asked?.at)
    : (change.finishedAt ?? change.startedAt)
  const row = {
    ...(CHANGE_TAGS[change.stands] ? { tag: CHANGE_TAGS[change.stands] } : {}),
    ...(iso ? { time: { iso, says: moment(iso, at) } } : {}),
  }
  if (!change.id)
    return {
      name: `${change.owner?.name ?? 'Someone'}’s ${ofWorkspace ? 'workspace' : 'change'}`,
      about: joined([kind, change.does]),
      ...row,
    }
  return {
    name: changeName(change),
    about: joined([
      kind,
      change.does,
      whoseOf(change, at.me),
      ...undoLinks(change).map(({ says, name }) => `${says} “${name}”`),
    ]),
    opens: ofWorkspace ? { workspace: change.workspaceKey } : { change: change.id },
    ...(ofWorkspace ? { colourOf: change.workspaceKey } : {}),
    ...row,
  }
}

/** The sections with something in them. A workspace that changes nothing yet is not a change. */
export const listSections = ({ waiting, scheduled, published }) =>
  [
    { id: 'waiting', title: CHANGES_WORDS.waiting, rows: waiting.filter((one) => one.does) },
    { id: 'scheduled', title: CHANGES_WORDS.scheduled, rows: scheduled },
    {
      id: 'published',
      title: CHANGES_WORDS.published,
      rows: published.filter((one) => one.stands),
    },
  ].filter(({ rows }) => rows.length > 0)

export const moreToShow = ({ items, total }) => items.length < total
