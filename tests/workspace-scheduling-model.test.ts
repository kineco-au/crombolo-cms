/**
 * Story 1116: *Scheduling*, where a workspace or a release is published or given a time: what
 * publishing does, how it stands, what the button reads and what may be done about it.
 */
import { describe, expect, test } from 'bun:test'
import {
  formButton,
  passedOverWords,
  publishingDoes,
  resolvedAfter,
  SCHEDULING_WORDS,
  schedulingButtons,
  schedulingLines,
  schedulingState,
  settlesConflicts,
  takesDownAgain,
  untilWrong,
} from '../packages/backoffice-host/plugin/workspace-scheduling-model.js'

const SYDNEY = 'Australia/Sydney'
const NOW = Date.parse('2026-12-31T00:00:00.000Z')
/** Monday 4 January 2027, 08:00 in Sydney. */
const AT = '2027-01-03T21:00:00.000Z'
const by = { key: 'p', name: 'Priya Nair' }
const goLive = (state: string, reason: string | null = null, more: object = {}) => ({
  at: AT,
  by,
  state,
  reason,
  mayUnschedule: true,
  ...more,
})

const all = { cultures: null }
const page = (name: string, goes: object, more = {}) => ({
  name,
  kind: 'document',
  publish: null,
  unpublish: null,
  stays: null,
  scheduled: null,
  ...goes,
  ...more,
})

describe('what publishing does (story 1116)', () => {
  const does = (pages: object[], pending: object[] = [], files: object[] = []) =>
    publishingDoes({ pages, pending }, files as never)

  test('counts what goes live and what comes down', () => {
    const up = page('Home', { publish: all })
    const down = page('About us', { unpublish: all })
    expect(does([up])).toEqual({ part: 'Publish', does: '1 page goes live', also: [] })
    expect(does([up, up, up, down])).toEqual({
      part: 'Publish',
      does: '3 pages go live, 1 comes down',
      also: ['About us comes down'],
    })
    expect(does([up, down, down]).does).toBe('1 page goes live, 2 come down')
  })

  test('one that only takes pages down is an unpublish', () => {
    const down = page('About us', { unpublish: all })
    expect(does([down])).toEqual({
      part: 'Unpublish',
      does: '1 page comes down',
      also: ['About us comes down'],
    })
    expect(does([down, page('Hours', { unpublish: all }, { kind: 'element' })]).does).toBe(
      '1 page, 1 Library item come down',
    )
    expect(does([down], [{ kind: 'move' }]).part).toBe('Publish')
    expect(does([down], [], [{ path: 'app.css' }]).part).toBe('Publish')
    expect(does([down, page('Prices', {})]).part).toBe('Publish')
    // Up in one language and down in another.
    expect(does([page('Prices', { publish: all, unpublish: all })]).part).toBe('Publish')
  })

  test('says everything else it does', () => {
    const pages = [
      page('Home', { publish: all }),
      page('Hours', { publish: all }, { kind: 'element' }),
      page('Old menu', { stays: all }),
      page('Banner', {}, { kind: 'media', image: true }),
      page('Prices', { publish: { cultures: ['en-US'] }, unpublish: { cultures: ['da-DK'] } }),
    ]
    const files = [{ path: 'components/content-types/offer.type.ts' }]
    expect(does(pages, [{ kind: 'move' }, { kind: 'trash' }], files)).toEqual({
      part: 'Publish',
      does: '2 pages, 1 Library item go live, 1 comes down',
      also: [
        'Prices (da-DK) comes down',
        'Old menu stays down',
        '1 image, 1 content type, 1 moved, 1 deleted',
      ],
    })
    expect(does([], [], files)).toEqual({ part: 'Publish', does: '1 content type', also: [] })
    expect(does([])).toEqual({ part: 'Publish', does: '', also: [] })
  })
})

describe('the button (story 1116)', () => {
  test('reads what it does: now, at a time, or sent for approval', () => {
    const reads = (more: object) => formButton({ part: 'Publish', when: 'now', ...more })
    expect(reads({})).toBe('Publish')
    expect(reads({ part: 'Unpublish' })).toBe('Unpublish')
    expect(reads({ when: 'time' })).toBe('Schedule')
    expect(reads({ part: 'Unpublish', when: 'time' })).toBe('Schedule')
    for (const when of ['now', 'time', 'hold'])
      expect(reads({ when, covered: true, asked: [{ skipped: false }] })).toBe('Send for approval')
    // Not read yet, nobody has skipped anything.
    expect(reads({ covered: true, asked: [] })).toBe('Send for approval')
    // Story 671: with every approval skipped it is published by its sender.
    expect(reads({ covered: true, asked: [{ skipped: true }] })).toBe('Publish')
    expect(reads({ covered: true, asked: [{ skipped: true }], when: 'time' })).toBe('Schedule')
    // Story 457: a change from another site is applied.
    expect(reads({ staged: true })).toBe('Apply')
  })
})

