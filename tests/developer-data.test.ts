/**
 * Story 801: what a developer render says its page was given and what else it read. Where a value
 * came from is said by what resolved it; an ordinary render records nothing and draws the same.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type ReportData, reportText, withoutMarkers } from '@crombolo/common'
import {
  contentForNode,
  MediaCache,
  PublishedCache,
  type PublishedNode,
  type PublishedProperty,
  Renderer,
  type RenderRequest,
} from '@crombolo/render'
import { DrawnReads } from '../packages/render/src/developer-reads.ts'
import { writeFiles } from './support/schema-files.ts'

const key = (n: number) => `0b6c1e2a-9f3d-4c5e-8a7b-${String(n).padStart(12, '0')}`
const [HOME, SHOP, SETTINGS, PICTURE, CARD_TYPE] = [1, 2, 3, 4, 5].map(key) as string[]
const [CARD, STYLE, ORPHAN] = [6, 7, 8].map(key) as string[]

const SECRET = 'sk-do-not-print-me'

const FILES = {
  'components/content-types/shop.tsx': `import { Blocks, usePage } from '@crombolo/crombolo'
const Banner = () => {
  const { model, settings, dictionary } = usePage()
  return <p>
    {String(model.value('showBanner', { default: true }))}
    {model.text('seo')}{model.text('seo', { fallback: 'language' })}
    {model.text('phone', { fallback: 'ancestors' })}
    {settings.text('siteName')}{settings.hasValue('currency')}
    {dictionary('nav.home')}{dictionary('nav.shop')}{dictionary('nav.home')}{dictionary('nav.gone')}
  </p>
}
export default async ({ model, nav }) => <main>
  <h1>{model.text('title')}</h1>
  <Banner />
  <Blocks items={model.value('blocks')} />
  {nav.ancestors(model).map((page) => <i>{page.text('title')}</i>)}
</main>
`,
  'components/content-types/card.tsx':
    'export default ({ content }) => <b>{content.text("title")}</b>\n',
  'components/content-types/broken.tsx': `export default ({ model, dictionary }) => {
  model.text('title')
  dictionary('nav.home')
  throw new Error('No')
}
`,
}

const property = (
  alias: string,
  value: unknown,
  culture: string | null = null,
  editorAlias = 'Umbraco.TextBox',
): PublishedProperty => ({ alias, editorAlias, culture, segment: null, value })

const node = (more: Partial<PublishedNode>): PublishedNode => ({
  key: HOME as string,
  id: 1,
  parentId: -1,
  level: 1,
  path: '-1,1',
  sortOrder: 0,
  name: 'Home',
  contentTypeAlias: 'home',
  createDate: new Date(0),
  updateDate: new Date(0),
  cultures: ['en-US', 'es-ES'],
  names: { 'en-US': 'Home', 'es-ES': 'Inicio' },
  properties: [],
  ...more,
})

const card = (id: string, title: string) => ({
  key: id,
  contentTypeKey: CARD_TYPE,
  values: [
    { alias: 'title', editorAlias: 'Umbraco.TextBox', culture: null, segment: null, value: title },
    { alias: 'price', editorAlias: 'Umbraco.Decimal', culture: null, segment: null, value: 6.5 },
    { alias: 'accessToken', editorAlias: 'Umbraco.TextBox', culture: null, value: SECRET },
    { alias: 'note', editorAlias: 'Umbraco.TextBox', culture: null, segment: null, value: '' },
  ],
})

const shop = node({
  key: SHOP as string,
  id: 2,
  parentId: 1,
  level: 2,
  path: '-1,1,2',
  name: 'Shop',
  names: { 'en-US': 'Shop', 'es-ES': 'Tienda' },
  contentTypeAlias: 'shop',
  properties: [
    property('title', 'Fresh', 'en-US'),
    property('title', 'Fresco {#nav.home}', 'es-ES'),
    property('seo', 'Baked daily', 'en-US'),
    property('unread', 'English alone', 'en-US'),
    property('image', [{ key: ORPHAN, mediaKey: PICTURE }], null, 'Umbraco.MediaPicker3'),
    property('body', { markup: '<p>Hi</p>', blocks: null }, null, 'Umbraco.RichText'),
    property('long', 'x'.repeat(2000)),
    property('apiKey', SECRET),
    property('odd', { list: [{ password: SECRET, note: 'seen' }] }, null, 'Umbraco.Plain.Json'),
    property('shelf', [{ handle: 'rye', id: '9' }], null, 'Crombolo.Commerce.Products'),
    property(
      'blocks',
      {
        layout: {
          'Umbraco.BlockList': [{ contentKey: CARD, settingsKey: STYLE }],
        },
        contentData: [card(CARD as string, 'Sourdough')],
        settingsData: [
          {
            key: STYLE,
            contentTypeKey: CARD_TYPE,
            values: [
              { alias: 'colour', editorAlias: 'Umbraco.TextBox', culture: null, value: 'red' },
            ],
          },
        ],
        expose: [{ contentKey: CARD, culture: null, segment: null }],
      },
      null,
      'Umbraco.BlockList',
    ),
  ],
})

let root: string
let renderer: Renderer
let cache: PublishedCache

beforeAll(async () => {
  root = mkdtempSync(join(process.cwd(), 'output', 'developer-data-'))
  writeFiles(root, FILES)
  cache = new PublishedCache(
    {
      loadPublished: async () => [
        node({
          properties: [property('phone', '555', null), property('title', 'Inicio', 'es-ES')],
        }),
        shop,
        node({
          key: SETTINGS as string,
          id: 3,
          parentId: 1,
          level: 2,
          path: '-1,1,3',
          name: 'Settings',
          contentTypeAlias: 'siteSettings',
          cultures: [],
          properties: [property('siteName', 'Harbour'), property('unasked', 'x')],
        }),
      ],
      loadLanguages: async () => [
        { isoCode: 'en-US', isDefault: true, fallbackIsoCode: null },
        { isoCode: 'es-ES', isDefault: false, fallbackIsoCode: 'en-US' },
      ],
      loadDictionary: async () =>
        new Map([
          [
            'nav.home',
            new Map([
              ['en-US', 'Home'],
              ['es-ES', 'Inicio'],
            ]),
          ],
          ['nav.shop', new Map([['en-US', 'Shop']])],
        ]),
      loadDictionaryOutline: async () => [
        { key: ORPHAN as string, name: 'nav.home', parentName: null },
      ],
      loadSiteSettingsTypes: async () => ['siteSettings'],
      loadContentTypeAliases: async () => new Map([[CARD_TYPE as string, 'card']]),
    },
    {
      media: new MediaCache({
        loadMediaByKeys: async () => [
          {
            key: PICTURE as string,
            id: 9,
            name: 'Harbour',
            mediaTypeAlias: 'Image',
            properties: [property('umbracoFile', { src: '/media/harbour.jpg' })],
          },
        ],
        loadMediaByUrls: async () => [],
      }),
    },
  )
  renderer = new Renderer({ cache, componentsDir: join(root, 'components') })
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

async function draw(request: RenderRequest = {}, more: Partial<PublishedNode> = {}) {
  const { languages } = await cache.snapshot()
  const published = await cache.byKey(SHOP as string, 'es-ES')
  const content = contentForNode({ ...shop, ...more }, '/shop', 'es-ES', languages)
    .withValueContext(await cache.valueContext('es-ES'))
    .withAncestors(published ? (await cache.navigation('es-ES')).ancestors(published) : [])
  return renderer.renderModel(content, 'es-ES', { preview: true, ...request })
}
const data = async (request: RenderRequest = {}, more: Partial<PublishedNode> = {}) =>
  (await draw({ developer: true, ...request }, more)).drawn?.data as ReportData

describe('the page’s properties', () => {
  test('say the language each came from, and what was a fallback or a default', async () => {
    const { properties } = await data()
    const of = Object.fromEntries(properties.map(({ alias, ...rest }) => [alias, rest]))
    expect(of.title).toEqual({ value: 'Fresco Inicio', from: 'own', culture: 'es-ES' })
    // Asked for twice: the time that gave something is what the page shows.
    expect(of.seo).toEqual({ value: 'Baked daily', from: 'language', culture: 'en-US' })
    expect(of.showBanner).toEqual({ value: true, from: 'default' })
    expect(of.phone).toEqual({
      value: '555',
      from: 'ancestor',
      culture: null,
      page: 'Inicio',
      pageKey: HOME as string,
    })
    // Not asked for, so as `value()` reads it.
    expect(of.unread).toEqual({ value: null, from: 'nothing' })
  })

  test('are written as a person reads them, and to a size', async () => {
    const { properties } = await data()
    const of = Object.fromEntries(properties.map(({ alias, value }) => [alias, value]))
    expect(of.image).toMatchObject([{ $: 'media', url: '/media/harbour.jpg' }])
    expect(reportText(of.image as never)).toBe('[/media/harbour.jpg]')
    expect(of.body).toBe('<p>Hi</p>')
    expect(of.long).toMatchObject({ $: 'text', length: 2000 })
    expect(of.blocks).toEqual({ $: 'blocks', count: 1 })
    expect(of.shelf).toEqual([{ handle: 'rye', id: '9' }])
  })

  test('are withheld by name, at any depth', async () => {
    const all = await data()
    expect(all.properties.find(({ alias }) => alias === 'apiKey')).toEqual({
      alias: 'apiKey',
      value: { $: 'withheld' },
      from: 'own',
      culture: null,
    })
    expect(all.properties.find(({ alias }) => alias === 'odd')?.value).toEqual({
      list: [{ password: { $: 'withheld' }, note: 'seen' }],
    })
    expect(all.blocks[CARD as string]?.properties[2]?.value).toEqual({ $: 'withheld' })
    expect(JSON.stringify(all)).not.toContain(SECRET)
  })
})

test('a block drawn says its own values, and its settings', async () => {
  const { blocks } = await data()
  expect(blocks).toEqual({
    [CARD as string]: {
      type: 'card',
      properties: [
        { alias: 'title', value: 'Sourdough', from: 'own', culture: null },
        { alias: 'price', value: 6.5, from: 'own', culture: null },
        { alias: 'accessToken', value: { $: 'withheld' }, from: 'own', culture: null },
        { alias: 'note', value: null, from: 'nothing' },
      ],
      settings: {
        type: 'card',
        properties: [{ alias: 'colour', value: 'red', from: 'own', culture: null }],
      },
    },
  })
})

test('a block’s value that names no language is in the language of the property holding it', async () => {
  const properties = shop.properties.map((one) =>
    one.alias === 'blocks' ? { ...one, culture: 'es-ES' } : one,
  )
  const block = (await data({}, { properties })).blocks[CARD as string]
  expect(block?.properties[0]).toMatchObject({ alias: 'title', culture: 'es-ES' })
  expect(block?.settings?.properties[0]).toMatchObject({ alias: 'colour', culture: 'es-ES' })
})

test('what else was read: the language, the visitor, settings, and each dictionary item once', async () => {
  const signedOut = await data()
  expect(signedOut.language).toBe('es-ES')
  expect(signedOut.visitor).toBeNull()
  expect(signedOut.settings).toEqual(['siteName', 'currency'])
  // A text's own `{#nav.home}` is a dictionary item read too.
  expect(signedOut.dictionary).toEqual([
    { key: 'nav.home', value: 'Inicio', wanted: 'es-ES', culture: 'es-ES' },
    { key: 'nav.shop', value: 'Shop', wanted: 'es-ES', culture: 'en-US' },
    { key: 'nav.gone', value: null, wanted: 'es-ES', culture: null },
  ])
  const member = {
    key: ORPHAN as string,
    name: 'Ana',
    username: 'ana',
    email: 'ana@example.com',
    roles: ['Trade'],
  }
  const asMember = await data({ member })
  expect(asMember.visitor).toEqual({ groups: ['Trade'] })
  expect(JSON.stringify(asMember)).not.toContain('ana@example.com')
})

test('a template that throws still says what it was given', async () => {
  const result = await draw({ developer: true }, { contentTypeAlias: 'broken' })
  expect(result.status).toBe('error')
  expect(result.drawn?.data?.properties[0]).toMatchObject({ alias: 'title', from: 'own' })
  expect(result.drawn?.data?.dictionary.map((one) => one.key)).toEqual(['nav.home'])
})

test('a render nobody asked a report of records nothing, alone or beside one, and is the same', async () => {
  const kept: string[] = []
  const { read, word, draws } = DrawnReads.prototype
  DrawnReads.prototype.read = function (...given) {
    kept.push('read')
    return read.apply(this, given)
  }
  DrawnReads.prototype.word = function (...given) {
    kept.push('word')
    return word.apply(this, given)
  }
  DrawnReads.prototype.draws = function (...given) {
    kept.push('draws')
    return draws.apply(this, given)
  }
  try {
    const plain = await draw()
    expect(plain.status).toBe('ok')
    expect(plain).not.toHaveProperty('drawn')
    expect(kept).toEqual([])
    const [asked, beside] = await Promise.all([draw({ developer: true }), draw()])
    expect(kept.filter((one) => one === 'draws')).toHaveLength(1)
    if (plain.status !== 'ok' || asked.status !== 'ok' || beside.status !== 'ok')
      throw new Error('not drawn')
    expect(beside.html).toBe(plain.html)
    expect(withoutMarkers(asked.html)).toBe(plain.html)
  } finally {
    Object.assign(DrawnReads.prototype, { read, word, draws })
  }
})
