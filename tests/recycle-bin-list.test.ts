/** Story 1154: what the back office's list of the recycle bin is given, and what it isn't. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { systemActor } from '@crombolo/content'
import { DocumentPermissions as D, ElementPermissions as E } from '@crombolo/core'
import { type Db, DbDate, NodeRepository, UserGroupRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './support/harness.ts'
import { countingQueries } from './support/query-count.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(120_000)

const BIN = `${BACKOFFICE}/crombolo/api/recycle-bin`
let s: OperationsSite
afterEach(() => s?.close())

type Kind = 'content' | 'media' | 'library'
interface Row {
  key: string
  name: string
  kind: Kind
  folder?: true
  trashedAt: string | null
  by: { key: string; name: string } | null
  place: { names: Array<string | null>; gone: boolean }
  below: number
  goesAt: string | null
  restoring?: true
  typeGone?: string[]
}
interface List {
  items: Row[]
  total: number
  hidden: number
  may: { empty: boolean }
}
interface Item extends Row {
  with?: { key: string; name: string | null }
  change?: string
  went: Array<{ key: string; name: string; folder?: true }>
  wentHidden: number
  may: { restore: boolean; delete: boolean }
}
interface Plan {
  back: { key: string | null; names: Array<string | null>; gone: boolean; may: boolean }
  to?: { names: Array<string | null> }
  below: number
  live?: true
  sees: { everyone?: true; nobody?: true; groups?: string[]; members?: number } | null
}

const bin = (kind: string, key: string, workspace?: string) =>
  s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, workspace)
const list = (kind: Kind, query = '', workspace?: string) =>
  s.read<List>(`${BIN}/${kind}?${query}`, workspace)
const item = (key: string) => s.read<Item>(`${BIN}/items/${key}`)
const plan = (key: string, to = '') =>
  s.read<Plan>(`${BIN}/items/${key}/restore${to && `?to=${to}`}`)
const folder = async (name: string, parent: string | null = null) => {
  const id = crypto.randomUUID()
  await s.ok('POST', '/element/folder', { id, name, parent: parent && { id: parent } })
  return id
}
const names = ({ items }: List) => items.map(({ name }) => name)

async function person(alias: string, over: Record<string, unknown>): Promise<Harness> {
  const groups = new UserGroupRepository(s.db)
  const { id: _, ...admins } = (await groups.byAlias('admin')) as { id: number }
  const key = crypto.randomUUID()
  expect(await groups.save({ ...admins, key, alias, name: alias, ...over } as never)).toBe('saved')
  return signInAsGroup(s.h, alias)
}
const permissions = async () =>
  (await new UserGroupRepository(s.db).byAlias('admin'))?.permissions ?? []

/** Copies of one deleted page, as many as asked for, each deleted a second after the last. */
async function copies(db: Db, key: string, count: number) {
  const of = await new NodeRepository(db).byKey(key)
  const only = async (table: 'node' | 'content' | 'document', column: string) =>
    (await db.q
      .selectFrom(table)
      .selectAll()
      .where(column as never, '=', of?.id as never)
      .executeTakeFirstOrThrow()) as Record<string, unknown>
  const [node, content, document] = [
    await only('node', 'id'),
    await only('content', 'node_id'),
    await only('document', 'node_id'),
  ]
  const first = 1_000_000
  const at = Date.parse('2026-01-01T00:00:00Z')
  const stamp = (n: number) => DbDate.toDb(new Date(at + n * 1000))
  for (let from = 0; from < count; from += 500) {
    const some = Array.from({ length: Math.min(500, count - from) }, (_, i) => from + i)
    const into = (table: 'node' | 'content' | 'document', rows: Array<Record<string, unknown>>) =>
      db.q
        .insertInto(table)
        .values(rows as never)
        .execute()
    await into(
      'node',
      some.map((n) => ({
        ...node,
        id: first + n,
        unique_id: crypto.randomUUID(),
        text: `Copy ${n}`,
        path: String(node.path).replace(/[^,]+$/, String(first + n)),
      })),
    )
    await into(
      'content',
      some.map((n) => ({ ...content, node_id: first + n })),
    )
    await into(
      'document',
      some.map((n) => ({ ...document, node_id: first + n, trashed_date: stamp(n) })),
    )
  }
}

