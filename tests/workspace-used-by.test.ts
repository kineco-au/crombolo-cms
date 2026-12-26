/**
 * Story 891: what uses an item, asked in a workspace before it is binned or deleted, is what
 * uses it there: pages made and changed there, and Main's as the workspace has them.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { pictureOf } from './support/workspace-content-tries.ts'
import { makeType, PAGE, property } from './support/workspace-definition-tries.ts'
import { type OperationsSite, ORIGINS, operationsSite } from './support/workspace-operations.ts'

const MEDIA_PICKER = '4309a3ea-0d78-4329-a06c-c80b036af19a'

describe(`what uses an item in a workspace (${dialectUnderTest})`, () => {
  let s: OperationsSite
  let type: string
  beforeAll(async () => {
    s = await operationsSite()
    type = await makeType(s, PAGE, undefined, {
      properties: [property('picture', 'Picture', MEDIA_PICKER)],
    })
  })
  afterAll(() => s.close())

  const written = (name: string, picture?: string) => ({
    values: picture ? [{ alias: 'picture', culture: null, segment: null, value: picture }] : [],
    variants: [{ culture: null, segment: null, name }],
  })
  const page = async (name: string, picture?: string, workspace?: string) =>
    s.keyOf(
      await s.ok(
        'POST',
        '/document',
        { documentType: { id: type }, parent: null, ...written(name, picture) },
        workspace,
      ),
    )
  const change = async (key: string, name: string, workspace: string, picture?: string) => {
    const now = await s.read<object>(`/document/${key}`, workspace)
    await s.ok('PUT', `/document/${key}`, { ...now, ...written(name, picture) }, workspace)
  }
  const users = async (key: string, workspace?: string) => {
    const { total, items } = await s.read<{ total: number; items: Array<{ name: string }> }>(
      `/media/${key}/referenced-by?skip=0&take=20`,
      workspace,
    )
    expect(total).toBe(items.length)
    return items.map((i) => i.name).sort()
  }
  const inUse = async (key: string, workspace?: string) =>
    (
      await s.read<{ items: Array<{ id: string }> }>(
        `/media/are-referenced?id=${key}&skip=0&take=20`,
        workspace,
      )
    ).items.map((i) => i.id)

  for (const origin of ORIGINS)
    test(`a media item (${origin}) and a page made there`, async () => {
      const here = await s.opened()
      const { key } = await pictureOf(s, origin, here)
      expect(await users(key, here)).toEqual([])
      expect(await inUse(key, here)).toEqual([])
      const name = s.fresh('Uses it')
      await page(name, key, here)
      expect(await users(key, here)).toEqual([name])
      expect(await inUse(key, here)).toEqual([key])
    })

  test('a page of Main’s is said once, as it is there, and not once it no longer uses it', async () => {
    const here = await s.opened()
    const { key } = await pictureOf(s, 'untouched', here)
    const name = s.fresh('Main’s')
    const one = await page(name, key)
    expect(await users(key, here)).toEqual([name])
    await change(one, `${name} changed`, here, key)
    expect(await users(key, here)).toEqual([`${name} changed`])
    await change(one, `${name} changed`, here)
    expect(await users(key, here)).toEqual([])
    expect(await inUse(key, here)).toEqual([])
    expect(await inUse(key)).toEqual([key])
  })

  test('a page deleted or binned there is not', async () => {
    const here = await s.opened()
    const { key } = await pictureOf(s, 'untouched', here)
    for (const [method, path] of [
      ['DELETE', ''],
      ['PUT', '/move-to-recycle-bin'],
    ] as const) {
      const one = await page(s.fresh('Main’s'), key)
      expect(await inUse(key, here)).toEqual([key])
      await s.ok(method, `/document/${one}${path}`, undefined, here)
      expect(await users(key, here)).toEqual([])
      await s.ok('DELETE', `/document/${one}`)
    }
  })

  test('another workspace’s page is not', async () => {
    const [here, other] = [await s.opened(), await s.opened()]
    const { key } = await pictureOf(s, 'untouched', here)
    await page(s.fresh('Theirs'), key, other)
    expect(await users(key, here)).toEqual([])
    expect(await inUse(key, here)).toEqual([])
  })

  test('pages below a page about to go, used from outside it', async () => {
    const here = await s.opened()
    const branch = await s.make('document', s.fresh('Branch'), null, here)
    const leaf = await s.make('document', s.fresh('Leaf'), branch, here)
    const below = async () =>
      (
        await s.read<{ items: Array<{ id: string }> }>(
          `/document/${branch}/referenced-descendants?skip=0&take=20`,
          here,
        )
      ).items.map((i) => i.id)
    expect(await below()).toEqual([])
    await page(s.fresh('Links'), leaf, here)
    expect(await below()).toEqual([leaf])
    const home = await s.make('document', s.fresh('Moved in'))
    await page(s.fresh('Links'), home, here)
    await s.ok('PUT', `/document/${home}/move`, { target: { id: branch } }, here)
    expect((await below()).sort()).toEqual([leaf, home].sort())
    await s.ok('PUT', `/document/${leaf}/move`, { target: null }, here)
    expect(await below()).toEqual([home])
  })
})
