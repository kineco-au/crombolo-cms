/** Story 1151: what is restored from the recycle bin comes back through a change with no workspace. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { createMediaOperations, MEDIA_JOBS, mediaJobHandlers, systemActor } from '@crombolo/content'
import { atStopPoints } from '@crombolo/core'
import { DocumentRepository, NodeRepository, WorkspaceRepository } from '@crombolo/data'
import { createMediaEventSink } from '../packages/server/src/content-events.ts'
import { expectServerError } from './support/answers.ts'
import { dialectUnderTest } from './support/db.ts'
import { CHANGES, changesOf, reverted } from './support/operation-site.ts'
import { apart, wholeSite } from './support/whole-site.ts'
import { makeType, PAGE } from './support/workspace-definition-tries.ts'
import {
  type ContentKind,
  type OperationsSite,
  operationsSite,
  WORKSPACES,
} from './support/workspace-operations.ts'

setDefaultTimeout(60_000)
const [EN, DA] = ['en-US', 'da-DK']
const VARIED = `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const varied = pageType({
  name: 'Varied',
  allowAtRoot: true,
  get allowChildren() {
    return [varied]
  },
  variesByCulture: true,
  properties: { title: { type: textstring, name: 'Title', variesByCulture: true } },
})
`
const open: Array<{ close(): Promise<unknown> }> = []
afterEach(async () => {
  for (const one of open.splice(0)) await one.close()
})

async function site() {
  const s = await operationsSite({
    files: {
      'components/content-types/varied.type.ts': VARIED,
      'components/content-types/varied.tsx': 'export default () => <main />\n',
    },
  })
  open.push(s as never)
  await s.ok('POST', '/language', {
    isoCode: DA,
    name: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  await s.ok('POST', '/member-group', { name: 'Friends' })
  const type = String(
    (
      await s.db.q
        .selectFrom('content_type as t')
        .innerJoin('node as n', 'n.id', 't.node_id')
        .select('n.unique_id')
        .where('t.alias', '=', 'varied')
        .executeTakeFirstOrThrow()
    ).unique_id,
  )
  const page = async (name: string, parent: string | null, live: readonly string[]) => {
    const key = s.keyOf(
      await s.ok('POST', '/document', {
        documentType: { id: type },
        parent: parent ? { id: parent } : null,
        values: [EN, DA].map((culture) => ({
          alias: 'title',
          culture,
          segment: null,
          value: `${name} ${culture}`,
        })),
        variants: [EN, DA].map((culture) => ({
          culture,
          segment: null,
          name: `${name} ${culture}`,
        })),
      }),
    )
    await s.ok('PUT', `/document/${key}/publish`, {
      publishSchedules: [EN, DA].map((culture) => ({ culture })),
    })
    const down = [EN, DA].filter((culture) => !live.includes(culture))
    if (down.length > 0) await s.ok('PUT', `/document/${key}/unpublish`, { cultures: down })
    return key
  }
  const both = [EN, DA]
  const login = await page('Sign in', null, both)
  const section = await page('Section', null, both)
  const before = await page('Before', section, both)
  const one = await page('One', section, [EN])
  const after = await page('After', section, both)
  const first = await page('First below', one, both)
  const second = await page('Second below', one, [EN])
  const others = [await page('Two', null, both), await page('Three', section, both)]
  await s.ok('POST', `/document/${one}/public-access`, {
    memberGroupNames: ['Friends'],
    memberUserNames: [],
    loginDocument: { id: login },
    errorDocument: { id: login },
  })
  return { ...s, section, before, one, after, first, second, others }
}

type Kind = 'document' | 'media' | 'element' | 'element/folder'
const KINDS = ['document', 'media', 'element', 'element/folder'] as const
const WORDS: Record<Kind, string> = {
  document: 'a page',
  media: 'a media folder',
  element: 'a Library item',
  'element/folder': 'a Library folder',
}
type Answer = { change?: { key: string; name: string } }

const restore = (s: OperationsSite, kind: Kind, key: string, target?: string | null) =>
  s.send(
    'PUT',
    `/recycle-bin/${kind}/${key}/restore`,
    target === undefined ? {} : { target: target && { id: target } },
  )
const restored = async (s: OperationsSite, kind: Kind, key: string, target?: string | null) => {
  const answer = await restore(s, kind, key, target)
  const said = await answer.text()
  expect(answer.status, said).toBe(200)
  return (said ? JSON.parse(said) : {}) as Answer
}
const newest = async (s: OperationsSite) =>
  (await s.read<{ items: Array<{ id: string; name: string }> }>(`${CHANGES}?skip=0&take=1`))
    .items[0]
/** Workspaces and changes with no workspace that are open. */
const waiting = async (s: OperationsSite) =>
  (await new WorkspaceRepository(s.db).all()).filter((w) => w.state === 'open').map((w) => w.name)
