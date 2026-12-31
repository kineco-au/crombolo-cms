/**
 * Story 1122: at the upgrade each time a page or a Library item has of its own becomes a change
 * scheduled for it, and a time set on a page in a workspace is taken off and its owner told.
 */
import { afterEach, beforeEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { type Db, UserRepository, type Workspace, WorkspaceRepository } from '@crombolo/data'
import { draftsToMove, settleMain } from '../packages/server/src/main-settled.ts'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, V1 } from './support/harness.ts'
import { libraryInMain } from './support/in-main.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import { timeHeldInWorkspace, timesInMain, timesLeft } from './support/page-times.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
const open: Array<{ close(): Promise<void> }> = []
beforeEach(() => aboutMain('1123'))
afterEach(async () => {
  await closeSites()
  while (open.length > 0) await open.pop()?.close()
}, 30_000)

const HOUR = 3600_000
const inHours = (n: number) => new Date(Math.floor(Date.now() / 1000) * 1000 + n * HOUR)
const after = (at: Date) => new Date(at.getTime() + 1000)

const settle = (h: Harness, more: Partial<Parameters<typeof settleMain>[1]> = {}) =>
  settleMain(h.server.db, { config: h.server.config, ...more })
/** The changes made of times, in the order they go. */
const made = async (db: Db): Promise<Workspace[]> =>
  (await new WorkspaceRepository(db).all())
    .filter((w) => w.movedFromMain?.what === 'times')
    .sort((a, b) => (a.goLive?.at.getTime() ?? 0) - (b.goLive?.at.getTime() ?? 0))
const only = async (db: Db) => {
  const all = await made(db)
  expect(all).toHaveLength(1)
  return all[0] as Workspace
}
const run = (h: Harness, now: Date) => h.server.runScheduledWorkspaces(now)

/** Settles Main, which does what was said it would, and leaves no draft and no time. */
async function settled(h: Harness) {
  const said = await draftsToMove(h.server.db)
  const result = await settle(h)
  expect(result.left).toEqual([])
  expect(result.scheduled).toHaveLength(said.scheduled)
  expect(result.moved).toBe(said.drafts)
  expect(await timesLeft(h.server.db)).toBe(0)
  expect(await draftsToMove(h.server.db)).toEqual({
    drafts: 0,
    workspaces: 0,
    scheduled: 0,
    timesOff: [],
  })
  await expectUndamaged(h)
  return result
}

const save = async (s: Site, page: string, who: Harness, body: string, name = 'Offers') =>
  s.ok(
    await s.call(who, 'PUT', `${V1}/document/${page}`, {
      template: null,
      values: [{ alias: 'body', culture: null, segment: null, value: body }],
      variants: [{ culture: null, segment: null, name }],
    }),
  )
const down = async (s: Site, page: string) =>
  s.ok(await s.call(s.admin, 'PUT', `${V1}/document/${page}/unpublish`, { cultures: null }))
const who = async (s: Site, h: Harness) => ({
  key: await s.keyOf(h),
  name: (await h.json<{ name: string }>(`${V1}/user/current`)).name,
})
const start = async () => {
  const s = await site({ writesMain: '1123' })
  return { s, db: s.db, page: await s.page('note', 'Offers') }
}
const told = async (h: Harness) =>
  (
    await h.json<{
      items: Array<{
        kind: string
        reason: string
        goLiveAt: string
        workspace?: { name: string }
        page?: { name: string }
      }>
    }>(`${BACKOFFICE}/crombolo/api/inbox`)
  ).items.filter((item) => item.kind === 'time-removed')

