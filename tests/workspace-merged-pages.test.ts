/**
 * Story 783: `Crombolo.WorkspacePublished` says what the merge did to each page: published,
 * unpublished, scheduled, changed, moved or deleted, with its languages and times, as Main
 * holds it after; each workspace merged together names its own.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  ContentTypeRepository,
  MERGED_PAGES_MOST,
  type MergedPage,
  WorkspaceRepository,
} from '@crombolo/data'
import { mergedPages, scheduledOutcomes } from '../packages/content/src/merged-pages.ts'
import { siteEventOf, webhookPayload } from '../packages/server/src/webhooks.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { timeHeldInWorkspace } from './support/page-times.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const PAGE = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  get allowChildren() {
    return [contentPage]
  },
  properties: { title: { type: textstring, name: 'Title' } },
})
`

const LOCALISED = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const localised = pageType({
  name: 'Localised',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const CULTURES = ['en-US', 'de-DE', 'da-DK']

type Raised = {
  key: string
  workspace: { key: string; name: string; state: string }
  change?: { key: string; name: string | null }
  pages?: MergedPage[]
  pagesMore?: number
}

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'workspace-merged-pages-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'components/content-types/localised.type.ts': LOCALISED,
    'components/content-types/localised.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
    },
  })
  open.push(h)
  const db = h.server.db
  for (const [isoCode, name] of [
    ['de-DE', 'German'],
    ['da-DK', 'Danish'],
  ])
    expect(
      (
        await h.post(`${V1}/language`, {
          isoCode,
          name,
          isDefault: false,
          isMandatory: false,
          fallbackIsoCode: null,
        })
      ).status,
    ).toBe(201)
  const types = new ContentTypeRepository(db)
  const send = async (method: string, path: string, body?: unknown, ws?: string, status = 200) => {
    const response = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(ws ? { 'crombolo-workspace': ws } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  /** A page made and published in Main: in every language where it varies. */
  const page = async (name: string, varies = false) => {
    const cultures = varies ? CULTURES : [null]
    const made = await send(
      'POST',
      `${V1}/document`,
      {
        documentType: { id: (await types.byAlias(varies ? 'localised' : 'contentPage'))?.key },
        template: null,
        parent: null,
        values: cultures.map((culture) => ({
          alias: 'title',
          culture,
          segment: null,
          value: name,
        })),
        variants: cultures.map((culture) => ({ culture, segment: null, name })),
      },
      undefined,
      201,
    )
    const key = made.headers.get('umb-generated-resource') as string
    await send('PUT', `${V1}/document/${key}/publish`, {
      publishSchedules: cultures.map((culture) => ({ culture })),
    })
    return key
  }
  /** Saves a page in a workspace, each title changed. */
  const save = async (key: string, ws: string) => {
    const copy = await h.call(`${V1}/document/${key}`, { headers: { 'crombolo-workspace': ws } })
    const document = (await copy.json()) as { values: Array<{ value: unknown }> }
    await send(
      'PUT',
      `${V1}/document/${key}`,
      { ...document, values: document.values.map((v) => ({ ...v, value: `${v.value} new` })) },
      ws,
    )
  }
  const schedule = async (
    key: string,
    ws: string,
    schedules: Array<{ culture: string; schedule: { publishTime: string } }>,
  ) => {
    for (const { culture, schedule } of schedules)
      await timeHeldInWorkspace(h.server.db, ws, key, schedule.publishTime, culture)
  }
  const opened = async (name: string) =>
    ((await (await send('POST', WORKSPACES, { name }, undefined, 201)).json()) as { key: string })
      .key
  /** Merges it, accepting what it would ask about. */
  const merge = async (ws: string, extra: Record<string, unknown> = {}, status = 200) => {
    const plan = (await (await send('GET', `${WORKSPACES}/${ws}/publish`)).json()) as {
      findings: Array<{ id: string }>
    }
    return send(
      'POST',
      `${WORKSPACES}/${ws}/publish`,
      { accept: plan.findings.map((f) => f.id), ...extra },
      undefined,
      status,
    )
  }
  /** The `WorkspaceMerged` events raised, oldest first. */
  const merged = async (): Promise<Raised[]> =>
    (
      await db.q
        .selectFrom('content_event')
        .select('facts')
        .where('entity_type', '=', 'Workspace')
        .where('kind', '=', 'workspace-merged')
        .orderBy('id')
        .execute()
    )
      .map((e) => (JSON.parse(String(e.facts)) as { webhook: Raised }).webhook)
      .filter(({ change }) => change?.name !== 'Set up')
  return { h, db, send, page, save, schedule, opened, merge, merged }
}

/** Entries in an order that does not depend on the merge's. Pure. */
const sorted = (pages: readonly MergedPage[] | undefined) =>
  [...(pages ?? [])]
    .map((p) => ({ ...p, key: p.key.toLowerCase() }))
    .sort((a, b) =>
      `${a.name}|${a.did}|${a.publishAt ?? ''}`.localeCompare(
        `${b.name}|${b.did}|${b.publishAt ?? ''}`,
      ),
    )