const under = async (s: OperationsSite, kind: Kind, parent: string | null) => {
  const tree = kind === 'element/folder' ? 'element' : kind
  const path = parent ? `children?parentId=${parent}&` : 'root?'
  const { items } = await s.read<{ items: Array<{ id: string }> }>(
    `/tree/${tree}/${path}skip=0&take=100`,
  )
  return items.map((item) => item.id)
}
const nodeOf = (s: OperationsSite, key: string) => new NodeRepository(s.db).byKey(key)
const byIds = async (s: OperationsSite, key: string) => {
  const node = await nodeOf(s, key)
  const versions = await s.db.q
    .selectFrom('content_version')
    .select('id')
    .where('node_id', '=', node?.id as number)
    .orderBy('id')
    .execute()
  const comments = await s.db.q
    .selectFrom('page_comment_thread')
    .select('id')
    .where('node_id', '=', node?.id as number)
    .orderBy('id')
    .execute()
  return { id: node?.id, versions: versions.map((v) => Number(v.id)), comments }
}
const folder = async (s: OperationsSite, name: string, parent: string | null) => {
  const id = crypto.randomUUID()
  await s.ok('POST', '/element/folder', { id, name, parent: parent && { id: parent } })
  return id
}
const make = async (s: OperationsSite, kind: Kind, name: string, parent: string | null) => {
  if (kind === 'element/folder') return folder(s, name, parent)
  const key = await s.make(kind, name, parent)
  if (kind === 'document' || kind === 'element')
    await s.ok('PUT', `/${kind}/${key}/publish`, { publishSchedules: [{ culture: null }] })
  return key
}

/** Three beside each other, the middle one with something in it where its kind can, and another place. */
async function branch(kind: Kind) {
  const s = await operationsSite()
  open.push(s)
  const above: Kind = kind === 'element' ? 'element/folder' : kind
  const [place, other] = [await make(s, above, 'Place', null), await make(s, above, 'Other', null)]
  const before = await make(s, kind, 'Before', place)
  const one = await make(s, kind, 'One', place)
  const after = await make(s, kind, 'After', place)
  const there = await make(s, kind, 'There', other)
  const within: string[] = []
  if (kind !== 'element') {
    const deep = await make(s, kind, 'Deep', one)
    within.push(deep, await make(s, kind === 'element/folder' ? 'element' : kind, 'Deeper', deep))
  }
  return { s, kind, place, other, before, one, after, there, within }
}
type Branch = Awaited<ReturnType<typeof branch>>
const bin = (s: OperationsSite, kind: Kind, key: string, workspace?: string) =>
  s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, workspace)
/** Deleted by one change where a workspace can hold it. */
async function deletedTogether({ s, kind, one, after, there }: Branch) {
  if (kind === 'element/folder') {
    for (const key of [after, there, one]) await bin(s, kind, key)
    return
  }
  const workspace = await s.opened('Delete three')
  for (const key of [one, after, there]) await bin(s, kind, key, workspace)
  await s.ok('POST', `${WORKSPACES}/${workspace}/publish`, {
    accept: ['page-deleted', 'item-deleted', 'media-deleted'],
  })
}
const besides = (differs: ReturnType<typeof apart>, but: readonly string[]) => {
  const left = new Set(but.map((key) => `item ${key}`))
  return differs.filter(({ thing }) => !left.has(thing))
}

