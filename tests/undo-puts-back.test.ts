/** Story 1023: an undo puts each thing back where it was, or says why it can't. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { changedInTheBin, deletedOut, takenOut } from './support/out-of-the-bin.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
let s: OperationsSite
afterEach(() => s.close())

async function where(key: string) {
  const at = await new NodeRepository(s.db).byKey(key)
  if (!at) return undefined
  const above = at.parentId > 0 ? await new NodeRepository(s.db).byId(at.parentId) : undefined
  return above?.key ?? (at.trashed ? 'bin' : null)
}
const trashed = async (key: string) => (await new NodeRepository(s.db).byKey(key))?.trashed
const newest = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=1`)).items[0]
    ?.id as string
const undo = (id: string, body: object = {}) => s.send('POST', `${CHANGES}/${id}/revert`, body)
const undone = async (id: string, body: object = {}) => {
  const answer = await undo(id, body)
  const text = await answer.text()
  expect(`${answer.status} ${text}`).toMatch(/^200/)
  return JSON.parse(text) as { revertId: string; undoWorkspace?: { key: string }; left: string[] }
}
/** Undoes a change in Main, or in a workspace that is then published. */
const undoneBy = async (id: string, inWorkspace: boolean) => {
  const { undoWorkspace, left } = await undone(id, inWorkspace ? { inWorkspace: true } : {})
  if (undoWorkspace) await s.publishing(undoWorkspace.key, ['in-recycle-bin'])
  return left
}
/** Refused before anything is done, saying these; the preview says them too. */
const refused = async (id: string, says: readonly string[], body: object = {}) => {
  const answer = await undo(id, body)
  const text = await answer.text()
  expect(`${answer.status} ${text}`).toMatch(/^409/)
  const preview = JSON.stringify(await s.read(`${CHANGES}/${id}/revert`))
  for (const each of says) {
    expect(text).toContain(each)
    expect(preview).toContain(each)
  }
}
const live = async (kind: 'document' | 'element', name: string, parent: string | null = null) => {
  const key = await s.make(kind, name, parent)
  await s.ok('PUT', `/${kind}/${key}/publish`, { publishSchedules: [{ culture: null }] })
  return key
}
const shelf = async (name: string) => {
  const id = crypto.randomUUID()
  await s.ok('POST', '/element/folder', { id, name, parent: null })
  return id
}
const nameOf = async (kind: string, key: string) =>
  (await s.read<{ variants: Array<{ name: string }> }>(`/${kind}/${key}`)).variants[0]?.name

