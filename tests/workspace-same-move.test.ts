/**
 * Story 1141: what Main and a workspace moved to one place keeps the place Main gave it, and an
 * order given in a workspace leaves out what Main has binned since.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { DocumentRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { expectUndamaged } from './support/undamaged.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)

let s: OperationsSite
afterEach(async () => {
  try {
    await expectUndamaged(s.h)
  } finally {
    await s.close()
  }
})

type Kind = 'document' | 'media' | 'element'
const move = (kind: Kind, key: string, to: string, workspace?: string) =>
  s.ok('PUT', `/${kind}/${key}/move`, { target: { id: to } }, workspace)
const sort = (kind: Kind, parent: string, keys: string[], workspace?: string) => {
  const sorting = keys.map((id, sortOrder) => ({ id, sortOrder }))
  return s.ok('PUT', `/${kind}/sort`, { parent: { id: parent }, sorting }, workspace)
}
const bin = (kind: Kind, key: string) => s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`)
const below = async (kind: Kind, parent: string) => {
  const { items } = await new DocumentRepository(s.db).ofKind(kind).children(parent, 0, 100)
  return items.map(({ key }) => key)
}
const nodeOf = (key: string) => new DocumentRepository(s.db).nodes.byKey(key)
const refusal = async (workspace: string) => {
  const answer = await s.send('POST', `${WORKSPACES}/${workspace}/publish`, {})
  expect(answer.status).toBe(409)
  return answer.text()
}

for (const kind of ['document', 'media'] as const)
  describe(`${kind}: moved alike in Main and a workspace (${dialectUnderTest}, story 1141)`, () => {
    const site = async () => {
      s = await operationsSite()
      const [from, to] = [await s.make(kind, 'From'), await s.make(kind, 'To')]
      const y = await s.make(kind, 'Y', from)
      const [a, b] = [await s.make(kind, 'A', to), await s.make(kind, 'B', to)]
      const mover = await s.opened('Mover')
      await move(kind, y, to, mover)
      await move(kind, y, to)
      await sort(kind, to, [y, a, b])
      return { to, y, a, b, mover }
    }

    test('it keeps the place Main gave it, and nothing is said to have moved', async () => {
      const { to, y, a, b, mover } = await site()
      const head = (await new DocumentRepository(s.db).ofKind(kind).eventMarkers(y))?.head
      const published = await s.ok('POST', `${WORKSPACES}/${mover}/publish`, {})
      expect(((await published.json()) as { done: unknown[] }).done).toEqual([])
      expect(await below(kind, to)).toEqual([y, a, b])
      expect((await new DocumentRepository(s.db).ofKind(kind).eventMarkers(y))?.head).toBe(head)
    })

    test('changed there too, it keeps its place and takes the change', async () => {
      const { to, y, a, b, mover } = await site()
      await s.change(kind, y, 'Y changed', mover)
      await s.publishing(mover)
      expect(await below(kind, to)).toEqual([y, a, b])
      expect((await nodeOf(y))?.text).toBe('Y changed')
    })

    test('given a place there, it takes that one', async () => {
      const { to, y, a, b, mover } = await site()
      await sort(kind, to, [a, y, b], mover)
      await s.publishing(mover)
      expect(await below(kind, to)).toEqual([a, y, b])
    })
  })

test(`pages: one of its name made there beside it still takes a free name (${dialectUnderTest}, story 1141)`, async () => {
  s = await operationsSite()
  const [from, to] = [await s.make('document', 'From'), await s.make('document', 'To')]
  const y = await s.make('document', 'Y', from)
  const mover = await s.opened('Mover')
  await move('document', y, to, mover)
  await s.make('document', 'Y', to, mover)
  await move('document', y, to)
  await s.publishing(mover)
  const names = []
  for (const key of await below('document', to)) names.push((await nodeOf(key))?.text)
  expect(names.sort()).toEqual(['Y', 'Y (1)'])
})

test(`the Library: moved alike, it is where both have it and nothing is said to have moved (${dialectUnderTest}, story 1141)`, async () => {
  s = await operationsSite()
  const made = await s.ok('POST', '/element/folder', { name: 'To', parent: null })
  const to = s.keyOf(made)
  const y = await s.make('element', 'Y')
  const mover = await s.opened('Mover')
  await move('element', y, to, mover)
  await move('element', y, to)
  const published = await s.ok('POST', `${WORKSPACES}/${mover}/publish`, {})
  expect(((await published.json()) as { done: unknown[] }).done).toEqual([])
  expect((await nodeOf(y))?.parentId).toBe((await nodeOf(to))?.id)
})

for (const kind of ['document', 'media'] as const)
  describe(`${kind}: put in order in a workspace, binned in Main (${dialectUnderTest}, story 1141)`, () => {
    const site = async () => {
      s = await operationsSite()
      const parent = await s.make(kind, 'Parent')
      const [a, b, c] = [
        await s.make(kind, 'A', parent),
        await s.make(kind, 'B', parent),
        await s.make(kind, 'C', parent),
      ]
      const sorter = await s.opened('Sorter')
      await sort(kind, parent, [c, b, a], sorter)
      return { parent, a, b, c, sorter }
    }

    test('it stays in the bin, and the rest are in the order given', async () => {
      const { parent, a, b, c, sorter } = await site()
      await bin(kind, b)
      const published = await s.ok('POST', `${WORKSPACES}/${sorter}/publish`, {})
      const { done } = (await published.json()) as { done: Array<{ key: string }> }
      expect(done.map(({ key }) => key).sort()).toEqual([a, c].sort())
      expect(await below(kind, parent)).toEqual([c, a])
      expect((await nodeOf(b))?.trashed).toBe(true)
    })

    test('binned with what they are in, all stay there', async () => {
      const { parent, a, b, c, sorter } = await site()
      await bin(kind, parent)
      await s.ok('POST', `${WORKSPACES}/${sorter}/publish`, {})
      for (const key of [parent, a, b, c]) expect((await nodeOf(key))?.trashed).toBe(true)
    })

    test('binned with what they are in, none is put in order there, nor said to be', async () => {
      const { parent, a, b, c, sorter } = await site()
      await bin(kind, parent)
      const placesOf = async () =>
        Promise.all([a, b, c].map(async (key) => (await nodeOf(key))?.sortOrder))
      const before = await placesOf()
      const published = await s.ok('POST', `${WORKSPACES}/${sorter}/publish`, {})
      expect(((await published.json()) as { done: unknown[] }).done).toEqual([])
      expect(await placesOf()).toEqual(before)
    })

    test('changed there too, it is asked about as before', async () => {
      const { b, sorter } = await site()
      await s.change(kind, b, 'B changed', sorter)
      await bin(kind, b)
      expect(await refusal(sorter)).toMatch(/recycle bin/)
      expect((await nodeOf(b))?.trashed).toBe(true)
    })

    test('moved there too, it is refused as before', async () => {
      const { a, b, sorter } = await site()
      await move(kind, b, a, sorter)
      await bin(kind, b)
      expect(await refusal(sorter)).toContain('is in the recycle bin in Main')
    })
  })
