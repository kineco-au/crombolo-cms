/**
 * Story 911: a publish that carries a schedule sets or clears its times and publishes nothing;
 * one that carries none publishes now. For pages and Library items, in one language and several.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { elementWebhookFor, webhookFor } from '@crombolo/content'
import { DocumentRepository } from '@crombolo/data'
import { V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'

const closing: Array<() => Promise<void>> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

const ahead = (hours: number) => new Date(Date.now() + hours * 3_600_000).toISOString()
const NONE = { publishTime: null, unpublishTime: null }

type Entry = {
  culture: string | null
  schedule?: { publishTime?: string | null; unpublishTime?: string | null } | null
}
interface Variant {
  culture: string | null
  state: string
  scheduledPublishDate: string | null
  scheduledUnpublishDate: string | null
}

const KINDS: Array<{ kind: string; path: 'document' | 'element' }> = [
  { kind: 'page', path: 'document' },
  { kind: 'Library item', path: 'element' },
]

async function site(path: 'document' | 'element', varies: boolean) {
  const s = await languageSite({ writesMain: '1122', varies })
  closing.push(s.close)
  if (path === 'element' && varies) await s.vary(true, true, s.elementKey)
  const body = (title: string) => ({
    values: (varies ? [EN, DA] : [null]).map((culture) => ({
      alias: 'title',
      culture,
      segment: null,
      value: title,
    })),
    variants: (varies ? [EN, DA] : [null]).map((culture) => ({
      culture,
      segment: null,
      name: 'One',
    })),
  })
  const made = await s.h.post(`${V1}/${path}`, {
    documentType: { id: path === 'document' ? s.typeKey : s.elementKey },
    parent: null,
    ...body('Before'),
  })
  expect(made.status, await made.clone().text()).toBe(201)
  const key = made.headers.get('umb-generated-resource') as string
  const ask = (...publishSchedules: Entry[]) =>
    s.h.put(`${V1}/${path}/${key}/publish`, { publishSchedules })
  const publish = async (...publishSchedules: Entry[]) => {
    const response = await ask(...publishSchedules)
    expect(response.status, await response.clone().text()).toBe(200)
    return response.headers.get('umb-notifications') ?? ''
  }
  const save = async (title: string) =>
    expect((await s.h.put(`${V1}/${path}/${key}`, body(title))).status).toBe(200)
  /** Each language's state and times. */
  const now = async () =>
    Object.fromEntries(
      (await s.h.json<{ variants: Variant[] }>(`${V1}/${path}/${key}`)).variants.map((v) => [
        v.culture ?? 'all',
        [v.state, v.scheduledPublishDate, v.scheduledUnpublishDate],
      ]),
    )
  const repo = new DocumentRepository(s.db, {
    nodeState: s.h.server.schema.nodeState,
    ...(path === 'element' ? { kind: 'element' as const } : {}),
  })
  /** The titles that are live, by language. */
  const live = async () =>
    Object.fromEntries(
      ((await repo.loadPublished()).find((p) => p.key === key)?.values ?? [])
        .filter((v) => v.alias === 'title')
        .map((v) => [v.culture ?? 'all', v.value]),
    )
  /** What its Info tab lists, newest first. */
  const history = async () =>
    (
      await s.h.json<{ items: Array<{ logType: string; comment: string | null }> }>(
        `${V1}/${path}/${key}/audit-log?skip=0&take=50`,
      )
    ).items.map((line) => [line.logType, line.comment])
  return { ...s, server: s.h.server, key, ask, publish, save, now, live, history }
}

