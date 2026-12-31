/** What the Management API's recycle bin does for somebody who may not open what is in it. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import {
  DocumentPermissions as D,
  ElementPermissions as E,
  MediaPermissions as M,
} from '@crombolo/core'
import { NodeRepository, UserGroupRepository } from '@crombolo/data'
import { windowOf } from '../packages/server/src/adapters/bin-tree.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { remoteAs } from './support/remote-as.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(120_000)

let s: OperationsSite
afterEach(() => s?.close())

/** Somebody with every right but to open: pages by a rule on each, the rest by their group. */
async function closedTo(pages: readonly string[], ...without: string[]): Promise<Harness> {
  const all = (await new UserGroupRepository(s.db).byAlias('admin'))?.permissions ?? []
  const granular = pages.flatMap((key) =>
    all.flatMap((permission) =>
      permission.startsWith('Umb.Document.') && permission !== D.Read
        ? [{ key, permission, context: 'Document' }]
        : [],
    ),
  )
  return personWith(granular, without)
}

/** Somebody with every right but these, and rights of their own on the pages named. */
async function personWith(
  granular: ReadonlyArray<{ key: string; permission: string; context: string }>,
  without: readonly string[] = [],
): Promise<Harness> {
  const groups = new UserGroupRepository(s.db)
  const { id: _, ...admins } = (await groups.byAlias('admin')) as { id: number }
  const all = (await groups.byAlias('admin'))?.permissions ?? []
  const some = {
    ...admins,
    key: crypto.randomUUID(),
    alias: 'some',
    name: 'Some',
    permissions: all.filter((permission) => !without.includes(permission)),
    granular,
  }
  expect(await groups.save(some as never)).toBe('saved')
  return signInAsGroup(s.h, 'some')
}

const REMOTE = {
  config: {
    remote: {
      enabled: true,
      environment: 'production',
      protected: false,
      approvals: false,
      maxUploadBytes: 1024 ** 3,
    },
  },
}

const inBin = async (key: string) => (await new NodeRepository(s.db).byKey(key))?.trashed

const KINDS = {
  document: () => s.make('document', 'Shut'),
  media: () => s.make('media', 'Shut'),
  element: () => s.make('element', 'Shut'),
  'element/folder': async () => {
    const id = crypto.randomUUID()
    await s.ok('POST', '/element/folder', { id, name: 'Shut', parent: null })
    return id
  },
}

/** One of a kind in the bin, somebody who may not open it, and what each is told of a key. */
async function binned(kind: keyof typeof KINDS) {
  s = await operationsSite()
  const key = await KINDS[kind]()
  await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, {})
  const some = await closedTo(kind === 'document' ? [key] : [], M.Read, E.Read)
  const bin = `${V1}/recycle-bin/${kind}`
  const told = async (asked: Promise<Response>) => {
    const answer = await asked
    return { status: answer.status, text: await answer.text() }
  }
  return {
    key,
    restore: (who: Harness, which: string, body: object) =>
      told(who.put(`${bin}/${which}/restore`, body)),
    remove: (who: Harness, which: string) => told(who.del(`${bin}/${which}`)),
    some,
  }
}

describe('a window of what is in the bin', () => {
  const rows = [1, 2, 3, 4].map((id) => ({ id }))
  for (const [id, before, after, items, totalBefore, totalAfter] of [
    [1, 5, 1, [1, 2], 0, 2],
    [3, 1, 0, [2, 3], 1, 1],
    [4, 0, 9, [4], 3, 0],
  ] as const)
    test(`${before} before ${id} and ${after} after it`, () =>
      expect(windowOf(rows, id, before, after)).toEqual({
        items: items.map((each) => ({ id: each })),
        totalBefore,
        totalAfter,
      }))
  test('round one that isn’t there', () => expect(windowOf(rows, 9, 1, 1)).toBeUndefined())
})

