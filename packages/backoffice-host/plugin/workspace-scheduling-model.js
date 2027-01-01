/**
 * Story 1116: what *Scheduling* says (`crombolo-scheduling`), for a workspace, a release or one
 * published at its time: what publishing does, how it stands, and what may be done about it. Pure.
 */
import { forScreen } from './screen-words.js'
import { alsoWords, shortNames } from './workspace-bar-model.js'
import { clock, dayMoment, GO_LIVE_TAGS, GO_LIVE_WORDS } from './workspace-go-live-model.js'
import {
  APPROVED_LABEL,
  HOLD_LABEL,
  PUBLISH_LABEL,
  REQUEST_LABEL,
  SEND_LABEL,
  SENT_BACK_ACTION,
  WITHDRAW_LABEL,
} from './workspace-request-model.js'

export const SCHEDULING_WORDS = {
  title: 'Scheduling',
  conflicts: 'Conflicts',
  publish: PUBLISH_LABEL,
  unpublish: 'Unpublish',
  now: 'Now',
  atTime: 'At a time',
  noTime: 'No time',
  samePage: 'The same page',
  untilPast: 'Pick a time to unpublish in the future.',
  untilBefore: 'Pick a time to unpublish after the time to publish.',
  hold: HOLD_LABEL,
  schedule: GO_LIVE_WORDS.schedule,
  send: SEND_LABEL,
  withdraw: WITHDRAW_LABEL,
  changeTimes: GO_LIVE_WORDS.change,
  changeTime: 'Change time',
  unschedule: GO_LIVE_WORDS.unschedule,
  publishNow: 'Publish now',
  newTime: 'New time',
  mine: 'Make it mine',
  settle: GO_LIVE_WORDS.settle,
  held: 'Held',
  approval: 'Approval',
  approved: APPROVED_LABEL,
  note: 'Note',
  cancel: GO_LIVE_WORDS.cancel,
  apply: 'Apply',
  reject: 'Reject',
  sendBack: 'Reject and send back',
  workIn: 'Edit in workspace',
  notYours: 'You may not publish this workspace.',
  viewAll: 'View all changes',
  request: REQUEST_LABEL,
  notifications: 'Notifications',
  groups: 'Groups',
  from: 'From',
  decline: SENT_BACK_ACTION,
  nobody: 'No group may publish all of it.',
}

/**
 * Whether this reader settles its conflicts: those of a change with no workspace, whoever may act on
 * it; of one from another site, whoever may apply it. Pure.
 *
 * @param {any} [workspace]
 */
export function settlesConflicts({ staged, changeOnly, member, mayPublish, covered } = {}) {
  if (staged === true) return mayPublish === true || covered === true
  return changeOnly !== true || member === true
}

const count = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** What stands between a change from another site and *Apply*. */
export const settleFirst = (n) => `Resolve ${count(n, 'conflict')} first.`

/**
 * Why its conflicts can't be answered as it stands, and what to do first where this reader may:
 * empty where they can be. Pure.
 *
 * @param {About} about
 * @param {any} [request]
 */
export function resolvedAfter(about, request) {
  const { workspace } = about
  switch (schedulingState(about)) {
    case 'waiting':
      return `Waiting for approval.${request?.can?.withdraw ? ' Withdraw it to resolve this.' : ''}`
    case 'scheduled':
    case 'cannot-publish':
    case 'not-published':
      return `Scheduled.${workspace?.goLive?.mayUnschedule ? ' Unschedule it to resolve this.' : ''}`
    case 'held':
      return "Approved, so it can't be changed."
    case 'requested':
      return "Requested, so it can't be changed."
    case 'in-release':
      return workspace?.changeOnly || workspace?.staged
        ? `It is in the release “${workspace.release?.name}”: take it out first.`
        : ''
    default:
      return ''
  }
}

/** A page's name, with its languages where they do not all go the same way. */
const namedIn = (page, which) => {
  const { cultures } = page[which] ?? {}
  const ways = ['publish', 'unpublish', 'stays'].filter((way) => page[way])
  return cultures && ways.length > 1 ? `${page.name} (${cultures.join(', ')})` : page.name
}