describe(`restored through a change of its own (${dialectUnderTest}, story 1151)`, () => {
  for (const kind of KINDS) {
    test(`${WORDS[kind]}: one of three comes back where it was, down, and the undo deletes it again`, async () => {
      const b = await branch(kind)
      const { s, one, after, there, within } = b
      if (kind === 'document')
        await s.ok('POST', `${CHANGES.replace(/changes$/, 'comments')}`, {
          page: one,
          text: 'Is this still right?',
        })
      const was = await wholeSite(s)
      const ids = await byIds(s, one)
      await deletedTogether(b)
      const deleted = await wholeSite(s)

      const { change } = await restored(s, kind, one)
      expect(change?.name).toBe('Restore One')
      const now = await wholeSite(s)
      const differs = besides(apart(was, now), [after, there])
      expect(differs.filter(({ part }) => !part.startsWith('live '))).toEqual([])
      expect(besides(apart(deleted, now), [one, ...within])).toEqual([])
      expect(await byIds(s, one)).toEqual(ids)
      if (kind === 'document') expect(ids.comments).toHaveLength(1)
      expect(await waiting(s)).toEqual([])

      const last = await newest(s)
      expect(last?.name).toBe('Restore One')
      const undone = await reverted(s, last?.id as string)
      expect(undone.status, await undone.text()).toBe(200)
      expect(apart(deleted, await wholeSite(s))).toEqual([])
      expect((await restored(s, kind, one)).change?.name).toBe('Restore One')
      expect((await nodeOf(s, one))?.trashed).toBe(false)
    })

    test(`${WORDS[kind]}: to a place that is named, last in it`, async () => {
      const b = await branch(kind)
      const { s, one, other, there, within } = b
      await bin(s, kind, one)
      const deleted = await wholeSite(s)
      await restored(s, kind, one, other)
      const now = await wholeSite(s)
      expect(besides(apart(deleted, now), [one, ...within])).toEqual([])
      const beside = await under(s, kind, other)
      expect(beside.sort()).toEqual([one, there].sort())
      if (kind !== 'element' && kind !== 'element/folder')
        expect(await under(s, kind, other)).toEqual([there, one])
      const undone = await reverted(s, (await newest(s))?.id as string)
      expect(undone.status, await undone.text()).toBe(200)
      expect(apart(deleted, await wholeSite(s))).toEqual([])
    })

    test(`${WORDS[kind]}: with nothing recorded of how it was deleted, it comes back last`, async () => {
      const { s, one, place, before, after, within } = await branch(kind)
      await bin(s, kind, one)
      for (const table of ['change_item', 'content_transfer_change'] as const)
        await s.db.q.deleteFrom(table).execute()
      await restored(s, kind, one)
      expect((await newest(s))?.name).toBe('Restore One')
      if (kind === 'document' || kind === 'media')
        expect(await under(s, kind, place)).toEqual([before, after, one])
      for (const key of [one, ...within]) expect((await nodeOf(s, key))?.trashed).toBe(false)
    })

    test(`${WORDS[kind]}: two at once are one change`, async () => {
      const { s, one } = await branch(kind)
      await bin(s, kind, one)
      const changes = (await changesOf(s)).length
      const answers = await Promise.all([restore(s, kind, one), restore(s, kind, one)])
      const statuses = await Promise.all(answers.map(async (a) => [a.status, await a.text()]))
      expect(statuses.filter(([status]) => status === 200).length, `${statuses}`).toBe(1)
      expect((await nodeOf(s, one))?.trashed).toBe(false)
      expect(await changesOf(s)).toHaveLength(changes + 1)
      expect(await waiting(s)).toEqual([])
    })

    test(`stopped halfway, nothing is left of it, and it can be restored after: ${WORDS[kind]}`, async () => {
      const { s, one } = await branch(kind)
      await bin(s, kind, one)
      const deleted = await wholeSite(s)
      const changes = await changesOf(s)
      expectServerError('Stopped.')
      const over = atStopPoints((point) => {
        if (point === 'publish:all-written') throw new Error('Stopped.')
      })
      try {
        expect((await restore(s, kind, one)).status).toBe(500)
      } finally {
        over()
      }
      expect(apart(deleted, await wholeSite(s))).toEqual([])
      expect(await changesOf(s)).toEqual(changes)
      expect(await waiting(s)).toEqual([])
      await restored(s, kind, one)
    })
  }

  for (const kind of ['document', 'media'] as const)
    test(`${WORDS[kind]}: one put in its place since gives way to it`, async () => {
      const { s, one, place, before, after } = await branch(kind)
      await bin(s, kind, one)
      const since = await make(s, kind, 'Since', place)
      await s.ok('PUT', `/${kind}/sort`, {
        parent: { id: place },
        sorting: [before, since, after].map((id, sortOrder) => ({ id, sortOrder })),
      })
      await restored(s, kind, one)
      expect(await under(s, kind, place)).toEqual([before, one, since, after])
    })

  test('refused with nothing left of it: the place it was in is gone, and the place named is in the bin', async () => {
    const { s, one, place, other } = await branch('document')
    await bin(s, 'document', one)
    await bin(s, 'document', place)
    for (const target of [undefined, place]) {
      const answer = await restore(s, 'document', one, target)
      expect(`${answer.status} ${await answer.text()}`).toContain(
        'The restore target does not exist or is in the recycle bin.',
      )
      expect(await waiting(s)).toEqual([])
    }
    await s.ok('DELETE', `/recycle-bin/document/${place}`)
    const gone = await s.send('PUT', `/recycle-bin/document/${one}/restore`, {})
    expect(`${gone.status} ${await gone.text()}`).toContain('400')
    // The back office offers the top level then, and names it.
    await s.ok('PUT', `/recycle-bin/document/${one}/restore`, { target: null })
    expect(await under(s, 'document', null)).toContain(one)
    await bin(s, 'document', one)
    await restored(s, 'document', one, other)
  })

  test('refused while its type is gone, with nothing left of it', async () => {
    const s = await operationsSite()
    open.push(s)
    const type = await makeType(s, PAGE, undefined, { alias: 'going', name: 'Going' })
    const key = s.keyOf(
      await s.ok('POST', '/document', {
        documentType: { id: type },
        parent: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'One' }],
      }),
    )
    await bin(s, 'document', key)
    await s.ok('DELETE', `/document-type/${type}`)
    const answer = await restore(s, 'document', key)
    expect(`${answer.status} ${await answer.text()}`).toContain('has been deleted')
    expect(await waiting(s)).toEqual([])
  })

  test('a large media folder is restored by a job, which makes the change', async () => {
    const { s, one, place, within } = await branch('media')
    await bin(s, 'media', one)
    const queued: Array<{ name: string; payload: unknown }> = []
    const { server } = s.h
    const media = createMediaOperations({
      db: s.db,
      repository: { nodeState: server.schema.nodeState },
      events: createMediaEventSink({}),
      files: { remove: async () => {} },
      largeBranch: 1,
      background: () => ({
        enqueue: async (name, payload) => {
          queued.push({ name, payload })
          return 'job'
        },
      }),
      restoring: server.restoring,
    })
    const asked = await media.restore(systemActor('test'), one, undefined)
    expect(asked).toEqual({ ok: true, queued: 'job' })
    expect((await nodeOf(s, one))?.trashed).toBe(true)
    const [job] = queued
    expect(job?.name).toBe(MEDIA_JOBS.restore)
    await mediaJobHandlers(media).get(MEDIA_JOBS.restore)?.(job?.payload as never, {} as never)
    expect(await under(s, 'media', place)).toContain(one)
    for (const key of within) expect((await nodeOf(s, key))?.trashed).toBe(false)
    expect((await newest(s))?.name).toBe('Restore One')
  })

  test('put live again by itself, with the text it had', async () => {
    const { s, one } = await branch('document')
    const was = (await wholeSite(s)).get(`item ${one}`)
    await bin(s, 'document', one)
    await restored(s, 'document', one)
    await s.ok('PUT', `/document/${one}/publish`, { publishSchedules: [{ culture: null }] })
    expect((await wholeSite(s)).get(`item ${one}`)).toEqual(was)
  })
})

