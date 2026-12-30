/**
 * Story 357: a Markdown value reaches a template and the Delivery API as HTML, as
 * Umbraco's value converter gives it, on a page and in a block; empty is nothing;
 * and search still reads the Markdown's words.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { markdownToHtml, toPublishedValue } from '@crombolo/core'
import { ContentTypeRepository, SiteSearch } from '@crombolo/data'
import { type Harness, signedInServer, V1 } from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const MARKDOWN = [
  '## Harbour notes',
  '',
  'Read the [tide tables](https://example.com/tides) before *sailing*.',
  '',
  '- moorings',
  '- slipway',
  '',
  '```',
  'const knots = 12',
  '```',
].join('\n')

const expectHtml = (html: unknown) => {
  expect(html).toContain('<h2>Harbour notes</h2>')
  expect(html).toContain('<a href="https://example.com/tides">tide tables</a>')
  expect(html).toContain('<em>sailing</em>')
  expect(html).toContain('<li>moorings</li>')
  expect(html).toContain('<pre><code>const knots = 12')
}

describe('a Markdown value', () => {
  test('is HTML for a template, GitHub-flavoured; nothing when empty', () => {
    expectHtml(toPublishedValue('Umbraco.MarkdownEditor', MARKDOWN))
    expect(markdownToHtml('| a | b |\n| - | - |\n| 1 | 2 |')).toContain('<table>')
    expect(toPublishedValue('Umbraco.MarkdownEditor', '')).toBeNull()
    expect(toPublishedValue('Umbraco.MarkdownEditor', '   ')).toBeNull()
    expect(toPublishedValue('Umbraco.MarkdownEditor', null)).toBeNull()
    expect(toPublishedValue('Umbraco.TextArea', MARKDOWN)).toBe(MARKDOWN)
  })
})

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

const PAGE = `import { pageType } from '@crombolo/crombolo/schema'
import { asides } from '../../components/data-types/asides.type.ts'
import { notes } from '../../components/data-types/notes.type.ts'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    notes: { type: notes, name: 'Notes' },
    asides: { type: asides, name: 'Asides' },
  },
})
`
const ASIDE = `import { blockType } from '@crombolo/crombolo/schema'
import { notes } from '../../components/data-types/notes.type.ts'

export const aside = blockType({
  name: 'Aside',
  properties: { text: { type: notes, name: 'Text' } },
})
`
const NOTES = `import { dataType } from '@crombolo/crombolo/schema'

export const notes = dataType({
  name: 'Notes',
  editor: 'Umbraco.MarkdownEditor',
  editorUi: 'Umb.PropertyEditorUi.MarkdownEditor',
  config: {},
})
`
const ASIDES = `import { dataType } from '@crombolo/crombolo/schema'
import { aside } from '../../components/content-types/aside.type.ts'

export const asides = dataType({
  name: 'Asides',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  config: {},
  blocks: [{ element: aside }],
})
`
const VIEW = `export default function Page({ model }) {
  const [aside] = model.value('asides') ?? []
  return <main><div id="notes">{model.html('notes')}</div><div id="aside">{aside?.content.html('text')}</div></main>
}
`

describe('a Markdown property on a page', () => {
  test('renders and is delivered as HTML, in a block too, and search reads its words', async () => {
    const root = mkdtempSync(join(process.cwd(), 'output', 'markdown-value-'))
    dirs.push(root)
    const schema = join(root, 'schema')
    writeFiles(root, {
      'schema/schema.ts': SCHEMA_TS,
      'components/content-types/contentPage.type.ts': PAGE,
      'components/content-types/contentPage.tsx': VIEW,
      'components/content-types/aside.type.ts': ASIDE,
      'components/data-types/notes.type.ts': NOTES,
      'components/data-types/asides.type.ts': ASIDES,
    })
    const h = await signedInServer({
      eachPublished: true,
      config: {
        schemaDir: schema,
        componentsDir: join(root, 'components'),
        mediaDir: join(root, 'media'),
        deliveryApi: { enabled: true },
      },
    })
    open.push(h)
    const types = new ContentTypeRepository(h.server.db)
    const typeKey = (await types.byAlias('contentPage'))?.key as string
    const asideKey = (await types.byAlias('aside'))?.key as string
    const block = crypto.randomUUID()
    const created = await h.post(`${V1}/document`, {
      documentType: { id: typeKey },
      parent: null,
      values: [
        { alias: 'notes', culture: null, segment: null, value: MARKDOWN },
        {
          alias: 'asides',
          culture: null,
          segment: null,
          value: {
            layout: { 'Umbraco.BlockList': [{ contentKey: block }] },
            contentData: [
              {
                key: block,
                contentTypeKey: asideKey,
                values: [
                  {
                    alias: 'text',
                    editorAlias: 'Umbraco.MarkdownEditor',
                    culture: null,
                    segment: null,
                    value: 'A **strong** aside',
                  },
                ],
              },
            ],
            settingsData: [],
            expose: [{ contentKey: block, culture: null, segment: null }],
          },
        },
      ],
      variants: [{ culture: null, segment: null, name: 'Harbour' }],
    })
    expect(created.status, await created.clone().text()).toBe(201)
    const key = created.headers.get('umb-generated-resource') as string
    const read = await h.json<{ values: Array<{ alias: string; value: unknown }> }>(
      `${V1}/document/${key}`,
    )
    expect(read.values.find((v) => v.alias === 'notes')?.value).toBe(MARKDOWN)
    expect((await h.put(`${V1}/document/${key}/publish`, { publishSchedules: [] })).status).toBe(
      200,
    )

    const html = await (await h.call('/')).text()
    expectHtml(/<div id="notes">([\s\S]*?)<\/div><div id="aside">/.exec(html)?.[1])
    expect(html).toContain('<div id="aside"><p>A <strong>strong</strong> aside</p>')

    const delivered = (await (
      await h.server.fetch(
        new Request(`http://localhost/umbraco/delivery/api/v2/content/item/${key}`),
      )
    ).json()) as {
      properties: {
        notes: string
        asides: { items: Array<{ content: { properties: { text: string } } }> }
      }
    }
    expectHtml(delivered.properties.notes)
    expect(delivered.properties.asides.items[0]?.content.properties.text).toContain(
      '<strong>strong</strong>',
    )

    await h.server.jobs.runSearchIndexing()
    const search = (term: string) =>
      new SiteSearch(h.server.db).query(term, {
        culture: 'en-us',
        access: { denied: [], allowed: [] },
        skip: 0,
        take: 10,
      })
    expect((await search('slipway')).items.map((item) => item.key)).toEqual([key])
    expect((await search('h2')).total).toBe(0)
  }, 30_000)
})
