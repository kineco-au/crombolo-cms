/**
 * Story 668: a workspace sent for approval from its bar, as the back office says it: the
 * bar's state and main button, who is asked, and where the request stands. Pure.
 */

import { dayMoment, GO_LIVE_TAGS, GO_LIVE_WORDS } from './workspace-go-live-model.js'

export const SEND_LABEL = 'Send for approval'
export const WAITING_LABEL = 'Waiting for approval'
export const SENT_BACK_LABEL = 'Sent back'
export const WITHDRAW_LABEL = 'Withdraw'
/** Story 1138: asked to be published by someone who may not. */
export const REQUEST_LABEL = 'Request to publish'
export const REQUEST_UNPUBLISH_LABEL = 'Request to unpublish'
export const REQUESTED_LABEL = 'Requested'
export const SENT_BACK_ACTION = 'Send back'
export const REQUESTED_READ_ONLY_LINE = "Requested, so it can't be changed."
export const VIEW_REQUEST = 'View request'
export const SEE_CHANGES = 'See changes'
export const READ_ONLY_LINE = "Waiting for approval, so it can't be changed."
/** Story 787: approved and waiting to be published. */
export const APPROVED_LABEL = 'Approved'
export const APPROVED_READ_ONLY_LINE = "Approved, so it can't be changed."
export const PUBLISH_LABEL = 'Publish'
export const CHANGE_LABEL = 'Change it'
export const HOLD_LABEL = 'Hold once approved'

/** What asks for a change to be published; `part` is what publishing it does (`publishingDoes`). */
export const requestLabel = (part) =>
  part === 'Unpublish' ? REQUEST_UNPUBLISH_LABEL : REQUEST_LABEL

/** *Publish*, or *Request to publish* for whoever may only ask, by the workspace read alone. */
export const publishLabel = (view) => (view?.mayAsk ? REQUEST_LABEL : PUBLISH_LABEL)

/** Whether a change is offered to be undone on its workspace's page: not while it is sent. Pure. */
export const offersUndo = (view, change) =>
  Boolean(view.member && !view.sent && !view.requested && change.key)

/** Why the tab's workspace cannot be changed, from its marks. */
export const readOnlyLine = (marks) =>
  marks?.scheduled === true
    ? GO_LIVE_WORDS.readOnly
    : marks?.approved === true
      ? APPROVED_READ_ONLY_LINE
      : marks?.requested === true
        ? REQUESTED_READ_ONLY_LINE
        : READ_ONLY_LINE
/** The site's own words for someone else's request, said beside a Withdraw they may not use. */
export const NOT_THEIRS = 'Only the person who sent it can withdraw it.'

/**
 * Where a workspace stands: with a time, as `GO_LIVE_TAGS` names it; `waiting` while sent, `approved` once approved and not merged,
 * `sent-back` when its last request came back, else `open`. `answer` is `GET workspaces/{key}/request`'s, where it was read.
 */
export function requestState(view, answer) {
  // Story 788: a time says more than the approval it stands on.
  if (view?.goLive) return view.goLive.state
  if (view?.requested) return 'requested'
  if (answer?.request) return answer.request.state === 'approved' ? 'approved' : 'waiting'
  if (view?.approvedAt) return 'approved'
  if (view?.sent) return 'waiting'
  return answer?.past?.[0]?.state === 'sent-back' ? 'sent-back' : 'open'
}

/** The request its views show: the one it waits on, or the last, sent back. */
export const shownRequest = (answer) =>
  answer?.request ?? (answer?.past?.[0]?.state === 'sent-back' ? answer.past[0] : undefined)

/**
 * What the bar says of it: its name, and while it has a time, is sent or was sent back, that too;
 * scheduled, with the time `at`.
 *
 * @param {string} name
 * @param {string} [state]
 * @param {string} [at]
 * @param {string} [timeZone]
 * @param {number} [now]
 */
export const barLabel = (name, state, at, timeZone, now = Date.now()) =>
  GO_LIVE_TAGS[state]
    ? `${name} · ${GO_LIVE_TAGS[state].says}${state === 'scheduled' && at ? ` ${dayMoment(at, timeZone, now)}` : ''}`
    : state === 'waiting' || state === 'requested'
      ? `${name} · ${state === 'waiting' ? WAITING_LABEL : REQUESTED_LABEL}`
      : state === 'approved'
        ? `${name} · ${APPROVED_LABEL}`
        : state === 'sent-back'
          ? `${name} · ${SENT_BACK_LABEL}`
          : name

/** Story 1349: a new workspace, until something is changed in it. */
const NO_CHANGES = 'No changes yet'