describe(`the list of the recycle bin (${dialectUnderTest}, story 1154)`, () => {
  test('says of each what it is, where it was, who deleted it and when, and when it goes', async () => {
    s = await operationsSite({ config: { recycleBinDays: 30 } })
    const home = await s.make('document', 'Home')
    const services = await s.make('document', 'Services', home)
    const rigging = await s.make('document', 'Rigging', services)
    await s.make('document', 'Ropes', rigging)
    await s.make('document', 'Masts', rigging)
    const alone = await s.make('document', 'Alone')
    await bin('document', rigging)
    await bin('document', alone)
    const found = await list('content')
    expect(found).toMatchObject({ total: 2, hidden: 0, may: { empty: true } })
    expect(names(found)).toEqual(['Alone', 'Rigging'])
    expect(found.items[0]).toMatchObject({ place: { names: [], gone: false }, below: 0 })
    const row = found.items[1] as Row
    expect(row).toMatchObject({
      key: rigging,
      kind: 'content',
      place: { names: ['Home', 'Services'], gone: false },
      below: 2,
    })
    expect(row.by?.name).toBeTruthy()
    const days =
      (Date.parse(row.goesAt as string) - Date.parse(row.trashedAt as string)) / 86_400_000
    expect(Math.round(days)).toBe(30)
    expect(row.restoring ?? row.typeGone).toBeUndefined()
  })

  test('is each section’s own, a Library folder among its items', async () => {
    s = await operationsSite({ config: { recycleBinDays: 0 } })
    const pictures = await s.make('media', 'Pictures')
    const shelf = await folder('Shelf')
    await s.make('element', 'Winter', shelf)
    const loose = await s.make('element', 'Summer')
    await bin('media', pictures)
    await bin('element/folder', shelf)
    await bin('element', loose)
    expect(names(await list('content'))).toEqual([])
    expect((await list('media')).items).toMatchObject([{ name: 'Pictures', goesAt: null }])
    expect((await list('library')).items).toMatchObject([
      { name: 'Summer' },
      { name: 'Shelf', folder: true, below: 1 },
    ])
    expect((await s.send('GET', `${BIN}/users`)).status).toBe(404)
  })

  test('says where the place is gone, and where another change restores it', async () => {
    s = await operationsSite()
    const old = await s.make('document', 'Old')
    const [one, two] = [
      await s.make('document', 'One', old),
      await s.make('document', 'Two', null),
    ] as const
    await bin('document', one)
    await bin('document', two)
    await bin('document', old)
    const me = await s.read<{ id: string }>('/user/current')
    const waits = await s.h.server.restoring(
      systemActor('Admin', { user: { id: me.id, name: 'Admin' } }),
      { kind: 'document', key: two },
      { wait: true },
    )
    expect(waits.ok).toBe(true)
    const rows = new Map((await list('content')).items.map((row) => [row.name, row]))
    expect(rows.get('One')).toMatchObject({ place: { gone: true } })
    expect(rows.get('Two')).toMatchObject({ restoring: true })
    expect((await item(two)).may).toEqual({ restore: false, delete: true })
    expect((await item(one)).may).toEqual({ restore: true, delete: true })
    expect((await plan(one)).back).toMatchObject({ gone: true, may: false })
  })

  test('is found by name, a page at a time', async () => {
    s = await operationsSite()
    for (const name of ['Rigging', 'Old rigging', 'Sails'])
      await bin('document', await s.make('document', name))
    const found = await list('content', 'search=RIGG&take=1')
    expect([names(found), found.total]).toEqual([['Old rigging'], 2])
    const rest = await list('content', 'search=RIGG&take=1&skip=1')
    expect(names(rest)).toEqual(['Rigging'])
    expect((await list('content', 'search=nothing')).total).toBe(0)
  })

  test('reads ten thousand deleted pages a page at a time', async () => {
    s = await operationsSite()
    const one = await s.make('document', 'One')
    await bin('document', one)
    await copies(s.db, one, 10_000)
    const { result, count } = await countingQueries(s.db, () => list('content', 'take=20'))
    expect([result.total, names(result).slice(0, 3)]).toEqual([
      10_001,
      ['One', 'Copy 9999', 'Copy 9998'],
    ])
    expect(count.reads).toBeLessThan(200)
    expect(names(await list('content', 'take=2&skip=9999'))).toEqual(['Copy 1', 'Copy 0'])
    expect((await list('content', 'search=copy 77')).total).toBe(111)
  })

  test('is Main’s in a workspace, where nothing in it is restored or deleted', async () => {
    s = await operationsSite()
    await bin('document', await s.make('document', 'One'))
    const workspace = await s.opened()
    const found = await list('content', '', workspace)
    expect([names(found), found.may]).toEqual([['One'], { empty: false }])
    const there = await s.read<Item>(`${BIN}/items/${found.items[0]?.key}`, workspace)
    expect(there.may).toEqual({ restore: false, delete: false })
  })
})

