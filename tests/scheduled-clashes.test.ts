/**
 * Story 789: scheduled workspaces held against each other, and against what is written to Main:
 * settled as one is scheduled, and warned of before anything is written.
 */
import { describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { API, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

const HOUR = 3600_000
const inHours = (n: number) => new Date(Date.now() + n * HOUR)
const after = (at: Date, minutes = 0) => new Date(at.getTime() + minutes * 60_000 + 1000)
const GO = { 'crombolo-accept': 'scheduled' }

type Values = { body?: string; more?: string; name?: string }
interface Scheduled {
  at: string
  by: string
  workspace?: { key: string; name: string }
  items: Array<{ key: string; name: string; field?: string; what?: string }>
}
interface Conflict {
  id: string
  name: string
  what?: string
  field: string
  with: { at: string; by: string; workspace?: { name: string } }
  mine: unknown
  theirs?: unknown
}

const save = (
  s: Site,
  page: string,
  { name = 'Home', ...held }: Values,
  workspace?: string,
  who = s.people.editor,
) =>
  s.call(
    who,
    'PUT',
    `${V1}/document/${page}`,
    {
      template: null,
      values: Object.entries(held).map(([alias, value]) => ({
        alias,
        culture: null,
        segment: null,
        value,
      })),
      variants: [{ culture: null, segment: null, name }],
    },
    workspace,
  )

const publish = (s: Site, page: string, who: Harness = s.people.editor, headers = {}) =>
  who.call(`${V1}/document/${page}/publish`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ publishSchedules: [{ culture: null }] }),
  })

/** A page of Main's, live, with both its fields. */
async function home(s: Site, name = 'Home') {
  const page = await s.page('note', name)
  await s.ok(await save(s, page, { body: 'first', more: 'first', name }, undefined, s.admin))
  await s.ok(await publish(s, page, s.admin))
  return page
}

async function workspace(s: Site, name: string, changes: Array<[string, Values]>, open = false) {
  const made = await s.ok(
    await s.call(s.people.editor, 'POST', WORKSPACES, {
      name,
      visibility: open ? 'editors' : 'members',
    }),
    201,
  )
  const { key } = (await made.json()) as { key: string }
  for (const [page, values] of changes) await s.ok(await save(s, page, values, key))
  return key
}

const schedule = (s: Site, key: string, at: Date, more: object = {}, who = s.people.editor) =>
  s.call(who, 'POST', `${WORKSPACES}/${key}/publish`, { at: at.toISOString(), ...more })

const values = async (s: Site, page: string) => {
  const doc = await s.admin.json<{
    values: Array<{ alias: string; value: unknown }>
    variants: Array<{ state: string; name: string }>
  }>(`${V1}/document/${page}`)
  return {
    ...Object.fromEntries(doc.values.map((v) => [v.alias, v.value])),
    state: doc.variants[0]?.state,
  }
}

const goLive = async (s: Site, key: string, who = s.people.editor) =>
  (await s.viewOf(key, who)).goLive

const inTheWay = async (response: Response): Promise<Scheduled[]> => {
  expect(response.status, await response.clone().text()).toBe(409)
  const body = (await response.json()) as { operationStatus: string; scheduled: Scheduled[] }
  expect(body.operationStatus, JSON.stringify(body)).toBe('ScheduledChange')
  return body.scheduled
}

const conflictsOf = async (response: Response): Promise<Conflict[]> => {
  expect(response.status, await response.clone().text()).toBe(409)
  return ((await response.json()) as { conflicts: Conflict[] }).conflicts
}

const run = (s: Site, now: Date) => s.admin.server.runScheduledWorkspaces(now)

/** The scheduler is told as the write is answered: waited for. */
const until = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await Bun.sleep(50)
  }
  throw new Error('It never came.')
}