const inHours = (n: number) => new Date(Math.floor(Date.now() / 1000) * 1000 + n * 3_600_000)

describe(`what a workspace's merge did to each page (${dialectUnderTest}, story 783)`, () => {
  test('each outcome once, with its languages where it varies and its times in UTC', async () => {
    const s = await site()
    const prices = await s.page('Prices', true)
    const hours = await s.page('Hours', true)
    const offer = await s.page('Old offer')
    const about = await s.page('About')
    const paused = await s.page('Paused')
    await s.send('PUT', `${V1}/document/${paused}/unpublish`, {})
    const contact = await s.page('Contact')
    const archive = await s.page('Archive')
    const [soon, later] = [inHours(1), inHours(2)]
    const ws = await s.opened('Spring')
    await s.save(prices, ws)
    await s.schedule(prices, ws, [
      { culture: 'da-DK', schedule: { publishTime: soon.toISOString() } },
    ])
    await s.schedule(hours, ws, [
      { culture: 'en-US', schedule: { publishTime: soon.toISOString() } },
      { culture: 'de-DE', schedule: { publishTime: soon.toISOString() } },
      { culture: 'da-DK', schedule: { publishTime: later.toISOString() } },
    ])
    await s.send('PUT', `${V1}/document/${offer}/unpublish`, {}, ws)
    await s.save(about, ws)
    await s.save(paused, ws)
    await s.send('PUT', `${V1}/document/${contact}/move`, { target: { id: about } }, ws)
    await s.send('PUT', `${V1}/document/${archive}/move-to-recycle-bin`, {}, ws)
    await s.merge(ws)

    const [event] = await s.merged()
    expect(event?.change).toEqual({ key: expect.any(String), name: 'Spring' })
    const k = (key: string) => key.toLowerCase()
    expect(sorted(event?.pages)).toEqual([
      { key: k(about), name: 'About', did: 'published' },
      { key: k(archive), name: 'Archive', did: 'deleted' },
      { key: k(contact), name: 'Contact', did: 'moved' },
      {
        key: k(hours),
        name: 'Hours',
        did: 'scheduled',
        cultures: ['de-DE', 'en-US'],
        publishAt: soon.toISOString(),
      },
      {
        key: k(hours),
        name: 'Hours',
        did: 'scheduled',
        cultures: ['da-DK'],
        publishAt: later.toISOString(),
      },
      { key: k(offer), name: 'Old offer', did: 'unpublished' },
      // Not live in Main, and changed: it stays down.
      { key: k(paused), name: 'Paused', did: 'changed' },
      { key: k(prices), name: 'Prices', did: 'published', cultures: ['de-DE', 'en-US'] },
      {
        key: k(prices),
        name: 'Prices',
        did: 'scheduled',
        cultures: ['da-DK'],
        publishAt: soon.toISOString(),
      },
    ])
    expect(event?.pagesMore).toBeUndefined()
  }, 60_000)

  test('several merged as one: each event names its own pages', async () => {
    const s = await site()
    const about = await s.page('About')
    const offer = await s.page('Old offer')
    const sale = await s.opened('Spring sale')
    const rebrand = await s.opened('Rebrand')
    await s.save(about, sale)
    await s.send('PUT', `${V1}/document/${offer}/unpublish`, {}, rebrand)
    await s.send('POST', `${WORKSPACES}/publish`, { workspaces: [sale, rebrand] })

    const events = await s.merged()
    expect(events).toHaveLength(2)
    const of = (ws: string) => sorted(events.find((e) => e.key === ws)?.pages)
    expect(of(sale)).toEqual([{ key: about.toLowerCase(), name: 'About', did: 'published' }])
    expect(of(rebrand)).toEqual([
      { key: offer.toLowerCase(), name: 'Old offer', did: 'unpublished' },
    ])
  }, 60_000)

  test('what Main holds after: a page published, then binned, in the workspace is deleted only', async () => {
    const s = await site()
    const news = await s.page('News')
    const ws = await s.opened('Tidy')
    await s.save(news, ws)
    await s.send('PUT', `${V1}/document/${news}/move-to-recycle-bin`, {}, ws)
    await s.merge(ws)
    const [event] = await s.merged()
    expect(sorted(event?.pages)).toEqual([
      { key: news.toLowerCase(), name: 'News', did: 'deleted' },
    ])
  }, 60_000)

  test('a merge refused, or only rehearsed, raises nothing', async () => {
    const s = await site()
    const home = await s.page('Home')
    const ws = await s.opened('Sale')
    await s.save(home, ws)
    await s.merge(ws, { rehearse: true })
    expect(await s.merged()).toEqual([])
    // Main changed the field the workspace did: the merge is refused.
    const copy = (await s.h.json(`${V1}/document/${home}`)) as { values: unknown[] }
    await s.send('PUT', `${V1}/document/${home}`, {
      ...copy,
      values: [{ alias: 'title', culture: null, segment: null, value: 'Main' }],
    })
    await s.merge(ws, {}, 409)
    expect(await s.merged()).toEqual([])
  }, 60_000)

  test(`up to ${MERGED_PAGES_MOST} entries, and how many more`, async () => {
    const s = await site()
    const ws = await s.opened('Big')
    const repo = new WorkspaceRepository(s.db)
    const id = (await repo.byKey(ws))?.id as number
    const many: MergedPage[] = Array.from({ length: MERGED_PAGES_MOST + 3 }, (_, n) => ({
      key: `k${n}`,
      name: `Page ${n}`,
      did: 'published',
    }))
    await repo.announceMerged(id, { key: 'c1', name: 'Big' }, null, many)
    const [event] = await s.merged()
    expect(event?.pages).toHaveLength(MERGED_PAGES_MOST)
    expect(event?.pages?.[0]).toEqual({ key: 'k0', name: 'Page 0', did: 'published' })
    expect(event?.pagesMore).toBe(3)
  }, 60_000)
})

