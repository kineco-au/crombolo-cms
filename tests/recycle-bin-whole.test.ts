/** Story 1017: what is done with something in the recycle bin is kept whole, or refused saying why. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { asMainWriter, NodeRepository, type NodeRow } from '@crombolo/data'
import { type ContentSet, exportBundle, importBundle, revertRun } from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { changedInTheBin } from './support/out-of-the-bin.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
let s: OperationsSite
afterEach(() => s.close())

const node = (key: string) => new NodeRepository(s.db).byKey(key)
/** What an item is in: its parent's key, null at the top level, `bin` in the recycle bin by itself. */
async function where(key: string) {
  const at = await node(key)
  if (!at) return undefined
  const above = at.parentId > 0 ? await new NodeRepository(s.db).byId(at.parentId) : undefined
  return above?.key ?? (at.trashed ? 'bin' : null)
}
const folder = async (name: string, parent: string | null = null) => {
  const key = crypto.randomUUID()
  await s.ok('POST', '/element/folder', { id: key, name, parent: parent && { id: parent } })
  return key
}
const item = async (name: string, parent: string) => {
  const key = await s.make('element', name, parent)
  await s.ok('PUT', `/element/${key}/publish`, { publishSchedules: [{ culture: null }] })
  return key
}
const newest = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=1`)).items[0]
    ?.id as string
const undo = (id: string) => s.send('POST', `${CHANGES}/${id}/revert`, {})
const undone = async (id: string) => {
  const answer = await undo(id)
  const text = await answer.text()
  expect(`${answer.status} ${text}`).toMatch(/^200/)
  return (JSON.parse(text) as { revertId: string }).revertId
}
const titled = async (key: string) =>
  (await s.read<{ values: Array<{ value: unknown }> }>(`/element/${key}`)).values[0]?.value

/** Shelf / Box / Winter, all as they were made. */
const shelved = async () => {
  const shelf = await folder('Shelf')
  const box = await folder('Box', shelf)
  const winter = await item('Winter', box)
  return { shelf, box, winter }
}
const binned = async (key: string, kind = 'element/folder') => {
  await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`)
  return newest()
}

describe(`the recycle bin and its undos (${dialectUnderTest}, story 1017)`, () => {
  // As 0.117.0 let a person change it: no operation does since story 1150.
  for (const [what, whole] of [
    ['its folder was binned', true],
    ['it was binned', false],
  ] as const)
    test(`a Library item changed in the bin once ${what}: the undo is refused, and names it`, async () => {
      s = await operationsSite()
      const { shelf, winter } = await shelved()
      const change = whole ? await binned(shelf) : await binned(winter, 'element')
      await changedInTheBin(s.db, 'element', winter, 'Snow')
      const answer = await undo(change)
      expect(answer.status).toBe(409)
      expect(await answer.text()).toContain('Snow')
      expect(await titled(winter)).toBe('Snow')
      expect((await node(winter))?.trashed).toBe(true)
    })

  test('undoing the undo of a binned folder puts it in the bin whole, any number of times', async () => {
    s = await operationsSite()
    const { shelf, box, winter } = await shelved()
    const places = async () => [await where(shelf), await where(box), await where(winter)]
    let last = await binned(shelf)
    expect(await places()).toEqual(['bin', shelf, box])
    for (const stands of [false, true, false, true]) {
      last = await undone(last)
      expect(await places()).toEqual([stands ? 'bin' : null, shelf, box])
      const live = (await s.standing())[winter]?.served
      expect(live ? live.name : null).toBe(stands ? null : 'Winter')
    }
  })

  test('site revert of a Library import takes its folder and what is in it to the bin together', async () => {
    s = await operationsSite()
    const { shelf, box, winter } = await shelved()
    const { set } = await exportBundle(s.db, {
      roots: [(await node(shelf)) as NodeRow],
      asGiven: [shelf],
      descendants: true,
      snapshot: 'published',
      blueprints: false,
      withBlobs: false,
      siteName: 'Source',
      nodeId: 'source',
    })
    await binned(shelf)
    await s.ok('DELETE', '/recycle-bin/element')
    const places = async () => [await where(shelf), await where(box), await where(winter)]
    expect(await places()).toEqual([undefined, undefined, undefined])
    const { runId } = await asMainWriter({ goesAhead: true, silent: true, since: new Date() }, () =>
      importBundle(s.db, set as ContentSet, { publish: true }),
    )
    expect(await places()).toEqual([null, shelf, box])
    let last = runId as string
    for (const stands of [false, true, false]) {
      const done = await revertRun(s.db, last, { nodeId: 'test', mayOpen: 'everyone' })
      expect(done.runId, JSON.stringify(done.check.outstanding)).toBeDefined()
      last = done.runId as string
      expect(await places()).toEqual([stands ? null : 'bin', shelf, box])
      const live = (await s.standing())[winter]?.served
      expect(live ? live.name : null).toBe(stands ? 'Winter' : null)
    }
  })

  test('a page in the bin is copied with what is below it, one in the bin by itself left out', async () => {
    s = await operationsSite()
    const top = await s.make('document', 'Top')
    const one = await s.make('document', 'One', top)
    await s.make('document', 'Two', one)
    const apart = await s.make('document', 'Apart', top)
    await binned(apart, 'document')
    await binned(top, 'document')
    const copy = s.keyOf(
      await s.ok('POST', `/document/${top}/copy`, {
        target: null,
        relateToOriginal: false,
        includeDescendants: true,
      }),
    )
    const pages = await s.seen('document')
    expect(pages.map(({ name }) => name).sort()).toEqual(['One', 'Top', 'Two'])
    expect(pages.find(({ name }) => name === 'One')?.parent).toBe(copy)
    expect(pages.find(({ name }) => name === 'Two')?.parent).toBe(
      pages.find(({ name }) => name === 'One')?.key as string,
    )
  })
})