describe('where it stands (story 1116)', () => {
  const workspace = (more: object = {}) => ({ key: 'w', name: 'Spring', mayPublish: true, ...more })
  const release = (state: string, more: object = {}) => ({
    key: 'r',
    name: 'January',
    state,
    mayPublish: true,
    waiting: 0,
    conflicts: [],
    ...more,
  })

  test('a workspace: open, sent, held, with a time, or in a release', () => {
    expect(schedulingState({ workspace: workspace() })).toBe('open')
    expect(schedulingState({ workspace: workspace({ sent: true }) })).toBe('waiting')
    expect(schedulingState({ workspace: workspace({ sent: true, approvedAt: AT }) })).toBe('held')
    expect(schedulingState({ workspace: workspace({ goLive: goLive('scheduled') }) })).toBe(
      'scheduled',
    )
    const held = workspace({ release: { key: 'r', name: 'January' }, goLive: goLive('scheduled') })
    expect(schedulingState({ workspace: held })).toBe('in-release')
    expect(schedulingState({ published: { at: AT, wentLive: { at: AT, by } } })).toBe('published')
  })

  test('a release: only once it can be published, to whoever may', () => {
    expect(schedulingState({ release: release('ready') })).toBe('open')
    expect(schedulingState({ release: release('ready', { mayPublish: false }) })).toBe('none')
    for (const state of ['empty', 'waiting', 'conflict', 'published'])
      expect(schedulingState({ release: release(state) })).toBe('none')
    expect(schedulingState({ release: release('cannot-publish') })).toBe('cannot-publish')
  })

  const lines = (about: object, more: object = {}) =>
    schedulingLines(about as never, { now: NOW, timeZone: SYDNEY, ...more })

  test('says its time and who set it', () => {
    expect(lines({ workspace: workspace({ goLive: goLive('scheduled') }) })).toEqual({
      says: '4 Jan, 08:00',
      by,
    })
    const far = { ...goLive('scheduled'), at: '2090-01-01T21:00:00.000Z' }
    expect(lines({ workspace: workspace({ goLive: far }) }).says).toBe('2 Jan 2090, 08:00')
    expect(lines({ release: release('scheduled', { goLive: goLive('scheduled') }) }).says).toBe(
      '4 Jan, 08:00',
    )
  })

  test('says why it can’t be, or was not, published', () => {
    const main = 'Main has changed Prices since'
    expect(lines({ workspace: workspace({ goLive: goLive('cannot-publish', main) }) })).toEqual({
      says: 'Scheduled for 4 Jan, 08:00',
      by,
      warning: main,
    })
    const down = goLive('not-published', 'the site was down')
    expect(lines({ workspace: workspace({ goLive: down }) })).toEqual({
      says: 'Not published 4 Jan, 08:00',
      by,
      warning: 'The site was down',
    })
  })

  test('says whose time it was once they may no longer publish', () => {
    const gone = (reason: string) =>
      lines({ workspace: workspace({ goLive: goLive('cannot-publish', reason) }) }).warning
    expect(gone('Priya Nair can’t publish it')).toBe('Priya Nair can no longer publish this')
    expect(gone('Priya Nair can’t sign in')).toBe('Priya Nair can’t sign in')
    expect(gone('Priya Nair can’t publish News')).toBe('Priya Nair can’t publish News')
  })

  test('one published at its time says when, and when it was due if it was late', () => {
    const wentLive = { at: AT, by }
    const on = lines({ published: { at: '2027-01-03T21:01:00.000Z', wentLive } })
    expect(on).toEqual({ says: 'Published 4 Jan, 08:01', by })
    const late = lines({ published: { at: '2027-01-03T21:40:00.000Z', wentLive } })
    expect(late).toEqual({ says: 'Published 4 Jan, 08:40', due: 'Due 08:00', by })
    const midnight = lines({
      published: {
        at: '2027-01-03T13:10:00.000Z',
        wentLive: { at: '2027-01-03T12:50:00.000Z', by },
      },
    })
    expect(midnight.due).toBe('Due 3 Jan, 23:50')
  })

  test('sent for approval, it says when it goes live once approved, and who is asked', () => {
    const request = {
      state: 'waiting',
      publishAt: null as string | null,
      heldBy: null as object | null,
      workflows: [
        { workflow: { name: 'Editorial review' }, state: 'waiting' },
        { workflow: { name: 'Legal review' }, state: 'skipped' },
      ],
    }
    const sent = (more: object) =>
      lines({ workspace: workspace({ sent: true }) }, { request: { ...request, ...more } })
    expect(sent({})).toEqual({ says: 'Now, once approved', approval: 'Editorial review' })
    expect(sent({ publishAt: AT }).says).toBe('4 Jan, 08:00, once approved')
    expect(sent({ heldBy: by }).says).toBe('Hold once approved')
    const held = lines(
      { workspace: workspace({ sent: true, approvedAt: AT }) },
      {
        request: {
          ...request,
          state: 'approved',
          workflows: [{ ...request.workflows[0], state: 'approved' }],
        },
      },
    )
    expect(held).toEqual({ says: 'Held', approval: 'Editorial review', approved: true })
  })

  const labels = (about: object, more: object = {}) =>
    schedulingButtons(about as never, more as never).map((b) => b.label)

  test('what may be done about each', () => {
    const timed = (state: string, more: object = {}, reason: string | null = null) => ({
      workspace: workspace({ goLive: goLive(state, reason, more) }),
    })
    expect(labels(timed('scheduled'))).toEqual(['Change times', 'Unschedule'])
    expect(labels(timed('cannot-publish', { settle: true }))).toEqual([
      'Resolve',
      'Change times',
      'Unschedule',
    ])
    expect(labels(timed('not-published'))).toEqual(['Publish now', 'New time', 'Unschedule'])
    const theirs = { workspace: { ...timed('scheduled').workspace, mayPublish: false } }
    expect(labels(theirs)).toEqual(['Unschedule'])
    expect(labels({ workspace: workspace({ sent: true, approvedAt: AT }) })).toEqual([
      'Publish',
      'Schedule',
    ])
    expect(
      labels(
        { workspace: workspace({ sent: true }) },
        { request: { state: 'waiting', can: { withdraw: true } } },
      ),
    ).toEqual(['Withdraw'])
    expect(labels({ workspace: workspace({ sent: true }) })).toEqual([])
  })

  test('Make it mine, where whoever set the time can’t publish it, for somebody else who may', () => {
    const about = (reason: string, more: object = {}) => ({
      workspace: workspace({ goLive: goLive('cannot-publish', reason), ...more }),
    })
    for (const reason of [
      'Priya Nair can’t publish it',
      'Priya Nair can’t sign in',
      'Priya Nair may not change News',
    ])
      expect(labels(about(reason), { me: 'a' })).toEqual([
        'Make it mine',
        'Change times',
        'Unschedule',
      ])
    const reason = 'Priya Nair can’t publish it'
    expect(labels(about(reason), { me: 'p' })).not.toContain('Make it mine')
    expect(labels(about(reason, { mayPublish: false }), { me: 'a' })).toEqual(['Unschedule'])
    expect(labels(about('Main has changed Prices since'), { me: 'a' })).not.toContain(
      'Make it mine',
    )
  })

  test('a release has one time to change, and none while it can’t be published', () => {
    const time = goLive('scheduled')
    expect(labels({ release: release('scheduled', { goLive: time }) })).toEqual([
      'Change time',
      'Unschedule',
    ])
    const missed = (more: object = {}) =>
      labels({ release: release('not-published', { goLive: time, ...more }) })
    expect(missed()).toEqual(['Publish now', 'New time', 'Unschedule'])
    expect(missed({ waiting: 1 })).toEqual(['Unschedule'])
    expect(missed({ conflicts: [{}] })).toEqual(['Unschedule'])
  })

  test('its words', () => {
    expect(SCHEDULING_WORDS).toMatchObject({
      title: 'Scheduling',
      now: 'Now',
      atTime: 'At a time',
      hold: 'Hold once approved',
    })
  })
})

