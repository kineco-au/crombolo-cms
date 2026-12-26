/** Story 788: a workspace's time, as the back office says it, in the words drawn for it. */
import { describe, expect, test } from 'bun:test'
import {
  chosenIn,
  itemNamed,
  pillsFor,
  rowOf,
  stateTag,
} from '../packages/backoffice-host/plugin/inbox-model.js'
import {
  menuFor,
  mergeRows,
  workspaceRows,
} from '../packages/backoffice-host/plugin/workspace-client.js'
import {
  GO_LIVE_WORDS,
  goLiveButtons,
  goLiveModel,
  goLiveTag,
  inputsOf,
  pickedTime,
  publishedModel,
  toldWords,
  zoneWords,
} from '../packages/backoffice-host/plugin/workspace-go-live-model.js'
import {
  barLabel,
  readOnlyLine,
  requestState,
} from '../packages/backoffice-host/plugin/workspace-request-model.js'

const SYDNEY = 'Australia/Sydney'
/** Monday 4 January 2027, 08:00 in Sydney. */
const AT = '2027-01-03T21:00:00.000Z'
const goLive = (state: string, reason: string | null = null) => ({
  at: AT,
  by: { key: 's', name: 'Sam Okafor' },
  state,
  reason,
  mayUnschedule: true,
})
const MAIN = 'Main has changed Prices since'

