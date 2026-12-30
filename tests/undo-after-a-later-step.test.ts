/** Story 1060: an undo in Main after a later step puts back what it can, and says what it can't. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { takenOut } from './support/out-of-the-bin.ts'
import { expectUndamaged } from './support/undamaged.ts'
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
const live = async (name: string, parent: string | null = null) => {
  const key = await s.make('document', name, parent)
  await s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
  return key
}
const bin = (kind: string, key: string, workspace?: string) =>
  s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, undefined, workspace)
const place = async (key: string) => {
  const nodes = new NodeRepository(s.db)
  const node = await nodes.byKey(key)
  const above = node && node.parentId > 0 ? await nodes.byId(node.parentId) : undefined
  return { in: above?.key ?? null, binned: node?.trashed }
}
/** What the preview and the undo each say is left. */
const undone = async (id: string, inWorkspace: boolean) => {
  const query = inWorkspace ? '?inWorkspace=true' : ''
  const preview = await s.read<{ left: string[] }>(`${CHANGES}/${id}/revert${query}`)
  const answer = await s.ok('POST', `${CHANGES}/${id}/revert`, inWorkspace ? { inWorkspace } : {})
  const { left, undoWorkspace } = (await answer.json()) as {
    left: string[]
    undoWorkspace?: { key: string }
  }
  expect(preview.left).toEqual(left)
  if (undoWorkspace) await s.publishing(undoWorkspace.key, ['in-recycle-bin'])
  return left
}

describe(`an undo after a later step (${dialectUnderTest}, story 1060)`, () => {
  for (const inWorkspace of [false, true]) {
    const there = inWorkspace ? 'in a workspace' : 'in Main'

    test(`what was moved out of the bin since is left where it is and named, ${there}`, async () => {
      s = await operationsSite()
      const [first, second] = [await live('First'), await live('Second')]
      const page = await live('Page', first)
      const under = await live('Under', page)
      const stays = await live('Stays', first)
      await bin('document', first)
      const change = await newest()
      await takenOut(s.db, 'document', page, second)
      expect(await undone(change, inWorkspace)).toEqual([
        'Left where it is, as it has been moved out of the recycle bin since: "Page" and "Under".',
      ])
      expect(await place(page)).toEqual({ in: second, binned: false })
      expect(await place(under)).toEqual({ in: page, binned: false })
      expect(await place(stays)).toEqual({ in: first, binned: false })
    })

    test(`what was binned by itself since is left there and named, ${there}`, async () => {
      s = await operationsSite()
      const first = await live('First')
      const page = await live('Page', first)
      const workspace = await s.opened()
      await bin('document', page, workspace)
      await bin('document', first)
      const change = await newest()
      await s.publishing(workspace, ['page-deleted', 'in-recycle-bin'])
      expect(await undone(change, inWorkspace)).toEqual(['Left in the recycle bin: "Page".'])
      expect(await place(page)).toEqual({ in: null, binned: true })
      expect(await place(first)).toEqual({ in: null, binned: false })
    })

    test(`nothing is named but what is in the bin by itself, ${there}`, async () => {
      s = await operationsSite()
      const [first, second] = [await live('First'), await live('Second')]
      const page = await live('Page', first)
      const stays = await live('Stays', first)
      await bin('document', first)
      const change = await newest()
      const workspace = await s.opened()
      await takenOut(s.db, 'document', page, second, workspace)
      await s.publishing(workspace)
      const moved = await newest()
      expect(moved).not.toBe(change)
      await s.ok('POST', `${CHANGES}/${moved}/revert`, {})
      expect((await place(page)).binned).toBe(true)
      // Undone, a move out of the bin puts it there by itself (story 935).
      expect(await undone(change, inWorkspace)).toEqual(['Left in the recycle bin: "Page".'])
      expect(await place(stays)).toEqual({ in: first, binned: false })
    })
  }

  test('a file restored, and binned with its folder since: undoing the restore names it', async () => {
    s = await operationsSite()
    const folder = await s.make('media', 'Folder')
    const file = await s.make('media', 'File', folder)
    await bin('media', file)
    await s.ok('PUT', `/recycle-bin/media/${file}/restore`, { target: { id: folder } })
    const restore = await newest()
    await bin('media', folder)
    const answer = await s.send('POST', `${CHANGES}/${restore}/revert`, {})
    const text = await answer.text()
    expect(`${answer.status} ${text}`).toMatch(/^409/)
    expect(text).toContain('File')
    expect(await place(file)).toEqual({ in: folder, binned: true })
  })

  for (const inWorkspace of [false, true])
    test(`one live with a newer draft, deleted from the bin, goes back into what it was in, undone in ${inWorkspace ? 'a workspace' : 'Main'}`, async () => {
      s = await operationsSite()
      const first = await live('First')
      const page = await live('Page', first)
      await s.change('document', page, 'Newer')
      await bin('document', page)
      const change = await newest()
      await s.ok('DELETE', `/recycle-bin/document/${page}`)
      await undone(change, inWorkspace)
      expect(await place(page)).toEqual({ in: first, binned: false })
    })
})
