/** Story 787: an approved workspace waiting to be merged, as the back office says it. */
import { describe, expect, test } from 'bun:test'
import { STATE_WORDS } from '../packages/backoffice-host/plugin/handover-prompt-model.js'
import {
  chosenIn,
  itemNamed,
  pillsFor,
  rowOf,
  stateTag,
} from '../packages/backoffice-host/plugin/inbox-model.js'
import {
  inFilter,
  mayOpen,
  stageWords,
  stateWords,
} from '../packages/backoffice-host/plugin/workflow-workspaces-model.js'
import {
  menuFor,
  mergeRows,
  workspaceRows,
} from '../packages/backoffice-host/plugin/workspace-client.js'
import {
  approvedButtons,
  approvedModel,
  barLabel,
  readOnlyLine,
  requestModel,
  requestState,
  sendBody,
} from '../packages/backoffice-host/plugin/workspace-request-model.js'
import { reviewModel } from '../packages/backoffice-host/plugin/workspace-review-model.js'

const now = new Date('2027-01-05T16:00:00.000Z')
const request = {
  key: 'r',
  state: 'approved',
  sentBy: { key: 'p', name: 'Priya Nair' },
  sentAt: '2027-01-05T14:01:00.000Z',
  publishAt: null,
  heldBy: { key: 'l', name: 'Lena Fischer' },
  approvedAt: '2027-01-05T15:40:00.000Z',
  passedAt: null,
  changedInMain: [],
  workflows: [
    { workflow: { name: 'Editorial review' }, state: 'approved', history: [] },
    { workflow: { name: 'Legal review' }, state: 'approved', history: [] },
    { workflow: { name: 'Brand' }, state: 'skipped', history: [] },
  ],
  can: { publish: true, reopen: true, withdraw: true },
}

describe('story 787: an approved workspace, in its bar and on its screen', () => {
  test('says who approved it and when, and who holds it', () => {
    expect(approvedModel(request, 9, now, 'UTC')).toEqual({
      approved: 'Approved by Editorial review and Legal review, today 15:40',
      held: { ...request.heldBy, changes: '9 changes' },
      warnings: [],
    })
    expect(
      approvedModel({ ...request, approvedAt: '2027-01-02T09:00:00.000Z' }, 1, now, 'UTC'),
    ).toMatchObject({
      approved: 'Approved by Editorial review and Legal review, 2 Jan',
      held: { ...request.heldBy, changes: '1 change' },
    })
    expect(requestModel(request, now, 'UTC').heading).toBe('Approved')
  })

  test('says what Main changed since, and the time that passed', () => {
    expect(
      approvedModel(
        {
          ...request,
          heldBy: null,
          changedInMain: ['Prices', 'Opening hours'],
          passedAt: '2027-01-04T08:00:00.000Z',
        },
        9,
        now,
        'UTC',
      ),
    ).toMatchObject({
      held: undefined,
      warnings: [
        'Main has changed since: Prices, Opening hours',
        'Its time has passed: 4 Jan 2027, 08:00',
      ],
    })
  })

  test('its bar says Approved, with Publish and Change it for who may', () => {
    expect(requestState({ sent: true }, { request })).toBe('approved')
    expect(requestState({ sent: true, approvedAt: request.approvedAt }, undefined)).toBe('approved')
    expect(barLabel('Spring sale', 'approved')).toBe('Spring sale · Approved')
    expect(approvedButtons(request).map((b) => b.label)).toEqual(['Publish', 'Change it'])
    expect(approvedButtons({ can: { reopen: true } }).map((b) => b.label)).toEqual(['Change it'])
    expect(approvedButtons(undefined)).toEqual([])
    const actions = menuFor({
      current: { key: 'a', name: 'Sale' },
      workspaces: [{ key: 'a', name: 'Sale', state: 'open', member: true, mayPublish: true }],
      changes: 2,
      state: 'approved',
    } as never).map((i: { action: string }) => i.action)
    expect(actions).toContain('request')
    expect(actions).not.toContain('merge')
    expect(actions).not.toContain('send')
    expect(readOnlyLine({ approved: true })).toBe("Approved, so it can't be changed.")
    expect(readOnlyLine({ approved: false })).toBe("Waiting for approval, so it can't be changed.")
  })

  test('sent with Hold once approved, it asks for that and no time', () => {
    expect(sendBody({ when: 'hold', at: '2027-01-04T08:00' })).toMatchObject({
      at: null,
      hold: true,
    })
    expect(sendBody({ when: 'approved' })).not.toHaveProperty('hold')
  })

  test('the lists tag it, with whose it is and how much it changes', () => {
    const at = { state: 'open', member: true, conflicts: 0, staged: false, sent: true }
    const workspaces = [
      {
        ...at,
        key: 'a',
        name: 'Spring sale',
        ownerKey: 'p',
        owner: 'Priya Nair',
        changes: 9,
        approvedAt: 'x',
      },
      {
        ...at,
        key: 'b',
        name: 'Footer links',
        ownerKey: 't',
        owner: 'Tomás Ruiz',
        changes: 1,
        approvedAt: null,
      },
    ]
    const rows = workspaceRows({ current: null, workspaces } as never) as Array<{
      about?: string
      who?: { key: string; name: string }
      tag?: { says: string }
    }>
    expect(rows.slice(1).map((r) => [r.who, r.about, r.tag?.says])).toEqual([
      [{ key: 'p', name: 'Priya Nair' }, '9 changes', 'Approved'],
      [{ key: 't', name: 'Tomás Ruiz' }, '1 change', 'Waiting for approval'],
    ])
    const grid = mergeRows([
      { ...workspaces[0], conflicts: 2, mayPublish: true },
      { ...workspaces[1], mayPublish: false },
    ]) as Array<{ status: { label: string }; merge: { enabled: boolean }; ready?: boolean }>
    expect(grid.map((r) => [r.status.label, r.merge.enabled, r.ready === true])).toEqual([
      ['Approved', true, true],
      ['Waiting for approval', false, false],
    ])
  })
})

