/** Story 1028: what is restored while it is being deleted from the recycle bin stays. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { createDocumentOperations, createElementOperations, systemActor } from '@crombolo/content'
import { type Db, NodeRepository } from '@crombolo/data'
import { createElementPort } from '../packages/server/src/adapters/elements.ts'
import { createContentEventSink } from '../packages/server/src/content-events.ts'
import { beforeLock } from './support/before-lock.ts'
import { dialectUnderTest } from './support/db.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

const actor = systemActor('editor')
let s: OperationsSite
beforeAll(async () => {
  s = await operationsSite()
}, 120_000)
afterAll(() => s?.close())

const pages = (db: Db = s.db) =>
  createDocumentOperations({
    db,
    repository: { nodeState: s.h.server.schema.nodeState },
    events: createContentEventSink({}),
  })
const library = (db: Db = s.db) =>
  createElementOperations({
    db,
    store: (tx) => createElementPort(tx, { nodeState: s.h.server.schema.nodeState }),
    events: { record: async () => {} },
  })
const trashed = async (key: string) => (await new NodeRepository(s.db).byKey(key))?.trashed

describe(`restored as it is deleted from the bin (${dialectUnderTest}, story 1028)`, () => {
  const branch = async () => {
    const top = await s.make('document', s.fresh('Top'), null)
    const below = await s.make('document', s.fresh('Below'), top)
    expect((await pages().trash(actor, top)).ok).toBe(true)
    return { top, below }
  }
  const restore = (key: string) => async () =>
    expect((await pages().restore(actor, key, null)).ok).toBe(true)

  test('a page deleted by itself stays, with what is below it', async () => {
    const { top, below } = await branch()
    const done = await pages(beforeLock(s.db, restore(top))).delete(actor, top, { fromBin: true })
    expect([await trashed(top), await trashed(below)]).toEqual([false, false])
    expect(done).toMatchObject({ ok: false, status: 400 })
  }, 60_000)

  test('some deleted as one are all left', async () => {
    const { top, below } = await branch()
    const other = await branch()
    const done = await pages(beforeLock(s.db, restore(top))).deleteFromBin(actor, [other.top, top])
    expect([await trashed(top), await trashed(below)]).toEqual([false, false])
    expect(await trashed(other.top)).toBe(true)
    expect(done).toMatchObject({ ok: false, status: 400 })
  }, 60_000)

  test('a page stays as the whole bin is emptied, and the rest goes', async () => {
    const { top, below } = await branch()
    const other = await branch()
    const done = await pages(beforeLock(s.db, restore(top))).emptyBin(actor)
    expect(done.ok).toBe(true)
    expect([await trashed(top), await trashed(below)]).toEqual([false, false])
    expect(await trashed(other.top)).toBeUndefined()
  }, 60_000)

  test('a Library item and a folder stay, by themselves and as the bin is emptied', async () => {
    for (const all of [false, true])
      for (const folder of [false, true]) {
        const operations = library()
        const made = folder
          ? await operations.createFolder(actor, { name: s.fresh('Folder'), parentKey: null })
          : { ok: true as const, key: await s.make('element', s.fresh('Item'), null) }
        if (!made.ok) throw new Error(made.reason)
        const { key } = made
        const inside = folder ? await s.make('element', s.fresh('Inside'), key) : key
        await (folder ? operations.trashFolder(actor, key) : operations.trash(actor, key))
        expect(await trashed(inside)).toBe(true)
        const meanwhile = library(
          beforeLock(s.db, async () =>
            expect(
              (await operations[folder ? 'restoreFolder' : 'restore'](actor, key, null)).ok,
            ).toBe(true),
          ),
        )
        await (all ? meanwhile.emptyBin(actor) : meanwhile.remove(actor, key))
        expect([await trashed(key), await trashed(inside)]).toEqual([false, false])
      }
  }, 60_000)
})
