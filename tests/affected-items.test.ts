/**
 * Stories 832 and 842: how many items a change to the definitions takes something from, by kind,
 * and what the workspace does to them: a page once whatever languages or blocks hold the value,
 * in its latest version or its live one, one in the recycle bin among them, and nothing where it
 * cannot be counted.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  type AffectedItems,
  ContentTypeRepository,
  countAffected,
  type TakenAway,
  WorkspaceRepository,
} from '@crombolo/data'
import { losesWords, withLosses } from '../packages/server/src/workspace-losses.ts'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { countingQueries } from './support/query-count.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const from = "from '@crombolo/crombolo/schema'"
const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'schema/member-types/trader.type.ts': `import { memberType, textstring } ${from}

export const trader = memberType({
  name: 'Trader',
  properties: { town: { type: textstring, name: 'Town' } },
})
`,
  'components/media-types/photo.type.ts': `import { mediaType, textstring } ${from}

export const photo = mediaType({
  name: 'Photo',
  allowAtRoot: true,
  properties: { credit: { type: textstring, name: 'Credit' } },
})
`,
  'components/content-types/signed.type.ts': `import { composition, textstring } ${from}

export const signed = composition({
  name: 'Signed',
  properties: { signature: { type: textstring, name: 'Signature' } },
})
`,
  'components/content-types/quote.type.ts': `import { blockType, textarea, textstring } ${from}
import { signed } from '../../components/content-types/signed.type.ts'

export const quote = blockType({
  name: 'Quote',
  allowInLibrary: true,
  variesByCulture: true,
  compositions: [signed],
  properties: {
    words: { type: textstring, name: 'Words', variesByCulture: true },
    source: { type: textarea, name: 'Source' },
  },
})
`,
  'components/content-types/panel.type.ts': `import { blockType } ${from}
import { quotes } from '../../components/data-types/quotes.type.ts'

export const panel = blockType({
  name: 'Panel',
  properties: { inner: { type: quotes, name: 'Inner' } },
})
`,
  'components/data-types/quotes.type.ts': `import { dataType } ${from}
import { quote } from '../../components/content-types/quote.type.ts'

export const quotes = dataType({
  name: 'Quotes',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: quote }],
})
`,
  'components/data-types/body.type.ts': `import { dataType } ${from}
import { panel } from '../../components/content-types/panel.type.ts'
import { quote } from '../../components/content-types/quote.type.ts'

export const body = dataType({
  name: 'Body',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: quote }, { element: panel }],
})
`,
  'components/data-types/unused.type.ts': `import { dataType } ${from}

export const unused = dataType({
  name: 'Unused',
  editor: 'Umbraco.TextBox',
  editorUi: 'Umb.PropertyEditorUi.TextBox',
})
`,
  'components/content-types/contentPage.type.ts': `import { pageType, textstring } ${from}
import { body } from '../../components/data-types/body.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    title: { type: textstring, name: 'Title', variesByCulture: true },
    summary: { type: textstring, name: 'Summary' },
    body: { type: body, name: 'Body' },
  },
})
`,
  'components/content-types/contentPage.tsx': 'export default () => <main />\n',
}

const EN = 'en-US'
const DA = 'da-DK'
type Value = { alias: string; culture: string | null; segment: null; value: unknown }
const value = (alias: string, held: unknown, culture: string | null = null): Value => ({
  alias,
  culture,
  segment: null,
  value: held,
})

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'affected-items-'))
  dirs.push(root)
  writeFiles(root, FILES)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      workspaces: true,
    },
  })
  open.push(h)
  const db = h.server.db
  const keyOf = async (alias: string, kind?: 'media' | 'member') =>
    (await new ContentTypeRepository(db, kind ? { kind } : {}).byAlias(alias))?.key as string
  const keys = {
    contentPage: await keyOf('contentPage'),
    quote: await keyOf('quote'),
    panel: await keyOf('panel'),
    photo: await keyOf('photo', 'media'),
    trader: await keyOf('trader', 'member'),
  }
  const made = async (path: string, body: unknown, method: 'post' | 'put' = 'post') => {
    const response = await h[method](`${V1}/${path}`, body)
    expect(response.status, `${path} ${await response.clone().text()}`).toBeLessThan(300)
    return response.headers.get('umb-generated-resource') as string
  }
  await made('language', {
    isoCode: DA,
    name: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  /** A list of blocks, each its type's key and its values. */
  const list = (...blocks: Array<{ type: string; values: Value[] }>) => {
    const contentData = blocks.map(({ type, values }) => ({
      key: crypto.randomUUID(),
      contentTypeKey: type,
      values,
    }))
    return {
      layout: { 'Umbraco.BlockList': contentData.map((c) => ({ contentKey: c.key })) },
      contentData,
      settingsData: [],
      expose: contentData.map((c) => ({ contentKey: c.key, culture: EN, segment: null })),
    }
  }
  const quote = (...values: Value[]) => ({ type: keys.quote, values })
  const page = async (
    name: string,
    values: Value[],
    options: { live?: boolean; cultures?: string[] } = {},
  ) => {
    const cultures = options.cultures ?? [EN]
    const key = await made('document', {
      documentType: { id: keys.contentPage },
      parent: null,
      template: null,
      values,
      variants: cultures.map((culture) => ({ culture, segment: null, name: `${name} ${culture}` })),
    })
    if (options.live)
      await made(
        `document/${key}/publish`,
        { publishSchedules: cultures.map((culture) => ({ culture })) },
        'put',
      )
    return key
  }
  return { h, db, keys, made, list, quote, page }
}

