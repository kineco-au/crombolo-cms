/**
 * Story 790: a release given a time goes live whole at it, or not at all; what is taken out leaves
 * the rest scheduled, and a server stopped halfway leaves all of it or none.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  DbDate,
  WorkspaceReleaseRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { eventsOf, make, releaseCall, runs, show } from './support/releases.ts'
import {
  API,
  another,
  closeSites,
  type Site,
  site,
  WORKSPACES,
} from './support/waiting-workspaces.ts'

afterEach(closeSites)

const HOUR = 3600_000
const MINUTE = 60_000
const inHours = (n: number) => new Date(Date.now() + n * HOUR)
const after = (at: Date, minutes = 0) => new Date(at.getTime() + minutes * MINUTE + 1000)
const run = (s: Site, now: Date) => s.admin.server.runScheduledWorkspaces(now)

const schedule = (s: Site, who: Harness, key: string, at: Date, more: object = {}) =>
  releaseCall(s, who, 'POST', `${key}/publish`, { at: at.toISOString(), ...more })

const refusal = async (response: Response, status = 409) => {
  const said = await response.text()
  expect(response.status, said).toBe(status)
  return JSON.parse(said) as { message: string; blockers?: string[]; times?: unknown[] }
}

/** The look a change to a scheduled release starts, finished. */
const until = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await Bun.sleep(50)
  }
  throw new Error('It never came.')
}

async function two(s: Site) {
  const memo = await s.page('note', 'Memo')
  const news = await s.page('note', 'News')
  const sale = await s.workspace('Sale', [[memo, 'Memo new']])
  const spring = await s.workspace('Spring', [[news, 'News new']])
  return { memo, news, sale, spring }
}

async function scheduled(s: Site, at = inHours(3)) {
  const all = await two(s)
  const made = await make(s, s.people.editor, 'January launch', [all.sale, all.spring])
  await s.ok(await schedule(s, s.people.editor, made.key, at))
  return { ...all, at, key: made.key }
}

const bodies = async (s: Site, ...pages: string[]) => {
  const out: unknown[] = []
  for (const page of pages) out.push((await s.inMain(page)).body)
  return out
}

const told = async (who: Harness) =>
  (
    await who.json<{
      items: Array<{ kind: string; reason?: string; release?: { key: string; name: string } }>
    }>(`${API}/inbox`)
  ).items.filter((i) => i.release)

