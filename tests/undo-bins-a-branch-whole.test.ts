/** Story 1275: a branch that an undo deletes goes to the recycle bin as one. */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { takenAway } from '../packages/server/src/change-undo.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { undone } from './support/undone.ts'
import { type OperationsSite, operationsSite } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

describe('what an undo deletes', () => {
  const of = (id: number, path: string, forGood?: true) => ({
    key: `k${id}`,
    kind: 'document' as const,
    node: { id, path } as never,
    ...(forGood ? { forGood } : {}),
  })
  const [top, below, deep] = [of(1, '-1,1'), of(2, '-1,1,2'), of(3, '-1,1,2,3')]
  const alone = (key: string) => ({
    path: `places/${key}`,
    before: JSON.stringify({ parentKey: null, trashed: true }),
  })
  test.each([
    ['a branch goes as one', [top, below, deep], [], ['k1']],
    ['what is below another that stays goes by itself', [below, deep], [], ['k2']],
    [
      'one that was in the bin by itself goes there first',
      [top, below, deep],
      ['k3'],
      ['k3', 'k1'],
    ],
    ['one whose type goes is deleted, not binned', [top, of(2, '-1,1,2', true)], [], ['k1', 'k2']],
    ['and with it what is below it', [of(1, '-1,1', true), of(2, '-1,1,2', true)], [], ['k1']],
  ])('%s', (_, pages, itself, goes) => {
    const places = itself.map(alone)
    expect(takenAway(pages, places).map(({ key }) => key)).toEqual(goes)
  })
})

describe(`a branch an undo deletes (${dialectUnderTest}, story 1275)`, () => {
  let s: OperationsSite
  beforeAll(async () => {
    s = await operationsSite()
  })
  afterAll(() => s.close())

  const at = async (key: string) => {
    const node = await new NodeRepository(s.db).byKey(key)
    return { id: node?.id, parentId: node?.parentId, trashed: node?.trashed }
  }
  const published = async (workspace: string) => {
    await s.publishing(workspace)
    const { items } = await s.read<{ items: Array<{ id: string }> }>(CHANGES)
    return items[0]?.id as string
  }

  for (const kind of ['document', 'media'] as const) {
    const what = kind === 'document' ? 'pages' : 'media'
    test(`${what} made three deep are in the bin as they stood, and come out together`, async () => {
      const here = await s.opened()
      const top = await s.make(kind, s.fresh('Top'), null, here)
      const below = await s.make(kind, s.fresh('Below'), top, here)
      const deep = await s.make(kind, s.fresh('Deep'), below, here)
      await undone(s.h, await published(here))
      const [first, second, third] = [await at(top), await at(below), await at(deep)]
      expect([first.trashed, second.trashed, third.trashed]).toEqual([true, true, true])
      expect([second.parentId, third.parentId]).toEqual([first.id, second.id])
      expect(await s.binned(kind)).not.toContain(below)
      await s.ok('PUT', `/recycle-bin/${kind}/${top}/restore`, { target: null })
      expect((await at(deep)).trashed).toBe(false)
    })
  }

  test('what was put below a page of the site goes by itself, and all below it with it', async () => {
    const stays = await s.make('document', s.fresh('Stays'))
    const here = await s.opened()
    const below = await s.make('document', s.fresh('Below'), stays, here)
    const deep = await s.make('document', s.fresh('Deep'), below, here)
    await undone(s.h, await published(here))
    expect((await at(stays)).trashed).toBe(false)
    const [first, second] = [await at(below), await at(deep)]
    expect([first.trashed, second.trashed, second.parentId]).toEqual([true, true, first.id])
  })

  test('Library items made in a folder go to the bin, and each comes back to it', async () => {
    const folder = crypto.randomUUID()
    await s.ok('POST', '/element/folder', { id: folder, name: s.fresh('Folder'), parent: null })
    const here = await s.opened()
    const items = [
      await s.make('element', s.fresh('One'), folder, here),
      await s.make('element', s.fresh('Two'), folder, here),
    ]
    await undone(s.h, await published(here))
    for (const key of items) {
      expect((await at(key)).trashed).toBe(true)
      await s.ok('PUT', `/recycle-bin/element/${key}/restore`, { target: { id: folder } })
      expect((await at(key)).parentId).toBe((await at(folder)).id)
    }
  })
})
