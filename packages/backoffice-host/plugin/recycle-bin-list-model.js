/**
 * Story 1154: the recycle bin as a list of what was deleted: what each row says, what an item's
 * screen says of it, and what restoring, deleting and emptying ask. Pure. docs/workspaces.md,
 * "The recycle bin in the back office".
 */
import { AMBER, moment } from './changes-list-model.js'

export const BIN_WORDS = {
  title: 'Recycle bin',
  search: 'Find by name',
  empty: 'Empty',
  restore: 'Restore',
  delete: 'Delete',
  cancel: 'Cancel',
  more: 'Show more',
  back: 'Back to Recycle bin',
  binned: 'In the recycle bin',
  with: 'Deleted with it',
  open: 'Open',
  change: 'See the change',
  place: 'Place',
  choose: 'Choose',
  another: 'Another place',
  top: 'Top level',
}

/** How many rows are shown at first, and by each *Show more*. */
export const PAGE = 50

const BLUE = { background: '#dbe8f7', color: '#1b4a7a' }
export const BIN_TAG = { says: BIN_WORDS.binned, background: '#e4e4e6', color: '#3b3b40' }

/**
 * Each section's recycle bin: what the client calls what is in it, its addresses, its menu, and the
 * conditions the client shows its own entry by.
 */
export const BINS = [
  {
    kind: 'content',
    entityType: 'document',
    name: 'Document',
    menu: 'Umb.Menu.Content',
    path: 'section/content/workspace/document',
    noun: 'Page',
    many: 'Pages',
    conditions: [
      { alias: 'Umb.Condition.CurrentUser.AllowDocumentRecycleBin' },
      { alias: 'Umb.Condition.UserPermission.Document', allOf: ['Umb.Document.Read'] },
    ],
  },
  {
    kind: 'media',
    entityType: 'media',
    name: 'Media',
    menu: 'Umb.Menu.Media',
    path: 'section/content/media/workspace/media',
    noun: 'Media',
    many: 'Media',
    conditions: [{ alias: 'Umb.Condition.CurrentUser.AllowMediaRecycleBin' }],
  },
  {
    kind: 'library',
    entityType: 'element',
    name: 'Element',
    menu: 'Umb.Menu.Element',
    path: 'section/content/library/workspace/element',
    noun: 'Library item',
    many: 'Library items',
    conditions: [
      { alias: 'Umb.Condition.CurrentUser.AllowElementRecycleBin' },
      {
        alias: 'Umb.Condition.UserPermission.ElementOrElementFolder',
        element: { allOf: ['Umb.Element.Read'] },
        folder: { allOf: ['Umb.Element.Read'] },
      },
    ],
  },
]

export const binOf = (kind) => BINS.find((one) => one.kind === kind)

/** The bin an entity type is of: its root's, or an item's. */
export const binOfType = (entityType) =>
  BINS.find(
    (one) =>
      entityType === one.entityType ||
      entityType === `${one.entityType}-folder` ||
      entityType === `${one.entityType}-recycle-bin-root`,
  )

/** @param {{ kind: string, folder?: boolean }} item */
export const typeOf = ({ kind, folder }) => `${binOf(kind).entityType}${folder ? '-folder' : ''}`

/** The address of a section's recycle bin, below the back office's own. */
export const binPath = (kind) => `${binOf(kind).path}-recycle-bin-root`

/**
 * The address of an item in it, or out of it.
 *
 * @param {{ kind: string, key: string, folder?: boolean }} item
 */
export const itemPath = ({ kind, key, folder }) =>
  `${binOf(kind).path}${folder ? '-folder' : ''}/edit/${key}`

export const nounOf = ({ kind, folder }) => (folder ? 'Folder' : binOf(kind).noun)

/** Where something was, by the names a person may be told: "Home / Services". */
export const placeSays = (names) => {
  if (names.length === 0) return BIN_WORDS.top
  if (names.at(-1) === null) return 'A place you can’t open'
  return names.map((name) => name ?? '…').join(' / ')
}

const DAY = 86_400_000
const daysTo = (iso, now) => Math.ceil((Date.parse(iso) - now) / DAY)

/** "22 days left"; nothing where nothing goes by itself. */
export function leftSays(goesAt, now = Date.now()) {
  if (!goesAt) return ''
  const days = daysTo(goesAt, now)
  if (days < 1) return 'Goes today'
  return days === 1 ? '1 day left' : `${days} days left`
}

const EDITED = 'Edited in a workspace'
const tagsOf = ({ restoring, edited, place, typeGone }) => [
  ...(restoring ? [{ says: 'Being restored', ...BLUE }] : []),
  ...(edited ? [{ says: EDITED, ...BLUE }] : []),
  ...(place.gone ? [{ says: 'Its place is gone', ...AMBER }] : []),
  ...(typeGone ? [{ says: 'Its type is gone', ...AMBER }] : []),
]

const same = (a, b) => String(a ?? '').toLowerCase() === String(b ?? '').toLowerCase()
const byOf = (by, me) => (by && same(by.key, me) ? { ...by, name: 'You' } : by)
const joined = (parts) => parts.filter(Boolean).join(' · ')
const withBelow = (below) => (below > 0 ? `with ${below} below` : '')
const wasIn = ({ names, gone }) => (gone && names.length === 0 ? '' : placeSays(names))

