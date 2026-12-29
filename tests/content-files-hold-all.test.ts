/** Story 983: a site written out as content files holds all it was made from, or says what it doesn't. */
import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ObjectTypes } from '@crombolo/core'
import { DocumentRepository } from '@crombolo/data'
import { dropBesides } from './support/beside.ts'
import {
  blocksOf,
  type ContentFilesSite,
  cards,
  closeSites,
  contentFilesSite,
  EN,
  FR,
  ONE,
  shown,
  TWO,
} from './support/content-files-site.ts'
import { dialectUnderTest } from './support/db.ts'

setDefaultTimeout(60_000)
afterEach(closeSites)
afterAll(dropBesides, 120_000)

const site = () => contentFilesSite()
type Site = ContentFilesSite

/** Applied to itself it is unchanged, and to a site with nothing in it, `held` is the same there. */
async function comesBack(s: Site, held: (s: Site) => Promise<unknown>) {
  const was = await held(s)
  await s.writeOut()
  const same = await s.apply()
  expect(same.check.counts).toMatchObject({ create: 0, update: 0 })
  expect(await held(s)).toEqual(was)
  const other = await site()
  await s.writeOut(other.root)
  await other.apply()
  expect(await held(other)).toEqual(was)
  expect((await other.apply()).check.counts).toMatchObject({ create: 0, update: 0 })
}

describe(`content files hold all of what they are made from (story 983, ${dialectUnderTest})`, () => {
  test('a block’s text in each language, and where it shows', async () => {
    const s = await site()
    const expose = [shown(ONE, EN), shown(TWO, EN), shown(ONE, FR)]
    const value = cards(await s.typeKey('card'), expose)
    const key = await s.page([{ alias: 'cards', value }])
    await s.writeOut()
    const file = s.read('pages/page-en-us.ts')
    expect(file).toContain(
      "languages: { 'en-US': { heading: 'Hello' }, 'fr-FR': { heading: 'Bonjour' } }",
    )
    expect(file).toContain("showIn: ['en-US']")
    await comesBack(s, async (at) => blocksOf(await at.values(key)))
  })

  test('a block that shows nowhere, and a list that says nothing of where', async () => {
    const s = await site()
    const type = await s.typeKey('card')
    const hidden = await s.page([{ alias: 'cards', value: cards(type, [shown(ONE, EN)]) }])
    const unsaid = await s.page([{ alias: 'cards', value: cards(type) }])
    await comesBack(s, async (at) => [
      blocksOf(await at.values(hidden)),
      blocksOf(await at.values(unsaid)),
    ])
  })

  test('a value for a segment, of a page and of a block', async () => {
    const s = await site()
    const value = cards(await s.typeKey('card'), [shown(ONE, EN, 'vip'), shown(TWO, null)])
    value.contentData[0]?.values.push({
      alias: 'heading',
      culture: EN,
      segment: 'vip',
      value: 'Hello again',
    } as never)
    const key = await s.page([
      { alias: 'title', culture: EN, value: 'Title' },
      { alias: 'title', culture: EN, segment: 'vip', value: 'For some' },
      { alias: 'cards', value },
    ])
    await comesBack(s, async (at) => {
      const values = await at.values(key)
      return [
        blocksOf(values),
        values
          .filter((v) => v.alias === 'title')
          .map((v) => [v.culture, v.segment, v.value])
          .sort(),
      ]
    })
  })

  test('a media folder’s own key and name', async () => {
    const s = await site()
    const top = await s.mediaFolder('Press: 2026')
    await s.mediaFolder('Logos', top)
    await comesBack(s, (at) => at.listed(ObjectTypes.Media))
  })

  test('the order of folders, in the Library and in media', async () => {
    const s = await site()
    for (const [at, name] of ['Zebra', 'Apple', 'Mango'].entries()) {
      await s.folder(name, null, at)
      await s.mediaFolder(name)
    }
    await comesBack(s, async (at) => [
      await at.listed(ObjectTypes.ElementContainer),
      await at.listed(ObjectTypes.Media),
    ])
  })

  test('folders in the order of their names say nothing', async () => {
    const s = await site()
    await s.folder('Apple', null, 0)
    const { written } = await s.writeOut()
    expect(written.filter((path) => path.endsWith('/.folder.ts'))).toHaveLength(1)
    expect(s.read('library/apple/.folder.ts')).not.toContain('order')
  })

  test('what a file can’t say is named', async () => {
    const s = await site()
    const key = await s.page([{ alias: 'title', culture: EN, value: 'Title' }])
    const repo = new DocumentRepository(s.db, { nodeState: s.h.server.schema.nodeState })
    await repo.setSchedule(key, [
      { culture: EN as string, publishTime: null, unpublishTime: new Date('2099-01-01') },
    ])
    const { unsaid } = (await s.writeOut()) as { unsaid?: unknown }
    expect(unsaid).toEqual([
      { file: 'content/pages/page-en-us.ts', what: ['when it goes live or comes down'] },
    ])
  })
})
