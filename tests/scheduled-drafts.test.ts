/**
 * Story 817: a draft in Main of a page a scheduled workspace publishes is warned of as it is
 * saved, once, for the languages it publishes; an agreement to a draft covers that draft as it was.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { previewWorkspaceMerge } from '@crombolo/content'
import { dialectUnderTest } from './support/db.ts'
import type { Harness } from './support/harness.ts'
import { V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import { closeSites, type Site, site, WORKSPACES } from './support/waiting-workspaces.ts'

const open: Array<{ close(): Promise<void> }> = []
afterEach(async () => {
  await closeSites()
  while (open.length > 0) await open.pop()?.close()
})

const HOUR = 3600_000
const inHours = (n: number) => new Date(Date.now() + n * HOUR)
const after = (at: Date) => new Date(at.getTime() + 1000)
const GO = { 'crombolo-accept': 'scheduled' }
const DRAFT = 'publishes-shared-draft'

interface Scheduled {
  at: string
  workspace?: { key: string; name: string }
  items: Array<{ key: string; name: string; field?: string; what?: string }>
}

type Values = { body?: string; more?: string }

const save = (page: string, held: Values, who: Harness, headers = {}, workspace?: string) =>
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
      variants: [{ culture: null, segment: null, name: 'Home' }],
    }),
  })

const publish = (page: string, who: Harness, headers = {}) =>
  who.call(`${V1}/document/${page}/publish`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify({ publishSchedules: [{ culture: null }] }),
  })

const inTheWay = async (response: Response): Promise<Scheduled[]> => {
  expect(response.status, await response.clone().text()).toBe(409)
  const body = (await response.json()) as { operationStatus: string; scheduled: Scheduled[] }
  expect(body.operationStatus, JSON.stringify(body)).toBe('ScheduledChange')
  return body.scheduled
}

const until = async (check: () => Promise<boolean>) => {
  for (let i = 0; i < 100; i++) {
    if (await check()) return
    await Bun.sleep(50)
  }
  throw new Error('It never came.')
}

/** Home, live, and Spring sale scheduled to change its Body. */
async function springSale(s: Site, draftFirst?: Values) {
  const page = await s.page('note', 'Home')
  await s.ok(await save(page, { body: 'first', more: 'first' }, s.admin))
  await s.ok(await publish(page, s.admin))
  const made = await s.ok(
    await s.call(s.people.editor, 'POST', WORKSPACES, { name: 'Spring sale' }),
    201,
  )
  const { key } = (await made.json()) as { key: string }
  await s.ok(await save(page, { body: 'sale', more: 'first' }, s.people.editor, {}, key))
  if (draftFirst) await s.ok(await save(page, draftFirst, s.admin))
  const at = inHours(30)
  return { page, key, at }
}

const schedule = (s: Site, key: string, at: Date, more: object = {}) =>
  s.call(s.people.editor, 'POST', `${WORKSPACES}/${key}/publish`, {
    at: at.toISOString(),
    ...more,
  })

const goLive = async (s: Site, key: string) => (await s.viewOf(key)).goLive

const values = async (s: Site, page: string) => {
  const doc = await s.admin.json<{
    values: Array<{ alias: string; value: unknown }>
    variants: Array<{ state: string }>
  }>(`${V1}/document/${page}`)
  return {
    ...Object.fromEntries(doc.values.map((v) => [v.alias, v.value])),
    state: doc.variants[0]?.state,
  }
}

const SHARED_DRAFT =
  'Publishing "Home" also publishes changes made to it in Main that were not published.'