describe(`an item of the recycle bin (${dialectUnderTest}, story 1154)`, () => {
  test('is given with what went with it and the change that deleted it', async () => {
    s = await operationsSite()
    const one = await s.make('document', 'One')
    const below = await s.make('document', 'Below', one)
    await bin('document', one)
    const read = await item(one)
    expect(read).toMatchObject({
      name: 'One',
      went: [{ key: below, name: 'Below' }],
      wentHidden: 0,
      may: { restore: true, delete: true },
    })
    const { items } = await s.read<{ items: Array<{ id: string }> }>(
      `${BACKOFFICE}/crombolo/api/changes?skip=0&take=1`,
    )
    expect(read.change).toBe(items[0]?.id)
  })

  test('that went with another says which, and isn’t restored or deleted by itself', async () => {
    s = await operationsSite()
    const one = await s.make('document', 'One')
    const below = await s.make('document', 'Below', one)
    await bin('document', one)
    expect(await item(below)).toMatchObject({
      with: { key: one, name: 'One' },
      may: { restore: false, delete: false },
    })
  })

  test('that isn’t in the bin isn’t there', async () => {
    s = await operationsSite()
    const one = await s.make('document', 'One')
    for (const key of [one, crypto.randomUUID(), 'one'])
      expect((await s.send('GET', `${BIN}/items/${key}`)).status).toBe(404)
  })

  test('says who will see it where it was, and in another place', async () => {
    s = await operationsSite()
    await s.ok('POST', '/member-group', { name: 'Friends' })
    const login = await s.make('document', 'Sign in')
    const closed = await s.make('document', 'Closed')
    await s.ok('POST', `/document/${closed}/public-access`, {
      memberGroupNames: ['Friends'],
      memberUserNames: [],
      loginDocument: { id: login },
      errorDocument: { id: login },
    })
    const one = await s.make('document', 'One', closed)
    await bin('document', one)
    expect(await plan(one)).toMatchObject({
      back: { key: closed, names: ['Closed'], gone: false, may: true },
      below: 0,
      sees: { groups: ['Friends'], members: 0 },
    })
    expect(await plan(one, 'top')).toMatchObject({ to: { names: [] }, sees: { everyone: true } })
    expect(await plan(one, login)).toMatchObject({
      to: { names: ['Sign in'] },
      sees: { everyone: true },
    })
    const pictures = await s.make('media', 'Pictures')
    await bin('media', pictures)
    expect(await plan(pictures)).toMatchObject({ live: true, sees: { everyone: true } })
    const loose = await s.make('element', 'Summer')
    await bin('element', loose)
    expect((await plan(loose)).sees).toBeNull()
  })
})

describe(`restoring to the top level, named as the place (${dialectUnderTest}, story 1154)`, () => {
  for (const [kind, at] of [
    ['document', 'document'],
    ['media', 'media'],
    ['element', 'element'],
  ] as const)
    test(`${kind}: it goes there, whether what it was in is there, in the bin or gone`, async () => {
      s = await operationsSite()
      const parents = { there: '', binned: '', gone: '' }
      for (const how of Object.keys(parents) as Array<keyof typeof parents>) {
        const parent = kind === 'element' ? await folder(how) : await s.make(kind, how)
        const one = await s.make(kind, `In ${how}`, parent)
        await bin(at, one)
        const holder = kind === 'element' ? 'element/folder' : at
        if (how !== 'there') await bin(holder, parent)
        if (how === 'gone') await s.ok('DELETE', `/recycle-bin/${holder}/${parent}`)
        await s.ok('PUT', `/recycle-bin/${at}/${one}/restore`, { target: null, top: true })
        const node = await new NodeRepository(s.db).byKey(one)
        expect([how, node?.trashed, node?.level]).toEqual([how, false, 1])
      }
    })
})

