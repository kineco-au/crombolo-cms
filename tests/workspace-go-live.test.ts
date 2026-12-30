/**
 * Story 788: a workspace is given a time, takes no change while it waits, says what comes in its
 * way, and is published whole at that time as whoever set it, once.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  ApprovalNoticeRepository,
  ContentTypeRepository,
  DbDate,
  readAllWorkflows,
  WORKFLOWS_KEY,
  WorkspaceGoLiveRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { webhookPayload } from '../packages/server/src/webhooks.ts'
import {
  GO_LIVE_REASONS,
  lateBy,
  listedShort,
  saidOf,
} from '../packages/server/src/workspace-go-live.ts'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import {
  API,
  another,
  closeSites,
  type Shown,
  type Site,
  site,
  WORKSPACES,
} from './support/waiting-workspaces.ts'

afterEach(closeSites)

const HOUR = 3600_000
const MINUTE = 60_000
const inHours = (n: number) => new Date(Date.now() + n * HOUR)
const after = (at: Date, minutes = 0) => new Date(at.getTime() + minutes * MINUTE + 1000)

const post = (s: Site, who: Harness, path: string, body: unknown = {}) =>
  s.call(who, 'POST', `${WORKSPACES}/${path}`, body)

const schedule = (s: Site, who: Harness, key: string, at: Date, more: object = {}) =>
  post(s, who, `${key}/publish`, { at: at.toISOString(), ...more })

const run = (s: Site, now: Date) => s.admin.server.runScheduledWorkspaces(now)

/** "Sale", which changes Memo, a page no workflow covers, scheduled by the editor. */
async function scheduled(s: Site, at = inHours(3)) {
  const memo = await s.page('note', 'Memo')
  const key = await s.workspace('Sale', [[memo, 'Memo new']])
  await s.ok(await schedule(s, s.people.editor, key, at))
  return { memo, key, at }
}

const told = async (who: Harness) =>
  (
    await who.json<{
      items: Array<{ kind: string; reason?: string; workspace?: { key: string } }>
    }>(`${API}/inbox`)
  ).items.filter((i) => i.kind === 'cannot-publish' || i.kind === 'not-published')

const goLive = async (s: Site, key: string) => (await s.viewOf(key, s.admin)).goLive

const raised = async (s: Site) =>
  (
    await s.db.q
      .selectFrom('content_event')
      .select(['kind', 'facts'])
      .where('entity_type', '=', 'Workspace')
      .orderBy('occurred_at')
      .orderBy('create_date')
      .execute()
  ).map((e) => {
    const facts = JSON.parse(String(e.facts)) as { webhook?: Parameters<typeof webhookPayload>[0] }
    return {
      kind: String(e.kind),
      payload: facts.webhook
        ? (webhookPayload(facts.webhook, 'default' as never) as Record<string, unknown>)
        : undefined,
    }
  })

/** A workflow synced since, over this type. */
async function cover(s: Site, typeAlias: string, name: string) {
  const all = await readAllWorkflows(s.db)
  const [like] = all
  if (!like) throw new Error('No workflow is synced.')
  const text = JSON.stringify(like)
  const {
    alias,
    name: called,
    appliesTo,
  } = like.workflow as unknown as {
    alias: string
    name: string
    appliesTo: { contentTypes: string[] }
  }
  const made = JSON.parse(
    text
      .replaceAll(`"${alias}"`, '"notesReview"')
      .replaceAll(`"${called}"`, JSON.stringify(name))
      .replaceAll(`"${appliesTo.contentTypes[0]}"`, `"${typeAlias}"`),
  )
  await s.db.q
    .updateTable('key_value')
    .set({ value: JSON.stringify([...all, made]) })
    .where('key', '=', WORKFLOWS_KEY)
    .execute()
}

const lockOut = (s: Site, user: string, locked: boolean) =>
  s.db.q
    .updateTable('user_account')
    .set({ is_locked_out: s.db.dialect.boolValue(locked) as boolean })
    .where('key', '=', user.toLowerCase())
    .execute()

describe('what is said of a scheduled workspace', () => {
  test('a refusal said to one person is said of them to another', () => {
    expect(saidOf('Sam', 'You can’t publish News or Events')).toBe(
      'Sam can’t publish News or Events',
    )
    expect(saidOf('Sam', 'You may not delete the page "News".')).toBe(
      'Sam may not delete the page "News"',
    )
    expect(saidOf('Sam', 'No')).toBe('Sam can’t publish it')
  })

  test('long lists are cut, and a minute is on time', () => {
    expect(listedShort(['A'])).toBe('A')
    expect(listedShort(['A', 'B', 'C'])).toBe('A, B and C')
    expect(listedShort(['A', 'B', 'C', 'D'])).toBe('A, B and 2 more')
    const at = new Date('2027-01-04T08:00:00Z')
    expect(lateBy(at, new Date('2027-01-04T08:01:30Z'))).toBeUndefined()
    expect(lateBy(at, new Date('2027-01-04T08:20:00Z'))).toBe('20 minutes late')
  })
})

