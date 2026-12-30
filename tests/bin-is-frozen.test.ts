/** Story 1150: what is in the recycle bin stays as it was deleted, in Main and from a workspace. */
import { describe, expect, setDefaultTimeout, test } from 'bun:test'
import { createDocumentOperations, createMediaOperations, systemActor } from '@crombolo/content'
import type { Db } from '@crombolo/data'
import { createContentEventSink } from '../packages/server/src/content-events.ts'
import { aboutMain } from './support/about-main.ts'
import { beforeLock } from './support/before-lock.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { inMain, inWorkspace } from './support/in-main.ts'
import { closeSites, WORKSPACES, workspaceSite } from './support/workspace-site.ts'

setDefaultTimeout(60_000)
closeSites()

const KINDS = ['document', 'media', 'element', 'folder'] as const
type Kind = (typeof KINDS)[number]
const OWN = `${BACKOFFICE}/crombolo/api`
const AT: Record<Kind, string> = {
  document: 'document',
  media: 'media',
  element: 'element',
  folder: 'element/folder',
}

/** Top, with Within in it and Beside next to that; a Library item is by itself in the bin. */
async function site(kind: Kind) {
  const s = await workspaceSite()
  const { h } = s
  const ok = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const answer = await s.send(h, method, path, body, workspace)
    expect(answer.status, `${method} ${path}: ${await answer.clone().text()}`).toBeLessThan(300)
    return answer
  }
  const folder = async (name: string, parent: string | null) =>
    (
      await ok('POST', `${V1}/element/folder`, { name, parent: parent ? { id: parent } : null })
    ).headers.get('umb-generated-resource') as string
  const body = (name: string, parent: string | null) => ({
    ...s.body(kind === 'folder' ? 'element' : kind, name, parent),
    ...(kind === 'media'
      ? {}
      : { values: [{ alias: 'body', culture: null, segment: null, value: name }] }),
  })
  const made = async (name: string, parent: string | null) =>
    kind === 'folder'
      ? folder(name, parent)
      : inMain(h, async (main) => {
          const answer = await main.post(`${V1}/${kind}`, body(name, parent))
          expect(answer.status, await answer.clone().text()).toBe(201)
          return answer.headers.get('umb-generated-resource') as string
        })
  const holds = kind !== 'element'
  const top = await made('Top', null)
  const within = holds ? await made('Within', top) : top
  const beside = holds ? await made('Beside', top) : top
  const home = kind === 'element' ? await folder('Home', null) : await made('Home', null)
  if (kind !== 'folder')
    await inMain(h, async (main) => {
      for (const [key, name] of [
        [within, 'Within'],
        [top, 'Top'],
      ] as const)
        await main.put(`${V1}/${kind}/${key}`, body(name, null))
    })
  const own = await s.workspace('Own')
  const bin = (workspace?: string) =>
    ok('PUT', `${V1}/${AT[kind]}/${top}/move-to-recycle-bin`, {}, workspace)
  return { ...s, ok, body, top, within, beside, home, own, bin, holds }
}
type Site = Awaited<ReturnType<typeof site>>

/** All that is kept of the items, who may see them, when they go live and what workspaces wait to do. */
async function kept(db: Db) {
  const out: Record<string, unknown> = {}
  for (const table of [
    'node',
    'document',
    'document_culture_variation',
    'content_version',
    'property_value',
    'public_access',
    'media_access',
    'domain',
    'content_schedule',
    'workspace_pending',
    'workspace_document',
    'workspace_document_culture',
  ])
    out[table] = (await db.query(`SELECT * FROM ${table}`)).map((row) => JSON.stringify(row)).sort()
  return out
}

interface Way {
  does: string
  kinds: readonly Kind[]
  /** Where alone it is done; anywhere without. */
  only?: 'Main' | 'a workspace'
  send(s: Site, kind: Kind, key: string, workspace?: string): Promise<Response>
}
const ITEMS: readonly Kind[] = ['document', 'media', 'element']
const PUBLISHED: readonly Kind[] = ['document', 'element']