/** "3 pages, 1 Library item". */
const kindsOf = (pages) => {
  const items = pages.filter((p) => p.kind === 'element').length
  return [
    pages.length > items ? count(pages.length - items, 'page') : '',
    items > 0 ? count(items, 'Library item') : '',
  ]
    .filter(Boolean)
    .join(', ')
}

/**
 * What publishing does: `part`, *Unpublish* where it only takes pages down; `does`, "3 pages go
 * live, 1 comes down"; and `also`, a line for each other thing, with the pages that come down.
 *
 * @param {{ pages?: any[], pending?: any[] }} plan
 * @param {Array<{ path: string }>} [files]
 * @returns {{ part: string, does: string, also: string[] }}
 */
export function publishingDoes(plan, files = []) {
  const pages = plan?.pages ?? []
  const pending = plan?.pending ?? []
  const going = (which) => pages.filter((p) => p[which])
  const [live, down] = [going('publish'), going('unpublish')]
  const named = (which, one, many) => {
    const names = going(which).map((p) => namedIn(p, which))
    return names.length > 0 ? `${shortNames(names)} ${names.length === 1 ? one : many}` : ''
  }
  const comes = down.length === 1 ? 'comes down' : 'come down'
  const counts = [
    live.length > 0 ? `${kindsOf(live)} ${live.length === 1 ? 'goes' : 'go'} live` : '',
    down.length > 0 ? `${live.length > 0 ? down.length : kindsOf(down)} ${comes}` : '',
  ]
    .filter(Boolean)
    .join(', ')
  const media = pages.filter((p) => p.kind === 'media')
  const also = [
    named('unpublish', 'comes down', 'come down'),
    named('stays', 'stays down', 'stay down'),
    alsoWords({
      images: media.filter((p) => p.image).length,
      files: media.filter((p) => !p.image).length,
      moved: pending.filter((p) => p.kind === 'move' || p.kind === 'sort').length,
      deleted: pending.filter((p) => p.kind === 'trash' || p.kind === 'delete').length,
      paths: files.map((f) => f.path),
    }),
  ].filter(Boolean)
  const onlyDown =
    down.length > 0 &&
    down.length === pages.length &&
    live.length + pending.length + files.length === 0
  return {
    part: onlyDown ? SCHEDULING_WORDS.unpublish : SCHEDULING_WORDS.publish,
    does: counts || (also.shift() ?? ''),
    also,
  }
}

/**
 * Story 1117: the pages an *Unpublish* at a time takes down again: those it puts up, by name where
 * they are not all it does. Empty where it puts none up.
 *
 * @param {{ pages?: any[], putUp?: Array<{ key: string, name: string, cultures: string[] | null }> }} plan
 */
export function takesDownAgain(plan) {
  const up = plan?.putUp ?? []
  const live = (plan?.pages ?? []).filter((page) => page.publish)
  if (up.length === 0) return ''
  if (up.length === 1 && live.length === 1) return SCHEDULING_WORDS.samePage
  return shortNames(
    up.map(({ key, name, cultures }) => {
      const all = live.find((page) => page.key === key)?.publish.cultures
      return cultures && all && cultures.length < all.length
        ? `${name} (${cultures.join(', ')})`
        : name
    }),
  )
}

/** The pages a change passed over: gone, or down already. */
export const passedOverWords = (names = []) =>
  names.length > 0 ? `${shortNames(names)} ${names.length === 1 ? 'was' : 'were'} passed over` : ''

/** What is wrong with a time to unpublish, `at` being when it is published; empty for nothing. */
export function untilWrong(until, at, now = Date.now()) {
  if (!until) return ''
  const time = new Date(until).getTime()
  if (time <= now) return SCHEDULING_WORDS.untilPast
  return at && time <= new Date(at).getTime() ? SCHEDULING_WORDS.untilBefore : ''
}

/** What accepting a loss is sent as: as it was shown, so that it is asked again once more goes with it. */
export const agreementOf = (loss) => loss.accept ?? loss.id