describe(`a scheduled workspace (${dialectUnderTest}, story 788)`, () => {
  test('takes no change while it waits, nothing of it is live a minute before, and all of it after', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const other = await s.page('note', 'Other')
    const key = await s.workspace('Sale', [
      [memo, 'Memo new'],
      [other, 'Other new'],
    ])
    const at = inHours(3)
    await s.ok(await schedule(s, s.people.editor, key, at))
    expect(await s.viewOf(key)).toMatchObject({
      state: 'open',
      sent: true,
      goLive: { at: at.toISOString(), state: 'scheduled', by: { name: 'editor@example.com' } },
    })
    for (const refused of [
      await s.edit(memo, 'Memo later', key),
      await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}/changes`, { page: memo }),
      await s.remote(s.people.editor, 'DELETE', `workspaces/${key}/changes`, { page: memo }),
      await s.call(s.people.editor, 'DELETE', `${WORKSPACES}/${key}`),
      await post(s, s.people.editor, `${key}/send`),
    ]) {
      expect(refused.status).toBe(409)
      expect(await refused.text()).toMatch(/[Ss]cheduled/)
    }
    // The publishing request a page of the site sends, and a comment is no change.
    const saved = await s.call(
      s.people.editor,
      'POST',
      `${API}/publishing/save-draft`,
      { page: memo, values: { body: 'Memo later' } },
      key,
    )
    expect(await saved.text()).toMatch(/[Ss]cheduled/)
    await s.ok(
      await s.call(
        s.people.editor,
        'POST',
        `${API}/comments`,
        { page: memo, text: 'Looks right', workspace: key },
        key,
      ),
    )
    await run(s, new Date(at.getTime() - MINUTE))
    expect((await s.inMain(memo)).body).toBe('Memo first')
    expect((await s.inMain(other)).body).toBe('Other first')
    expect((await run(s, after(at))).published).toEqual([key])
    expect(await s.inMain(memo)).toEqual({ body: 'Memo new', state: 'Published' })
    expect(await s.inMain(other)).toEqual({ body: 'Other new', state: 'Published' })
    expect((await s.viewOf(key)).state).toBe('published')
    // Run again, nothing more happens; on time, nobody is told.
    expect((await run(s, after(at, 5))).published).toEqual([])
    expect(await told(s.people.editor)).toEqual([])
  })

  test('a time in the past, or none that can be read, is refused and publishes nothing', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const key = await s.workspace('Sale', [[memo, 'Memo new']])
    for (const at of ['2001-01-01T00:00:00Z', 'soon', '', 5])
      expect((await post(s, s.people.editor, `${key}/publish`, { at })).status).toBe(400)
    expect((await s.viewOf(key)).state).toBe('open')
    expect((await s.inMain(memo)).body).toBe('Memo first')
  })

  test('a rehearsal says it could be, and schedules nothing', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const key = await s.workspace('Sale', [[memo, 'Memo new']])
    const answer = await s.ok(
      await schedule(s, s.people.editor, key, inHours(3), { rehearse: true }),
    )
    expect(await answer.json()).toMatchObject({ rehearsed: true })
    expect(await goLive(s, key)).toBeUndefined()
  })

  test('something in its way is said, and nothing is scheduled', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const key = await s.workspace('Sale', [[memo, 'Memo new']])
    await s.ok(await s.edit(memo, 'Memo main', undefined, s.admin))
    const refused = await schedule(s, s.people.editor, key, inHours(3))
    expect(refused.status).toBe(409)
    expect(await goLive(s, key)).toBeUndefined()
  })

  test('taken off, it is open as it was; given a new time, that is the one', async () => {
    const s = await site()
    const { memo, key, at } = await scheduled(s)
    const later = inHours(9)
    await s.ok(await schedule(s, s.people.editor, key, later))
    expect((await run(s, after(at))).published).toEqual([])
    expect((await s.inMain(memo)).body).toBe('Memo first')
    await s.ok(await post(s, s.people.editor, `${key}/unschedule`))
    expect(await s.viewOf(key)).toMatchObject({ sent: false })
    await s.ok(await s.edit(memo, 'Memo newer', key))
    expect((await run(s, after(later))).published).toEqual([])
    expect((await s.inMain(memo)).body).toBe('Memo first')
  })

  test('the change, the audit log and the event are its scheduler’s, saying it was scheduled', async () => {
    const s = await site()
    const { key, at } = await scheduled(s)
    await run(s, after(at, 20))
    const row = await s.db.q
      .selectFrom('content_transfer_run')
      .selectAll()
      .orderBy('started_at', 'desc')
      .executeTakeFirst()
    expect(JSON.stringify(row)).toContain(await s.keyOf(s.people.editor))
    const audits = await s.db.q.selectFrom('audit_entry').selectAll().execute()
    const said = audits.map((a) => JSON.stringify(a)).filter((a) => a.includes('Sale'))
    expect(said.join()).toContain('scheduled for')
    expect(said.join()).toContain('20 minutes late')
    // After those of the workspace the site's pages were made in.
    const events = (await raised(s)).slice(-3)
    expect(events.map((e) => e.kind)).toEqual([
      expect.stringContaining('opened'),
      'workspace-scheduled',
      expect.stringContaining('merged'),
    ])
    expect(events[1]?.payload).toMatchObject({ GoLiveAt: at.toISOString() })
    expect(JSON.stringify(events[1]?.payload).toLowerCase()).toContain(key)
    expect(events[2]?.payload).toMatchObject({ GoLiveAt: at.toISOString() })
    expect(await s.viewOf(key)).toMatchObject({
      wentLive: { at: at.toISOString(), by: { name: 'editor@example.com' } },
    })
  })
})

describe(`who may schedule a workspace (${dialectUnderTest}, story 788)`, () => {
  test('whoever may publish it sets, changes and removes the time, and the last to set it publishes it', async () => {
    const s = await site()
    const { key, at } = await scheduled(s)
    // Not in it, and in it without Publish.
    expect((await schedule(s, s.people.other, key, inHours(5))).status).toBe(404)
    expect((await post(s, s.people.other, `${key}/unschedule`)).status).toBe(404)
    await s.share(key, s.people.writer)
    for (const refused of [
      await schedule(s, s.people.writer, key, inHours(5)),
      await post(s, s.people.writer, `${key}/unschedule`),
      await s.remote(s.people.writer, 'POST', `workspaces/${key}/unschedule`),
      await s.remote(s.people.writer, 'POST', `workspaces/${key}/publish`, {
        at: inHours(5).toISOString(),
      }),
    ])
      expect(refused.status).toBe(403)
    expect(await goLive(s, key)).toMatchObject({ at: at.toISOString() })
    await s.share(key, s.people.other)
    const later = inHours(6)
    await s.ok(await schedule(s, s.people.other, key, later))
    expect(await goLive(s, key)).toMatchObject({ by: { name: 'other@example.com' } })
    await run(s, after(later))
    const row = await s.db.q
      .selectFrom('content_transfer_run')
      .selectAll()
      .orderBy('started_at', 'desc')
      .executeTakeFirst()
    expect(row?.applied_by).toBe(await s.keyOf(s.people.other))
  })

  test('an administrator not in it takes any time off', async () => {
    const s = await site()
    const { key } = await scheduled(s)
    await s.ok(await post(s, s.admin, `${key}/unschedule`))
    expect(await goLive(s, key)).toBeUndefined()
    expect((await raised(s)).at(-1)?.kind).toBe('workspace-unscheduled')
  })
})

describe(`what comes in its way (${dialectUnderTest}, story 788)`, () => {
  /** Checked as the timer does, long enough after the last check for the next. */
  const check = async (s: Site, key: string, minutes: number) => {
    await run(s, new Date(Date.now() + minutes * MINUTE))
    return goLive(s, key)
  }

  test('a change in Main: said within five minutes, told once, and cleared by itself', async () => {
    const s = await site()
    const { memo, key } = await scheduled(s)
    await s.ok(await s.edit(memo, 'Memo main', undefined, s.admin, true))
    const reason = 'Main has changed Memo since'
    expect(await check(s, key, 5)).toMatchObject({ state: 'cannot-publish', reason })
    expect(await told(s.people.editor)).toEqual([
      expect.objectContaining({ kind: 'cannot-publish', reason }),
    ])
    const mails = () => s.emails.filter((m) => m.subject?.startsWith('Sale can’t be published'))
    expect(mails()).toHaveLength(1)
    expect(await check(s, key, 10)).toMatchObject({ reason })
    expect(mails()).toHaveLength(1)
    expect((await raised(s)).filter((e) => e.kind === 'workspace-cannot-publish')).toHaveLength(1)
  })

  test('its scheduler loses a right, or can no longer sign in, and gets it back', async () => {
    const s = await site()
    const { key } = await scheduled(s)
    const editor = await s.keyOf(s.people.editor)
    await lockOut(s, editor, true)
    expect(await check(s, key, 5)).toMatchObject({ reason: 'editor@example.com can’t sign in' })
    await lockOut(s, editor, false)
    expect(await check(s, key, 10)).toMatchObject({ state: 'scheduled', reason: null })
    expect(await told(s.people.editor)).toEqual([])

    const groups = await s.db.q
      .selectFrom('user_group')
      .select(['id', 'alias'])
      .where('alias', 'in', ['editor', 'writer'])
      .execute()
    const id = (alias: string) => Number(groups.find((g) => g.alias === alias)?.id)
    const user = await s.db.q
      .selectFrom('user_account')
      .select('id')
      .where('key', '=', editor.toLowerCase())
      .executeTakeFirstOrThrow()
    const put = (group: number) =>
      s.db.q
        .updateTable('user_group_member')
        .set({ user_group_id: group })
        .where('user_id', '=', user.id)
        .execute()
    await put(id('writer'))
    expect(await check(s, key, 15)).toMatchObject({
      state: 'cannot-publish',
      reason: 'editor@example.com can’t publish Memo',
    })
    await put(id('editor'))
    expect(await check(s, key, 20)).toMatchObject({ state: 'scheduled', reason: null })
  })

  test('a workflow that has come to cover it', async () => {
    const s = await site()
    const { memo, key, at } = await scheduled(s)
    await cover(s, 'note', 'Notes review')
    expect(await check(s, key, 5)).toMatchObject({
      reason: GO_LIVE_REASONS.covered('Notes review'),
    })
    expect((await run(s, after(at))).published).toEqual([])
    expect((await s.inMain(memo)).body).toBe('Memo first')
    expect(await goLive(s, key)).toMatchObject({ state: 'not-published' })
  })

  test('something changed it all the same: it is not published', async () => {
    const s = await site()
    const { memo, key, at } = await scheduled(s)
    const workspace = await new WorkspaceRepository(s.db).byKey(key)
    await s.db.q
      .updateTable('property_value')
      .set({ text_value: 'Not what was scheduled' })
      .where('workspace_id', '=', workspace?.id as number)
      .where('text_value', '=', 'Memo new')
      .execute()
    expect((await run(s, after(at))).failed).toEqual([{ key, reason: GO_LIVE_REASONS.changed }])
    expect((await s.inMain(memo)).body).toBe('Memo first')
  })

  test('tried out whole an hour before, once, writing nothing', async () => {
    const s = await site()
    const { memo, key, at } = await scheduled(s)
    const trial = async () =>
      (await new WorkspaceRepository(s.db).byKey(key))?.goLive?.trial ?? null
    await run(s, new Date(at.getTime() - 90 * MINUTE))
    expect(await trial()).toBeNull()
    await run(s, new Date(at.getTime() - 50 * MINUTE))
    expect(await trial()).toBe('passed')
    expect((await s.inMain(memo)).body).toBe('Memo first')
    expect((await s.viewOf(key)).state).toBe('open')
    // Within the hour it is tried as it is scheduled.
    await s.ok(await schedule(s, s.people.editor, key, inHours(0.5)))
    expect(await trial()).toBe('passed')
  })
})

describe(`at its time (${dialectUnderTest}, story 788)`, () => {
  test('one that cannot be published stays put, says why, tells its scheduler, and is not tried again', async () => {
    const s = await site()
    const { memo, key, at } = await scheduled(s)
    await s.ok(await s.edit(memo, 'Memo main', undefined, s.admin, true))
    // Story 817: told of the draft as it is saved, and then that it was not published.
    for (let i = 0; i < 100 && (await goLive(s, key))?.state !== 'cannot-publish'; i++)
      await Bun.sleep(50)
    const reason = 'Main has changed Memo since'
    expect((await run(s, after(at))).failed).toEqual([{ key, reason }])
    expect(await s.viewOf(key)).toMatchObject({
      sent: true,
      goLive: { state: 'not-published', reason },
    })
    expect((await s.edit(memo, 'Memo later', key)).status).toBe(409)
    expect(await told(s.people.editor)).toEqual([
      expect.objectContaining({ kind: 'not-published', reason }),
    ])
    expect(s.emails.filter((m) => m.subject?.startsWith('Sale was not published'))).toHaveLength(1)
    expect((await raised(s)).at(-1)).toMatchObject({
      kind: 'workspace-not-published',
      payload: { Reason: reason },
    })
    await s.ok(await s.edit(memo, 'Memo first', undefined, s.admin))
    expect(await run(s, after(at, 10))).toMatchObject({ published: [], failed: [], checked: [] })
    // Its time taken off, it is settled in the workspace as any other.
    await s.ok(await post(s, s.people.editor, `${key}/unschedule`))
    expect(await told(s.people.editor)).toEqual([])
  })

  test('late within the hour it is published; later than that the site was down', async () => {
    const s = await site()
    const { memo, key, at } = await scheduled(s)
    const note = await s.page('note', 'Late')
    const second = await s.workspace('Later', [[note, 'Late new']])
    const sooner = new Date(at.getTime() - 20 * MINUTE)
    await s.ok(await schedule(s, s.people.editor, second, sooner))
    const done = await run(s, new Date(at.getTime() + 50 * MINUTE))
    expect(done).toMatchObject({
      published: [key],
      failed: [{ key: second, reason: 'the site was down' }],
    })
    expect((await s.inMain(memo)).body).toBe('Memo new')
    expect((await s.inMain(note)).body).toBe('Late first')
    // Published by hand after, by whoever presses it.
    await s.ok(await s.merge(s.people.editor, second))
    expect((await s.inMain(note)).body).toBe('Late new')
  })

  test('two at the same time are published apart, and one failing leaves the other live', async () => {
    const s = await site()
    const { memo, key, at } = await scheduled(s)
    const note = await s.page('note', 'Second')
    const second = await s.workspace('Second', [[note, 'Second new']])
    await s.ok(await schedule(s, s.people.editor, second, at))
    await s.ok(await s.edit(memo, 'Memo main', undefined, s.admin, true))
    const done = await run(s, after(at))
    expect([done.published, done.failed.map((f) => f.key)]).toEqual([[second], [key]])
    expect((await s.inMain(note)).body).toBe('Second new')
    expect((await s.inMain(memo)).body).toBe('Memo main')
  })

  test('claimed by one server; one that died with it is taken over, and its claim publishes nothing', async () => {
    const s = await site()
    const { memo, key, at } = await scheduled(s)
    const workspace = await new WorkspaceRepository(s.db).byKey(key)
    const id = workspace?.id as number
    const token = workspace?.goLive?.token as string
    const times = new WorkspaceGoLiveRepository(s.db)
    const stale = new Date(Date.now() - 5 * MINUTE)
    const dead = await times.claim(id, token, stale)
    expect(dead).toBeDefined()
    expect(await times.claim(id, token, stale)).toBeUndefined()
    expect((await run(s, after(at))).published).toEqual([])
    expect((await s.inMain(memo)).body).toBe('Memo first')
    await s.db.q
      .updateTable('workspace')
      .set({ go_live_claimed_at: DbDate.toDb(new Date(Date.now() - 10 * MINUTE)) })
      .where('id', '=', id)
      .execute()
    expect((await run(s, after(at))).published).toEqual([key])
    expect(await times.claimed(id, dead as string)).toBe(false)
    expect(await times.failed(id, dead as string, 'late')).toBe(false)
    expect((await s.viewOf(key)).state).toBe('published')
  })
})

describe(`a workspace a workflow covers (${dialectUnderTest}, story 788)`, () => {
  const sentFor = async (s: Site, at: Date) => {
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Launch', [[privacy, 'Privacy new']])
    await s.send(key, { at: at.toISOString() })
    return { privacy, key }
  }

  test('is scheduled only once approved, and then whole, as its sender', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Launch', [[privacy, 'Privacy new']])
    const at = inHours(3)
    expect((await schedule(s, s.people.editor, key, at)).status).toBe(409)
    await s.send(key, { at: at.toISOString() })
    // Waiting, its time is the request's: it is neither scheduled nor published at it.
    expect((await schedule(s, s.people.editor, key, at)).status).toBe(409)
    expect(await goLive(s, key)).toBeUndefined()
    const shown = await s.approve(s.people.legal, key)
    expect(shown).toMatchObject({ state: 'approved', publishAt: at.toISOString() })
    expect(await goLive(s, key)).toMatchObject({
      at: at.toISOString(),
      by: { name: 'editor@example.com' },
    })
    expect(await s.ready(s.people.editor)).toEqual([])
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
    expect((await run(s, after(at))).published).toEqual([key])
    expect(await s.inMain(privacy)).toEqual({ body: 'Privacy new', state: 'Published' })
    const { request, past } = await s.request(key)
    expect([request, past.map((r) => r.state)]).toEqual([null, ['published']])
  })

  test('sent for a time with every workflow skipped, it is scheduled and not published', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Launch', [[privacy, 'Privacy new']])
    const at = inHours(3)
    await s.send(key, { at: at.toISOString(), skip: ['legalReview'] })
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
    expect(await goLive(s, key)).toMatchObject({ at: at.toISOString(), state: 'scheduled' })
    expect((await run(s, after(at))).published).toEqual([key])
    expect((await s.inMain(privacy)).body).toBe('Privacy new')
  })

  test('approved after its time, the time goes and it waits', async () => {
    const s = await site()
    const { privacy, key } = await sentFor(s, inHours(3))
    await s.db.q
      .updateTable('workspace_request')
      .set({ publish_at: DbDate.toDb(new Date(Date.now() - MINUTE)) })
      .where('stands_in', 'is', null)
      .execute()
    expect((await s.approve(s.people.legal, key)).state).toBe('approved')
    expect(await goLive(s, key)).toBeUndefined()
    await run(s, inHours(4))
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
  })

  test('failed at its time it keeps its approvals, and is published by hand on them', async () => {
    const s = await site()
    const at = inHours(3)
    const { privacy, key } = await sentFor(s, at)
    await s.approve(s.people.legal, key)
    expect((await run(s, new Date(at.getTime() + 2 * HOUR))).failed).toHaveLength(1)
    expect((await s.request(key)).request).toMatchObject({ state: 'approved' })
    await s.ok(await s.merge(s.people.editor, key))
    expect((await s.inMain(privacy)).body).toBe('Privacy new')
  })

  test('taken off it is approved and waiting; opened to change, its time and approvals go', async () => {
    const s = await site()
    const at = inHours(3)
    const { privacy, key } = await sentFor(s, at)
    await s.approve(s.people.legal, key)
    await s.ok(await post(s, s.people.editor, `${key}/unschedule`))
    expect((await s.request(key)).request).toMatchObject({ state: 'approved', publishAt: null })
    expect((await s.edit(privacy, 'Privacy later', key)).status).toBe(409)
    await s.ok(await schedule(s, s.people.editor, key, at))
    await s.ok(await post(s, s.people.editor, `${key}/reopen`))
    expect(await s.viewOf(key)).toMatchObject({ sent: false })
    expect(await goLive(s, key)).toBeUndefined()
    expect((await run(s, after(at))).published).toEqual([])
    await s.ok(await s.edit(privacy, 'Privacy later', key))
  })

  test('what was approved is what is published: changed since, it is not', async () => {
    const s = await site()
    const at = inHours(3)
    const { privacy, key } = await sentFor(s, at)
    await s.approve(s.people.legal, key)
    const id = (await new WorkspaceRepository(s.db).byKey(key))?.id as number
    await s.db.q
      .updateTable('property_value')
      .set({ text_value: 'Never approved' })
      .where('workspace_id', '=', id)
      .where('text_value', '=', 'Privacy new')
      .execute()
    // By hand, by a new time, and at its time.
    expect((await s.merge(s.people.editor, key)).status).toBe(409)
    expect((await schedule(s, s.people.editor, key, inHours(5))).status).toBe(409)
    expect((await run(s, after(at))).failed).toEqual([
      { key, reason: GO_LIVE_REASONS.changedApproved },
    ])
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
  })
})

describe(`a server on 0.110.0 beside this one (${dialectUnderTest}, story 788)`, () => {
  const parts = async (s: Site) =>
    (
      await s.db.q
        .selectFrom('approval_request')
        .select(['workflow_key', 'state'])
        .where('workspace_request_id', 'is not', null)
        .execute()
    ).map((p) => ({ timed: p.workflow_key === 'crombolo:timed', state: p.state }))
  const waiting = async (s: Site) =>
    s.db.q.selectFrom('workspace_request').selectAll().where('state', '=', 'waiting').execute()

  test('never has the last approval of a request with a time, which is finished here', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Launch', [[privacy, 'Privacy new']])
    const at = inHours(3)
    await s.send(key, { at: at.toISOString() })
    expect((await parts(s)).filter((p) => p.timed)).toEqual([{ timed: true, state: 'scheduled' }])
    // As it decides the last real part: approved, and the request left waiting.
    const [real] = await s.db.q
      .selectFrom('approval_request')
      .select('id')
      .where('workflow_key', '!=', 'crombolo:timed')
      .where('state', '=', 'waiting')
      .execute()
    await s.db.q
      .updateTable('approval_request')
      .set({ state: 'approved', finished_at: DbDate.toDb(new Date(Date.now() - 10 * MINUTE)) })
      .where('id', '=', Number(real?.id))
      .execute()
    await run(s, new Date())
    expect(await goLive(s, key)).toMatchObject({ at: at.toISOString() })
    expect((await parts(s)).filter((p) => p.timed)).toEqual([])
    expect((await s.inMain(privacy)).body).toBe('Privacy first')
  })

  test('reads a scheduled workspace as one waiting for approval, which it leaves alone', async () => {
    const s = await site()
    const { key, at } = await scheduled(s)
    expect(await waiting(s)).toHaveLength(1)
    // Nothing here shows that stand-in.
    expect(await s.request(key)).toEqual({ request: null, past: [] })
    const listed = (await (await s.remote(s.admin, 'GET', 'approvals')).json()) as {
      workspaces: Shown[]
    }
    expect(listed.workspaces).toEqual([])
    // One it ended is put back.
    await s.db.q.updateTable('workspace_request').set({ state: 'withdrawn' }).execute()
    await run(s, new Date(Date.now() + 5 * MINUTE))
    expect(await waiting(s)).toHaveLength(1)
    await run(s, after(at))
    expect(await waiting(s)).toHaveLength(0)
  })

  test('approved and waiting stands in too, and goes when it is opened', async () => {
    const s = await site()
    const privacy = await s.page('policy', 'Privacy')
    const key = await s.workspace('Launch', [[privacy, 'Privacy new']])
    await s.send(key, { hold: true })
    await s.approve(s.people.legal, key)
    expect(await waiting(s)).toHaveLength(1)
    await s.ok(await post(s, s.people.editor, `${key}/reopen`))
    expect(await waiting(s)).toHaveLength(0)
  })
})

describe(`a page in a workspace has no time of its own (${dialectUnderTest}, story 788)`, () => {
  test('refused by the API and the publishing request, saying what to use', async () => {
    aboutMain('1122')
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const key = await s.workspace('Sale', [[memo, 'Memo new']])
    const time = inHours(3).toISOString()
    const byApi = await s.call(
      s.people.editor,
      'PUT',
      `${V1}/document/${memo}/publish`,
      { publishSchedules: [{ culture: null, schedule: { publishTime: time } }] },
      key,
    )
    expect(byApi.status).toBe(409)
    expect(await byApi.text()).toContain('Schedule the workspace instead.')
    const byRequest = (await (
      await s.call(
        s.people.editor,
        'POST',
        `${API}/publishing/schedule`,
        { page: memo, publishAt: time },
        key,
      )
    ).json()) as { outcome: string; reasons: string[] }
    expect(byRequest.outcome).toBe('refused')
    expect(byRequest.reasons.join()).toContain('Schedule the workspace instead.')
    // Main's own is as it was.
    await s.ok(
      await s.call(s.people.editor, 'PUT', `${V1}/document/${memo}/publish`, {
        publishSchedules: [{ culture: null, schedule: { publishTime: time } }],
      }),
    )
  })

  test('publishing a workspace by request takes a time', async () => {
    const s = await site()
    const memo = await s.page('note', 'Memo')
    const key = await s.workspace('Sale', [[memo, 'Memo new']])
    const at = inHours(3).toISOString()
    const ask = async (body: object) =>
      (await (
        await s.call(s.people.editor, 'POST', `${API}/publishing/workspace`, {
          workspace: key,
          ...body,
        })
      ).json()) as { outcome: string; at?: string; dryRun?: boolean; message?: string }
    expect(await ask({ publishAt: at, dryRun: true })).toMatchObject({
      outcome: 'scheduled',
      dryRun: true,
    })
    expect(await goLive(s, key)).toBeUndefined()
    expect(await ask({ publishAt: at })).toMatchObject({ outcome: 'scheduled', at })
    expect(await goLive(s, key)).toMatchObject({ at })
    expect((await ask({ publishAt: at, withoutApproval: 'Now' })).message).toContain(
      'leave out the time',
    )
    expect(await ask({})).toMatchObject({ outcome: 'done' })
    expect((await s.inMain(memo)).body).toBe('Memo new')
  })
})

test('a notice is told again for a new time', async () => {
  const s = await site()
  const { memo, key } = await scheduled(s)
  await s.ok(await s.edit(memo, 'Memo main', undefined, s.admin, true))
  await run(s, new Date(Date.now() + 5 * MINUTE))
  expect(await told(s.people.editor)).toHaveLength(1)
  await new ApprovalNoticeRepository(s.db).goLiveSettled(key)
  expect(await told(s.people.editor)).toHaveLength(0)
})

describe(`a server stopped halfway through publishing (${dialectUnderTest}, story 788)`, () => {
  const MEMO = 'components/content-types/note.type.ts'

  /** "Sale", an administrator's: a page's text, and a property its type gains. */
  async function ready() {
    const s = await site({ sqliteFile: 'site.sqlite' })
    const memo = await s.page('note', 'Memo')
    const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Sale' }), 201)
    const { key } = (await made.json()) as { key: string }
    const typeKey = (await new ContentTypeRepository(s.db).byAlias('note'))?.key
    const model = await (await s.call(s.admin, 'GET', `${V1}/document-type/${typeKey}`)).json()
    const { properties } = model as { properties: Array<Record<string, unknown>> }
    await s.ok(
      await s.call(
        s.admin,
        'PUT',
        `${V1}/document-type/${typeKey}`,
        {
          ...(model as object),
          properties: [
            ...properties,
            {
              ...properties[0],
              id: crypto.randomUUID(),
              alias: 'extra',
              name: 'Extra',
              sortOrder: 9,
            },
          ],
        },
        key,
      ),
    )
    await s.ok(await s.edit(memo, 'Memo new', key, s.admin))
    const at = inHours(3)
    return { s, memo, key, at, file: join(s.root, 'site.sqlite') }
  }

  /** Runs a server that dies in the publish, this one closed; answers one started after it. */
  async function stopped(
    { s, key, at, file }: Awaited<ReturnType<typeof ready>>,
    when: 'before' | 'after',
    how: 'timer' | 'hand',
  ) {
    await s.admin.db.close()
    const child = Bun.spawn(
      [
        process.execPath,
        join(import.meta.dir, 'support', 'stops-publishing.ts'),
        ...[s.root, file, when, how, key, after(at).toISOString()],
      ],
      { stdout: 'pipe', stderr: 'pipe', env: { ...process.env } },
    )
    const said = `${await new Response(child.stdout).text()}${await new Response(child.stderr).text()}`
    await child.exited
    expect(child.signalCode, said).toBe('SIGKILL')
    // Halfway: the type's file is written, whatever the database says.
    expect(readFileSync(join(s.root, MEMO), 'utf8')).toContain('extra')
    const admin = await another(s.root, file)
    return { admin, db: admin.server.db }
  }

  const state = async (admin: Harness, memo: string, key: string, root: string) => {
    const page = await admin.json<{ values: Array<{ alias: string; value: string }> }>(
      `${V1}/document/${memo}`,
    )
    const { db } = admin.server
    const changes = await db.q
      .selectFrom('content_transfer_run')
      .select('id')
      .where('workspace_key', '=', key.toLowerCase())
      .execute()
    return {
      body: page.values.find((v) => v.alias === 'body')?.value,
      type: (await new ContentTypeRepository(db).byAlias('note'))?.properties.some(
        (p) => p.alias === 'extra',
      ),
      file: readFileSync(join(root, MEMO), 'utf8').includes('extra'),
      state: (await new WorkspaceRepository(db).byKey(key))?.state,
      changes: changes.length,
    }
  }
  const NOTHING: Awaited<ReturnType<typeof state>> = {
    body: 'Memo first',
    type: false,
    file: false,
    state: 'open',
    changes: 0,
  }
  const ALL: Awaited<ReturnType<typeof state>> = {
    body: 'Memo new',
    type: true,
    file: true,
    state: 'merged',
    changes: 1,
  }
  const LEFT = join('.crombolo', 'publishing')
  const journals = (root: string) =>
    existsSync(join(root, LEFT)) ? readdirSync(join(root, LEFT)).length : 0

  test('before its commit: nothing is live, its time is kept, and it is published once', async () => {
    const all = await ready()
    const { s, memo, key, at } = all
    await s.ok(await schedule(s, s.admin, key, at))
    const { admin, db } = await stopped(all, 'before', 'timer')
    expect(await state(admin, memo, key, s.root)).toEqual(NOTHING)
    expect(journals(s.root)).toBe(0)
    // The claim of the one that died holds for a while, then is another's.
    expect((await admin.server.runScheduledWorkspaces(after(at, 1))).published).toEqual([])
    await db.q
      .updateTable('workspace')
      .set({ go_live_claimed_at: DbDate.toDb(new Date(Date.now() - 6 * MINUTE)) })
      .where('go_live_claim', 'is not', null)
      .execute()
    expect((await admin.server.runScheduledWorkspaces(after(at, 6))).published).toEqual([key])
    expect(await state(admin, memo, key, s.root)).toEqual(ALL)
    expect((await admin.server.runScheduledWorkspaces(after(at, 7))).published).toEqual([])
    expect(await state(admin, memo, key, s.root)).toEqual(ALL)
  }, 90_000)

  test('after its commit: all of it is live, and it is not published again', async () => {
    const all = await ready()
    const { s, memo, key, at } = all
    await s.ok(await schedule(s, s.admin, key, at))
    const { admin } = await stopped(all, 'after', 'timer')
    expect(await state(admin, memo, key, s.root)).toEqual(ALL)
    expect(journals(s.root)).toBe(0)
    const done = await admin.server.runScheduledWorkspaces(after(at, 6))
    expect([done.published, done.failed]).toEqual([[], []])
    expect(await state(admin, memo, key, s.root)).toEqual(ALL)
  }, 90_000)

  test('between two for the same minute: each is published once, in order (story 789)', async () => {
    for (const when of ['before', 'after'] as const) {
      const all = await ready()
      const { s, memo, key, at } = all
      await s.ok(await schedule(s, s.admin, key, at))
      const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Second' }), 201)
      const { key: second } = (await made.json()) as { key: string }
      await s.ok(await s.edit(memo, 'Memo last', second, s.admin))
      const asked = await schedule(s, s.admin, second, at)
      expect(asked.status).toBe(409)
      const { conflicts } = (await asked.json()) as { conflicts: Array<{ id: string }> }
      const answers = Object.fromEntries(conflicts.map((c) => [c.id, 'mine']))
      await s.ok(await schedule(s, s.admin, second, at, { answers }))
      const { admin, db } = await stopped(all, when, 'timer')
      await db.q
        .updateTable('workspace')
        .set({ go_live_claimed_at: DbDate.toDb(new Date(Date.now() - 6 * MINUTE)) })
        .where('go_live_claim', 'is not', null)
        .execute()
      expect((await admin.server.runScheduledWorkspaces(after(at, 6))).published).toEqual(
        when === 'before' ? [key, second] : [second],
      )
      expect((await admin.server.runScheduledWorkspaces(after(at, 7))).published).toEqual([])
      expect(await state(admin, memo, key, s.root)).toEqual({ ...ALL, body: 'Memo last' })
    }
  }, 90_000)

  test('published by hand, it is all live or none of it the same way', async () => {
    const all = await ready()
    const { s, memo, key } = all
    const { admin } = await stopped(all, 'before', 'hand')
    expect(await state(admin, memo, key, s.root)).toEqual(NOTHING)
    expect(journals(s.root)).toBe(0)
    const again = await admin.call(`${WORKSPACES}/${key}/publish`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{}',
    })
    expect(again.status, await again.clone().text()).toBe(200)
    expect(await state(admin, memo, key, s.root)).toEqual(ALL)
  }, 90_000)

  test('two servers at once publish it once', async () => {
    const all = await ready()
    const { s, memo, key, at, file } = all
    await s.ok(await schedule(s, s.admin, key, at))
    const beside = await another(s.root, file)
    const runs = await Promise.all([
      s.admin.server.runScheduledWorkspaces(after(at)),
      beside.server.runScheduledWorkspaces(after(at)),
    ])
    expect(runs.flatMap((r) => r.published)).toEqual([key])
    expect(runs.flatMap((r) => r.failed)).toEqual([])
    expect(await state(s.admin, memo, key, s.root)).toEqual(ALL)
  }, 90_000)
})
