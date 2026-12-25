/**
 * Story 582: which field a click on a part of the preview finds. Each value is known by what it says,
 * so the templates here are written as any site's are; what no field says leaves the block it is in,
 * or the page. A page drawn any other way is the same, byte for byte.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { type ReportFields, type ReportFieldTarget, withoutMarkers } from '@crombolo/common'
import {
  contentForNode,
  MediaCache,
  PublishedCache,
  type PublishedNode,
  type PublishedProperty,
  Renderer,
} from '@crombolo/render'
import { writeFiles } from './support/schema-files.ts'

const key = (n: number) => `0b6c1e2a-9f3d-4c5e-8a7b-${String(n).padStart(12, '0')}`
const [HOME, SHOP, SETTINGS, PICTURE, QUOTE] = [1, 2, 3, 4, 5].map(key) as string[]
const [ROW_TYPE, CARD_TYPE, QUOTE_TYPE] = [11, 12, 13].map(key) as string[]
const [ROW, RYE, SOURDOUGH, STYLE] = [21, 22, 23, 24].map(key) as string[]

const FILES = {
  'components/content-types/shop.tsx': `import { Blocks, usePage } from '@crombolo/crombolo'
const Loud = ({ children, words }) => <strong class="loud">{words}{children}</strong>
const Footer = () => <footer>{usePage().settings.text('address')}</footer>
export default async ({ model }) => {
  const [quote] = model.value('quote')
  const [picture] = await model.media('image')
  return <html>
    <head><title>{model.text('title')} | Bakery</title><meta name="description" content={model.text('intro')} /></head>
    <body>
      <h1>{model.text('title')}</h1>
      <Loud words={model.text('intro')} />
      <h2>{model.text('title').toUpperCase()}</h2>
      <p class="same">{model.text('first')}</p><p class="same">{model.text('second')}</p>
      <div class="empty">{model.text('nothing')}</div>
      <div>{model.html('body')}</div>
      <section dangerouslySetInnerHTML={{ __html: String(model.value('more')) }} />
      <img src={picture.cropUrl({ width: 300 })} alt="" />
      <div class="hero" style={{ backgroundImage: \`url(\${picture.url})\` }}>Welcome</div>
      <i>{model.text('phone', { fallback: 'ancestors' })}</i>
      <b>{model.text('seo', { fallback: 'language' })}</b>
      <u>{model.text('strap', { default: 'Fresh every day' })}</u>
      <blockquote>{quote.text('words')}</blockquote>
      <Blocks items={model.value('rows')} />
      <Footer />
    </body>
  </html>
}
`,
  'components/content-types/row.tsx': `import { Blocks } from '@crombolo/crombolo'
export default ({ content }) => <div class="row"><h3>{content.text('title')}</h3><Blocks items={content.value('cards')} /></div>
`,
  'components/content-types/card.tsx': `export default ({ content, settings }) =>
  <article><h4>{content.text('title')}</h4><p>{content.text('note').slice(0, 5)}…</p><em>{content.value('price')}</em><small>{settings?.text('label')}</small></article>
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

const values = (all: Record<string, unknown>, blocks?: string) =>
  Object.entries(all).map(([alias, value]) => ({
    alias,
    editorAlias: alias === blocks ? 'Umbraco.BlockList' : 'Umbraco.TextBox',
    culture: null,
    segment: null,
    value,
  }))
const list = (
  entries: object[],
  contentData: Array<{ key: string }>,
  settingsData: object[] = [],
) => ({
  layout: { 'Umbraco.BlockList': entries },
  contentData,
  settingsData,
  expose: contentData.map((one) => ({ contentKey: one.key, culture: null, segment: null })),
})
const card = (id: string | undefined, title: string, price: string) => ({
  key: id as string,
  contentTypeKey: CARD_TYPE,
  values: values({ title, note: 'Baked before dawn', price }),
})

const shop = node({
  key: SHOP as string,
  id: 2,
  parentId: 1,
  level: 2,
  path: '-1,1,2',
  names: { 'en-US': 'Shop', 'es-ES': 'Tienda' },
  contentTypeAlias: 'shop',
  properties: [
    property('title', 'Fresco', 'es-ES'),
    property('title', 'Fresh', 'en-US'),
    property('intro', 'Pan & <queso>', null),
    property('first', 'Read more'),
    property('second', 'Read more'),
    property('nothing', ''),
    property('seo', 'Baked daily', 'en-US'),
    property('body', { markup: '<p>Hi <b>there</b></p>', blocks: null }, null, 'Umbraco.RichText'),
    property('more', '<p>And more</p>', null, 'Umbraco.RichText'),
    property('image', [{ key: QUOTE, mediaKey: PICTURE }], null, 'Umbraco.MediaPicker3'),
    property('quote', [QUOTE], null, 'Umbraco.ElementPicker'),
    property(
      'rows',
      list(
        [{ contentKey: ROW }],
        [
          {
            key: ROW as string,
            contentTypeKey: ROW_TYPE,
            values: values(
              {
                title: 'Loaves',
                cards: list(
                  [{ contentKey: RYE }, { contentKey: SOURDOUGH, settingsKey: STYLE }],
                  [card(RYE, 'Rye', '4'), card(SOURDOUGH, 'Loaves', '6')],
                  [{ key: STYLE, contentTypeKey: CARD_TYPE, values: values({ label: 'New' }) }],
                ),
              },
              'cards',
            ),
          } as { key: string },
        ],
      ),
      null,
      'Umbraco.BlockList',
    ),
  ],
})

let root: string
let renderer: Renderer
let cache: PublishedCache

beforeAll(async () => {
  root = mkdtempSync(join(process.cwd(), 'output', 'page-tools-marks-'))
  writeFiles(root, FILES)
  cache = new PublishedCache(
    {
      loadPublished: async () => [
        node({ properties: [property('phone', '555 100')] }),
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
          names: {},
          properties: [property('address', '1 Quay Street')],
        }),
      ],
      loadElements: async () => [
        {
          ...node({
            key: QUOTE as string,
            id: 5,
            name: 'A quote',
            cultures: [],
            names: {},
            contentTypeAlias: 'quote',
            properties: [property('words', 'The best bread')],
          }),
          contentTypeKey: QUOTE_TYPE as string,
        },
      ],
      loadLanguages: async () => [
        { isoCode: 'en-US', isDefault: true, fallbackIsoCode: null },
        { isoCode: 'es-ES', isDefault: false, fallbackIsoCode: 'en-US' },
      ],
      loadSiteSettingsTypes: async () => ['siteSettings'],
      loadContentTypeAliases: async () =>
        new Map([
          [ROW_TYPE as string, 'row'],
          [CARD_TYPE as string, 'card'],
          [QUOTE_TYPE as string, 'quote'],
        ]),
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

async function draw(developer: boolean, culture = 'es-ES') {
  const { languages } = await cache.snapshot()
  const content = contentForNode(shop, '/shop', culture, languages)
    .withValueContext(await cache.valueContext(culture))
    .withAncestors(await cache.ancestorsOf(shop, culture))
  const drawn = await renderer.renderModel(content, culture, {
    preview: true,
    ...(developer ? { developer: true } : {}),
  })
  if (drawn.status !== 'ok') throw drawn.status === 'error' ? drawn.error : new Error(drawn.status)
  return { html: drawn.html, fields: drawn.drawn?.fields as ReportFields }
}

/** What a click where the page says this finds: the innermost mark's field round it. */
function clicked({ html, fields }: { html: string; fields: ReportFields }, said: string) {
  const at = html.indexOf(said)
  expect(at, `${said} in ${html}`).toBeGreaterThan(-1)
  const open: number[] = []
  for (const [, closing, id] of html.slice(0, at).matchAll(/<!--(\/?)f:(\d+)-->/g))
    if (closing) open.pop()
    else open.push(Number(id))
  const mark = open.at(-1)
  if (mark === undefined) return undefined
  const { said: _, ...target } = fields.targets[
    fields.marks[mark - 1] as number
  ] as ReportFieldTarget
  return target
}