describe(`the recycle bin, for somebody who may not open what is in it (${dialectUnderTest})`, () => {
  for (const kind of Object.keys(KINDS) as Array<keyof typeof KINDS>) {
    test(`${kind}: one is no more there to restore than one that isn’t`, async () => {
      const { key, some, restore } = await binned(kind)
      for (const body of [{ target: null }, {}]) {
        const told = await restore(some, key, body)
        expect(told).toEqual(await restore(some, crypto.randomUUID(), body))
        expect(told.status).toBe(404)
        expect(await inBin(key)).toBe(true)
      }
      expect((await restore(s.h, key, { target: null })).status).toBe(200)
      expect(await inBin(key)).toBe(false)
    })

    test(`${kind}: nor to delete`, async () => {
      const { key, some, remove } = await binned(kind)
      const told = await remove(some, key)
      expect(told).toEqual(await remove(some, crypto.randomUUID()))
      expect(told.status).toBe(404)
      expect(await inBin(key)).toBe(true)
      expect((await remove(s.h, key)).status).toBe(200)
      expect(await inBin(key)).toBeUndefined()
    })
  }

  test('document: emptying it deletes what they may open, and leaves and counts the rest', async () => {
    s = await operationsSite()
    const names = ['Seen', 'Shut', 'Shut too']
    const [seen, ...shut] = (await Promise.all(names.map((name) => s.make('document', name)))) as [
      string,
      string,
      string,
    ]
    for (const key of [seen, ...shut]) await s.ok('PUT', `/document/${key}/move-to-recycle-bin`, {})
    const some = await closedTo(shut)
    const emptied = await some.del(`${V1}/recycle-bin/document`)
    expect(emptied.status).toBe(200)
    expect(await inBin(seen)).toBeUndefined()
    for (const key of shut) expect(await inBin(key)).toBe(true)
    expect(told(emptied)).toEqual(['2 items you may not open or delete stay'])
    // Nothing is left that is theirs to delete.
    const left = await some.json<Left>(`${BACKOFFICE}/crombolo/api/recycle-bin/content`)
    expect(left).toMatchObject({ total: 0, hidden: 2, may: { empty: false } })
    const whole = await s.h.del(`${V1}/recycle-bin/document`)
    expect(told(whole)).toEqual(['Recycle bin emptied'])
    for (const key of shut) expect(await inBin(key)).toBeUndefined()
  })

  for (const [kind, section, make] of [
    ['media', 'media', KINDS.media],
    ['element', 'library', KINDS['element/folder']],
  ] as const)
    test(`${kind}: emptying it leaves all of it to somebody who may open none`, async () => {
      s = await operationsSite()
      const key = await make()
      const binned = kind === 'media' ? 'media' : 'element/folder'
      await s.ok('PUT', `/${binned}/${key}/move-to-recycle-bin`, {})
      const some = await closedTo([], M.Read, E.Read)
      const emptied = await some.del(`${V1}/recycle-bin/${kind}`)
      expect(emptied.status).toBe(200)
      expect(await inBin(key)).toBe(true)
      expect(told(emptied)).toEqual(['1 item you may not open or delete stays'])
      const left = await some.json<Left>(`${BACKOFFICE}/crombolo/api/recycle-bin/${section}`)
      expect(left).toMatchObject({ total: 0, hidden: 1, may: { empty: false } })
      expect((await s.h.del(`${V1}/recycle-bin/${kind}`)).status).toBe(200)
      expect(await inBin(key)).toBeUndefined()
    })

  interface Left {
    total: number
    hidden: number
    may: { empty: boolean }
  }
  /** What an answer has the back office say. */
  const told = (answer: Response) =>
    (JSON.parse(answer.headers.get('umb-notifications') ?? '[]') as Array<{ message: string }>).map(
      ({ message }) => message,
    )

  interface Tree {
    total?: number
    totalBefore?: number
    totalAfter?: number
    items: Array<{ id: string }>
  }
  const tree = async (who: Harness, path: string) => {
    const answer = await who.call(`${V1}/recycle-bin/${path}`)
    const found = answer.ok ? ((await answer.json()) as Tree) : { items: [] }
    return { ...found, status: answer.status, items: found.items.map(({ id }) => id) }
  }

  test('document: its tree has what they may open, and nothing of the rest', async () => {
    s = await operationsSite()
    const top = async (name: string) => {
      const key = await s.make('document', name)
      const below = [await s.make('document', 'Open', key), await s.make('document', 'Shut', key)]
      return { key, open: below[0] as string, shut: below[1] as string }
    }
    const [first, shut, last] = [await top('First'), await top('Shut'), await top('Last')]
    for (const { key } of [first, shut, last])
      await s.ok('PUT', `/document/${key}/move-to-recycle-bin`, {})
    const some = await closedTo([shut.key, first.shut, last.shut])
    const all = await tree(s.h, 'document/root?skip=0&take=10')
    expect(all.items.toSorted()).toEqual([first.key, shut.key, last.key].toSorted())
    const [one, two] = all.items.filter((key) => key !== shut.key) as [string, string]
    expect(await tree(some, 'document/root?skip=0&take=10')).toMatchObject({
      total: 2,
      items: [one, two],
    })
    expect(await tree(some, 'document/root?skip=1&take=1')).toMatchObject({
      total: 2,
      items: [two],
    })
    const children = (key: string) => `document/children?parentId=${key}&skip=0&take=10`
    expect(await tree(some, children(first.key))).toMatchObject({ total: 1, items: [first.open] })
    expect(await tree(some, children(shut.key))).toMatchObject({ total: 0, items: [] })
    const siblings = (key: string, before = 5, after = 5) =>
      `document/siblings?target=${key}&before=${before}&after=${after}`
    expect(await tree(some, siblings(one))).toMatchObject({
      totalBefore: 0,
      totalAfter: 0,
      items: [one, two],
    })
    expect(await tree(some, siblings(two, 0, 0))).toMatchObject({
      totalBefore: 1,
      totalAfter: 0,
      items: [two],
    })
    expect((await tree(some, siblings(shut.key))).status).toBe(404)
    const parentOf = (key: string) => some.call(`${V1}/recycle-bin/document/${key}/original-parent`)
    expect((await parentOf(shut.key)).status).toBe(404)
    expect((await parentOf(first.key)).status).toBe(200)
  })

  for (const kind of ['media', 'element'] as const)
    test(`${kind}: its tree has nothing for somebody who may open none of them`, async () => {
      s = await operationsSite()
      const key = await (kind === 'media' ? KINDS.media() : KINDS['element/folder']())
      const below = await s.make(kind, 'Within', key)
      const binned = kind === 'media' ? 'media' : 'element/folder'
      await s.ok('PUT', `/${binned}/${key}/move-to-recycle-bin`, {})
      const some = await closedTo([], M.Read, E.Read)
      const root = `${kind}/root?skip=0&take=10`
      const children = `${kind}/children?parentId=${key}&skip=0&take=10`
      const siblings = `${kind}/siblings?target=${key}&before=5&after=5`
      expect((await tree(s.h, root)).items).toEqual([key])
      expect((await tree(s.h, children)).items).toEqual([below])
      expect((await tree(s.h, siblings)).items).toEqual([key])
      expect(await tree(some, root)).toMatchObject({ total: 0, items: [] })
      expect(await tree(some, children)).toMatchObject({ total: 0, items: [] })
      expect((await tree(some, siblings)).status).toBe(404)
    })

  for (const kind of Object.keys(KINDS) as Array<keyof typeof KINDS>)
    test(`${kind}: a place they may not open is refused as one that isn’t there (story 1292)`, async () => {
      s = await operationsSite(REMOTE as never)
      const key = await KINDS[kind]()
      const closed = {
        page: await s.make('document', 'Closed'),
        ...(kind === 'media' ? {} : { media: await s.make('media', 'Closed') }),
        ...(kind.startsWith('element') ? {} : { item: await s.make('element', 'Closed') }),
      }
      await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, {})
      const some = await personWith(
        [{ key: closed.page, permission: D.Permissions, context: 'Document' }],
        [...(closed.media ? [M.Read] : []), ...(closed.item ? [E.Read] : [])],
      )
      const remote = await remoteAs(some)
      const ways = {
        'the back office': (id: string) =>
          some.put(`${V1}/recycle-bin/${kind}/${key}/restore`, { target: { id } }),
        'the command line': (target: string) =>
          remote(`recycle-bin/${key}/restore`, 'POST', { target }),
      }
      for (const [way, restore] of Object.entries(ways)) {
        const told = async (id: string) => {
          const answer = await restore(id)
          return { status: answer.status, text: await answer.text() }
        }
        const none = await told(crypto.randomUUID())
        expect(none.status).toBeGreaterThanOrEqual(400)
        for (const [what, id] of Object.entries(closed))
          expect({ way, what, ...(await told(id)) }).toEqual({ way, what, ...none })
        expect(await inBin(key)).toBe(true)
      }
    })

  test('document: who may open every page is told that a place isn’t there (story 1292)', async () => {
    const { key, restore } = await binned('document')
    const told = await restore(s.h, key, { target: { id: crypto.randomUUID() } })
    expect([told.status, told.text.includes('does not exist')]).toEqual([400, true])
  })

  test('emptied from the command line, what they may not open is counted, unnamed, and stays', async () => {
    s = await operationsSite(REMOTE as never)
    const shut = {
      content: await KINDS.document(),
      media: await KINDS.media(),
      library: await KINDS['element/folder'](),
    }
    const open = await s.make('document', 'Seen')
    for (const [binned, key] of [
      ['document', shut.content],
      ['media', shut.media],
      ['element/folder', shut.library],
      ['document', open],
    ])
      await s.ok('PUT', `/${binned}/${key}/move-to-recycle-bin`, {})
    const remote = await remoteAs(await closedTo([shut.content], M.Read, E.Read))
    const planned = await remote('recycle-bin/plan-empty', 'POST', {
      kinds: ['content', 'media', 'library'],
    })
    const plan = await planned.text()
    expect(planned.status, plan).toBe(200)
    expect(plan).not.toContain('Shut')
    expect(JSON.parse(plan)).toMatchObject({ items: [{ key: open }], hidden: 3 })
    const items = [
      ...Object.entries(shut).map(([kind, key]) => ({ kind, key })),
      { kind: 'content', key: open },
    ]
    const emptied = await remote('recycle-bin/empty', 'POST', { items })
    expect(emptied.status).toBe(200)
    expect(((await emptied.json()) as { deleted: string[] }).deleted).toEqual([open])
    for (const key of Object.values(shut)) expect(await inBin(key)).toBe(true)
    expect(await inBin(open)).toBeUndefined()
  })
})
