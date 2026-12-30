/**
 * Story 581: a media type that starts or stops varying by language, and the site's languages
 * changing, with items already there.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import {
  type BrochureType,
  DE,
  EN,
  FR,
  type MediaLanguageSite,
  mediaLanguageSite,
} from './support/media-languages.ts'

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const site = async (type: BrochureType) => {
  const s = await mediaLanguageSite({ type })
  open.push(s)
  return s
}
const CROP = [
  { alias: 'thumb', width: 4, height: 4, coordinates: { x1: 0.1, y1: 0, x2: 0.2, y2: 0 } },
]
const saveLanguage = async (
  s: MediaLanguageSite,
  isoCode: string,
  name: string,
  { isDefault = false, isMandatory = false } = {},
) =>
  s.done(
    await s.h.put(`${V1}/language/${isoCode}`, {
      name,
      isDefault,
      isMandatory,
      fallbackIsoCode: null,
    }),
  )

describe(`media types and languages that change (${dialectUnderTest})`, () => {
  test('a type starts to vary: items keep all they hold, as the default language’s', async () => {
    const s = await site({ varies: false })
    const key = await s.create('Hours', [
      await s.file(null, 'hours.png', { crops: CROP }),
      ...s.text('altText', 'Open'),
      ...s.text('credit', 'Ana'),
    ])
    const src = await s.src(key)
    const before = (await s.held(key)).values
    const spring = await s.workspace()
    await s.save(key, 'Spring hours', [await s.file(null, 'spring.png')], { workspace: spring })
    await s.retype({ varies: true })
    const { names, values } = await s.held(key)
    expect(names).toEqual({ [EN]: 'Hours' })
    expect(values).toEqual({
      ...Object.fromEntries(
        Object.entries(before).map(([alias, value]) => [
          alias === 'credit' ? alias : `${alias}@${EN}`,
          value,
        ]),
      ),
    })
    expect(await s.served(src)).toBe(200)
    expect((await s.held(key, { workspace: spring })).names).toEqual({ [EN]: 'Spring hours' })
    expect(await s.src(key, EN, { workspace: spring })).toContain('spring.png')
    const [first] = (await s.repo().versions(key)).slice(-1)
    await s.repo().rollback(String(first?.id), {})
    expect(await s.src(key, EN)).toBe(src)
  })

  test('it stops varying and starts again: each language has its own back', async () => {
    const s = await site({ varies: true })
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await s.file(EN, 'en.png'),
      await s.file(DE, 'de.png'),
    ])
    const [en, de] = [await s.src(key, EN), await s.src(key, DE)]
    await s.retype({ varies: false })
    expect((await s.held(key)).names).toEqual({ all: 'Hours' })
    expect(await s.src(key)).toBe(en)
    // Nothing shows German's while the type does not vary; it is still held for it.
    expect(await s.served(de)).toBe(404)
    await s.save(key, 'Hours', [await s.file(null, 'both.png')])
    const both = await s.src(key)
    expect([en, de, both].map(s.stored)).toEqual([true, true, true])
    await s.retype({ varies: true })
    expect((await s.held(key)).names).toEqual({ [EN]: 'Hours', [DE]: 'Zeiten' })
    expect([await s.src(key, EN), await s.src(key, DE)]).toEqual([both, de])
    expect(await s.served(de)).toBe(200)
    await s.done(await s.h.del(`${V1}/media/${key}`))
    expect([en, both, de].map(s.stored)).toEqual([false, false, false])
  })

  test('deleted while its type does not vary, every language’s file goes', async () => {
    const s = await site({ varies: true })
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await s.file(EN, 'en.png'),
      await s.file(DE, 'de.png'),
    ])
    const files = [await s.src(key, EN), await s.src(key, DE)]
    await s.retype({ varies: false })
    await s.done(await s.h.del(`${V1}/media/${key}`))
    expect(files.map(s.stored)).toEqual([false, false])
  })

  test('with no file in the default language, the first there is becomes the item’s', async () => {
    const s = await site({ varies: true })
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [await s.file(DE, 'de.png')])
    const de = await s.src(key, DE)
    await s.retype({ varies: false })
    expect(await s.src(key)).toBe(de)
  })

  test('one property starts and stops varying alone', async () => {
    const s = await site({ varies: true, properties: ['altText'] })
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await s.file(null, 'one.png'),
      ...s.text('altText', { [EN]: 'Open', [DE]: 'Offen' }),
    ])
    const src = await s.src(key)
    await s.page(await s.everywhere([key], [src]))
    expect([(await s.shown(EN)).one, (await s.shown(DE)).one]).toEqual([
      `Hours=${src}=Open`,
      `Zeiten=${src}=Offen`,
    ])
    await s.retype({ varies: true })
    expect([await s.src(key, EN), await s.src(key, DE)]).toEqual([src, src])
    await s.save(key, { [DE]: 'Zeiten' }, [
      await s.file(DE, 'de.png'),
      ...s.text('altText', { [DE]: 'Offen' }),
    ])
    expect(s.stored(src)).toBe(true)
    await s.retype({ varies: true, properties: ['umbracoFile'] })
    expect((await s.held(key)).values.altText).toBe('Open')
  })

  test('the choice for a language an item is missing from reaches pages at once', async () => {
    const s = await site({ varies: true })
    const key = await s.create({ [EN]: 'Hours' }, [await s.file(EN, 'en.png')])
    const src = await s.src(key, EN)
    await s.page(await s.everywhere([key], [src]))
    expect((await s.shown(DE)).tree).toBe(`Hours=${src}`)
    await s.retype({ varies: true, leaveOut: true })
    expect((await s.shown(DE)).tree).toBe('')
    expect((await s.shown(EN)).tree).toBe(`Hours=${src}`)
    await s.retype({ varies: true })
    expect((await s.shown(DE)).tree).toBe(`Hours=${src}`)
  })

  test('and so when it is changed in the back office', async () => {
    const s = await site({ varies: true })
    const key = await s.create({ [EN]: 'Hours' }, [await s.file(EN, 'en.png')])
    await s.page(await s.everywhere([key]))
    expect((await s.shown(DE)).tree).toContain('Hours')
    const id = await s.typeKey('brochure', 'media')
    const type = await s.h.json<Record<string, unknown>>(`${V1}/media-type/${id}`)
    expect(type.leaveOutWhereMissing).toBe(false)
    await s.done(await s.h.put(`${V1}/media-type/${id}`, { ...type, leaveOutWhereMissing: true }))
    expect((await s.shown(DE)).tree).toBe('')
    expect((await s.shown(EN)).tree).toContain('Hours')
  })

  test('a language made mandatory is asked for at the next save, and shown until then', async () => {
    const s = await site({ varies: true })
    const key = await s.create({ [EN]: 'Hours' }, [await s.file(EN, 'en.png')])
    await saveLanguage(s, DE, 'German', { isMandatory: true })
    const src = await s.src(key, EN)
    await s.page(await s.everywhere([key], [src]))
    expect((await s.shown(DE)).tree).toBe(`Hours=${src}`)
    const refused = await s.trySave(key, { [EN]: 'Hours' }, [])
    expect(refused.status).toBe(400)
    expect(await refused.text()).toContain('It needs a name in German (de-DE).')
    await s.save(key, { [EN]: 'Hours', [DE]: 'Zeiten' }, [
      { alias: 'umbracoFile', culture: EN, segment: null, value: { src } },
    ])
  })

  test('the default moved, what is missing falls back to the new one', async () => {
    const s = await site({ varies: true })
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await s.file(EN, 'en.png'),
      await s.file(DE, 'de.png'),
    ])
    const [en, de] = [await s.src(key, EN), await s.src(key, DE)]
    await s.page(await s.everywhere([key], [en]))
    expect((await s.shown(FR)).tree).toBe(`Hours=${en}`)
    await saveLanguage(s, DE, 'German', { isDefault: true, isMandatory: true })
    expect((await s.shown(FR)).tree).toBe(`Zeiten=${de}`)
    expect((await s.shown(EN)).tree).toBe(`Hours=${en}`)
    await s.done(await s.h.del(`${V1}/media/${key}`))
    expect([en, de].map(s.stored)).toEqual([false, false])
  })

  test('a language media is in is not deleted, and one nothing is in goes (story 838)', async () => {
    const s = await site({ varies: true })
    const upload = await s.file(EN, 'both.png')
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten', [FR]: 'Horaires' }, [
      upload,
      { ...upload, culture: FR },
      await s.file(DE, 'de.png'),
      ...s.text('altText', { [EN]: 'Open', [DE]: 'Offen', [FR]: 'Ouvert' }),
    ])
    const [both, de] = [await s.src(key, EN), await s.src(key, DE)]
    const spring = await s.workspace()
    await s.save(key, { [DE]: 'Frühling' }, [await s.file(DE, 'spring.png')], { workspace: spring })
    const theirs = await s.src(key, DE, { workspace: spring })
    const before = await s.held(key)
    const refused = await s.h.del(`${V1}/language/${DE}`)
    expect(refused.status).toBe(409)
    expect(((await refused.json()) as { title: string }).title).toContain('media item')
    expect(await s.held(key)).toEqual(before)
    expect([both, de, theirs].map(s.stored)).toEqual([true, true, true])
    await s.language('es-ES', 'Spanish')
    await s.done(await s.h.del(`${V1}/language/es-ES`))
    expect((await s.h.call(`${V1}/language/es-ES`)).status).toBe(404)
    expect(await s.served(both)).toBe(200)
  })

  test('of a type that no longer varies, what media kept in a language keeps it from being deleted unasked', async () => {
    const s = await site({ varies: true })
    const key = await s.create({ [EN]: 'Hours', [DE]: 'Zeiten' }, [
      await s.file(EN, 'en.png'),
      await s.file(DE, 'de.png'),
    ])
    const [en, de] = [await s.src(key, EN), await s.src(key, DE)]
    await s.retype({ varies: false })
    await s.done(await s.h.del(`${V1}/language/${DE}`), 409)
    expect([en, de].map(s.stored)).toEqual([true, true])
  })

  test('a language added has nothing until it is given a name', async () => {
    aboutMain('1123')
    const s = await site({ varies: true, leaveOut: true })
    const key = await s.create({ [EN]: 'Hours' }, [await s.file(EN, 'en.png')])
    await s.language('es-ES', 'Spanish')
    expect((await s.delivery(`/media/item/${key}`, { 'accept-language': 'es' })).status).toBe(404)
    await s.save(key, { 'es-ES': 'Horario' }, [await s.file('es-ES', 'es.png')])
    expect((await s.delivery(`/media/item/${key}`, { 'accept-language': 'es' })).status).toBe(200)
  })
})
