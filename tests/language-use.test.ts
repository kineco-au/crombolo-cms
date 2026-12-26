/** Story 838: a language is refused deletion while anything uses it, saying what does. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import {
  LanguageRepository,
  type LanguageUse,
  languageUseWords,
  UserGroupRepository,
} from '@crombolo/data'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { DE, FR, type MediaLanguageSite, mediaLanguageSite } from './support/media-languages.ts'

const NONE: LanguageUse = {
  pages: 0,
  pagesLive: 0,
  libraryItems: 0,
  libraryItemsLive: 0,
  media: 0,
  files: 0,
  words: 0,
  hostNames: 0,
  schedules: 0,
  groups: [],
  takenDown: [],
  leftWithout: [],
}

describe('what uses a language, said', () => {
  test('nothing, one of each and several', () => {
    expect(languageUseWords('German', NONE)).toBeUndefined()
    expect(languageUseWords('German', { ...NONE, words: 1 })).toBe(
      'German is used by 1 dictionary word.',
    )
    expect(
      languageUseWords('German', { ...NONE, pages: 2, media: 40, groups: ['Editors', 'Shop'] }),
    ).toBe(
      'German is used by 2 pages, 40 media items and the user groups "Editors" and "Shop". Earlier versions and the recycle bin count.',
    )
  })
})

describe(`deleting a language in use (${dialectUnderTest})`, () => {
  let s: MediaLanguageSite
  beforeAll(async () => {
    s = await mediaLanguageSite({ type: { varies: true } })
  }, 60_000)
  afterAll(() => s.close())

  /** Refused, saying this, with every language still there. */
  const refused = async (iso: string, ...said: string[]) => {
    const languages = new LanguageRepository(s.db)
    const before = await languages.all()
    const answer = await s.h.del(`${V1}/language/${iso}`)
    expect(answer.status, await answer.clone().text()).toBe(409)
    const { title } = (await answer.json()) as { title: string }
    for (const words of said) expect(title).toContain(words)
    expect(await languages.all()).toEqual(before)
  }

  test('a user group limited to it is named', async () => {
    const groups = new UserGroupRepository(s.db)
    const editor = await groups.byAlias('editor')
    if (!editor) throw new Error('no editor group')
    await groups.save({ ...editor, hasAccessToAllLanguages: false, languages: [DE] })
    await refused(DE, 'German is used by the user group', editor.name)
    await groups.save({ ...editor, hasAccessToAllLanguages: true, languages: [] })
  })

  test('dictionary words count, and empty ones do not', async () => {
    const save = (text: string) => ({
      name: 'Greeting',
      parent: null,
      translations: [
        { isoCode: 'en-US', translation: 'Hello' },
        { isoCode: 'es-ES', translation: text },
      ],
    })
    await s.language('es-ES', 'Spanish')
    const made = await s.done(await s.h.post(`${V1}/dictionary`, save('Hola')), 201)
    const key = made.headers.get('umb-generated-resource')
    await refused('es-ES', 'Spanish is used by 1 dictionary word.')
    await s.done(await s.h.put(`${V1}/dictionary/${key}`, save('')))
    await s.done(await s.h.del(`${V1}/language/es-ES`))
    expect(await new LanguageRepository(s.db).byIso('es-ES')).toBeUndefined()
  })

  test('a page and its host name count, in the recycle bin too, until it is deleted for good', async () => {
    const key = await s.page({})
    await refused(DE, '1 page', '1 host name')
    await s.done(
      await s.h.put(`${V1}/document/${key}/domains`, { defaultIsoCode: null, domains: [] }),
    )
    await s.done(await s.h.put(`${V1}/document/${key}/move-to-recycle-bin`, {}))
    await refused(DE, 'German is used by 1 page. Earlier versions and the recycle bin count.')
    await s.done(await s.h.del(`${V1}/recycle-bin/document/${key}`))
    await s.done(await s.h.del(`${V1}/language/${DE}`))
  })

  test('media only an open workspace holds counts', async () => {
    const workspace = await s.workspace()
    await s.create({ 'en-US': 'Hours', [FR]: 'Horaires' }, [], { workspace })
    await refused(FR, 'French is used by 1 media item.')
  })
})
