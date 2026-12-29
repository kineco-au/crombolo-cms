import { expect, test } from 'bun:test'
import { dictionary, element, folder, html, media, page } from '@crombolo/crombolo/content'
import {
  blockType,
  composition,
  contentPicker,
  dataType,
  Image,
  mediaPicker,
  mediaType,
  numeric,
  pageType,
  richtext,
  textstring,
  trueFalse,
} from '@crombolo/crombolo/schema'

/**
 * Story 504: what a content file may write for each property, worked out from its
 * type's file. Most of this file is checked by the compiler, not run: an unused
 * `@ts-expect-error` fails `bun run check`.
 */

const seo = composition({
  name: 'SEO',
  properties: { metaTitle: { type: textstring, name: 'Meta title' } },
})

const card = blockType({
  name: 'Card',
  properties: {
    heading: { type: textstring, name: 'Heading' },
    wide: { type: trueFalse, name: 'Wide' },
  },
})

const quote = blockType({
  name: 'Quote',
  properties: { text: { type: textstring, name: 'Text' } },
})

const blocks = dataType({
  name: 'Blocks',
  editor: 'Umbraco.BlockList',
  blocks: [{ element: card }, { element: quote }],
})

const home = pageType({
  name: 'Home',
  allowAtRoot: true,
  compositions: [seo],
  properties: {
    title: { type: textstring, name: 'Title', mandatory: true },
    body: { type: richtext, name: 'Body' },
    related: { type: contentPicker, name: 'Related' },
    hero: { type: mediaPicker, name: 'Hero' },
    count: { type: numeric, name: 'Count' },
    blocks: { type: blocks, name: 'Blocks' },
  },
})

const photo = mediaType({
  name: 'Photo',
  properties: { altText: { type: textstring, name: 'Alt text' } },
})

test('a page writes each property as its editor takes it', () => {
  const written = page(home, {
    name: { 'en-US': 'Home', 'fr-FR': 'Accueil' },
    order: 1,
    values: {
      title: 'Welcome',
      body: html`<h2>Hello</h2>`,
      related: '/home/about',
      hero: '/logos/mark.png',
      count: 3,
      metaTitle: 'Home',
      'title@production': 'Welcome, live',
      'title#vip': 'Welcome back',
      blocks: [
        {
          type: card,
          showIn: ['fr-FR'],
          values: { heading: 'One', wide: true },
          languages: { 'fr-FR': { heading: 'Un' } },
        },
        { type: quote, key: 'b5b0f1c4-3c32-4a0f-9a77-3c1c0f6a2d11', values: { text: 'Two' } },
      ],
      'fr-FR': { title: 'Bienvenue', body: 'Un *texte*' },
      de: { title: 'Willkommen' },
    },
  })
  expect(written).toBeDefined()
})

test('a page refuses what its type has not got, or a value its editor cannot take', () => {
  // @ts-expect-error: the type has no subtitle
  page(home, { values: { subtitle: 'x' } })
  // @ts-expect-error: a number is not text
  page(home, { values: { title: 3 } })
  // @ts-expect-error: a block's values are its element's
  page(home, { values: { blocks: [{ type: card, values: { text: 'x' } }] } })
  // @ts-expect-error: in each language too
  page(home, { values: { blocks: [{ type: card, languages: { 'fr-FR': { text: 'x' } } }] } })
  // @ts-expect-error: a language's values are the type's too
  page(home, { values: { 'fr-FR': { subtitle: 'x' } } })
  // @ts-expect-error: and so are those of a language named by its code alone
  page(home, { values: { fr: { subtitle: 'x' } } })
  // @ts-expect-error: a page is written against a page type
  page(card, { values: {} })
  // @ts-expect-error: a page has no focal point
  page(home, { focalPoint: { left: 0.5, top: 0.5 } })
  expect(true).toBe(true)
})

test('a Library element, a sidecar, a folder and the dictionary', () => {
  const items = [
    element(card, { values: { heading: 'In the Library' } }),
    media({ name: 'Mark', focalPoint: { left: 0.5, top: 0.4 } }),
    media(photo, { values: { altText: 'A mark' } }),
    media(Image, { values: { anything: 'goes' } }),
    folder({ name: 'Logos & marks', order: 2 }),
    dictionary({ Nav: { 'en-US': 'Navigation', 'Nav.Home': { 'en-US': 'Home' } } }),
  ]
  // @ts-expect-error: the media type has no caption
  media(photo, { values: { caption: 'x' } })
  // @ts-expect-error: an element is written against a block type
  element(home, {})
  // @ts-expect-error: a translation is text
  dictionary({ Nav: { 'en-US': 1 } })
  // @ts-expect-error: rich text taken as written holds nothing computed
  html`<p>${'x'}</p>`
  expect(items).toHaveLength(6)
})
