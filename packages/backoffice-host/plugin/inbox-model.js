/**
 * What the Inbox shows (story 632): the choices its address holds, the addresses it had before,
 * its pills, and what it says of each item. Pure.
 */
import { commentSays } from './comments-model.js'
import { sharedWithWords } from './translation-model.js'
import { GO_LIVE_TAGS, shortMoment, toldWords } from './workspace-go-live-model.js'

/** Items a page of the list holds. */
export const INBOX_PAGE = 25

/** The view's own address, below `section/inbox/view/`. */
export const INBOX_VIEW = 'items'

export const SHOWS = [
  ['you', 'For you'],
  ['everything', 'Everything'],
  ['done', 'Done'],
]

/** Story 788: what whoever scheduled a workspace is told of it. */
export const GO_LIVE_KINDS = ['cannot-publish', 'not-published', 'time-removed']

const KINDS = {
  // The pill's name; a workspace's request is what it lists (stories 666, 692).
  approval: { pill: 'Approvals', one: 'Approval' },
  workspace: { one: 'Approval' },
  // Story 1138: asked of the reader by someone who may not publish it, or how theirs was answered.
  request: { pill: 'Requests to publish', one: 'Request to publish' },
  entry: { pill: 'Form entries', one: 'Form entry' },
  comment: { pill: 'Comments', one: 'Comment' },
  translation: { pill: 'Translations', one: 'Translation' },
  // Story 682: a workspace handed to the reader when its owner's rights were taken away.
  handover: { pill: 'Workspaces', one: 'Workspace' },
  // Story 672: published without the approval of a workflow the reader approves.
  'not-approved': { pill: 'Not approved', one: 'Not approved' },
  // Story 787: approved and waiting to be merged, told to its sender and whoever held it.
  ready: { pill: 'Approved', one: 'Approved' },
  // Story 788: scheduled by the reader, with something in its way, or its time gone by.
  'cannot-publish': {
    pill: GO_LIVE_TAGS['cannot-publish'].says,
    one: GO_LIVE_TAGS['cannot-publish'].says,
  },
  'not-published': {
    pill: GO_LIVE_TAGS['not-published'].says,
    one: GO_LIVE_TAGS['not-published'].says,
  },
  // Story 1122: the time a page had, taken off at the upgrade.
  'time-removed': { pill: 'Times removed', one: 'Time removed' },
  received: { pill: 'Received files' },
}

export const kindWord = (kind) => KINDS[kind]?.one ?? kind

/** What narrows form entries alone, by its name in the address. */
const ENTRY_FILTERS = ['form', 'state', 'language', 'sentFrom', 'search', 'includeSpam']

/**
 * The choices an address holds, from its view and query: the Inbox's own, or one it had
 * before story 632 (`approvals`, `entries?review=1`, `entries?form=…`, `received`).
 *
 * @param {string} pathname
 * @param {string} search
 * @param {'here' | 'live'} [side]
 */
export function chosenIn(pathname, search, side = 'here') {
  const query = new URLSearchParams(search)
  const view = /\/section\/inbox\/view\/([^/?]+)/.exec(pathname)?.[1]
  const form = query.get('form') ?? ''
  if (view === 'received') return { kind: 'received', show: 'you', page: 1 }
  if (view === 'entries')
    return form && query.get('review') !== '1'
      ? { kind: 'entry', show: 'everything', form, page: 1 }
      : { kind: 'entry', show: 'you', page: 1 }
  const asked = query.get('kind') ?? ''
  const allowed =
    side === 'live'
      ? ['entry', 'received']
      : ['approval', 'request', 'ready', ...GO_LIVE_KINDS, 'entry', 'comment', 'translation']
  const kind = allowed.includes(asked) ? asked : side === 'live' ? 'entry' : ''
  const show = SHOWS.some(([id]) => id === query.get('show')) ? query.get('show') : 'you'
  const chosen = { kind, show, page: Math.max(1, Number(query.get('page')) || 1) }
  if (kind === 'entry')
    for (const name of ENTRY_FILTERS) if (query.get(name)) chosen[name] = query.get(name)
  if (query.get('item')) chosen.item = query.get('item')
  return chosen
}

