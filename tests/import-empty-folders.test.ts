/** Story 1293: an import brings the folders of the Library that hold nothing, in their order. */
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { importStager } from '@crombolo/cli'
import { ObjectTypes } from '@crombolo/core'
import { NodeRepository } from '@crombolo/data'
import { extractTarball } from '@crombolo/server'
import { ELEMENT_FOLDER_TYPE } from '@crombolo/transfer'
import { foldersInOrder, foldersLeftEmpty } from '../packages/server/src/change-folders.ts'
import { dropBesides } from './support/beside.ts'
import {
  type ContentFilesSite,
  closeSites,
  contentFilesSite,
} from './support/content-files-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { deployment } from './support/deploying-site.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { importPublished } from './support/import-published.ts'
import { changesOf } from './support/operation-site.ts'
import { twoCopies } from './support/two-copies.ts'
import { publishedAs, undone } from './support/undone.ts'

setDefaultTimeout(60_000)
afterEach(closeSites)
afterAll(dropBesides, 120_000)

const API = `${BACKOFFICE}/crombolo/api`
const LIBRARY = ObjectTypes.ElementContainer

const folder = (key: string, parentKey: string | null, sortOrder: number) => ({
  key,
  kind: 'element' as const,
  name: key,
  parentKey,
  sortOrder,
})

describe('which folders an import makes', () => {
  test('each after the one it is in, and in the order of its file', () => {
    for (const [given, made] of [
      [[], []],
      [
        [folder('b', null, 1), folder('a', null, 0)],
        ['a', 'b'],
      ],
      [
        [folder('inner', 'outer', 0), folder('outer', null, 4), folder('last', null, 5)],
        ['outer', 'last', 'inner'],
      ],
      [[folder('in one that is here', 'elsewhere', 0)], ['in one that is here']],
    ] as const)
      expect(foldersInOrder(given).map(({ key }) => key)).toEqual([...made])
  })

  test('those that nothing it brings goes in, at any depth, are named', () => {
    const foldersMade = [
      { key: 'outer', kind: 'element' as const, name: 'Outer', parentKey: null },
      { key: 'inner', kind: 'element' as const, name: 'Inner', parentKey: 'outer' },
      { key: 'empty', kind: 'element' as const, name: 'Empty', parentKey: 'outer' },
    ]
    const filed = [
      {
        key: 'item',
        kind: 'element' as const,
        from: null,
        folders: [
          { key: 'outer', name: 'Outer' },
          { key: 'inner', name: 'Inner' },
        ],
      },
    ]
    const named = (given: Parameters<typeof foldersLeftEmpty>[0]) =>
      foldersLeftEmpty(given).map(({ key }) => key)
    expect(named({})).toEqual([])
    expect(named({ foldersMade })).toEqual(['outer', 'inner', 'empty'])
    expect(named({ foldersMade, filed })).toEqual(['empty'])
  })
})