describe(`a draft in Main of a page a scheduled workspace publishes (${dialectUnderTest}, story 817)`, () => {
  test('is warned of as it is saved, and saved anyway stops the workspace, its scheduler told', async () => {
    const s = await site({ writesMain: '1123' })
    const { page, key, at } = await springSale(s)
    await s.ok(await schedule(s, key, at))
    // A field the workspace never touches.
    const [warned] = await inTheWay(await save(page, { body: 'first', more: 'other' }, s.admin))
    expect(warned).toMatchObject({
      at: at.toISOString(),
      workspace: { key, name: 'Spring sale' },
      items: [{ name: 'Home' }],
    })
    expect(warned?.items[0]).not.toHaveProperty('what')
    expect(await values(s, page)).toMatchObject({ more: 'first', state: 'Published' })
    await s.ok(await save(page, { body: 'first', more: 'other' }, s.admin, GO))
    await until(async () => (await goLive(s, key))?.state === 'cannot-publish')
    expect((await goLive(s, key))?.reason).toContain(SHARED_DRAFT.slice(0, -1))
    const run = await s.admin.server.runScheduledWorkspaces(after(at))
    expect(run.published).toEqual([])
  })

  test('is told once for a page, not at every save; someone else is told too', async () => {
    const s = await site({ writesMain: '1123' })
    const { page, key, at } = await springSale(s)
    await s.ok(await schedule(s, key, at))
    await s.ok(await save(page, { body: 'first', more: 'one' }, s.admin, GO))
    await s.ok(await save(page, { body: 'first', more: 'two' }, s.admin))
    await inTheWay(await save(page, { body: 'first', more: 'three' }, s.people.editor))
  })

  test('a page the workspace does not publish, or nothing scheduled, is not warned of', async () => {
    const s = await site({ writesMain: '1123' })
    const { page, key, at } = await springSale(s)
    await s.ok(await save(page, { body: 'first', more: 'unscheduled' }, s.admin))
    await s.ok(await publish(page, s.admin))
    const about = await s.page('note', 'About')
    await s.ok(await schedule(s, key, at))
    await s.ok(await save(about, { body: 'about', more: 'about' }, s.admin))
  })

  test('saved and published in one go leaves no draft, and is not asked about one', async () => {
    const s = await site({ writesMain: '1123' })
    const { page, key, at } = await springSale(s)
    await s.ok(await schedule(s, key, at))
    const done = await s.admin.call(`${V1}/document/${page}/update-and-publish`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        values: [
          { alias: 'body', culture: null, segment: null, value: 'first' },
          { alias: 'more', culture: null, segment: null, value: 'live' },
        ],
        variants: [{ culture: null, segment: null, name: 'Home' }],
        culturesToPublish: [],
      }),
    })
    await s.ok(done)
    expect(await values(s, page)).toMatchObject({ more: 'live', state: 'Published' })
    expect(await goLive(s, key)).toMatchObject({ state: 'scheduled', reason: null })
  })

  test('saved before it was scheduled is asked about as it is scheduled; agreed and left alone, it goes live', async () => {
    const s = await site({ writesMain: '1123' })
    const { page, key, at } = await springSale(s, { body: 'first', more: 'draft' })
    expect((await schedule(s, key, at)).status).toBe(409)
    expect(await goLive(s, key)).toBeUndefined()
    await s.ok(await schedule(s, key, at, { accept: [DRAFT] }))
    expect(await goLive(s, key)).toMatchObject({ state: 'scheduled', reason: null })
    const run = await s.admin.server.runScheduledWorkspaces(after(at))
    expect(run.published).toEqual([key])
    expect(await values(s, page)).toMatchObject({ body: 'sale', more: 'draft', state: 'Published' })
  })

  test('agreed to and then edited, it stops the workspace, its scheduler told', async () => {
    const s = await site({ writesMain: '1123' })
    const { page, key, at } = await springSale(s, { body: 'first', more: 'draft' })
    await s.ok(await schedule(s, key, at, { accept: [`${DRAFT}:${page}`] }))
    const [warned] = await inTheWay(await save(page, { body: 'first', more: 'half' }, s.admin))
    expect(warned?.workspace?.key).toBe(key)
    await s.ok(await save(page, { body: 'first', more: 'half' }, s.admin, GO))
    await until(async () => (await goLive(s, key))?.state === 'cannot-publish')
    expect((await s.admin.server.runScheduledWorkspaces(after(at))).published).toEqual([])
    expect(await values(s, page)).toMatchObject({ body: 'first', more: 'half' })
  })

  test('an agreement made before the upgrade stands for the draft as it was then', async () => {
    const s = await site({ writesMain: '1123' })
    const { page, key, at } = await springSale(s, { body: 'first', more: 'draft' })
    await s.ok(await schedule(s, key, at, { accept: [DRAFT] }))
    // As a release before this one kept it: by kind, naming no draft.
    await s.db.q
      .updateTable('workspace')
      .set({ go_live_accepted: JSON.stringify([DRAFT]) })
      .where('key', '=', key)
      .execute()
    await s.ok(await save(page, { body: 'first', more: 'half' }, s.admin, GO))
    await until(async () => (await goLive(s, key))?.state === 'cannot-publish')
    expect((await s.admin.server.runScheduledWorkspaces(after(at))).published).toEqual([])
  })

  test('the site’s own code is let through, and the scheduler told', async () => {
    const s = await site({ writesMain: '1123' })
    const { page, key, at } = await springSale(s)
    await s.ok(await schedule(s, key, at))
    const { asSiteCode, DocumentRepository } = await import('@crombolo/data')
    const docs = new DocumentRepository(s.db, { nodeState: s.admin.server.schema.nodeState })
    const home = await docs.byKey(page)
    if (!home) throw new Error('No Home')
    await asSiteCode(() =>
      docs.update({
        key: page,
        contentTypeKey: home.contentTypeKey,
        parentKey: null,
        values: home.values.map((v) => (v.alias === 'more' ? { ...v, value: 'code' } : v)),
        variants: [{ culture: null, segment: null, name: 'Home' }],
      } as never),
    )
    await until(async () => (await goLive(s, key))?.state === 'cannot-publish')
  })
})

