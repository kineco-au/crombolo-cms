/**
 * Story 842: what a workspace takes away, as the send, request and publish screens say it: each
 * thing to accept with who said what of it, and the pages it takes something from. Pure.
 */
import { whenWords } from './workspace-request-model.js'

export const LOSS_WORDS = {
  toAccept: 'To accept',
  forApprover: 'For an approver to accept',
  notYet: 'Not yet',
}

const DOES = {
  new: { says: 'New', color: 'positive' },
  edited: { says: 'Edited', color: 'edited' },
  deleted: { says: 'Deleted', color: 'danger' },
  moved: { says: 'Moved', color: 'edited' },
  'taken-down': { says: 'Taken down', color: 'danger' },
}

const WAS = {
  down: 'Already down',
  'never-published': 'Never published',
  'in-recycle-bin': 'In the recycle bin',
}

/** The tags of a page in a list: what the workspace does to it, and why it could not be seen before. */
export const pageTags = (page) => [
  ...(DOES[page.does] ? [DOES[page.does]] : []),
  ...(WAS[page.was] ? [{ says: WAS[page.was], color: 'off' }] : []),
]

/** Up to this many are listed whole; more start short. */
export const WHOLE_LIST = 20
const SHORT_LIST = 5
export const MORE_AT_ONCE = 200

/**
 * A list as far as it is read: its pages, how many *Show more* adds, and how many it holds that
 * the reader may not open.
 *
 * @param {{ total: number, hidden: number, items: any[] }} read
 * @param {boolean} [more] whether more was asked for
 */
export function pagesShown({ total, hidden, items }, more = false) {
  const open = total - hidden
  const pages = more || open <= WHOLE_LIST ? items : items.slice(0, SHORT_LIST)
  const left = Math.min(open - pages.length, MORE_AT_ONCE)
  return {
    pages,
    more: left > 0 ? `Show ${left} more` : '',
    hidden: hidden > 0 ? `${hidden} you can’t open` : '',
  }
}

const marker = (mark, now, timeZone) =>
  mark?.by ? { ...mark.by, when: whenWords(mark.at, now, timeZone) } : undefined

/**
 * Each thing to accept as a row of a request: pressed where the reader's stage marked it, and
 * not asked again once anyone accepted it as it is now.
 *
 * @param {any[]} [losses]
 * @param {Date} [now]
 * @param {string} [timeZone]
 */
export const lossRows = (losses = [], now = new Date(), timeZone = undefined) =>
  losses.map((loss) => {
    const accepted = loss.mine === 'accepted'
    const rejected = loss.mine === 'rejected'
    return {
      id: loss.id,
      accept: loss.accept ?? loss.id,
      title: loss.title ?? loss.says,
      loses: loss.loses ?? '',
      pages: loss.pages ?? 0,
      undo: loss.undo,
      accepted,
      rejected,
      asks: accepted || rejected || !loss.accepted,
      acceptedBy: marker(loss.accepted, now, timeZone),
      rejectedBy: marker(loss.rejected, now, timeZone),
      was: loss.was ? `Was ${loss.was}` : '',
    }
  })

/** Story 849: something it takes away, as what is said of its rejection names it. */
export const lossItem = (loss) => ({ kind: 'loss', key: loss.id, name: loss.title })

export const stillToAccept = (n) => (n > 0 ? `${n} still to accept` : '')
