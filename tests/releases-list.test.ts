/**
 * Story 791: what is scheduled in one list, releases and workspaces, in its order, with what needs
 * attention first and counted; what was published, in pages; and nothing of a workspace to someone
 * who may not open it but whose it is.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import type { ListedRow, PublishedRow } from '../packages/server/src/releases-list.ts'
import { dialectUnderTest } from './support/db.ts'
import type { Harness } from './support/harness.ts'
import { make, RELEASES, releaseCall } from './support/releases.ts'
import { closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

afterEach(closeSites)

const HOUR = 3600_000
const inHours = (n: number) => new Date(Date.now() + n * HOUR)
const after = (at: Date) => new Date(at.getTime() + 1000)
const run = (s: Site, now: Date) => s.admin.server.runScheduledWorkspaces(now)

const coming = async (who: Harness) =>
  (await who.json<{ items: ListedRow[] }>(`${RELEASES}/coming-up`)).items
const stuck = async (who: Harness) => (await who.json<{ total: number }>(`${RELEASES}/stuck`)).total
const published = (who: Harness, query = '') =>
  who.json<{ total: number; items: PublishedRow[] }>(`${RELEASES}/published${query}`)

const alone = async (s: Site, key: string, at: Date, who = s.people.editor) =>
  s.ok(await s.merge(who, key, { at: at.toISOString() }))
const timed = async (s: Site, key: string, at: Date) =>
  s.ok(await releaseCall(s, s.people.editor, 'POST', `${key}/publish`, { at: at.toISOString() }))
const offered = (rows: ListedRow[]) =>
  rows.map((r) => [r.name ?? r.owner, r.mayPublish, r.mayUnschedule])

/** A workspace in which a page of its own is changed. */
async function changed(s: Site, name: string, type = 'note') {
  const page = await s.page(type, `${name} page`)
  return { page, key: await s.workspace(name, [[page, `${name} new`]]) }
}

const told = async (s: Site) =>
  (
    await s.db.q
      .selectFrom('cache_instruction')
      .select('payload')
      .where('kind', '=', 'inbox')
      .execute()
  ).filter((row) => String(row.payload).includes('releases')).length

