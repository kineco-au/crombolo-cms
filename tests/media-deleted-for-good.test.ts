/**
 * Story 943: media deleted for good is a change, whose undo brings it back with its files, which
 * are kept for a time where nobody is served them.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { NodeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import {
  DE,
  EN,
  type MediaLanguageSite,
  mediaLanguageSite,
  picture,
  WORKSPACES,
} from './support/media-languages.ts'

setDefaultTimeout(60_000)
const CHANGES = `${BACKOFFICE}/crombolo/api/changes`
const HISTORY = `${BACKOFFICE}/crombolo/api/media-history`

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})

interface Listed {
  id: string
  name: string | null
  pages: number
}

const SHELF = `import { mediaType } from '@crombolo/crombolo/schema'
import { brochure } from './brochure.type.ts'

export const shelf = mediaType({
  name: 'Shelf',
  allowAtRoot: true,
  get allowChildren() {
    return [shelf, brochure]
  },
  properties: {},
})
`

async function site(varies = false) {
  const s = await mediaLanguageSite({
    type: { varies },
    files: { 'components/media-types/shelf.type.ts': SHELF },
  })
  open.push(s)
  const shelf = async (name: string, parent?: string) =>
    s.create(name, [], { type: await s.typeKey('shelf', 'media'), ...(parent ? { parent } : {}) })
  const changes = async () => (await s.h.json<{ items: Listed[] }>(CHANGES)).items
  /** The change an act makes. */
  const change = async (act: () => Promise<Response>) => {
    const before = new Set((await changes()).map(({ id }) => id))
    await s.done(await act())
    const made = (await changes()).filter(({ id }) => !before.has(id))
    expect(made).toHaveLength(1)
    return made[0]?.id as string
  }
  const bin = async (key: string) =>
    s.done(await s.h.put(`${V1}/media/${key}/move-to-recycle-bin`, {}))
  const undo = (id: string, body: object = {}) => s.h.post(`${CHANGES}/${id}/revert`, body)
  const undone = async (id: string, body: object = {}) =>
    (await (await s.done(await undo(id, body))).json()) as { left: string[] }
  const says = async (id: string) =>
    (await s.h.json(`${CHANGES}/${id}/revert`)) as { says: string[]; left: string[] }
  const node = (key: string) => new NodeRepository(s.db).byKey(key)
  const versions = async (key: string) =>
    (
      (await s.h.json(`${HISTORY}/${key}/history`)) as {
        versions: Array<{
          id: string
          at: string
          by: unknown
          files: Array<{ src: string; kept: boolean }>
        }>
      }
    ).versions.map(({ id: _, ...rest }) => rest)
  const parentKey = async (key: string) => {
    const parent = await new NodeRepository(s.db).byId((await node(key))?.parentId ?? 0)
    return parent && parent.id > 0 ? parent.key : null
  }
  /** Nothing the store or the site has at an address. */
  const away = async (src: string) => {
    expect(s.stored(src)).toBe(false)
    expect(await s.served(src)).toBe(404)
    expect((await s.h.call(src)).status).toBe(404)
  }
  return { ...s, shelf, changes, change, bin, undo, undone, says, node, versions, parentKey, away }
}