/** Story 1115: what is beneath *Publish*, each leading to *Scheduling*; `when` is chosen there. */
const PUBLISH_MENU = [
  { label: `${PUBLISH_LABEL}…` },
  { label: `${GO_LIVE_WORDS.schedule}…`, when: 'time' },
]

/**
 * Story 1115: what is beside a workspace's name on every screen: how many changes it holds, its
 * one button, *Publish*, *Request to publish* (story 1138) or *Send for approval*, none while it waits or is empty; and `others`,
 * *Withdraw* while it waits for approval and *Change it* once approved.
 *
 * @param {{ view?: any, changes?: number, state?: string, request?: any, publish?: { enabled: boolean, why?: string } }} at
 *   `publish` whether it may be published by the reader, and why not
 */
export function besideName({
  view,
  changes = 0,
  state = 'open',
  request,
  publish = { enabled: true },
}) {
  const held = view && changes > 0
  const count = held ? counted(changes, 'change', 'changes') : view ? NO_CHANGES : ''
  const others = []
  if (state === 'waiting') {
    const enabled = request?.can?.withdraw === true
    others.push({
      action: 'withdraw',
      label: WITHDRAW_LABEL,
      icon: 'icon-undo',
      enabled,
      ...(enabled ? {} : { why: NOT_THEIRS }),
    })
  } else if (view?.approvedAt && request?.can?.reopen)
    others.push({ action: 'change', label: CHANGE_LABEL, icon: 'icon-edit', enabled: true })
  const offered = { action: 'publish', label: PUBLISH_LABEL, ...publish, menu: PUBLISH_MENU }
  const main = () => {
    if (!held || ['waiting', 'requested', 'scheduled', 'cannot-publish'].includes(state))
      return undefined
    if (state === 'approved')
      return request?.can?.publish ? { ...offered, enabled: true, why: undefined } : undefined
    if (view.covered && state !== 'not-published')
      return { action: 'send', label: SEND_LABEL, enabled: view.member !== false, menu: [] }
    if (view.mayAsk) return { action: 'publish', label: REQUEST_LABEL, enabled: true, menu: [] }
    return offered
  }
  return { count, main: main(), others }
}

const counted = (n, one, many) => `${n} ${n === 1 ? one : many}`

const KIND_WORDS = {
  page: ['page', 'pages'],
  media: ['file', 'files'],
  library: ['Library item', 'Library items'],
  types: ['change to types and code', 'changes to types and code'],
  settings: ['change to settings', 'changes to settings'],
}

const DOING = ['New', 'Edited', 'Deleted', 'Moved', 'Taken down']

/** What a change does to an item, in a word. */
export const doingOf = (does = []) =>
  does.includes('delete')
    ? 'Deleted'
    : does.includes('make')
      ? 'New'
      : does.includes('unpublish')
        ? 'Taken down'
        : does.includes('move') && !does.includes('change')
          ? 'Moved'
          : 'Edited'

const isType = (item) =>
  /\.type\.ts$|(^|\/)(content|media|member)-types\//.test(String(item.key ?? ''))

/** What a workflow covers here, "5 pages, 1 new, 2 edited · 2 files, 2 new", from its items. */
export function coversWords(items = []) {
  return Object.entries(KIND_WORDS)
    .flatMap(([kind, words]) => {
      const own = items.filter((item) => item.kind === kind)
      if (own.length === 0) return []
      const [one, many] = kind === 'types' && own.every(isType) ? ['type', 'types'] : words
      const does = DOING.map((doing) => [
        doing.toLowerCase(),
        own.filter((item) => doingOf(item.does) === doing).length,
      ]).filter(([, n]) => n > 0)
      return [counted(own.length, one, many), ...does.map(([doing, n]) => `${n} ${doing}`)].join(
        ', ',
      )
    })
    .join(' · ')
}

/** Story 671's words, where it is sent. */
export const SKIP_LABEL = 'Skip this approval'
export const SKIPPED_LABEL = 'Skipped'

/**
 * Who is asked, a row for each covering workflow, from the check or its refusal: story 671,
 * whether the sender may skip it, and whether they ticked it.
 *
 * @param {any[]} [workflows]
 * @param {readonly string[]} [skipped] the aliases ticked
 */
export const whoIsAsked = (workflows = [], skipped = []) =>
  workflows.map((w) => ({
    alias: w.alias,
    name: w.name,
    covers: coversWords(w.items),
    maySkip: w.maySkip === true,
    skipped: w.maySkip === true && skipped.includes(w.alias),
  }))

/** A refusal from the check, as *Scheduling* lists it: the reason, and each thing to settle. */
export const refusalOf = (error) => ({
  says: error?.message ?? '',
  items: Array.isArray(error?.body?.blockers) ? error.body.blockers : [],
})