describe(`a scheduled release (${dialectUnderTest}, story 790)`, () => {
  test('is published whole at its time, once, as whoever scheduled it', async () => {
    const s = await site()
    const { key, at, memo, news, sale } = await scheduled(s)
    expect(await show(s, s.people.editor, key)).toMatchObject({
      state: 'scheduled',
      goLive: { at: at.toISOString(), by: { name: 'editor@example.com' }, mayUnschedule: true },
    })
    // Neither takes a change, and neither has a time of its own to take off.
    expect((await s.edit(memo, 'Memo later', sale)).status).toBe(409)
    for (const alone of [
      await s.call(s.people.editor, 'POST', `${WORKSPACES}/${sale}/unschedule`, {}),
      await s.remote(s.people.editor, 'POST', `workspaces/${sale}/unschedule`, {}),
      await s.merge(s.people.editor, sale),
    ])
      expect(await alone.text()).toContain('In release January launch')
    await run(s, new Date(at.getTime() - MINUTE))
    expect(await bodies(s, memo, news)).toEqual(['Memo first', 'News first'])
    const before = (await runs(s)).length
    expect((await run(s, after(at))).published).toEqual([key])
    expect(await bodies(s, memo, news)).toEqual(['Memo new', 'News new'])
    const made = (await runs(s)).slice(before)
    expect(made).toHaveLength(1)
    expect(made[0]?.applied_by).toBe(await s.keyOf(s.people.editor))
    expect((await run(s, after(at, 5))).published).toEqual([])
    expect((await eventsOf(s)).map((e) => e.kind)).toEqual([
      'release-made',
      'release-scheduled',
      'release-published',
    ])
    expect((await eventsOf(s)).at(-1)?.payload).toMatchObject({
      Release: { Name: 'January launch', State: 'published' },
      GoLiveAt: at.toISOString(),
    })
  })

  test('is given another time, or none, and is refused one it could not be published at', async () => {
    const s = await site()
    const { key, at, memo, news, sale } = await scheduled(s)
    const later = inHours(9)
    await s.ok(await schedule(s, s.people.editor, key, later))
    expect((await run(s, after(at))).published).toEqual([])
    await refusal(await releaseCall(s, s.people.editor, 'DELETE', key))
    await refusal(await schedule(s, s.people.editor, key, new Date(Date.now() - HOUR)), 400)
    const off = await s.ok(await releaseCall(s, s.people.editor, 'POST', `${key}/unschedule`))
    expect(await off.json()).toMatchObject({ state: 'ready' })
    expect((await run(s, after(later))).published).toEqual([])
    await s.ok(await s.edit(memo, 'Memo later', sale))
    expect(await bodies(s, memo, news)).toEqual(['Memo first', 'News first'])
    await refusal(await releaseCall(s, s.people.editor, 'POST', `${key}/unschedule`))
    // One that waits for something has no time.
    const terms = await s.page('policy', 'Terms')
    const legal = await s.workspace('Legal terms', [[terms, 'Terms new']])
    await s.ok(
      await releaseCall(s, s.people.editor, 'POST', `${key}/workspaces`, { workspaces: [legal] }),
    )
    const { message, blockers } = await refusal(await schedule(s, s.people.editor, key, later))
    expect([message, blockers]).toEqual([
      'Waiting for 1 workspace',
      ['Legal terms: needs approval'],
    ])
  })

  test('is unscheduled only by someone who may publish all of it, or an administrator', async () => {
    const s = await site()
    const { key, at } = await scheduled(s)
    await refusal(await releaseCall(s, s.people.other, 'POST', `${key}/unschedule`), 403)
    await refusal(await schedule(s, s.people.other, key, inHours(5)), 403)
    expect((await show(s, s.people.other, key)).goLive).toMatchObject({
      at: at.toISOString(),
      mayUnschedule: false,
    })
    await s.ok(await releaseCall(s, s.admin, 'POST', `${key}/unschedule`))
  })

  test('something in one’s way is said once, publishes neither at its time, and leaves both open', async () => {
    const s = await site()
    const { key, at, memo, news, sale } = await scheduled(s)
    await s.ok(await s.edit(memo, 'Memo main', undefined, s.admin, true))
    await run(s, new Date(Date.now() + 5 * MINUTE))
    const stuck = await show(s, s.people.editor, key)
    expect(stuck).toMatchObject({
      state: 'cannot-publish',
      goLive: { reason: 'Sale: Main has changed Memo since' },
    })
    // Whose it is, to someone who may not open it, in the answer and in the event.
    expect((await show(s, s.people.other, key)).goLive?.reason).toBe(
      'editor@example.com’s workspace can’t be published',
    )
    await run(s, new Date(Date.now() + 10 * MINUTE))
    expect(await told(s.people.editor)).toEqual([
      expect.objectContaining({
        kind: 'cannot-publish',
        reason: 'Sale: Main has changed Memo since',
        release: { key, name: 'January launch' },
      }),
    ])
    expect((await run(s, after(at))).failed).toEqual([
      { key, reason: 'editor@example.com’s workspace can’t be published' },
    ])
    expect(await bodies(s, memo, news)).toEqual(['Memo main', 'News first'])
    expect(await show(s, s.people.editor, key)).toMatchObject({ state: 'not-published' })
    expect((await run(s, after(at, 5))).published).toEqual([])
    const kinds = (await eventsOf(s)).map((e) => e.kind)
    expect(kinds).toEqual([
      'release-made',
      'release-scheduled',
      'release-cannot-publish',
      'release-not-published',
    ])
    expect(JSON.stringify(await eventsOf(s))).not.toMatch(/Memo|"Sale/)
    expect((await told(s.people.editor)).map((i) => i.kind)).toEqual(['not-published'])
    // Put right, it goes by hand.
    await s.ok(await releaseCall(s, s.people.editor, 'DELETE', `${key}/workspaces/${sale}`))
    await s.ok(await releaseCall(s, s.people.editor, 'POST', `${key}/publish`))
    expect(await bodies(s, memo, news)).toEqual(['Memo main', 'News new'])
  })

  test('approved ones keep their approvals through it, and one approval covers no change after it', async () => {
    const s = await site()
    const terms = await s.page('policy', 'Terms')
    const memo = await s.page('note', 'Memo')
    const legal = await s.workspace('Legal terms', [[terms, 'Terms new']])
    const sale = await s.workspace('Sale', [[memo, 'Memo new']])
    await s.send(legal)
    const { key } = await make(s, s.people.editor, 'January launch', [legal, sale])
    await s.approve(s.people.legal, legal)
    const at = inHours(3)
    await s.ok(await schedule(s, s.people.editor, key, at))
    const reopened = await s.call(s.people.editor, 'POST', `${WORKSPACES}/${legal}/reopen`, {})
    await refusal(reopened)
    expect((await run(s, after(at))).published).toEqual([key])
    expect(await bodies(s, terms, memo)).toEqual(['Terms new', 'Memo new'])
    expect((await s.request(legal)).past.map((r) => r.state)).toEqual(['published'])
  })

  test('two for the same minute are published apart, and one failing leaves the other live', async () => {
    const s = await site()
    const { memo, news, sale, spring } = await two(s)
    const at = inHours(3)
    const first = await make(s, s.people.editor, 'First', [sale])
    const second = await make(s, s.people.editor, 'Second', [spring])
    for (const one of [first, second]) await s.ok(await schedule(s, s.people.editor, one.key, at))
    await s.ok(await s.edit(memo, 'Memo main', undefined, s.admin, true))
    const done = await run(s, after(at))
    expect([done.published, done.failed.map((f) => f.key)]).toEqual([[second.key], [first.key]])
    expect(await bodies(s, memo, news)).toEqual(['Memo main', 'News new'])
  })

  test('clashing with another scheduled is asked, answered, and each keeps its place', async () => {
    const s = await site()
    const home = await s.page('note', 'Home')
    const alone = await s.workspace('Alone', [[home, 'Home alone']])
    const mine = await s.workspace('Mine', [[home, 'Home mine']])
    const at = inHours(3)
    await s.ok(
      await s.call(s.people.editor, 'POST', `${WORKSPACES}/${alone}/publish`, {
        at: at.toISOString(),
      }),
    )
    const { key } = await make(s, s.people.editor, 'January launch', [mine])
    const asked = await schedule(s, s.people.editor, key, inHours(4))
    const { conflicts } = (await asked.json()) as { conflicts: Array<{ id: string }> }
    expect([asked.status, conflicts.length]).toEqual([409, 1])
    const answers = { [conflicts[0]?.id as string]: 'mine' }
    await s.ok(await schedule(s, s.people.editor, key, inHours(4), { answers }))
    expect((await run(s, after(at))).published).toEqual([alone])
    expect((await run(s, after(inHours(4)))).published).toEqual([key])
    expect(await bodies(s, home)).toEqual(['Home mine'])
  })

  test('a write to Main in its way is refused, naming no more than its writer may know', async () => {
    aboutMain('1119')
    const s = await site()
    const { memo } = await scheduled(s)
    const publish = (who: Harness) =>
      s.call(who, 'PUT', `${V1}/document/${memo}/publish`, {
        publishSchedules: [{ culture: null }],
      })
    // Its draft is asked about as it is saved, naming no more either (story 817).
    const drafted = await s.edit(memo, 'Memo main', undefined, s.people.other)
    expect(drafted.status).toBe(409)
    expect(await drafted.text()).not.toMatch(/Spring|Sale/)
    await s.ok(await s.edit(memo, 'Memo main', undefined, s.people.other, true))
    const refused = await publish(s.people.other)
    expect(refused.status).toBe(409)
    const said = await refused.text()
    expect(said).toContain('ScheduledChange')
    expect(said).not.toContain('Sale')
  })
})

describe(`what a scheduled release holds (${dialectUnderTest}, story 790)`, () => {
  test('one taken out leaves the rest scheduled, looked at at once; the last out takes the time off', async () => {
    const s = await site()
    const { key, at, memo, news, sale, spring } = await scheduled(s)
    await s.ok(await s.edit(memo, 'Memo main', undefined, s.admin, true))
    await run(s, new Date(Date.now() + 5 * MINUTE))
    expect((await show(s, s.people.editor, key)).state).toBe('cannot-publish')
    await s.ok(await releaseCall(s, s.people.editor, 'DELETE', `${key}/workspaces/${sale}`))
    expect((await s.viewOf(sale)).goLive).toBeUndefined()
    await s.ok(await s.edit(memo, 'Memo later', sale))
    await until(async () => (await show(s, s.people.editor, key)).state === 'scheduled')
    expect((await run(s, after(at))).published).toEqual([key])
    expect(await bodies(s, memo, news)).toEqual(['Memo main', 'News new'])

    const last = await make(s, s.people.editor, 'Second', [])
    const again = await s.workspace('Again', [[news, 'News again']])
    await s.ok(
      await releaseCall(s, s.people.editor, 'POST', `${last.key}/workspaces`, {
        workspaces: [again],
      }),
    )
    await s.ok(await schedule(s, s.people.editor, last.key, inHours(5)))
    const out = await s.ok(
      await releaseCall(s, s.people.editor, 'DELETE', `${last.key}/workspaces/${again}`),
    )
    expect(await out.json()).toMatchObject({ state: 'empty' })
    // Both are of one transaction: in one millisecond, either may be read first.
    const both = (await eventsOf(s)).slice(-2).map((e) => e.kind)
    expect(both.sort()).toEqual(['release-changed', 'release-unscheduled'])
    expect((await s.viewOf(spring)).state).toBe('published')
  })

  test('one put in goes at its time; one that is not ready is refused', async () => {
    const s = await site()
    const { key, at, memo } = await scheduled(s)
    const extra = await s.page('note', 'Extra')
    const terms = await s.page('policy', 'Terms')
    const more = await s.workspace('More', [[extra, 'Extra new']])
    const legal = await s.workspace('Legal terms', [[terms, 'Terms new']])
    const add = (workspace: string) =>
      releaseCall(s, s.people.editor, 'POST', `${key}/workspaces`, { workspaces: [workspace] })
    const { message } = await refusal(await add(legal))
    expect(message).toBe('Waiting for 1 workspace')
    await s.ok(await add(more))
    expect((await s.edit(extra, 'Extra later', more)).status).toBe(409)
    expect((await run(s, after(at))).published).toEqual([key])
    expect(await bodies(s, extra, memo)).toEqual(['Extra new', 'Memo new'])
    expect((await s.viewOf(legal)).state).toBe('open')
  })

  test('one with a time of its own is asked about, and goes in without it when told', async () => {
    const s = await site()
    const { sale, memo } = await two(s)
    const at = inHours(3)
    await s.ok(
      await s.call(s.people.editor, 'POST', `${WORKSPACES}/${sale}/publish`, {
        at: at.toISOString(),
      }),
    )
    const asked = { name: 'January launch', workspaces: [sale] }
    const { times, message } = await refusal(
      await releaseCall(s, s.people.editor, 'POST', '', asked),
    )
    expect(times).toEqual([{ workspace: { key: sale, name: 'Sale' }, at: at.toISOString() }])
    expect(message).toContain('Sale is scheduled for')
    expect((await s.viewOf(sale)).goLive).toBeDefined()
    await s.ok(
      await releaseCall(s, s.people.editor, 'POST', '', { ...asked, dropTimes: true }),
      201,
    )
    expect((await s.viewOf(sale)).goLive).toBeUndefined()
    expect((await run(s, after(at))).published).toEqual([])
    expect(await bodies(s, memo)).toEqual(['Memo first'])
  })

  test('one sent with a time, or sent with one while it is in a release, has the release’s', async () => {
    const s = await site()
    const terms = await s.page('policy', 'Terms')
    const legal = await s.workspace('Legal terms', [[terms, 'Terms new']])
    const at = inHours(3)
    await s.send(legal, { at: at.toISOString() })
    await s.ok(
      await releaseCall(s, s.people.editor, 'POST', '', {
        name: 'January launch',
        workspaces: [legal],
        dropTimes: true,
      }),
      201,
    )
    await s.approve(s.people.legal, legal)
    expect((await s.viewOf(legal)).goLive).toBeUndefined()
    expect((await run(s, after(at))).published).toEqual([])
    const extra = await s.page('policy', 'Extra')
    const other = await s.workspace('Other', [[extra, 'Extra new']])
    await make(s, s.people.editor, 'Second', [other])
    const sent = await s.call(s.people.editor, 'POST', `${WORKSPACES}/${other}/send`, {
      at: at.toISOString(),
    })
    expect(await sent.text()).toContain('In release Second')
    expect(sent.status).toBe(409)
  })

  test('discarded whole, nothing is left to publish and its time goes', async () => {
    const s = await site()
    const { key, sale, spring } = await scheduled(s)
    const row = await new WorkspaceReleaseRepository(s.db).byKey(key)
    // As a server on the release before does it, knowing no release.
    await s.db.q.updateTable('workspace').set({ release_id: null }).execute()
    await run(s, new Date())
    expect(row?.goLive?.state).toBe('scheduled')
    expect(await show(s, s.people.editor, key)).toMatchObject({ state: 'empty', workspaces: [] })
    for (const one of [sale, spring]) expect((await s.viewOf(one)).state).toBe('open')
  })
})

describe(`a server stopped halfway through a release (${dialectUnderTest}, story 790)`, () => {
  const TYPE = 'components/content-types/note.type.ts'
  const LEFT = join('.crombolo', 'publishing')

  /** Two of an administrator's: a property its type gains, and a page's text. */
  async function ready() {
    const s = await site({ sqliteFile: 'site.sqlite' })
    const memo = await s.page('note', 'Memo')
    const open = async (name: string) => {
      const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)
      return ((await made.json()) as { key: string }).key
    }
    const [types, texts] = [await open('Types'), await open('Texts')]
    const typeKey = (await new ContentTypeRepository(s.db).byAlias('note'))?.key
    const model = await s.admin.json<{ properties: Array<Record<string, unknown>> }>(
      `${V1}/document-type/${typeKey}`,
    )
    const extra = { id: crypto.randomUUID(), alias: 'extra', name: 'Extra', sortOrder: 9 }
    await s.ok(
      await s.call(
        s.admin,
        'PUT',
        `${V1}/document-type/${typeKey}`,
        { ...model, properties: [...model.properties, { ...model.properties[0], ...extra }] },
        types,
      ),
    )
    await s.ok(await s.edit(memo, 'Memo new', texts, s.admin))
    const { key } = await make(s, s.admin, 'January launch', [types, texts])
    return { s, memo, key, types, texts, at: inHours(3), file: join(s.root, 'site.sqlite') }
  }
  type All = Awaited<ReturnType<typeof ready>>

  async function stopped({ s, key, at, file }: All, when: 'before' | 'after', how: string) {
    await s.admin.db.close()
    const child = Bun.spawn(
      [
        process.execPath,
        join(import.meta.dir, 'support', 'stops-publishing.ts'),
        ...[s.root, file, when, how, `releases/${key}`, after(at).toISOString(), '2'],
      ],
      { stdout: 'pipe', stderr: 'pipe', env: { ...process.env } },
    )
    const said = `${await new Response(child.stdout).text()}${await new Response(child.stderr).text()}`
    await child.exited
    expect(child.signalCode, said).toBe('SIGKILL')
    expect(readFileSync(join(s.root, TYPE), 'utf8').includes('extra')).toBe(when === 'after')
    return another(s.root, file)
  }

  const state = async (admin: Harness, { s, memo, key, types, texts }: All) => {
    const { db } = admin.server
    const page = await admin.json<{ values: Array<{ alias: string; value: string }> }>(
      `${V1}/document/${memo}`,
    )
    const open = new WorkspaceRepository(db)
    const release = await new WorkspaceReleaseRepository(db).byKey(key)
    const changes = await db.q
      .selectFrom('content_transfer_run')
      .select('id')
      .where('name', '=', 'January launch')
      .execute()
    return {
      body: page.values.find((v) => v.alias === 'body')?.value,
      type: (await new ContentTypeRepository(db).byAlias('note'))?.properties.some(
        (p) => p.alias === 'extra',
      ),
      file: readFileSync(join(s.root, TYPE), 'utf8').includes('extra'),
      workspaces: [(await open.byKey(types))?.state, (await open.byKey(texts))?.state],
      release: release?.state,
      changes: changes.length,
      left: existsSync(join(s.root, LEFT)) ? readdirSync(join(s.root, LEFT)).length : 0,
    }
  }
  const NOTHING: Awaited<ReturnType<typeof state>> = {
    body: 'Memo first',
    type: false,
    file: false,
    workspaces: ['open', 'open'],
    release: 'open',
    changes: 0,
    left: 0,
  }
  const ALL: typeof NOTHING = {
    body: 'Memo new',
    type: true,
    file: true,
    workspaces: ['merged', 'merged'],
    release: 'published',
    changes: 1,
    left: 0,
  }

  test('before its commit: none of it is live, its time is kept, and it is published once', async () => {
    const all = await ready()
    const { s, key, at } = all
    await s.ok(await schedule(s, s.admin, key, at))
    const admin = await stopped(all, 'before', 'timer')
    expect(await state(admin, all)).toEqual(NOTHING)
    // The claim of the one that died holds for a while, then is another's.
    expect((await admin.server.runScheduledWorkspaces(after(at, 1))).published).toEqual([])
    await admin.server.db.q
      .updateTable('workspace_release')
      .set({ go_live_claimed_at: DbDate.toDb(new Date(Date.now() - 6 * MINUTE)) })
      .where('go_live_claim', 'is not', null)
      .execute()
    expect((await admin.server.runScheduledWorkspaces(after(at, 6))).published).toEqual([key])
    expect(await state(admin, all)).toEqual(ALL)
    expect((await admin.server.runScheduledWorkspaces(after(at, 7))).published).toEqual([])
  }, 90_000)

  test('after its commit: all of it is live, and it is not published again', async () => {
    const all = await ready()
    const { s, key, at } = all
    await s.ok(await schedule(s, s.admin, key, at))
    const admin = await stopped(all, 'after', 'timer')
    expect(await state(admin, all)).toEqual(ALL)
    const done = await admin.server.runScheduledWorkspaces(after(at, 6))
    expect([done.published, done.failed]).toEqual([[], []])
    expect(await state(admin, all)).toEqual(ALL)
  }, 90_000)

  test('published by hand, it is all live or none of it the same way', async () => {
    const all = await ready()
    const admin = await stopped(all, 'before', 'hand')
    expect(await state(admin, all)).toEqual(NOTHING)
    const again = await admin.call(`${API}/releases/${all.key}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    expect(again.status, await again.clone().text()).toBe(200)
    expect(await state(admin, all)).toEqual(ALL)
  }, 90_000)

  test('two servers at once publish it once', async () => {
    const all = await ready()
    const { s, key, at, file } = all
    await s.ok(await schedule(s, s.admin, key, at))
    const beside = await another(s.root, file)
    const done = await Promise.all([
      s.admin.server.runScheduledWorkspaces(after(at)),
      beside.server.runScheduledWorkspaces(after(at)),
    ])
    expect(done.flatMap((r) => r.published)).toEqual([key])
    expect(done.flatMap((r) => r.failed)).toEqual([])
    // Read by a server started since: the one that did not publish hears of it on its next poll.
    expect(await state(await another(s.root, file), all)).toEqual(ALL)
  }, 90_000)
})