/** A restore made and not published, as one that is to be edited first is. */
const made = async (s: OperationsSite, kind: ContentKind | 'folder', key: string) => {
  const me = await s.read<{ id: string }>('/user/current')
  const done = await s.h.server.restoring(
    systemActor('Admin', { user: { id: me.id, name: 'Admin' } }),
    { kind: kind as never, key },
    { wait: true },
  )
  expect(done.ok, JSON.stringify(done)).toBe(true)
  return (done as { change: { key: string } }).change.key
}

describe(`a restore that waits (${dialectUnderTest}, story 1151)`, () => {
  for (const kind of KINDS)
    test(`${WORDS[kind]}: nothing in Main differs until it is published, and a second restore names it`, async () => {
      const { s, one } = await branch(kind)
      await bin(s, kind, one)
      const deleted = await wholeSite(s)
      const change = await made(s, kind === 'element/folder' ? 'folder' : kind, one)
      expect(apart(deleted, await wholeSite(s))).toEqual([])
      expect(await waiting(s)).toEqual(['Restore One'])
      const again = await restore(s, kind, one)
      expect(again.status).toBe(409)
      expect(await again.text()).toContain('Restore One')
      await s.ok('POST', `${WORKSPACES}/${change}/publish`, {})
      expect((await nodeOf(s, one))?.trashed).toBe(false)
      expect(await waiting(s)).toEqual([])
    })

  test('discarded, it stays in the bin and can be restored', async () => {
    const { s, one } = await branch('document')
    await bin(s, 'document', one)
    const deleted = await wholeSite(s)
    const change = await made(s, 'document', one)
    await s.ok('DELETE', `${WORKSPACES}/${change}`)
    expect(apart(deleted, await wholeSite(s))).toEqual([])
    await restored(s, 'document', one)
  })

  test('scheduled, it comes out at its time', async () => {
    const { s, one } = await branch('document')
    await bin(s, 'document', one)
    const change = await made(s, 'document', one)
    const at = new Date(Date.now() + 3_600_000)
    await s.ok('POST', `${WORKSPACES}/${change}/publish`, { at: at.toISOString() })
    expect((await nodeOf(s, one))?.trashed).toBe(true)
    await s.h.server.runScheduledWorkspaces(new Date(at.getTime() + 60_000))
    expect((await nodeOf(s, one))?.trashed).toBe(false)
  })

  test('one restored in Main meanwhile, as an earlier release beside this one does: it is refused', async () => {
    const { s, one } = await branch('document')
    await bin(s, 'document', one)
    const change = await made(s, 'document', one)
    const { nodeState } = s.h.server.schema
    await new DocumentRepository(s.db, { nodeState }).restore(one, undefined)
    const answer = await s.send('POST', `${WORKSPACES}/${change}/publish`, {})
    expect(answer.status).toBe(409)
    expect(await answer.text()).toContain('out of the recycle bin already')
  })
})