const ofPage = (alias: string, more: Partial<ReportFieldTarget> = {}) => ({
  kind: 'page',
  key: SHOP,
  culture: 'es-ES',
  type: 'shop',
  blocks: [],
  alias,
  ...more,
})

describe('a click finds the field of', () => {
  let page: Awaited<ReturnType<typeof draw>>
  beforeAll(async () => {
    page = await draw(true)
  })
  const on = (said: string) => clicked(page, said)

  test('a text, wherever the template hands it', () => {
    expect(on('Fresco<!--')).toEqual(ofPage('title') as never)
    expect(on('Pan &amp; &lt;queso&gt;<!--')).toEqual(ofPage('intro') as never)
  })

  test('rich text and markup, as one', () => {
    expect(on('<b>there</b>')).toEqual(ofPage('body') as never)
    expect(on('And more')).toEqual(ofPage('more') as never)
  })

  test('a picture, whatever cuts it, on an image or behind an element', () => {
    expect(on('<img')).toEqual(ofPage('image') as never)
    expect(on('<div class="hero"')).toEqual(ofPage('image') as never)
  })

  test('a value of the page above, in the page that has it', () => {
    expect(on('555 100')).toEqual(ofPage('phone', { key: HOME as string, type: 'home' }) as never)
  })

  test('a value every language shares, one from another language, and a default, in this language', async () => {
    expect(on('Baked daily')).toEqual(ofPage('seo') as never)
    expect(on('Fresh every day')).toEqual(ofPage('strap') as never)
    const english = await draw(true, 'en-US')
    expect(clicked(english, 'Fresh<!--')).toEqual(ofPage('title', { culture: 'en-US' }) as never)
    expect(clicked(english, 'Pan &amp; &lt;queso&gt;<!--')?.alias).toBe('intro')
  })

  test('the site’s settings and a Library item, in what holds them', () => {
    expect(on('1 Quay Street')).toMatchObject({ kind: 'page', key: SETTINGS, alias: 'address' })
    expect(on('The best bread')).toMatchObject({ kind: 'element', key: QUOTE, alias: 'words' })
  })

  test('a block at any depth, by the blocks round it, and of its settings', () => {
    const row = { alias: 'rows', key: ROW as string, type: 'row' }
    expect(on('Rye')).toEqual(
      ofPage('title', {
        blocks: [row, { alias: 'cards', key: RYE as string, type: 'card' }],
      }) as never,
    )
    expect(on('6<!--')).toMatchObject({ alias: 'price' })
    const sourdough = [row, { alias: 'cards', key: SOURDOUGH as string, type: 'card' }]
    expect(on('New')).toEqual(ofPage('label', { blocks: sourdough, settings: 'card' }) as never)
  })

  test('the nearest block, where two hold the same words', () => {
    const row = [{ alias: 'rows', key: ROW as string, type: 'row' }]
    expect(on('Loaves<!--/f:')).toEqual(ofPage('title', { blocks: row }) as never)
    const second = {
      ...page,
      html: page.html.slice(page.html.indexOf('<h4>', page.html.indexOf('Rye'))),
    }
    const from = page.html.length - second.html.length
    const at = page.html.indexOf('Loaves', from)
    const mark = /<!--f:(\d+)-->$/.exec(page.html.slice(0, at))?.[1]
    expect(page.fields.targets[page.fields.marks[Number(mark) - 1] as number]?.blocks).toHaveLength(
      2,
    )
  })
})

