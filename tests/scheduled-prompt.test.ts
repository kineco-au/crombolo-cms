/**
 * Story 789: what the back office asks of a change in the way of a scheduled workspace, and of a
 * workspace's conflicts with one scheduled before it; and the request sent again with the answer.
 */
import { describe, expect, test } from 'bun:test'
import {
  askingFetch,
  changeModel,
  dayWords,
  settleModel,
  theseWords,
  thisWords,
} from '../packages/backoffice-host/plugin/scheduled-prompt-model.js'
import { goLiveButtons } from '../packages/backoffice-host/plugin/workspace-go-live-model.js'

const API = 'http://site.test/admin/management/api/v1/document/abc'
const OWN = 'http://site.test/admin/crombolo/api'
const NOW = Date.parse('2026-12-24T09:00:00Z')
const change = {
  at: '2027-01-04T08:00:00Z',
  by: 'Sam Okafor',
  workspace: { key: 'w1', name: 'Spring sale' },
  items: [
    { name: 'Prices', what: 'Price table' },
    { name: 'Opening hours', what: 'Body' },
  ],
}
const conflict = {
  id: 'home|title|1',
  kind: 'document',
  name: 'Home',
  field: 'title||',
  what: 'Banner',
  with: { at: change.at, by: change.by, workspace: change.workspace },
  mine: 'New lower prices',
  theirs: 'Spring sale on now',
}
const refusal = (body: object) => Response.json(body, { status: 409 })
const inTheWay = () => refusal({ operationStatus: 'ScheduledChange', scheduled: [change] })

/** A back office whose server refuses until each of `answers` has been given. */
function office(refuse: (request: Request, sent: string) => Response | undefined, go = true) {
  const asked: string[] = []
  const sent: Array<{ url: string; accept: string | null; body: string }> = []
  let done = () => {}
  const settled = new Promise<void>((resolve) => {
    done = resolve
  })
  const fetch = askingFetch({
    send: async (input: Request | string, init?: RequestInit) => {
      const request = new Request(input, init)
      const body = await request.text()
      sent.push({ url: request.url, accept: request.headers.get('crombolo-accept'), body })
      return refuse(request, body) ?? new Response('made', { status: 200 })
    },
    askChange: async (_: unknown, publishing: boolean) => {
      asked.push(publishing ? 'publish' : 'save')
      return go
    },
    askWorkspace: async ({ key, at }: { key: string; at?: string }) => {
      asked.push(`${key} ${at ? 'schedule' : 'publish'}`)
      return go
    },
    askSettle: async (_: unknown, conflicts: Array<{ id: string }>) => {
      asked.push('settle')
      return go ? Object.fromEntries(conflicts.map((c) => [c.id, 'mine'])) : undefined
    },
    settled: () => settled,
  })
  return { fetch, asked, sent, done }
}
const unlessTold = (request: Request) =>
  request.headers.get('crombolo-accept') === 'scheduled' ? undefined : inTheWay()

describe('what is said (story 789)', () => {
  test('a change in Main names the workspace, when, and what; who scheduled it, to anyone else', () => {
    expect(changeModel([change], true, NOW, 'UTC')).toEqual({
      title: 'Spring sale changes this on 4 January',
      lines: ['Prices: Price table, Opening hours: Body'],
      go: 'Publish anyway',
    })
    expect(changeModel([change], false, NOW, 'UTC').go).toBe('Save anyway')
    const { workspace: _, ...unseen } = change
    expect(thisWords(unseen, NOW, 'UTC')).toBe('Sam Okafor changes this on 4 January')
    expect(theseWords(change, NOW, 'UTC')).toBe(
      'Spring sale changes these on 4 January: Prices, Opening hours',
    )
    expect(dayWords('2028-01-04T08:00:00Z', NOW, 'UTC')).toBe('4 January 2028')
  })

  test('a conflict is two choices, its own first; one it may not open shows no value', () => {
    const own = { name: 'New pricing', at: '2027-01-11T06:00:00Z' }
    const shown = settleModel([conflict], own, NOW, 'UTC')
    expect(shown.title).toBe('1 conflict with Spring sale')
    expect(shown.conflicts[0]).toMatchObject({
      name: 'Home',
      what: 'Banner',
      choices: [
        { name: 'New pricing', when: 'Goes live 11 January', value: 'New lower prices' },
        { name: 'Spring sale', when: 'Goes live 4 January', value: 'Spring sale on now' },
      ],
    })
    const { theirs: _, ...unseen } = conflict
    const hidden = { ...unseen, with: { at: change.at, by: change.by } }
    expect(settleModel([hidden, hidden], own, NOW, 'UTC')).toMatchObject({
      title: '2 conflicts with Sam Okafor',
      conflicts: [{ choices: [{}, { name: 'Sam Okafor', value: '' }] }, {}],
    })
    // Story 902: an item they may not open at all.
    const { mine: _mine, ...closed } = unseen
    const words = 'You may not see "Home".'
    expect(settleModel([{ ...closed, hidden: true }], own, NOW, 'UTC').conflicts[0]).toMatchObject({
      choices: [{ value: words }, { value: words }],
    })
  })

  test('Settle is offered first, to whoever may publish it, while there is something to settle', () => {
    const goLive = { state: 'cannot-publish', settle: true, mayUnschedule: true }
    const labels = (view: object) => goLiveButtons(view).map((b: { label: string }) => b.label)
    expect(labels({ goLive, mayPublish: true })).toEqual(['Settle', 'Change time', 'Unschedule'])
    expect(labels({ goLive: { ...goLive, settle: undefined }, mayPublish: true })).toEqual([
      'Change time',
      'Unschedule',
    ])
    expect(labels({ goLive, mayPublish: false })).toEqual(['Unschedule'])
  })
})

