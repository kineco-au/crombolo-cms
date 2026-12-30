/** Story 277: the operations Umbraco 19's contract adds beside search and groups. */
import { afterEach, expect, test } from 'bun:test'
import { type Harness, signedInServer, V1 } from './support/harness.ts'

const open: Harness[] = []
afterEach(async () => {
  for (const h of open.splice(0)) await h.db.close().catch(() => {})
})

const site = async () => {
  const h = await signedInServer({ eachPublished: true })
  open.push(h)
  const folder = async (area: string, name: string, parent: string | null = null) => {
    const made = await h.post(`${V1}/${area}/folder`, { name, parent: parent && { id: parent } })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  return { h, folder }
}

for (const area of [
  'data-type',
  'document-type',
  'media-type',
  'member-type',
  'document-blueprint',
])
  test(`a folder of ${area}s moves into another, out again, and never below itself`, async () => {
    const { h, folder } = await site()
    const outer = await folder(area, 'Outer')
    const moved = await folder(area, 'Moved')
    const inner = await folder(area, 'Inner', moved)
    const move = async (target: string | null) =>
      (
        await h.put(`${V1}/${area}/folder/${moved}/move`, {
          target: target && { id: target },
        })
      ).status
    const below = async (parent: string) =>
      (
        await h.json<{ items: Array<{ id: string }> }>(
          `${V1}/tree/${area}/children?parentId=${parent}&foldersOnly=true`,
        )
      ).items.map(({ id }) => id)

    expect(await move(outer)).toBe(200)
    expect(await below(outer)).toEqual([moved])
    expect(await below(moved)).toEqual([inner])
    expect(await move(inner)).toBe(400)
    expect(await move(crypto.randomUUID())).toBe(404)
    expect(await move(null)).toBe(200)
    expect(await below(outer)).toEqual([])
  })

test('blueprint folders are read by key, and one that is not there is left out', async () => {
  const { h, folder } = await site()
  const key = await folder('document-blueprint', 'Campaigns')
  expect(
    await h.json<unknown>(
      `${V1}/item/document-blueprint/folder?id=${key}&id=${crypto.randomUUID()}`,
    ),
  ).toEqual([{ id: key, name: 'Campaigns', flags: [] }])
})

test('a blueprint is made of any page type, and never of a block type', async () => {
  const { h } = await site()
  const type = async (alias: string, isElement: boolean) => {
    const made = await h.post(`${V1}/document-type`, {
      alias,
      name: alias,
      description: null,
      icon: 'icon-document',
      allowedAsRoot: false,
      allowedInLibrary: false,
      variesByCulture: false,
      isElement,
      properties: [],
      containers: [],
      allowedTemplates: [],
      allowedDocumentTypes: [],
      compositions: [],
      cleanup: { preventCleanup: false },
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return made.headers.get('umb-generated-resource') as string
  }
  const page = await type('campaign', false)
  const block = await type('quote', true)
  const { total, items } = await h.json<{ total: number; items: Array<{ id: string }> }>(
    `${V1}/document-type/allowed-for-blueprint?take=500`,
  )
  const ids = items.map(({ id }) => id)
  expect(total).toBe(ids.length)
  expect(ids).toContain(page)
  expect(ids).not.toContain(block)
})