describe('story 787: holding it, and being told, in the Inbox', () => {
  const full = {
    ...request,
    state: 'waiting',
    heldBy: null as { name: string } | null,
    workspace: { key: 'w', name: 'Spring sale' },
    workflows: [
      {
        key: 'p',
        workflow: { alias: 'legal', name: 'Legal review' },
        state: 'waiting',
        history: [],
        can: { approve: ['legal'], sendBack: ['legal'] },
      },
    ],
    groups: [
      { key: 'p', workflow: { alias: 'legal', name: 'Legal review' }, mine: true, items: [] },
    ],
  }
  test('an approver may hold it, and one already held says by whom', () => {
    expect(reviewModel(full, now, 'UTC')).toMatchObject({ mayHold: true, held: '' })
    expect(
      reviewModel({ ...full, heldBy: { key: 'l', name: 'Lena Fischer' } }, now, 'UTC'),
    ).toMatchObject({
      mayHold: false,
      held: 'Held once approved, by Lena Fischer',
    })
    expect(reviewModel({ ...full, state: 'approved' }, now, 'UTC')).toMatchObject({
      mayHold: false,
      mayApprove: false,
    })
  })

  test('its sender and holder are told it is ready', () => {
    const item = {
      kind: 'ready',
      key: '7',
      workspace: { key: 'w', name: 'Spring sale' },
      state: 'unread',
    }
    expect(rowOf(item)).toEqual({
      title: 'Spring sale',
      says: 'is approved and ready to publish',
      who: undefined,
    })
    expect(stateTag(item)).toEqual(['warning', 'Unread'])
    expect(stateTag({ kind: 'workspace', state: 'approved' })).toEqual(['positive', 'Approved'])
    expect(itemNamed('ready:7')).toEqual({ kind: 'ready', key: '7' })
    expect(pillsFor('here', { approval: 1, ready: 1 }).map((p) => p.label)).toEqual([
      'All',
      'Approvals',
      'Approved',
    ])
    expect(chosenIn('/crombolo/section/inbox/view/items', '?kind=ready').kind).toBe('ready')
  })

  test('a workflow’s progress and the new-owner prompt know it', () => {
    const row = { key: 'w', name: 'Spring sale', state: 'approved', stages: [] }
    expect([stageWords(row), stateWords(row), mayOpen(row)]).toEqual(['Approved', 'Approved', true])
    expect(inFilter([row], 'approved')).toHaveLength(1)
    expect(STATE_WORDS.approved).toBe('Approved')
  })
})
