/** Story 1152: what is in the recycle bin goes by itself after a time. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { systemActor } from '@crombolo/content'
import {
  ChangeRepository,
  DbDate,
  NodeRepository,
  pauseWrites,
  readKeyValue,
  resumeWrites,
} from '@crombolo/data'
import type { ServerHandle } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { mediaLanguageSite } from './support/media-languages.ts'
import { CHANGES, changesOf, reverted } from './support/operation-site.ts'
import { secondServer } from './support/second-server.ts'
import { meanwhile, stoppedAt } from './support/stopped-at.ts'
import { apart, wholeSite } from './support/whole-site.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)
const DAY = 86_400_000
const FROM = 'Crombolo.RecycleBin.ExpiresFrom'
const WHY = 'Removed from the recycle bin after 30 days'

const open: Array<{ close(): Promise<unknown> }> = []
afterEach(async () => {
  for (const one of open.splice(0).reverse()) await one.close()
})

type Kind = 'document' | 'media' | 'element' | 'element/folder'
const KINDS = ['document', 'media', 'element', 'element/folder'] as const
const BIN = `${BACKOFFICE}/crombolo/api/recycle-bin`
const LIST = { document: 'content', media: 'media', element: 'library' } as const
const WORDS: Record<Kind, string> = {
  document: 'a page',
  media: 'a media folder',
  element: 'a Library item',
  'element/folder': 'a Library folder',
}

const at = (days: number) => new Date(Date.now() + days * DAY)
const run = (server: ServerHandle, days: number) => server.jobs.runBinExpiry(at(days))

async function site(config: Parameters<typeof operationsSite>[0] = {}) {
  const s = await operationsSite(config)
  open.push(s)
  return s
}
async function beside(s: OperationsSite, config: Parameters<typeof secondServer>[1] = {}) {
  const server = await secondServer(s.h.server, config)
  open.push(server)
  return server
}
const make = async (s: OperationsSite, kind: Kind, name: string, parent: string | null = null) => {
  if (kind !== 'element/folder') return s.make(kind, name, parent)
  const id = crypto.randomUUID()
  await s.ok('POST', '/element/folder', { id, name, parent: parent && { id: parent } })
  return id
}
const bin = (s: OperationsSite, kind: Kind, key: string, workspace?: string) =>
  s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, workspace)
const nodeOf = (s: OperationsSite, key: string) => new NodeRepository(s.db).byKey(key)
const there = async (s: OperationsSite, keys: readonly string[]) =>
  Promise.all(keys.map(async (key) => (await nodeOf(s, key)) !== undefined))

/** One of a kind with what its kind may have below it, in the bin; `before` it was deleted. */
async function binned(kind: Kind, s?: OperationsSite) {
  const its = s ?? (await site())
  const top = await make(its, kind, 'Old')
  const keys = [top]
  if (kind !== 'element')
    keys.push(await make(its, kind === 'element/folder' ? 'element' : kind, 'Below', top))
  const before = await wholeSite(its)
  await bin(its, kind, top)
  return { s: its, top, keys, before }
}
/** How many saved versions of an item a workspace has. */
const editsIn = async (s: OperationsSite, workspace: string, key: string) => {
  const rows = await s.db.q
    .selectFrom('workspace_document as d')
    .innerJoin('workspace as w', 'w.id', 'd.workspace_id')
    .select('d.node_id')
    .where('w.key', '=', workspace)
    .where('d.node_id', '=', (await nodeOf(s, key))?.id as number)
    .execute()
  return rows.length
}
/** As something deleted by an earlier release, or by the site's own code: in no change. */
const inNoChange = async (s: OperationsSite) => {
  for (const table of ['change_item', 'content_transfer_change'] as const)
    await s.db.q.deleteFrom(table).execute()
}
/** When it went to the bin: null where that was not recorded. */
const binnedOn = async (s: OperationsSite, key: string, days: number | null) => {
  const node = await nodeOf(s, key)
  const date = days === null ? null : DbDate.toDb(at(days))
  await s.db.q
    .updateTable('document')
    .set({ trashed_date: date })
    .where('node_id', '=', node?.id as number)
    .execute()
  await s.db.q
    .updateTable('node')
    .set({ trashed_date: date })
    .where('id', '=', node?.id as number)
    .where('trashed_date', 'is not', null)
    .execute()
}
const audited = (s: OperationsSite) =>
  s.db.q
    .selectFrom('audit_entry')
    .select(['action', 'entity_key', 'entity_name', 'user_key', 'detail'])
    .where('detail', '=', WHY)
    .orderBy('id')
    .execute()