describe.each(KINDS)('the schedule of a $kind', ({ path }) => {
  test('cleared, its draft stays a draft and what is live stays as it was', async () => {
    const { publish, save, now, live } = await site(path, false)
    await publish({ culture: null })
    await save('After')
    await publish({ culture: null, schedule: { publishTime: ahead(24) } })
    expect((await now()).all?.[1]).not.toBeNull()
    await publish({ culture: null, schedule: NONE })
    expect(await now()).toEqual({ all: ['PublishedPendingChanges', null, null] })
    expect(await live()).toEqual({ all: 'Before' })
  })

  test('cleared where nothing is live, publishes nothing', async () => {
    const { publish, now, live } = await site(path, false)
    await publish({ culture: null, schedule: { publishTime: ahead(24) } })
    await publish({ culture: null, schedule: NONE })
    expect(await now()).toEqual({ all: ['Draft', null, null] })
    expect(await live()).toEqual({})
  })

  test('with only a time to come down, sets that time and publishes nothing', async () => {
    const { publish, save, now, live } = await site(path, false)
    await publish({ culture: null })
    await save('After')
    const down = ahead(48)
    await publish({ culture: null, schedule: { unpublishTime: down } })
    expect(await now()).toEqual({ all: ['PublishedPendingChanges', null, down] })
    expect(await live()).toEqual({ all: 'Before' })
  })

  test('without one, or at a time already past, publishes now and clears what was set', async () => {
    const { publish, save, now, live } = await site(path, false)
    for (const [title, entry] of [
      ['None', { culture: null }],
      ['Null', { culture: null, schedule: null }],
      ['Past', { culture: null, schedule: { publishTime: ahead(-1) } }],
    ] as Array<[string, Entry]>) {
      await save(title)
      await publish({ culture: null, schedule: { publishTime: ahead(24) } })
      await publish(entry)
      expect(await now(), title).toEqual({ all: ['Published', null, null] })
      expect(await live(), title).toEqual({ all: title })
    }
  })

  test('is set and cleared only where a publish would be let through', async () => {
    const { server, ask, publish, now } = await site(path, false)
    const at = ahead(24)
    await publish({ culture: null, schedule: { publishTime: at } })
    server.config.mainWorkspaceOnly = true
    for (const schedule of [undefined, { unpublishTime: at }, NONE])
      expect((await ask({ culture: null, ...(schedule ? { schedule } : {}) })).status).toBe(409)
    expect(await now()).toEqual({ all: ['Draft', at, null] })
  })

  test('in several languages, each is done as its own entry asks', async () => {
    const { publish, save, now, live } = await site(path, true)
    await publish({ culture: EN }, { culture: DA })
    await save('After')
    const at = ahead(24)
    await publish(
      { culture: EN, schedule: { publishTime: at } },
      { culture: DA, schedule: { publishTime: at } },
    )
    await publish({ culture: DA, schedule: NONE })
    expect(await now()).toEqual({
      [EN]: ['PublishedPendingChanges', at, null],
      [DA]: ['PublishedPendingChanges', null, null],
    })
    expect(await live()).toEqual({ [EN]: 'Before', [DA]: 'Before' })
    // English now, Danish later, in one request.
    await publish({ culture: EN }, { culture: DA, schedule: { publishTime: at } })
    expect(await now()).toEqual({
      [EN]: ['Published', null, null],
      [DA]: ['PublishedPendingChanges', at, null],
    })
    expect(await live()).toEqual({ [EN]: 'After', [DA]: 'Before' })
    // English now, and Danish’s time cleared.
    await save('Last')
    await publish({ culture: EN }, { culture: DA, schedule: NONE })
    expect(await now()).toEqual({
      [EN]: ['Published', null, null],
      [DA]: ['PublishedPendingChanges', null, null],
    })
    expect(await live()).toEqual({ [EN]: 'Last', [DA]: 'Before' })
  })

  test('says what it did: set, cleared, or published', async () => {
    const { publish, history } = await site(path, false)
    expect(await publish({ culture: null, schedule: { publishTime: ahead(24) } })).toContain(
      'Publishing scheduled',
    )
    const cleared = await publish({ culture: null, schedule: NONE })
    expect(cleared).toContain('Schedule cleared')
    expect(cleared).not.toMatch(/scheduled|published/i)
    const down = await publish({ culture: null, schedule: { unpublishTime: ahead(24) } })
    expect(down).toContain('Unpublishing scheduled')
    await publish({ culture: null })
    expect((await history()).reverse()).toEqual([
      ['New', null],
      ['Publish', null],
      ['Custom', 'Schedule cleared'],
      ['Custom', 'Unpublishing scheduled'],
      ['Publish', null],
    ])
  })
})

test('the event of an item only scheduled raises no webhook, as a page’s raises none', () => {
  const event = { type: 'scheduled', key: 'k', did: 'cleared' } as const
  expect([elementWebhookFor(event), webhookFor(event)]).toEqual([undefined, undefined])
})