describe(`a draft in a language the workspace does not publish (${dialectUnderTest}, story 817)`, () => {
  const NAMES = { [EN]: 'Home', [DA]: 'Hjem' }
  const TITLES = { [EN]: 'Welcome', [DA]: 'Velkommen' }

  async function languages() {
    const s = await languageSite({ writesMain: '1123', varies: true, workspaces: true })
    open.push(s)
    const home = await s.create(NAMES, TITLES)
    await s.publish(home, [EN, DA])
    const spring = await s.workspace()
    await spring.docs.update(s.input(home, NAMES, { ...TITLES, [DA]: 'Forår' }))
    await spring.docs.publish(home, [DA])
    const at = inHours(30)
    const scheduled = () =>
      s.h.post(`${WORKSPACES}/${spring.key}/publish`, { at: at.toISOString() })
    const body = (titles: Record<string, string>) => ({
      values: [
        ...Object.entries(titles).map(([culture, value]) => ({
          alias: 'title',
          culture,
          segment: null,
          value,
        })),
        { alias: 'footer', culture: null, segment: null, value: 'Footer' },
      ],
      variants: Object.entries(NAMES).map(([culture, name]) => ({ culture, segment: null, name })),
    })
    const saved = (titles: Record<string, string>) =>
      s.h.put(`${V1}/document/${home}`, body(titles))
    return { s, home, spring, at, scheduled, saved }
  }

  test('does not stop it', async () => {
    const { s, home, spring, at, scheduled, saved } = await languages()
    expect((await saved({ ...TITLES, [EN]: 'Hello' })).status).toBe(200)
    const { findings } = await previewWorkspaceMerge(s.db, undefined, spring)
    expect(findings.map((f) => f.id.split(':')[0])).not.toContain(DRAFT)
    const done = await scheduled()
    expect(done.status, await done.clone().text()).toBe(200)
    expect((await s.h.server.runScheduledWorkspaces(after(at))).published).toEqual([spring.key])
    expect(await s.live(home)).toMatchObject({
      [`title@${EN}`]: 'Welcome',
      [`title@${DA}`]: 'Forår',
    })
  })

  test('is not warned of, and one in the language it publishes is', async () => {
    const { scheduled, saved } = await languages()
    const done = await scheduled()
    expect(done.status, await done.clone().text()).toBe(200)
    expect((await saved({ ...TITLES, [EN]: 'Hello' })).status).toBe(200)
    await inTheWay(await saved({ [EN]: 'Hello', [DA]: 'Hej' }))
  })
})