describe('a workspace with a time (story 788)', () => {
  test('its screen: when, by whom, what is in its way, and that it was not published', () => {
    expect(goLiveModel(goLive('scheduled'), 10, SYDNEY)).toEqual({
      line: 'Goes live Monday 4 January 2027, 08:00',
      warning: '',
      failed: '',
      by: { key: 's', name: 'Sam Okafor' },
      changes: '10 changes',
    })
    expect(goLiveModel(goLive('cannot-publish', MAIN), 1, SYDNEY)).toMatchObject({
      line: 'Goes live Monday 4 January 2027, 08:00',
      warning: 'Can’t be published: Main has changed Prices since',
      changes: '1 change',
    })
    expect(goLiveModel(goLive('not-published', 'the site was down'), 10, SYDNEY)).toMatchObject({
      line: '',
      failed: 'Not published Monday 4 January 2027, 08:00: the site was down',
    })
    expect(
      ['scheduled', 'cannot-publish', 'not-published'].map((s) => goLiveTag(goLive(s))?.says),
    ).toEqual(['Scheduled', 'Can’t be published', 'Not published'])
  })

  test('its buttons follow what the reader may do; Publish only once its time went by', () => {
    const labels = (view: object) => goLiveButtons(view).map((b) => b.label)
    const failed = goLive('not-published', MAIN)
    expect(labels({ mayPublish: true, goLive: goLive('scheduled') })).toEqual([
      'Change time',
      'Unschedule',
    ])
    expect(labels({ mayPublish: true, goLive: failed })).toEqual([
      'Publish',
      'Change time',
      'Unschedule',
    ])
    // An administrator not in it; someone who only works in it; one with no time.
    expect(labels({ mayPublish: false, goLive: failed })).toEqual(['Unschedule'])
    expect(labels({ mayPublish: false, goLive: { ...failed, mayUnschedule: false } })).toEqual([])
    expect(labels({ mayPublish: true })).toEqual([])
  })

  test('the time picked is the person’s own, and its zone is named', () => {
    const picked = pickedTime({ date: '2027-01-04', time: '08:00' })
    expect(inputsOf(picked as string)).toEqual({ date: '2027-01-04', time: '08:00' })
    expect(pickedTime({ date: '2027-01-04', time: '' })).toBeUndefined()
    expect(pickedTime({ date: '', time: '08:00' })).toBeUndefined()
    expect(zoneWords(SYDNEY)).toBe('Sydney time')
    expect(zoneWords('America/New_York')).toBe('New York time')
    expect(zoneWords('Etc/UTC')).toBe('UTC')
  })

  test('the lists show its time, its changes and how it stands', () => {
    const view = {
      key: 'a',
      name: 'Spring sale',
      state: 'open',
      member: true,
      mayPublish: true,
      sent: true,
      changes: 10,
      conflicts: 1,
      goLive: goLive('scheduled'),
    }
    const [, row] = workspaceRows({ current: null, workspaces: [view] } as never) as Array<{
      about?: string
      tag?: unknown
    }>
    expect(row?.about).toMatch(/^\d+ Jan 2027, \d\d:\d\d · 10 changes$/)
    expect(row?.tag).toBeUndefined()
    const grid = (w: object) => {
      const [one] = mergeRows([w] as never) as Array<{
        status: { label: string }
        merge: { enabled: boolean }
      }>
      return [one?.status.label, one?.merge.enabled]
    }
    expect(grid(view)).toEqual(['Scheduled', false])
    expect(grid({ ...view, goLive: goLive('not-published', MAIN) })).toEqual([
      'Not published',
      true,
    ])
  })

  test('the bar, its menu and an item in it', () => {
    const view = { key: 'a', name: 'Sale', state: 'open', member: true, mayPublish: true }
    const timed = { ...view, sent: true, goLive: goLive('cannot-publish', MAIN) }
    expect(requestState(timed, { request: { state: 'approved' } })).toBe('cannot-publish')
    expect(barLabel('Sale', 'cannot-publish')).toBe('Sale · Can’t be published')
    const actions = (w: object) =>
      menuFor({ current: w, workspaces: [w], changes: 2, state: 'scheduled' } as never).map(
        (i: { action: string }) => i.action,
      )
    expect(actions(timed)).not.toContain('publish')
    expect(actions(timed)).not.toContain('request')
    expect(actions({ ...timed, approvedAt: AT })).toContain('request')
    expect(readOnlyLine({ scheduled: true, approved: true })).toBe(
      'Scheduled, so it can’t be changed.',
    )
    expect(GO_LIVE_WORDS.past).toBe('Pick a time in the future.')
  })

  test('its history says when it was published, and for when by whom', () => {
    expect(
      publishedModel(
        { at: AT, by: { key: 's', name: 'Sam Okafor' } },
        '2027-01-03T21:20:00.000Z',
        SYDNEY,
      ),
    ).toEqual({
      published: 'published Monday 4 January 2027, 08:20',
      scheduled: 'Scheduled for 08:00 by',
      by: { key: 's', name: 'Sam Okafor' },
    })
  })

  test('told in the Inbox', () => {
    const told = {
      kind: 'cannot-publish',
      key: '7',
      workspace: { key: 'w', name: 'Spring sale' },
      goLiveAt: AT,
      reason: MAIN,
      state: 'unread',
      at: '2027-01-01T00:00:00.000Z',
    }
    expect(toldWords(told, SYDNEY)).toBe(
      'can’t be published Monday 08:00: Main has changed Prices since',
    )
    expect(toldWords({ ...told, at: '2026-12-01T00:00:00.000Z' }, SYDNEY)).toBe(
      'can’t be published Monday 4 January 2027, 08:00: Main has changed Prices since',
    )
    expect(toldWords({ ...told, kind: 'not-published' }, SYDNEY)).toBe(
      'was not published at 08:00: Main has changed Prices since',
    )
    expect(rowOf(told)).toMatchObject({ title: 'Spring sale', who: undefined })
    expect(stateTag(told)).toEqual(['warning', 'Unread'])
    expect(itemNamed('not-published:7')).toEqual({ kind: 'not-published', key: '7' })
    expect(chosenIn('/crombolo/section/inbox/view/items', '?kind=not-published').kind).toBe(
      'not-published',
    )
    expect(
      pillsFor('here', { approval: 1, 'cannot-publish': 1 } as never).map((p) => p.label),
    ).toEqual(['All', 'Approvals', 'Can’t be published'])
  })
})
