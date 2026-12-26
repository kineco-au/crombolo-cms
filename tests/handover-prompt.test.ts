/**
 * Story 682: the back office's prompt for a save that would strand someone's open
 * workspaces. The refusal lists them; a new owner found among those who could take them is
 * asked for each owner, and the save sent again naming them; Cancel leaves the refusal, so
 * nothing is saved. And the Inbox's notice of a workspace handed to the reader.
 */
import { describe, expect, test } from 'bun:test'
import {
  changesRights,
  HANDOVER_WORDS,
  handoverPrompt,
  newOwnerHeader,
  ownersOf,
  peopleFound,
  rowsOf,
} from '../packages/backoffice-host/plugin/handover-prompt-model.js'
import {
  itemNamed,
  pillsFor,
  rowOf,
  stateTag,
} from '../packages/backoffice-host/plugin/inbox-model.js'

const API = 'http://site.test/admin/management/api/v1'

const priya = {
  owner: { key: 'p1', name: 'Priya Nair' },
  workspaces: [
    { key: 'w1', name: 'Spring campaign', state: 'waiting' },
    { key: 'w2', name: 'Menu photos', state: 'open' },
    { key: 'w3', name: 'Gift cards', state: 'sent-back' },
  ],
  candidates: [
    { key: 'j', name: 'Jonas Berg', email: 'jonas@example.com' },
    { key: 'a', name: 'Ama Owusu', email: 'ama@example.com' },
  ],
}
const tom = { ...priya, owner: { key: 't1', name: 'Tom Reyes' } }

const refusal = (owners: unknown[]) =>
  new Response(JSON.stringify({ status: 409, operationStatus: 'NeedsNewOwner', owners }), {
    status: 409,
    headers: { 'content-type': 'application/problem+json' },
  })

describe('the new-owner prompt (story 682)', () => {
  test('has the board’s words', () => {
    expect(HANDOVER_WORDS.title('Priya Nair')).toBe("Priya Nair's workspaces need a new owner")
    expect(HANDOVER_WORDS).toMatchObject({
      newOwner: 'New owner',
      search: 'Search people',
      reassign: 'Reassign workspaces',
      cancel: 'Cancel',
    })
    expect(rowsOf(priya)).toEqual([
      { name: 'Spring campaign', state: 'Waiting for approval' },
      { name: 'Menu photos', state: 'Open' },
      { name: 'Gift cards', state: 'Sent back' },
    ])
  })

  test('watches only the saves that may take rights away', () => {
    const watched = [
      ['PUT', '/user/abc'],
      ['POST', '/user/disable'],
      ['POST', '/user/set-user-groups'],
      ['PUT', '/user-group/abc'],
      ['DELETE', '/user-group/abc'],
      ['DELETE', '/user-group'],
      ['DELETE', '/user-group/abc/users'],
    ]
    for (const [method, path] of watched)
      expect(changesRights(new Request(`${API}${path}`, { method, body: '{}' })), path).toBe(true)
    const not = [
      ['POST', '/user'],
      ['POST', '/user/invite'],
      ['POST', '/user-group'],
      ['POST', '/user-group/abc/users'],
      ['PUT', '/document/abc'],
      ['GET', '/user/abc'],
    ]
    for (const [method, path] of not)
      expect(
        changesRights(
          new Request(`${API}${path}`, method === 'GET' ? { method } : { method, body: '{}' }),
        ),
        path,
      ).toBe(false)
    const named = new Request(`${API}/user/abc`, {
      method: 'PUT',
      body: '{}',
      headers: { 'Crombolo-New-Owner': 'j' },
    })
    expect(changesRights(named)).toBe(false)
  })

  test('reads the refusal, and finds people by what is typed', () => {
    expect(ownersOf(409, { operationStatus: 'NeedsNewOwner', owners: [priya] })).toEqual([priya])
    expect(ownersOf(409, { operationStatus: 'Covered' })).toBeUndefined()
    expect(ownersOf(400, { operationStatus: 'NeedsNewOwner', owners: [priya] })).toBeUndefined()
    expect(peopleFound(priya.candidates, '')).toEqual([])
    expect(peopleFound(priya.candidates, 'jo').map((p: { key: string }) => p.key)).toEqual(['j'])
    expect(peopleFound(priya.candidates, 'AMA@').map((p: { key: string }) => p.key)).toEqual(['a'])
    expect(
      newOwnerHeader(
        new Map([
          ['p1', 'j'],
          ['t1', 'a'],
        ]),
      ),
    ).toBe('p1=j,t1=a')
  })

  test('asks for each owner and sends the save again naming them', async () => {
    const asked: string[] = []
    const sent: Request[] = []
    const prompt = handoverPrompt({
      ask: async (stranded: { owner: { name: string } }) => {
        asked.push(stranded.owner.name)
        return stranded.owner.name === 'Priya Nair' ? 'j' : 'a'
      },
      send: async (request: Request) => {
        sent.push(request)
        return new Response(null, { status: 200 })
      },
    })
    const save = prompt.onRequest(
      new Request(`${API}/user-group/abc`, { method: 'PUT', body: '{"a":1}' }),
    )
    const answer = await prompt.onResponse(refusal([priya, tom]), save)
    expect(answer.status).toBe(200)
    expect(asked).toEqual(['Priya Nair', 'Tom Reyes'])
    expect(sent).toHaveLength(1)
    expect(sent[0]?.headers.get('Crombolo-New-Owner')).toBe('p1=j,t1=a')
    expect(await sent[0]?.text()).toBe('{"a":1}')
  })

  test('Cancel leaves the refusal as it came, and sends nothing', async () => {
    let sent = 0
    const prompt = handoverPrompt({
      ask: async () => undefined,
      send: async () => {
        sent += 1
        return new Response(null, { status: 200 })
      },
    })
    const save = prompt.onRequest(
      new Request(`${API}/user/disable`, { method: 'POST', body: '{}' }),
    )
    const refused = refusal([priya])
    expect(await prompt.onResponse(refused, save)).toBe(refused)
    expect(sent).toBe(0)
    // Any other answer is left alone.
    const other = prompt.onRequest(new Request(`${API}/user/x`, { method: 'PUT', body: '{}' }))
    const fine = new Response(null, { status: 200 })
    expect(await prompt.onResponse(fine, other)).toBe(fine)
  })
})

