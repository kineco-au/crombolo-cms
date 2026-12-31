/**
 * Story 984: what is imported lands where its file has it, in the file's order, the same whether
 * it is written straight to Main or staged and published, and what can't is said.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { contentImport, importStager } from '@crombolo/cli'
import { ObjectTypes } from '@crombolo/core'
import { FolderRepository, NodeRepository, orderedUnder, WorkspaceRepository } from '@crombolo/data'
import { readBundle } from '@crombolo/server'
import { checkBundle } from '@crombolo/transfer'
import { orderShown } from '../packages/server/src/staging-again.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { closeSites, importingSite, WAYS } from './support/import-ways.ts'

setDefaultTimeout(90_000)
afterEach(closeSites)

type Taken = Awaited<ReturnType<Awaited<ReturnType<typeof importingSite>>['take']>>
const said = (result: Taken) =>
  (result.staged ? (result.staged.notes ?? []) : result.check.findings.map((f) => f.message)).join(
    '\n',
  )

for (const way of WAYS)
  describe(`where an import lands, ${way} (story 984, ${dialectUnderTest})`, () => {
    test('a new page goes below its parent here, which the file lacks', async () => {
      const s = await importingSite(way)
      const news = await s.make('plain', { name: 'News' })
      const story = await s.make('plain', { name: 'Story' }, { parent: news })
      const file = await s.packageOf([story])
      await s.remove(story)
      await s.take(file)
      expect(await s.names('plain', news)).toEqual(['Story'])
      expect(await s.names('plain', null)).toEqual(['News'])
    })

    test('and below one its answers leave out', async () => {
      const s = await importingSite(way)
      const news = await s.make('plain', { name: 'News' })
      const story = await s.make('plain', { name: 'Story' }, { parent: news })
      const file = await s.packageOf([news, story])
      await s.remove(story)
      await s.take(file, { resolutions: { [news]: { '*': 'skip' } } })
      expect(await s.names('plain', news)).toEqual(['Story'])
    })

    test('one whose parent is nowhere goes to the top level, and is said to', async () => {
      const s = await importingSite(way)
      const news = await s.make('plain', { name: 'News' })
      const story = await s.make('plain', { name: 'Story' }, { parent: news })
      const file = await s.packageOf([news, story])
      await s.remove(story)
      await s.remove(news)
      const result = await s.take(file, { resolutions: { [news]: { '*': 'skip' } } })
      expect(await s.names('plain', null)).toEqual(['Story'])
      expect(said(result)).toContain('"Story" goes to the top level')
    })

    test('a new Library folder goes in the folder it is imported into', async () => {
      const s = await importingSite(way)
      const [above, folder] = [crypto.randomUUID(), crypto.randomUUID()]
      const folders = new FolderRepository(s.db, ObjectTypes.ElementContainer, ObjectTypes.Element)
      await folders.create({ key: above, name: 'Above', parentKey: null })
      await folders.create({ key: folder, name: 'Folder', parentKey: null })
      const quote = await s.make('quote', { name: 'Quote' }, { parent: folder })
      const file = await s.packageOf([folder, quote])
      await s.remove(quote)
      await folders.delete(folder)
      await s.take(file, { under: above })
      const nodes = new NodeRepository(s.db)
      const under = async (key: string) =>
        (await nodes.byId((await nodes.byKey(key))?.parentId as number))?.key
      expect([await under(quote), await under(folder)]).toEqual([folder, above])
    })

    test('a replace puts each page where the file has it, whatever was imported before', async () => {
      const s = await importingSite(way)
      const [news, blog] = [
        await s.make('plain', { name: 'News' }),
        await s.make('plain', { name: 'Blog' }),
      ]
      const story = await s.make('plain', { name: 'Story' }, { parent: news })
      const file = await s.file()
      await s.misplace(story, blog)
      await s.sort('plain', null, [blog, news])
      await s.take(file, { replace: 'replace' })
      expect(await s.names('plain', news)).toEqual(['Story'])
      expect(await s.names('plain', null)).toEqual(['News', 'Blog'])
    })

    for (const type of ['plain', 'photo', 'quote'] as const)
      test(`a file that changes only the order changes it (${type})`, async () => {
        const s = await importingSite(way)
        const keys: string[] = []
        for (const name of ['A', 'B', 'C']) keys.push(await s.make(type, { name }))
        const [a, b, c] = keys as [string, string, string]
        await s.take(await s.file(), {}, true)
        await s.sort(type, null, [c, a, b])
        const file = await s.file()
        await s.sort(type, null, [a, b, c])
        await s.take(file)
        expect(await s.names(type, null)).toEqual(['C', 'A', 'B'])
        await s.take(file, {}, true)
      })

    test('a page in the bin at the top level is not passed over', async () => {
      const s = await importingSite(way)
      const news = await s.make('plain', { name: 'News' }, { draft: true })
      await s.make('plain', { name: 'Other' })
      const file = await s.file({ drafts: true })
      await s.bin(news)
      await s.take(file, { replace: 'replace' })
      expect((await s.names('plain', null)).sort()).toEqual(['News', 'Other'])
    })
  })

describe(`where an import lands (story 984, ${dialectUnderTest})`, () => {
  test('staged, a page in the bin stays there, and is named with the change that waits', async () => {
    const s = await importingSite('staged and published')
    const news = await s.make('plain', { name: 'News' })
    const other = await s.make('plain', { name: 'Other', title: 'File' })
    const file = await s.file()
    await s.bin(news)
    await s.save(other, { title: 'Edited' })
    await s.publish(other)
    const result = await s.take(file, {}, false, '"News" is in the recycle bin here')
    expect(await s.names('plain', null)).toEqual(['Other'])
    expect(said(result)).toContain('"News" is in the recycle bin here')
  })

  for (const type of ['plain', 'photo', 'quote'] as const)
    test(`staged again, an order made in the workspace is kept, or named where the file has another (${type})`, async () => {
      const s = await importingSite('staged and published')
      const keys: string[] = []
      for (const name of ['A', 'B', 'C']) keys.push(await s.make(type, { name }))
      const [a, b, c] = keys as [string, string, string]
      const inOrder = async (order: string[]) => {
        await s.sort(type, null, order)
        const file = await s.file()
        await s.sort(type, null, [a, b, c])
        return file
      }
      const [cab, acb] = [await inOrder([c, a, b]), await inOrder([a, c, b])]
      const again = async (bundle: string) => {
        const stager = importStager(s.h.server.config, {
          server: s.h.server,
          workspace: 'Deploy',
          editable: true,
        })
        return contentImport(s.h.server.config, {
          bundle,
          publish: true,
          backupTaken: true,
          keepEdits: true,
          stage: stager.stage,
          server: s.h.server,
        }).finally(() => stager.close())
      }
      const key = (await again(cab)).staged?.workspace?.key as string
      const workspace = await new WorkspaceRepository(s.db).byKey(key)
      const under = orderedUnder(
        { plain: 'document', photo: 'media', quote: 'element' }[type],
        null,
      )
      const shown = async () =>
        (await orderShown(s.db, {}, under, workspace)).map((each) => 'ABC'[keys.indexOf(each)])
      expect(await shown()).toEqual(['C', 'A', 'B'])
      await again(acb)
      expect(await shown()).toEqual(['A', 'C', 'B'])
      await s.sort(type, null, [b, a, c], workspace?.id)
      await again(acb)
      expect(await shown()).toEqual(['B', 'A', 'C'])
      await expect(again(cab)).rejects.toMatchObject({
        items: [expect.stringContaining('was changed in both the workspace and')],
      })
      expect(await shown()).toEqual(['B', 'A', 'C'])
    })

  const misplaced = async () => {
    const s = await importingSite('straight to Main')
    const news = await s.make('plain', { name: 'News' })
    const story = await s.make('plain', { name: 'Story' }, { parent: news })
    const file = await s.packageOf([story])
    await s.remove(story)
    await s.take(file)
    return { ...s, news, story, file }
  }

  test('one an earlier release put at the top level goes to its place', async () => {
    const s = await misplaced()
    await s.misplace(s.story, null)
    await s.take(s.file, { resolveAll: undefined })
    expect(await s.names('plain', s.news)).toEqual(['Story'])
  })

  test('and stays where somebody moved it since', async () => {
    const s = await misplaced()
    const answer = await s.h.put(`${V1}/document/${s.story}/move`, { target: null })
    expect(answer.status).toBe(200)
    const result = await s.take(s.file, { resolveAll: undefined })
    expect((await s.names('plain', null)).sort()).toEqual(['News', 'Story'])
    expect(said(result)).toContain('@parent stays as it is')
  })

  test('where no import placed a page, one that stands elsewhere is named', async () => {
    const s = await importingSite('straight to Main')
    const [news, blog] = [
      await s.make('plain', { name: 'News' }),
      await s.make('plain', { name: 'Blog' }),
    ]
    const story = await s.make('plain', { name: 'Story' }, { parent: news })
    const file = await s.packageOf([story])
    await s.misplace(story, blog)
    const result = await s.take(file, { resolveAll: undefined })
    expect(await s.names('plain', blog)).toEqual(['Story'])
    expect(said(result)).toContain('"Story" is under "Blog" here, and under "News" in the bundle')
  })

  test('a new media item where its type is not allowed is said', async () => {
    const s = await importingSite('straight to Main')
    const [frame, photo] = [
      await s.make('photo', { name: 'Frame' }),
      await s.make('photo', { name: 'Photo' }),
    ]
    const { set } = readBundle(await s.packageOf([photo]), s.h.server.config.siteDir)
    await s.remove(photo)
    const node = set.nodes[0] as (typeof set.nodes)[number]
    const check = await checkBundle(s.db, { ...set, nodes: [{ ...node, parent: frame }] })
    expect(check.findings.find((f) => f.code === 'misplaced')?.message).toContain(
      '"Photo" isn\'t allowed under "Frame"',
    )
  })
})