const NONE: AffectedItems = {
  pages: 0,
  livePages: 0,
  media: 0,
  members: 0,
  libraryItems: 0,
  liveLibraryItems: 0,
}
const property = (
  type: string,
  name: string,
  losing?: 'languages' | 'environments',
): TakenAway => ({ what: 'property', type, property: name, losing })

describe(`what a change takes from the site's items (${dialectUnderTest})`, () => {
  test('pages, live and not, and those in the recycle bin, each once', async () => {
    aboutMain('1123')
    const { db, h, page } = await site()
    await page('One', [value('summary', 'Hello'), value('title', 'One', EN)], { live: true })
    await page(
      'Two',
      [value('summary', 'Hi'), value('title', 'Two', EN), value('title', 'To', DA)],
      { live: true, cultures: [EN, DA] },
    )
    await page('Draft', [value('summary', 'Not yet'), value('title', 'Same', EN)])
    await page('Empty', [value('title', 'Empty', EN)], { live: true })
    const binned = await page('Binned', [value('summary', 'Gone')], { live: true })
    expect((await h.put(`${V1}/document/${binned}/move-to-recycle-bin`, {})).status).toBe(200)

    const all = { ...NONE, pages: 4, livePages: 2 }
    expect(
      await countAffected(db, [
        property('contentPage', 'summary'),
        property('contentPage', 'title'),
        property('contentPage', 'title', 'languages'),
        property('contentPage', 'summary', 'environments'),
        { what: 'type', type: 'contentPage' },
        { what: 'language', language: DA },
      ]),
    ).toEqual([
      all,
      { ...NONE, pages: 4, livePages: 3 },
      { ...NONE, pages: 1, livePages: 1 },
      NONE,
      { ...NONE, pages: 5, livePages: 3 },
      { ...NONE, pages: 1, livePages: 1 },
    ])
  }, 30_000)

  test('a value inside a block counts for its page, once, at any depth', async () => {
    aboutMain('1123')
    const { db, keys, list, quote, page } = await site()
    const words = value('words', 'To be', EN)
    const source = value('source', 'Hamlet')
    await page('Twice', [value('body', list(quote(words, source), quote(words, source)))], {
      live: true,
    })
    await page('Within', [
      value('body', list({ type: keys.panel, values: [value('inner', list(quote(source)))] })),
    ])
    await page('Composed', [value('body', list(quote(value('signature', 'WS'))))])
    await page('Both languages', [value('body', list(quote(words, value('words', 'At være', DA))))])
    await page('Alike', [value('body', list(quote(words, value('words', 'To be', DA))))])
    await page('Plain', [value('summary', 'No blocks')], { live: true })

    // A property only blocks hold has no values of its own.
    const own = await db.q
      .selectFrom('property_value as pv')
      .innerJoin('property_type as p', 'p.id', 'pv.property_type_id')
      .select('pv.id')
      .where('p.alias', '=', 'source')
      .execute()
    expect(own).toEqual([])

    expect(
      await countAffected(db, [
        property('quote', 'source'),
        property('quote', 'words'),
        property('quote', 'words', 'languages'),
        property('signed', 'signature'),
        { what: 'type', type: 'quote' },
        { what: 'type', type: 'signed' },
        { what: 'type', type: 'panel' },
        { what: 'data-type', dataType: 'quotes' },
        { what: 'data-type', dataType: 'body' },
        { what: 'language', language: DA },
      ]),
    ).toEqual([
      { ...NONE, pages: 2, livePages: 1 },
      { ...NONE, pages: 3, livePages: 1 },
      { ...NONE, pages: 1 },
      { ...NONE, pages: 1 },
      { ...NONE, pages: 5, livePages: 1 },
      { ...NONE, pages: 1 },
      { ...NONE, pages: 1 },
      { ...NONE, pages: 1 },
      { ...NONE, pages: 5, livePages: 1 },
      { ...NONE, pages: 2 },
    ])
  }, 30_000)

  test('a page counts for its live version too, whatever its draft holds (story 842)', async () => {
    aboutMain('1123')
    const { db, h, keys, list, quote, page } = await site()
    const save = async (key: string, name: string, values: Value[], cultures = [EN]) =>
      expect(
        (
          await h.put(`${V1}/document/${key}`, {
            values,
            variants: cultures.map((culture) => ({ culture, segment: null, name })),
            template: null,
          })
        ).status,
      ).toBe(200)
    const live = { live: true, cultures: [EN, DA] }
    const cleared = await page('Cleared', [value('summary', 'Hello'), value('title', 'A', EN)], {
      live: true,
    })
    await save(cleared, 'Cleared', [value('title', 'A', EN)])
    const blocks = await page('Blocks', [value('body', list(quote(value('source', 'Hamlet'))))], {
      live: true,
    })
    await save(blocks, 'Blocks', [value('body', list({ type: keys.panel, values: [] }))])
    const tongues = await page(
      'Tongues',
      [value('title', 'One', EN), value('title', 'En', DA)],
      live,
    )
    await save(
      tongues,
      'Tongues',
      [value('title', 'Same', EN), value('title', 'Same', DA)],
      [EN, DA],
    )
    // Cleared, then published: neither holds it now.
    const gone = await page('Gone', [value('summary', 'Hello')], { live: true })
    await save(gone, 'Gone', [])
    await h.put(`${V1}/document/${gone}/publish`, { publishSchedules: [{ culture: EN }] })
    // Down, and cleared since.
    const down = await page('Down', [value('summary', 'Hello')], { live: true })
    expect((await h.put(`${V1}/document/${down}/unpublish`, { cultures: [EN] })).status).toBe(200)
    await save(down, 'Down', [])
    // Never live with it.
    const draft = await page('Draft', [], { live: true })
    await save(draft, 'Draft', [value('summary', 'Not yet')])

    expect(
      await countAffected(db, [
        property('contentPage', 'summary'),
        property('quote', 'source'),
        property('contentPage', 'title', 'languages'),
      ]),
    ).toEqual([
      { ...NONE, pages: 2, livePages: 2 },
      { ...NONE, pages: 1, livePages: 1 },
      { ...NONE, pages: 1, livePages: 1 },
    ])
  }, 30_000)

  test('what a workspace does to them is counted beside them (story 842)', async () => {
    const { db, h, page } = await site()
    const made = new Map<string, string>()
    for (const name of ['Edited', 'Deleted', 'Down', 'Left'])
      made.set(name, await page(name, [value('summary', name)], { live: true }))
    const response = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    const { key } = (await response.json()) as { key: string }
    const within = (name: string, path: string, body: unknown) =>
      h.call(`${V1}/document/${made.get(name)}${path}`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
        body: JSON.stringify(body),
      })
    const variants = [{ culture: EN, segment: null, name: 'Edited' }]
    for (const written of [
      await within('Edited', '', { values: [], variants, template: null }),
      await within('Deleted', '/move-to-recycle-bin', {}),
      await within('Down', '/unpublish', { cultures: [EN] }),
    ])
      expect(written.status).toBe(200)
    const { id } = (await new WorkspaceRepository(db).byKey(key)) as { id: number }
    expect(await countAffected(db, [property('contentPage', 'summary')], id)).toEqual([
      {
        ...NONE,
        pages: 4,
        livePages: 4,
        does: { pages: { edited: 1, deleted: 1, 'taken-down': 1 } },
      },
    ])
  }, 30_000)

  test('media, members and Library items each have a number of their own', async () => {
    aboutMain('1123')
    const { db, keys, made } = await site()
    const variants = [{ culture: null, segment: null, name: 'One' }]
    await made('media', {
      mediaType: { id: keys.photo },
      parent: null,
      values: [value('credit', 'Ada')],
      variants,
    })
    await made('member', {
      memberType: { id: keys.trader },
      email: 'ada@example.test',
      username: 'ada',
      password: 'a-long-test-password-1',
      isApproved: true,
      groups: [],
      values: [value('town', 'Leith')],
      variants,
    })
    for (const live of [true, false]) {
      const key = await made('element', {
        documentType: { id: keys.quote },
        parent: null,
        values: [value('source', 'Hamlet')],
        variants: [{ culture: EN, segment: null, name: `Quote ${live}` }],
      })
      if (live) await made(`element/${key}/publish`, { publishSchedules: [{ culture: EN }] }, 'put')
    }
    expect(
      await countAffected(db, [
        property('photo', 'credit'),
        property('trader', 'town'),
        property('quote', 'source'),
        { what: 'type', type: 'trader' },
      ]),
    ).toEqual([
      { ...NONE, media: 1 },
      { ...NONE, members: 1 },
      { ...NONE, libraryItems: 2, liveLibraryItems: 1 },
      { ...NONE, members: 1 },
    ])
  }, 30_000)

  test('none is none, and what Main does not have is not counted', async () => {
    const { db } = await site()
    expect(
      await countAffected(db, [
        property('contentPage', 'summary'),
        { what: 'data-type', dataType: 'unused' },
        property('contentPage', 'gone'),
        { what: 'type', type: 'gone' },
        { what: 'data-type', dataType: 'gone' },
        { what: 'language', language: 'fr-FR' },
      ]),
    ).toEqual([NONE, NONE, undefined, undefined, undefined, undefined])
  }, 30_000)

  test('a type or field renamed in the same change is counted by the name Main has', async () => {
    const { db, page } = await site()
    await page('One', [value('summary', 'Hello'), value('title', 'One', EN)])
    const item = {
      class: 'additive',
      accept: true,
      type: 'article',
    }
    const costed = await withLosses(db, [
      {
        ...item,
        id: 'type-renamed:contentPage',
        kind: 'type-renamed',
        subject: 'contentPage',
        says: 'Renamed.',
      },
      {
        ...item,
        id: 'property-retired:article.summary',
        kind: 'property-retired',
        subject: 'article.summary',
        property: 'summary',
        lost: 'Summary',
        says: 'Removed.',
      },
      {
        ...item,
        id: 'property-renamed:article.title',
        kind: 'property-renamed',
        subject: 'article.title',
        property: 'heading',
        says: 'Renamed.',
      },
      {
        ...item,
        id: 'property-editor-changed:article.heading',
        kind: 'property-editor-changed',
        subject: 'article.heading',
        property: 'heading',
        lost: 'Title',
        says: 'Changed.',
      },
      {
        ...item,
        id: 'property-purged:article.summary',
        kind: 'property-purged',
        subject: 'article.summary',
        property: 'summary',
        lost: 'Summary',
        says: 'Purged.',
      },
    ])
    expect(costed.map((i) => [i.says, i.pages])).toEqual([
      ['Renamed.', undefined],
      ['Removed. 1 page loses its summary.', 1],
      ['Renamed.', undefined],
      ['Changed. 1 page may lose its title.', 1],
      ['Purged. 1 page loses its summary.', 1],
    ])
  }, 30_000)

  test('more changes and more pages ask no more of the database', async () => {
    const { db, list, quote, page } = await site()
    const asked = [
      property('contentPage', 'summary'),
      property('contentPage', 'title'),
      property('quote', 'source'),
      { what: 'data-type', dataType: 'body' } as const,
    ]
    const add = (name: string) =>
      page(name, [
        value('summary', name),
        value('title', name, EN),
        value('body', list(quote(value('source', name)))),
      ])
    await add('One')
    const reads = async (some: readonly TakenAway[]) =>
      (await countingQueries(db, () => countAffected(db, some))).count.reads
    const one = await reads([asked[0] as TakenAway, asked[2] as TakenAway])
    for (let n = 0; n < 12; n++) await add(`Page ${n}`)
    expect(await reads(asked)).toBe(one)
  }, 30_000)
})

