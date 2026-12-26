/**
 * Story 581: the names of a media item that varies by language, and the languages it is in.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { DE, EN, FR, type MediaLanguageSite, mediaLanguageSite } from './support/media-languages.ts'

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const site = async (leaveOut = false) => {
  const s = await mediaLanguageSite({ type: { varies: true, leaveOut } })
  open.push(s)
  return s
}
const refusal = async (response: Response) => {
  expect(response.status).toBe(400)
  return ((await response.json()) as { detail: string }).detail
}

describe(`names of media by language (${dialectUnderTest})`, () => {
  test('an item is in the languages it has a name in, and a blank one is no name', async () => {
    const s = await site()
    const all = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten', [FR]: 'Horaires' })
    const some = await s.create({ [EN]: 'Menu', [DE]: 'Menu', [FR]: '  ' })
    expect((await s.held(all)).names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten', [FR]: 'Horaires' })
    expect((await s.held(some)).names).toEqual({ [EN]: 'Menu', [DE]: 'Menu' })
    await s.save(all, { [FR]: '' }, [])
    expect((await s.held(all)).names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten' })
    const tree = await s.h.json<{ items: Array<{ variants: unknown }> }>(
      `${V1}/tree/media/root?skip=0&take=10`,
    )
    expect(tree.items.map((item) => item.variants)).toEqual([
      [
        { name: 'Hours', culture: EN },
        { name: 'Zeiten', culture: DE },
      ],
      [
        { name: 'Menu', culture: EN },
        { name: 'Menu', culture: DE },
      ],
    ])
  })

  test('a save needs every mandatory language, and one the site has', async () => {
    const s = await site()
    expect(await refusal(await s.tryCreate({ [DE]: 'Zeiten' }))).toBe(
      'It needs a name in English (United States) (en-US).',
    )
    expect(await refusal(await s.tryCreate({ [EN]: 'Hours', 'ja-JP': 'Jikan' }))).toBe(
      'The site has no language "ja-JP".',
    )
    // An empty version in one is left out (story 897).
    const key = await s.create({ [EN]: 'Hours', 'ja-JP': '' })
    expect(await refusal(await s.trySave(key, { [EN]: ' ' }, []))).toBe(
      'It needs a name in English (United States) (en-US).',
    )
    expect(
      await refusal(await s.trySave(key, { [EN]: 'Hours' }, s.text('altText', { [DE]: 'Zeiten' }))),
    ).toBe('Give it a name in German (de-DE) first.')
    expect((await s.held(key)).names).toEqual({ [EN]: 'Hours' })
  })

  test('without a mandatory language it may be in all but the default, and never in none', async () => {
    const s = await site()
    await s.done(
      await s.h.put(`${V1}/language/${EN}`, {
        name: 'English (United States)',
        isDefault: true,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
    )
    const key = await s.create({ [DE]: 'Zeiten', [FR]: 'Horaires' })
    expect((await s.held(key)).names).toEqual({ [DE]: 'Zeiten', [FR]: 'Horaires' })
    await s.save(key, { [DE]: '' }, [])
    expect(await refusal(await s.trySave(key, { [FR]: '' }, []))).toBe(
      'It needs a name in at least one language.',
    )
  })

  test('a name for no language in particular is given to every mandatory one, and kept so', async () => {
    const s = await site()
    await s.language('es-ES', 'Spanish', true)
    const key = await s.create('Hours', [await s.file(null, 'hours.png')])
    expect((await s.held(key)).names).toEqual({ [EN]: 'Hours', 'es-ES': 'Hours' })
    expect(await s.src(key, 'es-ES')).toBe(await s.src(key, EN))
    await s.save(key, 'Times', [])
    expect((await s.held(key)).names).toEqual({ [EN]: 'Times', 'es-ES': 'Hours' })
  })

  test('two people saving two languages both keep theirs, and a shared field is left alone', async () => {
    const s = await site()
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      ...s.text('altText', { [EN]: 'Open', [DE]: 'Offen' }),
      ...s.text('credit', 'Ana'),
    ])
    await Promise.all([
      s.save(key, { [EN]: 'Times' }, s.text('altText', { [EN]: 'Opened' })),
      s.save(key, { [DE]: 'Uhrzeiten' }, s.text('altText', { [DE]: 'Geöffnet' })),
    ])
    expect(await s.held(key)).toEqual({
      names: { [EN]: 'Times', [DE]: 'Uhrzeiten' },
      values: { [`altText@${EN}`]: 'Opened', [`altText@${DE}`]: 'Geöffnet', credit: 'Ana' },
    })
    await s.save(key, { [EN]: 'Times', [DE]: 'Uhrzeiten' }, [])
    expect((await s.held(key)).values).toEqual({})
  })

  test('lists sort, filter, count and page by the name in a language, others by the default', async () => {
    const s = await site()
    await s.create({ [EN]: 'Alpha', [DE]: 'Zebra' })
    await s.create({ [EN]: 'Beta', [DE]: 'Anton' })
    await s.create({ [EN]: 'Gamma' })
    const listed = async (query: string) => {
      const page = await s.h.json<{
        total: number
        items: Array<{ variants: Array<{ name: string }> }>
      }>(`${V1}/collection/media?orderBy=name&${query}`)
      return [page.total, ...page.items.map((item) => item.variants[0]?.name)]
    }
    expect(await listed('skip=0&take=10')).toEqual([3, 'Alpha', 'Beta', 'Gamma'])
    expect(await listed(`skip=0&take=2&orderCulture=${DE}`)).toEqual([3, 'Beta', 'Gamma'])
    expect(await listed(`skip=2&take=2&orderCulture=${DE}`)).toEqual([3, 'Alpha'])
    expect(await listed(`skip=0&take=9&orderCulture=${DE}&filter=ant`)).toEqual([1, 'Beta'])
  })
})