describe(`an import with folders that hold nothing (${dialectUnderTest}, story 1293)`, () => {
  /** Shelf / Box, and Attic, none with anything in it, applied to a site that has none of them. */
  async function applied() {
    const from = await contentFilesSite()
    const shelf = await from.folder('Shelf', null, 0)
    const box = await from.folder('Box', shelf, 0)
    const attic = await from.folder('Attic', null, 1)
    const to = await contentFilesSite()
    await from.writeOut(to.root)
    const stager = importStager(to.h.server.config, { server: to.h.server })
    const done = await to.applying({ stage: stager.stage })
    await stager.close()
    const workspace = done.staged?.workspace?.key as string
    return { from, to, done, workspace, shelf, box, attic }
  }
  const stands = async (s: ContentFilesSite, key: string) => {
    const nodes = new NodeRepository(s.db)
    const node = await nodes.byKey(key)
    if (!node) return 'gone'
    if (node.trashed) return 'in the bin'
    return node.parentId > 0 ? ((await nodes.byId(node.parentId))?.text ?? '') : 'at the top'
  }

  test('its workspace names them, and its publish makes them, in their order', async () => {
    const { to, done, workspace, shelf, box, attic } = await applied()
    expect(done.problems).toEqual([])
    expect(await stands(to, shelf)).toBe('gone')
    const plan = await to.h.json<{ notes: Array<{ says: string }> }>(
      `${API}/workspaces/${workspace}/publish`,
    )
    expect(plan.notes.map(({ says }) => says)).toEqual([
      'The folder "Shelf" is made, with nothing in it.',
      'The folder "Attic" is made, with nothing in it.',
      'The folder "Box" is made, with nothing in it.',
    ])
    const published = await to.h.post(`${API}/workspaces/${workspace}/publish`, {})
    expect(published.status, await published.clone().text()).toBe(200)
    expect(await to.listed(LIBRARY)).toEqual([
      ['Shelf', shelf],
      ['Attic', attic],
    ])
    expect(await stands(to, box)).toBe('Shelf')
  })

  test('undoing it puts them in the recycle bin, and undoing that brings them back', async () => {
    const { to, workspace, shelf, box, attic } = await applied()
    await to.h.post(`${API}/workspaces/${workspace}/publish`, {})
    const undo = await undone(to.h, await publishedAs(to.h, workspace))
    expect(await to.listed(LIBRARY)).toEqual([])
    expect(await stands(to, shelf)).toBe('in the bin')
    expect(await stands(to, box)).toBe('in the bin')
    await undone(to.h, undo.revertId)
    expect((await to.listed(LIBRARY)).map(([name]) => name).sort()).toEqual(['Attic', 'Shelf'])
    expect(await stands(to, box)).toBe('Shelf')
    expect(await stands(to, attic)).toBe('at the top')
  })

  test('deleted since, and that undone, it can still be undone (story 1302)', async () => {
    const { to, workspace, shelf, box, attic } = await applied()
    await to.h.post(`${API}/workspaces/${workspace}/publish`, {})
    const imported = await publishedAs(to.h, workspace)
    const put = async (path: string, body: object) => {
      const done = await to.h.call(`${V1}/element/folder/${path}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
      expect(done.status, await done.clone().text()).toBe(200)
    }
    const deletedAndBack = async () => {
      await put(`${attic}/move-to-recycle-bin`, {})
      const { items } = await to.h.json<{ items: Array<{ id: string }> }>(`${API}/changes?take=1`)
      await undone(to.h, items[0]?.id as string)
      expect(await stands(to, attic)).toBe('at the top')
    }
    await deletedAndBack()
    await put(attic, { name: 'Loft' })
    expect((await to.h.post(`${API}/changes/${imported}/revert`, {})).status).toBe(409)
    await put(attic, { name: 'Attic' })
    await undone(to.h, imported)
    expect([await stands(to, shelf), await stands(to, box), await stands(to, attic)]).toEqual([
      'in the bin',
      'in the bin',
      'in the bin',
    ])
  })

  test('one with something put in it since stays, and is named', async () => {
    const { to, workspace, shelf, box, attic } = await applied()
    await to.h.post(`${API}/workspaces/${workspace}/publish`, {})
    const own = await to.folder('Mine', box)
    await undone(to.h, await publishedAs(to.h, workspace))
    expect(await stands(to, attic)).toBe('in the bin')
    expect([await stands(to, shelf), await stands(to, box), await stands(to, own)]).toEqual([
      'at the top',
      'Shelf',
      'Box',
    ])
  })

  test('one in the recycle bin here stays there, and is named', async () => {
    const { from, to, workspace, shelf, attic } = await applied()
    await to.h.post(`${API}/workspaces/${workspace}/publish`, {})
    await undone(to.h, await publishedAs(to.h, workspace))
    const cellar = await from.folder('Cellar', null, 2)
    await from.writeOut(to.root)
    const stager = importStager(to.h.server.config, { server: to.h.server, publishes: true })
    const again = await to.applying({ stage: stager.stage })
    await stager.close()
    expect(JSON.stringify(again.staged)).toContain(
      'The folder \\"Attic\\" is in the recycle bin here, and stays there.',
    )
    expect([await stands(to, shelf), await stands(to, attic)]).toEqual(['in the bin', 'in the bin'])
    expect(await stands(to, cellar)).toBe('at the top')
  })

  test('one made here meanwhile is left as it is', async () => {
    const { to, workspace, shelf, box } = await applied()
    const stager = importStager(to.h.server.config, { server: to.h.server, publishes: true })
    await to.applying({ stage: stager.stage })
    await stager.close()
    const before = await to.listed(LIBRARY)
    const published = await to.h.post(`${API}/workspaces/${workspace}/publish`, {})
    expect([200, 409]).toContain(published.status)
    expect(await to.listed(LIBRARY)).toEqual(before)
    expect(await stands(to, box)).toBe('Shelf')
    expect(await stands(to, shelf)).toBe('at the top')
  })

  test('another site that takes the change makes them, and its undo there bins them', async () => {
    const copies = await twoCopies('library')
    const dir = mkdtempSync(join(process.cwd(), 'output', 'empty-folders-'))
    try {
      const { first, second, carried } = copies
      const [outer, inner] = [crypto.randomUUID(), crypto.randomUUID()]
      const folder = (key: string, name: string, parent: string | null) => ({
        key,
        kind: 'element-folder' as const,
        contentType: ELEMENT_FOLDER_TYPE,
        parent,
        sortOrder: 40,
        variants: [{ culture: null, name, segment: null }] as never,
        values: [],
      })
      const bundle = join(dir, 'site')
      const bytes = await deployment(first.h, (_files, set) => {
        set.nodes.push(folder(outer, 'Outer', null), folder(inner, 'Inner', outer))
      })
      writeFileSync(`${bundle}.tgz`, bytes)
      await extractTarball(`${bundle}.tgz`, bundle)
      const [taken, ...more] = await carried(() =>
        importPublished(first.h, {
          bundle,
          withoutSchema: true,
          withoutFiles: true,
          backupTaken: true,
          publish: true,
        }),
      )
      expect(more).toEqual([])
      expect(taken).toMatchObject({ status: 200, conflicts: [], warnings: [] })
      expect(taken?.change.foldersMade?.map(({ name }) => name)).toEqual(['Outer', 'Inner'])
      const stands = async (key: string) => {
        const nodes = new NodeRepository(second.db)
        const node = await nodes.byKey(key)
        const within = node && node.parentId > 0 ? (await nodes.byId(node.parentId))?.text : null
        return node && { trashed: node.trashed, within }
      }
      expect(await stands(outer)).toEqual({ trashed: false, within: null })
      expect(await stands(inner)).toEqual({ trashed: false, within: 'Outer' })
      const [id] = await changesOf(second)
      await undone(second.h, id as string)
      expect(await stands(inner)).toEqual({ trashed: true, within: 'Outer' })
    } finally {
      rmSync(dir, { recursive: true, force: true })
      await copies.close()
    }
  })
})