/**
 * One in the list.
 *
 * @param {any} item as `GET recycle-bin/{kind}` answers it
 * @param {{ me?: string, timeZone?: string, now?: number }} [at]
 */
export const binRow = (item, at = {}) => ({
  name: item.name,
  path: itemPath(item),
  about: joined([nounOf(item), wasIn(item.place), withBelow(item.below)]),
  by: byOf(item.by, at.me),
  when: item.trashedAt ? { iso: item.trashedAt, says: moment(item.trashedAt, at) } : null,
  left: leftSays(item.goesAt, at.now),
  tags: tagsOf(item),
})

/** What the list says of those its reader may not open. */
export const hiddenSays = ({ hidden, items }) =>
  hidden > 0 ? `${hidden}${items.length > 0 ? ' more' : ''} you can’t open` : ''

export const nothingSays = (list, search) =>
  list.items.length > 0 || list.hidden > 0
    ? ''
    : search.trim()
      ? 'Nothing found'
      : 'Your recycle bin is empty'

const dayOf = (iso, timeZone) =>
  new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'short',
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(iso))

const inDays = (days) => (days < 1 ? 'today' : days === 1 ? 'in 1 day' : `in ${days} days`)

/**
 * What the screen of an item in the bin says at its top.
 *
 * @param {any} item as `GET recycle-bin/items/{key}` answers it
 * @param {{ me?: string, timeZone?: string, now?: number }} [at]
 */
export function binFacts(item, at = {}) {
  const { now = Date.now(), timeZone } = at
  const { with: top } = item
  const was = wasIn(item.place)
  return {
    tags: [BIN_TAG, ...tagsOf(item)],
    facts: [
      ...(top
        ? [
            {
              label: 'Deleted with',
              says: top.name ?? 'Something you can’t open',
              ...(top.name === null ? {} : { path: itemPath({ kind: item.kind, ...top }) }),
            },
          ]
        : []),
      ...(item.trashedAt
        ? [{ label: 'Deleted', says: moment(item.trashedAt, at), by: byOf(item.by, at.me) }]
        : []),
      ...(was && !top ? [{ label: 'Was in', says: was }] : []),
      ...(item.goesAt
        ? [
            {
              label: 'Goes',
              says: `${dayOf(item.goesAt, timeZone)}, ${inDays(daysTo(item.goesAt, now))}`,
            },
          ]
        : []),
    ],
    change: item.change,
  }
}

/** What went with it, and how many more there are. */
export const wentRows = ({ kind, went, wentHidden }) => ({
  rows: went.map(({ key, name, folder }) => ({
    name,
    noun: nounOf({ kind, folder }),
    path: itemPath({ kind, key, folder }),
  })),
  more: wentHidden > 0 ? `${wentHidden} more` : '',
})

const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`

/** Who will see something once it is back; nothing for what nobody sees by itself. */
export function seesSays(sees) {
  if (!sees) return ''
  if (sees.everyone) return 'Everyone'
  if (sees.signedIn) return 'All members'
  const who = [...(sees.groups ?? []), ...(sees.members ? [plural(sees.members, 'member')] : [])]
  if (sees.nobody || who.length === 0) return 'Nobody'
  return who.length === 1 ? who[0] : `${who.slice(0, -1).join(', ')} and ${who.at(-1)}`
}

/**
 * What *Restore* asks: where to, and what comes of it.
 *
 * @param {string} name
 * @param {any} [plan] as `GET recycle-bin/items/{key}/restore` answers it; the title alone without
 */
export function restoreAsk(name, plan) {
  const title = `Restore ${name}?`
  if (!plan) return { title, rows: [] }
  const { back, below, live, sees } = plan
  const was = placeSays(back.names)
  const lines = [
    {
      label: 'Comes back',
      says: [live ? 'Live' : 'Unpublished', withBelow(below)].filter(Boolean).join(', '),
    },
    { label: 'Who will see it', says: seesSays(sees) },
  ]
  return {
    title,
    back: back.may ? `${was}, where it was` : undefined,
    gone: back.gone
      ? `${back.names.length > 0 ? was : 'What it was in'} is gone. Name another place.`
      : undefined,
    rows: lines.filter(({ says }) => says),
  }
}

export const restoredSays = (names) =>
  `Restored to ${names.length === 0 ? 'the top level' : placeSays(names)}`

export const deleteAsk = (item) => ({
  title: `Delete ${item.name}?`,
  ...(item.edited ? { note: EDITED } : {}),
  ...wentRows(item),
})

/** `held` are of the total, and stay as one below isn’t theirs to delete. */
export const emptyAsk = (kind, { total, hidden, held = 0 }) => ({
  title: 'Empty the recycle bin?',
  rows: [
    { label: binOf(kind).many, says: String(total - held) },
    ...(hidden + held > 0
      ? [
          {
            label: `${hidden + held} you can’t open${held > 0 ? ' or delete' : ''}`,
            says: hidden + held === 1 ? 'Stays' : 'Stay',
          },
        ]
      : []),
  ],
})