/** Of what was ticked, all that is still asked as it was, once it is read again. */
export const stillTicked = (ticked, losses) => {
  const asked = new Set(losses.map(agreementOf))
  return new Set([...ticked].filter((agreed) => asked.has(agreed)))
}

/** Whether nobody is left to ask: story 671, every approval is skipped by its sender. */
export const allSkipped = (asked = []) => asked.length > 0 && asked.every((row) => row.skipped)

/**
 * What the button reads.
 *
 * @param {{ part: string, when: string, until?: boolean, covered?: boolean, asked?: any[], staged?: boolean }} at
 */
export const formButton = ({
  part,
  when,
  until = false,
  covered = false,
  asked = [],
  staged = false,
}) =>
  covered && !allSkipped(asked)
    ? SCHEDULING_WORDS.send
    : when === 'time' || until
      ? SCHEDULING_WORDS.schedule
      : staged
        ? SCHEDULING_WORDS.apply
        : part

/** @typedef {{ workspace?: any, release?: any, published?: { at: string, by?: any, wentLive?: any, until?: string } }} About */

/**
 * How it stands: `open` to be published, `requested` of someone who may, `waiting` for approval, `held` once approved, its time's
 * own state, `in-release`, `published` at its time, or `none` where there is nothing to say.
 *
 * @param {About} about
 */
export function schedulingState({ workspace, release, published }) {
  if (published) return 'published'
  if (release) {
    if (release.state in GO_LIVE_TAGS) return release.state
    return release.state === 'ready' && release.mayPublish ? 'open' : 'none'
  }
  if (!workspace) return 'none'
  if (workspace.release) return 'in-release'
  if (workspace.goLive) return workspace.goLive.state
  if (workspace.approvedAt) return 'held'
  if (workspace.requested || workspace.asks) return 'requested'
  return workspace.sent ? 'waiting' : 'open'
}

/** Story 1138: one as the list has it, with its request or whether it may be requested, which only it alone answers. Pure. */
export const withAsk = (listed, alone) => {
  if (!listed || alone?.key !== listed.key) return listed
  return listed.requested ? { ...listed, asks: alone.asks } : { ...listed, mayAsk: alone.mayAsk }
}

/** `withAsk`, giving the same object until what was read changes: *Scheduling* reads again for a new one. */
export const keptAsk = () => {
  let kept
  return (listed, alone) => {
    const view = withAsk(listed, alone)
    const says = JSON.stringify([view?.mayAsk, view?.asks])
    if (!kept || kept.listed !== listed || kept.says !== says) kept = { listed, says, view }
    return kept.view
  }
}

/**
 * Story 1138: whether its reader is one who was asked for it, and not who asks: told, or in it
 * and able to publish it.
 *
 * @param {any} workspace
 */
export const readsAsk = ({ asks } = {}) =>
  Boolean(asks && !asks.mayWithdraw && (asks.told || asks.mayPublish))

/** Whether they may publish it, so that its times are theirs to set. */
export const decidesAsk = ({ asks } = {}) => Boolean(asks && !asks.mayWithdraw && asks.mayPublish)

/** What a reason calls whoever set the time, the last where their account has gone. */
const setterNames = (by) => [by.name, 'Its scheduler']

/** Whether what is in its way is that whoever set the time may no longer publish it. */
const setterGone = ({ reason, by }) =>
  setterNames(by).some((name) =>
    ['can’t', 'may not'].some((verb) => reason?.startsWith(`${name} ${verb} `)),
  )

const LATE_MS = 2 * 60_000
const capital = (words) => words.replace(/^./, (c) => c.toUpperCase())

const andList = (names) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/**
 * What is said of one that stands as anything but open: its time and who set it, what is in its
 * way, when it was due if it was late, and who approves it.
 *
 * @param {About} about
 * @param {{ request?: any, now?: number, timeZone?: string }} [more]
 * @returns {{ says: string, until?: string, by?: { key: string, name: string }, warning?: string, due?: string, approval?: string, approved?: true }}
 */
