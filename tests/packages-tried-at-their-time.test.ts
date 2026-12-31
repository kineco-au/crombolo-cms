/**
 * Story 1220: a scheduled publish that changes packages is tried as its time is set, an hour before
 * and at its time, beside the timer, so that others due go live meanwhile.
 */
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { atStopPoints } from '@crombolo/core'
import { WorkspaceGoLiveRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import type { Harness } from './support/harness.ts'
import { type TestRegistry, testRegistry } from './support/package-registry.ts'
import { make, releaseCall, show } from './support/releases.ts'
import {
  API,
  another,
  closeSites,
  type Site,
  site,
  WORKSPACES,
} from './support/waiting-workspaces.ts'

const HOUR = 3600_000
const MINUTE = 60_000
const CANNOT = 'Its packages can’t be installed'
const inHours = (n: number) => new Date(Date.now() + n * HOUR)
const after = (at: Date, minutes = 0) => new Date(at.getTime() + minutes * MINUTE + 1000)

let registry: TestRegistry
const releases: Array<() => void> = []
beforeAll(() => {
  registry = testRegistry()
})
afterEach(async () => {
  while (releases.length > 0) releases.pop()?.()
  await closeSites()
})
afterAll(() => registry.stop())

const hold = () => {
  const release = registry.hold()
  releases.push(release)
  return release
}
const siteHere = (sqliteFile?: string) =>
  site({ files: { 'bunfig.toml': registry.bunfig }, ...(sqliteFile ? { sqliteFile } : {}) })
const run = (s: Site, now: Date) => s.admin.server.runScheduledWorkspaces(now)
const until = async (check: () => boolean | Promise<boolean>) => {
  for (let i = 0; i < 200; i++) {
    if (await check()) return
    await Bun.sleep(25)
  }
  throw new Error('It never came.')
}

/** The administrator's workspace with these packages, and this page changed in it. */
const withPackages = async (
  s: Site,
  name: string,
  word: { json: string; lock: string },
  page?: [string, string],
) => {
  const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name }), 201)
  const { key } = (await made.json()) as { key: string }
  for (const [path, text] of [
    ['package.json', word.json],
    ['bun.lock', word.lock],
  ])
    await s.ok(await s.call(s.admin, 'PUT', `${WORKSPACES}/${key}/site-files`, { path, text }))
  if (page) await s.ok(await s.edit(page[0], page[1], key, s.admin))
  return key
}
const schedule = (s: Site, who: Harness, key: string, at: Date) =>
  s.call(who, 'POST', `${WORKSPACES}/${key}/publish`, { at: at.toISOString() })
const viewed = (s: Site, key: string) => s.viewOf(key, s.admin)
const published = async (s: Site, key: string) => (await viewed(s, key)).state === 'published'
const told = async (s: Site, kind: string) =>
  (await s.admin.json<{ items: Array<{ kind: string; reason?: string }> }>(`${API}/inbox`)).items
    .filter((i) => i.kind === kind)
    .map((i) => i.reason)
const audited = async (s: Site, name: string) =>
  (
    await s.db.q
      .selectFrom('audit_entry')
      .select('detail')
      .where('action', '=', 'Publish')
      .execute()
  )
    .map((row) => String(row.detail))
    .find((detail) => detail.startsWith(`Published "${name}"`))
const packageFile = (s: Site) => join(s.root, 'package.json')

