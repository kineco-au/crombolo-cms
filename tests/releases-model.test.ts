/** Story 790: a release as the back office says it, in the words drawn for it. */
import { describe, expect, test } from 'bun:test'
import {
  conflictModel,
  memberAbout,
  memberName,
  memberTag,
  picksFor,
  plansTogether,
  releaseAbout,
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
  test('each state has its tag, and none for one with nothing in it', () => {
    expect(releaseTag(release('waiting', { waiting: 1 }))?.says).toBe('Waiting for 1 workspace')
    expect(releaseTag(release('waiting', { waiting: 2 }))?.says).toBe('Waiting for 2 workspaces')
    expect(releaseTag(release('conflict', { conflicts: [conflict] }))?.says).toBe('1 conflict')
    expect(releaseTag(release('ready'))?.says).toBe('Ready')
    expect(releaseTag(release('scheduled'))?.says).toBe('Scheduled')
    expect(releaseTag(release('empty', { workspaces: [] }))).toBeUndefined()
  })

  test('each workspace says whose it is, how much it changes, and where it stands', () => {
    expect(memberAbout(member('Spring sale', 9))).toBe('Priya Nair · 9 changes')
    expect(
      ['approved', 'waiting', 'needs-approval', 'no-approval'].map(
        (s) => memberTag(member('A', 1, s)).says,
      ),
    ).toEqual(['Approved', 'Waiting for Legal review', 'Needs approval', 'No approval needed'])
  })

  test('one the reader may not open is named by whose it is', () => {
    expect(memberName(member(undefined, 3))).toBe('Priya Nair’s workspace')
    expect(memberAbout(member(undefined, 3))).toBe('3 changes')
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
      by: 'Scheduled by Priya Nair',
      warnings: [],
    })
    const both = 'Spring sale and New pricing both change Home: Banner'
    expect(releaseLines(release('conflict', { says: [both] })).warnings).toEqual([both])
    expect(
      releaseLines(release('not-published', { goLive: goLive('Home has changed') }), SYDNEY).failed,
    ).toBe('Not published Monday 4 January 2027, 08:00: Home has changed')
  })

  test('the list says what each holds, and who published one', () => {
    expect(releaseAbout(release('ready'))).toBe('Spring sale, New pricing · 11 changes')
    expect(
      releaseAbout(
        release('published', { publishedAt: AT, publishedBy: { name: 'Priya Nair' } }),
        SYDNEY,
      ),
    ).toBe('Monday 4 January 2027, 08:00 · 2 workspaces · Priya Nair')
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