/** Story 842: whether all that stops it is what whoever asks has yet to accept. */
export const onlyToAccept = (error) => (error?.body?.stillToAccept ?? 0) > 0

/**
 * What Send posts: the note, the time picked (`datetime-local`, the browser's own
 * time) as an ISO time, or none to publish when approved, the workflows skipped, and whether
 * it is held once approved.
 *
 * @param {{ note?: string, when?: string, at?: string, until?: string | null, skip?: readonly string[], accept?: Iterable<string> }} asked
 */
export function sendBody({ note = '', when = 'approved', at = '', until, skip = [], accept = [] }) {
  const time = when === 'time' && at ? new Date(at) : undefined
  return {
    note: String(note).trim(),
    at: time && !Number.isNaN(time.getTime()) ? time.toISOString() : null,
    ...(until === undefined ? {} : { until }),
    skip: [...skip],
    accept: [...accept],
    ...(when === 'hold' ? { hold: true } : {}),
  }
}

const partsOf = (at, timeZone, options) =>
  new Intl.DateTimeFormat('en-GB', { ...options, ...(timeZone ? { timeZone } : {}) }).format(at)

/**
 * When something happened or will: "today 09:42", or "Monday 21 December, 08:00".
 *
 * @param {string} iso
 * @param {Date} [now]
 * @param {string} [timeZone]
 */
export function whenWords(iso, now = new Date(), timeZone = undefined) {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return ''
  const time = partsOf(at, timeZone, { hour: '2-digit', minute: '2-digit', hour12: false })
  const day = (d) => partsOf(d, timeZone, { year: 'numeric', month: 'numeric', day: 'numeric' })
  if (day(at) === day(now)) return `today ${time}`
  const date = partsOf(at, timeZone, { weekday: 'long', day: 'numeric', month: 'long' })
  return `${date.replace(',', '')}, ${time}`
}

/** A day as short as it can be said: "today 15:40", or "2 Jan". */
export const shortDay = (iso, now = new Date(), timeZone = undefined) => {
  const said = whenWords(iso, now, timeZone)
  return said === '' || said.startsWith('today ')
    ? said
    : partsOf(new Date(iso), timeZone, { day: 'numeric', month: 'short' })
}

const andList = (names) =>
  names.length <= 1 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/**
 * Story 787: an approved workspace as its screen says it: who approved it and when, who holds
 * it and how much it changes, and what is in the way of its merge.
 *
 * @param {any} request
 * @param {number} [changes]
 * @param {Date} [now]
 * @param {string} [timeZone]
 * @returns {{ approved: string, held?: { key: string, name: string, changes: string }, warnings: string[] }}
 */
export function approvedModel(request, changes = 0, now = new Date(), timeZone = undefined) {
  const by = (request.workflows ?? [])
    .filter((w) => w.state === 'approved' || w.state === 'scheduled')
    .map((w) => w.workflow.name)
  const passed = request.passedAt ? new Date(request.passedAt) : undefined
  return {
    approved: `${APPROVED_LABEL}${by.length > 0 ? ` by ${andList(by)}` : ''}, ${shortDay(request.approvedAt, now, timeZone)}`,
    held: request.heldBy
      ? { ...request.heldBy, changes: counted(changes, 'change', 'changes') }
      : undefined,
    warnings: [
      ...(request.changedInMain?.length > 0
        ? [`Main has changed since: ${request.changedInMain.join(', ')}`]
        : []),
      ...(passed
        ? [
            `Its time has passed: ${partsOf(passed, timeZone, { day: 'numeric', month: 'short', year: 'numeric' })}, ${partsOf(passed, timeZone, { hour: '2-digit', minute: '2-digit', hour12: false })}`,
          ]
        : []),
    ],
  }
}

const lastOf = (history, kind) => [...(history ?? [])].reverse().find((h) => h.kind === kind)

/** @typedef {{ key?: string, name?: string, when: string }} PersonWhen */

/** Who did it and when, as `personWhen` draws them. */
const byWhen = (entry, now, timeZone) =>
  entry ? { ...(entry.by ?? {}), when: whenWords(entry.at, now, timeZone) } : undefined

/** Each part's state as it is said, and its colour beside the words. */
const TAGS = {
  waiting: { says: 'Waiting', color: 'warning' },
  approved: { says: 'Approved', color: 'positive' },
  scheduled: { says: 'Approved', color: 'positive' },
  skipped: { says: 'Skipped', color: 'default' },
  'sent-back': { says: SENT_BACK_LABEL, color: 'danger' },
  'not-approved': { says: 'Not approved', color: 'danger' },
}