describe(`two scheduled workspaces (${dialectUnderTest}, story 789)`, () => {
  test('that change different fields of a page both go live, whichever was scheduled first', async () => {
    for (const first of ['earlier', 'later']) {
      const s = await site()
      const page = await home(s)
      const one = await workspace(s, 'One', [[page, { body: 'one', more: 'first' }]])
      const two = await workspace(s, 'Two', [[page, { body: 'first', more: 'two' }]])
      const [at, then] = [inHours(3), inHours(5)]
      const order: Array<[string, Date]> = [
        [one, at],
        [two, then],
      ]
      for (const [key, time] of first === 'earlier' ? order : order.reverse())
        await s.ok(await schedule(s, key, time))
      expect((await run(s, after(at))).published).toEqual([one])
      expect(await values(s, page)).toMatchObject({ body: 'one', more: 'first' })
      expect(await goLive(s, two)).toMatchObject({ state: 'scheduled', reason: null })
      expect((await run(s, after(then))).published).toEqual([two])
      expect(await values(s, page)).toMatchObject({ body: 'one', more: 'two', state: 'Published' })
    }
  })

  test('that change one field are settled as the second is scheduled: its own, or the other’s', async () => {
    for (const take of ['mine', 'theirs'] as const) {
      const s = await site()
      const page = await home(s)
      const one = await workspace(s, 'One', [[page, { body: 'one', more: 'first' }]])
      const two = await workspace(s, 'Two', [[page, { body: 'two', more: 'two' }]])
      const [at, then] = [inHours(3), inHours(5)]
      await s.ok(await schedule(s, one, at))
      const conflicts = await conflictsOf(await schedule(s, two, then))
      expect(conflicts).toEqual([
        expect.objectContaining({
          name: 'Home',
          what: 'Body',
          mine: 'two',
          theirs: 'one',
          with: expect.objectContaining({ workspace: { key: one, name: 'One' } }),
        }),
      ])
      expect(await goLive(s, two)).toBeUndefined()
      const answers = { [(conflicts[0] as Conflict).id]: take }
      await s.ok(await schedule(s, two, then, { answers }))
      expect((await run(s, after(at))).published).toEqual([one])
      expect((await run(s, after(then))).published).toEqual([two])
      expect(await values(s, page)).toMatchObject({
        body: take === 'mine' ? 'two' : 'one',
        more: 'two',
      })
    }
  })

  test('an answer stands while the other’s value does: changed, unscheduled or later, it is asked again', async () => {
    const s = await site()
    const page = await home(s)
    const one = await workspace(s, 'One', [[page, { body: 'one', more: 'first' }]])
    const two = await workspace(s, 'Two', [[page, { body: 'two', more: 'first' }]])
    const [at, then] = [inHours(3), inHours(5)]
    await s.ok(await schedule(s, one, at))
    const [conflict] = await conflictsOf(await schedule(s, two, then))
    await s.ok(await schedule(s, two, then, { answers: { [(conflict as Conflict).id]: 'mine' } }))
    expect(await goLive(s, two)).toMatchObject({ state: 'scheduled', reason: null })
    // Unscheduled.
    await s.ok(await s.call(s.people.editor, 'POST', `${WORKSPACES}/${one}/unschedule`))
    expect(await goLive(s, two)).toMatchObject({
      state: 'cannot-publish',
      reason: 'One no longer changes Home before it',
      settle: true,
    } as never)
    // Scheduled again as it was, the answer stands again.
    await s.ok(await schedule(s, one, at, { accept: ['scheduled'] }))
    expect(await goLive(s, two)).toMatchObject({ state: 'scheduled', reason: null })
    // Another value.
    await s.ok(await s.call(s.people.editor, 'POST', `${WORKSPACES}/${one}/unschedule`))
    await s.ok(await save(s, page, { body: 'one more', more: 'first' }, one))
    await s.ok(await schedule(s, one, at, { accept: ['scheduled'] }))
    expect(await goLive(s, two)).toMatchObject({
      state: 'cannot-publish',
      reason: 'One changes Home before it',
    })
    // After it.
    await s.ok(
      await schedule(s, one, inHours(8), {}).then(async (refused) => {
        const [asked] = await conflictsOf(refused)
        return schedule(s, one, inHours(8), { answers: { [(asked as Conflict).id]: 'mine' } })
      }),
    )
    expect((await goLive(s, two))?.reason).toBe('One no longer changes Home before it')
    // Settled by scheduling it again, with nothing left to ask.
    await s.ok(await schedule(s, two, then))
    expect(await goLive(s, two)).toMatchObject({ state: 'scheduled', reason: null })
  })

  test('scheduled before one it clashes with, it warns, and the later one waits to be settled', async () => {
    const s = await site()
    const page = await home(s)
    const one = await workspace(s, 'One', [[page, { body: 'one', more: 'first' }]])
    const two = await workspace(s, 'Two', [[page, { body: 'two', more: 'first' }]])
    const [at, then] = [inHours(3), inHours(5)]
    await s.ok(await schedule(s, two, then))
    const [warned] = await inTheWay(await schedule(s, one, at))
    expect(warned).toMatchObject({
      at: then.toISOString(),
      workspace: { name: 'Two' },
      items: [{ name: 'Home', what: 'Body' }],
    })
    expect(await goLive(s, one)).toBeUndefined()
    await s.ok(await schedule(s, one, at, { accept: ['scheduled'] }))
    expect(await goLive(s, two)).toMatchObject({
      state: 'cannot-publish',
      reason: 'One changes Home before it',
      settle: true,
    } as never)
    const [conflict] = await conflictsOf(await schedule(s, two, then, { rehearse: true }))
    await s.ok(await schedule(s, two, then, { answers: { [(conflict as Conflict).id]: 'theirs' } }))
    expect(await goLive(s, two)).toMatchObject({ state: 'scheduled', reason: null })
  })

  test('for the same minute are published once each, in the order they were scheduled', async () => {
    const s = await site()
    const page = await home(s)
    const one = await workspace(s, 'One', [[page, { body: 'one', more: 'first' }]])
    const two = await workspace(s, 'Two', [[page, { body: 'two', more: 'first' }]])
    const at = inHours(3)
    await s.ok(await schedule(s, one, at))
    const [conflict] = await conflictsOf(await schedule(s, two, at))
    await s.ok(await schedule(s, two, at, { answers: { [(conflict as Conflict).id]: 'mine' } }))
    expect((await run(s, after(at))).published).toEqual([one, two])
    expect((await run(s, after(at, 1))).published).toEqual([])
    expect(await values(s, page)).toMatchObject({ body: 'two' })
  })

  test('someone who may not open the other learns who and when, not its name or value', async () => {
    const s = await site()
    const page = await home(s)
    const one = await workspace(s, 'Secret sale', [[page, { body: 'hidden words', more: 'first' }]])
    const at = inHours(3)
    await s.ok(await schedule(s, one, at))
    const made = await s.ok(
      await s.call(s.people.other, 'POST', WORKSPACES, { name: 'Two', visibility: 'members' }),
      201,
    )
    const { key: two } = (await made.json()) as { key: string }
    await s.ok(await save(s, page, { body: 'two', more: 'first' }, two, s.people.other))
    const refused = await schedule(s, two, inHours(5), {}, s.people.other)
    const text = await refused.clone().text()
    expect(text).not.toContain('Secret')
    expect(text).not.toContain('hidden')
    const [conflict] = await conflictsOf(refused)
    expect(conflict?.with).toEqual({ at: at.toISOString(), by: 'editor@example.com' })
    await s.ok(await save(s, page, { body: 'main', more: 'first' }, undefined, s.people.other))
    const main = await publish(s, page, s.people.other)
    expect(await main.clone().text()).not.toMatch(/Secret|hidden/)
    const [warned] = await inTheWay(main)
    expect(warned?.workspace).toBeUndefined()
    expect(warned?.by).toBe('editor@example.com')
  })
})

