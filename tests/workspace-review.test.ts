/**
 * Story 666: a workspace's request in the Inbox, as the back office shows it: its row in the
 * list, each workflow's card and group, the marks at the approver's stage, Approve held back
 * by a rejection, and the marks carried back to whoever works in it.
 */

import { describe, expect, test } from 'bun:test'
import {
  itemId,
  itemNamed,
  kindWord,
  rowOf,
  stateTag,
} from '../packages/backoffice-host/plugin/inbox-model.js'
import { pagesShown, pageTags } from '../packages/backoffice-host/plugin/workspace-losses-model.js'
import {
  doingOf,
  markedRows,
  requestModel,
} from '../packages/backoffice-host/plugin/workspace-request-model.js'
import {
  blockedWords,
  closedHere,
  markAfter,
  REVIEW_WORDS,
  reviewModel,
  tallyOf,
} from '../packages/backoffice-host/plugin/workspace-review-model.js'
import { doesWords } from '../packages/cli/src/support/workspace-requests.ts'

const now = new Date('2026-12-19T12:00:00Z')
const sentBy = { key: 'p', name: 'Priya Nair' }

const part = (key: string, name: string, state: string, more: Record<string, unknown> = {}) => ({
  key,
  workflow: { alias: key, name },
  state,
  stages: [],
  waitingOn: [],
  history: [],
  can: { approve: [], sendBack: [] },
  ...more,
})

const item = (key: string, name: string, does: string[], mark: unknown = null) => ({
  kind: 'page',
  key,
  name,
  does,
  version: 'v',
  where: ['Home', 'Menus'],
  mark,
})

const full = (rejected = 0, marks: Record<string, unknown> = {}) => ({
  key: 'r',
  workspace: { key: 'w', name: 'Spring campaign' },
  state: 'waiting',
  sentBy,
  sentAt: '2026-12-19T09:42:00Z',
  note: 'Ready for the launch on Monday.',
  publishAt: null,
  mayLook: true,
  rejected,
  workflows: [
    part('ed', 'Editorial review', 'waiting', {
      stages: [{ alias: 'editor', name: 'Editor', state: 'waiting' }],
      can: { approve: ['editor'], sendBack: ['editor'] },
    }),
    part('legal', 'Legal review', 'waiting', {
      stages: [{ alias: 'legal', name: 'Legal', state: 'waiting' }],
    }),
  ],
  groups: [
    {
      key: 'ed',
      workflow: { alias: 'ed', name: 'Editorial review' },
      mine: true,
      items: [
        item('a', 'Summer opening hours', ['change', 'publish'], marks.a ?? null),
        item('b', 'Spring menu', ['make', 'publish'], marks.b ?? null),
        item('c', 'Christmas menu', ['unpublish'], marks.c ?? null),
      ],
    },
    {
      key: 'legal',
      workflow: { alias: 'legal', name: 'Legal review' },
      mine: false,
      items: [item('d', 'Privacy notice', ['change', 'publish'])],
    },
  ],
  uncovered: [{ ...item('e', 'Footer links', ['change']), kind: 'library', where: ['Library'] }],
  marks: [],
})