const versionOf = async (s: Site, kind: Kind, key: string): Promise<string> => {
  if (kind === 'media') {
    const { versions } = await s.h.json<{ versions: Array<{ id: string }> }>(
      `${OWN}/media-history/${key}/history`,
    )
    return String(versions.at(-1)?.id)
  }
  const { items } = await s.h.json<{ items: Array<{ id: string }> }>(
    `${V1}/${kind}-version?${kind}Id=${key}&skip=0&take=100`,
  )
  return items.at(-1)?.id as string
}
const put = (path: (s: Site, kind: Kind, key: string) => string, body: (s: Site) => unknown) => {
  const send: Way['send'] = (s, kind, key, workspace) =>
    s.send(s.h, 'PUT', path(s, kind, key), body(s), workspace)
  return send
}
const it =
  (after = '') =>
  (_: Site, kind: Kind, key: string) =>
    `${V1}/${AT[kind]}/${key}${after}`
const live = { publishSchedules: [{ culture: null }] }

const WAYS: readonly Way[] = [
  { does: 'changed', kinds: ITEMS, send: put(it(), (s) => s.body('Changed', null)) },
  {
    does: 'patched',
    kinds: ['document'],
    send: (s, _, key, workspace) =>
      s.send(
        s.h,
        'PATCH',
        `${V1}/document/${key}/patch`,
        { operations: [{ op: 'replace', path: '/variants/0/name', value: 'Patched' }] },
        workspace,
      ),
  },
  {
    does: 'renamed',
    kinds: ['folder'],
    only: 'Main',
    send: put(it(), () => ({ name: 'Renamed' })),
  },
  {
    does: 'put back to a version',
    kinds: ITEMS,
    send: async (s, kind, key, workspace) => {
      const version = await versionOf(s, kind, key)
      const path =
        kind === 'media'
          ? `${OWN}/media-history/${key}/versions/${version}/rollback`
          : `${V1}/${kind}-version/${version}/rollback`
      return s.send(s.h, 'POST', path, {}, workspace)
    },
  },
  {
    does: 'rid of a version',
    kinds: ['media'],
    only: 'Main',
    send: async (s, kind, key) =>
      s.send(
        s.h,
        'DELETE',
        `${OWN}/media-history/${key}/versions/${await versionOf(s, kind, key)}`,
      ),
  },
  { does: 'moved out', kinds: ITEMS, send: put(it('/move'), (s) => ({ target: { id: s.home } })) },
  {
    does: 'moved out',
    kinds: ['folder'],
    only: 'Main',
    send: put(it('/move'), (s) => ({ target: { id: s.home } })),
  },
  { does: 'moved to the top', kinds: ITEMS, send: put(it('/move'), () => ({ target: null })) },
  {
    does: 'put in order',
    kinds: ['document', 'media'],
    send: put(
      (_, kind) => `${V1}/${kind}/sort`,
      (s) => ({
        parent: { id: s.top },
        sorting: [s.beside, s.within].map((id, sortOrder) => ({ id, sortOrder })),
      }),
    ),
  },
  {
    does: 'put in order by name',
    kinds: ['document', 'media'],
    send: put(
      (s, kind) => `${V1}/${kind}/${s.top}/sort-children`,
      () => ({ field: 'Name', direction: 'Descending' }),
    ),
  },
  { does: 'published', kinds: PUBLISHED, only: 'Main', send: put(it('/publish'), () => live) },
  {
    does: 'changed and published',
    kinds: PUBLISHED,
    only: 'Main',
    send: put(it('/update-and-publish'), (s) => ({ ...s.body('Changed', null), cultures: [] })),
  },
  {
    does: 'published with what is below it',
    kinds: ['document'],
    only: 'Main',
    send: put(it('/publish-with-descendants'), () => ({
      cultures: [],
      includeUnpublishedDescendants: true,
    })),
  },
  {
    does: 'given a time',
    kinds: PUBLISHED,
    only: 'Main',
    send: put(it('/publish'), () => ({
      publishSchedules: [
        { culture: null, schedule: { publishTime: '2031-05-01T09:00:00Z', unpublishTime: null } },
      ],
    })),
  },
  { does: 'taken down', kinds: PUBLISHED, send: put(it('/unpublish'), () => ({ cultures: null })) },
  {
    does: 'set to go live again',
    kinds: PUBLISHED,
    only: 'a workspace',
    send: (s, _, key, workspace) =>
      s.send(s.h, 'POST', `${OWN}/publishing/bring-back`, { page: key }, workspace),
  },
  {
    does: 'closed to visitors',
    kinds: ['document'],
    send: (s, _, key, workspace) =>
      s.send(
        s.h,
        'POST',
        `${V1}/document/${key}/public-access`,
        {
          memberUserNames: [],
          memberGroupNames: ['Friends'],
          loginDocument: { id: s.home },
          errorDocument: { id: s.home },
        },
        workspace,
      ),
  },
  {
    does: 'closed to visitors',
    kinds: ['media'],
    send: (s, _, key, workspace) =>
      s.send(s.h, 'PUT', `${OWN}/media-access/${key}`, { rule: null }, workspace),
  },
  {
    does: 'opened to visitors',
    kinds: ['document'],
    send: (s, _, key, workspace) =>
      s.send(s.h, 'DELETE', `${V1}/document/${key}/public-access`, undefined, workspace),
  },
  {
    does: 'given a hostname',
    kinds: ['document'],
    only: 'Main',
    send: put(it('/domains'), () => ({
      defaultIsoCode: null,
      domains: [{ domainName: 'bin.example.com', isoCode: 'en-US' }],
    })),
  },
  {
    does: 'deleted',
    kinds: ITEMS,
    only: 'a workspace',
    send: (s, kind, key, workspace) =>
      s.send(s.h, 'DELETE', `${V1}/${AT[kind]}/${key}`, undefined, workspace),
  },
]