describe(`a time a page had of its own, at the upgrade (${dialectUnderTest}, story 1122)`, () => {
  test('to publish takes the draft of a page live already with it', async () => {
    const { s, db, page } = await start()
    await save(s, page, s.people.editor, 'draft')
    const at = inHours(5)
    await timesInMain(db, page, { publish: at }, await who(s, s.people.other))
    expect(await settled(s.admin)).toMatchObject({ moved: 0, workspaces: [] })
    const change = await only(db)
    expect(change).toMatchObject({
      name: 'Offers',
      changeOnly: true,
      ownerKey: await s.keyOf(s.people.other),
      goLive: { at, state: 'scheduled', by: await s.keyOf(s.people.other) },
    })
    expect(await s.inMain(page)).toEqual({ body: 'Offers first', state: 'Published' })
    expect((await run(s.admin, after(at))).published).toEqual([change.key])
    expect(await s.inMain(page)).toEqual({ body: 'draft', state: 'Published' })
  })

  test('to publish brings a page back where it is down, set by whoever saved it last', async () => {
    const { s, db, page } = await start()
    await down(s, page)
    await save(s, page, s.people.editor, 'new')
    const at = inHours(5)
    await timesInMain(db, page, { publish: at })
    await settled(s.admin)
    const change = await only(db)
    expect(change.goLive?.by).toBe(await s.keyOf(s.people.editor))
    expect(await run(s.admin, after(at))).toMatchObject({ published: [change.key], failed: [] })
    expect(await s.inMain(page)).toEqual({ body: 'new', state: 'Published' })
  })

  test('to unpublish takes the page down, and its draft goes where drafts go', async () => {
    const { s, db, page } = await start()
    await save(s, page, s.people.editor, 'draft')
    const at = inHours(5)
    await timesInMain(db, page, { unpublish: at })
    expect(await settled(s.admin)).toMatchObject({ moved: 1 })
    const change = await only(db)
    expect((await run(s.admin, after(at))).published).toEqual([change.key])
    expect(await s.inMain(page)).toMatchObject({ body: 'Offers first', state: 'Draft' })
  })

  test('both, on a page that is down, is one change with a time to unpublish', async () => {
    const { s, db, page } = await start()
    await down(s, page)
    const [at, until] = [inHours(5), inHours(9)]
    await timesInMain(db, page, { publish: at, unpublish: until }, await who(s, s.people.editor))
    await settled(s.admin)
    expect((await only(db)).until?.at).toEqual(until)
    await run(s.admin, after(at))
    expect((await s.inMain(page)).state).toBe('Published')
    await run(s.admin, after(until))
    expect((await s.inMain(page)).state).toBe('Draft')
  })

  test('both, on one that is live, is a second change that takes it down', async () => {
    const { s, db, page } = await start()
    await save(s, page, s.people.editor, 'draft')
    const [at, until] = [inHours(5), inHours(9)]
    await timesInMain(db, page, { publish: at, unpublish: until })
    await settled(s.admin)
    const [first, second] = await made(db)
    expect([first?.name, second?.name]).toEqual(['Offers', 'Offers, until'])
    expect((await run(s.admin, after(at))).published).toEqual([first?.key as string])
    expect(await s.inMain(page)).toEqual({ body: 'draft', state: 'Published' })
    expect((await run(s.admin, after(until))).published).toEqual([second?.key as string])
    expect((await s.inMain(page)).state).toBe('Draft')
  })

  test('up to an hour ago is published late, and one before that is not and says so', async () => {
    const { s, db, page } = await start()
    await save(s, page, s.people.editor, 'draft')
    const about = await s.page('note', 'About')
    await save(s, about, s.people.editor, 'about draft', 'About')
    await timesInMain(db, page, { publish: new Date(Date.now() - HOUR / 2) })
    await timesInMain(db, about, { publish: new Date(Date.now() - 24 * HOUR) })
    await settled(s.admin)
    const { published, failed } = await run(s.admin, new Date())
    expect([published.length, failed.length]).toEqual([1, 1])
    expect((await s.inMain(page)).body).toBe('draft')
    expect((await s.inMain(about)).body).toBe('About first')
    const left = (await made(db)).find((w) => w.name === 'About')
    expect(left?.goLive).toMatchObject({ state: 'failed', reason: expect.any(String) })
  })

  test('set by someone who has left says so, and an administrator can schedule it', async () => {
    const { s, db, page } = await start()
    await save(s, page, s.people.editor, 'draft')
    const setter = await who(s, s.people.other)
    const at = inHours(5)
    await timesInMain(db, page, { publish: at }, setter)
    await new UserRepository(db).delete(setter.key)
    await settled(s.admin)
    const change = await only(db)
    expect(change.goLive?.by).toBe(setter.key)
    expect(change.ownerKey).toBe(await s.keyOf(s.admin))
    await run(s.admin, new Date(Date.now() + HOUR))
    expect((await only(db)).goLive?.reason).toContain('sign in')
    await s.ok(await s.merge(s.admin, change.key, { at: at.toISOString() }))
    expect((await run(s.admin, after(at))).published).toEqual([change.key])
  })

  test('of a page a workflow covers goes live with no approval at that time, and at no other', async () => {
    const s = await site({ writesMain: '1123' })
    const page = await s.page('policy', 'Terms')
    const at = inHours(5)
    await down(s, page)
    await timesInMain(s.db, page, { publish: at }, await who(s, s.people.editor))
    await settled(s.admin)
    const change = await only(s.db)
    const sooner = await s.merge(s.people.editor, change.key, { at: inHours(2).toISOString() })
    expect(sooner.status).toBe(409)
    expect((await run(s.admin, after(at))).published).toEqual([change.key])
    expect((await s.inMain(page)).state).toBe('Published')
  })

  test('that meets a scheduled workspace of the same page says so', async () => {
    const { s, db, page } = await start()
    const key = await s.workspace('Spring', [[page, 'Offers spring']])
    await s.ok(await s.merge(s.people.editor, key, { at: inHours(3).toISOString() }))
    await s.ok(await s.edit(page, 'Offers draft', undefined, s.people.other, true))
    await timesInMain(db, page, { publish: inHours(5) })
    await settled(s.admin)
    await run(s.admin, new Date(Date.now() + HOUR))
    expect((await only(db)).goLive?.reason).toContain('Offers')
  })

  test('is moved once however often it is stopped and run again', async () => {
    const { s, db, page } = await start()
    await save(s, page, s.people.editor, 'draft')
    await timesInMain(db, page, { publish: inHours(5) })
    const stopped = await settle(s.admin, {
      beforeCommit: () => {
        throw new Error('The server stopped.')
      },
    })
    expect(stopped.left).toMatchObject([{ key: page, reason: 'The server stopped.' }])
    expect(await made(db)).toEqual([])
    expect(await timesLeft(db)).toBe(1)
    await Promise.all([settle(s.admin), settle(s.admin)])
    await only(db)
    expect((await settle(s.admin)).scheduled).toEqual([])
  })

  test('of a page in the recycle bin is taken off, and whoever set it is told', async () => {
    const { s, db, page } = await start()
    const at = inHours(5)
    await timesInMain(db, page, { publish: at }, await who(s, s.people.editor))
    await s.ok(await s.call(s.admin, 'PUT', `${V1}/document/${page}/move-to-recycle-bin`))
    expect((await settled(s.admin)).timesOff).toHaveLength(1)
    expect(await made(db)).toEqual([])
    expect(await told(s.people.editor)).toMatchObject([
      {
        page: { name: 'Offers' },
        reason: '“Offers” was to go live on',
        goLiveAt: at.toISOString(),
      },
    ])
  })

  test('is told of once, with the drafts', async () => {
    const { s, db, page } = await start()
    await timesInMain(db, page, { unpublish: inHours(5) }, await who(s, s.people.editor))
    await save(s, await s.page('note', 'About'), s.people.editor, 'draft', 'About')
    await settled(s.admin)
    const moved = () =>
      s.people.editor.json<{ scheduled: number; workspaces: unknown[] }>(`${WORKSPACES}/moved`)
    expect(await moved()).toMatchObject({ scheduled: 1, workspaces: [{ items: 1 }] })
    await s.ok(await s.call(s.people.editor, 'POST', `${WORKSPACES}/moved`), 204)
    expect(await moved()).toEqual({ scheduled: 0, workspaces: [] })
  })

  test('of a Library item is moved as a page’s is, with its time to unpublish', async () => {
    const s = await languageSite({ writesMain: '1123', varies: false, workspaces: true })
    open.push(s)
    const [key] = (await libraryInMain(s.h, [
      { type: 'hours', name: 'Hours', values: { title: 'Nine to five' } },
    ])) as [string]
    const response = await s.h.put(`${V1}/element/${key}/unpublish`, { cultures: null })
    expect(response.status, await response.clone().text()).toBe(200)
    const [at, until] = [inHours(5), inHours(9)]
    await timesInMain(s.db, key, { publish: at, unpublish: until })
    await settled(s.h)
    const state = async () =>
      (await s.h.json<{ variants: Array<{ state: string }> }>(`${V1}/element/${key}`)).variants[0]
        ?.state
    const change = await only(s.db)
    expect((await run(s.h, after(at))).published).toEqual([change.key])
    expect(await state()).toBe('Published')
    await run(s.h, after(until))
    expect(await state()).not.toBe('Published')
  })

  test('languages with different times get a change each, and one with none keeps its draft apart', async () => {
    const s = await languageSite({ writesMain: '1123', varies: true, workspaces: true })
    open.push(s)
    const names = { [EN]: 'Home', [DA]: 'Hjem' }
    const home = await s.create(names, { [EN]: 'Welcome', [DA]: 'Velkommen' })
    await s.publish(home, [EN, DA])
    await s.save(home, names, { [EN]: 'Hi', [DA]: 'Hej' })
    const titles = async () => {
      const page = await s.h.json<{
        values: Array<{ alias: string; culture: string | null; value: unknown }>
      }>(`${V1}/document/${home}`)
      return Object.fromEntries(
        page.values.filter((v) => v.alias === 'title').map((v) => [v.culture, v.value]),
      )
    }
    const [first, second] = [inHours(5), inHours(9)]
    await timesInMain(s.db, home, [
      { culture: EN, publish: second },
      { culture: DA, publish: first },
    ])
    expect(await settled(s.h)).toMatchObject({ moved: 0 })
    const [danish, english] = await made(s.db)
    expect((await run(s.h, after(first))).published).toEqual([danish?.key as string])
    expect(await titles()).toEqual({ [EN]: 'Welcome', [DA]: 'Hej' })
    expect((await run(s.h, after(second))).published).toEqual([english?.key as string])
    expect(await titles()).toEqual({ [EN]: 'Hi', [DA]: 'Hej' })
    await s.save(home, names, { [EN]: 'Again', [DA]: 'Igen' })
    await timesInMain(s.db, home, { culture: DA, publish: inHours(12) })
    expect(await settled(s.h)).toMatchObject({ moved: 1, scheduled: [expect.any(String)] })
  })
})

