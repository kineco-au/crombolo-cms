/**
 * Story 546: how a live item stands here, who may browse it by its place, and a live site on
 * a release without `published-items` leaving the client answering.
 */
import { describe, expect, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management'
import { DocumentPermissions, type GroupGrant, MediaPermissions, ROOT_ACCESS } from '@crombolo/core'
import {
  createMembersClient,
  type HereFacts,
  hereMark,
  linkHere,
  liveFailure,
  liveReader,
  MembersSourceError,
  mayBrowseLive,
  PUBLISHED_ITEMS,
  REMOTE_DISCOVERY_PATH,
} from '@crombolo/server'

const KEY = '5a1f0000-0000-4000-8000-000000000546'
const C1 = {
  key: 'c1000000-0000-4000-8000-000000000546',
  name: 'Spring sale',
  appliedAt: new Date('2026-12-01T10:00:00Z'),
}
const C2 = {
  key: 'c2000000-0000-4000-8000-000000000546',
  name: 'Summer',
  appliedAt: new Date('2026-12-01T11:00:00Z'),
}
const named = ({ key, name }: { key: string; name: string }) => ({ key, name })
const W = { key: 'b0000000-0000-4000-8000-000000000546', name: 'Autumn' }

const facts = (more: Partial<HereFacts> = {}): HereFacts => ({
  kind: 'content',
  key: KEY,
  liveChange: { key: C1.key },
  liveChangeHeld: true,
  node: { trashed: false },
  latest: C1,
  ...more,
})

describe('how a live item stands here', () => {
  test('the same change on both sides is the same, linking to it here', () => {
    expect(hereMark(facts())).toEqual({ mark: 'same', link: linkHere('content', KEY) })
    expect(hereMark(facts({ liveChange: null, latest: undefined }))).toMatchObject({
      mark: 'same',
    })
  })

  test('a newer change here is newer here, naming it', () => {
    expect(hereMark(facts({ latest: C2 }))).toEqual({
      mark: 'newer-here',
      change: named(C2),
      link: `section/content/workspace/document/edit/${KEY}`,
    })
    // Changed here, never applied there.
    expect(hereMark(facts({ liveChange: null, latest: C2 }))).toMatchObject({
      mark: 'newer-here',
      change: named(C2),
    })
  })

  test('story 560: a newest change here taken no later than the live one is in it: the same', () => {
    const live = { liveChange: { key: C2.key }, liveChangeTakenAt: C2.appliedAt }
    expect(hereMark(facts({ ...live, latest: C1 }))).toEqual({
      mark: 'same',
      link: linkHere('content', KEY),
    })
    expect(hereMark(facts({ ...live, latest: C1, workspace: W }))).toMatchObject({
      mark: 'newer-here',
      workspace: W,
    })
    // A merge there that took several changes as one names them as its includes.
    const merged = {
      liveChange: { key: W.key, includes: [C1.key] },
      liveChangeTakenAt: C1.appliedAt,
    }
    expect(hereMark(facts({ ...merged, latest: C1 }))).toMatchObject({ mark: 'same' })
    const later = { ...C1, appliedAt: new Date('2026-12-01T12:00:00Z') }
    expect(hereMark(facts({ ...live, latest: later }))).toMatchObject({
      mark: 'newer-here',
      change: named(later),
    })
  })

  test('a workspace the person may see holding it makes it newer here, naming the workspace', () => {
    expect(hereMark(facts({ workspace: W }))).toEqual({
      mark: 'newer-here',
      workspace: W,
      link: linkHere('content', KEY),
    })
  })

  test('a change unknown here is changed there', () => {
    expect(hereMark(facts({ liveChangeHeld: false, latest: undefined }))).toEqual({
      mark: 'changed-there',
      link: linkHere('content', KEY),
    })
  })

  test('missing or binned here after a change here touched it is removed here; untouched, only there', () => {
    expect(hereMark(facts({ node: undefined, latest: C2 }))).toEqual({
      mark: 'removed-here',
      change: named(C2),
    })
    expect(hereMark(facts({ node: { trashed: true }, latest: undefined }))).toEqual({
      mark: 'removed-here',
    })
    expect(hereMark(facts({ node: undefined, latest: undefined, liveChangeHeld: false }))).toEqual({
      mark: 'only-there',
    })
  })

  test('media links to Media under Content', () => {
    expect(hereMark(facts({ kind: 'media' })).link).toBe(
      `section/content/media/workspace/media/edit/${KEY}`,
    )
  })
})

const grant = (defaults: string[], granular: Record<string, string[]> = {}): GroupGrant => ({
  key: crypto.randomUUID(),
  alias: 'group',
  defaults,
  granular: new Map(Object.entries(granular)),
})

const person = (more: Partial<Principal> = {}): Principal =>
  ({
    id: 'a0000000-0000-4000-8000-000000000546',
    name: 'Ada',
    allowedSections: ['Umb.Section.Content', 'Crombolo.Section.Pages', 'Umb.Section.Media'],
    groupKeys: [],
    groups: [grant([DocumentPermissions.Read, MediaPermissions.Read])],
    startNodes: { document: ROOT_ACCESS, media: ROOT_ACCESS, element: ROOT_ACCESS },
    isAdmin: false,
    ...more,
  }) as unknown as Principal

describe('who may browse a live item', () => {
  const [top, below, item] = ['t', 'b', 'i'].map((c) =>
    `${c.repeat(8)}-0000-4000-8000-000000000546`.replace(/[^0-9a-f-]/g, 'a'),
  ) as [string, string, string]

  test('by its chain: within the start nodes, with Browse there', () => {
    expect(mayBrowseLive(person(), 'content', [top, below], item)).toBe(true)
    const inside = person({
      startNodes: {
        document: { root: false, keys: [below] },
        media: { root: false, keys: [] },
        element: ROOT_ACCESS,
      },
    })
    expect(mayBrowseLive(inside, 'content', [top, below], item)).toBe(true)
    expect(mayBrowseLive(inside, 'content', [top], below)).toBe(true)
    expect(mayBrowseLive(inside, 'content', [], top)).toBe(false)
    expect(mayBrowseLive(inside, 'media', [], top)).toBe(false)
    const denied = person({
      groups: [grant([DocumentPermissions.Read, MediaPermissions.Read], { [below]: [] })],
    })
    expect(mayBrowseLive(denied, 'content', [top, below], item)).toBe(false)
    expect(mayBrowseLive(denied, 'content', [], top)).toBe(true)
    const withoutPages = person({ allowedSections: ['Umb.Section.Content', 'Umb.Section.Media'] })
    expect(mayBrowseLive(withoutPages, 'content', [top, below], item)).toBe(false)
  })

  test('media needs the Media section and its read', () => {
    expect(mayBrowseLive(person(), 'media', [top], item)).toBe(true)
    expect(
      mayBrowseLive(person({ allowedSections: ['Umb.Section.Content'] }), 'media', [top], item),
    ).toBe(false)
    expect(
      mayBrowseLive(person({ groups: [grant([DocumentPermissions.Read])] }), 'media', [top], item),
    ).toBe(false)
    expect(
      mayBrowseLive(person({ allowedSections: ['Umb.Section.Media'] }), 'content', [top], item),
    ).toBe(false)
  })
})

describe('a live site on a release without published-items', () => {
  const fakeClient = () => {
    const asked: string[] = []
    const fetch = (async (input: RequestInfo | URL) => {
      const url = new URL(String(input))
      asked.push(url.pathname)
      if (url.pathname === REMOTE_DISCOVERY_PATH)
        return Response.json({ environments: [{ id: 'live' }], capabilities: ['live-site'] })
      if (url.pathname.endsWith('/token'))
        return Response.json({ access_token: 'token', expires_in: 300 })
      return Response.json({ status: 'answering' })
    }) as typeof globalThis.fetch
    return {
      asked,
      client: createMembersClient({
        source: 'https://live.example',
        client: { id: 'c', secret: 's' },
        fetch,
      }),
    }
  }

  test('is told apart from a refusal: the client stays answering, and nothing is asked', async () => {
    const { client, asked } = fakeClient()
    const read = liveReader(client)
    const error = await read(PUBLISHED_ITEMS, 'published/content', {
      id: 'a',
      name: 'Ada',
    }).catch((e: unknown) => e)
    expect(error).toBeInstanceOf(MembersSourceError)
    expect((error as MembersSourceError).kind).toBe('needs-newer-release')
    expect(client.outcome().state).toBe('answering')
    expect(asked.filter((path) => path.includes('/published'))).toEqual([])

    const answered = liveFailure(error, 'Live site needs a newer release to show its pages here')
    expect(answered?.status).toBe(409)
    expect(await answered?.json()).toEqual({
      code: 'needs-newer-release',
      title: 'Live site needs a newer release to show its pages here',
    })
  })

  test('a refusal and a site not answering are answered as before', async () => {
    const refused = liveFailure(new MembersSourceError('refused', 'No', 403), 'x')
    expect(refused?.status).toBe(403)
    const down = liveFailure(new MembersSourceError('unreachable', 'Down'), 'x')
    expect(down?.status).toBe(503)
    expect(liveFailure(new Error('other'), 'x')).toBeUndefined()
  })
})

describe('a file streamed through from the live site', () => {
  /** A live site whose file starts at once and then takes `chunks` × 100ms, honouring the signal. */
  const slowFile = (chunks: number) =>
    (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      if (url.pathname === REMOTE_DISCOVERY_PATH)
        return Response.json({ environments: [{ id: 'live' }], capabilities: [PUBLISHED_ITEMS] })
      if (url.pathname.endsWith('/token'))
        return Response.json({ access_token: 'token', expires_in: 300 })
      const signal = init?.signal
      let sent = 0
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          await Bun.sleep(100)
          if (signal?.aborted) return controller.error(signal.reason)
          if (sent === chunks) return controller.close()
          sent += 1
          controller.enqueue(new Uint8Array(1000).fill(sent))
        },
      })
      return new Response(body, { headers: { 'content-type': 'image/png' } })
    }) as typeof globalThis.fetch

  const reader = (chunks: number) =>
    liveReader(
      createMembersClient({
        source: 'https://live.example',
        client: { id: 'c', secret: 's' },
        fetch: slowFile(chunks),
        timeoutMs: 250,
      }),
    )
  const ada = { id: 'a', name: 'Ada' }

  test('a slow body that starts in time arrives whole', async () => {
    const response = await reader(6)(PUBLISHED_ITEMS, 'published/media/k/file', ada, {}, true)
    expect((await response.arrayBuffer()).byteLength).toBe(6000)
  })

  test('an answer read whole is still bounded by the time limit', async () => {
    const response = await reader(6)(PUBLISHED_ITEMS, 'published/media/k', ada)
    expect(await response.arrayBuffer().catch(() => 'cut off')).toBe('cut off')
  })
})