describe(`an undo puts each thing back where it was (${dialectUnderTest}, story 1023)`, () => {
  for (const inWorkspace of [false, true]) {
    const there = inWorkspace ? 'in a workspace' : 'in Main'

    test(`undoing a publish ${there} puts back what it did to a Library item in the bin`, async () => {
      s = await operationsSite()
      const [box, other] = [await shelf('Box'), await shelf('Other')]
      const [moves, changes] = [
        await live('element', 'Moves', box),
        await live('element', 'Winter', box),
      ]
      await s.ok('PUT', `/element/folder/${box}/move-to-recycle-bin`)
      const workspace = await s.opened()
      // As a workspace of 0.117.0 did both.
      await takenOut(s.db, 'element', moves, other, workspace)
      await changedInTheBin(s.db, 'element', changes, 'Snow', workspace)
      await s.publishing(workspace, ['in-recycle-bin'])
      expect([await where(moves), await nameOf('element', changes)]).toEqual([other, 'Snow'])
      const left = await undoneBy(await newest(), inWorkspace)
      expect(await trashed(moves)).toBe(true)
      expect(await where(moves)).toBe('bin')
      expect(left.join(' ')).toContain('Moves')
      expect([await where(changes), await nameOf('element', changes)]).toEqual([box, 'Winter'])
    })

    test(`what was changed in the bin has that undone ${there}`, async () => {
      s = await operationsSite()
      const page = await live('document', 'Page')
      await s.ok('PUT', `/document/${page}/move-to-recycle-bin`)
      const workspace = await s.opened()
      await changedInTheBin(s.db, 'document', page, 'Page changed', workspace)
      await s.publishing(workspace, ['in-recycle-bin'])
      await undoneBy(await newest(), inWorkspace)
      expect(await nameOf('document', page)).toBe('Page')
      expect(await where(page)).toBe('bin')
    })

    test(`where what a page was in is gone, its undo ${there} is refused and says so`, async () => {
      s = await operationsSite()
      const body = inWorkspace ? { inWorkspace: true } : {}
      const [first, second] = [await live('document', 'First'), await live('document', 'Second')]
      const [page, binned] = [
        await live('document', 'Page', first),
        await live('document', 'Gone', first),
      ]
      await s.ok('PUT', `/document/${page}/move`, { target: { id: second } })
      const move = await newest()
      await s.ok('PUT', `/document/${binned}/move-to-recycle-bin`)
      const bin = await newest()
      await s.ok('PUT', `/document/${first}/move-to-recycle-bin`)
      const above = await newest()
      await refused(move, ['Page', 'First', 'in the recycle bin'], body)
      await refused(bin, ['Gone', 'First', 'in the recycle bin'], body)
      expect([await where(page), await where(binned)]).toEqual([second, 'bin'])
      await s.ok('DELETE', `/recycle-bin/document/${first}`)
      await refused(move, ['Page', 'deleted'], body)
      await refused(bin, ['Gone', 'deleted'], body)
      expect([await where(page), await where(binned)]).toEqual([second, 'bin'])
      expect(above).toBeDefined()
    })
  }

  test('undoing the undo of a binned folder names what was put in it since', async () => {
    s = await operationsSite()
    const box = await shelf('Box')
    await live('element', 'Winter', box)
    await s.ok('PUT', `/element/folder/${box}/move-to-recycle-bin`)
    const { revertId } = await undone(await newest())
    await live('element', 'Later', box)
    await refused(revertId, ['Box'])
    expect(await where(box)).toBe(null)
  })

  test('undone once what it was in is back, each goes where it was', async () => {
    s = await operationsSite()
    const first = await live('document', 'First')
    const page = await live('document', 'Page', first)
    await s.ok('PUT', `/document/${page}/move-to-recycle-bin`)
    const bin = await newest()
    await s.ok('PUT', `/document/${first}/move-to-recycle-bin`)
    await undone(await newest())
    await undone(bin)
    expect(await where(page)).toBe(first)
    expect(WORKSPACES).toBeDefined()
  })

  for (const inWorkspace of [false, true])
    test(`a branch a publish deleted from the bin goes back there whole, undone ${inWorkspace ? 'in a workspace says it is left' : 'in Main'}`, async () => {
      s = await operationsSite()
      const page = await live('document', 'Page')
      const below = await live('document', 'Below', page)
      await s.ok('PUT', `/document/${page}/move-to-recycle-bin`)
      const workspace = await s.opened()
      await deletedOut(s.db, 'document', page, workspace)
      await s.publishing(workspace)
      const left = await undoneBy(await newest(), inWorkspace)
      if (inWorkspace) {
        expect(left.join(' ')).toContain('Page')
        expect([await where(page), await where(below)]).toEqual([undefined, undefined])
      } else expect([await where(page), await where(below)]).toEqual(['bin', page])
    })

  test('a publish that put pages in order is undone after one of them is changed', async () => {
    s = await operationsSite()
    const top = await live('document', 'Top')
    const [one, two] = [await live('document', 'One', top), await live('document', 'Two', top)]
    const order = async () =>
      (
        await s.read<{ items: Array<{ id: string }> }>(
          `/tree/document/children?parentId=${top}&skip=0&take=9`,
        )
      ).items.map(({ id }) => id)
    const workspace = await s.opened()
    await s.ok(
      'PUT',
      '/document/sort',
      { parent: { id: top }, sorting: [two, one].map((id, sortOrder) => ({ id, sortOrder })) },
      workspace,
    )
    await s.publishing(workspace)
    const sorted = await newest()
    expect(await order()).toEqual([two, one])
    await s.change('document', one, 'One changed')
    await undone(sorted)
    expect(await order()).toEqual([one, two])
    expect(await nameOf('document', one)).toBe('One changed')
  })

  test('what was moved out of a Library folder since stops the undo that would bin it', async () => {
    s = await operationsSite()
    const box = await shelf('Box')
    const [stays, goes] = [await live('element', 'Stays', box), await live('element', 'Goes', box)]
    await s.ok('PUT', `/element/folder/${box}/move-to-recycle-bin`)
    await undone(await newest())
    const restored = await newest()
    await s.ok('PUT', `/element/${goes}/move`, { target: null })
    await refused(restored, ['Goes'])
    expect([await where(stays), await where(goes)]).toEqual([box, null])
    await s.ok('PUT', `/element/${goes}/move`, { target: { id: box } })
    await undone(restored)
    expect([await where(stays), await where(goes)]).toEqual([box, box])
  })

  test('a Library item deleted out of a folder in the bin comes back into it with the folder', async () => {
    s = await operationsSite()
    const box = await shelf('Box')
    const item = await live('element', 'Winter', box)
    await s.ok('PUT', `/element/folder/${box}/move-to-recycle-bin`)
    const binned = await newest()
    await deletedOut(s.db, 'element', item)
    expect(await where(item)).toBeUndefined()
    expect((await undone(binned)).left).toEqual([])
    expect([await where(box), await where(item)]).toEqual([null, box])
    expect(await nameOf('element', item)).toBe('Winter')
    const { variants } = await s.read<{ variants: Array<{ state: string }> }>(`/element/${item}`)
    expect(variants[0]?.state).toBe('Published')
  })
})