const undo = async (s: OperationsSite, change: string) => {
  const done = await reverted(s, change)
  expect(done.status, await done.text()).toBe(200)
}

describe(`what is in the bin goes by itself (${dialectUnderTest}, story 1152)`, () => {
  for (const kind of KINDS) {
    test(`${WORDS[kind]}: on the 30th day with what went there with it, once, and its change brings it back`, async () => {
      const { s, top, keys, before } = await binned(kind)
      const other = await beside(s)
      const changes = await changesOf(s)
      expect((await run(s.h.server, 29)).deleted).toEqual([])
      expect(await there(s, keys)).toEqual(keys.map(() => true))

      const went = await Promise.all([run(s.h.server, 31), run(other, 31)])
      expect(went.flatMap(({ deleted }) => deleted)).toEqual([top])
      expect(await there(s, keys)).toEqual(keys.map(() => false))
      const said = await audited(s)
      expect(said).toHaveLength(1)
      expect(said[0]).toMatchObject({ action: 'Delete', entity_name: 'Old', user_key: null })
      expect((await run(s.h.server, 32)).deleted).toEqual([])

      expect(await changesOf(s)).toEqual(changes)
      await undo(s, changes[0] as string)
      expect(apart(before, await wholeSite(s))).toEqual([])
    })

    test(`${WORDS[kind]} in no change: the run’s own change keeps it, and its undo puts it back in the bin`, async () => {
      const { s, top, keys } = await binned(kind)
      await inNoChange(s)
      const was = await wholeSite(s)
      const changes = await changesOf(s)
      expect((await run(s.h.server, 31)).deleted).toEqual([top])
      expect(await there(s, keys)).toEqual(keys.map(() => false))
      const made = (await changesOf(s)).filter((id) => !changes.includes(id))
      expect(made).toHaveLength(1)
      const change = await s.read<{ name: string; owner: unknown }>(`${CHANGES}/${made[0]}`)
      expect(change).toMatchObject({ name: WHY, owner: null })
      await undo(s, made[0] as string)
      expect(apart(was, await wholeSite(s))).toEqual([])
      expect((await nodeOf(s, top))?.trashed).toBe(true)
      // It is there for as long again, as something deleted today is.
      expect((await run(s.h.server, 29)).deleted).toEqual([])
      expect((await run(s.h.server, 31)).deleted).toEqual([top])
    })

    test(`${WORDS[kind]} restored at that moment stays, and so does one deleted again since`, async () => {
      const { s, top, keys } = await binned(kind)
      const again = await binned(kind, s)
      await binnedOn(s, top, -2)
      const went = await meanwhile(
        'recycle-bin:due',
        async () => {
          await s.ok('PUT', `/recycle-bin/${kind}/${top}/restore`, { target: null })
          await s.ok('PUT', `/recycle-bin/${kind}/${again.top}/restore`, { target: null })
          await bin(s, kind, again.top)
          await binnedOn(s, again.top, 5)
        },
        () => run(s.h.server, 31),
      )
      expect(went.deleted).toEqual([])
      expect((await nodeOf(s, top))?.trashed).toBe(false)
      expect(await there(s, [...keys, ...again.keys])).not.toContain(false)
      expect((await run(s.h.server, 36)).deleted).toEqual([again.top])
    })

    test(`${WORDS[kind]} an open change restores stays while it is open`, async () => {
      const { s, top, keys } = await binned(kind)
      const me = await s.read<{ id: string }>('/user/current')
      const asked = { kind: kind === 'element/folder' ? 'folder' : kind, key: top }
      const made = await s.h.server.restoring(
        systemActor('Admin', { user: { id: me.id, name: 'Admin' } }),
        asked as never,
        { wait: true },
      )
      const { key } = (made as { change: { key: string } }).change
      const went = await run(s.h.server, 40)
      expect(went.deleted).toEqual([])
      expect(went.passed).toEqual([top])
      expect(await there(s, keys)).not.toContain(false)
      await s.ok('DELETE', `${WORKSPACES}/${key}`)
      expect((await run(s.h.server, 41)).deleted).toEqual([top])
    })

    const placed = { element: ['it'], 'element/folder': ['one below it'] } as const
    for (const where of placed[kind as 'element'] ?? (['it', 'one below it'] as const))
      test(`${WORDS[kind]} stays while an open workspace has edited ${where} (story 1329)`, async () => {
        const s = await site()
        const top = await make(s, kind, 'Old')
        const its = kind === 'element/folder' ? 'element' : kind
        const below = kind === 'element' ? top : await make(s, its, 'Below', top)
        const edited = where === 'it' ? top : below
        const [first, last] = [await s.opened('First'), await s.opened('Last')]
        for (const workspace of [first, last]) await s.change(its, edited, 'Work', workspace)
        await bin(s, kind, top)
        expect(await run(s.h.server, 40)).toEqual({ deleted: [], passed: [top] })
        expect(await there(s, [top, below])).toEqual([true, true])
        expect(await editsIn(s, last, edited)).toBe(1)
        const row = async () =>
          (await s.read<{ items: Array<{ edited?: true }> }>(`${BIN}/${LIST[its]}`)).items[0]
        expect((await row())?.edited).toBe(true)

        await s.ok('DELETE', `${WORKSPACES}/${first}`)
        expect((await run(s.h.server, 41)).passed).toEqual([top])
        await s.ok('DELETE', `${WORKSPACES}/${last}`)
        expect((await row())?.edited).toBeUndefined()
        expect((await run(s.h.server, 42)).deleted).toEqual([top])
      })
  }

  test('one an open workspace only deletes goes', async () => {
    const s = await site()
    const key = await make(s, 'document', 'Old')
    const workspace = await s.opened()
    await bin(s, 'document', key, workspace)
    await bin(s, 'document', key)
    expect((await run(s.h.server, 40)).deleted).toEqual([key])
  })

  test('what was there at the upgrade goes 30 days after it, whenever it was deleted', async () => {
    const { s, top: old } = await binned('document')
    const [undated, later, folder] = [
      (await binned('media', s)).top,
      (await binned('element', s)).top,
      (await binned('element/folder', s)).top,
    ]
    await binnedOn(s, old, -400)
    await binnedOn(s, undated, null)
    await binnedOn(s, later, 7)
    await binnedOn(s, folder, -400)
    expect((await run(s.h.server, 0)).deleted).toEqual([])
    expect((await run(s.h.server, 29.9)).deleted).toEqual([])
    expect((await run(s.h.server, 30.1)).deleted.sort()).toEqual([old, undated, folder].sort())
    expect((await run(s.h.server, 36)).deleted).toEqual([])
    expect((await run(s.h.server, 37.1)).deleted).toEqual([later])
  })

  test('off, nothing goes; on again, the days are counted from then', async () => {
    const { s, top } = await binned('document')
    await binnedOn(s, top, -400)
    expect(await readKeyValue(s.db, FROM)).toBeDefined()
    const off = await beside(s, { recycleBinDays: 0 })
    expect(await readKeyValue(s.db, FROM)).toBeUndefined()
    expect((await run(off, 1000)).deleted).toEqual([])
    expect((await run(s.h.server, 1000)).deleted).toEqual([])
    expect((await run(s.h.server, 1029)).deleted).toEqual([])
    expect((await run(s.h.server, 1031)).deleted).toEqual([top])
  })

  test('as many days as the site says, and the audit log says how many', async () => {
    const s = await site({ config: { recycleBinDays: 1 } })
    const { top } = await binned('document', s)
    expect((await run(s.h.server, 0.9)).deleted).toEqual([])
    expect((await run(s.h.server, 1.1)).deleted).toEqual([top])
    const [entry] = await s.db.q
      .selectFrom('audit_entry')
      .select('detail')
      .where('entity_key', '=', top)
      .where('action', '=', 'Delete')
      .execute()
    expect(entry?.detail).toBe('Removed from the recycle bin after 1 day')
  })

  test('nothing goes while editing is paused', async () => {
    const { s, top } = await binned('document')
    await pauseWrites(s.db, { reason: 'a restore', by: 'test' })
    expect((await run(s.h.server, 31)).deleted).toEqual([])
    await resumeWrites(s.db)
    expect((await run(s.h.server, 31)).deleted).toEqual([top])
  })

  test('one no longer let go is left, and what is due after it goes', async () => {
    const s = await site()
    const login = await make(s, 'document', 'Sign in')
    const closed = await make(s, 'document', 'Closed')
    await s.ok('PUT', `/document/${login}/publish`, { publishSchedules: [{ culture: null }] })
    await s.ok('POST', '/member-group', { name: 'Friends' })
    await s.ok('POST', `/document/${closed}/public-access`, {
      memberGroupNames: ['Friends'],
      memberUserNames: [],
      loginDocument: { id: login },
      errorDocument: { id: login },
    })
    const { top } = await binned('document', s)
    // As an earlier release could leave it: a sign-in page in the bin that a page still uses.
    const root = (await nodeOf(s, top)) as NonNullable<Awaited<ReturnType<typeof nodeOf>>>
    const it = (await nodeOf(s, login)) as typeof root
    await s.db.q
      .updateTable('node')
      .set({ parent_id: root.parentId, trashed: s.db.dialect.boolValue(true) as boolean })
      .where('id', '=', it.id)
      .execute()
    const went = await run(s.h.server, 31)
    expect(went).toEqual({ deleted: [top], passed: [login] })
    expect((await run(s.h.server, 32)).passed).toEqual([login])
    await s.db.q
      .updateTable('node')
      .set({ parent_id: it.parentId, trashed: s.db.dialect.boolValue(false) as boolean })
      .where('id', '=', it.id)
      .execute()
  })

  test('what a workspace had changed goes once its change is undone there, and one it published goes', async () => {
    const s = await site()
    const key = await make(s, 'document', 'Worked on')
    const other = await make(s, 'document', 'Beside it')
    const workspace = await s.opened()
    await s.change('document', key, 'Changed there', workspace)
    await s.change('document', other, 'Changed too', workspace)
    const live = await make(s, 'document', 'Published from one')
    const closed = await s.opened('Closed')
    await s.change('document', live, 'Changed and published', closed)
    await s.publishing(closed)
    await bin(s, 'document', live)
    await bin(s, 'document', key)
    expect(await run(s.h.server, 31)).toEqual({ deleted: [live], passed: [key] })
    await s.ok('DELETE', `${WORKSPACES}/${workspace}/changes/${key}`)
    expect((await run(s.h.server, 32)).deleted).toEqual([key])
  })

  test('a server stopped partway: the one that stopped it at is whole, and another does the rest', async () => {
    const { s, top } = await binned('document')
    const [second, third] = [
      (await binned('element/folder', s)).top,
      (await binned('media', s)).top,
    ]
    await inNoChange(s)
    for (const [n, key] of [top, second, third].entries()) await binnedOn(s, key, n / 100)
    await stoppedAt('recycle-bin:due', () => run(s.h.server, 31), 2)
    expect(await there(s, [top, second, third])).toEqual([false, true, true])
    const other = await beside(s)
    // Its turn is its own for a while yet.
    expect((await run(other, 31)).deleted).toEqual([])
    await s.db.q.deleteFrom('key_value').where('key', '=', 'Crombolo.RecycleBin.Expiring').execute()
    expect((await run(other, 31)).deleted).toEqual([second, third])
    const changes = await s.read<{ items: Array<{ id: string; name: string; state: string }> }>(
      `${CHANGES}?skip=0&take=50`,
    )
    const [its, ...more] = changes.items.filter(({ name }) => name === WHY)
    expect(more).toEqual([])
    expect(its?.state).toBe('published')
    await undo(s, its?.id as string)
    for (const key of [top, second, third]) expect((await nodeOf(s, key))?.trashed).toBe(true)
  })

  test('what one change holds is told once, and each deletion as one from the bin is', async () => {
    const s = await site()
    await binned('media', s)
    await binned('media', s)
    await inNoChange(s)
    await s.db.q.deleteFrom('content_event').execute()
    await run(s.h.server, 31)
    const told = await s.db.q.selectFrom('content_event').select('kind').orderBy('kind').execute()
    expect(told.map(({ kind }) => kind)).toEqual([
      'change-published',
      'mediaDeleted',
      'mediaDeleted',
    ])
    expect(await new ChangeRepository(s.db).list(0, 1)).toMatchObject({ items: [{ name: WHY }] })
  })

  test('media: its file is kept its own days from then, and comes back with it', async () => {
    const s = await mediaLanguageSite({ type: { varies: false }, config: {}, files: {} })
    open.push(s)
    const key = await s.create('Front', [await s.file(null, 'front.png')])
    const src = await s.src(key)
    await s.done(await s.h.put(`/umbraco/management/api/v1/media/${key}/move-to-recycle-bin`, {}))
    for (const table of ['change_item', 'content_transfer_change'] as const)
      await s.db.q.deleteFrom(table).execute()
    expect((await run(s.h.server, 31)).deleted).toEqual([key])
    expect(s.stored(src)).toBe(false)
    expect(existsSync(join(s.root, 'media', '.deleted'))).toBe(true)
    const [change] = (await s.h.json<{ items: Array<{ id: string }> }>(CHANGES)).items
    await s.done(await s.h.post(`${CHANGES}/${change?.id}/revert`, {}))
    expect(s.stored(src)).toBe(true)
    expect((await new NodeRepository(s.db).byKey(key))?.trashed).toBe(true)
  })
})