/** The query that holds the choices, the usual ones left out. */
export function inboxQuery(chosen) {
  const query = new URLSearchParams()
  if (chosen.kind) query.set('kind', chosen.kind)
  if (chosen.show && chosen.show !== 'you') query.set('show', chosen.show)
  if (chosen.kind === 'entry')
    for (const name of ENTRY_FILTERS) if (chosen[name]) query.set(name, String(chosen[name]))
  if (chosen.page > 1) query.set('page', String(chosen.page))
  if (chosen.item) query.set('item', chosen.item)
  return query.toString()
}

/** The address that opens the Inbox with the choices. */
export function inboxHref(chosen, side, root) {
  const query = inboxQuery(chosen)
  return `${root}/${side === 'live' ? 'live/' : ''}section/inbox/view/${INBOX_VIEW}${query ? `?${query}` : ''}`
}

/**
 * What the server is asked for: the choices, with the page as items to pass over.
 *
 * @returns {Record<string, string | number>}
 */
export function listQuery(chosen) {
  const query = { show: chosen.show, skip: (chosen.page - 1) * INBOX_PAGE, take: INBOX_PAGE }
  if (chosen.kind) query.kind = chosen.kind
  if (chosen.kind === 'entry')
    for (const name of ENTRY_FILTERS) if (chosen[name]) query[name] = chosen[name]
  return query
}

/**
 * The pills a side has: All and each kind the reader may open, with what each would list.
 * One kind alone has no All beside it.
 *
 * @param {'here' | 'live'} side
 * @param {Record<string, number>} counts by kind, only those the reader may open
 */
export function pillsFor(side, counts) {
  const kinds =
    side === 'live'
      ? ['entry', 'received']
      : [
          'comment',
          'entry',
          'approval',
          'request',
          'ready',
          ...GO_LIVE_KINDS,
          'not-approved',
          'translation',
          'handover',
        ]
  const held = kinds.filter((kind) => kind === 'received' || counts[kind] !== undefined)
  const pills = held.map((kind) => ({ kind, label: KINDS[kind].pill, count: counts[kind] }))
  if (side === 'live' || held.length < 2) return pills
  const all = held.reduce((sum, kind) => sum + counts[kind], 0)
  return [{ kind: '', label: 'All', count: all }, ...pills]
}

/** Story 666: a workspace's request, as its tag says it. */
const WORKSPACE_STATES = {
  waiting: ['warning', 'Waiting'],
  approved: ['positive', 'Approved'],
  published: ['positive', 'Approved'],
  'sent-back': ['danger', 'Sent back'],
  withdrawn: ['default', 'Withdrawn'],
}
const ENTRY_STATES = {
  submitted: ['warning', 'Waiting'],
  approved: ['positive', 'Approved'],
  rejected: ['danger', 'Rejected'],
}

const TRANSLATION_STATES = {
  review: ['warning', 'In review'],
  done: ['positive', 'Published'],
  sent: ['default', 'Discarded'],
  cancelled: ['default', 'Cancelled'],
}

const counted = (n, one, many) => (n > 0 ? [`${n} ${n === 1 ? one : many}`] : [])

/** What a translation back for review says (story 600): where from, and what it holds. */
export const translationSays = (item) =>
  `${item.service ? `Back from ${item.service} to review` : 'Back to review'}: ${[
    ...counted(item.pages, 'page', 'pages'),
    ...counted(item.dictionary, 'dictionary item', 'dictionary items'),
    ...counted(item.problems, 'text that did not fit', 'texts that did not fit'),
  ].join(', ')}`

/** Where a translation came back from and when, who sent it and whom it is shared with. */
export const translationAbout = (job, at = (iso) => iso) => {
  const shared = sharedWithWords(job.sharedWith)
  const back = job.returnedAt
    ? `Back${job.service ? ` from ${job.service.name}` : ''} ${at(job.returnedAt)}. `
    : ''
  return `${back}Sent by ${job.sentBy.name}${shared ? `, shared with ${shared}` : ''}.`
}

/** Story 682: whose a workspace handed to the reader was. */
export const handoverSays = (item) => `From ${item.from.name}`

/** Story 672: the workflows a publish without approval passed over, and why. */
export const notApprovedSays = (item) => `${item.workflows.join(', ')}. ${item.reason}`

