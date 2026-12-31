/** Story 1273: a Library folder is deleted in one step with what is in it, where nothing in it is in use. */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ContentTypeRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { type Harness, V1 } from './support/harness.ts'
import { API, closeSites, site, sitesUndamaged, WORKSPACES } from './support/waiting-workspaces.ts'

setDefaultTimeout(60_000)
afterEach(async () => {
  await sitesUndamaged()
  await closeSites()
}, 30_000)

const PROMO = `import { blockType, textstring } from '@crombolo/crombolo/schema'

export const promo = blockType({
  name: 'Promo',
  allowInLibrary: true,
  properties: { body: { type: textstring, name: 'Body' } },
})
`
const FOLDER = `${V1}/element/folder`
interface Change {
  id: string
  name: string | null
}

async function library(files: Record<string, string> = {}) {
  const s = await site({ files: { 'components/content-types/promo.type.ts': PROMO, ...files } })
  const types = new ContentTypeRepository(s.db)
  const read = async <T>(path: string, who: Harness = s.admin) =>
    (await (await s.ok(await s.call(who, 'GET', path))).json()) as T
  const madeBy = async (response: Response) =>
    (await s.ok(response, 201)).headers.get('umb-generated-resource') as string
  const folder = async (name: string, parent: string | null = null) =>
    madeBy(await s.call(s.admin, 'POST', FOLDER, { name, parent: parent && { id: parent } }))
  const written = (name: string, body: string) => ({
    template: null,
    values: [{ alias: 'body', culture: null, segment: null, value: body }],
    variants: [{ culture: null, segment: null, name }],
  })
  const item = async (name: string, parent: string | null, { uses = name, live = true } = {}) => {
    const key = await madeBy(
      await s.call(s.admin, 'POST', `${V1}/element`, {
        documentType: { id: (await types.byAlias('promo'))?.key },
        parent: parent && { id: parent },
        ...written(name, uses),
      }),
    )
    if (live)
      await s.ok(
        await s.call(s.admin, 'PUT', `${V1}/element/${key}/publish`, {
          publishSchedules: [{ culture: null }],
        }),
      )
    return key
  }
  /** Has an item name another in its text, as one that uses it does. */
  const uses = async (key: string, name: string, used: string) =>
    s.ok(await s.call(s.admin, 'PUT', `${V1}/element/${key}`, written(name, used)))
  const page = async (name: string, used?: string) => {
    const key = await s.page('note', name)
    if (used) await s.ok(await s.edit(key, `${name} ${used}`, undefined, s.admin))
    return key
  }
  /** Where each stands: out or in the bin, in what, and its state. */
  const stands = async (kind: 'element' | 'folder', key: string) => {
    const row = await s.db.q
      .selectFrom('node as n')
      .innerJoin('node as p', 'p.id', 'n.parent_id')
      .leftJoin('document as d', 'd.node_id', 'n.id')
      .select(['n.trashed', 'n.parent_id', 'p.text', 'd.published'])
      .where('n.unique_id', '=', key)
      .executeTakeFirst()
    if (!row) return 'gone'
    const at = `${row.trashed ? 'bin' : 'out'}: ${Number(row.parent_id) > 0 ? row.text : 'the top'}`
    return kind === 'folder' ? at : `${at}, ${row.published ? 'live' : 'down'}`
  }
  const bin = (key: string, who: Harness = s.admin) =>
    s.call(who, 'PUT', `${FOLDER}/${key}/move-to-recycle-bin`, {})
  const refused = async (response: Response, status = 409) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return ((await response.json()) as { detail: string }).detail
  }
  const changes = async () => (await read<{ items: Change[] }>(`${API}/changes`)).items
  const waiting = async (who: Harness = s.admin) =>
    (await read<{ items: Array<{ key: string; name: string }> }>(WORKSPACES, who)).items.slice(1)
  /** Shelf / Box / [Inner / Winter], Autumn, Draft. */
  const stocked = async () => {
    const shelf = await folder('Shelf')
    const box = await folder('Box', shelf)
    const inner = await folder('Inner', box)
    const winter = await item('Winter', inner)
    const autumn = await item('Autumn', box)
    const draft = await item('Draft', box, { live: false })
    const all = async () => ({
      Box: await stands('folder', box),
      Inner: await stands('folder', inner),
      Winter: await stands('element', winter),
      Autumn: await stands('element', autumn),
      Draft: await stands('element', draft),
    })
    return { shelf, box, inner, winter, autumn, draft, all }
  }
  return { ...s, read, folder, item, uses, page, stands, bin, refused, changes, waiting, stocked }
}

const OUT = {
  Box: 'out: Shelf',
  Inner: 'out: Box',
  Winter: 'out: Inner, live',
  Autumn: 'out: Box, live',
  Draft: 'out: Box, down',
}
const BINNED = {
  Box: 'bin: the top',
  Inner: 'bin: Box',
  Winter: 'bin: Inner, down',
  Autumn: 'bin: Box, down',
  Draft: 'bin: Box, down',
}

describe(`a Library folder with items in it, deleted (${dialectUnderTest}, story 1273)`, () => {
  test('goes in one step with all in it, as one change, where nothing in it is in use', async () => {
    const s = await library()
    const { box, winter, autumn, all } = await s.stocked()
    // One in it may use another in it.
    await s.uses(autumn, 'Autumn', winter)
    const before = (await s.changes()).length
    await s.ok(await s.bin(box))
    expect(await all()).toEqual(BINNED)
    const changes = await s.changes()
    expect(changes.length).toBe(before + 1)
    expect(changes[0]?.name).toBe('Delete Box')
    expect(await s.waiting()).toEqual([])
  })

  test('is refused where one in it is in use, naming it and what uses it, and nothing goes', async () => {
    const s = await library()
    const { box, winter, autumn, all } = await s.stocked()
    await s.page('Contact', winter)
    const before = (await s.changes()).length
    expect(await s.refused(await s.bin(box))).toBe(
      'This folder can\'t be deleted, as "Winter" in it is used by "Contact".',
    )
    await s.item('Footer', null, { uses: autumn })
    await s.item('Header', null, { uses: winter })
    expect(await s.refused(await s.bin(box))).toBe(
      'This folder can\'t be deleted, as items in it are in use: "Autumn" by "Footer", "Winter" by "Contact" and 1 more.',
    )
    expect(await all()).toEqual(OUT)
    expect((await s.changes()).length).toBe(before + 2)
    expect(await s.waiting()).toEqual([])
  })
})
