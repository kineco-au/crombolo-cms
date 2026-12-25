/**
 * Story 581: the Delivery API's media in the language asked for.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { negotiatedCulture } from '@crombolo/api-delivery'
import { dialectUnderTest } from './support/db.ts'
import { DE, EN, FR, type MediaLanguageSite, mediaLanguageSite } from './support/media-languages.ts'

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const site = async (leaveOut = true) => {
  const s = await mediaLanguageSite({ type: { varies: true, leaveOut } })
  open.push(s)
  return s
}
const ask = (language: string) => ({ 'accept-language': language })
const LANGUAGES = [EN, DE, FR]

describe('the language an answer is in', () => {
  test.each([
    [null, null],
    ['', null],
    ['de-DE', DE],
    ['DE-de', DE],
    ['de', DE],
    ['de-AT', DE],
    ['fr;q=0.5, de;q=0.9', DE],
    ['fr-CA, de;q=0.9', FR],
    ['de;q=0, fr', FR],
    ['ja, de;q=0.4', DE],
    ['*', null],
    ['ja, *;q=0.1', null],
    ['ja-JP', 'ja-JP'],
    ['ja, ko', null],
    ['not a language', null],
    ['../etc', null],
  ])('%p is %p', (header, culture) => {
    expect(negotiatedCulture(header, LANGUAGES)).toBe(culture)
  })
})

describe(`the Delivery API’s media by language (${dialectUnderTest})`, () => {
  test('an item answers in the language, by its key and its path there, or 404', async () => {
    const s = await site()
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await s.file(EN, 'en.png'),
      await s.file(DE, 'de.png'),
      ...s.text('altText', { [EN]: 'Open', [DE]: 'Offen' }),
    ])
    const german = await s.delivery(`/media/item/${key}`, ask('de'))
    expect(german.headers.get('vary')).toContain('Accept-Language')
    expect(await german.json()).toMatchObject({
      name: 'Zeiten',
      path: '/zeiten/',
      url: await s.src(key, DE),
      cultures: [EN, DE],
      properties: { altText: 'Offen' },
    })
    for (const language of [{}, ask('*'), ask('en-us'), ask('ja, ko')])
      expect(await (await s.delivery(`/media/item/${key}`, language)).json()).toMatchObject({
        name: 'Hours',
        url: await s.src(key, EN),
      })
    expect((await s.delivery('/media/item/zeiten', ask(DE))).status).toBe(200)
    expect((await s.delivery('/media/item/hours', ask(DE))).status).toBe(404)
    for (const language of [FR, 'ja-JP']) {
      const missing = await s.delivery(`/media/item/${key}`, ask(language))
      expect(missing.status).toBe(404)
      expect(missing.headers.get('vary')).toContain('Accept-Language')
    }
  })

  test('missing and falling back, it is the default’s, saying which languages it is in', async () => {
    const s = await site(false)
    const key = await s.create({ [EN]: 'Hours' }, [await s.file(EN, 'en.png')])
    for (const language of [FR, 'ja-JP'])
      expect(await (await s.delivery(`/media/item/${key}`, ask(language))).json()).toMatchObject({
        name: 'Hours',
        path: '/hours/',
        cultures: [EN],
      })
  })

  test('lists filter, sort, count and page by the language’s names, without what is left out', async () => {
    const s = await site()
    const folder = await s.create({ [EN]: 'Folder' })
    for (const names of [
      { [EN]: 'Alpha', [DE]: 'Zebra' },
      { [EN]: 'Beta', [DE]: 'Anton' },
      { [EN]: 'Gamma' },
      { [EN]: 'Delta', [DE]: 'Berta' },
    ] as Array<Record<string, string>>)
      await s.create(names)
    const listed = async (query: string, language: string) => {
      const answer = (await (
        await s.delivery(`/media?fetch=children:/${query}`, ask(language))
      ).json()) as {
        total: number
        items: Array<{ name: string }>
      }
      return [answer.total, ...answer.items.map((item) => item.name)]
    }
    expect(await listed('&sort=name:asc', DE)).toEqual([3, 'Anton', 'Berta', 'Zebra'])
    expect(await listed('&sort=name:asc&skip=1&take=1', DE)).toEqual([3, 'Berta'])
    expect(await listed('&sort=name:desc&take=2', EN)).toEqual([5, 'Gamma', 'Folder'])
    expect(await listed('&filter=name:ert', DE)).toEqual([1, 'Berta'])
    expect(await listed('&filter=name:ert', EN)).toEqual([0])
    expect(await listed('', FR)).toEqual([0])
    const items = await s.delivery(`/media/items?id=${folder}`, ask(DE))
    expect(await items.json()).toEqual([])
  })

  test('a name with no file is sorted and filtered as it is shown', async () => {
    const s = await site(false)
    await s.create({ [EN]: 'Alpha', [DE]: 'Zebra' }, [await s.file(EN, 'en.png')])
    await s.create({ [EN]: 'Beta', [DE]: 'Berta' }, [
      await s.file(EN, 'en.png'),
      await s.file(DE, 'de.png'),
    ])
    const answer = await s.delivery('/media?fetch=children:/&sort=name:asc', ask(DE))
    const { items } = (await answer.json()) as { items: Array<{ name: string }> }
    expect(items.map((item) => item.name)).toEqual(['Alpha', 'Berta'])
    const none = await s.delivery('/media?fetch=children:/&filter=name:zebra', ask(DE))
    expect(await none.json()).toMatchObject({ total: 0 })
  })

  test('pickers in a page’s answer are in the page’s language, and two never share one', async () => {
    const s = await site()
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await s.file(EN, 'en.png'),
      await s.file(DE, 'de.png'),
    ])
    const page = await s.page(await s.everywhere([key]))
    const picked = async (language: string) => {
      const answer = await s.delivery(
        `/content/item/${page}?expand=properties[one,several]`,
        ask(language),
      )
      expect(answer.headers.get('vary')).toContain('Accept-Language')
      const { properties } = (await answer.json()) as {
        properties: { one: Array<{ url: string }> | null; several: Array<{ url: string }> | null }
      }
      return [properties.one, properties.several].map((each) => each?.map((item) => item.url) ?? [])
    }
    const [en, de] = [await s.src(key, EN), await s.src(key, DE)]
    for (let n = 0; n < 2; n++) {
      expect(await picked(EN)).toEqual([[en], [en]])
      expect(await picked(DE)).toEqual([[de], [de]])
      expect(await picked(FR)).toEqual([[], []])
    }
  })

  test('an answer held for one language is not said to be unchanged for another', async () => {
    const s = await site()
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' })
    const english = await s.delivery(`/media/item/${key}`, ask(EN))
    const etag = english.headers.get('etag') as string
    expect(etag).toBeTruthy()
    const again = (language: string) =>
      s.delivery(`/media/item/${key}`, { ...ask(language), 'if-none-match': etag })
    expect((await again(EN)).status).toBe(304)
    expect((await again(DE)).status).toBe(200)
  })
})
