/** Story 1138: what the back office says of a workspace asked to be published. */
import { describe, expect, test } from 'bun:test'
import { changeButtons } from '../packages/backoffice-host/plugin/change-page-model.js'
import { changeRow } from '../packages/backoffice-host/plugin/changes-list-model.js'
import {
  chosenIn,
  itemId,
  itemNamed,
  pillsFor,
  rowOf,
  stateTag,
} from '../packages/backoffice-host/plugin/inbox-model.js'
import { savedInPublish } from '../packages/backoffice-host/plugin/saved-in-model.js'
import {
  menuFor,
  mergeRows,
  workspaceRows,
} from '../packages/backoffice-host/plugin/workspace-client.js'
import {
  barLabel,
  besideName,
  offersUndo,
  readOnlyLine,
  requestLabel,
  requestState,
} from '../packages/backoffice-host/plugin/workspace-request-model.js'
import {
  decidesAsk,
  keptAsk,
  readsAsk,
  schedulingButtons,
  schedulingLines,
  schedulingState,
  withAsk,
} from '../packages/backoffice-host/plugin/workspace-scheduling-model.js'

const NOW = Date.parse('2027-01-04T01:00:00Z')
const at = { now: NOW, timeZone: 'UTC' }
const MAYA = { key: 'maya', name: 'Maya Chen' }
const asks = (more = {}) => ({
  by: MAYA,
  at: '2027-01-04T00:40:00Z',
  note: null,
  groups: ['Editors in chief', 'Web team'],
  publishAt: null,
  told: false,
  mayWithdraw: false,
  mayPublish: false,
  mayDecline: false,
  refusals: [],
  ...more,
})
const workspace = (more = {}) => ({
  key: 'offer',
  name: 'Offer',
  state: 'open',
  member: true,
  sent: true,
  requested: true,
  conflicts: 0,
  changes: 3,
  ...more,
})

describe('Scheduling, while it is requested', () => {
  test('says the times it was asked with, with nothing to press', () => {
    const mine = workspace({ asks: asks({ mayWithdraw: true }) })
    expect(schedulingState({ workspace: mine })).toBe('requested')
    expect(schedulingLines({ workspace: mine }, at)).toEqual({ says: 'Now', until: 'No time' })
    expect(schedulingButtons({ workspace: mine }, { me: 'maya' })).toEqual([])
    const timed = workspace({
      until: '2027-01-06T08:00:00Z',
      asks: asks({ publishAt: '2027-01-05T08:00:00Z' }),
    })
    expect(schedulingLines({ workspace: timed }, at)).toEqual({
      says: '5 Jan, 08:00',
      until: '6 Jan, 08:00',
    })
  })

  test('is a form for whoever was told and may publish it, and says who asks to anyone told', () => {
    const told = workspace({ member: false, asks: asks({ told: true, mayPublish: true }) })
    expect([decidesAsk(told), readsAsk(told)]).toEqual([true, true])
    const mayNot = workspace({ member: false, asks: asks({ told: true, refusals: ['No.'] }) })
    expect([decidesAsk(mayNot), readsAsk(mayNot)]).toEqual([false, true])
    const mine = workspace({ asks: asks({ mayWithdraw: true }) })
    expect([decidesAsk(mine), readsAsk(mine)]).toEqual([false, false])
    expect([decidesAsk(workspace({ asks: undefined })), readsAsk({})]).toEqual([false, false])
  })
})

describe('elsewhere in the back office', () => {
  test('it reads Requested in the lists, and can’t be published or worked in from them', () => {
    const one = workspace()
    expect(mergeRows([one])[0]?.status.label).toBe('Requested')
    expect(workspaceRows({ current: null, workspaces: [one] })[1]).toMatchObject({
      tag: { says: 'Requested' },
    })
    expect(requestState(one, undefined)).toBe('requested')
    expect(barLabel('Offer', 'requested')).toBe('Offer · Requested')
    expect(besideName({ view: one, changes: 3, state: 'requested' })).toEqual({
      count: '3 changes',
      main: undefined,
      others: [],
    })
    const actions = menuFor({ current: one, workspaces: [one], changes: 3, state: 'requested' })
    expect(actions.map((item) => item.action)).toEqual(['main', 'enter', 'changes', 'address'])
    expect(readOnlyLine({ sent: true, requested: true })).toBe("Requested, so it can't be changed.")
  })

  test('the button beside the name says Request to publish to whoever may only ask', () => {
    const view = { key: 'offer', member: true, mayPublish: true, mayAsk: true }
    const request = { action: 'publish', label: 'Request to publish', enabled: true, menu: [] }
    expect(besideName({ view, changes: 3, state: 'open' }).main).toEqual(request)
    expect(besideName({ view, changes: 3, state: 'sent-back' }).main).toEqual(request)
    expect(besideName({ view, changes: 0, state: 'open' }).main).toBeUndefined()
    const may = { ...view, mayAsk: false }
    expect(besideName({ view: may, changes: 3, state: 'open' }).main?.label).toBe('Publish')
  })

  test('so do the switch’s menu, Main’s list and what is said after a save', () => {
    const view = { key: 'offer', name: 'Offer', state: 'open', member: true, mayPublish: true }
    const inMenu = (more: object) =>
      menuFor({ current: view, workspaces: [{ ...view, ...more }], changes: 3 }).find(
        (item) => item.action === 'publish',
      )?.label
    expect(inMenu({})).toBe('Publish (3)')
    expect(inMenu({ mayAsk: true })).toBe('Request to publish (3)')
    const inList = (more: object) => mergeRows([{ ...view, ...more }])[0]
    expect(inList({})).toMatchObject({
      label: 'Publish',
      merge: { enabled: true, why: 'Publish Offer' },
    })
    expect(inList({ mayAsk: true })).toMatchObject({
      label: 'Request to publish',
      merge: { enabled: true, why: 'Request to publish Offer' },
    })
    expect([
      savedInPublish(undefined),
      savedInPublish({ mayAsk: true }),
      savedInPublish({ covered: true }),
      savedInPublish({ covered: true, goLive: { state: 'not-published' } }),
    ]).toEqual([
      { label: 'Publish…', view: 'publish' },
      { label: 'Request to publish…', view: 'publish' },
      { label: 'Send for approval', view: 'send' },
      { label: 'Publish…', view: 'publish' },
    ])
  })

  test('Undo change is offered only while the workspace can be changed (story 1218)', () => {
    const change = { key: 'p1' }
    const open = { member: true, sent: false, requested: false }
    expect(offersUndo(open, change)).toBe(true)
    expect(offersUndo({ ...open, sent: true }, change)).toBe(false)
    expect(offersUndo({ ...open, sent: true, requested: true }, change)).toBe(false)
    expect(offersUndo({ ...open, member: false }, change)).toBe(false)
    expect(offersUndo(open, {})).toBe(false)
  })

  test('one that only takes pages down is a request to unpublish', () => {
    expect(requestLabel('Publish')).toBe('Request to publish')
    expect(requestLabel('Unpublish')).toBe('Request to unpublish')
  })

  test('a change says so in the list, and its page has none of its buttons', () => {
    const change = { id: '1', stands: 'requested', name: 'Offer', changeOnly: true }
    expect(changeRow(change).tag?.says).toBe('Requested')
    expect(changeButtons(change, workspace({ asks: asks() }))).toEqual([])
  })
})