describe('a time to unpublish (story 1117)', () => {
  const UNTIL = '2027-02-28T07:00:00.000Z'
  const offer = page('Summer offer', { publish: all }, { key: 'o' })
  const up = (key: string, name: string, cultures: string[] | null = null) => ({
    key,
    name,
    cultures,
  })
  const again = (pages: object[], putUp: object[]) => takesDownAgain({ pages, putUp } as never)

  test('names the pages it puts up where they are not all it does', () => {
    const home = page('Home', { publish: all }, { key: 'h' })
    expect(again([home], [])).toBe('')
    expect(again([offer], [up('o', 'Summer offer')])).toBe('The same page')
    expect(again([offer, home], [up('o', 'Summer offer')])).toBe('Summer offer')
    const both = page('Offer', { publish: { cultures: ['en', 'da'] } }, { key: 'o' })
    expect(again([both, home], [up('o', 'Offer', ['da'])])).toBe('Offer (da)')
  })

  test('is after now and after the time to publish', () => {
    expect(untilWrong(null, undefined, NOW)).toBe('')
    expect(untilWrong(UNTIL, AT, NOW)).toBe('')
    expect(untilWrong('2026-12-01T00:00:00.000Z', undefined, NOW)).toBe(SCHEDULING_WORDS.untilPast)
    expect(untilWrong(AT, UNTIL, NOW)).toBe(SCHEDULING_WORDS.untilBefore)
  })

  test('makes the button Schedule, or leaves it to send', () => {
    const at = { part: 'Publish', when: 'now', until: true }
    expect(formButton(at)).toBe('Schedule')
    expect(formButton({ ...at, covered: true, asked: [{ skipped: false }] })).toBe(
      'Send for approval',
    )
  })

  test('is said beside when it is published, and once approved', () => {
    const lines = (workspace: object, request?: object) =>
      schedulingLines({ workspace: { until: UNTIL, ...workspace } }, {
        request,
        now: NOW,
        timeZone: SYDNEY,
      } as never)
    expect(lines({ goLive: goLive('scheduled') })).toMatchObject({
      says: '4 Jan, 08:00',
      until: '28 Feb, 18:00',
    })
    expect(lines({ sent: true }, { publishAt: AT })).toMatchObject({
      says: '4 Jan, 08:00, once approved',
      until: '28 Feb, 18:00, once approved',
    })
    expect(lines({ approvedAt: AT })).toMatchObject({ says: 'Held', until: '28 Feb, 18:00' })
  })

  test('says which pages were passed over', () => {
    expect(passedOverWords([])).toBe('')
    expect(passedOverWords(['Offer'])).toBe('Offer was passed over')
    expect(passedOverWords(['Offer', 'Terms'])).toBe('Offer, Terms were passed over')
  })
})