describe(`media deleted for good (${dialectUnderTest}, story 943)`, () => {
  test('one item: its undo brings back its files, versions and names, where it was', async () => {
    const s = await site(true)
    const folder = await s.shelf('Shop')
    const names = { [EN]: 'Front', [DE]: 'Fassade' }
    const key = await s.create(
      names,
      [await s.file(EN, 'old.png', { body: picture(20, 10) }), await s.file(DE, 'alt.png')],
      { parent: folder },
    )
    const old = await s.src(key, EN)
    await s.save(key, names, [
      await s.file(EN, 'new.png', { body: picture(30, 12) }),
      ...s.text('altText', { [EN]: 'The front', [DE]: 'Die Fassade' }),
    ])
    const files = [old, await s.src(key, EN), await s.src(key, DE)]
    const [held, history] = [await s.held(key), await s.versions(key)]
    expect(history).toHaveLength(2)

    const change = await s.change(() => s.h.del(`${V1}/media/${key}`))
    expect(await s.node(key)).toBeUndefined()
    for (const src of files) await s.away(src)

    await s.undone(change)
    expect(await s.held(key)).toEqual(held)
    expect(await s.parentKey(key)).toBe(folder)
    expect(await s.versions(key)).toEqual(history)
    for (const src of files) expect(s.stored(src)).toBe(true)
    expect(await s.served(files[1] as string)).toBe(200)
    expect(await s.served(old)).toBe(404)
  })

  test('a folder: all below it comes back, with who may see it', async () => {
    const s = await site()
    const folder = await s.shelf('Shop')
    const inner = await s.shelf('Inner', folder)
    const key = await s.create('Front', [await s.file(null, 'front.png')], { parent: inner })
    const access = `${BACKOFFICE}/crombolo/api/media-access/${inner}`
    await s.done(
      await s.h.put(access, {
        rule: {
          publicRead: false,
          groups: [],
          members: [],
          newRead: null,
          newWrite: null,
          memberTypes: [],
          memberMaxBytes: null,
        },
      }),
    )
    const rule = ((await s.h.json(access)) as { rule: unknown }).rule
    const src = await s.src(key)
    expect(await s.served(src)).toBe(404)
    const change = await s.change(() => s.h.del(`${V1}/media/${folder}`))
    await s.away(src)
    await s.undone(change)
    expect([await s.parentKey(key), await s.parentKey(inner)]).toEqual([inner, folder])
    expect([s.stored(src), await s.served(src)]).toEqual([true, 404])
    expect(((await s.h.json(access)) as { rule: unknown }).rule).toEqual(rule)
  })

  test('from the recycle bin: it is back in the bin, by itself or emptied as one change', async () => {
    const s = await site()
    const folder = await s.shelf('Shop')
    const inside = await s.create('Inside', [await s.file(null, 'inside.png')], { parent: folder })
    const alone = await s.create('Alone', [await s.file(null, 'alone.png')])
    const files = [await s.src(inside), await s.src(alone)]
    await s.bin(folder)
    await s.bin(alone)
    const one = await s.change(() => s.h.del(`${V1}/recycle-bin/media/${alone}`))
    await s.away(files[1] as string)
    await s.undone(one)
    expect((await s.node(alone))?.trashed).toBe(true)

    const all = await s.change(() => s.h.del(`${V1}/recycle-bin/media`))
    for (const src of files) await s.away(src)
    await s.undone(all)
    for (const key of [folder, inside, alone]) expect((await s.node(key))?.trashed).toBe(true)
    expect(await s.parentKey(inside)).toBe(folder)
    for (const src of files) expect(s.stored(src)).toBe(true)
    await s.done(await s.h.put(`${V1}/recycle-bin/media/${alone}/restore`, { target: null }))
    expect(await s.served(files[1] as string)).toBe(200)
  })

  test('undone in a workspace: it is there, and in Main once published', async () => {
    const s = await site()
    const key = await s.create('Front', [await s.file(null, 'front.png')])
    const src = await s.src(key)
    const change = await s.change(() => s.h.del(`${V1}/media/${key}`))
    const made = await (await s.done(await s.undo(change, { inWorkspace: true }))).json()
    const workspace = (made as { undoWorkspace: { key: string } }).undoWorkspace.key
    expect(await s.src(key, null, { workspace })).toBe(src)
    await s.done(await s.send('POST', `${WORKSPACES}/${workspace}/publish`, {}))
    expect(await s.served(src)).toBe(200)
  })

  test('deleted by a publish: its file is kept the same way, and comes back', async () => {
    const s = await site()
    const key = await s.create('Front', [await s.file(null, 'front.png')])
    const src = await s.src(key)
    const workspace = await s.workspace()
    await s.done(await s.send('DELETE', `${V1}/media/${key}`, undefined, { workspace }))
    const change = await s.change(() =>
      s.send('POST', `${WORKSPACES}/${workspace}/publish`, { accept: ['page-deleted'] }),
    )
    await s.away(src)
    await s.undone(change)
    expect(await s.served(src)).toBe(200)
  })

  test('one whose file has gone says so before anything is done', async () => {
    const s = await site()
    const key = await s.create('Front', [await s.file(null, 'front.png')])
    const change = await s.change(() => s.h.del(`${V1}/media/${key}`))
    rmSync(join(s.root, 'media', '.deleted'), { recursive: true })
    const gone = 'Not back, as its file was deleted for good: "Front".'
    expect((await s.says(change)).says).toContain(gone)
    const refused = await s.undo(change)
    expect([refused.status, ((await refused.json()) as { message: string }).message]).toEqual([
      409,
      gone,
    ])
  })
})
