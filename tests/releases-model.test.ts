/** Story 790: a release as the back office says it, in the words drawn for it. */
import { describe, expect, test } from 'bun:test'
import {
  comingActions,
  comingTag,
  conflictModel,
  leftToAccept,
  memberAbout,
  memberName,
  memberOwner,
  memberTag,
  picksFor,
  plansTogether,
  publishedAbout,
  releaseAbout,
  releaseActions,
  releaseLines,
  releaseRows,
  releaseTag,
  scheduledAbout,
  scheduledRows,
  takeOutAsks,
  timesAsk,
} from '../packages/backoffice-host/plugin/releases-model.js'
import { chosenRelease, releasesHref } from '../packages/backoffice-host/plugin/releases-state.js'
import { controlsFor, inRelease } from '../packages/backoffice-host/plugin/workspace-client.js'

const SYDNEY = 'Australia/Sydney'
/** Monday 4 January 2027, 08:00 in Sydney. */
const AT = '2027-01-03T21:00:00.000Z'
const member = (name: string | undefined, changes: number, state = 'approved') => ({
  ...(name ? { key: name, name } : {}),
  owner: 'Priya Nair',
  changes,
  state,
  waitsFor: state === 'waiting' ? ['Legal review'] : [],
  mayTakeOut: true,
})
const goLive = (reason: string | null = null) => ({
  at: AT,
  by: { key: 'p', name: 'Priya Nair' },
  reason,
  mayUnschedule: true,
})
const release = (state: string, more: object = {}) => ({
  key: 'r',
  name: 'January launch',
  state,
  waiting: 0,
  says: [] as string[],
  mayPublish: true,
  workspaces: [member('Spring sale', 9), member('New pricing', 2)],
  conflicts: [] as unknown[],
  publishedAt: null as string | null,
  publishedBy: null as { name: string } | null,
  ...more,
})
const conflict = {
  id: 'c1',
  kind: 'document',
  name: 'Home',
  field: 'title||',
  what: 'Banner',
  sides: [
    {
      workspace: { key: 'spring', name: 'Spring sale' },
      owner: 'Priya Nair',
      value: 'Spring sale on now',
      mayTake: true,
      again: true,
    },
    {
      workspace: { key: 'pricing', name: 'New pricing' },
      owner: 'Sam Okafor',
      value: 'New lower prices',
      mayTake: true,
      again: false,
    },
  ],
}
const actions = (one: object) => releaseActions(one).map((a) => a.label)

