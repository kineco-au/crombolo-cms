/**
 * Story 667: what a workspace's reviews left on its changes, as the back office says it: the
 * trees' marks, the Changes list's filters, rows and box, a rejected page's line, the review
 * bar an approver marks from inside the workspace, and where looking round begins.
 */
import { describe, expect, test } from 'bun:test'
import {
  byLine,
  filterPills,
  inFilter,
  itemPath,
  MARKED_WORDS,
  markBox,
  markedTally,
  rejectionOf,
  reviewBar,
  reviewedRows,
  reviewOf,
  treeMarkLabel,
  treeMarkOf,
} from '../packages/backoffice-host/plugin/workspace-marked.js'
import { lookFrom, reviewModel } from '../packages/backoffice-host/plugin/workspace-review-model.js'

const now = new Date('2026-12-19T12:00:00Z')
const by = { key: 'j', name: 'Jonas Berg' }
const legal = { alias: 'legal', name: 'Editorial review' }
const mark = (m: string, more: Record<string, unknown> = {}) => ({
  mark: m,
  note: null,
  by,
  at: '2026-12-19T11:20:00Z',
  workflow: legal,
  stage: { alias: 'one', name: 'One' },
  changedSince: false,
  ...more,
})

const review = {
  items: [
    {
      kind: 'page',
      key: 'aa',
      name: 'Christmas menu',
      workflows: [legal],
      mark: mark('rejected', { note: 'Keep it up.' }),
    },
    {
      kind: 'page',
      key: 'bb',
      name: 'Our story',
      workflows: [legal],
      mark: mark('rejected', { changedSince: true }),
    },
    { kind: 'page', key: 'cc', name: 'Spring menu', workflows: [legal], mark: mark('accepted') },
    {
      kind: 'page',
      key: 'dd',
      name: 'Privacy notice',
      workflows: [{ alias: 'x', name: 'Legal review' }],
      mark: null,
    },
  ],
}

describe('the trees’ marks', () => {
  test('a mark by its shape, and a ring for one changed and not marked', () => {
    expect(treeMarkOf(review, 'AA')).toEqual({ mark: 'rejected', since: false })
    expect(treeMarkOf(review, 'bb')).toEqual({ mark: 'rejected', since: true })
    expect(treeMarkOf(review, 'cc')).toEqual({ mark: 'accepted', since: false })
    expect(treeMarkOf(review, 'dd')).toEqual({ mark: 'open', since: false })
    expect(treeMarkOf(review, 'zz')).toBeUndefined()
    expect(treeMarkOf(null, 'aa')).toBeUndefined()
  })
  test('what a screen reader says', () => {
    expect(treeMarkLabel({ mark: 'accepted', since: false }, 'Changed', 'Spring')).toBe(
      'Accepted in Spring',
    )
    expect(treeMarkLabel({ mark: 'rejected', since: true }, 'Changed', 'Spring')).toBe(
      'Rejected, changed since in Spring',
    )
    expect(treeMarkLabel({ mark: 'open', since: false }, 'New', 'Spring')).toBe(
      'New, not marked in Spring',
    )
  })
  test('found by the key a tree gives', () => {
    expect(reviewOf(review, 'CC')?.name).toBe('Spring menu')
  })
})

describe('the Changes list once sent back', () => {
  const rows = reviewedRows(
    [
      { name: 'Christmas menu', item: { page: 'aa' } },
      { name: 'Our story', item: { page: 'bb' } },
      { name: 'Spring menu', item: { page: 'cc' } },
      { name: 'Privacy notice', item: { page: 'dd' } },
      { name: 'site.css', item: { path: 'stylesheets/site.css' } },
    ],
    review,
  )
  test('each row with its workflow, mark and changed since', () => {
    expect(rows.map((r) => [r.name, r.workflow, r.mark, r.since])).toEqual([
      ['Christmas menu', 'Editorial review', 'rejected', false],
      ['Our story', 'Editorial review', 'rejected', true],
      ['Spring menu', 'Editorial review', 'accepted', false],
      ['Privacy notice', 'Legal review', null, false],
      ['site.css', '', null, false],
    ])
  })
  test('the four filters, with their counts', () => {
    expect(filterPills(rows, 'rejected').map((p) => [p.label, p.count, p.on])).toEqual([
      ['All', 5, false],
      ['Rejected', 2, true],
      ['Accepted', 1, false],
      ['Not marked', 2, false],
    ])
    expect(rows.filter((r) => inFilter(r, 'none')).map((r) => r.name)).toEqual([
      'Privacy notice',
      'site.css',
    ])
    expect(MARKED_WORDS.none).toBe('None.')
  })
  test('the chosen row’s box', () => {
    expect(markBox(rows[0], now, 'UTC')).toEqual({
      mark: 'rejected',
      tag: 'Rejected',
      line: 'Jonas Berg, Editorial review, today 11:20',
      note: 'Keep it up.',
      since: false,
    })
    expect(markBox(rows[2], now, 'UTC')).toMatchObject({ tag: 'Accepted', note: '' })
    expect(markBox(rows[4], now, 'UTC')).toMatchObject({
      mark: null,
      tag: 'Not marked',
      line: 'Under no workflow',
    })
    expect(byLine(null)).toBe('')
  })
})