describe('a workspace handed over, in the Inbox (story 682)', () => {
  const item = {
    kind: 'handover',
    key: '7',
    workspace: { key: 'w1', name: 'Spring campaign' },
    from: { key: 'p1', name: 'Priya Nair' },
    by: { key: 'a1', name: 'Ada King' },
    state: 'unread',
    at: '2026-12-20T10:00:00.000Z',
  }

  test('is a row of its own, marked unread until it is read', () => {
    expect(rowOf(item)).toEqual({
      title: 'Spring campaign',
      says: 'From Priya Nair',
      who: { key: 'a1', name: 'Ada King' },
    })
    expect(stateTag(item)).toEqual(['warning', 'Unread'])
    expect(stateTag({ ...item, state: 'read' })).toEqual(['default', 'Read'])
    expect(itemNamed('handover:7')).toEqual({ kind: 'handover', key: '7' })
    expect(pillsFor('here', { comment: 1, handover: 2 }).map((p) => p.label)).toEqual([
      'All',
      'Comments',
      'Workspaces',
    ])
  })
})

describe('a publish without approval, in the Inbox (story 672)', () => {
  const item = {
    kind: 'not-approved',
    key: '9',
    subject: { kind: 'workspace', key: 'w1', name: 'Recall notice' },
    workflows: ['Legal review'],
    reason: 'Product recall',
    by: { key: 'a1', name: 'Ada King' },
    state: 'unread',
    at: '2026-12-20T10:00:00.000Z',
  }

  test('is a row of its own, saying which workflows and why, unread until it is read', () => {
    expect(rowOf(item)).toEqual({
      title: 'Recall notice',
      says: 'Legal review. Product recall',
      who: { key: 'a1', name: 'Ada King' },
    })
    expect(stateTag(item)).toEqual(['warning', 'Unread'])
    expect(stateTag({ ...item, state: 'read' })).toEqual(['default', 'Read'])
    expect(itemNamed('not-approved:9')).toEqual({ kind: 'not-approved', key: '9' })
    expect(pillsFor('here', { approval: 1, 'not-approved': 1 }).map((p) => p.label)).toEqual([
      'All',
      'Approvals',
      'Not approved',
    ])
  })
})