describe('a click finds no field', () => {
  test('of altered text: it opens the block it is in, or the page', async () => {
    const page = await draw(true)
    expect(clicked(page, 'FRESCO')).toBeUndefined()
    const block = clicked(page, 'Baked…')
    expect(block?.alias).toBeUndefined()
    expect(block?.blocks.map((one) => one.key)).toEqual([ROW, RYE] as string[])
  })

  test('where two of one page say the same, once both are read, or where there is nothing', async () => {
    const page = await draw(true)
    expect(clicked(page, 'Read more')).toEqual(ofPage('first') as never)
    expect(page.html).toContain('<p class="same">Read more</p>')
    expect(page.html).toContain('<div class="empty"></div>')
  })
})

test('the head says which field each of its words came from', async () => {
  const { html, fields } = await draw(true)
  expect(html).toContain('<title>Fresco | Bakery</title>')
  const of = (said: string) => fields.targets[fields.head[said] as number]?.alias
  expect(of('Fresco | Bakery')).toBe('title')
  expect(of('Pan & <queso>')).toBe('intro')
})

test('a page drawn any other way holds no mark, before one that does, beside it and after', async () => {
  const before = await draw(false)
  const [marked, beside] = await Promise.all([draw(true), draw(false)])
  const after = await draw(false)
  expect(before.html).not.toContain('<!--')
  expect(beside.html).toBe(before.html)
  expect(after.html).toBe(before.html)
  expect(marked.html).not.toBe(before.html)
  expect(withoutMarkers(marked.html)).toBe(before.html)
})