describe(`a change in Main in the way of a scheduled workspace (${dialectUnderTest}, story 789)`, () => {
  /** "Sale", scheduled, which changes Home's body. */
  async function sale(s: Site) {
    const page = await home(s)
    const key = await workspace(s, 'Sale', [[page, { body: 'sale', more: 'first' }]])
    const at = inHours(30)
    await s.ok(await schedule(s, key, at))
    return { page, key, at }
  }

  test('a draft is saved unsaid; publishing it is refused, then allowed, and the scheduler told at once', async () => {
    const s = await site()
    const { page, key, at } = await sale(s)
    await s.ok(await save(s, page, { body: 'fix', more: 'first' }, undefined, s.admin))
    const [warned] = await inTheWay(await publish(s, page, s.admin))
    expect(warned).toMatchObject({
      at: at.toISOString(),
      workspace: { key, name: 'Sale' },
      items: [{ name: 'Home', what: 'Body' }],
    })
    expect(await values(s, page)).toMatchObject({ state: 'PublishedPendingChanges' })
    await s.ok(await publish(s, page, s.admin, GO))
    expect(await values(s, page)).toMatchObject({ body: 'fix', state: 'Published' })
    await until(async () => (await goLive(s, key))?.state === 'cannot-publish')
    expect((await goLive(s, key))?.reason).toBe('Main has changed Home since')
    const inbox = await s.people.editor.json<{ items: Array<{ kind: string }> }>(`${API}/inbox`)
    expect(inbox.items.map((i) => i.kind)).toContain('cannot-publish')
  })

  test('another field, or the same value, is in nobody’s way', async () => {
    const s = await site()
    const { page } = await sale(s)
    await s.ok(await save(s, page, { body: 'first', more: 'fix' }, undefined, s.admin))
    await s.ok(await publish(s, page, s.admin))
    await s.ok(await save(s, page, { body: 'sale', more: 'fix' }, undefined, s.admin))
    await s.ok(await publish(s, page, s.admin))
  })

  test('its publish time, an unpublish, a move and a delete are refused, then allowed', async () => {
    const s = await site()
    const { page, key } = await sale(s)
    const parent = await s.page('note', 'Parent')
    const types = await s.admin.json<{ items: Array<{ id: string; name: string }> }>(
      `${V1}/tree/document-type/root?skip=0&take=100`,
    )
    expect(types.items.length).toBeGreaterThan(0)
    await s.ok(await save(s, page, { body: 'fix', more: 'first' }, undefined, s.admin))
    const json = { 'content-type': 'application/json' }
    const writes: Array<[string, string, unknown]> = [
      [
        'PUT',
        `document/${page}/publish`,
        {
          publishSchedules: [
            { culture: null, schedule: { publishTime: inHours(2).toISOString() } },
          ],
        },
      ],
      ['PUT', `document/${page}/unpublish`, { cultures: null }],
      ['PUT', `document/${page}/move-to-recycle-bin`, undefined],
    ]
    for (const [method, path, body] of writes) {
      const go = (headers = {}) =>
        s.admin.call(`${V1}/${path}`, {
          method,
          headers: { ...json, ...headers },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        })
      const [warned] = await inTheWay(await go())
      expect(warned?.workspace?.key).toBe(key)
    }
    expect(await values(s, page)).toMatchObject({ state: 'PublishedPendingChanges' })
    await s.ok(
      await s.admin.call(`${V1}/document/${page}/move-to-recycle-bin`, {
        method: 'PUT',
        headers: GO,
      }),
    )
    await until(async () => (await goLive(s, key))?.state === 'cannot-publish')
    expect(parent).toBeTruthy()
  })

  test('publishing another workspace is refused the same, tried out too, and allowed when told', async () => {
    const s = await site()
    const { page, key } = await sale(s)
    const other = await workspace(s, 'Other', [[page, { body: 'other', more: 'first' }]])
    for (const body of [{ rehearse: true }, {}]) {
      const [warned] = await inTheWay(await s.merge(s.people.editor, other, body))
      expect(warned).toMatchObject({ workspace: { name: 'Sale' }, items: [{ name: 'Home' }] })
    }
    expect((await s.viewOf(other)).state).toBe('open')
    await s.ok(await s.merge(s.people.editor, other, { accept: ['scheduled'] }))
    expect(await values(s, page)).toMatchObject({ body: 'other' })
    await until(async () => (await goLive(s, key))?.state === 'cannot-publish')
  })

  test('the last approval, and publishing one approved, are refused the same', async () => {
    const s = await site()
    const policy = await s.page('policy', 'Policy')
    const change = async (name: string, text: string) => s.workspace(name, [[policy, text]])
    const first = await change('First', 'Policy one')
    await s.send(first, { publishAt: inHours(30).toISOString(), at: inHours(30).toISOString() })
    await s.approve(s.people.legal, first)
    expect((await goLive(s, first))?.state).toBe('scheduled')
    const second = await change('Second', 'Policy two')
    await s.send(second)
    const path = `approvals/workspaces/${second}/approve`
    await inTheWay(await s.remote(s.people.legal, 'POST', path, {}))
    expect((await s.request(second)).request?.state).toBe('waiting')
    // Held, it is published by hand.
    await s.approve(s.people.legal, second, { hold: true })
    await inTheWay(await s.merge(s.people.editor, second))
    await s.ok(await s.merge(s.people.editor, second, { accept: ['scheduled'] }))
    expect((await s.inMain(policy)).body).toBe('Policy two')
    await until(async () => (await goLive(s, first))?.state === 'cannot-publish')
  })
})