export function schedulingLines(about, { request, now = Date.now(), timeZone } = {}) {
  const state = schedulingState(about)
  const moment = (iso) => dayMoment(iso, timeZone, now)
  const down = (about.workspace ?? about.published)?.until
  const until = down ? { until: moment(down) } : {}
  if (state === 'published') {
    const { at, by, wentLive } = about.published
    const late = wentLive && new Date(at).getTime() - new Date(wentLive.at).getTime() >= LATE_MS
    const day = (iso) => moment(iso).slice(0, -clock(iso, timeZone).length)
    return {
      says: `Published ${moment(at)}`,
      ...(late
        ? {
            due: `Due ${day(at) === day(wentLive.at) ? clock(wentLive.at, timeZone) : moment(wentLive.at)}`,
          }
        : {}),
      ...until,
      by: wentLive?.by ?? by,
    }
  }
  if (state === 'requested') {
    const at = about.workspace.asks?.publishAt
    return {
      says: at ? moment(at) : SCHEDULING_WORDS.now,
      until: down ? moment(down) : SCHEDULING_WORDS.noTime,
    }
  }
  if (state === 'waiting' || state === 'held') {
    const names = (request?.workflows ?? [])
      .filter((w) => w.state !== 'skipped')
      .map((w) => w.workflow.name)
    const approval = names.length > 0 ? { approval: andList(names) } : {}
    if (state === 'held')
      return { says: SCHEDULING_WORDS.held, ...until, ...approval, approved: true }
    return {
      says: request?.heldBy
        ? SCHEDULING_WORDS.hold
        : `${request?.publishAt ? moment(request.publishAt) : SCHEDULING_WORDS.now}, once approved`,
      ...(down ? { until: `${until.until}, once approved` } : {}),
      ...approval,
    }
  }
  const goLive = (about.workspace ?? about.release)?.goLive
  if (!goLive) return { says: '' }
  const at = moment(goLive.at)
  if (state === 'scheduled') return { says: at, ...until, by: goLive.by }
  const gone = setterNames(goLive.by).find((name) => goLive.reason === `${name} can’t publish it`)
  const warning = gone
    ? `${gone} can no longer publish this`
    : capital(forScreen(goLive.reason) ?? '')
  return {
    says: `${state === 'not-published' ? 'Not published' : 'Scheduled for'} ${at}`,
    ...until,
    by: goLive.by,
    ...(warning ? { warning } : {}),
  }
}

/** Whether a release could be published now, by the reader. */
const releaseReady = (release) =>
  release.mayPublish && !(release.waiting > 0) && !(release.conflicts?.length > 0)

/**
 * What the reader may do about one that is not open to be published, `me` being the reader's key.
 *
 * @param {About} about
 * @param {{ request?: any, me?: string }} [more]
 * @returns {Array<{ action: 'withdraw' | 'publish' | 'time' | 'mine' | 'settle' | 'unschedule', label: string, primary?: true }>}
 */
export function schedulingButtons(about, { request, me } = {}) {
  const state = schedulingState(about)
  const { workspace, release } = about
  const words = SCHEDULING_WORDS
  if (state === 'waiting')
    return request?.can?.withdraw ? [{ action: 'withdraw', label: words.withdraw }] : []
  const may = release ? releaseReady(release) : workspace?.mayPublish === true
  if (state === 'held')
    return may
      ? [
          { action: 'publish', label: words.publish, primary: true },
          { action: 'time', label: words.schedule },
        ]
      : []
  const goLive = (workspace ?? release)?.goLive
  if (!goLive || state === 'in-release') return []
  const missed = state === 'not-published'
  const change = release ? words.changeTime : words.changeTimes
  return [
    ...(missed && may ? [{ action: 'publish', label: words.publishNow, primary: true }] : []),
    ...(state === 'cannot-publish' && may && setterGone(goLive) && me !== goLive.by.key
      ? [{ action: 'mine', label: words.mine, primary: true }]
      : []),
    ...(goLive.settle && may ? [{ action: 'settle', label: words.settle }] : []),
    ...(may ? [{ action: 'time', label: missed ? words.newTime : change }] : []),
    ...(goLive.mayUnschedule ? [{ action: 'unschedule', label: words.unschedule }] : []),
  ]
}