const says = async (answer: Response) => {
  const text = await answer.text()
  const said = (() => {
    try {
      return JSON.parse(text) as {
        detail?: string
        message?: string
        reason?: string
        reasons?: string[]
      }
    } catch {
      return {}
    }
  })()
  // Bringing back answers what became of it, not a status.
  if (said.reasons) return `409 ${said.reasons.join(' ')}`
  return `${answer.status} ${said.detail ?? said.reason ?? said.message ?? text}`
}

const PLACES = ['in Main', 'in a workspace', 'where the workspace binned it'] as const
const BINNED = {
  top: '409 "Top" is in the recycle bin. Restore it first.',
  within: '409 "Within" was deleted with "Top". Restore "Top" first.',
}

for (const kind of KINDS)
  describe(`${kind} in the recycle bin (${dialectUnderTest}, story 1150)`, () => {
    for (const place of PLACES) {
      if (kind === 'folder' && place !== 'in Main') continue
      test(`${place}: refused each way it could be changed, and as it was`, async () => {
        const s = await site(kind)
        await s.ok('POST', `${V1}/member-group`, { name: 'Friends' })
        const workspace = place === 'in Main' ? undefined : s.own
        await s.bin(place === 'where the workspace binned it' ? s.own : undefined)
        const before = await kept(s.h.server.db)
        const wrong: Record<string, string> = {}
        const targets = s.holds ? (['top', 'within'] as const) : (['top'] as const)
        for (const { does, kinds, only, send } of WAYS) {
          if (!kinds.includes(kind)) continue
          if (only && (only === 'Main') !== (workspace === undefined)) continue
          for (const target of targets) {
            const said = await says(await send(s, kind, s[target], workspace))
            // An order is of what is in Top, whichever is named.
            const meant = does.startsWith('put in order') ? BINNED.top : BINNED[target]
            if (said !== meant) wrong[`${target} ${does}`] = said
          }
        }
        expect(wrong).toEqual({})
        expect(await kept(s.h.server.db)).toEqual(before)
      })
    }

    test('a workspace changes nothing by deleting it to the bin again', async () => {
      if (kind === 'folder') return
      const s = await site(kind)
      await s.bin()
      const before = await kept(s.h.server.db)
      const path = `${V1}/${AT[kind]}/${s.within}/move-to-recycle-bin`
      const again = await s.send(s.h, 'PUT', path, {}, s.own)
      expect(await says(again)).toBe(s.holds ? BINNED.within : BINNED.top)
      expect(await kept(s.h.server.db)).toEqual(before)
    })

    test('comes back as it went: its id, versions, order, place and comments', async () => {
      const s = await site(kind)
      const { db } = s.h.server
      if (kind === 'document')
        await s.ok('POST', `${OWN}/comments`, { page: s.within, text: 'Is this still right?' })
      const stands = async () => {
        const { node, content_version, property_value } = await kept(db)
        const placed = (node as string[]).map((row) => {
          const { id, unique_id, parent_id, path, trashed, text, level } = JSON.parse(row)
          return { id, unique_id, parent_id, path, trashed, text, level }
        })
        const below = await db.query<{ unique_id: string }>(
          'SELECT unique_id FROM node WHERE parent_id = (SELECT id FROM node WHERE unique_id = ?) ORDER BY sort_order, id',
          [s.top],
        )
        const comments = [
          ...(await db.query('SELECT * FROM page_comment_thread')),
          ...(await db.query('SELECT * FROM page_comment')),
        ]
        expect(comments).toHaveLength(kind === 'document' ? 2 : 0)
        return { placed, below, content_version, property_value, comments }
      }
      const before = await stands()
      await s.bin()
      await s.ok('PUT', `${V1}/recycle-bin/${AT[kind]}/${s.top}/restore`, { target: null })
      expect(await stands()).toEqual(before)
    })
  })

