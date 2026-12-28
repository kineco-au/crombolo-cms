/**
 * Story 984: what is imported lands where its file has it, in the file's order, the same whether
 * it is written straight to Main or staged and published, and what can't is said.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readBundle } from '@crombolo/server'
import { checkBundle } from '@crombolo/transfer'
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
  test('staged, a page in the bin stays there, and is named', async () => {
    const s = await importingSite('staged and published')
    const news = await s.make('plain', { name: 'News' })
    const other = await s.make('plain', { name: 'Other' })
    const file = await s.file()
    await s.bin(news)
    await s.save(other, { title: 'Edited' })
    await s.publish(other)
    const result = await s.take(file)
    expect(await s.names('plain', null)).toEqual(['Other'])
    expect(said(result)).toContain('"News" is in the recycle bin here')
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
