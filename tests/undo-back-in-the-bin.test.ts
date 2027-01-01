/** Story 1302: an undo leaves the recycle bin, and the order, as they were before the change, and says so. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { takenOut } from './support/out-of-the-bin.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { undo, undone } from './support/undone.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
let s: OperationsSite
afterEach(async () => {
  try {
    await expectUndamaged(s.h)
  } finally {
    await s.close()
  }
})

const newest = async () =>
  (await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=1`)).items[0]
    ?.id as string
const changed = async (act: (workspace: string) => Promise<unknown>) => {
  const here = await s.opened()
  await act(here)
  await s.publishing(here)
  return newest()
}
const where = async (key: string) => {
  const nodes = new NodeRepository(s.db)
  const node = await nodes.byKey(key)
  if (!node) return 'gone'
  const above = node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
  return `${node.trashed ? 'bin' : 'site'}: ${above?.text ?? 'the top'}`
}

for (const kind of ['document', 'media'] as const) {
  const bin = (key: string, workspace?: string) =>
    s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, workspace)
  const order = async (parent: string) =>
    (
      await s.read<{ items: Array<{ id: string }> }>(
        `/tree/${kind}/children?parentId=${parent}&skip=0&take=50`,
      )
    ).items.map(({ id }) => id)

  describe(`${kind} (${dialectUnderTest}, story 1302)`, () => {
    test('what the change made in something it then binned is in the bin, and named', async () => {
      s = await operationsSite()
      const shelf = await s.make(kind, 'Shelf')
      let made = ''
      let below = ''
      const change = await changed(async (here) => {
        made = await s.make(kind, 'Made', shelf, here)
        below = await s.make(kind, 'Below', made, here)
        await bin(shelf, here)
      })
      const { left } = await undone(s.h, change)
      expect(left).toEqual(['Goes to the recycle bin, because this change created it: "Made".'])
      expect([await where(shelf), await where(made), await where(below)]).toEqual([
        'site: the top',
        'bin: the top',
        'bin: Made',
      ])
    })

    test('what it took out of the bin into something it then binned is in the bin, and named', async () => {
      s = await operationsSite()
      const [shelf, was] = [await s.make(kind, 'Shelf'), await s.make(kind, 'Was')]
      const below = await s.make(kind, 'Below', was)
      await bin(was)
      const change = await changed(async (here) => {
        await takenOut(s.db, kind, was, shelf, here)
        await bin(shelf, here)
      })
      const { left, revertId } = await undone(s.h, change)
      expect(left).toEqual(['Goes back to the recycle bin, where it was before: "Was".'])
      expect([await where(shelf), await where(was), await where(below)]).toEqual([
        'site: the top',
        'bin: the top',
        'bin: Was',
      ])
      await undone(s.h, revertId)
      expect((await where(shelf)).split(':')[0]).toBe('bin')
      expect((await where(was)).split(':')[0]).toBe('bin')
    })

    test('one deleted from among others, and what they are in binned: each has its place', async () => {
      s = await operationsSite()
      const shelf = await s.make(kind, 'Shelf')
      const all: string[] = []
      for (const name of ['A', 'B', 'C']) all.push(await s.make(kind, name, shelf))
      const change = await changed(async (here) => {
        await s.ok('DELETE', `/${kind}/${all[1]}`, undefined, here)
        await bin(shelf, here)
      })
      await undone(s.h, change)
      expect(await order(shelf)).toEqual(all)
    })

    test('others put in order, and what they are in binned: they have the order they had', async () => {
      s = await operationsSite()
      const shelf = await s.make(kind, 'Shelf')
      const all: string[] = []
      for (const name of ['A', 'B', 'C']) all.push(await s.make(kind, name, shelf))
      const change = await changed(async (here) => {
        await s.ok(
          'PUT',
          `/${kind}/sort`,
          {
            parent: { id: shelf },
            sorting: [...all].reverse().map((id, sortOrder) => ({ id, sortOrder })),
          },
          here,
        )
        await bin(shelf, here)
      })
      await undone(s.h, change)
      expect(await order(shelf)).toEqual(all)
    })

    test('binned by itself out of what Main binned since: back in that, at once', async () => {
      s = await operationsSite()
      const shelf = await s.make(kind, 'Shelf')
      const one = await s.make(kind, 'One', shelf)
      const here = await s.opened()
      await bin(one, here)
      await bin(shelf)
      await s.publishing(here, ['in-recycle-bin'])
      const change = await newest()
      expect(await where(one)).toBe('bin: the top')
      const answer = await undo(s.h, change)
      expect([answer.change, answer.left]).toEqual([undefined, []])
      expect(await where(one)).toBe('bin: Shelf')
    })
  })
}

describe(`a change undone already (${dialectUnderTest}, story 1302)`, () => {
  const mayUndo = async (id: string) =>
    (await s.read<{ mayUndo: boolean }>(`${CHANGES}/${id}?undo=true`)).mayUndo

  test('offers no undo while its undo stands, and offers it again once that is undone', async () => {
    s = await operationsSite()
    const page = await s.make('document', 'Page')
    const change = await changed((here) => s.change('document', page, 'New', here))
    expect(await mayUndo(change)).toBe(true)
    const waiting = await undo(s.h, change)
    expect(await mayUndo(change)).toBe(true)
    await s.publishing(waiting.change?.key as string)
    const by = await newest()
    expect([await mayUndo(change), await mayUndo(by)]).toEqual([false, true])
    const again = await s.send('POST', `${CHANGES}/${change}/revert`, {})
    expect(again.status).toBe(409)
    expect(await again.text()).toContain('Already reverted by')
    await undone(s.h, by)
    expect([await mayUndo(change), await mayUndo(by)]).toEqual([true, false])
  })
})