describe('story 666: a workspace’s request in the Inbox', () => {
  test('its row in the list, its tag, and its address', () => {
    const listed = {
      kind: 'workspace',
      key: 'r1',
      workspace: { key: 'w', name: 'Spring campaign' },
      workflows: [],
      state: 'waiting',
      sentBy,
      note: null,
      at: '2026-12-19T09:42:00Z',
    }
    expect(rowOf(listed)).toEqual({
      title: 'Spring campaign',
      says: 'Workspace for approval',
      who: sentBy,
    })
    expect(kindWord('workspace')).toBe('Approval')
    expect(itemId(listed)).toBe('workspace:r1')
    expect(itemNamed('workspace:r1')).toEqual({ kind: 'workspace', key: 'r1' })
    expect(stateTag(listed)).toEqual(['warning', 'Waiting'])
    expect(stateTag({ ...listed, state: 'published' })).toEqual(['positive', 'Approved'])
    expect(stateTag({ ...listed, state: 'sent-back' })).toEqual(['danger', 'Sent back'])
  })

  test('is yours to decide only where your approval would be taken (story 876)', () => {
    const tags = (request: ReturnType<typeof full>) =>
      reviewModel(request, now, 'UTC').cards.map((c) => [c.mine, c.tag.says])
    expect(tags(full())).toEqual([
      [true, REVIEW_WORDS.yours],
      [false, 'Waiting'],
    ])
    // Whoever sent it may send it back, and not approve it.
    const sender = full()
    sender.workflows = sender.workflows.map((w) => ({ ...w, can: { ...w.can, approve: [] } }))
    expect(tags(sender)).toEqual([
      [false, 'Waiting'],
      [false, 'Waiting'],
    ])
    expect(reviewModel(sender, now, 'UTC')).toMatchObject({ mayApprove: false, maySendBack: true })
  })

  test('what happens to each item, in the board’s words, here and from the command line', () => {
    for (const words of [doingOf, doesWords]) {
      expect(words(['change', 'publish'])).toBe('Edited')
      expect(words(['publish'])).toBe('Edited')
      expect(words(['make', 'publish'])).toBe('New')
      expect(words(['unpublish'])).toBe('Taken down')
      expect(words(['move'])).toBe('Moved')
      expect(words(['move', 'change'])).toBe('Edited')
      expect(words(['make', 'delete'])).toBe('Deleted')
    }
  })

  test('what it takes away: Approve waits until each is accepted, and a rejection says more (story 842)', () => {
    const by = { by: { key: 't', name: 'Tom Reyes' }, at: '2026-12-19T10:05:00Z', note: null }
    const loss = (id: string, more = {}) => ({
      id,
      title: `${id} removed`,
      loses: 'No pages',
      accepted: null,
      rejected: null,
      mine: null,
      was: null,
      ...more,
    })
    const asked = (toAccept: unknown[], stillToAccept: number, rejected = 0) =>
      reviewModel({ ...full(), rejected, toAccept, stillToAccept }, now, 'UTC')
    const later = asked(
      [
        loss('grown', { was: '12 pages', pages: 15, loses: '15 pages lose their subtitle' }),
        loss('theirs', { accepted: by }),
        loss('mine', { accepted: by, mine: 'accepted' }),
      ],
      1,
    )
    const tom = { key: 't', name: 'Tom Reyes', when: 'today 10:05' }
    expect(later.losses.map((l) => [l.asks, l.accepted, l.acceptedBy, l.was])).toEqual([
      [true, false, undefined, 'Was 12 pages'],
      [false, false, tom, ''],
      [true, true, tom, ''],
    ])
    expect(later).toMatchObject({ blocked: true, rejects: false, blockedSays: '1 still to accept' })
    expect(asked([loss('a', { rejected: by, mine: 'rejected' }), loss('b')], 2, 1)).toMatchObject({
      blocked: true,
      rejects: true,
      blockedSays: '1 rejected: the whole workspace goes back',
    })
    expect(asked([loss('a', { accepted: by })], 0)).toMatchObject({
      blocked: false,
      blockedSays: '',
    })
    // Story 924: a file whose text is lost refuses it too.
    const says = 'The text of components/shared/card.tsx is lost.'
    expect(reviewModel({ groups: [], workflows: [], lost: [says] })).toMatchObject({
      blocked: true,
      rejects: false,
      blockedSays: says,
    })
  })

  test('the pages of one are tagged, and a long list starts short (story 842)', () => {
    const says = (page: object) => pageTags(page).map((t) => t.says)
    expect(says({ does: 'taken-down', was: null })).toEqual(['Taken down'])
    expect(says({ does: 'edited', was: 'down' })).toEqual(['Edited', 'Already down'])
    expect(says({ does: null, was: 'in-recycle-bin' })).toEqual(['In the recycle bin'])
    expect(says({ does: null, was: null })).toEqual([])
    const items = Array.from({ length: 20 }, (_, n) => ({ key: String(n) }))
    expect(pagesShown({ total: 20, hidden: 0, items })).toMatchObject({ more: '', hidden: '' })
    const long = pagesShown({ total: 33, hidden: 2, items })
    expect([long.pages.length, long.more, long.hidden]).toEqual([
      5,
      'Show 26 more',
      '2 you can’t open',
    ])
    expect(pagesShown({ total: 500, hidden: 0, items }, true)).toMatchObject({
      pages: items,
      more: 'Show 200 more',
    })
  })

  test('who sent it, each workflow’s card, its group and what none covers', () => {
    const shown = reviewModel(full(), now, 'UTC')
    expect(shown.heading).toBe('Workspace for approval')
    expect(shown.title).toBe('Spring campaign')
    expect(shown.sent).toEqual({ ...sentBy, when: 'today 09:42' })
    expect(shown.note).toBe('Ready for the launch on Monday.')
    expect(shown.cards.map((c) => [c.name, c.detail, c.tag.says])).toEqual([
      ['Editorial review', 'At Editor', REVIEW_WORDS.yours],
      ['Legal review', 'At Legal', 'Waiting'],
    ])
    expect(shown.groups.map((g) => [g.name, g.mine, g.tally, g.tag?.says])).toEqual([
      ['Editorial review', true, '0 of 3 accepted', undefined],
      ['Legal review', false, '', 'Waiting'],
    ])
    expect(shown.groups[0]?.items[1]).toMatchObject({
      name: 'Spring menu',
      where: 'Home › Menus',
      what: 'New',
      accepted: false,
      rejected: false,
    })
    expect(shown.uncovered.map((r) => [r.name, r.where, r.what])).toEqual([
      ['Footer links', 'Library', 'Edited'],
    ])
    expect(shown.mayApprove).toBe(true)
    expect(shown.maySendBack).toBe(true)
    expect(shown.blocked).toBe(false)
    expect(shown.mayLook).toBe(true)
  })

  test('another workflow’s items say who accepted or rejected each (story 868)', () => {
    const one = full()
    const by = { key: 't', name: 'Tom Reyes' }
    const legal = one.groups[1] as (typeof one.groups)[number]
    const [first] = legal.items
    legal.items = [
      { ...first, marked: { mark: 'accepted', by } },
      { ...first, key: 'f', marked: { mark: 'rejected', by } },
    ] as unknown as typeof legal.items
    const shown = reviewModel(one, now, 'UTC').groups[1]
    expect([shown?.tally, shown?.tag]).toEqual(['1 of 2 accepted, 1 rejected', undefined])
    expect(shown?.items.map((row) => [row.marked?.by, row.marked?.tag.says])).toEqual([
      [by, 'Accepted'],
      [by, 'Rejected'],
    ])
  })

  test('a rejection holds Approve back and says why; a mark made before a change is none', () => {
    const shown = reviewModel(
      full(1, {
        a: { mark: 'accepted', note: null, changedSince: false },
        b: { mark: 'accepted', note: null, changedSince: true },
        c: { mark: 'rejected', note: 'Keep it up until 6 January.', changedSince: false },
      }),
      now,
      'UTC',
    )
    expect(shown.blocked).toBe(true)
    expect(shown.blockedSays).toBe('1 rejected: the whole workspace goes back')
    expect(shown.groups[0]?.tally).toBe('1 of 3 accepted, 1 rejected')
    const [a, b, c] = shown.groups[0]?.items ?? []
    expect([a?.accepted, b?.accepted, c?.rejected]).toEqual([true, false, true])
    expect(blockedWords(2)).toBe('2 rejected: the whole workspace goes back')
    expect(tallyOf([])).toBe('0 of 0 accepted')
  })

  test('pressing the mark an item has takes it away; the other sets it', () => {
    expect(markAfter({ accepted: true, rejected: false }, 'accepted')).toBeNull()
    expect(markAfter({ accepted: true, rejected: false }, 'rejected')).toBe('rejected')
    expect(markAfter({ accepted: false, rejected: false }, 'accepted')).toBe('accepted')
  })

  test('nothing to decide once it is decided, or for someone it does not wait on', () => {
    expect(reviewModel({ ...full(), state: 'published' }, now, 'UTC')).toMatchObject({
      mayApprove: false,
      maySendBack: false,
    })
    const watcher = full()
    watcher.groups = watcher.groups.map((g) => ({ ...g, mine: false }))
    expect(reviewModel(watcher, now, 'UTC')).toMatchObject({ mayApprove: false })
  })

  test('sent back, the marks go with it: rejected first', () => {
    const mark = (key: string, name: string, kind: string, note: string | null = null) => ({
      workflow: { alias: 'ed', name: 'Editorial review' },
      stage: { alias: 'editor', name: 'Editor' },
      item: { kind: 'page', key, name },
      mark: kind,
      note,
      by: { key: 'j', name: 'Jonas Berg' },
      at: '2026-12-19T11:20:00Z',
    })
    const rows = markedRows([
      mark('a', 'Summer opening hours', 'accepted'),
      mark('c', 'Christmas menu', 'rejected', 'Keep it up until 6 January.'),
    ])
    expect(rows.map((r) => [r.name, r.tag.says])).toEqual([
      ['Christmas menu', 'Rejected'],
      ['Summer opening hours', 'Accepted'],
    ])
    const back = requestModel(
      {
        ...full(),
        state: 'sent-back',
        workflows: [part('ed', 'Editorial review', 'sent-back')],
        marks: [mark('c', 'Christmas menu', 'rejected', 'Keep it up')],
        can: { withdraw: false, decide: false },
      },
      now,
      'UTC',
    )
    expect(back.marked.map((r) => r.name)).toEqual(['Christmas menu'])
    // Waiting, the owner is told nothing of marks yet.
    expect(requestModel({ ...full(), can: { withdraw: true } }, now, 'UTC').marked).toEqual([])
  })

  test('an approval that merges the workspace the tab is in leaves it for Main', () => {
    const merged = { state: 'published', workspace: { key: 'w1', name: 'Summer' } }
    expect(closedHere(merged, { key: 'w1', name: 'Summer' })).toBe(true)
    expect(closedHere(merged, { key: 'w2', name: 'Winter' })).toBe(false)
    expect(closedHere(merged, null)).toBe(false)
    expect(closedHere({ ...merged, state: 'waiting' }, { key: 'w1' })).toBe(false)
    expect(closedHere({ ...merged, state: 'sent-back' }, { key: 'w1' })).toBe(false)
  })
})
