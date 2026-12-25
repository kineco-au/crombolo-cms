/**
 * Story 581: who may change which language of a media item, who may open each language's file,
 * and finding an item by its names.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { MediaAccessRepository, SearchIndex, UserGroupRepository } from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { signInAsGroup, V1 } from './support/harness.ts'
import { DE, EN, type MediaLanguageSite, mediaLanguageSite } from './support/media-languages.ts'

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const NAMES = { [EN]: 'Hours', [DE]: 'Zeiten' }
const site = async () => {
  const s = await mediaLanguageSite({ type: { varies: true } })
  open.push(s)
  const key = await s.create(NAMES, [
    await s.file(EN, 'en.png'),
    await s.file(DE, 'de.png'),
    ...s.text('altText', { [EN]: 'Open', [DE]: 'Offen' }),
    ...s.text('credit', 'Ana'),
  ])
  return { ...s, key }
}
/** Someone who edits media in German alone. */
const german = async (s: MediaLanguageSite, more: Record<string, unknown> = {}) => {
  const groups = new UserGroupRepository(s.db)
  const editor = await groups.byAlias('editor')
  if (!editor) throw new Error('no editor group')
  await groups.save({ ...editor, hasAccessToAllLanguages: false, languages: [DE], ...more })
  return signInAsGroup(s.h, 'editor', 'dora@example.com')
}

describe(`who may change a language of media (${dialectUnderTest})`, () => {
  test('someone limited to German changes German, and cannot change, clear or delete English', async () => {
    const s = await site()
    const as = await german(s)
    const before = await s.held(s.key)
    await s.save(
      s.key,
      { [DE]: 'Neu' },
      [await s.file(DE, 'neu.png', { as }), ...s.text('altText', { [DE]: 'Neu' })],
      { as },
    )
    const after = await s.held(s.key)
    expect(after.names).toEqual({ [EN]: 'Hours', [DE]: 'Neu' })
    expect(after.values[`umbracoFile@${EN}`]).toEqual(before.values[`umbracoFile@${EN}`])
    for (const [names, values] of [
      [{ [EN]: 'Changed' }, []],
      [{ [EN]: 'Hours' }, []],
      [{ [EN]: '' }, []],
      [{ [EN]: 'Hours' }, [await s.file(EN, 'x.png', { as })]],
      [{ [DE]: 'Neu' }, s.text('altText', { [EN]: 'Changed' })],
    ] as Array<[Record<string, string>, unknown[]]>)
      expect((await s.trySave(s.key, names, values, { as })).status).toBe(403)
    expect(await s.held(s.key)).toEqual(after)
    expect((await s.tryCreate({ [EN]: 'New' }, [], { as })).status).toBe(403)
  })

  test('what they send back of English as it was is no change', async () => {
    const s = await site()
    const as = await german(s)
    const { values } = await s.read(s.key, { as })
    await s.save(
      s.key,
      { [EN]: 'Hours', [DE]: 'Neu' },
      values.map((v) => (v.alias === 'altText' && v.culture === DE ? { ...v, value: 'Neu' } : v)),
      { as },
    )
    const after = await s.held(s.key)
    expect(after.names).toEqual({ [EN]: 'Hours', [DE]: 'Neu' })
    expect([after.values[`altText@${EN}`], after.values[`altText@${DE}`]]).toEqual(['Open', 'Neu'])
    expect(s.stored(await s.src(s.key, EN))).toBe(true)
  })

  test('a field every language shares needs the permission for those', async () => {
    const s = await site()
    const as = await german(s, { sharedFields: false })
    const refused = await s.trySave(s.key, { [DE]: 'Neu' }, s.text('credit', 'Ben'), { as })
    expect(refused.status).toBe(403)
    expect(await refused.text()).toContain('every language shares it')
    await s.save(s.key, { [DE]: 'Neu' }, [], { as })
    expect((await s.held(s.key)).values.credit).toBe('Ana')
  })

  test('someone who may delete the item deletes every language, as with a page', async () => {
    const s = await site()
    const as = await german(s)
    const files = [await s.src(s.key, EN), await s.src(s.key, DE)]
    await s.done(await s.send('PUT', `${V1}/media/${s.key}/move-to-recycle-bin`, {}, { as }))
    expect(files.map(s.stored)).toEqual([true, true])
  })
})

describe(`opening each language’s file (${dialectUnderTest})`, () => {
  test('a protected item’s files are refused alike, in every language and at an old address', async () => {
    const s = await site()
    const files = [await s.src(s.key, EN), await s.src(s.key, DE)]
    expect(await Promise.all(files.map((src) => s.served(src)))).toEqual([200, 200])
    await new MediaAccessRepository(s.db).setItemAccess(s.key, {
      readPolicy: 'members',
      writePolicy: 'none',
    })
    expect(await Promise.all(files.map((src) => s.served(src)))).toEqual([404, 404])
    expect(await s.served(`${files[1]}?width=4`)).toBe(404)
    await s.retype({ varies: false })
    expect(await Promise.all(files.map((src) => s.served(src)))).toEqual([404, 404])
  })

  test('an item in the bin serves none of them', async () => {
    const s = await site()
    const files = [await s.src(s.key, EN), await s.src(s.key, DE)]
    await s.done(await s.h.put(`${V1}/media/${s.key}/move-to-recycle-bin`, {}))
    expect(await Promise.all(files.map((src) => s.served(src)))).toEqual([404, 404])
  })
})

describe(`finding media by its names (${dialectUnderTest})`, () => {
  test('by the name and text of each language, and not by one taken away', async () => {
    const s = await site()
    const found = async (query: string) => {
      await new SearchIndex(s.db).indexAll()
      const page = await s.h.json<{ items: Array<{ id: string }> }>(
        `${V1}/item/media/search?query=${query}&skip=0&take=10`,
      )
      return page.items.map((item) => item.id)
    }
    for (const word of ['hours', 'zeiten', 'offen']) expect(await found(word)).toEqual([s.key])
    await s.save(s.key, { [DE]: '' }, [])
    expect(await found('hours')).toEqual([s.key])
    for (const word of ['zeiten', 'offen']) expect(await found(word)).toEqual([])
  })

  test('where it is used is the same whichever language shows it', async () => {
    const s = await site()
    await s.page(await s.everywhere([s.key]))
    const used = await s.h.json<{ total: number }>(
      `${V1}/media/${s.key}/referenced-by?skip=0&take=10`,
    )
    expect(used.total).toBe(1)
  })
})