test('the words say what they lose, and what else the workspace does to them', () => {
  const said = (
    some: Partial<AffectedItems>,
    item: { kind?: string; lost?: string | undefined } = {},
  ) =>
    losesWords(
      {
        id: '',
        kind: 'property-retired',
        class: '',
        subject: '',
        accept: true,
        says: '',
        lost: 'Subtitle',
        ...item,
      } as Parameters<typeof losesWords>[0],
      { ...NONE, ...some },
    )
  expect(said({})).toBe('No pages')
  const does = { pages: { deleted: 2, edited: 2 } }
  expect(said({ pages: 12, does })).toBe('12 pages lose their subtitle, 2 edited, 2 deleted')
  expect(said({ pages: 31, does }, { kind: 'language-values-dropped', lost: 'Italian' })).toBe(
    '31 pages lose Italian, 2 edited, 2 deleted',
  )
  expect(
    said({ pages: 6, does: { pages: { deleted: 1 } } }, { kind: 'type-retired', lost: undefined }),
  ).toBe('6 pages lose their type, 1 deleted')
  expect(said({ pages: 1 }, { lost: 'SEO title' })).toBe('1 page loses its SEO title')
  expect(said({ pages: 2, media: 1, does: { media: { 'taken-down': 1 } } })).toBe(
    '2 pages lose their subtitle. 1 media item loses its subtitle, 1 taken down',
  )
  expect(said({ members: 2, libraryItems: 1 }, { kind: 'property-editor-changed' })).toBe(
    '2 members may lose their subtitle. 1 Library item may lose its subtitle',
  )
})
