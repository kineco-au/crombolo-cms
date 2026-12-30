/**
 * Story 789: scheduled workspaces held against each other, and against what is written to Main:
 * settled as one is scheduled, and warned of before anything is written.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { createMediaOperations, systemActor } from '@crombolo/content'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import {
  asMainWriter,
  ContentTypeRepository,
  InTheWayError,
  Locks,
  UserGroupRepository,
} from '@crombolo/data'
import { createMediaEventSink } from '../packages/server/src/content-events.ts'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, ORIGIN, V1 } from './support/harness.ts'
import { API, closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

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
  headers = {},
) =>
  who.call(`${V1}/document/${page}`, {
    method: 'PUT',
    headers: {
      'content-type': 'application/json',
      ...headers,
      ...(workspace ? { 'crombolo-workspace': workspace } : {}),
    },
    body: JSON.stringify({
      template: null,
      values: Object.entries(held).map(([alias, value]) => ({
        alias,
        culture: null,
        segment: null,
        value,
      })),
      variants: [{ culture: null, segment: null, name }],
    }),
  })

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
  for (const first of ['earlier', 'later'])
    test(`that change different fields of a page both go live, the ${first} one scheduled first`, async () => {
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
    })

  for (const take of ['mine', 'theirs'] as const)
    test(`that change one field are settled as the second is scheduled, taking ${take}`, async () => {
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

  test('the first not published at its time, the later one is asked again', async () => {
    aboutMain('1119')
    const s = await site()
    const page = await home(s)
    const one = await workspace(s, 'One', [[page, { body: 'one', more: 'one' }]])
    const two = await workspace(s, 'Two', [[page, { body: 'two', more: 'first' }]])
    const [at, then] = [inHours(3), inHours(5)]
    await s.ok(await schedule(s, one, at))
    const [conflict] = await conflictsOf(await schedule(s, two, then))
    await s.ok(await schedule(s, two, then, { answers: { [(conflict as Conflict).id]: 'mine' } }))
    await s.ok(await save(s, page, { body: 'first', more: 'main' }, undefined, s.admin, GO))
    await s.ok(await publish(s, page, s.admin, GO))
    expect((await run(s, after(at))).published).toEqual([])
    expect(await goLive(s, one)).toMatchObject({ state: 'not-published' })
    await run(s, after(at, 5))
    expect(await goLive(s, two)).toMatchObject({
      state: 'cannot-publish',
      reason: 'One no longer changes Home before it',
    })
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

  test('settling one that is approved takes its approvals away', async () => {
    const s = await site()
    const policy = await s.page('policy', 'Policy')
    const sent = async (name: string, text: string, at: Date) => {
      const key = await s.workspace(name, [[policy, text]])
      await s.send(key, { at: at.toISOString() })
      await s.approve(s.people.legal, key)
      return key
    }
    await sent('First', 'Policy one', inHours(3))
    const then = inHours(5)
    const second = await sent('Second', 'Policy two', then)
    expect(await goLive(s, second)).toMatchObject({
      state: 'cannot-publish',
      reason: 'First changes Policy before it',
    })
    const conflicts = await conflictsOf(await schedule(s, second, then, { rehearse: true }))
    expect(conflicts.map((c) => c.field).length).toBeGreaterThan(0)
    const answers = Object.fromEntries(conflicts.map((c) => [c.id, 'mine']))
    const settled = await (await s.ok(await schedule(s, second, then, { answers }))).json()
    expect(settled).toMatchObject({ reopened: true })
    const view = await s.viewOf(second)
    expect([view.goLive, view.approvedAt]).toEqual([undefined, null])
    // Approved again, it is scheduled as it was settled.
    await s.send(second, { at: then.toISOString() })
    await s.approve(s.people.legal, second)
    expect(await goLive(s, second)).toMatchObject({ state: 'scheduled', reason: null })
  })

  test('someone who may not open the other learns who and when, not its name or value', async () => {
    aboutMain('1119')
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
    // Story 817: its draft is asked about as it is saved, naming none either.
    const draft = await save(s, page, { body: 'main', more: 'first' }, undefined, s.people.other)
    expect(await draft.clone().text()).not.toMatch(/Secret|hidden/)
    expect((await inTheWay(draft))[0]?.workspace).toBeUndefined()
    await s.ok(await save(s, page, { body: 'main', more: 'first' }, undefined, s.people.other, GO))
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

  test('a draft is asked about (story 817); publishing it is refused, then allowed, and the scheduler told at once', async () => {
    aboutMain('1119')
    const s = await site()
    const { page, key, at } = await sale(s)
    const [drafted] = await inTheWay(
      await save(s, page, { body: 'fix', more: 'first' }, undefined, s.admin),
    )
    expect(drafted).toMatchObject({ workspace: { key }, items: [{ name: 'Home' }] })
    await s.ok(await save(s, page, { body: 'fix', more: 'first' }, undefined, s.admin, GO))
    await until(async () => (await goLive(s, key))?.state === 'cannot-publish')
    const [warned] = await inTheWay(await publish(s, page, s.admin))
    expect(warned).toMatchObject({
      at: at.toISOString(),
      workspace: { key, name: 'Sale' },
      items: [{ name: 'Home', what: 'Body' }],
    })
    expect(await values(s, page)).toMatchObject({ state: 'PublishedPendingChanges' })
    await s.ok(await publish(s, page, s.admin, GO))
    expect(await values(s, page)).toMatchObject({ body: 'fix', state: 'Published' })
    await until(async () => (await goLive(s, key))?.reason === 'Main has changed Home since')
    expect((await goLive(s, key))?.state).toBe('cannot-publish')
    const inbox = await s.people.editor.json<{ items: Array<{ kind: string }> }>(`${API}/inbox`)
    expect(inbox.items.map((i) => i.kind)).toContain('cannot-publish')
  })

  test('another field, or the same value, is in nobody’s way', async () => {
    const s = await site()
    const { page } = await sale(s)
    await s.ok(await save(s, page, { body: 'first', more: 'fix' }, undefined, s.admin, GO))
    await s.ok(await publish(s, page, s.admin))
    await s.ok(await save(s, page, { body: 'sale', more: 'fix' }, undefined, s.admin, GO))
    await s.ok(await publish(s, page, s.admin))
  })

  test('its publish time, an unpublish, a move and a delete are refused, then allowed', async () => {
    aboutMain('1119')
    const s = await site()
    const { page, key } = await sale(s)
    const parent = await s.page('note', 'Parent')
    const types = await s.admin.json<{ items: Array<{ id: string; name: string }> }>(
      `${V1}/tree/document-type/root?skip=0&take=100`,
    )
    expect(types.items.length).toBeGreaterThan(0)
    await s.ok(await save(s, page, { body: 'fix', more: 'first' }, undefined, s.admin, GO))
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

  test('Publish to Main asks first, keeping nothing until told to go ahead', async () => {
    const s = await site()
    const { page } = await sale(s)
    ;(s.admin.server.config as { mainWorkspaceOnly?: boolean }).mainWorkspaceOnly = true
    const read = await s.admin.json<{ template: unknown }>(`${V1}/document/${page}`)
    const body = {
      page,
      send: false,
      values: {
        ...read,
        values: [{ alias: 'body', culture: null, segment: null, value: 'fix' }],
        variants: [{ culture: null, segment: null, name: 'Home' }],
      },
    }
    const ask = (headers = {}) =>
      s.admin.call(`${API}/publishing/publish`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      })
    const listed = async () =>
      JSON.stringify(await s.admin.json(WORKSPACES))
        .match(/"key":"[^"]+","name":"[^"]+"/g)
        ?.sort()
    const before = await listed()
    const [warned] = await inTheWay(await ask())
    expect(warned).toMatchObject({ workspace: { name: 'Sale' }, items: [{ what: 'Body' }] })
    expect(before?.length).toBeGreaterThan(0)
    expect(await listed()).toEqual(before)
    expect(await values(s, page)).toMatchObject({ body: 'first' })
    const done = await (await s.ok(await ask(GO))).json()
    expect(done).toMatchObject({ outcome: 'done', route: 'to-main' })
    expect(await values(s, page)).toMatchObject({ body: 'fix', state: 'Published' })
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

  test('undoing a change, and rolling a page back, are refused the same', async () => {
    const s = await site()
    const page = await home(s)
    const first = await workspace(s, 'First', [[page, { body: 'second', more: 'first' }]])
    const { changeId } = (await (await s.ok(await s.merge(s.people.editor, first))).json()) as {
      changeId: string
    }
    const key = await workspace(s, 'Sale', [[page, { body: 'sale', more: 'first' }]])
    await s.ok(await schedule(s, key, inHours(30)))
    const undo = (headers = {}) =>
      s.admin.call(`${API}/changes/${changeId}/revert`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: '{}',
      })
    await inTheWay(await undo())
    expect(await values(s, page)).toMatchObject({ body: 'second' })
    const history = (await (
      await s.ok(await s.remote(s.admin, 'GET', `content/${page}/history`))
    ).json()) as { versions: Array<{ id: string; published?: boolean }> }
    const oldest = history.versions.at(-1)?.id
    await inTheWay(
      await s.remote(s.admin, 'POST', `content/versions/${oldest}/rollback`, { publish: true }),
    )
    expect(await values(s, page)).toMatchObject({ body: 'second' })
    await s.ok(await undo(GO))
    expect(await values(s, page)).toMatchObject({ body: 'first' })
    await until(async () => (await goLive(s, key))?.state === 'cannot-publish')
  })

  test('a service account is refused as a person is, and told no name; told to go ahead, it writes', async () => {
    const s = await site()
    const { page, key, at } = await sale(s)
    const editors = await new UserGroupRepository(s.db).byAlias('editor')
    const accounts = `${API}/service-accounts`
    const account = (await (
      await s.admin.post(accounts, { name: 'Importer', groupKeys: [editors?.key] })
    ).json()) as { key: string }
    const client = (await (
      await s.admin.post(`${accounts}/${account.key}/clients`, {})
    ).json()) as { clientId: string; secret: string }
    const { access_token } = (await (
      await s.admin.server.fetch(
        new Request(`${ORIGIN}${V1}/security/back-office/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({
            grant_type: 'client_credentials',
            client_id: client.clientId,
            client_secret: client.secret,
          }).toString(),
        }),
      )
    ).json()) as { access_token: string }
    const revision = async () =>
      (
        await s.admin.server.fetch(
          new Request(`${ORIGIN}${V1}/document/${page}`, {
            headers: { authorization: `Bearer ${access_token}` },
          }),
        )
      ).headers.get('etag') as string
    const send = (method: string, path: string, body: unknown, headers = {}) =>
      s.admin.server.fetch(
        new Request(`${ORIGIN}${path}`, {
          method,
          headers: {
            'content-type': 'application/json',
            authorization: `Bearer ${access_token}`,
            ...headers,
          },
          body: JSON.stringify(body),
        }),
      )
    const write = async (headers = {}) =>
      send(
        'PUT',
        `${V1}/document/${page}/update-and-publish`,
        {
          template: null,
          values: [{ alias: 'body', culture: null, segment: null, value: 'imported' }],
          variants: [{ culture: null, segment: null, name: 'Home' }],
          cultures: [],
        },
        { 'if-match': await revision(), ...headers },
      )
    const answer = await write()
    expect(await answer.clone().text()).not.toContain('Sale')
    const [warned] = await inTheWay(answer)
    expect(warned).toEqual({
      at: at.toISOString(),
      by: 'editor@example.com',
      items: [expect.objectContaining({ name: 'Home', what: 'Body' })],
    })
    await s.ok(await write(GO))
    expect(await values(s, page)).toMatchObject({ body: 'imported' })
    await until(async () => (await goLive(s, key))?.state === 'cannot-publish')
  })

  test('a page of Main’s going live at its own time is let through, and the scheduler told', async () => {
    aboutMain('1119')
    const s = await site()
    const { page, key } = await sale(s)
    await s.ok(await save(s, page, { body: 'fix', more: 'first' }, undefined, s.admin, GO))
    const timed = {
      publishSchedules: [{ culture: null, schedule: { publishTime: inHours(2).toISOString() } }],
    }
    const set = (headers = {}) =>
      s.admin.call(`${V1}/document/${page}/publish`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(timed),
      })
    await inTheWay(await set())
    await s.ok(await set(GO))
    await s.admin.server.jobs.runScheduledPublishing(after(inHours(2)))
    expect(await values(s, page)).toMatchObject({ body: 'fix', state: 'Published' })
    await until(async () => (await goLive(s, key))?.state === 'cannot-publish')
  })

  test('made as the scheduled one is being published, neither order loses a value unsaid', async () => {
    aboutMain('1119')
    const s = await site()
    const { page, key, at } = await sale(s)
    // The write asked for first, and Main's lock got by the scheduled one.
    const locked = Promise.withResolvers<void>()
    const asked = Promise.withResolvers<void>()
    const going = s.db.locks.withLock(Locks.ContentTree, async () => {
      locked.resolve()
      await asked.promise
      await Bun.sleep(150)
      return run(s, after(at))
    })
    await locked.promise
    const write = s.admin.call(`${V1}/document/${page}/update-and-publish`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'if-match': '*' },
      body: JSON.stringify({
        template: null,
        values: [
          { alias: 'body', culture: null, segment: null, value: 'fix' },
          { alias: 'more', culture: null, segment: null, value: 'first' },
        ],
        variants: [{ culture: null, segment: null, name: 'Home' }],
        cultures: [],
      }),
    })
    asked.resolve()
    const { published } = await going
    const answer = await write
    expect(published).toEqual([key])
    const [warned] = await inTheWay(answer)
    expect(warned).toMatchObject({ workspace: { name: 'Sale' }, items: [{ what: 'Body' }] })
    expect((await s.inMain(page)).body).toBe('sale')
  })

  test('the message, webhook and e-mail of one that cannot be published name no workspace its scheduler may not open', async () => {
    const s = await site()
    const page = await home(s)
    const secret = await workspace(s, 'Secret sale', [[page, { body: 'hidden', more: 'first' }]])
    const made = await s.ok(
      await s.call(s.people.other, 'POST', WORKSPACES, { name: 'Two', visibility: 'members' }),
      201,
    )
    const { key: two } = (await made.json()) as { key: string }
    await s.ok(await save(s, page, { body: 'two', more: 'first' }, two, s.people.other))
    await s.ok(await schedule(s, two, inHours(5), {}, s.people.other))
    await s.ok(await schedule(s, secret, inHours(3), { accept: ['scheduled'] }))
    const view = await goLive(s, two, s.people.other)
    expect(view).toMatchObject({ state: 'cannot-publish' })
    expect(view?.reason).toBe('editor@example.com changes Home before it')
    // An administrator may open both.
    expect((await goLive(s, two, s.admin))?.reason).toBe('Secret sale changes Home before it')
    const inbox = await (await s.people.other.call(`${API}/inbox`)).text()
    expect(inbox).toContain('editor@example.com changes Home')
    const rows = await s.db.q.selectFrom('content_event').select('facts').execute()
    const facts = rows.map((r) => String(r.facts)).filter((f) => f.includes('before it'))
    expect(facts.length).toBeGreaterThan(0)
    for (const said of [inbox, ...facts, JSON.stringify(s.emails)])
      expect(said).not.toMatch(/Secret|hidden/)
  })

  test('with nothing scheduled, a write reads only whether anything is', async () => {
    aboutMain('1119')
    const s = await site()
    const page = await home(s)
    const seen = async (work: () => Promise<unknown>) => {
      const proto = Object.getPrototypeOf(s.db) as Record<string, (...a: unknown[]) => unknown>
      const own = { query: proto.query, run: proto.run }
      const out: string[] = []
      for (const name of ['query', 'run'] as const)
        proto[name] = function (this: unknown, ...args: unknown[]) {
          out.push(String(args[0]))
          return own[name]?.apply(this, args)
        }
      try {
        await work()
      } finally {
        Object.assign(proto, own)
      }
      return out.filter((sql) => /go_live/.test(sql))
    }
    const statements = await seen(async () => {
      await s.ok(await save(s, page, { body: 'fix', more: 'first' }, undefined, s.admin))
      await s.ok(await publish(s, page, s.admin))
      await s.ok(await s.admin.put(`${API}/seo/settings`, { siteName: 'Harbour' }))
    })
    expect(statements.length).toBeGreaterThan(0)
    for (const sql of statements)
      expect(sql).toMatch(/^select "id", "go_live_token", "go_live_state" from "workspace" where/)
  })

  test('a page at the address of one it makes is in its way; under another name it is not', async () => {
    aboutMain('1119')
    const s = await site()
    const types = new ContentTypeRepository(s.db)
    const made = (name: string) => ({
      documentType: { id: '' },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name }],
    })
    const create = async (name: string, inside?: string) => {
      const body = made(name)
      body.documentType.id = (await types.byAlias('note'))?.key as string
      const answer = await s.ok(
        await s.call(s.people.editor, 'POST', `${V1}/document`, body, inside),
        201,
      )
      return answer.headers.get('umb-generated-resource') as string
    }
    const key = await workspace(s, 'Sale', [])
    await create('News', key)
    await s.ok(await schedule(s, key, inHours(30)))
    const two = await workspace(s, 'Two', [])
    await create('News', two)
    const [news, other] = [await create('News'), await create('Events')]
    const [warned] = await inTheWay(await publish(s, news))
    expect(warned?.items).toEqual([expect.objectContaining({ name: 'News', what: 'Address' })])
    await s.ok(await publish(s, other))
    // Another scheduled one making the same is not settled by a value: one is renamed.
    const refused = await schedule(s, two, inHours(40))
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain('is at the address of a page')
  })

  test('a large media branch handed to a job is asked of before it is', async () => {
    const s = await site()
    const folder = async (name: string, inside?: string) =>
      (
        await s.ok(
          await s.call(
            s.admin,
            'POST',
            `${V1}/media`,
            {
              mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Folder },
              parent: null,
              values: [],
              variants: [{ culture: null, segment: null, name }],
            },
            inside,
          ),
          201,
        )
      ).headers.get('umb-generated-resource') as string
    const logos = await folder('Logos')
    const key = await workspace(s, 'Sale', [])
    await s.ok(
      await s.call(
        s.people.editor,
        'PUT',
        `${V1}/media/${logos}`,
        { values: [], variants: [{ culture: null, segment: null, name: 'Sale' }] },
        key,
      ),
    )
    await s.ok(await schedule(s, key, inHours(30)))
    const queued: string[] = []
    const media = createMediaOperations({
      db: s.db,
      repository: { nodeState: s.admin.server.schema.nodeState },
      events: createMediaEventSink({}),
      files: { remove: async () => {} },
      largeBranch: 0,
      background: () => ({ enqueue: async (name) => `${queued.push(name)}` }),
    })
    const trash = (goesAhead: boolean) =>
      asMainWriter({ asked: 'operator', goesAhead, since: new Date() }, () =>
        media.trash(systemActor('someone'), logos),
      )
    await expect(trash(false)).rejects.toBeInstanceOf(InTheWayError)
    expect(queued).toEqual([])
    expect(await trash(true)).toMatchObject({ ok: true })
    expect(queued).toEqual(['media.trash'])
  })

  test('one scheduled before it that Main has moved on from is still settled with', async () => {
    aboutMain('1119')
    const s = await site()
    const { page, key } = await sale(s)
    await s.ok(await save(s, page, { body: 'fix', more: 'first' }, undefined, s.people.editor, GO))
    await s.ok(await publish(s, page, s.people.editor, { 'crombolo-accept': 'scheduled' }))
    const two = await workspace(s, 'Two', [[page, { body: 'two', more: 'first' }]])
    const at = inHours(40)
    const asked = await schedule(s, two, at)
    const conflicts = await conflictsOf(asked)
    expect(conflicts).toMatchObject([{ what: 'Body', mine: 'two', theirs: 'sale' }])
    await s.ok(await schedule(s, two, at, { answers: { [conflicts[0]?.id as string]: 'mine' } }))
    expect(await goLive(s, key)).toBeDefined()
  })
})
