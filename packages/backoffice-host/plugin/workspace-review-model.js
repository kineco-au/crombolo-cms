/**
 * Story 666: a workspace's request in the Inbox, as its approvers decide it: each covering
 * workflow with its stage and state, its items grouped under it and marked at the approver's
 * stage, what no workflow covers, and whether a rejection holds Approve back. Pure.
 */
import { LOSS_WORDS, lossRows, stillToAccept } from './workspace-losses-model.js'
import { doingOf, HOLD_LABEL, MARK_TAGS, partRow, whenWords } from './workspace-request-model.js'

export const REVIEW_WORDS = {
  heading: 'Workspace for approval',
  yours: 'Yours to decide',
  look: 'Look round its site',
  none: 'Under no workflow',
  accept: 'Accept',
  reject: 'Reject',
  note: 'Note',
  hold: HOLD_LABEL,
  approve: 'Approve',
  sendBack: 'Send back',
  compare: 'Compare',
  toAccept: LOSS_WORDS.toAccept,
}

/** The board's words for what a rejection does to Approve. */
/** Story 673: an item as `changes/diff` asks for it: a file by its path, else by its key. */
export const itemOf = (row) =>
  row.kind === 'types' || row.kind === 'settings' ? { path: row.key } : { page: row.key }

export const blockedWords = (n) => `${n} rejected: the whole workspace goes back`

/** "2 of 4 accepted, 1 rejected", over the items of a workflow you decide. */
export function tallyOf(items) {
  const yes = items.filter((i) => i.mark?.mark === 'accepted' && !i.mark.changedSince).length
  const no = items.filter((i) => i.mark?.mark === 'rejected' && !i.mark.changedSince).length
  return `${yes} of ${items.length} accepted${no ? `, ${no} rejected` : ''}`
}

/**
 * @typedef {{ says: string, color?: string }} ReviewTag
 * @typedef {{ key: string, name: string, detail: string, by?: import('./workspace-request-model.js').PersonWhen, mine: boolean, tag: ReviewTag }} ReviewCard
 * @typedef {{ key: string, kind: string, name: string, where: string, what: string, mine: boolean, accepted: boolean, rejected: boolean, since: string, goes?: { id: string, loses?: string, accept?: string, pages?: number }, marked?: { by: { key: string, name: string }, tag: ReviewTag } }} ReviewRow
 * @typedef {{ key: string, workflow: { alias: string, name: string }, name: string, mine: boolean, tally: string, tag?: ReviewTag, items: ReviewRow[] }} ReviewGroup
 */

/**
 * One item as a row: a mark made before it changed is not pressed; story 667 shows it as
 * `since`, its old mark's word, beside *Changed since*.
 */
const rowOf = (item, mine) => {
  const mark = item.mark && !item.mark.changedSince ? item.mark : undefined
  const old = item.mark?.changedSince ? item.mark.mark : undefined
  return {
    since: old === 'rejected' ? 'Rejected' : old === 'accepted' ? 'Accepted' : '',
    key: item.key,
    kind: item.kind,
    name: item.name,
    where: (item.where ?? []).join(' › '),
    what: doingOf(item.does),
    mine,
    accepted: mark?.mark === 'accepted',
    rejected: mark?.mark === 'rejected',
    ...(item.goes ? { goes: item.goes } : {}),
    ...(item.marked && !mine
      ? { marked: { by: item.marked.by, tag: MARK_TAGS[item.marked.mark] } }
      : {}),
  }
}

/**
 * The request as the Inbox shows it. `full` is `GET approvals/workspace/{key}`'s answer.
 *
 * @param {any} full
 * @param {Date} [now]
 * @param {string} [timeZone]
 * @returns {{ heading: string, title: string, sent: import('./workspace-request-model.js').PersonWhen, note: string, cards: ReviewCard[], groups: ReviewGroup[], uncovered: ReviewRow[], losses: ReturnType<typeof lossRows>, agreed: string[], rejects: boolean, waiting: boolean, mayLook: boolean, blocked: boolean, blockedSays: string, held: string, mayHold: boolean, mayApprove: boolean, maySendBack: boolean }}
 */
