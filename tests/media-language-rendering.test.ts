/**
 * Story 581: what a visitor sees in each language, in every place a page shows media.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import {
  DE,
  EN,
  FR,
  type MediaLanguageSite,
  mediaLanguageSite,
  picture,
} from './support/media-languages.ts'

const open: MediaLanguageSite[] = []
afterEach(async () => {
  while (open.length > 0) await open.pop()?.close()
})
const site = async (leaveOut = false) => {
  const s = await mediaLanguageSite({ type: { varies: true, leaveOut } })
  open.push(s)
  return s
}
const crop = (x1: number) => [
  { alias: 'thumb', width: 4, height: 4, coordinates: { x1, y1: 0, x2: 0.2, y2: 0 } },
]
/** An item in English and German, with everything of each one's own. */
const item = async (s: MediaLanguageSite, names: Record<string, string>) => {
  const words: Record<string, string> = { [EN]: 'Open', [DE]: 'Offen', [FR]: 'Ouvert' }
  const cultures = Object.keys(names)
  const files = []
  for (const [n, culture] of cultures.entries())
    files.push(
      await s.file(culture, 'hours.png', { body: picture(16 + n, 8), crops: crop((n + 1) / 10) }),
    )
  return s.create(names, [
    ...files,
    ...s.text('altText', Object.fromEntries(cultures.map((c) => [c, words[c] as string]))),
  ])
}
const everyPlace = (key: string, name: string, src: string, alt: string, x1: number) => ({
  one: `${name}=${src}=${alt}`,
  crop: `${src}?cc=${x1}%2C0%2C0.2%2C0&width=4&height=4`,
  several: `${name}=${src}`,
  body: `<p><img src="${src}?width=9" alt="a" data-udi="umb://media/${key.replaceAll('-', '')}" /><a href="${src}">m</a></p>`,
  links: `Link=${src}`,
  tree: `${name}=${src}`,
  blocks: `<b>${name}=${src}</b><b>${name}=${src}</b>`,
  site: `${name}=${src}`,
})
const nowhere = (key: string) => ({
  one: 'none',
  crop: 'none',
  several: '',
  body: `<p><img src="" alt="a" data-udi="umb://media/${key.replaceAll('-', '')}" /><a href="#">m</a></p>`,
  links: '',
  tree: '',
  blocks: '<b>none</b><b>none</b>',
  site: 'none',
})