describe('a rejected page', () => {
  test('its rejection above its fields; nothing for one not rejected', () => {
    expect(rejectionOf(review, 'aa', now, 'UTC')).toEqual({
      key: 'aa',
      kind: 'page',
      name: 'Christmas menu',
      tag: 'Rejected',
      line: 'Jonas Berg, Editorial review, today 11:20',
      note: 'Keep it up.',
      since: false,
    })
    expect(rejectionOf(review, 'bb', now, 'UTC')?.since).toBe(true)
    expect(rejectionOf(review, 'cc')).toBeUndefined()
  })
  test('where an item opens', () => {
    expect(itemPath('page', 'aa')).toBe('section/content/workspace/document/edit/aa')
    expect(itemPath('media', 'm')).toBe('section/media/workspace/media/edit/m')
    expect(itemPath('library', 'l')).toBeUndefined()
  })
})

describe('reviewing inside the workspace', () => {
  const item = (key: string, name: string, m: unknown = null) => ({
    kind: 'page',
    key,
    name,
    does: ['change', 'publish'],
    where: [],
    mark: m,
  })
  const full = {
    state: 'waiting',
    workflows: [
      { key: 'p1', workflow: legal, state: 'waiting', stages: [], history: [] },
      {
        key: 'p2',
        workflow: { alias: 'law', name: 'Legal review' },
        state: 'waiting',
        stages: [{ name: 'Legal', state: 'waiting' }],
        history: [],
      },
    ],
    groups: [
      {
        key: 'p1',
        workflow: legal,
        mine: true,
        items: [
          item('aa', 'Summer hours', { mark: 'accepted', note: null }),
          item('bb', 'Christmas menu', { mark: 'rejected', note: 'Keep it up.' }),
          item('cc', 'Our story', { mark: 'accepted', note: null, changedSince: true }),
          item('dd', 'Spring menu'),
        ],
      },
      {
        key: 'p2',
        workflow: { alias: 'law', name: 'Legal review' },
        mine: false,
        items: [item('ee', 'Privacy')],
      },
    ],
    uncovered: [item('ff', 'Footer')],
  }
  test('the tally over the items one decides', () => {
    expect(markedTally(full.groups[0]?.items ?? [])).toBe('2 of 4 marked, 1 rejected')
  })
  test('a page of one’s own workflow: its mark, its note, and the next', () => {
    expect(reviewBar(full, 'BB')).toEqual({
      mine: true,
      name: 'Christmas menu',
      key: 'bb',
      workflow: legal,
      tally: '2 of 4 marked, 1 rejected',
      accepted: false,
      rejected: true,
      note: 'Keep it up.',
      since: '',
      next: { kind: 'page', key: 'cc' },
    })
    expect(reviewBar(full, 'cc')).toMatchObject({ accepted: false, since: 'Accepted' })
    expect(reviewBar(full, 'dd')?.next).toEqual({ kind: 'page', key: 'aa' })
  })
  test('another workflow’s page shows its state; one the request does not hold, none', () => {
    expect(reviewBar(full, 'ee')).toEqual({
      mine: false,
      workflow: { alias: 'law', name: 'Legal review' },
      tally: '2 of 4 marked, 1 rejected',
      state: { says: 'Waiting', color: 'warning' },
      next: { kind: 'page', key: 'aa' },
    })
    expect(reviewBar(full, 'ff')?.workflow.name).toBe('Under no workflow')
    expect(reviewBar(full, 'zz')).toBeUndefined()
    expect(reviewBar({ ...full, state: 'sent-back' }, 'bb')).toBeUndefined()
    expect(
      reviewBar({ ...full, groups: full.groups.map((g) => ({ ...g, mine: false })) }, 'bb'),
    ).toBeUndefined()
  })
  test('looking round starts at the first item one decides', () => {
    expect(lookFrom(full)).toMatchObject({ key: 'aa' })
    expect(lookFrom({ groups: [], uncovered: [item('ff', 'Footer')] })).toMatchObject({ key: 'ff' })
    expect(lookFrom({})).toBeUndefined()
  })
  test('the Inbox shows a mark made before a change beside Changed since', () => {
    const shown = reviewModel({ ...full, workspace: { name: 'Spring' } }, now, 'UTC')
    const rows = shown.groups[0]?.items ?? []
    expect(rows.map((r) => [r.name, r.accepted, r.rejected, r.since])).toEqual([
      ['Summer hours', true, false, ''],
      ['Christmas menu', false, true, ''],
      ['Our story', false, false, 'Accepted'],
      ['Spring menu', false, false, ''],
    ])
  })
})
