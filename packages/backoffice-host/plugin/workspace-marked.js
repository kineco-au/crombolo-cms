/**
 * Story 667: what a workspace's reviews left on its changes, as the back office says it: the
 * tree's mark of each item, the Changes list's filters and rows, a rejected item's box, and
 * the review bar an approver marks from while looking round the workspace. `review` is
 * `GET workspaces/{key}/marks`'s `review`: each change with its workflows and the mark
 * standing on it. Pure.
 */
import { partRow, whenWords } from './workspace-request-model.js'

export const MARKED_WORDS = {
  all: 'All',
  accepted: 'Accepted',
  rejected: 'Rejected',
  notMarked: 'Not marked',
  changedSince: 'Changed since',
  back: 'Back to the request',
  next: 'Next',
  none: 'None.',
  noWorkflow: 'Under no workflow',
}

/** The filters above the list of changes, in the board's order. */
export const FILTERS = [
  { id: '', label: MARKED_WORDS.all },
  { id: 'rejected', label: MARKED_WORDS.rejected },
  { id: 'accepted', label: MARKED_WORDS.accepted },
  { id: 'none', label: MARKED_WORDS.notMarked },
]

/** An item's id as a tree gives it, or a key, lower case. */
const idOf = (unique) => {
  let id = String(unique ?? '').replaceAll('%dot%', '.')
  try {
    id = decodeURIComponent(id)
  } catch {}
  return id.toLowerCase()
}

/** The review of one item, by its key as a tree or a screen gives it; undefined for none. */
export function reviewOf(review, unique) {
  if (!review || unique === undefined || unique === null) return undefined
  const id = idOf(unique)
  return (review.items ?? []).find((item) => String(item.key).toLowerCase() === id)
}

/**
 * What a tree draws for an item a review knows: its standing mark, or `open` for one changed
 * and not marked; undefined where the workspace was never sent or the item is not in it.
 */
export function treeMarkOf(review, unique) {
  const item = reviewOf(review, unique)
  if (!item) return undefined
  const mark = item.mark?.mark ?? 'open'
  return { mark, since: item.mark?.changedSince === true }
}

/** What a screen reader says of a tree's review mark, in a workspace. */
export function treeMarkLabel({ mark, since }, says, workspaceName) {
  const word =
    mark === 'accepted'
      ? MARKED_WORDS.accepted
      : mark === 'rejected'
        ? MARKED_WORDS.rejected
        : `${says}, ${MARKED_WORDS.notMarked.toLowerCase()}`
  return `${word}${since ? `, ${MARKED_WORDS.changedSince.toLowerCase()}` : ''} in ${workspaceName}`
}

/**
 * "Jonas Berg, Editorial review, today 11:20": who marked it, in which workflow, when.
 *
 * @param {any} mark
 * @param {Date} [now]
 * @param {string} [timeZone]
 */
export const byLine = (mark, now = new Date(), timeZone = undefined) =>
  mark
    ? [mark.by?.name, mark.workflow?.name, whenWords(mark.at, now, timeZone)]
        .filter(Boolean)
        .join(', ')
    : ''

/**
 * The Changes list's rows (`undoRows`) with what the review says of each: its workflows,
 * its mark and whether it changed since. A file is reviewed where a workflow covers its kind
 * (story 673).
 *
 * @param {any[]} [rows]
 * @param {any} [review]
 */
export function reviewedRows(rows = [], review = null) {
  return rows.map((row) => {
    const at = row.item?.page ?? row.item?.path
    const item = at ? reviewOf(review, at) : undefined
    const mark = item?.mark ?? null
    return {
      ...row,
      workflow: (item?.workflows ?? []).map((w) => w.name).join(', '),
      mark: mark?.mark ?? null,
      since: mark?.changedSince === true,
      review: mark,
    }
  })
}

/** Whether a row is in a filter. */
export const inFilter = (row, id) => !id || (id === 'none' ? !row.mark : row.mark === id)

/** The filters with how many rows each holds, and which is chosen. */
export const filterPills = (rows, chosen = '') =>
  FILTERS.map((f) => ({
    ...f,
    on: f.id === chosen,
    count: rows.filter((r) => inFilter(r, f.id)).length,
  }))

/**
 * The box above a chosen change: its mark, who made it in which workflow and when, the note
 * of a rejection, and *Changed since*; for one not marked, its workflow.
 *
 * @param {any} row
 * @param {Date} [now]
 * @param {string} [timeZone]
 */