describe(`media by language on pages (${dialectUnderTest})`, () => {
  test('each language shows its own, and one missing shows the default’s, whole', async () => {
    const s = await site()
    const key = await item(s, { [EN]: 'Hours', [DE]: 'Zeiten' })
    const [en, de] = [await s.src(key, EN), await s.src(key, DE)]
    await s.page(await s.everywhere([key], [en]))
    expect(await s.shown(EN)).toEqual(everyPlace(key, 'Hours', en, 'Open', 0.1))
    expect(await s.shown(DE)).toEqual(everyPlace(key, 'Zeiten', de, 'Offen', 0.2))
    expect(await s.shown(FR)).toEqual(everyPlace(key, 'Hours', en, 'Open', 0.1))
    // Named with no file of its own: the default's file, name, words and crops, never a mix.
    await s.save(key, { [DE]: 'Zeiten' }, s.text('altText', { [DE]: 'Offen' }))
    expect(await s.shown(DE)).toEqual(everyPlace(key, 'Hours', en, 'Open', 0.1))
  })

  test('a type that leaves items out does so everywhere, a rich text image with no source', async () => {
    const s = await site(true)
    const key = await item(s, { [EN]: 'Hours', [DE]: 'Zeiten' })
    const [en, de] = [await s.src(key, EN), await s.src(key, DE)]
    await s.page(await s.everywhere([key], [en]))
    expect(await s.shown(EN)).toEqual(everyPlace(key, 'Hours', en, 'Open', 0.1))
    expect(await s.shown(DE)).toEqual(everyPlace(key, 'Zeiten', de, 'Offen', 0.2))
    expect(await s.shown(FR)).toEqual(nowhere(key))
  })

  test('missing from the default too, it is left out whichever the type says', async () => {
    const s = await site()
    await s.done(
      await s.h.put(`${V1}/language/${EN}`, {
        name: 'English (United States)',
        isDefault: true,
        isMandatory: false,
        fallbackIsoCode: null,
      }),
    )
    const key = await item(s, { [DE]: 'Zeiten' })
    await s.page(await s.everywhere([key]))
    expect(await s.shown(FR)).toEqual(nowhere(key))
    expect(await s.shown(EN)).toEqual(nowhere(key))
    expect((await s.shown(DE)).tree).toBe(`Zeiten=${await s.src(key, DE)}`)
  })

  test('a gap in an ordered list closes, the rest in their order', async () => {
    const s = await site(true)
    const [one, two, three] = [
      await item(s, { [EN]: 'One', [DE]: 'Eins' }),
      await item(s, { [EN]: 'Two' }),
      await item(s, { [EN]: 'Three', [DE]: 'Drei' }),
    ]
    await s.page(await s.everywhere([three, two, one]))
    const names = (text = '') => text.split(' ').map((each) => each.split('=')[0])
    expect(names((await s.shown(EN)).several)).toEqual(['Three', 'Two', 'One'])
    const german = await s.shown(DE)
    expect(names(german.several)).toEqual(['Drei', 'Eins'])
    expect(names(german.tree)).toEqual(['Drei', 'Eins'])
  })

  test('a required picker whose only item is left out is published, and shows nothing', async () => {
    const s = await mediaLanguageSite({
      type: { varies: true, leaveOut: true },
      files: {
        'components/content-types/home.type.ts': `import {
  imageMediaPicker, multipleMediaPicker, pageType,
} from '@crombolo/crombolo/schema'

export const home = pageType({
  name: 'Home',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    one: { type: imageMediaPicker, name: 'One', mandatory: true },
    several: { type: multipleMediaPicker, name: 'Several', mandatory: true },
  },
})
`,
        'components/content-types/home.tsx': `export default async function Home({ model }) {
  const one = await model.value('one')
  const several = await model.media('several')
  return (
    <main>
      <i id="one">{one ? one.name : 'none'}</i>
      <i id="several">{several.length}</i>
    </main>
  )
}
`,
      },
    })
    open.push(s)
    const key = await item(s, { [EN]: 'Hours' })
    const { one, several } = await s.everywhere([key])
    await s.page({ one, several })
    expect(await s.shown(EN)).toEqual({ one: 'Hours', several: '1' })
    expect(await s.shown(DE)).toEqual({ one: 'none', several: '0' })
  })

  test('a page that does not vary shows media in the language of its address', async () => {
    const s = await site(true)
    const key = await item(s, { [EN]: 'Hours', [DE]: 'Zeiten' })
    await s.page(await s.everywhere([key]), { plain: true })
    const shown = [(await s.shown(EN)).tree, (await s.shown(DE)).tree, (await s.shown(FR)).tree]
    expect(shown.map((each) => each?.split('=')[0])).toEqual(['Hours', 'Zeiten', ''])
  })

  test('a kept page is one language’s, and a new file for it is shown at once', async () => {
    aboutMain('1123')
    const s = await site()
    const key = await item(s, { [EN]: 'Hours', [DE]: 'Zeiten' })
    await s.page(await s.everywhere([key]))
    for (let n = 0; n < 2; n++) {
      expect((await s.shown(EN)).tree).toBe(`Hours=${await s.src(key, EN)}`)
      expect((await s.shown(DE)).tree).toBe(`Zeiten=${await s.src(key, DE)}`)
    }
    const before = (await s.shown(EN)).tree
    await s.save(key, { [DE]: 'Neu' }, [await s.file(DE, 'neu.png')])
    expect((await s.shown(DE)).tree).toBe(`Neu=${await s.src(key, DE)}`)
    expect((await s.shown(EN)).tree).toBe(before)
  })

  test('a preview shows what an ancestor and a Library item pick in the language previewed', async () => {
    const schema = "from '@crombolo/crombolo/schema'"
    const s = await mediaLanguageSite({
      type: { varies: true, leaveOut: true },
      files: {
        'components/data-types/chosen.type.ts': `import { dataType } ${schema}

export const chosen = dataType({
  name: 'Chosen',
  editor: 'Umbraco.ElementPicker',
  editorUi: 'Umb.PropertyEditorUi.ElementPicker',
})
`,
        'components/content-types/figure.type.ts': `import { blockType, imageMediaPicker } ${schema}

export const figure = blockType({
  name: 'Figure',
  allowInLibrary: true,
  properties: { image: { type: imageMediaPicker, name: 'Image' } },
})
`,
        'components/content-types/home.type.ts': `import { imageMediaPicker, pageType } ${schema}
import { chosen } from '../../components/data-types/chosen.type.ts'

export const home = pageType({
  name: 'Home',
  allowAtRoot: true,
  variesByCulture: true,
  get allowChildren() {
    return [home]
  },
  properties: {
    one: { type: imageMediaPicker, name: 'One' },
    library: { type: chosen, name: 'Library' },
  },
})
`,
        'components/content-types/home.tsx': `export default async function Home({ model }) {
  const above = await model.value('one', { fallback: 'ancestors' })
  const [figure] = model.value('library') ?? []
  const image = figure ? await figure.media('image') : undefined
  return (
    <main>
      <i id="above">{above ? above.name : 'none'}</i>
      <i id="library">{image?.[0] ? image[0].name : 'none'}</i>
    </main>
  )
}
`,
      },
    })
    open.push(s)
    const key = await item(s, { [EN]: 'Hours', [DE]: 'Zeiten' })
    const value = (alias: string, held: unknown) => ({
      alias,
      culture: null,
      segment: null,
      value: held,
    })
    const made = await s.done(
      await s.h.post(`${V1}/element`, {
        documentType: { id: await s.typeKey('figure') },
        parent: null,
        values: [value('image', [s.pick(key)])],
        variants: [{ culture: null, segment: null, name: 'Figure' }],
      }),
      201,
    )
    const figure = made.headers.get('umb-generated-resource') as string
    await s.done(await s.h.put(`${V1}/element/${figure}/publish`, { cultures: [] }))
    const above = await s.page({ one: [s.pick(key)] })
    const child = await s.done(
      await s.h.post(`${V1}/document`, {
        documentType: { id: await s.typeKey('home') },
        parent: { id: above },
        template: null,
        values: [value('library', [figure])],
        variants: [EN, DE, FR].map((culture) => ({ culture, segment: null, name: 'Below' })),
      }),
      201,
    )
    const below = child.headers.get('umb-generated-resource') as string
    const previewed = async (culture: string) => {
      await s.done(
        await s.h.call(
          `${V1}/document/${below}/preview-url?providerAlias=umbDocumentUrlProvider&culture=${culture}`,
        ),
      )
      const html = await (await s.h.call(`/${below}?culture=${culture}`)).text()
      return [...html.matchAll(/<i id="\w+">([^<]*)/g)].map((m) => m[1])
    }
    expect(await previewed(EN)).toEqual(['Hours', 'Hours'])
    expect(await previewed(DE)).toEqual(['Zeiten', 'Zeiten'])
    expect(await previewed(FR)).toEqual(['none', 'none'])
  })
})
