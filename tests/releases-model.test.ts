/** Story 790: a release as the back office says it, in the words drawn for it. */
import { describe, expect, test } from 'bun:test'
import {
  comingAbout,
  comingActions,
  comingGroups,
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
  releaseActions,
  releaseLines,
  releaseTag,
  takeOutAsks,
  timesAsk,
} from '../packages/backoffice-host/plugin/releases-model.js'
import { chosenRelease, releasesHref } from '../packages/backoffice-host/plugin/releases-state.js'
import { askedBy } from '../packages/backoffice-host/plugin/scheduled-prompt-model.js'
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
  test('one not published is not offered again while a workspace waits or two conflict', () => {
    const goLive = { mayUnschedule: true, at: '2027-01-04T08:00:00Z', by: { name: 'Priya Nair' } }
    const missed = (more: object = {}) => actions(release('not-published', { goLive, ...more }))
    expect(missed()).toEqual(['Publish', 'Change time', 'Unschedule', 'Add workspace'])
    expect(missed({ waiting: 1 })).toEqual(['Unschedule', 'Add workspace'])
    expect(missed({ conflicts: [conflict] })).toEqual(['Settle', 'Unschedule', 'Add workspace'])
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
    expect(actions(release('ready'))).toEqual(['Publish', 'Schedule', 'Add workspace'])
    expect(actions(release('ready', { mayPublish: false }))).toEqual(['Add workspace'])
    expect(actions(release('conflict', { conflicts: [conflict] }))).toEqual([
      'Settle',
      'Add workspace',
    ])
    const theirs = {
      ...conflict,
      sides: conflict.sides.map((side) => ({ ...side, mayTake: false })),
    }
    expect(actions(release('conflict', { conflicts: [theirs] }))).toEqual(['Add workspace'])
    expect(actions(release('scheduled', { goLive: goLive() }))).toEqual([
      'Change time',
      'Unschedule',
    ])
    expect(actions(release('published'))).toEqual([])
  })

  test('its time, whose it is and what is in its way are said under its name', () => {
    expect(releaseLines(release('scheduled', { goLive: goLive() }), SYDNEY)).toMatchObject({
      line: 'Goes live Monday 4 January 2027, 08:00',
      by: { says: 'Scheduled by', who: { name: 'Priya Nair' } },
      warnings: [],
    })
    const both = 'Spring sale and New pricing both change Home: Banner'
    expect(releaseLines(release('conflict', { says: [both] })).warnings).toEqual([both])
    expect(
      releaseLines(release('not-published', { goLive: goLive('Home has changed') }), SYDNEY).failed,
    ).toBe('Not published Monday 4 January 2027, 08:00: Home has changed')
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
      [{ published: 3 }, { view: 'published', page: 3 }],
      [{}, { view: 'list' }],
    ] as const)
      expect(chosenRelease(new URL(releasesHref(to, base), base).search)).toEqual(at)
  })

  test('publishing one asks about scheduled changes as a workspace does', () => {
    expect(askedBy('/admin/crombolo/api/releases/r1/publish')).toEqual({
      workspace: 'r1',
      release: true,
    })
    expect(askedBy('/admin/crombolo/api/workspaces/w1/publish')).toEqual({ workspace: 'w1' })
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

describe('what is coming up (story 791)', () => {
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
  const about = (one: object) => comingAbout(one, SYDNEY, NOW)

  test('is under a heading for each day where its reader is', () => {
    const at = (iso: string) => ({ goLive: { at: iso, by, reason: null } })
    const rows = [
      workspace('not-published', at('2027-01-01T22:00:00.000Z')),
      row('cannot-publish'),
      row('scheduled', at('2027-01-03T12:30:00.000Z')),
      row('scheduled', at('2027-01-03T13:30:00.000Z')),
      row('scheduled', at('2028-01-03T13:30:00.000Z')),
      row('waiting'),
      row('ready'),
    ]
    const shown = (zone: string) =>
      comingGroups(rows, zone, NOW).map((g) => [g.title, g.rows.length])
    // Half past midnight on Monday in Sydney is still Sunday in London.
    expect(shown(SYDNEY)).toEqual([
      ['Needs attention', 2],
      ['Sunday 3 January', 1],
      ['Monday 4 January', 1],
      ['Tuesday 4 January 2028', 1],
      ['Not scheduled', 2],
    ])
    expect(shown('Europe/London')).toEqual([
      ['Needs attention', 2],
      ['Sunday 3 January', 2],
      ['Monday 3 January 2028', 1],
      ['Not scheduled', 2],
    ])
    expect(comingGroups([], SYDNEY, NOW)).toEqual([])
  })

  test('says when, and what is in it', () => {
    expect(about(row('scheduled'))).toBe('08:00 · Spring sale, Footer links · 11 changes')
    expect(about(workspace('scheduled'))).toBe('08:00 · Workspace · 4 changes')
    const hidden = workspace('scheduled', { key: undefined, name: undefined, owner: 'Sam Okafor' })
    expect(memberName(hidden)).toBe('Sam Okafor’s workspace')
    expect(about(hidden)).toBe('08:00 · 4 changes')
  })

  test('says why one is not published, and what one not scheduled waits for', () => {
    const goLive = { at: AT, by, reason: 'Main has changed Opening hours since' }
    expect(about(workspace('not-published', { changes: 1, goLive }))).toBe(
      'Workspace · 1 change · not published Monday 4 January, 08:00: Main has changed Opening hours since',
    )
    expect(about(workspace('cannot-publish'))).toBe(
      'Workspace · 4 changes · can’t be published Monday 4 January, 08:00',
    )
    expect(about(row('waiting', { waiting: 1 }))).toBe(
      'Spring sale, Footer links · waiting for 1 workspace',
    )
    expect(about(row('ready'))).toBe('Spring sale, Footer links · 11 changes')
    expect(about(row('empty', { workspaces: [], changes: 0 }))).toBe('No workspaces')
    expect(
      [row('waiting', { waiting: 1 }), row('conflict', { conflicts: 2 }), row('ready')].map(
        (one) => comingTag(one)?.says,
      ),
    ).toEqual(['Waiting', '2 conflicts', 'Ready'])
  })

  test('offers what may be done where it stands, to whoever may', () => {
    const labels = (one: object) => comingActions(one).map((a) => a.label)
    expect(labels(row('scheduled'))).toEqual(['Change time', 'Unschedule'])
    expect(labels(workspace('cannot-publish'))).toEqual(['Change time', 'Unschedule'])
    expect(labels(workspace('not-published'))).toEqual(['Publish', 'Change time'])
    expect(labels(row('ready'))).toEqual(['Publish', 'Schedule'])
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