describe(`a time set on a page in a workspace, at the upgrade (${dialectUnderTest}, story 1122)`, () => {
  test('is taken off once, its owner told, and nothing goes live by it', async () => {
    const { s, db, page } = await start()
    const key = await s.workspace('Spring', [[page, 'Offers spring']])
    const at = inHours(5)
    await timeHeldInWorkspace(db, key, page, at)
    expect((await draftsToMove(db)).timesOff).toMatchObject([
      { name: 'Offers', does: 'publish', at, workspace: { key, name: 'Spring' } },
    ])
    expect((await settled(s.admin)).timesOff).toHaveLength(1)
    expect(await told(s.people.editor)).toMatchObject([
      {
        workspace: { name: 'Spring' },
        reason: '“Offers” was to go live on',
        goLiveAt: at.toISOString(),
      },
    ])
    expect((await settle(s.admin)).timesOff).toEqual([])
    expect(await told(s.people.editor)).toHaveLength(1)
    expect(await told(s.admin)).toEqual([])
    expect((await run(s.admin, after(at))).published).toEqual([])
    expect((await s.inMain(page)).body).toBe('Offers first')
  })

  test('is told to the administrators where its owner has left', async () => {
    const { s, db, page } = await start()
    const key = await s.workspace('Spring', [[page, 'Offers spring']])
    await timeHeldInWorkspace(db, key, page, inHours(5), null, 'unpublish')
    await new UserRepository(db).setApproved([await s.keyOf(s.people.editor)], false)
    await settled(s.admin)
    expect(await told(s.admin)).toMatchObject([{ reason: '“Offers” was to come down on' }])
  })
})