/** Story 672: an administrator's *Publish without approval*, in the board's words. */
export const WITHOUT_APPROVAL_WORDS = {
  action: 'Publish without approval',
  notApproved: 'Not approved',
  reason: 'Reason',
  cancel: 'Cancel',
}

/**
 * Story 672: the workflows not yet approved, as the dialog lists them.
 * @param {any} request
 * @param {Date} [now]
 * @param {string} [timeZone]
 */
export const notApprovedRows = (request, now = new Date(), timeZone) =>
  (request?.workflows ?? [])
    .filter((w) => w.state === 'waiting')
    .map((w) => partRow(w, now, timeZone))

/** Story 672: the reason typed, or undefined while there is none. */
export function reasonTyped(value) {
  const reason = String(value ?? '').trim()
  return reason.length > 0 ? reason : undefined
}

/**
 * One workflow's row: its name, its state, and who decided and when, or the stage it is at.
 *
 * @param {any} part
 * @param {Date} [now]
 * @param {string} [timeZone]
 */
export function partRow(part, now = new Date(), timeZone = undefined) {
  const tag = TAGS[part.state]
  const stages = (part.stages ?? []).filter((s) => s.state === 'waiting').map((s) => s.name)
  const waiting = part.state === 'waiting'
  const detail = waiting && stages.length > 0 ? `At ${stages.join(' and ')}` : ''
  const did = part.state === 'scheduled' ? 'approved' : part.state
  const by = tag && !waiting ? byWhen(lastOf(part.history, did), now, timeZone) : undefined
  return { name: part.workflow?.name ?? '', state: tag?.says ?? '', color: tag?.color, detail, by }
}

/** Story 666: a mark's tag, as the sent-back view says it. */
export const MARK_TAGS = {
  rejected: { says: 'Rejected', color: 'danger' },
  accepted: { says: 'Accepted', color: 'positive' },
}

/**
 * Story 666: what each item was marked, carried back to whoever works in it: one row an
 * item, rejected where any stage rejected it; rejected first.
 */
export function markedRows(marks = []) {
  const by = new Map()
  for (const m of marks) {
    const id = `${m.item.kind}:${m.item.key}`
    const held = by.get(id) ?? {
      kind: m.item.kind,
      key: m.item.key,
      name: m.item.name,
      rejected: false,
    }
    if (m.mark === 'rejected') held.rejected = true
    by.set(id, held)
  }
  return [...by.values()]
    .sort((a, b) => Number(b.rejected) - Number(a.rejected))
    .map((row) => ({
      ...row,
      tag: row.rejected ? MARK_TAGS.rejected : MARK_TAGS.accepted,
    }))
}

/**
 * The waiting or sent-back view of a request: its heading, who sent it and when, when its
 * publishes go live, each workflow's row, and once sent back, who did, when and their note.
 *
 * @param {any} request
 * @param {Date} [now]
 * @param {string} [timeZone]
 * @returns {{ heading: string, sent: PersonWhen, publishes: string, rows: Array<{ name: string, state: string, color?: string, detail: string, by?: PersonWhen }>, sentBack?: { by: PersonWhen, note: string }, marked: ReturnType<typeof markedRows>, mayWithdraw: boolean, mayPublishWithoutApproval: boolean }}
 */
export function requestModel(request, now = new Date(), timeZone = undefined) {
  const back = request.state === 'sent-back'
  const part = back ? request.workflows.find((w) => w.state === 'sent-back') : undefined
  const by = part ? lastOf(part.history, 'sent-back') : undefined
  return {
    heading: back ? SENT_BACK_LABEL : request.state === 'approved' ? APPROVED_LABEL : WAITING_LABEL,
    sent: { ...request.sentBy, when: whenWords(request.sentAt, now, timeZone) },
    publishes: back
      ? ''
      : [
          request.publishAt ? `Publishes ${whenWords(request.publishAt, now, timeZone)}` : '',
          // Story 1117: approved with it.
          request.until ? `Unpublishes ${whenWords(request.until, now, timeZone)}` : '',
        ]
          .filter(Boolean)
          .join(' · '),
    rows: request.workflows.map((w) => partRow(w, now, timeZone)),
    sentBack: back
      ? {
          by: {
            ...(by?.by ?? {}),
            when: [part?.workflow.name, by ? whenWords(by.at, now, timeZone) : '']
              .filter(Boolean)
              .join(', '),
          },
          note: by?.comment ?? '',
        }
      : undefined,
    marked: back ? markedRows(request.marks) : [],
    mayWithdraw: request.state === 'waiting' && request.can?.withdraw === true,
    // Story 672: an administrator's *Publish without approval*.
    mayPublishWithoutApproval:
      request.state === 'waiting' && request.can?.publishWithoutApproval === true,
  }
}