describe('who settles a conflict', () => {
  test.each([
    ['of a workspace: whoever sees it there', {}, true],
    ['of a change with no workspace: who may act on it', { changeOnly: true, member: true }, true],
    ['and nobody else', { changeOnly: true }, false],
    ['of one from another site: who may apply it', { staged: true, mayPublish: true }, true],
    ['or whose workflow covers it', { staged: true, changeOnly: true, covered: true }, true],
    ['and nobody else', { staged: true, member: true }, false],
  ] as const)('%s', (_, workspace, may) => {
    expect(settlesConflicts(workspace)).toBe(may)
  })
})

describe('why its conflicts wait (story 1333)', () => {
  const can = (withdraw: boolean) => ({ can: { withdraw } })
  const release = { key: 'r', name: 'May' }
  test.each([
    ['open', {}, undefined, ''],
    [
      'waiting, to its sender',
      { sent: true },
      can(true),
      'Waiting for approval. Withdraw it to resolve this.',
    ],
    ['waiting, to another', { sent: true }, can(false), 'Waiting for approval.'],
    ['waiting, before its request is read', { sent: true }, undefined, 'Waiting for approval.'],
    [
      'scheduled',
      { sent: true, goLive: goLive('scheduled') },
      undefined,
      'Scheduled. Unschedule it to resolve this.',
    ],
    [
      'scheduled, to one who may not take its time off',
      { sent: true, goLive: goLive('cannot-publish', null, { mayUnschedule: false }) },
      undefined,
      'Scheduled.',
    ],
    ['approved', { sent: true, approvedAt: AT }, undefined, "Approved, so it can't be changed."],
    ['requested', { sent: true, asks: {} }, undefined, "Requested, so it can't be changed."],
    [
      'a change in a release',
      { changeOnly: true, release },
      undefined,
      'It is in the release “May”: take it out first.',
    ],
    ['a workspace in a release', { release }, undefined, ''],
  ])('%s', (_, workspace, request, says) => {
    expect(resolvedAfter({ workspace } as never, request)).toBe(says)
  })
})