for (const kind of ['document', 'media', 'folder'] as const)
  describe(`${kind} deleted with what it was in (${dialectUnderTest}, story 1150)`, () => {
    test('is not restored or deleted by itself, and what it went with is', async () => {
      aboutMain('1119')
      const s = await site(kind)
      await s.bin()
      const before = await kept(s.h.server.db)
      const bin = `${V1}/recycle-bin/${AT[kind]}`
      const target = { target: { id: s.home } }
      const refused = '409 "Within" was deleted with "Top".'
      expect({
        restored: await says(await s.send(s.h, 'PUT', `${bin}/${s.within}/restore`, target)),
        deleted: await says(await s.send(s.h, 'DELETE', `${bin}/${s.within}`)),
        without: await says(await s.send(s.h, 'DELETE', `${V1}/${AT[kind]}/${s.within}`)),
        again: await says(
          await s.send(s.h, 'PUT', `${V1}/${AT[kind]}/${s.within}/move-to-recycle-bin`, {}),
        ),
      }).toEqual({ restored: refused, deleted: refused, without: refused, again: '200 ' })
      expect(await kept(s.h.server.db)).toEqual(before)
      await s.ok('PUT', `${bin}/${s.top}/restore`, { target: null })
      await s.bin()
      await s.ok('DELETE', `${bin}/${s.top}`)
    })

    test('is not named to someone who may not open that', async () => {
      const s = await site(kind)
      const held = await s.person(
        'held',
        [s.own],
        s.startingAt(kind === 'folder' ? 'element' : kind, s.within),
      )
      await s.bin()
      const answer = await s.send(held, 'PUT', `${V1}/${AT[kind]}/${s.within}/move`, {
        target: null,
      })
      expect(await answer.text()).not.toContain('Top')
    })
  })

const actor = systemActor('editor')
const pages = (s: Site, db: Db = s.h.server.db) =>
  createDocumentOperations({
    db,
    repository: { nodeState: s.h.server.schema.nodeState },
    events: createContentEventSink({}),
  })
const pictures = (s: Site, db: Db = s.h.server.db) =>
  createMediaOperations({
    db,
    repository: { nodeState: s.h.server.schema.nodeState },
    events: { record: async () => {} },
  })
const TOP_IN_BIN = {
  ok: false,
  status: 409,
  reason: '"Top" is in the recycle bin. Restore it first.',
}

test(`a selection with one in the bin is refused whole, naming it (${dialectUnderTest}, story 1150)`, async () => {
  const s = await site('document')
  await s.bin()
  const before = await kept(s.h.server.db)
  const some = [s.home, s.top]
  expect({
    move: await pages(s).moveMany(actor, some, null),
    dryRun: await pages(s).moveMany(actor, some, null, { dryRun: true }),
    unpublish: await pages(s).publishMany(actor, some, null, 'unpublish'),
    delete: await pages(s).deleteFromBin(actor, [s.top, s.within]),
  }).toMatchObject({
    move: TOP_IN_BIN,
    dryRun: TOP_IN_BIN,
    unpublish: TOP_IN_BIN,
    delete: { ok: false, status: 409, reason: '"Within" was deleted with "Top".' },
  })
  expect(await kept(s.h.server.db)).toEqual(before)
})

