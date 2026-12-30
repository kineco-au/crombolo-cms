/**
 * Releases (story 790) as the back office says them: where one stands and what it waits for, each
 * workspace in it, each conflict between them, and what may be done about it. Pure.
 */

import { valueWords } from './scheduled-prompt-model.js'
import { forScreen } from './screen-words.js'
import { clock, GO_LIVE_TAGS, GO_LIVE_WORDS, longMoment } from './workspace-go-live-model.js'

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
  schedule: GO_LIVE_WORDS.schedule,
  change: GO_LIVE_WORDS.change,
  unschedule: GO_LIVE_WORDS.unschedule,
  delete: 'Delete',
  published: 'Published',
  empty: 'No workspaces',
  comingUp: 'Coming up',
  attention: 'Needs attention',
  notScheduled: 'Not scheduled',
  workspace: 'Workspace',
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

const changesOf = (release) =>
  counted(
    release.workspaces.reduce((sum, member) => sum + member.changes, 0),
    'change',
  )

/** "3 workspaces · 11 changes". */
export const releaseHolds = (release) =>
  `${counted(release.workspaces.length, 'workspace')} · ${changesOf(release)}`

/** Whose it is, or its name, and what is in a release. */
const rowHolds = (row) =>
  row.kind === 'workspace'
    ? row.name
      ? RELEASE_WORDS.workspace
      : ''
    : row.workspaces.map(memberName).join(', ')

const FAR_MS = 330 * 86_400_000

/** "Monday 4 January", with its year where that is not plain. */
const dayWords = (iso, timeZone, now) => {
  const [day] = longMoment(iso, timeZone).split(',')
  return Math.abs(new Date(iso).getTime() - now) > FAR_MS ? day : day.replace(/ \d+$/, '')
}

const joined = (parts) => parts.filter(Boolean).join(' · ')

/**
 * A release or a workspace among what is coming up: when, what is in it, or
 * why it is not published (story 791).
 *
 * @param {any} row
 * @param {string} [timeZone]
 * @param {number} [now]
 */
export function comingAbout(row, timeZone, now = Date.now()) {
  if (row.state === 'empty') return RELEASE_WORDS.empty
  const { goLive } = row
  const changes = counted(row.changes, 'change')
  const waits = row.waiting > 0 ? `waiting for ${counted(row.waiting, 'workspace')}` : ''
  if (row.state === 'scheduled') return joined([clock(goLive.at, timeZone), rowHolds(row), changes])
  if (!goLive) return joined([rowHolds(row), waits || changes])
  const what = row.state === 'not-published' ? 'not published' : 'can’t be published'
  const when = `${what} ${dayWords(goLive.at, timeZone, now)}, ${clock(goLive.at, timeZone)}`
  return joined([
    rowHolds(row),
    changes,
    waits,
    goLive.reason ? `${when}: ${forScreen(goLive.reason)}` : when,
  ])
}

/** Where one coming up stands, as its tag; what it waits for is beside it. */
export function comingTag(row) {
  if (row.state === 'waiting') return { says: 'Waiting', ...BROWN }
  if (row.state === 'conflict') return { says: counted(row.conflicts, 'conflict'), ...AMBER }
  return releaseTag(row)
}

/**
 * What the reader may do about one coming up.
 *
 * @returns {Array<{ action: 'publish' | 'schedule' | 'change' | 'unschedule', label: string }>}
 */
export function comingActions(row) {
  const does = (...actions) => actions.map((action) => ({ action, label: RELEASE_WORDS[action] }))
  if (row.state === 'ready') return row.mayPublish ? does('publish', 'schedule') : []
  if (row.state === 'not-published' && row.mayPublish) return does('publish', 'change')
  if (!row.goLive) return []
  return does(...(row.mayPublish ? ['change'] : []), ...(row.mayUnschedule ? ['unschedule'] : []))
}

/**
 * What is coming up under its headings: what needs attention, each day in the reader's own zone,
 * and the releases not scheduled. The rows come in their order.
 *
 * @param {any[]} rows
 * @param {string} [timeZone]
 * @param {number} [now]
 * @returns {Array<{ title: string, rows: any[] }>}
 */
export function comingGroups(rows, timeZone, now = Date.now()) {
  const groups = new Map()
  for (const row of rows) {
    const [id, title] = !row.goLive
      ? ['none', RELEASE_WORDS.notScheduled]
      : row.state === 'scheduled'
        ? [
            longMoment(row.goLive.at, timeZone).split(',')[0],
            dayWords(row.goLive.at, timeZone, now),
          ]
        : ['stuck', RELEASE_WORDS.attention]
    if (!groups.has(id)) groups.set(id, { title, rows: [] })
    groups.get(id).rows.push(row)
  }
  return [...groups.values()]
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
  ])

/**
 * What its page says under its name: its time and whose it is, and what is in its way.
 *
 * @param {any} release
 * @param {string} [timeZone]
 */
export function releaseLines(release, timeZone) {
  const { goLive, state } = release
  if (state === 'published')
    return {
      line: `Published ${longMoment(release.publishedAt, timeZone)}`,
      by: release.publishedBy ? { says: 'Published by', who: release.publishedBy } : undefined,
      warnings: [],
    }
  const at = goLive ? longMoment(goLive.at, timeZone) : ''
  return {
    line: goLive && state !== 'not-published' ? `Goes live ${at}` : '',
    by: goLive ? { says: 'Scheduled by', who: goLive.by } : undefined,
    failed: state === 'not-published' ? `Not published ${at}: ${forScreen(goLive.reason)}` : '',
    warnings: [
      ...(state === 'cannot-publish' ? [`Can’t be published: ${forScreen(goLive.reason)}`] : []),
      ...(release.conflicts.length > 0 || state === 'conflict' ? release.says : []),
    ],
  }
}

/**
 * What the reader may do about it, the first the one to do.
 *
 * @returns {Array<{ action: string, label: string }>}
 */
export function releaseActions(release) {
  const { state, goLive } = release
  const does = (action, may = true) => (may ? [{ action, label: RELEASE_WORDS[action] }] : [])
  if (state === 'published') return []
  if (state === 'scheduled' || state === 'cannot-publish')
    return [...does('change', release.mayPublish), ...does('unschedule', goLive?.mayUnschedule)]
  if (state === 'not-published') {
    const settled = !(release.waiting > 0) && release.conflicts.length === 0
    return [
      ...does('publish', settled && release.mayPublish),
      ...does('change', settled && release.mayPublish),
      ...does('settle', canSettle(release.conflicts)),
      ...does('unschedule', goLive?.mayUnschedule),
      ...does('addWorkspace'),
    ]
  }
  return [
    ...does('publish', state === 'ready' && release.mayPublish),
    ...does('schedule', state === 'ready' && release.mayPublish),
    ...does('settle', state === 'conflict' && canSettle(release.conflicts)),
    ...does('addWorkspace'),
  ]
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
