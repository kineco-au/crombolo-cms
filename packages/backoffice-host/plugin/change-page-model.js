/**
 * Story 1149: a change's page: how it stands, each item it changes and what its reader may do.
 * Pure. docs/changes.md, "In the back office".
 */
import { undoneLine } from './change-undo-model.js'
import { AMBER, CHANGE_TAGS, changeName, GREEN, moment, whoseOf } from './changes-list-model.js'
import { binLink, fileLink } from './workspace-client.js'
import { VIEW_REQUEST } from './workspace-request-model.js'
import { SCHEDULING_WORDS } from './workspace-scheduling-model.js'

export const PAGE_WORDS = {
  changes: 'What it changes',
  changed: 'What it changed',
  nothing: 'Nothing.',
  discard: 'Discard',
  undo: 'Revert',
  open: 'Open',
  bin: 'Recycle bin',
  inbox: 'Back to Inbox',
}

/**
 * Its name, whose it is and when, or when it was published and by whom, and its tag.
 *
 * @param {any} change as `GET changes/{id}` answers it
 * @param {{ me?: string, timeZone?: string, now?: number, conflicts?: number }} [at]
 */
export function changeHead(change, at = {}) {
  const { conflicts = 0 } = at
  const name = changeName(change)
  const tag =
    conflicts > 0
      ? { says: `${conflicts} conflict${conflicts === 1 ? '' : 's'}`, ...AMBER }
      : CHANGE_TAGS[change.stands]
  const tagged = tag ? { tag } : {}
  if (change.stands !== 'published' && change.stands !== 'undone')
    return {
      name,
      line: [whoseOf(change, at.me), moment(change.startedAt, at)].filter(Boolean).join(' · '),
      ...tagged,
    }
  const by = change.publishedBy ?? undefined
  const was = {
    line: `Published ${moment(change.finishedAt ?? change.startedAt, at).replace(/^T/, 't')}`,
    ...(by ? { by } : {}),
  }
  return change.stands === 'undone'
    ? { name, line: undoneLine(change.undone, (iso) => moment(iso, at)), ...tagged, was }
    : { name, ...was, ...tagged }
}

/**
 * What its reader may do under it; publishing it is *Scheduling*'s.
 *
 * @param {any} change
 * @param {any} [view] its workspace's view; none once it is published
 * @returns {Array<{ action: 'work' | 'discard' | 'request' | 'undo', label: string }>}
 */
export function changeButtons(change, view) {
  if (change.stands === 'published')
    return change.mayUndo ? [{ action: 'undo', label: PAGE_WORDS.undo }] : []
  if (view?.requested) return []
  if (view?.sent) return [{ action: 'request', label: VIEW_REQUEST }]
  if (!view?.member) return []
  const work = { action: 'work', label: SCHEDULING_WORDS.workIn }
  if (view.staged) return view.mayPublish || view.covered ? [work] : []
  return [
    ...(change.state === 'scheduled' ? [] : [work]),
    { action: 'discard', label: PAGE_WORDS.discard },
  ]
}

/**
 * When it was published, for *Scheduling*: one published at a time, with a time to unpublish, or
 * that passed pages over. None for any other, whose head says it all.
 *
 * @param {any} change
 * @param {any} [view] its workspace's view
 */
export function publishedTimes(change, view) {
  const { wentLive, until, passedOver = [] } = view ?? {}
  if (change.stands !== 'published' || !(wentLive || until || passedOver.length > 0))
    return undefined
  return {
    at: change.finishedAt ?? change.startedAt,
    by: change.publishedBy ?? undefined,
    wentLive,
    until,
    passedOver,
  }
}

const UNDER = { media: 'Media', element: 'Library', blueprint: 'Templates' }

/**
 * Where it is, below what it is in.
 *
 * @param {{ kind?: string, path?: string[], below?: number }} item
 */
export const placeOf = ({ kind, path = [], below }) =>
  [[UNDER[kind], ...path].filter(Boolean).join(' / '), below ? `with ${below} below` : '']
    .filter(Boolean)
    .join(' · ')

const GREY = CHANGE_TAGS.undone
const says = (words, look = GREY) => ({ ...look, says: words })
const DID = {
  new: says('New', GREEN),
  'brought back': says('Brought back', GREEN),
  moved: says('Moved'),
  unpublished: says('Unpublished'),
  deleted: says('Deleted'),
}

const OPENS = {
  document: 'section/content/workspace/document/edit/',
  media: 'section/media/workspace/media/edit/',
  element: 'section/library/workspace/element/edit/',
}

/** The items a publish in this tab sent for approval instead, by key, as they were kept. */
export function savedForApproval(text) {
  try {
    return new Set((JSON.parse(text ?? '[]') ?? []).map((key) => String(key).toLowerCase()))
  } catch {
    return new Set()
  }
}

function linkOf(item, { user, waits }) {
  if (!item.name || item.forGood) return undefined
  if (!waits && item.trashed) {
    const path = binLink({ inBin: true, of: item.kind, key: item.key }, user)
    return path ? { label: PAGE_WORDS.bin, path } : undefined
  }
  // One the change makes is not on the site yet; one it deleted has gone since.
  if (item.did === (waits ? 'new' : 'deleted')) return undefined
  return OPENS[item.kind]
    ? { label: PAGE_WORDS.open, path: `${OPENS[item.kind]}${item.key}` }
    : undefined
}

/**
 * Where its page leads back to: the item it was opened from, where it is one it changes.
 *
 * @param {any} change
 * @param {string} [from] the item's key
 */
export function backTo(change, from) {
  const item = itemsOf(change ?? {}).find(
    ({ key }) => from && key?.toLowerCase() === from.toLowerCase(),
  )
  return item?.name && OPENS[item.kind]
    ? { label: `Back to ${item.name}`, path: `${OPENS[item.kind]}${item.key}` }
    : undefined
}

const NOUN = { media: 'A media item', element: 'A Library item' }

/**
 * One item it changes, or a file: its name, where it is, what is done to it and where it opens.
 *
 * @param {any} item
 * @param {{ user?: any, waits?: boolean, forApproval?: Set<string> }} [at] whether it is not published yet
 * @returns {{ name: string, place: string, tag: { says: string, background: string, color: string }, link?: { label: string, path: string } }}
 */
export function itemRow(item, at = {}) {
  if (!item.key) {
    const did = item.before === null ? 'new' : item.after === null ? 'deleted' : 'edited'
    return {
      name: item.path,
      place: '',
      tag: DID[did] ?? says('Edited'),
      ...(did === 'deleted' ? {} : { link: { label: PAGE_WORDS.open, path: fileLink(item.path) } }),
    }
  }
  const row = { name: item.name ?? NOUN[item.kind] ?? 'A page', place: placeOf(item) }
  if (at.forApproval?.has(String(item.key).toLowerCase()))
    return {
      ...row,
      tag: says('Sent for approval'),
      link: { label: 'Inbox', path: 'section/inbox' },
    }
  const link = linkOf(item, at)
  return {
    ...row,
    tag: item.forGood ? says('Deleted permanently') : (DID[item.did] ?? says('Edited')),
    ...(link ? { link } : {}),
  }
}

/** All it changes, each item once, then its files. */
export function itemsOf(change) {
  const items = new Map()
  for (const item of change.pageChanges ?? []) items.set(String(item.key).toLowerCase(), item)
  return [...items.values(), ...(change.files ?? [])]
}