describe(`what is scheduled (${dialectUnderTest}, story 791)`, () => {
  test('is listed soonest first, then the releases that are not, each workspace once', async () => {
    const s = await site()
    expect(await coming(s.people.editor)).toEqual([])
    const [sale, spring, menu, terms, offers] = [
      await changed(s, 'Sale'),
      await changed(s, 'Spring'),
      await changed(s, 'Menu'),
      await changed(s, 'Terms', 'policy'),
      await changed(s, 'Offers'),
    ]
    const ready = await make(s, s.people.editor, 'Store refresh', [offers.key])
    await make(s, s.people.editor, 'Easter campaign', [terms.key])
    await make(s, s.people.editor, 'Autumn')
    const launch = await make(s, s.people.editor, 'January launch', [sale.key, spring.key])
    await alone(s, menu.key, inHours(5))
    await timed(s, launch.key, inHours(3))
    const rows = await coming(s.people.editor)
    expect(rows.map((r) => [r.kind, r.name, r.state])).toEqual([
      ['release', 'January launch', 'scheduled'],
      ['workspace', 'Menu', 'scheduled'],
      ['release', 'Autumn', 'empty'],
      ['release', 'Easter campaign', 'waiting'],
      ['release', 'Store refresh', 'ready'],
    ])
    expect(rows[0]).toMatchObject({
      changes: 2,
      workspaces: [
        { key: sale.key, name: 'Sale', changes: 1 },
        { key: spring.key, name: 'Spring', changes: 1 },
      ],
      goLive: { by: { name: 'editor@example.com' }, reason: null },
    })
    expect(rows[1]).toMatchObject({ key: menu.key, owner: 'editor@example.com', changes: 1 })
    expect(rows[3]).toMatchObject({ waiting: 1, mayPublish: false, mayUnschedule: false })
    // The same over the remote protocol.
    const remote = await s.ok(await s.remote(s.people.editor, 'GET', 'releases/coming-up'))
    expect(await remote.json()).toEqual({ items: rows })
    // Published now, a scheduled one is no longer coming.
    await s.ok(await releaseCall(s, s.people.editor, 'POST', `${ready.key}/publish`))
    expect((await coming(s.people.editor)).map((r) => r.name)).not.toContain('Store refresh')
  }, 30_000)

  test('is offered to whoever may do it, and to nobody else', async () => {
    const s = await site()
    const [sale, menu, offers] = [
      await changed(s, 'Sale'),
      await changed(s, 'Menu'),
      await changed(s, 'Offers'),
    ]
    const launch = await make(s, s.people.editor, 'January launch', [sale.key])
    await make(s, s.people.editor, 'Store refresh', [offers.key])
    await timed(s, launch.key, inHours(3))
    await alone(s, menu.key, inHours(5))
    const all = (menuName: string, may: boolean) => [
      ['January launch', may, may],
      [menuName, may, may],
      ['Store refresh', may, false],
    ]
    expect(offered(await coming(s.people.editor))).toEqual(all('Menu', true))
    expect(offered(await coming(s.admin))).toEqual(all('Menu', true))
    expect(offered(await coming(s.people.other))).toEqual(all('editor@example.com', false))
    // In it, but without the right to publish what it changes.
    await s.share(sale.key, s.people.writer)
    await s.share(offers.key, s.people.writer)
    const writers = offered(await coming(s.people.writer))
    expect(writers[0]).toEqual(['January launch', false, false])
    expect(writers[2]).toEqual(['Store refresh', false, false])
  }, 30_000)

  test('one that can’t be, or was not, published is first, says why, and is counted', async () => {
    const s = await site()
    const [sale, menu, spring] = [
      await changed(s, 'Sale'),
      await changed(s, 'Menu'),
      await changed(s, 'Spring'),
    ]
    const launch = await make(s, s.people.editor, 'January launch', [sale.key])
    const [at, first] = [inHours(9), inHours(2)]
    await alone(s, spring.key, first)
    await alone(s, menu.key, at)
    await timed(s, launch.key, at)
    expect(await stuck(s.people.editor)).toBe(0)
    const before = await told(s)
    const goesAhead = async (page: string) =>
      s.ok(await s.edit(page, 'Changed in Main', undefined, s.admin, true))
    await goesAhead(menu.page)
    await goesAhead(sale.page)
    await run(s, new Date(Date.now() + 5 * 60_000))
    const rows = await coming(s.people.editor)
    expect(rows.map((r) => [r.name, r.state])).toEqual([
      ['Menu', 'cannot-publish'],
      ['January launch', 'cannot-publish'],
      ['Spring', 'scheduled'],
    ])
    expect(rows[0]?.goLive?.reason).toContain('Main has changed')
    expect(rows[1]?.goLive?.reason).toContain('Sale: Main has changed')
    expect([await stuck(s.people.editor), await stuck(s.admin)]).toEqual([2, 2])
    expect(await stuck(s.people.other)).toBe(0)
    expect(await told(s)).toBeGreaterThan(before)
    await run(s, after(first))
    await run(s, after(at))
    expect((await coming(s.people.editor)).map((r) => [r.name, r.state])).toEqual([
      ['Menu', 'not-published'],
      ['January launch', 'not-published'],
    ])
    expect(await stuck(s.people.editor)).toBe(2)
    // Taken off its time, it needs nothing.
    await s.ok(await s.call(s.people.editor, 'POST', `${WORKSPACES}/${menu.key}/unschedule`, {}))
    expect(await stuck(s.people.editor)).toBe(1)
  }, 30_000)

  test('a workspace someone may not open is whose it is, in every answer', async () => {
    const s = await site()
    const [secret, hush, calm] = [
      await changed(s, 'Secretsale'),
      await changed(s, 'Hushmenu'),
      await changed(s, 'Calmnews'),
    ]
    const launch = await make(s, s.people.editor, 'January launch', [secret.key])
    await make(s, s.people.editor, 'Store refresh', [calm.key])
    const at = inHours(3)
    await alone(s, hush.key, at)
    await timed(s, launch.key, at)
    const names = /Secretsale|Hushmenu|Calmnews/
    const nothingSaid = async () => {
      for (const what of ['coming-up', 'stuck', 'published', '']) {
        const path = what ? `${RELEASES}/${what}` : RELEASES
        const said = await (await s.call(s.people.other, 'GET', path)).text()
        const over = await s.remote(s.people.other, 'GET', what ? `releases/${what}` : 'releases')
        for (const text of [said, await over.text()]) {
          expect(text, what).not.toMatch(names)
          for (const { key } of [secret, hush, calm]) expect(text, what).not.toContain(key)
        }
      }
    }
    await nothingSaid()
    const row = (await coming(s.people.other)).find((r) => r.kind === 'workspace')
    expect(row).toMatchObject({ owner: 'editor@example.com', changes: 1, state: 'scheduled' })
    expect(row).not.toHaveProperty('name')
    // In its way, and then not published: why is not said, as it names what is changed.
    for (const page of [secret.page, hush.page])
      await s.ok(await s.edit(page, 'Changed in Main', undefined, s.admin, true))
    await run(s, new Date(Date.now() + 5 * 60_000))
    await nothingSaid()
    expect(
      (await coming(s.people.other)).find((r) => r.kind === 'workspace')?.goLive?.reason,
    ).toBeNull()
    await run(s, after(at))
    await nothingSaid()
    // Published at its time, it stays whose it is.
    const [calmer, again] = [await changed(s, 'Hushmenu two'), inHours(4)]
    await alone(s, calmer.key, again)
    await run(s, after(again))
    await nothingSaid()
    expect((await published(s.people.other)).items).toEqual([
      expect.objectContaining({ kind: 'workspace', owner: 'editor@example.com', changes: 1 }),
    ])
  }, 30_000)

  test('an open back office is told of each change to it', async () => {
    const s = await site()
    const { key, page } = await changed(s, 'Sale')
    const steps = async (work: () => Promise<unknown>) => {
      const before = await told(s)
      await work()
      return (await told(s)) - before
    }
    expect(await steps(() => alone(s, key, inHours(3)))).toBeGreaterThan(0)
    const now = new Date(Date.now() + 5 * 60_000)
    expect(await steps(() => run(s, now))).toBe(0)
    // Story 817: told of the draft as it is saved, or at the next run.
    expect(
      await steps(async () => {
        await s.ok(await s.edit(page, 'Changed in Main', undefined, s.admin, true))
        await run(s, new Date(now.getTime() + 5 * 60_000))
      }),
    ).toBeGreaterThan(0)
    const unscheduled = () => s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/unschedule`, {})
    expect(await steps(unscheduled)).toBeGreaterThan(0)
    expect(await steps(() => make(s, s.people.editor, 'January launch'))).toBe(1)
  }, 30_000)

  test('what was published is newest first, in pages: releases, and workspaces by schedule', async () => {
    const s = await site()
    const [byHand, sale, menu, last] = [
      await changed(s, 'By hand'),
      await changed(s, 'Sale'),
      await changed(s, 'Menu'),
      await changed(s, 'Last'),
    ]
    await s.ok(await s.merge(s.people.editor, byHand.key))
    const at = inHours(3)
    await alone(s, sale.key, at)
    await run(s, after(at))
    await Bun.sleep(5)
    const launch = await make(s, s.people.editor, 'January launch', [menu.key])
    await s.ok(await releaseCall(s, s.people.editor, 'POST', `${launch.key}/publish`))
    await Bun.sleep(5)
    const later = await make(s, s.people.editor, 'February launch', [last.key])
    await timed(s, later.key, at)
    await run(s, after(at))
    const all = await published(s.people.editor)
    expect(all.total).toBe(3)
    expect(all.items.map((r) => [r.kind, r.name, r.changes])).toEqual([
      ['release', 'February launch', 1],
      ['release', 'January launch', 1],
      ['workspace', 'Sale', 1],
    ])
    expect(all.items[0]).toMatchObject({
      workspaces: 1,
      publishedBy: { name: 'editor@example.com' },
    })
    expect(all.items[2]?.change).toBeTruthy()
    const page = await published(s.people.editor, '?skip=1&take=1')
    expect([page.total, page.items.map((r) => r.name)]).toEqual([3, ['January launch']])
    expect((await published(s.people.editor, '?skip=x&take=0')).items).toHaveLength(1)
  }, 30_000)
})