describe(`who the recycle bin is for (${dialectUnderTest}, story 1154)`, () => {
  test('what somebody may not open isn’t named, and is counted', async () => {
    s = await operationsSite()
    const top = await s.make('document', 'Secret place')
    const shut = await s.make('document', 'Shut')
    const seen = await s.make('document', 'Seen', top)
    const inside = await s.make('document', 'Inside', seen)
    await bin('document', shut)
    await bin('document', seen)
    const all = await permissions()
    const closed = [top, shut, inside].flatMap((key) =>
      all
        .filter((p) => p !== D.Read)
        .slice(0, 1)
        .map((permission) => ({ key, permission, context: 'Document' })),
    )
    const who = await person('some', { granular: closed })
    const found = await who.json<List>(`${BIN}/content`)
    expect([names(found), found.total, found.hidden]).toEqual([['Seen'], 1, 1])
    expect(found.items[0]?.place).toEqual({ names: [null], gone: false })
    expect(JSON.stringify(found)).not.toContain('Secret place')
    expect((await who.json<List>(`${BIN}/content?search=Shut`)).hidden).toBe(0)
    expect((await who.call(`${BIN}/items/${shut}`)).status).toBe(404)
    const read = await who.json<Item>(`${BIN}/items/${seen}`)
    expect([read.went, read.wentHidden]).toEqual([[], 1])
  })

  test('a place somebody may not open is answered as one that isn’t there, and nothing is restored to it', async () => {
    s = await operationsSite()
    await s.ok('POST', '/member-group', { name: 'Friends' })
    const login = await s.make('document', 'Sign in')
    const shut = await s.make('document', 'Shut')
    await s.ok('POST', `/document/${shut}/public-access`, {
      memberGroupNames: ['Friends'],
      memberUserNames: [],
      loginDocument: { id: login },
      errorDocument: { id: login },
    })
    const [one, inShut] = [await s.make('document', 'One'), await s.make('document', 'Two', shut)]
    await bin('document', one)
    await bin('document', inShut)
    const who = await person('kept-out', {
      granular: [{ key: shut, permission: D.Permissions, context: 'Document' }],
    })
    const looked = (key: string, to: string) =>
      who.json<Plan>(`${BIN}/items/${key}/restore?to=${to}`)
    const nowhere = crypto.randomUUID()
    const closed = await looked(one, shut)
    expect(closed).toMatchObject({ to: { names: [null] }, sees: null })
    expect(closed).toEqual(await looked(one, nowhere))
    expect(await looked(one, login)).toMatchObject({
      to: { names: ['Sign in'] },
      sees: { everyone: true },
    })
    const back = await who.json<Plan>(`${BIN}/items/${inShut}/restore`)
    expect(back).toMatchObject({ back: { names: [null], may: false }, sees: null })
    const refused = await who.put(`${V1}/recycle-bin/document/${one}/restore`, {
      target: { id: shut },
    })
    const said = await refused.text()
    expect(refused.status, said).toBe(403)
    expect(said).not.toContain('Shut')
    expect((await new NodeRepository(s.db).byKey(one))?.trashed).toBe(true)
  })

  test('someone who doesn’t start at the top has no recycle bin', async () => {
    s = await operationsSite()
    const home = await s.make('document', 'Home')
    const one = await s.make('document', 'One')
    await bin('document', one)
    const top = { root: true, key: null }
    const who = await person('low', {
      startNodes: {
        document: { root: false, key: home },
        media: top,
        element: top,
        blueprint: top,
      },
    })
    expect((await who.call(`${BIN}/content`)).status).toBe(403)
    expect((await who.call(`${BIN}/items/${one}`)).status).toBe(404)
    expect((await who.call(`${BIN}/media`)).status).toBe(200)
  })

  test('is offered only what each may do', async () => {
    s = await operationsSite()
    const one = await s.make('document', 'One')
    const loose = await s.make('element', 'Summer')
    await bin('document', one)
    await bin('element', loose)
    const all = await permissions()
    const reads = await person('reads', {
      permissions: all.filter((p) => ![D.Delete, D.Move, E.Delete, E.Move].includes(p as never)),
    })
    const mends = await person('mends', {
      permissions: all.filter((p) => ![D.Delete, E.Delete].includes(p as never)),
    })
    for (const [who, may] of [
      [reads, { restore: false, delete: false }],
      [mends, { restore: true, delete: false }],
    ] as const)
      for (const [kind, key] of [
        ['content', one],
        ['library', loose],
      ] as const) {
        expect((await who.json<List>(`${BIN}/${kind}`)).may).toEqual({ empty: false })
        expect((await who.json<Item>(`${BIN}/items/${key}`)).may).toEqual(may)
      }
  })
})