describe('a release in the back office (story 790)', () => {
  test('one not published is settled on its page, and published in Scheduling', () => {
    const goLive = { mayUnschedule: true, at: '2027-01-04T08:00:00Z', by: { name: 'Priya Nair' } }
    const missed = (more: object = {}) => actions(release('not-published', { goLive, ...more }))
    expect(missed()).toEqual(['Add workspace'])
    expect(missed({ conflicts: [conflict] })).toEqual(['Settle', 'Add workspace'])
  })

  test('each state has its tag, and none for one with nothing in it', () => {
    expect(releaseTag(release('waiting', { waiting: 1 }))?.says).toBe('Waiting for 1 workspace')
    expect(releaseTag(release('waiting', { waiting: 2 }))?.says).toBe('Waiting for 2 workspaces')
    expect(releaseTag(release('conflict', { conflicts: [conflict] }))?.says).toBe('1 conflict')
    expect(releaseTag(release('ready'))?.says).toBe('Ready')
    expect(releaseTag(release('scheduled'))?.says).toBe('Scheduled')
    expect(releaseTag(release('empty', { workspaces: [] }))).toBeUndefined()
  })

  test('each workspace says whose it is, how much it changes, and where it stands', () => {
    expect(memberAbout(member('Spring sale', 9))).toBe('9 changes')
    expect(memberOwner(member('Spring sale', 9))?.name).toBe('Priya Nair')
    expect(
      ['approved', 'waiting', 'needs-approval', 'no-approval'].map(
        (s) => memberTag(member('A', 1, s)).says,
      ),
    ).toEqual(['Approved', 'Waiting for Legal review', 'Needs approval', 'No approval needed'])
  })

  test('one the reader may not open is named by whose it is', () => {
    expect(memberName(member(undefined, 3))).toBe('Priya Nair’s workspace')
    expect(memberAbout(member(undefined, 3))).toBe('3 changes')
    expect(memberOwner(member(undefined, 3))).toBeUndefined()
  })

  test('what may be done follows where it stands and what the reader may do', () => {
    expect(actions(release('waiting', { waiting: 1 }))).toEqual(['Add workspace'])
    expect(actions(release('ready'))).toEqual(['Add workspace'])
    expect(actions(release('conflict', { conflicts: [conflict] }))).toEqual([
      'Settle',
      'Add workspace',
    ])
    const theirs = {
      ...conflict,
      sides: conflict.sides.map((side) => ({ ...side, mayTake: false })),
    }
    expect(actions(release('conflict', { conflicts: [theirs] }))).toEqual(['Add workspace'])
    expect(actions(release('scheduled', { goLive: goLive() }))).toEqual([])
    expect(actions(release('published'))).toEqual([])
  })

  test('when it was published and what is in its way are said under its name', () => {
    const published = { publishedAt: AT, publishedBy: { key: 'p', name: 'Priya Nair' } }
    expect(releaseLines(release('published', published), SYDNEY)).toEqual({
      line: 'Published Monday 4 January 2027, 08:00',
      by: published.publishedBy,
      warnings: [],
    })
    const both = 'Spring sale and New pricing both change Home: Banner'
    expect(releaseLines(release('conflict', { says: [both] })).warnings).toEqual([both])
    // Its time is said in Scheduling.
    expect(releaseLines(release('scheduled', { goLive: goLive() }))).toEqual({
      line: '',
      warnings: [],
    })
  })

  test('a conflict offers both values, none picked first, and warns of an approval it ends', () => {
    const [asked] = conflictModel([conflict], {})
    expect(
      asked?.choices.map((c: { name: string; value: string; picked: boolean }) => [
        c.name,
        c.value,
        c.picked,
      ]),
    ).toEqual([
      ['Spring sale', 'Spring sale on now', false],
      ['New pricing', 'New lower prices', false],
    ])
    expect(asked?.warning).toBe('')
    expect(conflictModel([conflict], { c1: 'spring' })[0]?.warning).toBe(
      'New pricing will need approval again',
    )
    expect(conflictModel([conflict], { c1: 'pricing' })[0]?.warning).toBe('')
    const sides = conflict.sides.map(({ value: _, ...side }) => ({ ...side, hidden: true }))
    expect(
      conflictModel([{ ...conflict, sides }], {})[0]?.choices.map(
        (c: { value: string }) => c.value,
      ),
    ).toEqual(['You may not see "Home".', 'You may not see "Home".'])
  })

  test('a pick goes with the conflict it answered', () => {
    expect(picksFor([conflict], { c1: 'spring', gone: 'pricing' })).toEqual({ c1: 'spring' })
  })

  test('taking one out of a scheduled release asks; out of another, nothing', () => {
    const three = [member('A', 1), member('B', 1), member('New pricing', 2)]
    const scheduled = release('scheduled', { goLive: goLive(), workspaces: three })
    expect(takeOutAsks(scheduled, three[2], SYDNEY)).toMatchObject({
      headline: 'Take out New pricing?',
      content: '2 workspaces stay scheduled for Monday 4 January 2027, 08:00.',
      confirmLabel: 'Take out',
    })
    expect(takeOutAsks(release('ready'), three[2])).toBeUndefined()
  })

  test('a workspace’s own time is asked about', () => {
    expect(
      timesAsk([{ workspace: { key: 'a', name: 'Spring sale' }, at: AT }], SYDNEY),
    ).toMatchObject({
      headline: 'Unschedule Spring sale?',
      content: 'Spring sale goes live Monday 4 January 2027, 08:00.',
    })
  })

  test('a page two of its workspaces change is one page of its publish', () => {
    const plan = plansTogether([
      { pages: [{ key: 'home', name: 'Home', publish: true }] },
      {
        pages: [
          { key: 'home', name: 'Home', publish: true },
          { key: 'b', publish: true },
        ],
      },
      {},
    ])
    expect(plan.pages.map((p) => p.key)).toEqual(['home', 'b'])
  })

  test('its address names one, making one, or the list', () => {
    const base = 'http://site.test/admin/'
    expect(releasesHref({}, base)).toBe('/admin/section/releases')
    for (const [to, at] of [
      [{ key: 'r1' }, { view: 'release', key: 'r1' }],
      [
        { making: true, workspace: 'w1' },
        { view: 'new', workspace: 'w1' },
      ],
      [{ scheduled: true }, { view: 'scheduled' }],
      [{ published: 3 }, { view: 'published', page: 3 }],
      [{}, { view: 'list' }],
    ] as const)
      expect(chosenRelease(new URL(releasesHref(to, base), base).search)).toEqual(at)
  })

  test('a workspace in one is not published by itself, and says why', () => {
    const current = { key: 'w1', name: 'Spring sale' }
    const held = {
      ...current,
      state: 'open',
      mayPublish: false,
      release: { key: 'r', name: 'January launch' },
    }
    expect(inRelease(held.release)).toBe('In release January launch')
    expect(controlsFor({ current, workspaces: [held], changes: 2 }).merge).toEqual({
      enabled: false,
      why: 'In release January launch',
    })
  })
})

