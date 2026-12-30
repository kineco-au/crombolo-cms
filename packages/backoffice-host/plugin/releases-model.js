/**
 * Releases (story 790) as the back office says them: where one stands and what it waits for, each
 * workspace in it, each conflict between them, and what may be done about it. Pure.
 */

import { valueWords } from './scheduled-prompt-model.js'
import { forScreen } from './screen-words.js'
import { dayMoment, GO_LIVE_TAGS, GO_LIVE_WORDS, longMoment } from './workspace-go-live-model.js'
import { passedOverWords } from './workspace-scheduling-model.js'

export const RELEASE_WORDS = {
  releases: 'Releases',
  new: 'New release',
  name: 'Name',
  workspaces: 'Workspaces',
  create: 'Create',
  cancel: 'Cancel',
  add: 'Add',
  addWorkspace: 'Add workspace',
  addTo: 'Add to release',
  takeOut: 'Take out',
  settle: 'Settle',
  publish: GO_LIVE_WORDS.publish,
  change: 'Change time',
  unschedule: GO_LIVE_WORDS.unschedule,
  delete: 'Delete',
  published: 'Published',
  empty: 'No workspaces',
  scheduled: 'Scheduled',
  workspace: 'Workspace',
  noReleases: 'No releases',
  none: 'Nothing is scheduled.',
  nonePublished: 'Nothing is published.',
}

const GREEN = { background: '#d9f2e3', color: '#0b5a35' }
const AMBER = { background: '#fdf1d6', color: '#5c4600' }
const BROWN = { background: '#e9ded5', color: '#4a2c1f' }

export const counted = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Where a release stands, as its tag; none for one with nothing in it. */
export function releaseTag(release) {
  if (release.state === 'published') return { says: RELEASE_WORDS.published, ...GREEN }
  if (release.state in GO_LIVE_TAGS) return GO_LIVE_TAGS[release.state]
  if (release.state === 'waiting')
    return { says: `Waiting for ${counted(release.waiting, 'workspace')}`, ...BROWN }
  if (release.state === 'conflict')
    return { says: counted(release.conflicts.length || release.says.length, 'conflict'), ...AMBER }
  if (release.state === 'ready') return { says: 'Ready', ...GREEN }
  return undefined
}

/** Where a workspace in a release stands, as its tag. */
export function memberTag(member) {
  if (member.state === 'approved') return { says: 'Approved', ...GREEN }
  if (member.state === 'no-approval') return { says: 'No approval needed', ...BROWN }
  if (member.state === 'waiting')
    return {
      says: member.waitsFor?.length > 0 ? `Waiting for ${member.waitsFor.join(', ')}` : 'Waiting',
      ...AMBER,
    }
  return { says: member.state === 'sent-back' ? 'Sent back' : 'Needs approval', ...AMBER }
}

/** Whose it is, to someone who may not open it. */
export const memberName = (member) => member.name ?? `${member.owner}’s workspace`

/** Whose it is, where its name does not say so already. */
export const memberOwner = (member) =>
  member.name && member.owner ? { key: member.ownerKey, name: member.owner } : undefined

/** "9 changes". */
export const memberAbout = (member) => counted(member.changes, 'change')

/** Whose it is, or its name, and what is in a release. */
const rowHolds = (row) =>
  row.kind === 'workspace'
    ? row.name
      ? RELEASE_WORDS.workspace
      : ''
    : row.workspaces.map(memberName).join(', ')

const joined = (parts) => parts.filter(Boolean).join(' · ')

/** The releases not published yet, and every one with a time, soonest first, workspaces among them. */
export const releaseRows = (rows) => rows.filter((row) => row.kind === 'release')
export const scheduledRows = (rows) =>
  rows
    .filter((row) => row.goLive)
    .toSorted((a, b) => new Date(a.goLive.at).getTime() - new Date(b.goLive.at).getTime())

const reasonOf = (row) => (row.state === 'scheduled' ? '' : forScreen(row.goLive?.reason ?? ''))

