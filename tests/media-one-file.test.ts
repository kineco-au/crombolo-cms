/**
 * Story 581: how media that does not vary by language behaves, pinned before any of it could:
 * one name and one file, the same in every language, in each place media is read.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import {
  DE,
  EN,
  FR,
  type MediaLanguageSite,
  mediaLanguageSite,
  picture,
  WORKSPACES,
} from './support/media-languages.ts'

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const site = async () => {
  const s = await mediaLanguageSite({ type: { varies: false } })
  open.push(s)
  return s
}
const CROP = [
  { alias: 'thumb', width: 4, height: 4, coordinates: { x1: 0.1, y1: 0, x2: 0.2, y2: 0 } },
]

describe(`media with one file for every language (${dialectUnderTest})`, () => {
  test('is stored with no language, its facts filled in, and a save keeps one name', async () => {
    const s = await site()
    const key = await s.create('Hours', [
      await s.file(null, 'hours.png'),
      ...s.text('altText', 'Opening hours'),
    ])
    const { names, values } = await s.held(key)
    expect(names).toEqual({ all: 'Hours' })
    expect(Object.keys(values).sort()).toEqual([
      'altText',
      'umbracoBytes',
      'umbracoExtension',
      'umbracoFile',
      'umbracoHeight',
      'umbracoWidth',
    ])
    expect(values.umbracoWidth).toBe(16)
    const node = await s.db.q
      .selectFrom('node as n')
      .innerJoin('content as c', 'c.node_id', 'n.id')
      .leftJoin('document_culture_variation as v', 'v.node_id', 'n.id')
      .select(['c.file_url', 'v.language_id'])
      .where('n.unique_id', '=', key)
      .execute()
    expect(node).toEqual([
      { file_url: (values.umbracoFile as { src: string }).src, language_id: null },
    ])
  })

  test('shows the same item, file, crop and words in every language, everywhere on a page', async () => {
    const s = await site()
    const key = await s.create('Hours', [
      await s.file(null, 'hours.png', { crops: CROP }),
      ...s.text('altText', 'Opening hours'),
    ])
    const src = await s.src(key)
    await s.page(await s.everywhere([key], [src]))
    const english = await s.shown(EN)
    expect(english).toEqual({
      one: `Hours=${src}=Opening hours`,
      crop: `${src}?cc=0.1%2C0%2C0.2%2C0&width=4&height=4`,
      several: `Hours=${src}`,
      body: `<p><img src="${src}?width=9" alt="a" data-udi="umb://media/${key.replaceAll('-', '')}" /><a href="${src}">m</a></p>`,
      links: `Link=${src}`,
      tree: `Hours=${src}`,
      blocks: `<b>Hours=${src}</b><b>Hours=${src}</b>`,
      site: `Hours=${src}`,
    })
    expect(await s.shown(DE)).toEqual(english)
    expect(await s.shown(FR)).toEqual(english)
  })

  test('an image whose item is gone keeps its saved address; every other place leaves it out', async () => {
    const s = await site()
    const key = await s.create('Hours', [await s.file(null, 'hours.png')])
    const src = await s.src(key)
    await s.page(await s.everywhere([key], [src]))
    await s.done(await s.h.put(`${V1}/media/${key}/move-to-recycle-bin`, {}))
    expect(await s.shown(DE)).toEqual({
      one: 'none',
      crop: 'none',
      several: '',
      body: `<p><img src="${src}?width=9" alt="a" data-udi="umb://media/${key.replaceAll('-', '')}" /><a href="#">m</a></p>`,
      links: '',
      tree: '',
      blocks: '<b>none</b><b>none</b>',
      site: 'none',
    })
  })

  test('a save that replaces or clears the file keeps the earlier one for its version (story 846)', async () => {
    const s = await site()
    const key = await s.create('Hours', [await s.file(null, 'hours.png')])
    const first = await s.src(key)
    await s.save(key, 'Hours', [await s.file(null, 'hours.png')])
    const second = await s.src(key)
    expect(second).not.toBe(first)
    expect([s.stored(first), s.stored(second)]).toEqual([true, true])
    expect(await s.served(first)).toBe(404)
    await s.save(key, 'Hours', [])
    expect(s.stored(second)).toBe(true)
    expect(await s.served(second)).toBe(404)
    await s.done(await s.h.del(`${V1}/media/${key}`))
    expect([first, second].map((src) => s.stored(src))).toEqual([false, false])
  })

  test('deleting, and emptying the bin, delete the file; the bin alone does not', async () => {
    const s = await site()
    const [one, two] = [
      await s.create('One', [await s.file(null, 'one.png')]),
      await s.create('Two', [await s.file(null, 'two.png')]),
    ]
    const [first, second] = [await s.src(one), await s.src(two)]
    await s.done(await s.h.del(`${V1}/media/${one}`))
    expect(s.stored(first)).toBe(false)
    await s.done(await s.h.put(`${V1}/media/${two}/move-to-recycle-bin`, {}))
    expect(s.stored(second)).toBe(true)
    await s.done(await s.h.del(`${V1}/recycle-bin/media`))
    expect(s.stored(second)).toBe(false)
  })

  test('the Delivery API answers alike whatever language is asked for', async () => {
    const s = await site()
    const key = await s.create('Hours', [
      await s.file(null, 'hours.png', { crops: CROP, focalPoint: { left: 0.2, top: 0.3 } }),
      ...s.text('altText', 'Opening hours'),
    ])
    const src = await s.src(key)
    const paths = [
      `/media/item/${key}`,
      '/media/item/hours',
      `/media/items?id=${key}`,
      '/media?fetch=children:/',
    ]
    for (const path of paths) {
      const plain = await s.delivery(path)
      expect(plain.status, path).toBe(200)
      const body = await plain.text()
      for (const language of [EN, DE, 'de', '*', 'xx-YY', 'not a language'])
        expect(
          await (await s.delivery(path, { 'accept-language': language })).text(),
          `${path} ${language}`,
        ).toBe(body)
    }
    const item = (await (await s.delivery(`/media/item/${key}`)).json()) as Record<string, unknown>
    expect(Object.keys(item)).toEqual([
      'path',
      'createDate',
      'updateDate',
      'id',
      'name',
      'mediaType',
      'url',
      'extension',
      'width',
      'height',
      'bytes',
      'properties',
      'focalPoint',
      'crops',
    ])
    expect(item).toMatchObject({
      name: 'Hours',
      url: src,
      width: 16,
      height: 8,
      properties: { altText: 'Opening hours' },
    })
  })

  test('the back office is given one name and one address, and the listing its name', async () => {
    const s = await site()
    const key = await s.create('Hours', [await s.file(null, 'hours.png')])
    const src = await s.src(key)
    expect(await s.h.json<unknown>(`${V1}/media/urls?id=${key}`)).toEqual([
      { id: key, urlInfos: [{ culture: null, url: src }] },
    ])
    const tree = await s.h.json<{ items: Array<{ variants: unknown }> }>(
      `${V1}/tree/media/root?skip=0&take=10`,
    )
    expect(tree.items.map((item) => item.variants)).toEqual([[{ name: 'Hours', culture: null }]])
    const listed = await s.h.json<{
      items: Array<{ variants: Array<{ culture: unknown; name: string }> }>
    }>(`${V1}/collection/media?skip=0&take=10`)
    expect(listed.items[0]?.variants[0]).toMatchObject({ culture: null, name: 'Hours' })
  })

  test('a workspace replacing the file merges to one file, and an upload discarded there goes', async () => {
    const s = await site()
    const key = await s.create('Hours', [await s.file(null, 'hours.png')])
    const src = await s.src(key)
    const spring = await s.workspace()
    await s.save(key, 'Hours', [await s.file(null, 'spring.png', { body: picture(4, 4) })], {
      workspace: spring,
    })
    const theirs = await s.src(key, null, { workspace: spring })
    expect(await s.src(key)).toBe(src)
    await s.done(await s.send('POST', `${WORKSPACES}/${spring}/publish`, {}))
    expect(await s.src(key)).toBe(theirs)
    const summer = await s.workspace('Summer')
    const other = await s.create('Other', [await s.file(null, 'other.png')], { workspace: summer })
    const gone = await s.src(other, null, { workspace: summer })
    await s.done(await s.send('DELETE', `${WORKSPACES}/${summer}`), 204)
    for (let n = 0; n < 50 && s.stored(gone); n++) await Bun.sleep(20)
    expect([s.stored(gone), s.stored(theirs)]).toEqual([false, true])
  })

  test('rolled back, an item has its earlier words and its name', async () => {
    const s = await site()
    const key = await s.create('Hours', s.text('altText', 'First'))
    await s.save(key, 'Times', s.text('altText', 'Second'))
    const repo = s.repo()
    const versions = await repo.versions(key)
    const first = versions.at(-1)
    await repo.rollback(String(first?.id), {})
    const { names, values } = await s.held(key)
    expect([names, values]).toEqual([{ all: 'Hours' }, { altText: 'First' }])
  })
})