/** Story 787: what follows a workspace's name once it is approved and waits to be merged. */
export const READY_SAYS = 'is approved and ready to publish'

/** Story 1138: what a request changes, or how it was answered. */
const requestSays = ({ outcome, does, goLiveAt }) =>
  outcome === 'published'
    ? 'was published'
    : outcome === 'scheduled'
      ? `is scheduled for ${shortMoment(goLiveAt)}`
      : outcome === 'sent-back'
        ? 'was sent back'
        : does

/** An item's state as its tag says it: a colour and words; undefined where there is nothing to say. */
export function stateTag(item) {
  if (item.kind === 'translation') return TRANSLATION_STATES[item.state]
  if (item.kind === 'workspace') return WORKSPACE_STATES[item.state] ?? ['default', item.state]
  if (item.kind === 'request' && item.state === 'waiting') return ['warning', 'Waiting']
  if (
    ['comment', 'request', 'handover', 'not-approved', 'ready', ...GO_LIVE_KINDS].includes(
      item.kind,
    )
  )
    return item.state === 'read' ? ['default', 'Read'] : ['warning', 'Unread']
  // An entry of a form nobody reviews waits for nobody.
  if (item.state === 'submitted' && item.reviewed === false) return undefined
  return ENTRY_STATES[item.state]
}

/** Stories 788, 790: the workspace or release an item says can't be, or was not, published. */
export const goLiveOf = (item) => item.release ?? item.workspace ?? item.page

/** An item as a row of the list: what it is of, what it says, and who it is from. */
export function rowOf(item) {
  if (item.kind === 'entry')
    return { title: item.form.name, says: item.says || 'A form entry', who: undefined }
  if (item.kind === 'comment')
    return { title: item.page.name, says: commentSays(item), who: item.by }
  if (item.kind === 'translation')
    return { title: item.name, says: translationSays(item), who: item.sentBy }
  if (item.kind === 'workspace')
    return { title: item.workspace.name, says: 'Workspace for approval', who: item.sentBy }
  if (item.kind === 'request')
    return { title: item.workspace.name, says: requestSays(item), who: item.by }
  if (item.kind === 'handover')
    return { title: item.workspace.name, says: handoverSays(item), who: item.by ?? undefined }
  if (item.kind === 'ready') return { title: item.workspace.name, says: READY_SAYS, who: undefined }
  if (GO_LIVE_KINDS.includes(item.kind))
    return { title: goLiveOf(item).name, says: toldWords(item), who: undefined }
  return { title: item.subject.name, says: notApprovedSays(item), who: item.by }
}

/** An item as the address names it; a comment with its thread, which is what opens. */
export const itemId = (item) =>
  `${item.kind}:${item.kind === 'comment' ? `${item.thread}/` : ''}${item.key}`

/** What an address's item is, and the key it is read by; undefined when it names none. */
export function itemNamed(id) {
  const found =
    /^(approval|workspace|request|entry|comment|translation|handover|not-approved|ready|cannot-publish|not-published|time-removed):([^/]+)/.exec(
      id ?? '',
    )
  return found ? { kind: found[1], key: found[2] } : undefined
}

/** The item to open once `id` is decided: the one after it, else the one before. */
export function nextAfter(items, id) {
  const at = items.findIndex((item) => itemId(item) === id)
  if (at < 0) return undefined
  const next = items[at + 1] ?? items[at - 1]
  return next && itemId(next)
}

/** Whether the list is one form's entries, which is a table (story 744). */
export const isTable = (chosen) => chosen.kind === 'entry' && Boolean(chosen.form)

/**
 * The filter by the page a form's entries were sent from (story 749); none where all are of one
 * place, or of none.
 *
 * @param {Array<{ key: string | null, name: string | null }>} pages
 */
export function pageOptions(pages, selected = '') {
  if (pages.length < 2 && !selected) return []
  return [
    ['', 'Any page'],
    ...pages.map(({ key, name }) => [key ?? 'none', key ? (name ?? 'A deleted page') : 'No page']),
  ].map(([value, name]) => ({ name, value, selected: value === selected }))
}

/** What an empty list says. */
export const emptySays = (chosen) =>
  chosen.show === 'you' && !ENTRY_FILTERS.some((name) => chosen[name])
    ? 'No items to review'
    : 'Nothing to show.'