/**
 * A release in the list: what is in it, what it waits for, and its time.
 *
 * @param {any} row
 * @param {string} [timeZone]
 * @param {number} [now]
 */
export function releaseAbout(row, timeZone, now = Date.now()) {
  if (row.state === 'empty') return RELEASE_WORDS.empty
  const waits = row.waiting > 0 ? `waiting for ${counted(row.waiting, 'workspace')}` : ''
  return joined([
    row.goLive ? dayMoment(row.goLive.at, timeZone, now) : '',
    rowHolds(row),
    waits || counted(row.changes, 'change'),
    reasonOf(row),
  ])
}

/** "1 page new", where that is all it does; "1 page unpublished" of what takes another's down. */
const rowDoes = (row) => {
  if (row.takesDown > 0) return `${counted(row.takesDown, 'page')} unpublished`
  if (row.putsUp > 0 && row.putsUp === row.changes) return `${counted(row.putsUp, 'page')} new`
  return counted(row.changes, 'change')
}

/**
 * What one with a time does: "12 changes", or "Release of 3 workspaces"; until when, and why it is
 * stuck.
 *
 * @param {any} row
 * @param {string} [timeZone]
 * @param {number} [now]
 */
export const scheduledAbout = (row, timeZone, now = Date.now()) =>
  joined([
    row.kind === 'release'
      ? `Release of ${counted(row.workspaces.length, 'workspace')}`
      : rowDoes(row),
    row.until ? `until ${dayMoment(row.until, timeZone, now)}` : '',
    reasonOf(row),
  ])

/** Where one coming up stands, as its tag; what it waits for is beside it. */
export function comingTag(row) {
  if (row.state === 'waiting') return { says: 'Waiting', ...BROWN }
  if (row.state === 'conflict') return { says: counted(row.conflicts, 'conflict'), ...AMBER }
  return releaseTag(row)
}

/**
 * What the reader may do about one in a list: publish it, or change its time, both where it is
 * published, or take its time off.
 *
 * @returns {Array<{ action: 'publish' | 'change' | 'unschedule', label: string }>}
 */
export function comingActions(row) {
  const does = (...actions) => actions.map((action) => ({ action, label: RELEASE_WORDS[action] }))
  if (!row.key) return []
  if ((row.state === 'ready' || row.state === 'not-published') && row.mayPublish)
    return does('publish')
  if (!row.goLive) return []
  return does(...(row.mayPublish ? ['change'] : []), ...(row.mayUnschedule ? ['unschedule'] : []))
}

/**
 * One that was published: when, and what was in it.
 *
 * @param {any} row
 * @param {string} [timeZone]
 */
export const publishedAbout = (row, timeZone) =>
  joined([
    longMoment(row.publishedAt, timeZone),
    row.kind === 'release' ? counted(row.workspaces, 'workspace') : rowHolds(row),
    counted(row.changes, 'change'),
    passedOverWords(row.passedOver),
  ])

/**
 * What its page says under its name: when it was published and by whom, or what its workspaces
 * conflict over. Its time is said in *Scheduling*.
 *
 * @param {any} release
 * @param {string} [timeZone]
 */
export function releaseLines(release, timeZone) {
  if (release.state === 'published')
    return {
      line: `Published ${longMoment(release.publishedAt, timeZone)}`,
      by: release.publishedBy,
      warnings: [],
    }
  return {
    line: '',
    warnings: release.conflicts.length > 0 || release.state === 'conflict' ? release.says : [],
  }
}

/**
 * What the reader may do about it besides what is in *Scheduling*, the first the one to do.
 *
 * @returns {Array<{ action: string, label: string }>}
 */
export function releaseActions(release) {
  const { state } = release
  const does = (action, may = true) => (may ? [{ action, label: RELEASE_WORDS[action] }] : [])
  if (['published', 'scheduled', 'cannot-publish'].includes(state)) return []
  const settles =
    state === 'conflict' || (state === 'not-published' && release.conflicts.length > 0)
  return [...does('settle', settles && canSettle(release.conflicts)), ...does('addWorkspace')]
}