export function markBox(row, now = new Date(), timeZone = undefined) {
  if (!row) return undefined
  if (!row.mark)
    return {
      mark: null,
      tag: MARKED_WORDS.notMarked,
      line: row.workflow || MARKED_WORDS.noWorkflow,
      note: '',
      since: false,
    }
  return {
    mark: row.mark,
    tag: row.mark === 'rejected' ? MARKED_WORDS.rejected : MARKED_WORDS.accepted,
    line: byLine(row.review, now, timeZone),
    note: row.mark === 'rejected' ? (row.review?.note ?? '') : '',
    since: row.since,
  }
}

/**
 * A rejected item's line at the top of its screen, for whoever works in the workspace;
 * undefined where it is not rejected.
 *
 * @param {any} review
 * @param {string} unique
 * @param {Date} [now]
 * @param {string} [timeZone]
 */
export function rejectionOf(review, unique, now = new Date(), timeZone = undefined) {
  const item = reviewOf(review, unique)
  if (item?.mark?.mark !== 'rejected') return undefined
  return {
    key: item.key,
    kind: item.kind,
    name: item.name,
    tag: MARKED_WORDS.rejected,
    line: byLine(item.mark, now, timeZone),
    note: item.mark.note ?? '',
    since: item.mark.changedSince === true,
  }
}

/** Where an item opens in the back office, below its root: a page or media; else none. */
export const itemPath = (kind, key) =>
  kind === 'page'
    ? `section/content/workspace/document/edit/${key}`
    : kind === 'media'
      ? `section/media/workspace/media/edit/${key}`
      : undefined

/** "2 of 4 marked, 1 rejected", over the items of the workflows one decides. */
export function markedTally(items) {
  const marked = items.filter((i) => i.mark && !i.mark.changedSince)
  const rejected = marked.filter((i) => i.mark.mark === 'rejected').length
  return `${marked.length} of ${items.length} marked${rejected ? `, ${rejected} rejected` : ''}`
}

/**
 * The review bar on an item's screen, for an approver looking round the workspace: the
 * item's workflow, the tally, its mark at their stage, and the next item theirs to decide.
 * For an item of another workflow, that workflow's state; undefined for an item the
 * request does not hold, or a reader who decides nothing in it.
 *
 * @param {any} full `GET approvals/workspace/{key}`'s answer
 * @param {string} unique the item's key
 */
export function reviewBar(full, unique) {
  if (full?.state !== 'waiting') return undefined
  const groups = full.groups ?? []
  const mine = groups.filter((g) => g.mine)
  if (mine.length === 0) return undefined
  const id = idOf(unique)
  const own = mine.flatMap((g) => g.items.map((item) => ({ group: g, item })))
  const theirs = [...new Map(own.map((o) => [o.item.key, o])).values()]
  const tally = markedTally(theirs.map((o) => o.item))
  const at = theirs.findIndex((o) => String(o.item.key).toLowerCase() === id)
  const following = theirs.length > 0 ? theirs[(at + 1) % theirs.length] : undefined
  const next =
    following && (theirs.length > 1 || at < 0)
      ? { kind: following.item.kind, key: following.item.key }
      : undefined
  if (at >= 0) {
    const { group, item } = theirs[at]
    const mark = item.mark ?? null
    const standing = mark && !mark.changedSince ? mark.mark : null
    return {
      mine: true,
      name: item.name,
      key: item.key,
      workflow: group.workflow,
      tally,
      accepted: standing === 'accepted',
      rejected: standing === 'rejected',
      note: standing === 'rejected' ? (mark.note ?? '') : '',
      since: mark?.changedSince === true ? markWord(mark.mark) : '',
      next,
    }
  }
  const other = groups.find((g) => g.items.some((item) => String(item.key).toLowerCase() === id))
  const uncovered = (full.uncovered ?? []).some((item) => String(item.key).toLowerCase() === id)
  if (!other && !uncovered) return undefined
  const part = other ? (full.workflows ?? []).find((w) => w.key === other.key) : undefined
  return {
    mine: false,
    workflow: other ? other.workflow : { alias: '', name: MARKED_WORDS.noWorkflow },
    tally,
    state: part ? stateOf(partRow(part)) : undefined,
    next,
  }
}

const markWord = (mark) => (mark === 'rejected' ? MARKED_WORDS.rejected : MARKED_WORDS.accepted)

/** Another workflow's state beside its name, as the request says it. */
const stateOf = (row) => (row.state ? { says: row.state, color: row.color } : undefined)
