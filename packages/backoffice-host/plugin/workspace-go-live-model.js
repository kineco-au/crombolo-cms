/**
 * Story 788: a workspace's time as the back office says it: when it goes live and who set it,
 * what is in its way, and what may be done about it. Pure.
 */

import { forScreen } from './screen-words.js'

export const GO_LIVE_WORDS = {
  legend: 'Go live',
  now: 'Now',
  atTime: 'At a scheduled time',
  date: 'Date',
  time: 'Time',
  publish: 'Publish',
  schedule: 'Schedule',
  change: 'Change time',
  unschedule: 'Unschedule',
  save: 'Save',
  cancel: 'Cancel',
  past: 'Pick a time in the future.',
  readOnly: 'Scheduled, so it can’t be changed.',
  settle: 'Settle',
}

/** How it stands, by the state the server says, with its tag's colours. */
export const GO_LIVE_TAGS = {
  scheduled: { says: 'Scheduled', background: '#dbe8f7', color: '#1b4a7a' },
  'cannot-publish': { says: 'Can’t be published', background: '#fdf1d6', color: '#5c4600' },
  'not-published': { says: 'Not published', background: '#fbe3e0', color: '#7a1f14' },
}

export const goLiveTag = (goLive) => (goLive ? GO_LIVE_TAGS[goLive.state] : undefined)

const parts = (iso, timeZone, options) =>
  new Intl.DateTimeFormat('en-GB', { ...options, ...(timeZone ? { timeZone } : {}) })
    .format(new Date(iso))
    .replaceAll(',', '')

/** "08:00". */
export const clock = (iso, timeZone) =>
  parts(iso, timeZone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** "Monday 4 January 2027, 08:00". */
export const longMoment = (iso, timeZone) =>
  `${parts(iso, timeZone, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${clock(iso, timeZone)}`

/** "4 Jan 2027, 08:00". */
export const shortMoment = (iso, timeZone) =>
  `${parts(iso, timeZone, { day: 'numeric', month: 'short', year: 'numeric' })}, ${clock(iso, timeZone)}`

/** The person's own zone, by its city: "Sydney time". */
export function zoneWords(timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone) {
  const city = String(timeZone ?? 'UTC')
    .split('/')
    .pop()
    .replaceAll('_', ' ')
  return /^(utc|gmt|uct|universal|zulu)$/i.test(city) ? 'UTC' : `${city} time`
}

const two = (n) => String(n).padStart(2, '0')

/** A moment as the date and time inputs hold it, in the browser's own zone. */
export function inputsOf(iso) {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return { date: '', time: '' }
  return {
    date: `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`,
    time: `${two(at.getHours())}:${two(at.getMinutes())}`,
  }
}

/** The moment picked, as an ISO time; undefined until both a date and a time are. */
export function pickedTime({ date = '', time = '' }) {
  if (!date || !time) return undefined
  const at = new Date(`${date}T${time}`)
  return Number.isNaN(at.getTime()) ? undefined : at.toISOString()
}

const counted = (n) => `${n} change${n === 1 ? '' : 's'}`

/**
 * A workspace with a time, as its screen says it.
 *
 * @param {{ at: string, state: string, by: { key: string, name: string }, reason: string | null }} goLive
 * @param {number} [changes]
 * @param {string} [timeZone]
 */
export function goLiveModel(goLive, changes = 0, timeZone = undefined) {
  const at = longMoment(goLive.at, timeZone)
  return {
    line: goLive.state === 'not-published' ? '' : `Goes live ${at}`,
    warning:
      goLive.state === 'cannot-publish' ? `Can’t be published: ${forScreen(goLive.reason)}` : '',
    failed:
      goLive.state === 'not-published' ? `Not published ${at}: ${forScreen(goLive.reason)}` : '',
    by: goLive.by,
    changes: counted(changes),
  }
}

/**
 * What the reader may do about it: published by hand once its time has passed it by.
 *
 * @param {any} view
 * @returns {Array<{ action: 'publish' | 'settle' | 'change-time' | 'unschedule', label: string, icon: string }>}
 */
export const goLiveButtons = (view) =>
  !view?.goLive
    ? []
    : [
        ...(view.goLive.state === 'not-published' && view.mayPublish
          ? [{ action: 'publish', label: GO_LIVE_WORDS.publish, icon: 'icon-globe' }]
          : []),
        ...(view.goLive.settle && view.mayPublish
          ? [{ action: 'settle', label: GO_LIVE_WORDS.settle, icon: 'icon-check' }]
          : []),
        ...(view.mayPublish
          ? [{ action: 'change-time', label: GO_LIVE_WORDS.change, icon: 'icon-time' }]
          : []),
        ...(view.goLive.mayUnschedule
          ? [{ action: 'unschedule', label: GO_LIVE_WORDS.unschedule, icon: 'icon-undo' }]
          : []),
      ]

/** A workspace in the list: when it goes live, and how much it changes. */
export const goLiveAbout = (goLive, changes, timeZone) =>
  [shortMoment(goLive.at, timeZone), changes === undefined ? '' : counted(changes)]
    .filter(Boolean)
    .join(' · ')

/** What its history says of one published at its time, `published` being when it was. */
export const publishedModel = (wentLive, published, timeZone) => ({
  published: `published ${longMoment(published, timeZone)}`,
  scheduled: `Scheduled for ${clock(wentLive.at, timeZone)} by`,
  by: wentLive.by,
})

const WEEK_MS = 6 * 86_400_000

/** What follows its name where its scheduler is told of it, in the Inbox. */
export function toldWords({ kind, goLiveAt, reason, at }, timeZone) {
  if (kind === 'not-published')
    return `was not published at ${clock(goLiveAt, timeZone)}: ${forScreen(reason)}`
  const soon = new Date(goLiveAt).getTime() - new Date(at).getTime() < WEEK_MS
  const day = soon
    ? `${parts(goLiveAt, timeZone, { weekday: 'long' })} ${clock(goLiveAt, timeZone)}`
    : longMoment(goLiveAt, timeZone)
  return `can’t be published ${day}: ${forScreen(reason)}`
}
