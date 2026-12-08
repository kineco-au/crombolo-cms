/**
 * What the tree beside Approvals lists (`approvals-tree.js`): on each side, its links and
 * groups; under Pending, every request still pending, those waiting on the reader first and
 * marked so, each group in the order the requests were sent. Pure.
 */
import { FOR_YOU } from './approvals-words.js'

/**
 * @param {{ key: string, state: string }[] | undefined} pending every request in flight
 * @param {{ key: string }[] | undefined} mine those waiting on a stage the reader may decide
 * @returns {Array<{ key: string, mine: boolean }>}
 */
export function pendingForTree(pending, mine) {
  const waitingOnMe = new Set((mine ?? []).map((request) => request.key))
  const open = (pending ?? []).filter(
    (request) => request.state === 'waiting' || request.state === 'scheduled',
  )
  return [
    ...open.filter((request) => waitingOnMe.has(request.key)),
    ...open.filter((request) => !waitingOnMe.has(request.key)),
  ].map((request) => ({ ...request, mine: waitingOnMe.has(request.key) }))
}

const count = (n) => (n > 0 ? String(n) : '')

/**
 * Approvals' tree on a side (story 547), from that side's overview of form entries and, on
 * this side, the requests. This side: For you to review (the requests waiting on the reader
 * and the entries to review), Entries to review, Changes to approve, then each form. The live
 * side: Entries to review, then each form, all held on the live site, then the files it
 * received (story 548). Each group is a heading and its links. Pure.
 *
 * @param {'here' | 'live'} side
 * @param {{
 *   entries?: { toReview: number, forms: Array<{ key: string, name: string, count: number }> },
 *   pages?: boolean,
 *   items?: Array<{ mine: boolean, state: string }>,
 *   forYouHref: string,
 *   entriesHref: (query: Record<string, string>) => string,
 *   receivedHref?: string,
 * }} at
 */
export function approvalsTree(
  side,
  { entries, pages = false, items = [], forYouHref, entriesHref, receivedHref },
) {
  const toReview = entries
    ? {
        label: 'Entries to review',
        href: entriesHref({ review: '1' }),
        icon: 'icon-inbox',
        badge: count(entries.toReview),
      }
    : undefined
  const forms = entries
    ? [
        {
          heading: 'Form entries',
          links: entries.forms.map((form) => ({
            label: form.name,
            href: entriesHref({ form: form.key }),
            icon: 'icon-notepad',
            badge: count(form.count),
          })),
        },
      ]
    : []
  if (side === 'live') {
    const received = receivedHref
      ? [
          {
            heading: 'Received',
            links: [{ label: 'Files', href: receivedHref, icon: 'icon-documents', badge: '' }],
          },
        ]
      : []
    return { top: toReview ? [toReview] : [], pending: false, groups: [...forms, ...received] }
  }
  const mine = items.filter((request) => request.mine && request.state === 'waiting').length
  const forYou = {
    label: FOR_YOU,
    href: forYouHref,
    icon: 'icon-user',
    badge: count(mine + (entries?.toReview ?? 0)),
  }
  return { top: toReview ? [forYou, toReview] : [forYou], pending: pages, groups: forms }
}