describe('the releases, and what is scheduled (stories 791 and 1116)', () => {
  const NOW = new Date('2026-12-24T00:00:00.000Z').getTime()
  const by = { key: 'p', name: 'Priya Nair' }
  const row = (state: string, more: object = {}) => ({
    kind: 'release',
    key: 'r',
    name: 'January launch',
    state,
    changes: 11,
    waiting: 0,
    conflicts: 0,
    workspaces: [member('Spring sale', 9), member('Footer links', 2)],
    ...(['scheduled', 'cannot-publish', 'not-published'].includes(state)
      ? { goLive: { at: AT, by, reason: null } }
      : {}),
    mayPublish: true,
    mayUnschedule: true,
    ...more,
  })
  const workspace = (state: string, more: object = {}) =>
    row(state, {
      kind: 'workspace',
      name: 'New pricing',
      workspaces: undefined,
      changes: 4,
      ...more,
    })
  test('every one with a time is one list, soonest first, and the releases another', () => {
    const at = (iso: string) => ({ goLive: { at: iso, by, reason: null } })
    const rows = [
      workspace('not-published', { name: 'C', ...at('2027-01-05T00:00:00.000Z') }),
      row('scheduled', { name: 'B', ...at('2027-01-03T12:30:00.000Z') }),
      workspace('scheduled', { name: 'D', ...at('2028-01-03T13:30:00.000Z') }),
      row('waiting', { name: 'E' }),
      workspace('scheduled', { name: 'A', ...at('2027-01-02T13:30:00.000Z') }),
    ]
    const names = (list: Array<{ name: string }>) => list.map((one) => one.name)
    expect(names(scheduledRows(rows))).toEqual(['A', 'B', 'C', 'D'])
    expect(names(releaseRows(rows))).toEqual(['B', 'E'])
  })

  test('one scheduled says what it does, and why it is stuck', () => {
    expect(scheduledAbout(workspace('scheduled'))).toBe('4 changes')
    expect(scheduledAbout(workspace('scheduled', { changes: 1 }))).toBe('1 change')
    expect(scheduledAbout(row('scheduled'))).toBe('Release of 2 workspaces')
    const goLive = { at: AT, by, reason: 'Main has changed Opening hours since' }
    expect(scheduledAbout(workspace('not-published', { goLive }))).toBe(
      '4 changes · Main has changed Opening hours since',
    )
    // Story 1117: until when, and the one that takes its pages down.
    const until = '2027-02-28T07:00:00.000Z'
    expect(
      scheduledAbout(workspace('scheduled', { changes: 1, putsUp: 1, until }), SYDNEY, NOW),
    ).toBe('1 page new · until 28 Feb, 18:00')
    expect(
      scheduledAbout(workspace('scheduled', { changes: 4, putsUp: 1, until }), SYDNEY, NOW),
    ).toBe('4 changes · until 28 Feb, 18:00')
    expect(scheduledAbout(workspace('scheduled', { changes: 1, takesDown: 1 }))).toBe(
      '1 page unpublished',
    )
    const hidden = workspace('scheduled', { key: undefined, name: undefined, owner: 'Sam Okafor' })
    expect(memberName(hidden)).toBe('Sam Okafor’s workspace')
    expect(comingActions(hidden)).toEqual([])
    // Story 1149: from a server that says what each does, and of a change with no workspace.
    expect(memberName({ ...hidden, changeOnly: true })).toBe('Sam Okafor’s change')
    expect(scheduledAbout(workspace('scheduled', { does: '1 page unpublished' }))).toBe(
      '1 page unpublished',
    )
  })

  test('one waiting for approval says so, and is acted on by nobody here (story 1149)', () => {
    const one = workspace('for-approval', {
      mayPublish: false,
      mayUnschedule: false,
      goLive: { at: AT, by, reason: null },
    })
    expect(comingTag(one)?.says).toBe('Waiting for approval')
    expect(comingActions(one)).toEqual([])
    expect(scheduledRows([one])).toHaveLength(1)
  })

  test('a release says when, what is in it, and what it waits for', () => {
    const about = (one: object) => releaseAbout(one, SYDNEY, NOW)
    expect(about(row('scheduled'))).toBe('4 Jan, 08:00 · Spring sale, Footer links · 11 changes')
    expect(about(row('waiting', { waiting: 1 }))).toBe(
      'Spring sale, Footer links · waiting for 1 workspace',
    )
    expect(about(row('ready'))).toBe('Spring sale, Footer links · 11 changes')
    expect(about(row('empty', { workspaces: [], changes: 0 }))).toBe('No workspaces')
    const tags = [row('waiting', { waiting: 1 }), row('conflict', { conflicts: 2 }), row('ready')]
    expect(tags.map((one) => comingTag(one)?.says)).toEqual(['Waiting', '2 conflicts', 'Ready'])
  })

  test('offers what may be done where it stands, to whoever may', () => {
    const labels = (one: object) => comingActions(one).map((a) => a.label)
    expect(labels(row('scheduled'))).toEqual(['Change time', 'Unschedule'])
    expect(labels(workspace('cannot-publish'))).toEqual(['Change time', 'Unschedule'])
    expect(labels(workspace('not-published'))).toEqual(['Publish'])
    expect(labels(row('ready'))).toEqual(['Publish'])
    expect(labels(row('waiting', { mayPublish: false, mayUnschedule: false }))).toEqual([])
    expect(labels(row('not-published', { mayPublish: false }))).toEqual(['Unschedule'])
    for (const state of ['scheduled', 'cannot-publish', 'not-published', 'ready'])
      expect(labels(row(state, { mayPublish: false, mayUnschedule: false }))).toEqual([])
  })

  test('what was published says when, and how much', () => {
    const was = { name: 'Gift cards', publishedAt: AT, publishedBy: by, changes: 5 }
    expect(publishedAbout({ ...was, kind: 'release', workspaces: 3 }, SYDNEY)).toBe(
      'Monday 4 January 2027, 08:00 · 3 workspaces · 5 changes',
    )
    expect(publishedAbout({ ...was, kind: 'workspace' }, SYDNEY)).toBe(
      'Monday 4 January 2027, 08:00 · Workspace · 5 changes',
    )
  })
})

test('what is asked of two is ticked once, saying both, and nothing agreed to already (story 1027)', () => {
  const [one, two] = [
    { id: 'schedule-changed', title: 'One' },
    { id: 'schedule-changed', title: 'Two' },
  ]
  expect(
    leftToAccept([
      { toAccept: [one, { id: 'gone:1', title: 'Gone', accepted: true }] },
      {},
      { toAccept: [two] },
    ]),
  ).toEqual([{ id: 'schedule-changed', title: 'One · Two' }])
  expect(leftToAccept([{ toAccept: [one] }, { toAccept: [one] }])).toEqual([one])
})