describe(`a restore is announced, for a site or a host that takes changes from here (${dialectUnderTest})`, () => {
  for (const kind of KINDS)
    test(`${WORDS[kind]}: once as a move, with the change its publish names`, async () => {
      const { s, one } = await branch(kind)
      await bin(s, kind, one)
      const events = async () =>
        (await s.db.q.selectFrom('content_event').select(['id', 'facts']).execute()).map((e) => ({
          id: String(e.id),
          ...(JSON.parse(String(e.facts)) as {
            webhook?: { alias: string; change?: { key: string; kind?: string; by?: string } }
          }),
        }))
      const seen = new Set((await events()).map(({ id }) => id))
      const { change } = await restored(s, kind, one)
      const told = (await events()).filter(({ id }) => !seen.has(id))
      const named = (alias: string) =>
        told.flatMap(({ webhook }) => (webhook?.alias === alias ? [webhook.change] : []))
      expect(named('Crombolo.ChangePublished')).toMatchObject([
        { key: change?.key, kind: 'move', by: 'person' },
      ])
      expect(named('Crombolo.WorkspacePublished')).toMatchObject([{ key: change?.key }])
    })
})

describe(`one of several deleted pages comes back (${dialectUnderTest})`, () => {
  test('through a change with no workspace: all but what is live is as it was, and the undo deletes it again', async () => {
    const s = await site()
    const was = await wholeSite(s)
    const deleting = await s.opened('Delete four')
    for (const key of [s.one, ...s.others, s.after])
      await s.ok('PUT', `/document/${key}/move-to-recycle-bin`, undefined, deleting)
    await s.ok('POST', `${WORKSPACES}/${deleting}/publish`, { accept: ['page-deleted'] })
    const deleted = await wholeSite(s)
    const { change } = await restored(s, 'document', s.one)
    expect(change?.name).toBe('Restore One en-US')

    const now = await wholeSite(s)
    const others = new Set([...s.others, s.after])
    const differs = apart(was, now).filter(({ thing }) => !others.has(thing.replace('item ', '')))
    expect(differs.filter(({ part }) => !part.startsWith('live '))).toEqual([])
    expect(new Set(differs.map(({ thing }) => thing))).toEqual(
      new Set([s.one, s.first, s.second].map((key) => `item ${key}`)),
    )
    const besides = apart(deleted, now).filter(({ thing }) =>
      others.has(thing.replace('item ', '')),
    )
    expect(besides).toEqual([])

    const [run] = await changesOf(s)
    const undone = await reverted(s, run as string)
    expect(undone.status, await undone.text()).toBe(200)
    expect(apart(deleted, await wholeSite(s))).toEqual([])
  })
})
