/**
 * The tree beside Approvals: one Pending folder of every request still open,
 * those waiting on the reader first and marked, each group in the order sent; and on each
 * side what it holds (story 547).
 */
import { describe, expect, test } from 'bun:test'
import {
  approvalsTree,
  pendingForTree,
} from '../packages/backoffice-host/plugin/approvals-tree-model.js'
import { entriesHref } from '../packages/backoffice-host/plugin/form-entries-client.js'
import { entriesTree } from '../packages/backoffice-host/plugin/form-entries-words.js'
import { receivedHref } from '../packages/backoffice-host/plugin/received-files-model.js'

test('pending requests, those waiting on me first and marked, nothing decided', () => {
  const pending = [
    { key: 'a', state: 'waiting' },
    { key: 'b', state: 'scheduled' },
    { key: 'c', state: 'waiting' },
    { key: 'd', state: 'approved' },
  ]
  expect(pendingForTree(pending, [{ key: 'c' }]).map((r) => [r.key, r.mine])).toEqual([
    ['c', true],
    ['a', false],
    ['b', false],
  ])
  expect(pendingForTree(undefined, undefined)).toEqual([])
})

describe('the tree on each side (547)', () => {
  const overview = {
    toReview: 2,
    forms: [
      { key: 'contact', name: 'Contact us', entries: 5, toReview: 2 },
      { key: 'news', name: 'Newsletter', entries: 0, toReview: 0 },
    ],
  }
  const at = (side: 'here' | 'live') => ({
    entries: entriesTree(overview),
    pages: true,
    items: [
      { mine: true, state: 'waiting' },
      { mine: false, state: 'waiting' },
    ],
    forYouHref: '/crombolo/section/approvals/view/approvals',
    entriesHref: (query: Record<string, string>) => entriesHref(query, side, '/crombolo'),
  })
  const shown = (tree: ReturnType<typeof approvalsTree>) => ({
    top: tree.top.map((link) => [link.label, link.href, link.badge]),
    pending: tree.pending,
    groups: tree.groups.map((group) => [
      group.heading,
      group.links.map((link) => [link.label, link.href, link.badge]),
    ]),
  })

  test('this side: For you to review counts its requests and its own entries, then each form', () => {
    expect(shown(approvalsTree('here', at('here')))).toEqual({
      top: [
        ['For you to review', '/crombolo/section/approvals/view/approvals', '3'],
        ['Entries to review', '/crombolo/section/approvals/view/entries?review=1', '2'],
      ],
      pending: true,
      groups: [
        [
          'Form entries',
          [
            ['Contact us', '/crombolo/section/approvals/view/entries?form=contact', '5'],
            ['Newsletter', '/crombolo/section/approvals/view/entries?form=news', ''],
          ],
        ],
      ],
    })
  })

  test('the live side: its entries to review and each form, at live addresses, nothing of this side', () => {
    expect(shown(approvalsTree('live', at('live')))).toEqual({
      top: [['Entries to review', '/crombolo/live/section/approvals/view/entries?review=1', '2']],
      pending: false,
      groups: [
        [
          'Form entries',
          [
            ['Contact us', '/crombolo/live/section/approvals/view/entries?form=contact', '5'],
            ['Newsletter', '/crombolo/live/section/approvals/view/entries?form=news', ''],
          ],
        ],
      ],
    })
  })

  test('the live side lists the files it received after the forms (548)', () => {
    const tree = approvalsTree('live', {
      ...at('live'),
      receivedHref: receivedHref('/crombolo'),
    })
    expect(shown(tree).groups.at(-1)).toEqual([
      'Received',
      [['Files', '/crombolo/live/section/approvals/view/received', '']],
    ])
    expect(approvalsTree('here', { ...at('here'), receivedHref: '/x' }).groups).toHaveLength(1)
  })

  test('without form entries, this side is page approvals alone, and the live side is empty', () => {
    const here = approvalsTree('here', { ...at('here'), entries: undefined })
    expect(here.top.map((link) => [link.label, link.badge])).toEqual([['For you to review', '1']])
    expect(here.groups).toEqual([])
    expect(approvalsTree('live', { ...at('live'), entries: undefined })).toEqual({
      top: [],
      pending: false,
      groups: [],
    })
  })
})