describe(`binned between the asking and the lock (${dialectUnderTest}, story 1150)`, () => {
  test('a page', async () => {
    const s = await site('document')
    const version = await versionOf(s, 'document', s.top)
    const { body } = s
    const input = { ...body('Changed', null), key: s.top }
    const ways: Record<string, (own: ReturnType<typeof pages>) => Promise<unknown>> = {
      change: async (own) => {
        const now = await own.repository.byKey(s.top)
        return own.save(actor, s.top, { ...now, ...input, variants: input.variants } as never)
      },
      version: (own) => own.rollback(actor, version),
      move: (own) => own.moveMany(actor, [s.top], s.home),
      sort: (own) => own.sort(actor, s.top, [{ key: s.within, sortOrder: 4 }]),
      unpublish: (own) => own.unpublish(actor, s.top, null),
      access: (own) => own.removePublicAccess(actor, s.top),
    }
    const said: Record<string, unknown> = {}
    for (const [name, way] of Object.entries(ways)) {
      let before: Record<string, unknown> = {}
      expect((await pages(s).publish(actor, s.top, { cultures: null })).ok).toBe(true)
      const meanwhile = beforeLock(s.h.server.db, async () => {
        expect((await pages(s).trash(actor, s.top)).ok).toBe(true)
        before = await kept(s.h.server.db)
      })
      said[name] = await way(pages(s, meanwhile))
      expect(await kept(s.h.server.db), name).toEqual(before)
      expect((await pages(s).restore(actor, s.top, null)).ok).toBe(true)
    }
    const { access, ...rest } = said
    expect(access).toBe('in-bin')
    for (const [name, one] of Object.entries(rest)) expect(one, name).toMatchObject(TOP_IN_BIN)
  })

  test('a media item', async () => {
    const s = await site('media')
    const version = await versionOf(s, 'media', s.top)
    const { variants } = s.body('Changed', null)
    const ways: Record<string, (own: ReturnType<typeof pictures>) => Promise<unknown>> = {
      change: (own) => own.save(actor, s.top, { variants, values: [] } as never),
      version: (own) => own.rollback(actor, s.top, version),
      move: (own) => own.move(actor, s.top, s.home),
      sort: (own) => own.sort(actor, s.top, [{ key: s.within, sortOrder: 4 }]),
    }
    for (const [name, way] of Object.entries(ways)) {
      let before: Record<string, unknown> = {}
      const meanwhile = beforeLock(s.h.server.db, async () => {
        expect((await pictures(s).trash(actor, s.top)).ok).toBe(true)
        before = await kept(s.h.server.db)
      })
      expect(await way(pictures(s, meanwhile)), name).toMatchObject(TOP_IN_BIN)
      expect(await kept(s.h.server.db), name).toEqual(before)
      expect((await pictures(s).restore(actor, s.top, null)).ok).toBe(true)
    }
  })
})

test(`a Library item in a folder in the bin goes and comes with the folder (${dialectUnderTest}, story 1150)`, async () => {
  aboutMain('1119')
  const s = await site('folder')
  const item = await inMain(s.h, async (main) => {
    const answer = await main.post(`${V1}/element`, s.body('Item', s.within))
    return answer.headers.get('umb-generated-resource') as string
  })
  await s.bin()
  const before = await kept(s.h.server.db)
  const bin = `${V1}/recycle-bin/element/${item}`
  const refused = '409 "Item" was deleted with "Top".'
  expect({
    changed: await says(await s.send(s.h, 'PUT', `${V1}/element/${item}`, s.body('Changed', null))),
    restored: await says(await s.send(s.h, 'PUT', `${bin}/restore`, { target: null })),
    deleted: await says(await s.send(s.h, 'DELETE', bin)),
    again: await says(await s.send(s.h, 'PUT', `${V1}/element/${item}/move-to-recycle-bin`, {})),
  }).toEqual({
    changed: `${refused} Restore "Top" first.`,
    restored: refused,
    deleted: refused,
    again: '200 ',
  })
  expect(await kept(s.h.server.db)).toEqual(before)
})

test(`a workspace takes back what it binned itself by undoing that (${dialectUnderTest}, story 1150)`, async () => {
  const s = await site('document')
  const before = await kept(s.h.server.db)
  await s.bin(s.own)
  await s.ok('DELETE', `${WORKSPACES}/${s.own}/changes`, { page: s.top }, s.own)
  expect(await kept(s.h.server.db)).toEqual(before)
  const answer = await inWorkspace(s.h, s.own).put(
    `${V1}/document/${s.top}`,
    s.body('Changed', null),
  )
  expect(answer.status).toBe(200)
})