export function reviewModel(full, now = new Date(), timeZone = undefined) {
  const groups = full.groups ?? []
  const parts = new Map((full.workflows ?? []).map((w) => [w.key, w]))
  const cards = (full.workflows ?? []).map((part) => {
    const row = partRow(part, now, timeZone)
    // Story 876: whoever sent it may mark it and send it back, but not always approve it.
    const mine = (part.can?.approve ?? []).length > 0
    return {
      key: part.key,
      name: row.name,
      detail: row.detail,
      by: row.by,
      mine,
      tag: mine
        ? { says: REVIEW_WORDS.yours, color: 'default' }
        : { says: row.state, color: row.color },
    }
  })
  const shown = groups.map((group) => {
    const card = cards.find((c) => c.key === group.key)
    const others = group.mine ? [] : group.items.filter((i) => i.marked)
    return {
      key: group.key,
      workflow: group.workflow,
      name: group.workflow.name,
      mine: group.mine,
      tally:
        others.length > 0
          ? tallyOf(group.items.map((i) => ({ mark: i.marked })))
          : group.mine
            ? tallyOf(group.items)
            : '',
      tag: group.mine || others.length > 0 ? undefined : card?.tag,
      items: group.items.map((item) => rowOf(item, group.mine)),
    }
  })
  const rejected = full.rejected ?? 0
  const left = full.stillToAccept ?? 0
  const lost = full.lost ?? []
  const mine = [...parts.values()].filter((p) => groups.find((g) => g.key === p.key)?.mine)
  const mayApprove = mine.some((p) => (p.can?.approve ?? []).length > 0)
  const maySendBack = mine.some((p) => (p.can?.sendBack ?? []).length > 0)
  return {
    heading: REVIEW_WORDS.heading,
    title: full.workspace?.name ?? '',
    sent: { ...full.sentBy, when: full.sentAt ? whenWords(full.sentAt, now, timeZone) : '' },
    note: full.note ?? '',
    cards,
    groups: shown,
    uncovered: (full.uncovered ?? []).map((item) => rowOf(item, false)),
    waiting: full.state === 'waiting',
    mayLook: full.mayLook === true,
    losses: lossRows(full.toAccept, now, timeZone),
    // Story 925: each deletion they decide, as it is shown.
    agreed: shown
      .filter((g) => g.mine)
      .flatMap((g) => g.items.flatMap((row) => row.goes?.accept ?? [])),
    rejects: rejected > 0,
    blocked: rejected > 0 || left > 0 || lost.length > 0,
    blockedSays: rejected > 0 ? blockedWords(rejected) : (lost[0] ?? stillToAccept(left)),
    // Story 787: asked for once, a hold stays.
    held:
      full.state === 'waiting' && full.heldBy ? `Held once approved, by ${full.heldBy.name}` : '',
    mayHold: full.state === 'waiting' && mayApprove && !full.heldBy,
    mayApprove: full.state === 'waiting' && mayApprove,
    maySendBack: full.state === 'waiting' && maySendBack,
  }
}

/**
 * Whether a decision closed the workspace this tab is in, so the tab leaves it for Main: once
 * merged, every read in it is refused. `tab` is the tab's workspace, null for Main. Pure.
 */
export const closedHere = (request, tab) =>
  request?.state === 'published' && Boolean(tab?.key) && tab.key === request.workspace?.key

/** What a press of Accept or Reject sets: pressing the mark it has takes it away. */
export const markAfter = (row, pressed) =>
  (pressed === 'accepted' ? row.accepted : row.rejected) ? null : pressed

/**
 * Story 667: where looking round the workspace starts: the first page or media item of a
 * workflow the reader decides, else the first of any. Undefined for none.
 */
export function lookFrom(full) {
  const opens = (item) => item.kind === 'page' || item.kind === 'media'
  const groups = full?.groups ?? []
  const mine = groups.filter((g) => g.mine).flatMap((g) => g.items)
  const every = [...groups.flatMap((g) => g.items), ...(full?.uncovered ?? [])]
  return mine.find(opens) ?? every.find(opens)
}