describe(`a scheduled publish that changes packages (${dialectUnderTest})`, () => {
  test('is refused its time where they can’t be installed', async () => {
    const s = await siteHere()
    const word = registry.package()
    registry.gone(word.name)
    const key = await withPackages(s, 'Packages', word)
    const refused = await schedule(s, s.admin, key, inHours(5))
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain(CANNOT)
    expect((await viewed(s, key)).goLive).toBeUndefined()
  })

  test('is tried again an hour before, tells whoever set it once, and says when it is right', async () => {
    const s = await siteHere()
    const word = registry.package()
    const at = inHours(5)
    const key = await withPackages(s, 'Packages', word)
    await s.ok(await schedule(s, s.admin, key, at))
    registry.gone(word.name)
    await run(s, new Date(at.getTime() - 2 * HOUR))
    expect(registry.asked(word.name)).toBe(1)
    const reason = async () => (await viewed(s, key)).goLive?.reason ?? null
    await run(s, new Date(at.getTime() - 50 * MINUTE))
    await until(async () => (await reason())?.includes(CANNOT) === true)
    const asked = registry.asked(word.name)
    await run(s, new Date(at.getTime() - 40 * MINUTE))
    await until(() => registry.asked(word.name) > asked)
    await until(async () => (await told(s, 'cannot-publish')).length > 0)
    expect(await told(s, 'cannot-publish')).toEqual([expect.stringContaining(CANNOT)])
    registry.gone(word.name, false)
    await run(s, new Date(at.getTime() - 30 * MINUTE))
    await until(async () => (await reason()) === null)
    expect(await told(s, 'cannot-publish')).toEqual([])
    await run(s, after(at))
    await until(() => published(s, key))
    expect(readFileSync(packageFile(s), 'utf8')).toBe(word.json)
  })

  test('refused at its time, it says why to whoever set it and nothing of it is live', async () => {
    const s = await siteHere()
    const word = registry.package()
    const memo = await s.page('note', 'Memo')
    const at = inHours(5)
    const key = await withPackages(s, 'Packages', word, [memo, 'Memo new'])
    await s.ok(await schedule(s, s.admin, key, at))
    registry.gone(word.name)
    await run(s, after(at))
    await until(async () => (await told(s, 'not-published')).length > 0)
    expect(await told(s, 'not-published')).toEqual([expect.stringContaining(CANNOT)])
    expect(await viewed(s, key)).toMatchObject({
      state: 'open',
      goLive: { state: 'not-published', reason: expect.stringContaining(CANNOT) },
    })
    expect((await s.inMain(memo)).body).toBe('Memo first')
    expect(existsSync(packageFile(s))).toBe(false)
  })

  test('while it is tried others due go live, one that changes packages too waits, and is not said to be missed', async () => {
    const s = await siteHere()
    const [word, other] = [registry.package(), registry.package()]
    const [memo, news] = [await s.page('note', 'Memo'), await s.page('note', 'News')]
    const at = inHours(5)
    const first = await withPackages(s, 'First', word, [memo, 'Memo new'])
    await s.ok(await schedule(s, s.admin, first, at))
    const apart = await s.workspace('Apart', [[news, 'News new']])
    await s.ok(await schedule(s, s.people.editor, apart, after(at)))
    // The same texts, so that nothing is to be settled between the two.
    const second = await withPackages(s, 'Second', word)
    await s.ok(await schedule(s, s.admin, second, after(at)))
    expect(other.name).not.toBe(word.name)

    const release = hold()
    const now = after(at, 5)
    const ran = await run(s, now)
    expect(ran.published).toEqual([apart])
    expect(ran.trying).toEqual([first])
    expect((await s.inMain(news)).body).toBe('News new')
    expect((await s.inMain(memo)).body).toBe('Memo first')
    // Beyond the hour a site may have been down for.
    for (const minutes of [40, 70])
      expect(await run(s, after(at, minutes))).toMatchObject({ published: [], failed: [] })
    release()
    await until(async () => (await audited(s, 'First')) !== undefined)
    expect(await audited(s, 'First')).toContain('5 minutes late')
    await run(s, after(at, 71))
    await until(() => published(s, second))
    expect(await told(s, 'not-published')).toEqual([])
  })

  test('its claim is kept while it is tried, and given back where the server stops', async () => {
    const s = await siteHere('site.sqlite')
    const word = registry.package()
    const at = inHours(5)
    const key = await withPackages(s, 'Packages', word)
    await s.ok(await schedule(s, s.admin, key, at))
    const beside = await another(s.root, join(s.root, 'site.sqlite'))
    hold()
    expect((await beside.server.runScheduledWorkspaces(after(at))).trying).toEqual([key])
    const row = () =>
      s.db.q
        .selectFrom('workspace')
        .select(['id', 'go_live_claim', 'go_live_state', 'go_live_token'])
        .where('key', '=', key)
        .executeTakeFirstOrThrow()
    const held = await row()
    expect(held.go_live_claim).toBeTruthy()
    const times = new WorkspaceGoLiveRepository(s.db)
    expect(
      await times.claim(
        Number(held.id),
        String(held.go_live_token),
        new Date(Date.now() - 5 * MINUTE),
      ),
    ).toBeUndefined()
    await beside.server.close()
    await until(async () => (await row()).go_live_claim === null)
    expect((await row()).go_live_state).toBe('scheduled')
    expect(await told(s, 'not-published')).toEqual([])
  })

  test('a release has one trial, at each of the same moments', async () => {
    const s = await siteHere()
    const word = registry.package()
    const memo = await s.page('note', 'Memo')
    const packages = await withPackages(s, 'Packages', word)
    const made = await s.ok(await s.call(s.admin, 'POST', WORKSPACES, { name: 'Pages' }), 201)
    const pages = ((await made.json()) as { key: string }).key
    await s.ok(await s.edit(memo, 'Memo new', pages, s.admin))
    const { key } = await make(s, s.admin, 'Launch', [packages, pages])
    const time = (at: Date) =>
      releaseCall(s, s.admin, 'POST', `${key}/publish`, { at: at.toISOString() })
    const at = inHours(5)
    registry.gone(word.name)
    const refused = await time(at)
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain(CANNOT)
    registry.gone(word.name, false)
    await s.ok(await time(at))
    registry.gone(word.name)
    await run(s, new Date(at.getTime() - 50 * MINUTE))
    const reason = async () => (await show(s, s.admin, key)).goLive?.reason ?? null
    await until(async () => (await reason())?.includes(CANNOT) === true)
    registry.gone(word.name, false)
    const asked = registry.asked(word.name)
    let tried = 0
    // Its install, once it is live, asks for them again.
    releases.push(
      atStopPoints((point) => {
        if (point === 'packages:install') tried = registry.asked(word.name)
      }),
    )
    expect((await run(s, after(at))).trying).toEqual([key])
    await until(() => tried > 0)
    expect(tried).toBe(asked + 1)
    expect((await s.inMain(memo)).body).toBe('Memo new')
  })
})