describe('what a merge says of its pages, worked out (story 783)', () => {
  const o = (did: MergedPage['did'], culture: string | null = null, publishAt?: string) => ({
    key: 'p1',
    name: 'Prices',
    did,
    culture,
    ...(publishAt ? { publishAt } : {}),
  })

  test('changed only where nothing else was done; deleted alone', () => {
    expect(mergedPages([o('changed')])).toEqual([{ key: 'p1', name: 'Prices', did: 'changed' }])
    expect(mergedPages([o('changed'), o('moved')])).toEqual([
      { key: 'p1', name: 'Prices', did: 'moved' },
    ])
    expect(mergedPages([o('changed'), o('published', 'en'), o('moved'), o('deleted')])).toEqual([
      { key: 'p1', name: 'Prices', did: 'deleted' },
    ])
  })

  test("languages share an entry; a language's last schedule stands", () => {
    const at = '2027-01-04T08:00:00.000Z'
    const after = '2027-01-05T08:00:00.000Z'
    expect(
      mergedPages([
        o('published', 'en'),
        o('published', 'de'),
        o('scheduled', 'da', after),
        o('scheduled', 'da', at),
        o('scheduled', 'fr', after),
      ]),
    ).toEqual([
      { key: 'p1', name: 'Prices', did: 'published', cultures: ['de', 'en'] },
      { key: 'p1', name: 'Prices', did: 'scheduled', cultures: ['da'], publishAt: at },
      { key: 'p1', name: 'Prices', did: 'scheduled', cultures: ['fr'], publishAt: after },
    ])
  })

  test('a schedule entry with no time says nothing; times are in UTC', () => {
    expect(
      scheduledOutcomes({ key: 'p1', name: 'Prices' }, [
        { culture: null, publishTime: null, unpublishTime: null },
        { culture: 'en', publishTime: null, unpublishTime: '2027-01-04T09:00:00+01:00' },
      ]),
    ).toEqual([
      {
        key: 'p1',
        name: 'Prices',
        did: 'scheduled',
        culture: 'en',
        unpublishAt: '2027-01-04T08:00:00.000Z',
      },
    ])
  })
})

describe('what a merge event is posted (story 783)', () => {
  const facts = {
    alias: 'Crombolo.WorkspacePublished',
    key: 'w1',
    workspace: { key: 'w1', name: 'Spring', owner: 'u1', state: 'published' as const },
    change: { key: 'c1', name: 'Spring' },
  }
  const before = {
    Id: 'w1',
    Workspace: { Key: 'w1', Name: 'Spring', Owner: 'u1', State: 'published' },
    By: 'person',
    Change: { Key: 'c1', Name: 'Spring' },
  }

  test('its pages beside what it carried before, whichever payload', () => {
    const pages: MergedPage[] = [
      { key: 'p1', name: 'Prices', did: 'published', cultures: ['en', 'de'] },
      {
        key: 'p1',
        name: 'Prices',
        did: 'scheduled',
        cultures: ['da'],
        publishAt: '2027-01-04T08:00:00.000Z',
      },
      { key: 'p2', name: 'Old offer', did: 'unpublished' },
    ]
    for (const payload of ['minimal', 'crombolo'] as const)
      expect(webhookPayload({ ...facts, pages, pagesMore: 4 }, payload)).toEqual({
        ...before,
        Pages: [
          { Key: 'p1', Name: 'Prices', Did: 'published', Cultures: ['en', 'de'] },
          {
            Key: 'p1',
            Name: 'Prices',
            Did: 'scheduled',
            Cultures: ['da'],
            PublishAt: '2027-01-04T08:00:00.000Z',
          },
          { Key: 'p2', Name: 'Old offer', Did: 'unpublished' },
        ],
        PagesMore: 4,
      })
  })

  test('one queued before the upgrade is sent as it was; the site hears what it heard', () => {
    expect(webhookPayload(facts, 'crombolo')).toEqual(before)
    const pages: MergedPage[] = [{ key: 'p1', name: 'Prices', did: 'published' }]
    expect(siteEventOf({ ...facts, pages })).toEqual(siteEventOf(facts))
  })
})