describe('a request refused for a scheduled workspace (story 789)', () => {
  test('is asked about once, and sent again as it was with the answer; the rest of the save too', async () => {
    const { fetch, asked, sent, done } = office(unlessTold)
    const first = await fetch(new Request(`${API}/publish`, { method: 'PUT', body: '{"a":1}' }))
    expect(await first.text()).toBe('made')
    expect((await fetch(API, { method: 'PUT', body: '{"b":2}' })).status).toBe(200)
    expect(asked).toEqual(['publish'])
    expect(sent.map((s) => [s.accept, s.body])).toEqual([
      [null, '{"a":1}'],
      ['scheduled', '{"a":1}'],
      [null, '{"b":2}'],
      ['scheduled', '{"b":2}'],
    ])
    done()
    await Bun.sleep(0)
    await fetch(API, { method: 'PUT', body: '{}' })
    expect(asked).toEqual(['publish', 'save'])
  })

  test('cancelled, the refusal is left as it came', async () => {
    const { fetch, sent } = office(unlessTold, false)
    const answer = await fetch(`${OWN}/seo/settings`, { method: 'PUT', body: '{}' })
    expect(answer.status).toBe(409)
    expect(await answer.json()).toMatchObject({ operationStatus: 'ScheduledChange' })
    expect(sent.length).toBe(1)
  })

  test('nothing else is asked about: a read, another address, another refusal', async () => {
    const { fetch, asked } = office(() => inTheWay())
    expect((await fetch(API)).status).toBe(409)
    expect((await fetch('http://site.test/shop', { method: 'POST' })).status).toBe(409)
    expect(asked).toEqual([])
    const other = office(() => refusal({ operationStatus: 'Covered' }))
    expect((await other.fetch(API, { method: 'PUT', body: '{}' })).status).toBe(409)
    expect(other.asked).toEqual([])
  })

  test('a workspace given a time settles its conflicts, then is told what it is in the way of', async () => {
    const { fetch, asked, sent } = office((request, body) => {
      if (!body.includes('answers'))
        return refusal({ message: '1 conflict', conflicts: [conflict] })
      return unlessTold(request)
    })
    const at = '2027-01-11T06:00:00Z'
    const answer = await fetch(`${OWN}/workspaces/w2/publish`, {
      method: 'POST',
      body: JSON.stringify({ at, accept: ['x'] }),
    })
    expect(answer.status).toBe(200)
    expect(asked).toEqual(['settle', 'w2 schedule'])
    expect(JSON.parse(sent.at(-1)?.body ?? '')).toEqual({
      at,
      accept: ['x'],
      answers: { 'home|title|1': 'mine' },
    })
    expect(sent.at(-1)?.accept).toBe('scheduled')
  })

  test('a workspace published asks of the workspace; conflicts with Main are not these', async () => {
    const { fetch, asked } = office(unlessTold)
    await fetch(`${OWN}/workspaces/w2/publish`, { method: 'POST', body: '{"accept":[]}' })
    expect(asked).toEqual(['w2 publish'])
    const main = office(() => refusal({ conflicts: [{ page: 'a', field: 'b' }] }))
    await main.fetch(`${OWN}/workspaces/w2/publish`, { method: 'POST', body: '{}' })
    expect(main.asked).toEqual([])
  })
})