/** Whether any value of any conflict may be picked. */
export const canSettle = (conflicts) =>
  conflicts.some((conflict) => conflict.sides.some((side) => side.mayTake))

/**
 * What taking one out of a scheduled release asks; undefined where nothing is asked.
 *
 * @param {any} release
 * @param {any} member
 * @param {string} [timeZone]
 */
export function takeOutAsks(release, member, timeZone) {
  if (release.state !== 'scheduled' && release.state !== 'cannot-publish') return undefined
  const left = release.workspaces.length - 1
  return {
    headline: `Take out ${memberName(member)}?`,
    content:
      left > 0
        ? `${counted(left, 'workspace')} ${left === 1 ? 'stays' : 'stay'} scheduled for ${longMoment(release.goLive.at, timeZone)}.`
        : '',
    confirmLabel: RELEASE_WORDS.takeOut,
    color: 'positive',
  }
}

/** What the workspaces with times of their own ask before they go in. */
export const timesAsk = (times, timeZone) => ({
  headline: `Unschedule ${times.map((time) => time.workspace.name).join(', ')}?`,
  content: times
    .map((time) => `${time.workspace.name} goes live ${longMoment(time.at, timeZone)}.`)
    .join(' '),
  confirmLabel: RELEASE_WORDS.unschedule,
  color: 'positive',
})

/**
 * Each conflict as its two choices, with what the one picked does to the other.
 *
 * @param {any[]} conflicts
 * @param {Record<string, string>} picks the workspace whose value is picked, by conflict
 */
export const conflictModel = (conflicts, picks) =>
  conflicts.map((conflict) => {
    const named = conflict.sides.map((side) => side.workspace?.name ?? `${side.owner}’s workspace`)
    const at = conflict.sides.findIndex(
      (side) => side.workspace && side.workspace.key === picks[conflict.id],
    )
    return {
      id: conflict.id,
      name: conflict.name,
      what: conflict.what ?? '',
      file: conflict.kind === 'file',
      choices: conflict.sides.map((side, i) => ({
        take: side.workspace?.key ?? '',
        name: named[i],
        value: side.hidden
          ? `You may not see "${conflict.name}".`
          : 'value' in side
            ? valueWords(conflict, side.value)
            : '',
        may: side.mayTake,
        picked: i === at,
      })),
      warning:
        at >= 0 && conflict.sides[at].again ? `${named[1 - at]} will need approval again` : '',
    }
  })

/** The picks still asked for, once the conflicts are read again. */
export const picksFor = (conflicts, picks) =>
  Object.fromEntries(
    conflicts.flatMap((conflict) =>
      picks[conflict.id] ? [[conflict.id, picks[conflict.id]]] : [],
    ),
  )

/** Several workspaces' plans as the one publish they make: a page two of them change is one page. */
export function plansTogether(plans) {
  const pages = new Map()
  for (const page of plans.flatMap((plan) => plan?.pages ?? [])) {
    const held = pages.get(page.key)
    if (!held) pages.set(page.key, { ...page })
    else
      for (const [name, value] of Object.entries(page)) if (value && !held[name]) held[name] = value
  }
  return { pages: [...pages.values()], pending: plans.flatMap((plan) => plan?.pending ?? []) }
}

/** What publishing these workspaces together still asks to be accepted, each once. Pure. */
export function leftToAccept(plans) {
  const asked = new Map()
  for (const loss of plans.flatMap((plan) => plan?.toAccept ?? [])) {
    if (loss.accepted) continue
    const id = loss.accept ?? loss.id
    const held = asked.get(id)
    const titles = new Set([held, loss].flatMap((each) => each?.title ?? []))
    asked.set(id, titles.size > 1 ? { ...loss, title: [...titles].join(' · ') } : loss)
  }
  return [...asked.values()]
}