describe('in the Inbox', () => {
  const item = {
    kind: 'request',
    key: 'r1',
    state: 'waiting',
    workspace: { key: 'offer', name: 'Offer' },
    by: MAYA,
    does: '2 pages edited, 1 new',
    note: null,
    at: '2027-01-04T00:40:00Z',
  }

  test('a request says who asks and what it does', () => {
    expect(rowOf(item)).toEqual({ title: 'Offer', says: '2 pages edited, 1 new', who: MAYA })
    expect(stateTag(item)).toEqual(['warning', 'Waiting'])
    expect(itemNamed(itemId(item))).toEqual({ kind: 'request', key: 'r1' })
  })

  test('its answer says what became of it', () => {
    const answer = (outcome: string, more = {}) =>
      rowOf({ ...item, state: 'unread', outcome, does: undefined, ...more }).says
    expect(answer('published')).toBe('was published')
    expect(answer('sent-back')).toBe('was sent back')
    expect(answer('scheduled', { goLiveAt: '2027-01-05T08:00:00' })).toStartWith(
      'is scheduled for 5 Jan 2027, 08:00',
    )
    expect(stateTag({ ...item, state: 'unread', outcome: 'published' })).toEqual([
      'warning',
      'Unread',
    ])
  })

  test('has a pill where there are any, and an address', () => {
    expect(pillsFor('here', { comment: 1, request: 2 }).map((pill) => pill.label)).toEqual([
      'All',
      'Comments',
      'Requests to publish',
    ])
    expect(chosenIn('/section/inbox/view/items', '?kind=request').kind).toBe('request')
  })
})

test('the list says it is requested, and only the workspace alone has who asked and who may', () => {
  const listed = { key: 'offer', name: 'Offer', requested: false }
  expect(withAsk(listed, { key: 'offer', mayAsk: true })).toEqual({ ...listed, mayAsk: true })
  const requested = { ...listed, requested: true }
  expect(withAsk(requested, { key: 'offer', asks: asks() }).asks.by).toEqual(MAYA)
  // Read before it was withdrawn, or of another, it says nothing.
  expect(withAsk(listed, { key: 'offer', asks: asks() }).asks).toBeUndefined()
  expect(withAsk(listed, { key: 'other', mayAsk: true })).toBe(listed)
  expect(withAsk(undefined, undefined)).toBeUndefined()
})

test('a page drawn again gives Scheduling the same workspace, until what was read of it changes', () => {
  const view = keptAsk()
  const listed = { key: 'offer', name: 'Offer', requested: false }
  const first = view(listed, { key: 'offer', mayAsk: false })
  expect(first).toEqual({ ...listed, mayAsk: false })
  expect(view(listed, { key: 'offer', mayAsk: false, sent: true })).toBe(first)
  const asked = view(listed, { key: 'offer', mayAsk: true })
  expect(asked.mayAsk).toBe(true)
  expect(view({ ...listed }, { key: 'offer', mayAsk: true })).not.toBe(asked)
  expect(view(undefined, undefined)).toBeUndefined()
})

test('a page drawn first where nothing is listed, as at Main, gives Scheduling nothing and throws nothing', () => {
  const view = keptAsk()
  expect(view(undefined, undefined)).toBeUndefined()
  expect(view(undefined, { key: 'offer', mayAsk: true })).toBeUndefined()
  const listed = { key: 'offer', name: 'Offer', requested: false }
  expect(view(listed, { key: 'offer', mayAsk: true })).toEqual({ ...listed, mayAsk: true })
})
